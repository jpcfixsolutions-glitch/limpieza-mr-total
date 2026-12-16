import {syncProductionTasks,assertCatalogCommitments,assertBulkForPackaging,productionPlan} from './warehouseProductionTasks.js';
import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { db } from '../db/client.js';
import { cordobaNow } from '../db/timeUtils.js';
import { activityDate } from './accountingPeriod.js';
import { runWarehouseTransaction } from './warehouseTransaction.js';
import {readTachos,requireTacho,requireLegacyPool,checkTachoVersion,moveTacho,stockRequest,stockReplay,rememberStock} from './warehouseTachos.service.js';
import { catalogFail as fail, integer, moneyCents, stockQuantity, safeProduct, normalizeCosts, compositionCost, normalizeLevels, suggestedCents, quotePresentation, roundRatio, editorPrice, activePriceRules, presentationCategory, presentationAliases } from './warehouseCatalogRules.js';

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
export function presentationView(p,base,supplies,packType) {
 const config=parse(p.cost_config),levels=parse(p.price_levels);
 const cost=compositionCost({...p,cost_config:config},base,supplies),price=p.retail_cents,reference=parse(p.reference_json);
 return {...p,cost_config:config,price_levels:levels,quantityPrices:activePriceRules(levels),referenceWarnings:reference.warnings||[],baseName:base.name,category:presentationCategory(p,base),variety:base.variety,unit:base.unit,mode:base.mode,
  codeAliases:presentationAliases(p),...(packType?{packTypeName:packType.name}:{}),
  family:reference.family||reference.row?.family||reference.row?.category||presentationCategory(p,base),catalogOrder:reference.order||reference.row?.order||null,capacityPending:!!reference.capacityPending,bulkLinkPending:!!reference.bulkLinkPending&&base.mode!=='bulk',initialStockPending:!!reference.initialStockPending,tachoPending:base.mode==='bulk'&&base.unit==='L'&&!p.tacho_id,
  cost,volume:reference.capacityPending?null:p.quantity_per_unit/(base.unit==='L'?1000:1),equivalent:reference.capacityPending?null:p.stock_units*p.quantity_per_unit/(base.unit==='L'?1000:1),
  gainCents:cost.unitCents===null||price===null?null:price-cost.unitCents,
  profitability:cost.unitCents>0&&price!==null?(price-cost.unitCents)/cost.unitCents*100:null,suggestedCents:suggestedCents(cost.unitCents,p.target_bps),pricePending:price===null};
}
export function operationalCatalog(data) {
 return {bases:data.bases.filter(b=>b.active).map(b=>({id:b.id,name:b.name,category:b.category,variety:b.variety,description:b.description,unit:b.unit,mode:b.mode,stock_qty:b.stock_qty,min_qty:b.min_qty,active:b.active,version:b.version,packaged_qty:b.packaged_qty,total_qty:b.total_qty,reserved_qty:b.reserved_qty,available_qty:b.available_qty,legacy_stock_qty:b.legacy_stock_qty,tachoPending:b.tachoPending})),tachos:data.tachos.filter(t=>t.active),
  supplies:data.supplies.map(s=>({id:s.id,name:s.name,kind:s.kind,capacity_ml:s.capacity_ml,model:s.model,track_stock:s.track_stock,stock_units:s.stock_units,active:s.active,version:s.version})),
  presentations:data.presentations.filter(p=>p.active).map(p=>({id:p.id,base_id:p.base_id,name:p.name,code:p.code,barcode:p.barcode,codeAliases:p.codeAliases,category:p.category,variety:p.variety,baseName:p.baseName,unit:p.unit,mode:p.mode,family:p.family,catalogOrder:p.catalogOrder,capacityPending:p.capacityPending,bulkLinkPending:p.bulkLinkPending,initialStockPending:p.initialStockPending,tacho_id:p.tacho_id,tachoPending:p.tachoPending,quantity_per_unit:p.quantity_per_unit,pack_units:p.pack_units,packTypeName:p.packTypeName,stock_units:p.stock_units,min_units:p.min_units,active:p.active,version:p.version,volume:p.volume,equivalent:p.equivalent,reserved_units:p.reserved_units,available_units:p.available_units,pending_units:p.pending_units})),categories:data.categories};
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
const supplyMap=rows=>new Map(rows.map(row=>[row.id,row]));
async function linkedSupplies(tx,configs) {
 const ids=[...new Set(configs.flatMap(supplyLinks))];
 return ids.length?supplyMap(await tx.all(sql`SELECT * FROM warehouse_supplies WHERE id IN (${sql.join(ids.map(id=>sql`${id}`),sql`,`)} )`)):new Map();
}
function validateConfig(supplies,config,p,base,before) {
 const stored=parse(before?.cost_config);
 for(const key of ['container','label','wrap']) if(config[key].supplyId) {
  const supply=supplies.get(config[key].supplyId);
  if(!supply)fail('Insumo no encontrado.',404);
  const sameSupply=stored[key]?.supplyId===supply.id;
  if((!supply.active&&!sameSupply)||supply.kind!==key)fail('El componente no corresponde al tipo requerido o está inactivo.');
  if(key==='container'&&base.unit==='L'&&supply.capacity_ml&&supply.capacity_ml<p.quantity_per_unit&&(!sameSupply||before.quantity_per_unit!==p.quantity_per_unit||base.unitChanged))fail('La capacidad del envase es menor al contenido de la presentación.');
 }
 if(config.container?.capSupplyId){const cap=supplies.get(config.container.capSupplyId);if(!cap||(!cap.active&&stored.container?.capSupplyId!==cap.id)||cap.kind!=='cap')fail('Seleccioná una tapa activa, sólo si no está incluida en el envase.');}
 if(new Set(supplyLinks(config)).size!==supplyLinks(config).length)fail('Un mismo insumo no se puede contabilizar dos veces.');
}
const catalogPackTypes=(tx,unit)=>tx.all(sql`SELECT id,name,active,version FROM warehouse_catalog_pack_types WHERE business_unit_id=${unit.id} ORDER BY name,id`);

async function checkPresentationHistory(tx,p) {
 const [used]=await tx.all(sql`
  SELECT 1 FROM warehouse_order_items WHERE presentation_id=${p.id}
  UNION ALL SELECT 1 FROM warehouse_production_tasks WHERE presentation_id=${p.id}
  UNION ALL SELECT 1 FROM warehouse_catalog_operations o, json_each(o.snapshot_json,'$.changes') c
    WHERE json_extract(c.value,'$.entity')='presentation' AND json_extract(c.value,'$.id')=${p.id}
  LIMIT 1`);
 if(used||p.stock_units)fail('La capacidad y las unidades por bulto están vinculadas a operaciones. Creá una presentación nueva.');
}

async function presentationDraft(tx,data,before) {
 let base;
 if(before||data.baseId){
  base=await requireRow(tx,'base',before?.base_id??data.baseId);
  if(before&&data.baseId!=null&&Number(data.baseId)!==base.id)fail('La fórmula de una presentación existente se conserva.');
  if(!before&&!base.active)fail('Producto base inactivo.');
 }else{
  if(!data.createBase||!['u','L'].includes(data.unit))fail('Seleccioná cómo se mide el producto.');
  base={name:data.name,unit:data.unit,mode:data.createBulk?'bulk':'purchased',category:data.category||'',raw_cost_cents:null};
 }
 if(data.unit!==undefined&&!['u','L'].includes(data.unit))fail('Seleccioná Litros o Unidades.');
 if(data.unit&&data.unit!==base.unit){
  if(!before||base.mode!=='purchased')fail('La unidad debe coincidir con la fórmula.');
  const [shared]=await tx.all(sql`SELECT 1 FROM warehouse_presentations WHERE base_id=${base.id} AND id!=${before.id}
    UNION ALL SELECT 1 FROM warehouse_catalog_operations WHERE base_id=${base.id}
    UNION ALL SELECT 1 FROM warehouse_production_tasks WHERE base_id=${base.id} LIMIT 1`);
  if(shared||base.stock_qty||base.min_qty)fail('La unidad está vinculada a otras presentaciones o movimientos.');
  base={...base,unit:data.unit,unitChanged:true};
 }
 const reference=parse(before?.reference_json);
 const preserveCapacity=reference.capacityPending&&!base.unitChanged&&data.volume==='';
 const quantity=preserveCapacity?before.quantity_per_unit:stockQuantity(data.volume,base.unit);
 if(!quantity)fail('La presentación debe contener una cantidad mayor a cero.');
 const p={quantity_per_unit:quantity,pack_units:integer(data.packUnits,'Unidades por bulto',1),cost_config:normalizeCosts(data.costConfig)};
 if(before&&(base.unitChanged||before.quantity_per_unit!==quantity||before.pack_units!==p.pack_units))await checkPresentationHistory(tx,before);
 const supplies=await linkedSupplies(tx,[p.cost_config]);
 validateConfig(supplies,p.cost_config,p,base,before);
 return {base,p,supplies,reference,preserveCapacity};
}

function editorPrices(data,before,pack,cost) {
 const retail=editorPrice(moneyCents(data.retailPrice),cost.unitCents,data.marginBps);
 if(retail===0)fail('El precio de venta por unidad debe ser mayor a cero.');
 const targetBps=data.marginBps==null?before?.target_bps??0:Math.max(0,integer(data.marginBps,'Rentabilidad',-9999));
 if(!Array.isArray(data.priceLevels))fail('Precios por cantidad inválidos.');
 const active=normalizeLevels(data.priceLevels.map(row=>({...row,active:true,
  priceCents:editorPrice(row.priceCents,row.kind==='packs'?cost.packCents:cost.unitCents,row.marginBps),
  targetBps:row.marginBps??row.targetBps,
 })),pack);
 return {retail,targetBps,levels:[...active,...(before?parse(before.price_levels).filter(row=>row.active===false):[])]};
}
async function inspectCostImpact(tx,entity,row,data) {
 const affected=entity==='base'?await tx.all(sql`SELECT * FROM warehouse_presentations WHERE base_id=${row.id} ORDER BY id`):await tx.all(sql`SELECT * FROM warehouse_presentations WHERE json_extract(cost_config,'$.container.capSupplyId')=${row.id} OR json_extract(cost_config,'$.container.supplyId')=${row.id} OR json_extract(cost_config,'$.label.supplyId')=${row.id} OR json_extract(cost_config,'$.wrap.supplyId')=${row.id} ORDER BY id`);
 const baseIds=[...new Set(affected.map(p=>p.base_id))];
 const baseRows=entity==='base'?[row]:baseIds.length?await tx.all(sql`SELECT * FROM warehouse_bases WHERE id IN (${sql.join(baseIds.map(id=>sql`${id}`),sql`,`)})`):[];
 const bases=new Map(baseRows.map(base=>[base.id,base]));
 const supplies=await linkedSupplies(tx,affected.map(p=>parse(p.cost_config)));
 const next=entity==='base'?{...row,raw_cost_cents:moneyCents(data.rawCost)}:{...row,cost_cents:moneyCents(data.cost)};
 const nextSupplies=new Map(supplies);
 if(entity==='supply')nextSupplies.set(row.id,next);
 const changes=affected.map(p=>{
  const base=bases.get(p.base_id),before=compositionCost(p,base,supplies);
  const after=compositionCost(p,entity==='base'?next:base,nextSupplies);
  return {id:p.id,name:p.name,version:p.version,beforeCents:before.unitCents,afterCents:after.unitCents};
 });
 const token=createHash('sha256').update(JSON.stringify({entity,id:row.id,version:row.version,next,changes})).digest('hex');
 return {impact:{changes,token,count:changes.length},affected,bases,supplies:nextSupplies};
}
export async function costImpact(tx,entity,id,data) {
 const {impact}=await inspectCostImpact(tx,entity,await requireRow(tx,entity,id),data);
 return impact;
}

export const WarehouseCatalogService={
 async list(unit,tx=db,{includeBalances=true}={}) {
  assertCatalogUnit(unit);
  if(tx===db)return runWarehouseTransaction(executor=>this.list(unit,executor,{includeBalances}));
  const data=await catalogRows(tx),byBase=new Map(data.bases.map(b=>[b.id,b])),packTypes=await catalogPackTypes(tx,unit);
  const byPackType=new Map(packTypes.map(type=>[type.id,type]));
  const supplies=supplyMap(data.supplies),packagedByBase=new Map();
  const presentations=data.presentations.map(p=>{
   packagedByBase.set(p.base_id,(packagedByBase.get(p.base_id)??0)+safeProduct(p.stock_units,p.quantity_per_unit));
   return presentationView(p,byBase.get(p.base_id),supplies,byPackType.get(p.pack_type_id));
  });
  const tachos=await readTachos(tx),byFormula=new Map();
  for(const tacho of tachos){const group=byFormula.get(tacho.base_id)??[];group.push(tacho);byFormula.set(tacho.base_id,group);}
  const bases=data.bases.map(b=>{
   const packaged=packagedByBase.get(b.id)??0,related=byFormula.get(b.id)??[];
   const stock=b.stock_qty+related.reduce((total,t)=>total+t.stock_ml,0);
   return {...b,legacy_stock_qty:b.stock_qty,stock_qty:stock,packaged_qty:packaged,total_qty:stock+packaged,
    tachoPending:b.unit==='L'&&b.mode==='bulk'&&(!related.some(t=>t.active)||b.stock_qty>0||presentations.some(p=>p.base_id===b.id&&p.active&&p.tachoPending))};
  });
  const plan=includeBalances?await productionPlan(tx,unit):{stock:[],bulk:[],tachos:[]};
  const stockBalances=new Map(plan.stock.map(balance=>[balance.presentationId,balance]));
  const bulkBalances=new Map(plan.bulk.map(balance=>[balance.baseId,balance]));
  for(const p of presentations){const balance=stockBalances.get(p.id);Object.assign(p,{reserved_units:balance?.reservedUnits||0,available_units:balance?.availableUnits??p.stock_units,pending_units:balance?.pendingUnits||0});}
  for(const b of bases){const balance=bulkBalances.get(b.id);Object.assign(b,{reserved_qty:balance?.reservedQty||0,available_qty:balance?.availableQty??b.stock_qty});}
  const categories=(await tx.all(sql`SELECT name FROM warehouse_stock_options WHERE type='category' AND active=1 AND business_unit_id=${unit.id} ORDER BY name`)).map(c=>c.name);
  const categoryOptions=[...new Set([...categories,...bases.filter(b=>b.active).map(b=>b.category)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
  const productCategories=[...new Set([...categoryOptions,...presentations.filter(p=>p.active).map(p=>p.category)].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
  const tachoBalances=new Map(plan.tachos.map(t=>[t.tachoId,t]));
  return {bases,tachos:tachos.map(t=>({...t, ...tachoBalances.get(t.id)})),supplies:data.supplies,presentations,categories:productCategories,categoryOptions,packTypes};
 },
 async savePackType(unit,data,userId,id) {
  assertCatalogUnit(unit);
  return runWarehouseTransaction(async tx=>{
   const [before]=id?await tx.all(sql`SELECT * FROM warehouse_catalog_pack_types WHERE id=${integer(id,'Tipo de bulto',1)} AND business_unit_id=${unit.id}`):[];
   if(id&&!before)fail('Tipo de bulto no encontrado.',404);
   if(before)version(before,data.expectedVersion);
   if(data.active!==undefined&&typeof data.active!=='boolean')fail('Estado inválido.');
   if(typeof (data.name??before?.name)!=='string')fail('Ingresá el nombre del tipo de bulto.');
   const label=name(data.name??before?.name),key=label.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es').replace(/\s+/g,' ');
   const active=data.active===undefined?before?.active??1:Number(data.active);
   const [duplicate]=await tx.all(sql`SELECT id FROM warehouse_catalog_pack_types WHERE business_unit_id=${unit.id} AND name_key=${key} AND id!=${before?.id??0}`);
   if(duplicate)fail('Ya existe un tipo de bulto con ese nombre.',409);
   const [row]=before?await tx.all(sql`UPDATE warehouse_catalog_pack_types SET name=${label},name_key=${key},active=${active},version=version+1 WHERE id=${before.id} AND version=${before.version} RETURNING *`)
    :await tx.all(sql`INSERT INTO warehouse_catalog_pack_types(business_unit_id,name,name_key,active) VALUES(${unit.id},${label},${key},${active}) RETURNING *`);
   if(!row)fail('El tipo cambió en otra sesión.',409);
   await audit(tx,'pack-type',row.id,before,row,userId);
   return row;
  });
 },
 async preview(unit,entity,id,data) {assertCatalogUnit(unit);return costImpact(db,entity,id,data);},
 async costPreview(unit,data) {
  assertCatalogUnit(unit);
  const before=data.presentationId?await requireRow(db,'presentation',data.presentationId):null;
  const {base,p,supplies}=await presentationDraft(db,data,before);
  const cost=compositionCost(p,base,supplies);
  return {...cost,suggestedCents:suggestedCents(cost.unitCents,integer(data.targetBps??0)),suggestedPackCents:suggestedCents(cost.packCents,integer(data.targetBps??0))};
 },
 async save(unit,entity,data,userId,id=null,executor=null) {
  assertCatalogUnit(unit);
  const transact=executor?operation=>operation(executor):runWarehouseTransaction;
  return transact(async tx=>{
   if(data.active!==undefined&&typeof data.active!=='boolean'||data.trackStock!==undefined&&typeof data.trackStock!=='boolean')fail('Estado o control de stock inválido.');
   const before=id?await requireRow(tx,entity,id):null;
   const containerEdit=entity==='supply'&&data.stockUnits!==undefined;
   const stockUnits=containerEdit?integer(data.stockUnits,'Stock de envases'):null;
   let containerSaveKey;
   if(containerEdit){
    if(data.kind!=='container'||(before&&!before.active))fail('Seleccioná un envase disponible.');
    if(typeof data.saveKey!=='string'||!/^[-\w]{16,80}$/.test(data.saveKey))fail('La edición necesita una clave válida.');
    containerSaveKey=`${userId}:${data.saveKey}`;
    if(!before||before.version!==data.expectedVersion){
     const [receipt]=await tx.all(sql`SELECT entity_id FROM warehouse_catalog_audit WHERE entity='supply' AND user_id=${userId}
      AND ${before?sql`entity_id=${before.id}`:sql`before_json IS NULL`}
      AND json_extract(after_json,'$.containerSaveKey')=${containerSaveKey} LIMIT 1`);
     if(receipt)return {...(before??await requireRow(tx,'supply',receipt.entity_id)),refreshCatalog:!!before};
    }
   }
   if(before)version(before,data.expectedVersion);
   const now=cordobaNow();let values,impactData,editorView,fixedConversions=[],creationReceipt;
   if(entity==='base') {
    if(!['L','u'].includes(data.unit)||!['bulk','purchased'].includes(data.mode))fail('Unidad o modalidad inválida.');
    if(before&&(data.active===false||before.unit!==data.unit||before.mode!==data.mode)){
     const tachos=await readTachos(tx,[before.id]);
     if(tachos.some(t=>t.active)||tachos.length&&(before.unit!==data.unit||before.mode!==data.mode))fail('La fórmula tiene tachos asociados. Revisá su estado antes de cambiarla.',409);
    }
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
    if(data.kind==='container'&&data.active===false&&(before?.stock_units||stockUnits>0))fail('El envase tiene stock. Registrá la salida antes de eliminarlo.',409);
   } else if(entity==='presentation') {
    let createKey;
    if(before&&(data.initialPackaging!==undefined||data.initialReceipt!==undefined))fail('La carga inicial se registra al crear el producto.');
    if(data.initialPackaging!==undefined&&data.initialReceipt!==undefined)fail('Elegí elaboración propia o ingreso de mercadería comprada.');
    if(!before&&(data.initialPackaging!==undefined||data.initialReceipt!==undefined)&&!data.createKey)fail('Se requiere una clave de alta.');
    if(!before&&data.createKey!==undefined){
     if(typeof data.createKey!=='string'||!/^[-\w]{16,80}$/.test(data.createKey))fail('Clave de alta inválida.');
     createKey=`${userId}:${data.createKey}`;
     creationReceipt={key:`presentation:${createKey}`,request:stockRequest(data)};
     const replay=await stockReplay(tx,creationReceipt.key,creationReceipt.request);
     if(replay)return replay;
     const [existing]=await tx.all(sql`SELECT * FROM warehouse_presentations WHERE create_key=${createKey}`);
     if(existing){
      if(data.initialPackaging!==undefined||data.initialReceipt!==undefined)fail('La clave ya corresponde a un alta anterior.',409);
      return existing;
     }
    }
    const {base,p,supplies,reference,preserveCapacity}=await presentationDraft(tx,data,before);
    const tachoId=data.tachoId===undefined ? before?.tacho_id??null : data.tachoId===''||data.tachoId===null ? null : integer(data.tachoId,'Tacho',1);
    if(tachoId){
     if(base.unit!=='L'||base.mode!=='bulk'||!base.id)fail('El tacho se vincula a una fórmula en litros.');
     if(data.active!==false||tachoId!==before?.tacho_id)await requireTacho(tx,tachoId,base.id);
    }else if(base.unit==='L'&&base.mode==='bulk'&&(before?.tacho_id||(!before&&(data.tachoId!==undefined||(base.id&&(await readTachos(tx,[base.id])).length))))){
     fail('Seleccioná un tacho activo de la fórmula.');
    }
    let packType,changedBase;
    const productName=name(data.name),code=String((data.editorPricing?before?.code:data.code??before?.code)??'').trim().slice(0,100);
    if(data.barcode!=null&&typeof data.barcode!=='string')fail('Ingresá el código de barras como texto.');
    const barcode=String(data.barcode===undefined?before?.barcode??'':data.barcode??'').trim();
    if(barcode.length>100)fail('El código de barras admite hasta 100 caracteres.');
    const category=data.category===undefined?before?.category_override??null:String(data.category).trim();
    if(category&&(!base.id||category!==presentationCategory(before??{},base)&&category!==base.category)){
     const [option]=await tx.all(sql`SELECT 1 FROM warehouse_stock_options WHERE business_unit_id=${unit.id} AND type='category' AND name=${category} AND active=1
      UNION ALL SELECT 1 FROM warehouse_bases WHERE category=${category} AND active=1 LIMIT 1`);
     if(!option)fail('Seleccioná una categoría del Galpón.');
    }
    const packTypeId=data.packTypeId===undefined?before?.pack_type_id??null:data.packTypeId==null||data.packTypeId===''?null:integer(data.packTypeId,'Tipo de bulto',1);
    if(packTypeId){
     [packType]=await tx.all(sql`SELECT name,active FROM warehouse_catalog_pack_types WHERE business_unit_id=${unit.id} AND id=${packTypeId}`);
     if(!packType||!packType.active&&before?.pack_type_id!==packTypeId)fail('Seleccioná un tipo de bulto activo del Galpón.');
    }
    const stored=normalizeCosts(parse(before?.cost_config));
    if(before&&data.editorPricing){
     fixedConversions=['raw','label','wrap','labor'].filter(k=>{
      const prior=stored[k],next=p.cost_config[k];
      return (k==='raw'&&prior.mode==='volume'||prior.supplyId||prior.mode==='pack'||prior.quantity!==1)&&
       !next.supplyId&&next.mode!=='volume'&&next.mode!=='pack'&&next.quantity===1;
     });
     if(fixedConversions.some(k=>!Array.isArray(data.fixedConversions)||!data.fixedConversions.includes(k)))fail('Confirmá la conversión a importe fijo antes de guardar.');
    }
    let pricing;
    if(data.editorPricing){
     const cost=compositionCost(p,base,supplies);
     pricing=editorPrices(data,before,p.pack_units,cost);
    }else{
     pricing={retail:moneyCents(data.retailPrice),targetBps:integer(data.targetBps??0),levels:normalizeLevels(data.priceLevels||[],p.pack_units)};
    }
    if(!base.id){
     const [created]=await tx.all(sql`INSERT INTO warehouse_bases(name,category,unit,mode,created_at,updated_at) VALUES(${productName},${category??''},${base.unit},${base.mode},${now},${now}) RETURNING *`);
     base.id=created.id;
     changedBase=created;
     await audit(tx,'base',created.id,null,created,userId);
    }else if(base.unitChanged){
     const original=await requireRow(tx,'base',base.id);
     const [updated]=await tx.all(sql`UPDATE warehouse_bases SET unit=${base.unit},version=version+1,updated_at=${now} WHERE id=${base.id} AND version=${base.version} RETURNING *`);
     if(!updated)fail('El producto base cambió en otra sesión.',409);
     await audit(tx,'base',updated.id,original,updated,userId);
     changedBase=updated;
    }
    const aliases=[...new Set([...(before?presentationAliases(before):[]),before?.code,before?.barcode].filter(value=>value&&value!==barcode&&value!==code))];
    const categoryOverride=before&&category===presentationCategory(before,base)?before.category_override:category;
    values={base_id:base.id,tacho_id:tachoId,name:productName,code,barcode:barcode||null,barcode_aliases:JSON.stringify(aliases),category_override:categoryOverride,pack_type_id:packTypeId,quantity_per_unit:p.quantity_per_unit,pack_units:p.pack_units,min_units:integer(data.minStock??0),cost_config:JSON.stringify(p.cost_config),retail_cents:pricing.retail>0?pricing.retail:null,target_bps:pricing.targetBps,price_levels:JSON.stringify(pricing.levels),...(createKey?{create_key:createKey}:{})};
    if(reference.capacityPending&&!preserveCapacity&&(base.unit==='L'||base.unitChanged))values.reference_json=JSON.stringify({...reference,capacityPending:false});
    editorView={base:changedBase??base,supplies,packType,changedBase};
   } else fail('Entidad inválida.');
   if(before&&((entity==='base'&&before.raw_cost_cents!==values.raw_cost_cents)||(entity==='supply'&&before.cost_cents!==values.cost_cents))) {
    impactData=await inspectCostImpact(tx,entity,before,data);
    const {impact}=impactData;
    if(data.impactToken!==impact.token){
     if(containerEdit&&impact.count)return {requiresConfirmation:true,impact};
     if(!containerEdit)fail('Revisá la vista previa de presentaciones afectadas antes de cambiar el costo.',409);
    }
   }
   values.active=data.active===false?0:1;
   const metadataChanged=!containerEdit||!before||Object.entries(values).some(([key,value])=>before[key]!==value);
   if(!metadataChanged&&stockUnits===before.stock_units)return before;
   values.updated_at=now;
   let result;
   if(!metadataChanged)result=before;
   else if(before) {
    values.version=before.version+1;
    const assignments=Object.entries(values).map(([k,v])=>sql`${sql.raw(k)}=${v}`);
    [result]=await tx.all(sql`UPDATE ${sql.raw(tables[entity])} SET ${sql.join(assignments,sql`, `)} WHERE id=${before.id} AND version=${before.version} RETURNING *`);
    if(!result)fail('El registro cambió en otra sesión.',409);
   } else {
    if(entity!=='supply')values.created_at=now;
    [result]=await tx.all(sql`INSERT INTO ${sql.raw(tables[entity])} (${sql.join(Object.keys(values).map(k=>sql.raw(k)),sql`, `)}) VALUES(${sql.join(Object.values(values).map(v=>sql`${v}`),sql`, `)}) RETURNING *`);
   }
   if(containerEdit&&stockUnits!==result.stock_units){
    const movement=await WarehouseCatalogService.operate(unit,{kind:'supply-adjust',supplyId:result.id,
     units:stockUnits,expectedVersion:result.version,reason:'Ajuste físico de envases desde Stock',
     idempotencyKey:'container-save:'+containerSaveKey},userId,false,tx,true);
    const change=movement.changes[0];
    result={...result,stock_units:change.after,version:change.version,updated_at:movement.occurredAt??now};
   }
   if(entity==='presentation'&&(data.initialPackaging!==undefined||data.initialReceipt!==undefined)){
    const packaging=data.initialPackaging!==undefined;
    const units=integer(packaging?data.initialPackaging?.units:data.initialReceipt,'Unidades',1);
    if(packaging&&(!result.tacho_id||editorView.base.mode!=='bulk'))fail('El alta con envasado necesita un tacho activo.');
    if(!packaging&&editorView.base.mode!=='purchased')fail('El ingreso inicial en unidades corresponde a mercadería comprada.');
    const operation=packaging ? {
     kind:'packaging',baseId:result.base_id,expectedVersion:editorView.base.version,
     lines:[{presentationId:result.id,units,expectedVersion:result.version}],
     tachoVersions:{[result.tacho_id]:data.initialPackaging.expectedTachoVersion},loss:data.initialPackaging.loss??0,
    } : {kind:'receipt',presentationId:result.id,units,expectedVersion:result.version};
    await WarehouseCatalogService.operate(unit,{...operation,idempotencyKey:`initial:${creationReceipt.key}`,
     reason:packaging?'Envasado al crear presentación':'Ingreso inicial de mercadería comprada'},userId,false,tx,true);
    result=await requireRow(tx,'presentation',result.id);
   }
   await audit(tx,entity,result.id,before,{...result,impact:impactData?.impact??null,
    ...(containerSaveKey?{containerSaveKey}:{}),...(fixedConversions.length?{fixedConversions}:{})},userId);
   const affectedPresentations=editorView?[{...presentationView(result,editorView.base,editorView.supplies,editorView.packType),packTypeName:editorView.packType?.name??null}]:
    impactData?.affected.map(p=>presentationView(p,entity==='base'?result:impactData.bases.get(p.base_id),impactData.supplies))??[];
   const planningChanged=entity==='presentation'&&(before?.tacho_id!==result.tacho_id||data.initialPackaging!==undefined||data.initialReceipt!==undefined);
   if(planningChanged)await syncProductionTasks(tx,unit,[...new Set([result.base_id,before?.base_id].filter(Boolean))]);
   const response={...result,affectedPresentations,...(editorView?.changedBase?{base:editorView.changedBase}:{}),...(planningChanged?{refreshCatalog:true}:{})};
   if(creationReceipt)await rememberStock(tx,creationReceipt.key,creationReceipt.request,response);
   return response;
  });
 },
 async archiveContainer(unit,id,expectedVersion,userId) {
  assertCatalogUnit(unit);
  return runWarehouseTransaction(async tx=>{
   const before=await requireRow(tx,'supply',id);
   if(before.kind!=='container')fail('El insumo no es un envase.',404);
   if(before.stock_units>0)fail('El envase tiene stock. Registrá la salida antes de eliminarlo.',409);
   if(!before.active)return before;
   version(before,expectedVersion);
   const [result]=await tx.all(sql`UPDATE warehouse_supplies SET active=0,version=version+1,updated_at=${cordobaNow()}
    WHERE id=${before.id} AND version=${before.version} AND stock_units=0 RETURNING *`);
   if(!result)fail('El envase cambió. Actualizá el stock y volvé a intentar.',409);
   await audit(tx,'supply',result.id,before,{...result,action:'archive'},userId);
   return result;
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
  const now=cordobaNow(),entered=data.occurredAt?String(data.occurredAt).replace('T',' '):now;
  activityDate(entered.slice(0,10));if(!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(entered))fail('Fecha u hora inválida (Córdoba).');
  const occurred=entered.length===16 ? (entered===now.slice(0,16)?now:entered+':00') : entered;
  const request=stockRequest({...data,actorUserId:userId});
  const transact=executor?fn=>fn(executor):runWarehouseTransaction;
  return transact(async tx=>{
   const [duplicate]=await tx.all(sql`SELECT * FROM warehouse_catalog_operations WHERE idempotency_key=${data.idempotencyKey}`);
   if(duplicate){
    if(stockRequest(parse(duplicate.request_json))!==request)fail('La clave ya corresponde a otra operación.',409);
    return {id:duplicate.id,...(duplicate.result_json?parse(duplicate.result_json):{}),duplicated:true};
   }
   const [taskContext]=taskId?await tx.all(sql`SELECT * FROM warehouse_production_tasks WHERE id=${taskId} AND business_unit_id=${unit.id} AND status IN ('pending','in_progress') AND kind=${data.kind} AND base_id=${data.baseId}`):[];
   const orderContext=data.orderId&&data.presentationId&&['receipt','loss','adjust'].includes(data.kind)?await tx.all(sql`SELECT i.id FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id WHERE o.id=${integer(data.orderId,'Pedido',1)} AND o.business_unit_id=${unit.id} AND o.delivered_at IS NULL AND o.status NOT IN ('draft','cancelled') AND i.presentation_id=${integer(data.presentationId,'Presentación',1)} AND i.removed_at IS NULL AND i.operational_status IN ('preparing','ready')`):[];
   const archivedBaseAllowed=!!taskContext;
   const changes=[];let base=null;
   const batchCost=async (formula,qty)=>{
    if(data.kind!=='production'||data.batchCost===undefined||data.batchCost==='')return {};
    if(employee)fail('El costo de lote es exclusivo del administrador.',403);
    const cents=moneyCents(data.batchCost,false),cost=roundRatio(cents,formula.unit==='L'?1000:1,qty);
    const impact=await costImpact(tx,'base',formula.id,{rawCost:cost/100});
    if(impact.token!==data.costImpactToken)fail('Revisá el costo unitario del lote y las presentaciones afectadas.',409);
    await audit(tx,'base',formula.id,formula,{...formula,raw_cost_cents:cost,batchCostCents:cents,yieldQty:qty,impact},userId);
    return {raw_cost_cents:cost};
   };
   const updateBalance=async(entity,row,column,after,extra={})=>{
    if(!Number.isSafeInteger(after)||after<0)fail(entity==='supply'?`Stock insuficiente de ${row.name}.`:'Stock insuficiente o cantidad inválida.',409);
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
    if(!Array.isArray(data.lines)||!data.lines.length||data.lines.length>100||data.lines.some(line=>!line||typeof line!=='object'||Array.isArray(line)))fail('Seleccioná las presentaciones a envasar.');
    const requestedIds=data.lines.map(l=>integer(l.presentationId,'Presentación',1));
    const requested=await tx.all(sql`SELECT * FROM warehouse_presentations WHERE id IN (${sql.join(requestedIds.map(id=>sql`${id}`),sql`,`)})`);
    const linkedIds=[...new Set(requested.flatMap(p=>supplyLinks(parse(p.cost_config))))];
    const supplyRows=linkedIds.length?await tx.all(sql`SELECT * FROM warehouse_supplies WHERE id IN (${sql.join(linkedIds.map(id=>sql`${id}`),sql`,`)})`):[];
    const seen=new Set(),supplies=new Map(),sources=new Map(),packages=[];
    for(const line of data.lines) {
     const p=requested.find(p=>p.id===Number(line.presentationId));if(!p)fail('Presentación no encontrada.',404);version(p,line.expectedVersion);
     if(seen.has(p.id)||p.base_id!==base.id||(!p.active&&taskContext?.presentation_id!==p.id))fail('La presentación es repetida, inactiva o corresponde a otro producto base.');seen.add(p.id);
     if(parse(p.reference_json).capacityPending)fail('Confirmá la capacidad de la presentación antes de envasar.');
     const units=integer(line.units,'Unidades a envasar',1),volume=safeProduct(units,p.quantity_per_unit);
     const tachoId=p.tacho_id??null;
     if(!sources.has(tachoId)){
      const tacho=tachoId?await requireTacho(tx,tachoId,base.id):null;
      if(tacho&&data.tachoVersions!==undefined)checkTachoVersion(tacho,data.tachoVersions?.[tachoId]);
      sources.set(tachoId,{tacho,consumed:0,loss:0,lines:[]});
     }
     const source=sources.get(tachoId);
     source.consumed+=volume;
     source.lines.push({presentationId:p.id,name:p.name,units,volumePerUnitMl:base.unit==='L'?p.quantity_per_unit:null,volumeMl:base.unit==='L'?volume:null});
     const config=parse(p.cost_config);
     for(const component of ['container','label','wrap']) {
      const c=config[component];if(!c?.supplyId)continue;
      const linked=supplyRows.find(s=>s.id===c.supplyId);if(!linked?.active)fail('Un insumo asociado está inactivo.');
      if(!linked.track_stock)continue;
      const required=component==='wrap'&&c.mode==='pack'?Math.ceil(units/p.pack_units)*(c.quantity||1):safeProduct(units,c.quantity||1);
      const previous=supplies.get(linked.id);supplies.set(linked.id,{supply:linked,units:(previous?.units||0)+required});
     }
     if(config.container?.capSupplyId){const cap=supplyRows.find(s=>s.id===config.container.capSupplyId);if(!cap?.active)fail('La tapa asociada está inactiva.');if(cap.track_stock){const previous=supplies.get(cap.id);supplies.set(cap.id,{supply:cap,units:(previous?.units||0)+safeProduct(units,config.container.capQuantity||1)});}}
     packages.push({p,units});
    }
    const loss=stockQuantity(data.loss??0,base.unit);
    if(loss){
     const lossSource=data.lossTachoId==='legacy'?null:data.lossTachoId?integer(data.lossTachoId,'Tacho de la merma',1):sources.size===1?sources.keys().next().value:undefined;
     if(!sources.has(lossSource))fail('Indicá de qué tacho salió la merma.');
     sources.get(lossSource).loss=loss;
    }
    const plan=await productionPlan(tx,unit,[base.id]);
    for(const {tacho,consumed,loss:sourceLoss,lines} of sources.values()){
     if(!Number.isSafeInteger(consumed+sourceLoss))fail('Cantidad fuera de rango.');
     assertBulkForPackaging(plan,base,tacho,lines,consumed+sourceLoss);
    }
    for(const {tacho,consumed,loss:sourceLoss,lines} of sources.values()){
     if(tacho){
      const changed=await moveTacho(tx,tacho,-(consumed+sourceLoss),{kind:'packaging',reason,userId,occurredAt:occurred,
       details:{presentations:lines,lossMl:sourceLoss}});
      changes.push({entity:'tacho',id:tacho.id,baseId:base.id,before:tacho.stock_ml,after:changed.stock_ml,version:changed.version});
     }else await updateBalance('base',base,'stock_qty',base.stock_qty-consumed-sourceLoss);
    }
    for(const {p,units} of packages)await updateBalance('presentation',p,'stock_units',p.stock_units+units);
    for(const {supply,units} of supplies.values())await updateBalance('supply',supply,'stock_units',supply.stock_units-units);
   } else if(data.presentationId) {

    const p=await requireRow(tx,'presentation',data.presentationId);version(p,data.expectedVersion);if(!p.active&&!orderContext.length)fail('Presentación inactiva; sólo puede ajustarse desde su pedido activo.');
    const units=integer(data.units,'Unidades',data.kind==='adjust'?0:1);
    const after=data.kind==='loss'?p.stock_units-units:data.kind==='adjust'?units:p.stock_units+units;
    if(data.kind==='production')fail('La elaboración se registra sobre un producto base.');
    if(data.kind==='receipt'&&p.tacho_id)fail('Usá Envasar para registrar unidades recién elaboradas o Ajustar envasadas para corregir el conteo.',409);
    await updateBalance('presentation',p,'stock_units',after);
   } else if(data.tachoId) {
    if(!['production','receipt','loss'].includes(data.kind))fail('Usá Reponer litros o Registrar salida para cambiar el saldo del tacho.');
    const tacho=await requireTacho(tx,data.tachoId,data.baseId?integer(data.baseId,'Fórmula',1):null);
    base=await requireRow(tx,'base',tacho.base_id);
    checkTachoVersion(tacho,data.expectedTachoVersion);
    const qty=stockQuantity(data.quantity);
    if(!qty)fail('La cantidad debe ser mayor a cero.');
    const delta=data.kind==='loss'?-qty:qty;
    if(delta<0&&qty<=tacho.stock_ml)await assertCatalogCommitments(tx,unit,'tacho',tacho.id,tacho.stock_ml+delta);
    if(data.kind==='production'&&data.batchCost!==undefined&&data.batchCost!==''){
     version(base,data.expectedVersion);
     await updateBalance('base',base,'stock_qty',base.stock_qty,await batchCost(base,qty));
    }
    const updated=await moveTacho(tx,tacho,delta,{kind:data.kind,reason,userId,occurredAt:occurred});
    changes.push({entity:'tacho',id:tacho.id,baseId:base.id,before:tacho.stock_ml,after:updated.stock_ml,version:updated.version});
   } else {
    base=await requireRow(tx,'base',data.baseId);version(base,data.expectedVersion);
    if((!base.active&&!archivedBaseAllowed)||base.mode!=='bulk')fail('El producto no utiliza stock a granel.');
    await requireLegacyPool(tx,base);
    const qty=stockQuantity(data.quantity,base.unit);if(!qty&&data.kind!=='adjust')fail('La cantidad debe ser mayor a cero.');
    await updateBalance('base',base,'stock_qty',data.kind==='loss'?base.stock_qty-qty:data.kind==='adjust'?qty:base.stock_qty+qty,await batchCost(base,qty));
   }
   const [operation]=await tx.all(sql`INSERT INTO warehouse_catalog_operations(operation,base_id,user_id,occurred_at,reason,request_json,snapshot_json,idempotency_key) VALUES(${data.kind},${base?.id||null},${userId},${occurred},${reason},${request},${JSON.stringify({changes,actorUserId:userId,loss:data.loss||0})},${data.idempotencyKey}) RETURNING id`);
   let balances;
   if(!skipPlanning){const baseIds=base?[base.id]:[],presentationIds=changes.filter(c=>c.entity==='presentation').map(c=>c.id);if(presentationIds.length&&!base){const affected=await tx.all(sql`SELECT DISTINCT base_id FROM warehouse_presentations WHERE id IN (${sql.join(presentationIds.map(id=>sql`${id}`),sql`,`)})`);baseIds.push(...affected.map(p=>p.base_id));}if(baseIds.length){const plan=await syncProductionTasks(tx,unit,[...new Set(baseIds)]);balances={stock:plan.stock,bulk:plan.bulk};}}
   const result={id:operation.id,changes,balances,occurredAt:occurred,...(changes.some(c=>c.entity==='tacho'||c.entity==='base')?{refreshCatalog:true}:{})};
   await tx.run(sql`UPDATE warehouse_catalog_operations SET result_json=${JSON.stringify(result)} WHERE id=${operation.id}`);
   return result;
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
