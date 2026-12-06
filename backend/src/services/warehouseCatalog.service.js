import {syncProductionTasks,assertCatalogCommitments,assertBulkForPackaging,productionPlan} from './warehouseProductionTasks.js';
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { db } from '../db/client.js';
import { cordobaNow } from '../db/timeUtils.js';
import { activityDate } from './accountingPeriod.js';
import { runWarehouseTransaction } from './warehouseTransaction.js';
import { catalogFail as fail, integer, moneyCents, stockQuantity, safeProduct, normalizeCosts, compositionCost, normalizeLevels, suggestedCents, quotePresentation, roundRatio } from './warehouseCatalogRules.js';

const tables={base:'warehouse_bases',presentation:'warehouse_presentations',supply:'warehouse_supplies'};
export function assertCatalogUnit(unit) {if(unit?.code!=='WAREHOUSE') fail('Esta operación pertenece al Galpón.',403);}
const parse = text => JSON.parse(text || '{}');
const name = value => {const n=String(value||'').trim();if(!n||n.length>160)fail('Indicá un nombre de hasta 160 caracteres.');return n;};
const version = (row, expected) => {if(!Number.isSafeInteger(expected)||expected!==row.version)fail('El registro cambió. Actualizá y revisá antes de guardar.',409);};
export async function catalogRows(tx=db) {
 const bases=await tx.all(sql`SELECT * FROM warehouse_bases ORDER BY name,id`);
 const supplies=await tx.all(sql`SELECT * FROM warehouse_supplies ORDER BY name,id`);
 const presentations=await tx.all(sql`SELECT * FROM warehouse_presentations ORDER BY name,id`);
 return {bases,supplies,presentations};
}
export function presentationView(p,base,supplies) {
 const cost=compositionCost(p,base,supplies),price=p.retail_cents,reference=parse(p.reference_json);
 return {...p,cost_config:parse(p.cost_config),price_levels:parse(p.price_levels),referenceWarnings:parse(p.reference_json).warnings||[],baseName:base.name,category:base.category,variety:base.variety,unit:base.unit,mode:base.mode,
  family:reference.family||reference.row?.family||reference.row?.category||base.category,catalogOrder:reference.order||reference.row?.order||null,capacityPending:!!reference.capacityPending,bulkLinkPending:!!reference.bulkLinkPending&&base.mode!=='bulk',initialStockPending:!!reference.initialStockPending,
  cost,volume:reference.capacityPending?null:p.quantity_per_unit/(base.unit==='L'?1000:1),equivalent:reference.capacityPending?null:p.stock_units*p.quantity_per_unit/(base.unit==='L'?1000:1),
  gainCents:cost.unitCents===null||price===null?null:price-cost.unitCents,
  profitability:cost.unitCents>0&&price!==null?(price-cost.unitCents)/cost.unitCents*100:null,suggestedCents:suggestedCents(cost.unitCents,p.target_bps),pricePending:price===null};
}
export function operationalCatalog(data) {
 return {bases:data.bases.filter(b=>b.active).map(b=>({id:b.id,name:b.name,category:b.category,variety:b.variety,unit:b.unit,mode:b.mode,stock_qty:b.stock_qty,min_qty:b.min_qty,active:b.active,version:b.version,packaged_qty:b.packaged_qty,total_qty:b.total_qty,reserved_qty:b.reserved_qty,available_qty:b.available_qty})),
  supplies:data.supplies.map(s=>({id:s.id,name:s.name,kind:s.kind,capacity_ml:s.capacity_ml,model:s.model,track_stock:s.track_stock,stock_units:s.stock_units,active:s.active,version:s.version})),
  presentations:data.presentations.filter(p=>p.active).map(p=>({id:p.id,base_id:p.base_id,name:p.name,code:p.code,barcode:p.barcode,category:p.category,variety:p.variety,baseName:p.baseName,unit:p.unit,mode:p.mode,family:p.family,catalogOrder:p.catalogOrder,capacityPending:p.capacityPending,bulkLinkPending:p.bulkLinkPending,initialStockPending:p.initialStockPending,quantity_per_unit:p.quantity_per_unit,pack_units:p.pack_units,stock_units:p.stock_units,min_units:p.min_units,active:p.active,version:p.version,volume:p.volume,equivalent:p.equivalent,reserved_units:p.reserved_units,available_units:p.available_units,pending_units:p.pending_units})),categories:data.categories};
}
async function audit(tx,entity,id,before,after,userId) {
 await tx.run(sql`INSERT INTO warehouse_catalog_audit(entity,entity_id,user_id,before_json,after_json,created_at) VALUES(${entity},${id},${userId},${before?JSON.stringify(before):null},${JSON.stringify({...after,actorUserId:userId})},${cordobaNow()})`);
}
async function requireRow(tx,entity,id) {
 if(!tables[entity])fail('Tipo de registro inválido.');
 const [row]=await tx.all(sql`SELECT * FROM ${sql.raw(tables[entity])} WHERE id=${integer(id,'Registro',1)}`);
 if(!row)fail('Registro no encontrado.',404);
 return row;
}
function supplyLinks(config) {return [...['container','label','wrap','labor'].map(k=>config[k]?.supplyId),config.container?.capSupplyId].filter(Boolean);}
async function validateConfig(tx,config,p) {
 for(const key of ['container','label','wrap']) if(config[key].supplyId) {
  const supply=await requireRow(tx,'supply',config[key].supplyId);
  if(!supply.active||supply.kind!==key)fail('El componente no corresponde al tipo requerido o está inactivo.');
  if(key==='container'&&supply.capacity_ml&&supply.capacity_ml<p.quantity_per_unit)fail('La capacidad del envase es menor al contenido de la presentación.');
 }
 if(config.container?.capSupplyId){const cap=await requireRow(tx,'supply',config.container.capSupplyId);if(!cap.active||cap.kind!=='cap')fail('Seleccioná una tapa activa, sólo si no está incluida en el envase.');}
 if(new Set(supplyLinks(config)).size!==supplyLinks(config).length)fail('Un mismo insumo no se puede contabilizar dos veces.');
}
export async function costImpact(tx,entity,id,data) {
 const row=await requireRow(tx,entity,id);
 const affectedRows=entity==='base'?await tx.all(sql`SELECT * FROM warehouse_presentations WHERE base_id=${row.id}`):await tx.all(sql`SELECT * FROM warehouse_presentations WHERE json_extract(cost_config,'$.container.capSupplyId')=${row.id} OR json_extract(cost_config,'$.container.supplyId')=${row.id} OR json_extract(cost_config,'$.label.supplyId')=${row.id} OR json_extract(cost_config,'$.wrap.supplyId')=${row.id}`);
 const all={presentations:affectedRows,bases:await tx.all(sql`SELECT * FROM warehouse_bases WHERE id IN (SELECT base_id FROM warehouse_presentations WHERE id IN (${sql.join(affectedRows.length?affectedRows.map(p=>sql`${p.id}`):[sql`0`],sql`,`)}))`),supplies:await tx.all(sql`SELECT * FROM warehouse_supplies`)};
 const next=entity==='base'?{...row,raw_cost_cents:moneyCents(data.rawCost)}:{...row,cost_cents:moneyCents(data.cost)};
 const affected=all.presentations;
 const changes=affected.map(p=>{
  const base=all.bases.find(b=>b.id===p.base_id),before=compositionCost(p,base,all.supplies);
  const after=compositionCost(p,entity==='base'?next:base,entity==='supply'?all.supplies.map(s=>s.id===row.id?next:s):all.supplies);
  return {id:p.id,name:p.name,version:p.version,beforeCents:before.unitCents,afterCents:after.unitCents};
 });
 const token=createHash('sha256').update(JSON.stringify({entity,id:row.id,version:row.version,next,changes})).digest('hex');
 return {changes,token,count:changes.length};
}

