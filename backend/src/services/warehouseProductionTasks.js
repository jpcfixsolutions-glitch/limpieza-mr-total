import {sql} from 'drizzle-orm';
import {db} from '../db/client.js';
import {runWarehouseTransaction} from './warehouseTransaction.js';
import {cordobaNow} from '../db/timeUtils.js';
import {activityDate,activityPeriod} from './accountingPeriod.js';
import {integer,stockQuantity,catalogFail as fail} from './warehouseCatalogRules.js';
import {readTachos,requireTacho,requireLegacyPool,stockRequest} from './warehouseTachos.service.js';

const rows=(tx,q)=>tx.all(q);
const active="('pending','in_progress')";
const unitCheck=unit=>{if(unit?.code!=='WAREHOUSE')fail('Operación exclusiva del Galpón.',403);};
const version=(task,n)=>{if(!Number.isSafeInteger(n)||task.version!==n)fail('La tarea cambió. Actualizá antes de continuar.',409);};
const taskView=t=>({id:t.id,kind:t.kind,origin:t.origin,baseId:t.base_id,presentationId:t.presentation_id,tachoId:t.tacho_id,tachoName:t.tachoName,name:t.name,unit:t.unit,capacity:t.capacity,availableQty:t.availableQty||0,baseName:t.baseName,targetQty:t.target_qty,originalQty:t.original_qty,completedQty:t.completed_qty,pendingQty:Math.max(0,t.target_qty-t.completed_qty),status:t.status,assignable:!!t.assignable,notes:t.notes,sources:JSON.parse(t.sources_json),version:t.version,requestedAt:t.requested_at,updatedAt:t.updated_at});
const poolKey=(baseId,tachoId)=>tachoId ? `tacho:${tachoId}` : `base:${baseId}`;
async function audit(tx,task,userId,operation,before,after,notes='',quantity=0,key=null,request=null){
 await tx.run(sql`INSERT INTO warehouse_production_events(task_id,user_id,operation,quantity,notes,occurred_at,before_json,after_json,idempotency_key,request_json) VALUES(${task.id},${userId||null},${operation},${quantity},${notes},${cordobaNow()},${before?JSON.stringify(before):null},${JSON.stringify(after)},${key},${request})`);
}

