import {operationalOrder} from './warehouseOrderScope.js';
import {syncForPresentations,assertOrderPhysicalAllocation} from './warehouseProductionTasks.js';
import {quotePresentation} from './warehouseCatalogRules.js';
import {movePresentationStock} from './warehouseCatalog.service.js';
import { and, eq, sql } from 'drizzle-orm';
import { warehouseOrders as orders, warehouseOrderItems as items, customers, warehouseCustomerDetails, accountMovements } from '../db/schema.js';
import { runWarehouseTransaction } from './warehouseTransaction.js';
import { hydrateOrders, snapshotItems } from './warehouse.service.js';
import { adjustInventoryInTransaction } from './inventory.service.js';
import { dispatchLiquid } from './warehouseLiquids.service.js';
import { cordobaNow } from '../db/timeUtils.js';

export const operationalStates = ['preparing', 'ready', 'dispatched', 'delivered'];
const fail = (status, message) => { throw { status, message }; };
export function minimumOrderState(rows) {
  if (!rows.length) fail(400, 'El pedido debe conservar al menos un producto.');
  return operationalStates[Math.min(...rows.map(i => operationalStates.indexOf(i.preparationStatus)))];
}

async function moveStock(tx, order, item, difference, userId) {
  if (!difference) return;
  const key = `order-adjust:${order.id}:${order.version + 1}:${item.id}:${difference > 0 ? 'out' : 'in'}`;
  if(item.presentationId){await movePresentationStock(tx,order,item,difference,userId);return;}
  if (item.liquidProductId) {
    await dispatchLiquid(tx, { ...item, quantity: Math.abs(difference) }, item.allocations, userId, difference < 0, key);
  } else {
    await adjustInventoryInTransaction(tx, {
      businessUnitId: order.businessUnitId, productId: item.productId, direction: difference > 0 ? 'OUT' : 'IN',
      quantity: Math.abs(difference), unitCost: item.unitCost, movementType: difference > 0 ? 'ORDER_DISPATCH' : 'ORDER_DISPATCH_REVERSAL',
      sourceType: 'warehouse_order', sourceId: order.id, sourceItemId: item.id, idempotencyKey: key, userId,
    });
  }
}