export const WarehouseCatalogService={
 async list(unit,tx=db,{includeBalances=true}={}) {
  assertCatalogUnit(unit);
  const data=await catalogRows(tx),byBase=new Map(data.bases.map(b=>[b.id,b]));
  const presentations=data.presentations.map(p=>presentationView(p,byBase.get(p.base_id),data.supplies));
  const bases=data.bases.map(b=>{const packaged=data.presentations.filter(p=>p.base_id===b.id).reduce((sum,p)=>sum+safeProduct(p.stock_units,p.quantity_per_unit),0);return {...b,packaged_qty:packaged,total_qty:b.stock_qty+packaged};});
  const plan=includeBalances?await productionPlan(tx,unit):{stock:[],bulk:[]};
  for(const p of presentations){const balance=plan.stock.find(s=>s.presentationId===p.id);Object.assign(p,{reserved_units:balance?.reservedUnits||0,available_units:balance?.availableUnits??p.stock_units,pending_units:balance?.pendingUnits||0});}
  for(const b of bases){const balance=plan.bulk.find(s=>s.baseId===b.id);Object.assign(b,{reserved_qty:balance?.reservedQty||0,available_qty:balance?.availableQty??b.stock_qty});}
  const categories=(await tx.all(sql`SELECT name FROM warehouse_stock_options WHERE type='category' AND active=1 AND business_unit_id=${unit.id} ORDER BY name`)).map(c=>c.name);
  return {bases,supplies:data.supplies,presentations,categories:[...new Set([...categories,...bases.filter(b=>b.active).map(b=>b.category).filter(Boolean)])]};
 },
 async preview(unit,entity,id,data) {assertCatalogUnit(unit);return costImpact(db,entity,id,data);},
 async costPreview(unit,data) {
  assertCatalogUnit(unit);
  const base=await requireRow(db,'base',data.baseId),supplies=await db.all(sql`SELECT * FROM warehouse_supplies`);
  const p={quantity_per_unit:stockQuantity(data.volume,base.unit),pack_units:integer(data.packUnits,'Unidades por bulto',1),cost_config:normalizeCosts(data.costConfig)};
  await validateConfig(db,p.cost_config,p);
  const cost=compositionCost(p,base,supplies);
  return {...cost,suggestedCents:suggestedCents(cost.unitCents,integer(data.targetBps??0)),suggestedPackCents:suggestedCents(cost.packCents,integer(data.targetBps??0))};
 },
 async save(unit,entity,data,userId,id=null) {
  assertCatalogUnit(unit);
  return runWarehouseTransaction(async tx=>{
   if(data.active!==undefined&&typeof data.active!=='boolean'||data.trackStock!==undefined&&typeof data.trackStock!=='boolean')fail('Estado o control de stock inválido.');
   const before=id?await requireRow(tx,entity,id):null;if(before)version(before,data.expectedVersion);
   const now=cordobaNow();let values,impact=null;
   if(entity==='base') {
    if(!['L','u'].includes(data.unit)||!['bulk','purchased'].includes(data.mode))fail('Unidad o modalidad inválida.');
    if(before&&(before.unit!==data.unit||before.mode!==data.mode)){
     const presentations=await tx.all(sql`SELECT * FROM warehouse_presentations WHERE base_id=${before.id}`);
     const pendingSetup=presentations.length&&presentations.every(p=>parse(p.reference_json).source==='jpcfix-envasados-fase5'&&(parse(p.reference_json).bulkLinkPending||parse(p.reference_json).capacityPending));
     const [used]=await tx.all(sql`SELECT (SELECT count(*) FROM warehouse_catalog_operations WHERE base_id=${before.id})+(SELECT count(*) FROM warehouse_production_tasks WHERE base_id=${before.id})+(SELECT count(*) FROM warehouse_order_items WHERE presentation_id IN (SELECT id FROM warehouse_presentations WHERE base_id=${before.id})) n`);
     const unitAllowed=before.unit===data.unit||before.unit==='u'&&data.unit==='L'&&presentations.every(p=>parse(p.reference_json).capacityPending);
     if(!pendingSetup||!unitAllowed||before.stock_qty||presentations.some(p=>p.stock_units)||Number(used.n))fail('La unidad y modalidad se conservan para proteger movimientos históricos.');
    }
    values={name:name(data.name),category:String(data.category||'').trim(),variety:String(data.variety||'').trim(),description:String(data.description||'').slice(0,2000),unit:data.unit,mode:data.mode,min_qty:stockQuantity(data.minStock??0,data.unit),raw_cost_cents:moneyCents(data.rawCost)};
   } else if(entity==='supply') {
    if(!['container','label','wrap','cap','other'].includes(data.kind))fail('Tipo de insumo inválido.');
    values={name:name(data.name),kind:data.kind,capacity_ml:stockQuantity(data.capacity??0),model:String(data.model||'').slice(0,160),cost_cents:moneyCents(data.cost),track_stock:data.trackStock?1:0};
    if(before&&(before.kind!==values.kind||before.capacity_ml!==values.capacity_ml))fail('El tipo y capacidad se conservan. Creá otro modelo de envase.');
   } else if(entity==='presentation') {
    const base=await requireRow(tx,'base',data.baseId);if(!base.active)fail('Producto base inactivo.');
    if(before&&before.base_id!==base.id)fail('No se puede cambiar el producto base de una presentación existente.');
    const config=normalizeCosts(data.costConfig),pack=integer(data.packUnits,'Unidades por bulto',1),quantity=stockQuantity(data.volume,base.unit);
    if(!quantity)fail('La presentación debe contener una cantidad mayor a cero.');
    if(before&&(before.quantity_per_unit!==quantity||before.pack_units!==pack)) {
     const [used]=await tx.all(sql`SELECT 1 used FROM warehouse_order_items WHERE presentation_id=${before.id} UNION ALL SELECT 1 FROM warehouse_catalog_operations WHERE snapshot_json LIKE ${'%"presentationId":'+before.id+',%'} LIMIT 1`);
     if(used||before.stock_units)fail('La capacidad y el bulto están vinculados a operaciones. Creá una nueva presentación.');
    }
    await validateConfig(tx,config,{quantity_per_unit:quantity});
    const retail=moneyCents(data.retailPrice);
    values={base_id:base.id,name:name(data.name),code:String(data.code||'').trim().slice(0,100),barcode:String(data.barcode||'').trim().slice(0,100)||null,quantity_per_unit:quantity,pack_units:pack,min_units:integer(data.minStock??0),cost_config:JSON.stringify(config),retail_cents:retail>0?retail:null,target_bps:integer(data.targetBps??0),price_levels:JSON.stringify(normalizeLevels(data.priceLevels||[],pack))};
    if(before&&parse(before.reference_json).capacityPending&&base.unit==='L')values.reference_json=JSON.stringify({...parse(before.reference_json),capacityPending:false});
   } else fail('Entidad inválida.');
   if(before&&((entity==='base'&&before.raw_cost_cents!==values.raw_cost_cents)||(entity==='supply'&&before.cost_cents!==values.cost_cents))) {
    impact=await costImpact(tx,entity,before.id,data);
    if(data.impactToken!==impact.token)fail('Revisá la vista previa de presentaciones afectadas antes de cambiar el costo.',409);
   }
   values.active=data.active===false?0:1;values.updated_at=now;
   let result;
   if(before) {
    values.version=before.version+1;
    const assignments=Object.entries(values).map(([k,v])=>sql`${sql.raw(k)}=${v}`);
    [result]=await tx.all(sql`UPDATE ${sql.raw(tables[entity])} SET ${sql.join(assignments,sql`, `)} WHERE id=${before.id} AND version=${before.version} RETURNING *`);
    if(!result)fail('El registro cambió en otra sesión.',409);
   } else {
    if(entity!=='supply')values.created_at=now;
    [result]=await tx.all(sql`INSERT INTO ${sql.raw(tables[entity])} (${sql.join(Object.keys(values).map(k=>sql.raw(k)),sql`, `)}) VALUES(${sql.join(Object.values(values).map(v=>sql`${v}`),sql`, `)}) RETURNING *`);
   }
   await audit(tx,entity,result.id,before,{...result,impact},userId);
   const changedIds=entity==='presentation'?[result.id]:impact?impact.changes.map(p=>p.id):[];
   const affected=changedIds.length?await tx.all(sql`SELECT * FROM warehouse_presentations WHERE id IN (${sql.join(changedIds.map(id=>sql`${id}`),sql`,`)})`):[];
   const supplies=affected.length?await tx.all(sql`SELECT * FROM warehouse_supplies`):[];
   const bases=affected.length?await tx.all(sql`SELECT * FROM warehouse_bases WHERE id IN (${sql.join([...new Set(affected.map(p=>p.base_id))].map(id=>sql`${id}`),sql`,`)})`):[];
   return {...result,affectedPresentations:affected.map(p=>presentationView(p,bases.find(b=>b.id===p.base_id),supplies))};
  });
 },
 async operations(unit,query={}) {
  assertCatalogUnit(unit);const page=integer(query.page??1,'Página',1),limit=50;
  const filter=query.from?sql`AND occurred_at>=${activityDate(query.from)} AND occurred_at<${activityDate(query.to||query.from)+' 23:59:59.999'}`:sql``;
  const rows=await db.all(sql`SELECT id,operation,base_id,user_id,occurred_at,reason,snapshot_json FROM warehouse_catalog_operations WHERE 1=1 ${filter} ORDER BY id DESC LIMIT ${limit} OFFSET ${(page-1)*limit}`);
  return {rows,page};
 },
 async operate(unit,data,userId,employee=false,executor=null,skipPlanning=false,taskId=null) {
  assertCatalogUnit(unit);
  const allowed=employee?['production','packaging','receipt','loss','adjust','supply-receipt','supply-loss','supply-adjust']:['production','packaging','receipt','loss','adjust','supply-receipt','supply-loss','supply-adjust'];
  if(!allowed.includes(data.kind))fail('Operación no autorizada.',403);
  if(typeof data.idempotencyKey!=='string'||!data.idempotencyKey.trim()||data.idempotencyKey.length>160)fail('Se requiere una clave de operación.');
  const reason=String(data.reason||'').trim();if(!reason||reason.length>2000)fail('Indicá el motivo u observación de la operación.');
  const now=cordobaNow(),occurred=data.occurredAt?String(data.occurredAt).replace('T',' '):now;
  activityDate(occurred.slice(0,10));if(!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(occurred))fail('Fecha u hora inválida (Córdoba).');
  const request=JSON.stringify({...data,actorUserId:userId});
  const transact=executor?fn=>fn(executor):runWarehouseTransaction;
  return transact(async tx=>{
   const [duplicate]=await tx.all(sql`SELECT * FROM warehouse_catalog_operations WHERE idempotency_key=${data.idempotencyKey}`);
   if(duplicate){if(duplicate.request_json!==request)fail('La clave ya corresponde a otra operación.',409);return {id:duplicate.id,duplicated:true};}
   const [taskContext]=taskId?await tx.all(sql`SELECT * FROM warehouse_production_tasks WHERE id=${taskId} AND business_unit_id=${unit.id} AND status IN ('pending','in_progress') AND kind=${data.kind} AND base_id=${data.baseId}`):[];
   const orderContext=data.orderId&&data.presentationId&&['receipt','loss','adjust'].includes(data.kind)?await tx.all(sql`SELECT i.id FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id WHERE o.id=${integer(data.orderId,'Pedido',1)} AND o.business_unit_id=${unit.id} AND o.delivered_at IS NULL AND o.status NOT IN ('draft','cancelled') AND i.presentation_id=${integer(data.presentationId,'Presentación',1)} AND i.removed_at IS NULL AND i.operational_status IN ('preparing','ready')`):[];
   const archivedBaseAllowed=!!taskContext;
   const changes=[];let base=null;
   const updateBalance=async(entity,row,column,after,extra={})=>{
    if(!Number.isSafeInteger(after)||after<0)fail('Stock insuficiente o cantidad inválida.',409);
    if(['loss','adjust'].includes(data.kind))await assertCatalogCommitments(tx,unit,entity,row.id,after);
    const [updated]=await tx.all(sql`UPDATE ${sql.raw(tables[entity])} SET ${sql.raw(column)}=${after},version=version+1,updated_at=${now} ${extra.raw_cost_cents===undefined?sql``:sql`,raw_cost_cents=${extra.raw_cost_cents}`} WHERE id=${row.id} AND version=${row.version} RETURNING *`);
    if(!updated)fail('El stock cambió en otra sesión.',409);
    if(entity==='presentation')await tx.run(sql`UPDATE warehouse_presentations SET reference_json=CASE WHEN reference_json IS NULL THEN NULL ELSE json_set(reference_json,'$.initialStockPending',json('false')) END WHERE id=${row.id}`);

    changes.push({entity,id:row.id,version:updated.version,presentationId:entity==='presentation'?row.id:null,before:row[column],after,difference:after-row[column]});return updated;
   };
   if(['supply-receipt','supply-loss','supply-adjust'].includes(data.kind)) {
    const supply=await requireRow(tx,'supply',data.supplyId);version(supply,data.expectedVersion);
    if(!supply.active)fail('Insumo inactivo.');
    const units=integer(data.units,'Unidades',data.kind==='supply-adjust'?0:1);
    await updateBalance('supply',supply,'stock_units',data.kind==='supply-adjust'?units:data.kind==='supply-loss'?supply.stock_units-units:supply.stock_units+units);
   } else if(data.kind==='packaging') {
    base=await requireRow(tx,'base',data.baseId);version(base,data.expectedVersion);
    if((!base.active&&!archivedBaseAllowed)||base.mode!=='bulk')fail('El producto no admite envasado desde granel.');
    if(!Array.isArray(data.lines)||!data.lines.length||data.lines.length>100)fail('Seleccioná las presentaciones a envasar.');
    const requestedIds=data.lines.map(l=>integer(l.presentationId,'Presentación',1));
    const requested=await tx.all(sql`SELECT * FROM warehouse_presentations WHERE id IN (${sql.join(requestedIds.map(id=>sql`${id}`),sql`,`)})`);
    const linkedIds=[...new Set(requested.flatMap(p=>supplyLinks(parse(p.cost_config))))];
    const supplyRows=linkedIds.length?await tx.all(sql`SELECT * FROM warehouse_supplies WHERE id IN (${sql.join(linkedIds.map(id=>sql`${id}`),sql`,`)})`):[];
    const seen=new Set(),supplies=new Map();let consumed=stockQuantity(data.loss??0,base.unit);
    const totalRequested=data.lines.reduce((sum,line)=>sum+safeProduct(integer(line.units,'Unidades',1),requested.find(p=>p.id===Number(line.presentationId))?.quantity_per_unit||0),consumed);
    await assertBulkForPackaging(tx,unit,base,data.lines,totalRequested);
    for(const line of data.lines) {
     const p=requested.find(p=>p.id===Number(line.presentationId));if(!p)fail('Presentación no encontrada.',404);version(p,line.expectedVersion);
     if(seen.has(p.id)||p.base_id!==base.id||(!p.active&&taskContext?.presentation_id!==p.id))fail('La presentación es repetida, inactiva o corresponde a otro producto base.');seen.add(p.id);
     if(parse(p.reference_json).capacityPending)fail('Confirmá la capacidad de la presentación antes de envasar.');
     const units=integer(line.units,'Unidades a envasar',1);consumed+=safeProduct(units,p.quantity_per_unit);
     const config=parse(p.cost_config);
     for(const component of ['container','label','wrap']) {
      const c=config[component];if(!c?.supplyId)continue;
      const linked=supplyRows.find(s=>s.id===c.supplyId);if(!linked?.active)fail('Un insumo asociado está inactivo.');
      if(!linked.track_stock)continue;
      const required=component==='wrap'&&c.mode==='pack'?Math.ceil(units/p.pack_units)*(c.quantity||1):safeProduct(units,c.quantity||1);
      const previous=supplies.get(linked.id);supplies.set(linked.id,{supply:linked,units:(previous?.units||0)+required});
     }
     if(config.container?.capSupplyId){const cap=supplyRows.find(s=>s.id===config.container.capSupplyId);if(!cap?.active)fail('La tapa asociada está inactiva.');if(cap.track_stock){const previous=supplies.get(cap.id);supplies.set(cap.id,{supply:cap,units:(previous?.units||0)+safeProduct(units,config.container.capQuantity||1)});}}
     await updateBalance('presentation',p,'stock_units',p.stock_units+units);
    }
    if(!Number.isSafeInteger(consumed))fail('Cantidad fuera de rango.');
    await updateBalance('base',base,'stock_qty',base.stock_qty-consumed);
    for(const {supply,units} of supplies.values())await updateBalance('supply',supply,'stock_units',supply.stock_units-units);
   } else if(data.presentationId) {

    const p=await requireRow(tx,'presentation',data.presentationId);version(p,data.expectedVersion);if(!p.active&&!orderContext.length)fail('Presentación inactiva; sólo puede ajustarse desde su pedido activo.');
    const units=integer(data.units,'Unidades',data.kind==='adjust'?0:1);
    const after=data.kind==='loss'?p.stock_units-units:data.kind==='adjust'?units:p.stock_units+units;
    if(data.kind==='production')fail('La elaboración se registra sobre un producto base.');
    await updateBalance('presentation',p,'stock_units',after);
   } else {
    base=await requireRow(tx,'base',data.baseId);version(base,data.expectedVersion);
    if((!base.active&&!archivedBaseAllowed)||base.mode!=='bulk')fail('El producto no utiliza stock a granel.');
    const qty=stockQuantity(data.quantity,base.unit);if(!qty&&data.kind!=='adjust')fail('La cantidad debe ser mayor a cero.');
    let extra={};
    if(data.kind==='production'&&data.batchCost!==undefined&&data.batchCost!=='') {
      if(employee)fail('El costo de lote es exclusivo del administrador.',403);
      const cost=roundRatio(moneyCents(data.batchCost,false),base.unit==='L'?1000:1,qty);
      const impact=await costImpact(tx,'base',base.id,{rawCost:cost/100});
      if(impact.token!==data.costImpactToken)fail('Revisá el costo unitario del lote y las presentaciones afectadas.',409);
      extra={raw_cost_cents:cost};await audit(tx,'base',base.id,base,{...base,raw_cost_cents:cost,batchCostCents:moneyCents(data.batchCost,false),yieldQty:qty,impact},userId);
    }
    await updateBalance('base',base,'stock_qty',data.kind==='loss'?base.stock_qty-qty:data.kind==='adjust'?qty:base.stock_qty+qty,extra);
   }
   const [operation]=await tx.all(sql`INSERT INTO warehouse_catalog_operations(operation,base_id,user_id,occurred_at,reason,request_json,snapshot_json,idempotency_key) VALUES(${data.kind},${base?.id||null},${userId},${occurred},${reason},${request},${JSON.stringify({changes,actorUserId:userId,loss:data.loss||0})},${data.idempotencyKey}) RETURNING id`);
   let balances;
   if(!skipPlanning){const baseIds=changes.filter(c=>c.entity==='base').map(c=>c.id),presentationIds=changes.filter(c=>c.entity==='presentation').map(c=>c.id);if(presentationIds.length){const affected=await tx.all(sql`SELECT DISTINCT base_id FROM warehouse_presentations WHERE id IN (${sql.join(presentationIds.map(id=>sql`${id}`),sql`,`)})`);baseIds.push(...affected.map(p=>p.base_id));}if(baseIds.length){const plan=await syncProductionTasks(tx,unit,[...new Set(baseIds)]);balances={stock:plan.stock,bulk:plan.bulk};}}
   return {id:operation.id,changes,balances,...(data.batchCost!==undefined&&data.batchCost!==''?{refreshCatalog:true}:{})};
  });
 },
 async quote(unit,data) {assertCatalogUnit(unit);const p=await requireRow(db,'presentation',data.id);return quotePresentation(p,integer(data.quantity,'Unidades',1),data.level);},
 async applyPrices(unit,data,userId) {
  assertCatalogUnit(unit);
  return runWarehouseTransaction(async tx=>{
   if(!Array.isArray(data.items)||!data.items.length||data.items.length>500)fail('Seleccioná los precios a aplicar.');
   const selectedIds=data.items.map(item=>integer(item.id,'Presentación',1));
   const presentations=await tx.all(sql`SELECT * FROM warehouse_presentations WHERE id IN (${sql.join(selectedIds.map(id=>sql`${id}`),sql`,`)})`);
   const baseIds=[...new Set(presentations.map(p=>p.base_id))];
   const all={presentations,bases:baseIds.length?await tx.all(sql`SELECT * FROM warehouse_bases WHERE id IN (${sql.join(baseIds.map(id=>sql`${id}`),sql`,`)})`):[],supplies:await tx.all(sql`SELECT * FROM warehouse_supplies`)},seen=new Set(),updated=[];
   for(const item of data.items){const p=all.presentations.find(p=>p.id===Number(item.id));if(!p||seen.has(p.id))fail('Presentación inválida o repetida.');seen.add(p.id);version(p,item.expectedVersion);
    const cost=compositionCost(p,all.bases.find(b=>b.id===p.base_id),all.supplies),price=suggestedCents(cost.unitCents,item.targetBps===undefined?p.target_bps:integer(item.targetBps));
    if(!price||item.previewCents!==price)fail('La sugerencia cambió o tiene costos pendientes. Revisá la vista previa.',409);
    const [row]=await tx.all(sql`UPDATE warehouse_presentations SET retail_cents=${price},target_bps=${integer(item.targetBps??p.target_bps)},version=version+1,updated_at=${cordobaNow()} WHERE id=${p.id} AND version=${p.version} RETURNING *`);if(!row)fail('La presentación cambió.',409);await audit(tx,'presentation',p.id,p,row,userId);updated.push(row);
   }return {updated:updated.map(p=>presentationView(p,all.bases.find(b=>b.id===p.base_id),all.supplies))};
  });
 },
 async history(unit,entity,id) {assertCatalogUnit(unit);if(!tables[entity])fail('Entidad inválida.');return db.all(sql`SELECT * FROM warehouse_catalog_audit WHERE entity=${entity} AND entity_id=${integer(id)} ORDER BY id DESC LIMIT 100`);},
};