// Única asignación FIFO de unidades físicas y granel, separada de planificación futura.
export async function productionPlan(tx,unit,baseIds=null){
 unitCheck(unit);
 const filter=baseIds?sql`AND b.id IN (${sql.join(baseIds.length?baseIds.map(id=>sql`${id}`):[sql`0`],sql`,`)})`:sql``;
 const bases=await rows(tx,sql`SELECT b.* FROM warehouse_bases b WHERE 1=1 ${filter}`);
 const ids=bases.map(b=>b.id),inIds=sql.join(ids.length?ids.map(id=>sql`${id}`):[sql`0`],sql`,`);
 const presentations=await rows(tx,sql`SELECT p.* FROM warehouse_presentations p WHERE p.base_id IN (${inIds})`);
 const demand=await rows(tx,sql`SELECT i.id itemId,i.order_id orderId,i.presentation_id presentationId,i.quantity,(i.operational_status='ready') reservedPriority,o.created_at createdAt FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id JOIN warehouse_presentations p ON p.id=i.presentation_id WHERE o.business_unit_id=${unit.id} AND o.status NOT IN ('draft','cancelled') AND o.delivered_at IS NULL AND i.removed_at IS NULL AND i.operational_status IN ('preparing','ready') AND p.base_id IN (${inIds}) ORDER BY CASE i.operational_status WHEN 'ready' THEN 0 ELSE 1 END,o.created_at,o.id,i.id`);
 const manual=await rows(tx,sql`SELECT * FROM warehouse_production_tasks WHERE business_unit_id=${unit.id} AND origin='manual' AND status IN ${sql.raw(active)} AND base_id IN (${inIds}) ORDER BY requested_at,id`);
 const tachos=(await readTachos(tx,ids)).filter(t=>t.active);
 const byP=new Map(presentations.map(p=>[p.id,p])),byB=new Map(bases.map(b=>[b.id,b]));
 const physical=new Map(presentations.map(p=>[p.id,p.stock_units]));
 const bulk=new Map([...bases.map(b=>[poolKey(b.id,null),b.stock_qty]), ...tachos.map(t=>[poolKey(t.base_id,t.id),t.stock_ml])]);
 const requiredByPool=new Map();
 const manualRemaining=new Map(manual.map(t=>[t.id,Math.max(0,t.target_qty-t.completed_qty)])),manualSources=new Map(manual.map(t=>[t.id,[]]));
 const packaging=new Map(),production=new Map(),reservations=[];
 for(const d of demand){
  const p=byP.get(d.presentationId),b=byB.get(p.base_id),assigned=Math.min(d.quantity,physical.get(p.id)),missing=d.quantity-assigned;
  physical.set(p.id,physical.get(p.id)-assigned);
  const source={orderId:d.orderId,itemId:d.itemId,createdAt:d.createdAt,requestedUnits:d.quantity,assignedUnits:assigned,packagingUnits:missing};
  reservations.push({...source,presentationId:p.id,baseId:b.id});
  if(!missing||b.mode!=='bulk')continue;
  const pool=poolKey(b.id,p.tacho_id),available=bulk.get(pool)??0;
  const needed=missing*p.quantity_per_unit,assignedBulk=Math.min(needed,available);
  bulk.set(pool,available-assignedBulk);
  requiredByPool.set(pool,(requiredByPool.get(pool)??0)+needed);
  let shortage=needed-assignedBulk;
  const pack=packaging.get(p.id)||{kind:'packaging',baseId:b.id,presentationId:p.id,tachoId:p.tacho_id,quantity:0,sources:[],assignedBulk:0,requiredBulk:0};
  pack.quantity+=missing;pack.assignedBulk+=assignedBulk;pack.requiredBulk+=needed;pack.sources.push({...source,requiredQty:needed,assignedBulk});packaging.set(p.id,pack);
  for(const task of manual){if(poolKey(task.base_id,task.tacho_id)!==pool||!task.assignable||!shortage)continue;const qty=Math.min(shortage,manualRemaining.get(task.id));if(!qty)continue;manualRemaining.set(task.id,manualRemaining.get(task.id)-qty);manualSources.get(task.id).push({...source,quantity:qty});shortage-=qty;}
  if(shortage){const work=production.get(pool)||{kind:'production',baseId:b.id,presentationId:null,tachoId:p.tacho_id,quantity:0,sources:[]};work.quantity+=shortage;work.sources.push({...source,quantity:shortage});production.set(pool,work);}
 }
 const balance=(baseId,tachoId,stockQty)=>{
  const pool=poolKey(baseId,tachoId),availableQty=bulk.get(pool)??0,reservedQty=stockQty-availableQty;
  return {baseId,tachoId,stockQty,availableQty,reservedQty,shortageQty:(requiredByPool.get(pool)??0)-reservedQty};
 };
 const tachoBalances=tachos.map(t=>({...balance(t.base_id,t.id,t.stock_ml),name:t.name}));
 const legacyBulk=bases.map(b=>balance(b.id,null,b.stock_qty));
 const formulaBalances=new Map(legacyBulk.map(({baseId,tachoId,...qty})=>[baseId,{baseId,...qty}]));
 for(const entry of tachoBalances){const total=formulaBalances.get(entry.baseId);for(const field of ['stockQty','availableQty','reservedQty','shortageQty'])total[field]+=entry[field];}
 return {bases,presentations,demand,manual,manualSources,packaging:[...packaging.values()],production:[...production.values()],reservations,
  stock:presentations.map(p=>({presentationId:p.id,reservedUnits:p.stock_units-physical.get(p.id),availableUnits:physical.get(p.id),pendingUnits:reservations.filter(r=>r.presentationId===p.id).reduce((n,r)=>n+r.packagingUnits,0)})),
  bulk:[...formulaBalances.values()],legacyBulk,tachos:tachoBalances};
}