export async function mutateWarehouseOrder(id, data, userId, unit, employee = false) {
  if (unit?.code !== 'WAREHOUSE') fail(403, 'Esta operación pertenece al Galpón.');
  if (!Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) fail(400, 'Actualizá el pedido antes de modificarlo.');
  return runWarehouseTransaction(async tx => {
    const [order] = await tx.select().from(orders).where(and(eq(orders.id, Number(id)), eq(orders.businessUnitId, unit.id)));
    if (!order || (employee && !operationalOrder(order))) fail(404, 'Pedido no encontrado.');
    if (order.version !== data.expectedVersion) fail(409, 'El pedido cambió en otra sesión. Actualizá antes de reintentar.');
    if (order.status==='cancelled' && data.operation==='status' && data.status==='cancelled') return {...(await hydrateOrders([order],tx))[0],duplicated:true};
    if (order.status === 'cancelled') fail(409, 'El pedido está cancelado.');
    const before = (await tx.select().from(items).where(eq(items.orderId, order.id))).filter(i => !i.removedAt);
    if(data.operation==='status' && data.status!=='cancelled' && order.status!=='draft') {
      const current=data.itemId ? before.find(i=>i.id===Number(data.itemId))?.preparationStatus : minimumOrderState(before);
      if(current===data.status)return {...(await hydrateOrders([order],tx))[0],duplicated:true};
    }
    let active = before.map(i => ({ ...i }));
    const now = cordobaNow();
    const values = { version: order.version + 1, updatedAt: now };
    if (order.deliveredAt && data.operation !== 'reopen') fail(409, 'Pedido entregado: requiere una corrección administrativa.');
    if (data.operation === 'reopen') {
      if (employee || !order.deliveredAt || !String(data.reason || '').trim()) fail(400, 'La corrección requiere un pedido entregado y un motivo.');
      active.forEach(i => { i.preparationStatus = 'ready'; });
      values.deliveredAt = null;
      // Los cobros permanecen registrados. Sólo se compensa la deuda del pedido.
      const [balance] = await tx.all(sql`SELECT COALESCE(SUM(CASE WHEN type='cargo' THEN amount WHEN type='reversion_cargo' THEN -amount ELSE 0 END),0) amount FROM account_movements WHERE business_unit_id=${unit.id} AND ((source_type='warehouse_order' AND source_id=${String(order.id)}) OR (source_type='warehouse_order_adjustment' AND source_id LIKE ${order.id + ':%'}))`);
      if (Number(balance.amount) > 0) await tx.insert(accountMovements).values({ customerId: order.customerId, businessUnitId: unit.id, type: 'reversion_cargo', amount: Number(balance.amount), sourceType: 'warehouse_order_adjustment', sourceId: `${order.id}:${values.version}`, userId, createdAt: now, detail: String(data.reason).trim() });
    } else if (data.operation === 'edit') {
      if (!Array.isArray(data.items) || !data.items.length) fail(400, 'Agregá al menos un producto.');
      const snapshots = await snapshotItems(tx, unit.id, data.items, 'order', true, before);
      const seen = new Set();
      active = [];
      for (let n = 0; n < snapshots.length; n++) {
        const raw = data.items[n], snapshot = snapshots[n];
        const previous = raw.id == null ? null : before.find(i => i.id === Number(raw.id));
        if (raw.id != null && (!previous || seen.has(previous.id))) fail(400, 'Producto del pedido inválido o repetido.');
        if (previous && (previous.productId !== snapshot.productId || (previous.liquidProductId || null) !== (snapshot.liquidProductId || null) || (previous.presentationId||null)!==(snapshot.presentationId||null))) fail(400, 'Quitá el producto anterior antes de reemplazarlo.');
        if (previous) {
          seen.add(previous.id);
          const quote=previous.presentationId?quotePresentation(raw.priceLevel?JSON.parse(snapshot.snapshotPriceRule):JSON.parse(previous.snapshotPriceRule),snapshot.quantity,raw.priceLevel||'auto'):null;
          const unitPrice = quote?quote.unitPrice:employee?previous.unitPrice:Number(raw.unitPrice??previous.unitPrice);
          if (!Number.isFinite(unitPrice) || unitPrice < 0) fail(400, 'Precio inválido.');
          active.push({ ...previous, quantity: snapshot.quantity, unitPrice, total: quote?quote.totalCents/100:Math.round(snapshot.quantity * unitPrice * 100) / 100,...(raw.priceLevel?{snapshotPriceRule:snapshot.snapshotPriceRule,priceLevel:quote.level}:{}), allocations: data.liquidAllocations?.[previous.id] });
        } else {
          if (!snapshot.presentationId && !employee && raw.unitPrice !== undefined) {
            snapshot.unitPrice = Number(raw.unitPrice);
            if (!Number.isFinite(snapshot.unitPrice) || snapshot.unitPrice < 0) fail(400, 'Precio inválido.');
            snapshot.total = Math.round(snapshot.quantity * snapshot.unitPrice * 100) / 100;
          }
          const [created] = await tx.insert(items).values({ ...snapshot, orderId: order.id, preparationStatus: 'preparing' }).returning();
          active.push(created);
        }
      }
      if (!employee) {
        if (data.customerId !== undefined && Number(data.customerId) !== order.customerId) {
          if(before.some(i=>['dispatched','delivered'].includes(i.preparationStatus))) fail(409,'No se puede cambiar el cliente después de una salida a reparto.');
          const [customer] = await tx.select().from(customers).where(and(eq(customers.id, Number(data.customerId)), eq(customers.businessUnitId, unit.id), eq(customers.isActive, true)));
          if (!customer) fail(400, 'El cliente no pertenece al Galpón.');
          values.customerId = customer.id;
          const [address] = await tx.select().from(warehouseCustomerDetails).where(eq(warehouseCustomerDetails.customerId, customer.id));
          values.deliveryAddress = address?.address || null;
        }
        if (data.chargeToAccount !== undefined) values.chargeToAccount = Boolean(data.chargeToAccount);
      }
      if (data.observations !== undefined) values.observations = String(data.observations).trim().slice(0, 2000);
      values.total = Math.round(active.reduce((sum, i) => sum + i.total, 0) * 100) / 100;
    } else if (data.operation === 'status') {
      const requested = data.status === 'confirmed' ? 'preparing' : data.status;
      if (requested === 'cancelled') {
        if (data.itemId) fail(400, 'No se puede cancelar un producto mediante su estado.');
        values.status = 'cancelled'; values.cancelledAt = now;
        active.forEach(i => { i.preparationStatus = 'preparing'; });
      } else {
        if (!operationalStates.includes(requested)) fail(400, 'Estado inválido.');
        if (data.itemId && !active.some(i => i.id === Number(data.itemId))) fail(404, 'Producto del pedido no encontrado.');
        const advancing = !data.itemId && operationalStates.indexOf(requested) > operationalStates.indexOf(minimumOrderState(active));
        for (const item of active) if (!data.itemId || item.id === Number(data.itemId)) {
          // Avanzar el conjunto nunca revierte líneas que ya salieron o se entregaron.
          if(advancing && operationalStates.indexOf(item.preparationStatus)>=operationalStates.indexOf(requested)) continue;
          if(requested==='dispatched'&&!['ready','dispatched'].includes(item.preparationStatus))fail(409,'Primero prepará el producto y marcalo elaborado.');
          if(requested==='delivered'&&!['dispatched','delivered'].includes(item.preparationStatus))fail(409,'Hay productos que todavía no salieron a reparto.');
          item.preparationStatus = requested;
          item.allocations = data.liquidAllocations?.[item.id];
        }
        if (order.status === 'draft' && requested !== 'preparing') fail(409, 'Primero confirmá el borrador.');
      }
    } else fail(400, 'Operación inválida.');

    for(const previous of before.filter(i=>i.preparationStatus==='delivered')){const next=active.find(i=>i.id===previous.id);if(data.operation!=='reopen'&&(!next||next.quantity!==previous.quantity||next.unitPrice!==previous.unitPrice||next.preparationStatus!==previous.preparationStatus))fail(409,'El producto ya entregado requiere una corrección administrativa.');}
    const stockChanges=[];
    for (const previous of before) {
      const next = active.find(i => i.id === previous.id);
      const consumedBefore = operationalStates.indexOf(previous.preparationStatus) >= 2 ? previous.quantity : 0;
      const consumedAfter = next && operationalStates.indexOf(next.preparationStatus) >= 2 ? next.quantity : 0;
      stockChanges.push({item:{...previous,allocations:next?.allocations},difference:Math.round((consumedAfter-consumedBefore)*1000)/1000});
      if (!next) await tx.update(items).set({ removedAt: now }).where(eq(items.id, previous.id));
    }
    // Liberar primero las diferencias devueltas permite reasignar stock dentro del mismo pedido.
    for(const change of stockChanges.filter(c=>c.difference<0))await moveStock(tx,order,change.item,change.difference,userId);
    if(values.status!=='cancelled' && (data.operation!=='edit'||order.status!=='draft'))await assertOrderPhysicalAllocation(tx,unit,order,active,before);
    for(const change of stockChanges.filter(c=>c.difference>0))await moveStock(tx,order,change.item,change.difference,userId);
    for (const item of active) await tx.update(items).set({ quantity: item.quantity, unitPrice: item.unitPrice, total: item.total, preparationStatus: item.preparationStatus, snapshotPriceRule:item.snapshotPriceRule,priceLevel:item.priceLevel }).where(eq(items.id, item.id));
    if(values.status==='cancelled' && order.chargeToAccount) {
      const [balance]=await tx.all(sql`SELECT COALESCE(SUM(CASE WHEN type='cargo' THEN amount WHEN type='reversion_cargo' THEN -amount ELSE 0 END),0) amount FROM account_movements WHERE business_unit_id=${unit.id} AND ((source_type='warehouse_order' AND source_id=${String(order.id)}) OR (source_type='warehouse_order_adjustment' AND source_id LIKE ${order.id+':%'}))`);
      if(Number(balance.amount)>0) await tx.insert(accountMovements).values({customerId:order.customerId,businessUnitId:unit.id,type:'reversion_cargo',amount:Number(balance.amount),sourceType:'warehouse_order_adjustment',sourceId:order.id+':'+values.version,userId,createdAt:now,detail:'Cancelación del pedido'});
    }
    const state = minimumOrderState(active);
    if (values.status !== 'cancelled') {
      values.status = state === 'dispatched' || state === 'delivered' ? 'dispatched' : order.status === 'draft' && data.operation === 'edit' ? 'draft' : 'confirmed';
      values.readyAt = operationalStates.indexOf(state) >= 1 ? order.readyAt || now : null;
      values.dispatchedAt = operationalStates.indexOf(state) >= 2 ? order.dispatchedAt || now : null;
      if (state === 'delivered') values.deliveredAt = now;
      if (!order.confirmedAt && values.status !== 'draft') values.confirmedAt = now;
      if (state === 'delivered' && order.chargeToAccount) {
        // Una deuda histórica ya emitida al despachar no se vuelve a emitir.
        const [balance] = await tx.all(sql`SELECT COALESCE(SUM(CASE WHEN type='cargo' THEN amount WHEN type='reversion_cargo' THEN -amount ELSE 0 END),0) amount FROM account_movements WHERE business_unit_id=${unit.id} AND ((source_type='warehouse_order' AND source_id=${String(order.id)}) OR (source_type='warehouse_order_adjustment' AND source_id LIKE ${order.id + ':%'}))`);
        const delta = Math.round((order.total - Number(balance.amount)) * 100) / 100;
        if (delta) await tx.insert(accountMovements).values({ customerId: order.customerId, businessUnitId: unit.id, type: delta > 0 ? 'cargo' : 'reversion_cargo', amount: Math.abs(delta), sourceType: 'warehouse_order_adjustment', sourceId: `${order.id}:${values.version}`, userId, createdAt: now, detail: JSON.stringify(active.map(i => ({name: i.productName, quantity: i.quantity, total: i.total}))) });
      }
    }
    const [updated] = await tx.update(orders).set(values).where(and(eq(orders.id, order.id), eq(orders.version, order.version))).returning();
    if (!updated) fail(409, 'El pedido cambió en otra sesión.');
    await tx.run(sql`INSERT INTO warehouse_order_audit(order_id,user_id,operation,before_json,after_json,created_at) VALUES(${order.id},${userId || null},${data.operation},${JSON.stringify({order,items:before})},${JSON.stringify({order:updated,items:active,reason:data.reason,actorUserId:userId})},${now})`);
    await syncForPresentations(tx,unit,[...before,...active].map(i=>i.presentationId));
    return (await hydrateOrders([updated], tx))[0];
  });
}