export async function movePresentationStock(tx,order,item,difference,userId) {
 const p=await requireRow(tx,'presentation',item.presentationId),after=p.stock_units-difference;
 if(!Number.isSafeInteger(after)||after<0)fail('Stock envasado insuficiente para completar el pedido.',409);
 const key=`presentation-order:${order.id}:${order.version+1}:${item.id}:${difference>0?'out':'in'}`;
 const [duplicate]=await tx.all(sql`SELECT id FROM warehouse_catalog_operations WHERE idempotency_key=${key}`);if(duplicate)return;
 const [updated]=await tx.all(sql`UPDATE warehouse_presentations SET stock_units=${after},version=version+1,updated_at=${cordobaNow()} WHERE id=${p.id} AND version=${p.version} RETURNING id`);if(!updated)fail('El stock cambió.',409);
 await tx.run(sql`INSERT INTO warehouse_catalog_operations(operation,base_id,user_id,occurred_at,reason,request_json,snapshot_json,idempotency_key) VALUES('order',${p.base_id},${userId},${cordobaNow()},${'Pedido #'+order.id},'{}',${JSON.stringify({changes:[{entity:'presentation',id:p.id,presentationId:p.id,before:p.stock_units,after}],orderId:order.id,actorUserId:userId})},${key})`);
}