export async function syncProductionTasks(tx,unit,baseIds=null){
 const plan=await productionPlan(tx,unit,baseIds),now=cordobaNow();
 const ids=plan.bases.map(b=>b.id),filter=sql.join(ids.length?ids.map(id=>sql`${id}`):[sql`0`],sql`,`);
 const existing=await rows(tx,sql`SELECT * FROM warehouse_production_tasks WHERE business_unit_id=${unit.id} AND origin='automatic' AND status IN ${sql.raw(active)} AND base_id IN (${filter})`);
 const wanted=new Map([...plan.production,...plan.packaging].map(n=>[
  `${unit.id}:${n.kind}:${n.presentationId||n.baseId}${n.kind==='production'&&n.tachoId?`:tacho:${n.tachoId}`:''}`,n]));
 for(const task of existing){
  const need=wanted.get(task.active_key),pending=need?.quantity||0,target=task.completed_qty+pending,status=pending?(task.status==='in_progress'?'in_progress':'pending'):task.completed_qty?'completed':'cancelled';
  const sources=need?JSON.stringify(need.sources):task.sources_json;wanted.delete(task.active_key);
  const tachoId=need ? need.tachoId : task.tacho_id;
  if(target===task.target_qty&&sources===task.sources_json&&status===task.status&&tachoId===task.tacho_id)continue;
  const [after]=await rows(tx,sql`UPDATE warehouse_production_tasks SET tacho_id=${tachoId},target_qty=${target},sources_json=${sources},status=${status},active_key=${pending?task.active_key:null},version=version+1,updated_at=${now} WHERE id=${task.id} RETURNING *`);
  await audit(tx,task,null,'recalculate',task,after,'Recalculo de necesidades vigentes');
 }
 for(const [key,n] of wanted){
  const [task]=await rows(tx,sql`INSERT INTO warehouse_production_tasks(business_unit_id,kind,origin,base_id,presentation_id,tacho_id,target_qty,original_qty,status,sources_json,active_key,requested_at,created_at,updated_at) VALUES(${unit.id},${n.kind},'automatic',${n.baseId},${n.presentationId},${n.tachoId},${n.quantity},${n.quantity},'pending',${JSON.stringify(n.sources)},${key},${n.sources[0]?.createdAt||now},${now},${now}) RETURNING *`);
  await audit(tx,task,null,'plan',null,task);
 }
 for(const task of plan.manual){const sources=JSON.stringify(plan.manualSources.get(task.id));if(sources!==task.sources_json){const [after]=await rows(tx,sql`UPDATE warehouse_production_tasks SET sources_json=${sources},version=version+1,updated_at=${now} WHERE id=${task.id} RETURNING *`);await audit(tx,task,null,'assign',task,after,'Asignación de planificación a pedidos');}}
 return plan;
}

export async function assertCatalogCommitments(tx,unit,entity,id,after){
 if(!['base','presentation','tacho'].includes(entity))return;
 const [p]=entity==='presentation'?await rows(tx,sql`SELECT base_id FROM warehouse_presentations WHERE id=${id}`)
  :entity==='tacho'?await rows(tx,sql`SELECT base_id FROM warehouse_tachos WHERE id=${id}`):[{base_id:id}];
 const plan=await productionPlan(tx,unit,[p.base_id]);
 const reserved=entity==='presentation'?plan.stock.find(s=>s.presentationId===id)?.reservedUnits
  :entity==='tacho'?plan.tachos.find(t=>t.tachoId===id)?.reservedQty:plan.legacyBulk.find(b=>b.baseId===id)?.reservedQty;
 if(after<(reserved||0))fail('El ajuste compromete stock asignado a pedidos. Revisá los pedidos antes de confirmar.',409);
}

