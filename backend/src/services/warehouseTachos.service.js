import {sql} from 'drizzle-orm';
import {db} from '../db/client.js';
import {cordobaNow} from '../db/timeUtils.js';
import {catalogFail as fail, integer, stockQuantity} from './warehouseCatalogRules.js';
import {syncProductionTasks} from './warehouseProductionTasks.js';
import {runWarehouseTransaction} from './warehouseTransaction.js';

function assertUnit(unit) {
  if (unit?.code !== 'WAREHOUSE') fail('Esta operación pertenece al Galpón.', 403);
}

export function stockRequest(value) {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}

export async function stockReplay(tx, key, request) {
  const [row] = await tx.all(sql`SELECT request_json,result_json FROM warehouse_stock_requests WHERE key=${key}`);
  if (!row) return null;
  if (row.request_json !== request) fail('La clave ya corresponde a otra operación.', 409);
  return JSON.parse(row.result_json);
}

export function rememberStock(tx, key, request, result) {
  return tx.run(sql`INSERT INTO warehouse_stock_requests VALUES(${key},${request},${JSON.stringify(result)})`);
}

export async function readTachos(tx, baseIds = null) {
  if (baseIds && !baseIds.length) return [];
  const filter = baseIds ? sql`WHERE base_id IN (${sql.join(baseIds.map(id => sql`${id}`), sql`,`)})` : sql``;
  return tx.all(sql`SELECT * FROM warehouse_tachos ${filter} ORDER BY name,id`);
}

export async function requireTacho(tx, id, baseId = null) {
  const [row] = await tx.all(sql`SELECT * FROM warehouse_tachos WHERE id=${integer(id, 'Tacho', 1)}`);
  if (!row) fail('Tacho no encontrado.', 404);
  if (!row.active) fail('El tacho está archivado.', 409);
  if (baseId !== null && row.base_id !== baseId) fail('El tacho debe corresponder a la misma fórmula.', 409);
  return row;
}

export function checkTachoVersion(row, expected) {
  if (row.version !== expected) fail('El tacho cambió. Actualizá y revisá el saldo antes de guardar.', 409);
}

export async function requireLegacyPool(tx, base) {
  if (base.unit !== 'L') return;
  const [configured] = await tx.all(sql`SELECT 1 FROM warehouse_tachos WHERE base_id=${base.id}
    AND NOT EXISTS (SELECT 1 FROM warehouse_presentations WHERE base_id=${base.id} AND active=1 AND tacho_id IS NULL) LIMIT 1`);
  if (configured) fail('Seleccioná el tacho de destino u origen.', 409);
}

export async function moveTacho(tx, row, delta, {kind, reason, userId, occurredAt, details = []}) {
  const after = row.stock_ml + delta;
  if (!Number.isSafeInteger(after) || after > row.capacity_ml) {
    fail(`La carga supera la capacidad de ${row.name}. Espacio libre: ${(row.capacity_ml - row.stock_ml) / 1000} L.`, 409);
  }
  if (after < 0) fail(`Saldo insuficiente en ${row.name}. Hay ${row.stock_ml / 1000} L y faltan ${-after / 1000} L.`, 409);
  if (!delta) return row;
  const [updated] = await tx.all(sql`UPDATE warehouse_tachos
    SET stock_ml=${after},version=version+1,updated_at=${cordobaNow()}
    WHERE id=${row.id} AND active=1 AND version=${row.version} RETURNING *`);
  if (!updated) fail('El tacho cambió en otra sesión.', 409);
  await tx.run(sql`INSERT INTO warehouse_tacho_movements
    (tacho_id,base_id,user_id,occurred_at,kind,reason,quantity_ml,before_ml,after_ml,details_json)
    VALUES(${row.id},${row.base_id},${userId},${occurredAt},${kind},${reason},${Math.abs(delta)},${row.stock_ml},${after},${JSON.stringify(details)})`);
  return updated;
}

async function assignLegacy(tx, tacho, base, quantity, expected, userId) {
  if (!quantity) return tacho;
  if (base.version !== expected) fail('El saldo anterior cambió. Actualizá antes de asignar los litros.', 409);
  const now = cordobaNow();
  const [updated] = await tx.all(sql`UPDATE warehouse_bases SET stock_qty=stock_qty-${quantity},version=version+1,updated_at=${now}
    WHERE id=${base.id} AND stock_qty>=${quantity} AND version=${base.version} RETURNING id`);
  if (!updated) fail('El saldo anterior no alcanza para esa asignación.', 409);
  return moveTacho(tx, tacho, quantity, {kind:'allocation', reason:'Asignación de saldo anterior', userId, occurredAt:now});
}

async function linkPresentations(tx, tacho, links, userId, now) {
  if (!Array.isArray(links) || links.length>100 || links.some(link=>!link||typeof link!=='object'||Array.isArray(link))) fail('Seleccioná hasta 100 presentaciones para vincular.');
  const seen = new Set();
  for (const {id,expectedVersion} of links) {
    const presentationId = integer(id,'Presentación',1);
    if (seen.has(presentationId)) fail('La presentación está repetida.');
    seen.add(presentationId);
    const [before] = await tx.all(sql`SELECT * FROM warehouse_presentations WHERE id=${presentationId}
      AND base_id=${tacho.base_id} AND active=1 AND tacho_id IS NULL`);
    if (!before || before.version!==expectedVersion) fail('La presentación ya cambió o corresponde a otra fórmula.',409);
    const [after] = await tx.all(sql`UPDATE warehouse_presentations SET tacho_id=${tacho.id},version=version+1,updated_at=${now}
      WHERE id=${before.id} AND version=${before.version} RETURNING *`);
    if (!after) fail('La presentación cambió en otra sesión.',409);
    await tx.run(sql`INSERT INTO warehouse_catalog_audit(entity,entity_id,before_json,after_json,user_id,created_at)
      VALUES('presentation',${after.id},${JSON.stringify(before)},${JSON.stringify(after)},${userId},${now})`);
  }
}