export function assertBulkForPackaging(plan,base,source,lines,consumed){
 const tachoId=source?.id??null,stock=source?.stock_ml??base.stock_qty;
 if(consumed>stock)fail(`Saldo insuficiente${source?' en '+source.name:''}. Hay ${stock/(base.unit==='L'?1000:1)} ${base.unit} y faltan ${(consumed-stock)/(base.unit==='L'?1000:1)} ${base.unit}.`,409);
 const selected=new Set(lines.map(l=>l.presentationId));
 const committedElsewhere=plan.packaging.filter(p=>p.tachoId===tachoId&&!selected.has(p.presentationId)).reduce((n,p)=>n+p.assignedBulk,0);
 if(consumed>stock-committedElsewhere)fail('El saldo de origen está asignado a tareas de otros pedidos. Revisá las prioridades.',409);
}

export async function syncForPresentations(tx,unit,presentationIds){
 const ids=[...new Set(presentationIds.filter(Boolean))];if(!ids.length)return;
 const found=await rows(tx,sql`SELECT DISTINCT base_id FROM warehouse_presentations WHERE id IN (${sql.join(ids.map(id=>sql`${id}`),sql`,`)})`);
 if(found.length)await syncProductionTasks(tx,unit,found.map(p=>p.base_id));
}

// Reserva lógica FIFO: se hace cumplir tanto al preparar como al consumir.
export async function assertOrderPhysicalAllocation(tx,unit,order,items,before){
 const other=await rows(tx,sql`SELECT i.id,i.order_id orderId,i.product_id productId,i.liquid_product_id liquidProductId,i.presentation_id presentationId,i.quantity,(i.operational_status='ready') reservedPriority,o.created_at createdAt FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id WHERE o.business_unit_id=${unit.id} AND o.id<>${order.id} AND o.status NOT IN ('draft','cancelled') AND o.delivered_at IS NULL AND i.removed_at IS NULL AND i.operational_status IN ('preparing','ready')`);
 const own=items.flatMap(i=>{
  const old=before.find(b=>b.id===i.id),consumed=old&&['dispatched','delivered'].includes(old.preparationStatus)&&['dispatched','delivered'].includes(i.preparationStatus)?old.quantity:0;
  const quantity=Math.max(0,i.quantity-consumed),requireStock=['ready','dispatched','delivered'].includes(i.preparationStatus),reserved=old?.preparationStatus==='ready'?Math.min(quantity,old.quantity):0;
  return [{...i,quantity:reserved,reservedPriority:true},{...i,quantity:quantity-reserved,reservedPriority:false}].filter(r=>r.quantity>0).map(r=>({...r,orderId:order.id,createdAt:order.createdAt,requireStock}));
 });
 const inventory=await rows(tx,sql`SELECT p.id,'presentation' kind,p.stock_units stock FROM warehouse_presentations p UNION ALL SELECT b.product_id,'product',b.stock FROM business_unit_products b WHERE b.business_unit_id=${unit.id} UNION ALL SELECT p.id,'liquid',COALESCE(SUM(c.content_ml),0)/1000.0 FROM warehouse_liquid_products p LEFT JOIN warehouse_liquid_containers c ON c.product_id=p.id AND c.location='WAREHOUSE' GROUP BY p.id`);
 const key=i=>i.presentationId?'presentation:'+i.presentationId:i.liquidProductId?'liquid:'+i.liquidProductId:'product:'+i.productId;
 const stock=new Map(inventory.map(i=>[i.kind+':'+i.id,Number(i.stock)])),allocations=new Map();
 for(const i of [...other,...own].sort((a,b)=>Number(!!b.reservedPriority)-Number(!!a.reservedPriority)||String(a.createdAt).localeCompare(String(b.createdAt))||a.orderId-b.orderId||a.id-b.id)){
  const k=key(i),available=stock.get(k)||0,assigned=Math.min(available,i.quantity);stock.set(k,Math.max(0,available-assigned));allocations.set(i.id,(allocations.get(i.id)||0)+assigned);
  if(i.requireStock&&assigned+0.000001<i.quantity)fail('Falta stock físico asignable al pedido. Completá elaboración/envasado y respetá los pedidos anteriores.',409);
 }
 return allocations;
}

export const WarehouseProductionTasks={
 async list(unit,query={},executor=null){unitCheck(unit);const transact=executor?fn=>fn(executor):runWarehouseTransaction;return transact(async tx=>{
  const plan=await syncProductionTasks(tx,unit);
  const filter=query.history==='true'?sql``:sql`AND t.status IN ${sql.raw(active)}`;
  const page=integer(query.page??1,'Página',1);
  const tasks=await rows(tx,sql`SELECT t.*,b.name baseName,b.unit,p.quantity_per_unit capacity,w.name tachoName,COALESCE(p.name,b.name||CASE WHEN b.variety<>'' THEN ' · '||b.variety ELSE '' END) name FROM warehouse_production_tasks t JOIN warehouse_bases b ON b.id=t.base_id LEFT JOIN warehouse_presentations p ON p.id=t.presentation_id LEFT JOIN warehouse_tachos w ON w.id=t.tacho_id WHERE t.business_unit_id=${unit.id} ${filter} ORDER BY CASE t.status WHEN 'in_progress' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,t.requested_at,t.id LIMIT 100 OFFSET ${(page-1)*100}`);
  const [summary]=await rows(tx,sql`SELECT COALESCE(SUM(CASE WHEN t.kind='production' AND b.unit='L' THEN max(0,t.target_qty-t.completed_qty) ELSE 0 END),0) pendingMl,COALESCE(SUM(CASE WHEN t.kind='packaging' THEN max(0,t.target_qty-t.completed_qty) ELSE 0 END),0) pendingUnits,COUNT(DISTINCT CASE WHEN t.kind='production' THEN t.base_id END) bases,COUNT(DISTINCT t.presentation_id) presentations,SUM(t.status='pending') pendingTasks,SUM(t.status='in_progress') inProgress FROM warehouse_production_tasks t JOIN warehouse_bases b ON b.id=t.base_id WHERE t.business_unit_id=${unit.id} AND t.status IN ${sql.raw(active)}`);
  return {tasks:tasks.map(t=>taskView({...t,availableQty:t.kind==='packaging'?plan.packaging.find(p=>p.presentationId===t.presentation_id)?.assignedBulk||0:0})),summary:{...summary,pendingLiters:Number(summary.pendingMl)/1000},stock:plan.stock,bulk:plan.bulk,tachos:plan.tachos,packaging:plan.packaging,reservations:plan.reservations,page};
 });},
 async saveManual(unit,data,userId,id=null){unitCheck(unit);return runWarehouseTransaction(async tx=>{
  const allowed=['baseId','tachoId','quantity','notes','requestedAt','assignable','expectedVersion','idempotencyKey','cancel'];if(Object.keys(data).some(k=>!allowed.includes(k)))fail('Campos de solicitud inválidos.');
  const [before]=id?await rows(tx,sql`SELECT * FROM warehouse_production_tasks WHERE id=${integer(id)} AND business_unit_id=${unit.id}`):[];
  if(id&&(!before||before.origin!=='manual'))fail('Solicitud manual no encontrada.',404);
  if(before){version(before,data.expectedVersion);if(!['pending','in_progress'].includes(before.status))fail('La solicitud ya está cerrada.',409);}
  const baseId=integer(data.baseId??before?.base_id,'Producto base',1),[base]=await rows(tx,sql`SELECT * FROM warehouse_bases WHERE id=${baseId}`);
  if(!base||(!base.active&&!before)||base.mode!=='bulk')fail('Seleccioná un producto activo a granel.');
  if(before&&baseId!==before.base_id)fail('El producto de una tarea no puede cambiar.');
  const destination=data.tachoId===undefined?before?.tacho_id:data.tachoId;
  const tachoId=destination?integer(destination,'Tacho',1):null;
  if(tachoId&&!(data.cancel===true&&tachoId===before?.tacho_id))await requireTacho(tx,tachoId,baseId);
  if(!tachoId&&!before&&base.unit==='L'&&(await readTachos(tx,[baseId])).some(t=>t.active))fail('Seleccioná el tacho de destino.');
  if(data.assignable!==undefined&&typeof data.assignable!=='boolean'||data.cancel!==undefined&&typeof data.cancel!=='boolean')fail('Estado de solicitud inválido.');
  const qty=stockQuantity(data.quantity??(before?.target_qty||0)/(base.unit==='L'?1000:1),base.unit);if(!qty||qty<(before?.completed_qty||0))fail('La solicitud no puede ser menor que lo ya producido.');
  const notes=String(data.notes??before?.notes??'').trim().slice(0,2000),now=cordobaNow(),requested=data.requestedAt?activityDate(data.requestedAt)+' 00:00:00':before?.requested_at||now;
  const status=data.cancel?'cancelled':qty===(before?.completed_qty||0)?'completed':before?.status||'pending';
  const key=before?.idempotency_key||String(data.idempotencyKey||'').trim();if(!key||key.length>160)fail('Se requiere una clave de solicitud.');
  if(!before){const [duplicate]=await rows(tx,sql`SELECT * FROM warehouse_production_tasks WHERE idempotency_key=${key}`);if(duplicate){if(duplicate.base_id!==baseId||duplicate.tacho_id!==tachoId||duplicate.original_qty!==qty||duplicate.notes!==notes||!!duplicate.assignable!==(data.assignable!==false))fail('La clave ya corresponde a otra solicitud.',409);return taskView({...duplicate,unit:base.unit,name:base.name});}}
  const [task]=before?await rows(tx,sql`UPDATE warehouse_production_tasks SET tacho_id=${tachoId},target_qty=${qty},status=${status},notes=${notes},assignable=${data.assignable===undefined?before.assignable:data.assignable?1:0},requested_at=${requested},version=version+1,updated_at=${now} WHERE id=${before.id} AND version=${before.version} RETURNING *`):await rows(tx,sql`INSERT INTO warehouse_production_tasks(business_unit_id,kind,origin,base_id,tacho_id,target_qty,original_qty,status,assignable,notes,idempotency_key,requested_at,created_at,updated_at,user_id) VALUES(${unit.id},'production','manual',${baseId},${tachoId},${qty},${qty},${status},${data.assignable===false?0:1},${notes},${key},${requested},${now},${now},${userId}) RETURNING *`);
  await audit(tx,task,userId,data.cancel?'cancel':'request',before,task,notes);await syncProductionTasks(tx,unit,[baseId]);const [current]=await rows(tx,sql`SELECT * FROM warehouse_production_tasks WHERE id=${task.id}`);return taskView({...current,unit:base.unit,name:base.name});
 });},
 async action(unit,id,data,userId,employee=false){unitCheck(unit);return runWarehouseTransaction(async tx=>{
  if(Object.keys(data).some(k=>!['action','quantity','notes','expectedVersion','idempotencyKey','confirmExcess','occurredAt','loss'].includes(k)))fail('Sólo se admiten campos operativos.',403);
  const key=String(data.idempotencyKey||'').trim(),request=stockRequest({id:Number(id),userId,data});if(!key||key.length>150)fail('Se requiere clave de operación.');
  const [duplicate]=await rows(tx,sql`SELECT * FROM warehouse_production_events WHERE idempotency_key=${key}`);if(duplicate){
   if(stockRequest(JSON.parse(duplicate.request_json||'null'))!==request)fail('La clave ya se usó para otra operación.',409);
   const saved=JSON.parse(duplicate.after_json);return {id:saved.id,completedQty:saved.completed_qty,status:saved.status,duplicated:true};
  }
  const [task]=await rows(tx,sql`SELECT * FROM warehouse_production_tasks WHERE id=${integer(id)} AND business_unit_id=${unit.id}`);if(!task)fail('Tarea no encontrada.',404);
  version(task,data.expectedVersion);if(!['pending','in_progress'].includes(task.status))fail('La tarea ya está cerrada.',409);
  const notes=String(data.notes||'').trim().slice(0,2000),now=cordobaNow();let quantity=0;
  if(!['start','record'].includes(data.action))fail('Acción inválida.');
  if(data.action==='record'){
   const [base]=await rows(tx,sql`SELECT * FROM warehouse_bases WHERE id=${task.base_id}`);
   quantity=task.kind==='packaging'?integer(data.quantity,'Unidades',1):stockQuantity(data.quantity,base.unit);if(!quantity)fail('La cantidad debe ser mayor a cero.');
   if(quantity>task.target_qty-task.completed_qty&&!(data.confirmExcess===true&&notes))fail('El excedente requiere confirmación y justificación.');
   const {WarehouseCatalogService}=await import('./warehouseCatalog.service.js');
   const operation={kind:task.kind,baseId:base.id,expectedVersion:base.version,quantity:data.quantity,reason:notes||`Avance tarea #${task.id}`,idempotencyKey:'task:'+key,...(data.occurredAt?{occurredAt:data.occurredAt}:{})};
   if(task.kind==='packaging'){
    const [p]=await rows(tx,sql`SELECT * FROM warehouse_presentations WHERE id=${task.presentation_id}`);
    operation.lines=[{presentationId:p.id,units:quantity,expectedVersion:p.version}];operation.loss=data.loss??0;delete operation.quantity;
   }else if(task.tacho_id){
    const tacho=await requireTacho(tx,task.tacho_id,base.id);
    operation.tachoId=tacho.id;operation.expectedTachoVersion=tacho.version;
   }else await requireLegacyPool(tx,base);
   await WarehouseCatalogService.operate(unit,operation,userId,employee,tx,true,task.id);
  }
  const done=task.completed_qty+quantity,status=data.action==='record'&&done>=task.target_qty?'completed':'in_progress';
  const [after]=await rows(tx,sql`UPDATE warehouse_production_tasks SET completed_qty=${done},status=${status},active_key=${status==='completed'?null:task.active_key},version=version+1,updated_at=${now} WHERE id=${task.id} AND version=${task.version} RETURNING *`);
  if(!after)fail('La tarea cambió en otra sesión.',409);
  await audit(tx,task,userId,data.action,task,after,notes,quantity,key,request);await syncProductionTasks(tx,unit,[task.base_id]);return {id:task.id,completedQty:done,status};
 });},
 async history(unit,id){unitCheck(unit);const [task]=await rows(db,sql`SELECT id FROM warehouse_production_tasks WHERE id=${integer(id)} AND business_unit_id=${unit.id}`);if(!task)fail('Tarea no encontrada.',404);return rows(db,sql`SELECT id,task_id,user_id,operation,quantity,notes,occurred_at,before_json,after_json FROM warehouse_production_events WHERE task_id=${task.id} ORDER BY id DESC LIMIT 100`);},
};

export async function warehouseOverview(unit){unitCheck(unit);return runWarehouseTransaction(async tx=>{
 const week=activityPeriod('week',cordobaNow().slice(0,10));
 const [counts]=await rows(tx,sql`SELECT COALESCE(SUM(status IN ('confirmed','preparing') AND delivered_at IS NULL),0) pending,COALESCE(SUM(status IN ('confirmed','preparing') AND ready_at IS NOT NULL AND delivered_at IS NULL),0) ready,COALESCE(SUM(status='dispatched' AND delivered_at IS NULL),0) inDelivery,COALESCE(SUM(delivered_at>=${week.start} AND delivered_at<${week.end} AND status<>'cancelled'),0) soldWeek FROM warehouse_orders WHERE business_unit_id=${unit.id}`);
 const production=await WarehouseProductionTasks.list(unit,{},tx);return {week,counts,production};
});}