async function resolveFormula(tx, unit, data, userId, before) {
  if (data.formulaName !== undefined) {
    if (before || data.baseId != null || typeof data.formulaName !== 'string') fail('Elegí una fórmula existente o ingresá el nombre de una nueva.');
    const {WarehouseCatalogService} = await import('./warehouseCatalog.service.js');
    return WarehouseCatalogService.save(unit,'base',{name:data.formulaName,unit:'L',mode:'bulk'},userId,null,tx);
  }
  const baseId = integer(data.baseId ?? before?.base_id, 'Fórmula', 1);
  if (before && before.base_id !== baseId) fail('La fórmula de un tacho existente se conserva.', 409);
  const [base] = await tx.all(sql`SELECT * FROM warehouse_bases WHERE id=${baseId}`);
  if (base?.unit !== 'L' || base.mode !== 'bulk' || (!base.active && !before)) fail('Seleccioná una fórmula activa en litros.');
  return base;
}

export const WarehouseTachosService = {
  async save(unit, data, userId, id = null) {
    assertUnit(unit);
    if (typeof data.idempotencyKey !== 'string' || !/^[-\w]{16,80}$/.test(data.idempotencyKey)) fail('Se requiere una clave de operación.');
    const key = `tacho:${userId}:${data.idempotencyKey}`;
    const request = stockRequest({id, data});
    return runWarehouseTransaction(async tx => {
      const duplicate = await stockReplay(tx, key, request);
      if (duplicate) return duplicate;
      const before = id ? await requireTacho(tx, id) : null;
      if (before) checkTachoVersion(before, data.expectedVersion);
      const base = await resolveFormula(tx, unit, data, userId, before);
      const now = cordobaNow();
      let result;
      if (data.archive === true && before) {
        const [linked] = await tx.all(sql`SELECT 1 FROM warehouse_presentations WHERE tacho_id=${before.id} AND active=1 LIMIT 1`);
        if (before.stock_ml || linked) fail('Para archivar, vaciá el tacho y reasigná las presentaciones activas.', 409);
        [result] = await tx.all(sql`UPDATE warehouse_tachos SET active=0,version=version+1,updated_at=${now}
          WHERE id=${before.id} AND active=1 AND version=${before.version} RETURNING *`);
      } else {
        const name = String(data.name ?? before?.name ?? '').trim();
        if (!name || name.length > 160) fail('Indicá un nombre de hasta 160 caracteres.');
        const capacity = data.capacity === undefined && before ? before.capacity_ml : stockQuantity(data.capacity);
        if (!capacity || capacity < (before?.stock_ml ?? 0)) fail('La capacidad debe ser mayor a cero y cubrir el saldo actual.', 409);
        const minStock = data.minStock === undefined ? before?.min_stock_ml ?? 0 : stockQuantity(data.minStock);
        if (minStock > capacity) fail('El stock mínimo no puede superar la capacidad total del tacho.', 409);
        const opening = stockQuantity(data.initial ?? 0);
        const allocation = stockQuantity(data.legacyAllocation ?? 0);
        if (before && opening) fail('Usá Reponer litros para una carga nueva.');
        [result] = before
          ? await tx.all(sql`UPDATE warehouse_tachos SET name=${name},capacity_ml=${capacity},min_stock_ml=${minStock},version=version+1,updated_at=${now}
              WHERE id=${before.id} AND active=1 AND version=${before.version} RETURNING *`)
          : await tx.all(sql`INSERT INTO warehouse_tachos(base_id,name,capacity_ml,min_stock_ml,created_at,updated_at)
              VALUES(${base.id},${name},${capacity},${minStock},${now},${now}) RETURNING *`);
        if (!result) fail('El tacho cambió en otra sesión.', 409);
        result = await assignLegacy(tx, result, base, allocation, data.expectedFormulaVersion, userId);
        result = await moveTacho(tx, result, opening, {kind:'initial', reason:'Carga inicial', userId, occurredAt:now});
        if (data.links!==undefined) await linkPresentations(tx,result,data.links,userId,now);
      }
      if (!result) fail('El tacho cambió en otra sesión.', 409);
      await syncProductionTasks(tx, unit, [base.id]);
      await rememberStock(tx, key, request, result);
      return result;
    });
  },

  async history(unit, id, query = {}) {
    assertUnit(unit);
    const page = integer(query.page ?? 1, 'Página', 1);
    const [row] = await db.all(sql`SELECT id FROM warehouse_tachos WHERE id=${integer(id, 'Tacho', 1)}`);
    if (!row) fail('Tacho no encontrado.', 404);
    const rows = await db.all(sql`SELECT m.*,u.name user_name FROM warehouse_tacho_movements m
      LEFT JOIN users u ON u.id=m.user_id WHERE m.tacho_id=${row.id}
      ORDER BY m.occurred_at DESC,m.id DESC LIMIT 50 OFFSET ${(page - 1) * 50}`);
    return {rows:rows.map(({details_json, ...movement}) => ({...movement, details:JSON.parse(details_json)})), page};
  },
};
