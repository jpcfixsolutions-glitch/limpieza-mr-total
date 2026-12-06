import {createHash} from 'node:crypto';
import {warehouseCatalogReference} from './warehouseCatalogReference.js';

const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
export const catalogDigest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const digest=catalogDigest;
const quote=name=>'"'+name.replaceAll('"','""')+'"';
const read=async(client,sql,args=[])=>[...(await client.execute({sql,args})).rows].map(r=>({...r}));
const now=()=>new Date().toISOString();
export const phase5Reference={source:'jpcfix-envasados-fase5',photographSource:warehouseCatalogReference.source,rows:warehouseCatalogReference.rows.map((r,index)=>({
 ...r,category:'Envasados',order:index+1,
 family:r.category==='Detergentes'?'Detergentes x 5 litros':r.category==='Desodorantes desinfectantes para pisos'&&r.volume===5?'Desodorantes x 5 litros':r.category==='Suavizantes'&&r.volume===5?'Suavizantes x 5 litros':r.category==='Silicona al solvente'?'Silicona al solvente Premium':r.category==='Jabones líquidos para ropa Ariel'?'Jabón líquido para ropa Ariel':r.category==='Jabones líquidos para ropa Skip'?'Jabón líquido para ropa Skip':r.category==='Líquidos para lampazos siliconados'?'Líquido para lampazos siliconado':r.category,
 // These two rows establish a pack of commercial units, not a confirmed capacity.
 ...(r.reviewRequired?{volume:null,unit:'u',capacityPending:true}:{}),
}))};

async function snapshot(client){
 const unit=(await read(client,"SELECT id FROM business_units WHERE code='WAREHOUSE'"))[0];if(!unit)throw Error('Falta la unidad Galpón.');
 const result={unitId:unit.id};
 for(const table of ['warehouse_bases','warehouse_presentations','warehouse_catalog_imports','warehouse_liquid_products','warehouse_liquid_containers'])result[table]=await read(client,'SELECT * FROM '+quote(table)+' ORDER BY '+(table==='warehouse_catalog_imports'?'source_key':'id'));
 result.business_unit_products=await read(client,'SELECT * FROM business_unit_products WHERE business_unit_id=? ORDER BY id',[unit.id]);
 result.warehouse_stock_options=await read(client,"SELECT * FROM warehouse_stock_options WHERE business_unit_id=? AND type='category' ORDER BY id",[unit.id]);
 return result;
}
export async function planCatalogReorganization(client,reference=phase5Reference){
 if(reference.rows.length!==54||new Set(reference.rows.map(r=>r.key)).size!==54)throw Error('La referencia debe acreditar las 54 filas únicas; revisá las fotografías.');
 const current=await snapshot(client),hash=digest(reference);
 return {source:reference.source,sourceHash:hash,token:digest({reference,current}),identified:reference.rows.length,
  previous:{traditional:current.business_unit_products.length,liquids:current.warehouse_liquid_products.length,presentations:current.warehouse_presentations.length,bases:current.warehouse_bases.length},
  warnings:reference.rows.filter(r=>r.capacityPending||!r.code||!r.retailPrice||r.packPrice!==r.packUnits*r.retailPrice).map(r=>({key:r.key,name:r.name,missingCode:!r.code,capacityPending:!!r.capacityPending,pricePending:!r.retailPrice,independentPackPrice:r.packPrice!==r.packUnits*r.retailPrice})),
  families:[...new Set(reference.rows.map(r=>r.family))],current};
}
const metadata={warehouse_bases:['active','category'],warehouse_presentations:['active','name','code','barcode','pack_units','retail_cents','price_levels','reference_json'],warehouse_liquid_products:['archived'],business_unit_products:['is_available'],warehouse_stock_options:['active']};
async function patch(client,table,row,values,changes){
 const before={},after={};for(const [key,value] of Object.entries(values))if(row[key]!==value){before[key]=row[key];after[key]=value;}
 if(!Object.keys(after).length)return;
 const keys=Object.keys(after);await client.execute({sql:'UPDATE '+quote(table)+' SET '+keys.map(k=>quote(k)+'=?').join(',')+(table==='business_unit_products'?'':',version=version+1')+' WHERE id=?',args:[...keys.map(k=>after[k]),row.id]});
 changes.push({table,id:row.id,before,after});Object.assign(row,after);
}
export async function reorganizeCatalog(client,{reference=phase5Reference,previewToken,backup,sourceConfirmed=false}={}){
 if(!sourceConfirmed)throw Error('Falta confirmar que la referencia corresponde a las dos fotografías solicitadas.');
 if(!backup?.verified||!backup.databaseSha256||!backup.catalogSha256)throw Error('Falta un respaldo completo y una exportación verificados.');
 const tx=await client.transaction('write');
 try{
  const report=await planCatalogReorganization(tx,reference);
  const previous=await read(tx,"SELECT id,after_json FROM warehouse_catalog_audit WHERE entity='reorganization' ORDER BY id DESC");
  for(const run of previous){const data=JSON.parse(run.after_json);if(data.sourceHash===report.sourceHash&&!(await read(tx,"SELECT id FROM warehouse_catalog_audit WHERE entity='catalog_restore' AND entity_id=?",[run.id])).length){await tx.commit();return {...data,runId:run.id,idempotent:true};}}
  if(previewToken!==report.token)throw Error('El catálogo cambió desde la vista previa. Generá otro plan y respaldo.');
  const s=report.current,changes=[],created={bases:[],presentations:[],categories:[]},used=new Set(),baseIds=new Set();let reused=0;
  for(const r of reference.rows){
   const quantity=r.capacityPending?1:Math.round(r.volume*(r.unit==='L'?1000:1));
   const matches=s.warehouse_presentations.filter(p=>{const b=s.warehouse_bases.find(b=>b.id===p.base_id);return !used.has(p.id)&&p.name.trim().toLowerCase()===r.name.trim().toLowerCase()&&p.code===r.code&&p.pack_units===r.packUnits&&p.quantity_per_unit===quantity&&b?.unit===r.unit&&(!r.capacityPending||JSON.parse(p.reference_json||'{}').capacityPending);});
   if(matches.length>1)throw Error('Coincidencia múltiple: '+r.name+'. Requiere revisión antes de reutilizar identificadores.');
   const linked=s.warehouse_catalog_imports.find(i=>i.source_key===reference.source+':'+r.key),confirmed=linked&&s.warehouse_presentations.find(p=>p.id===linked.presentation_id&&p.name===r.name&&p.code===r.code&&p.pack_units===r.packUnits&&!JSON.parse(p.reference_json||'{}').capacityPending);
   let p=matches.length===1?matches[0]:r.capacityPending?confirmed:null,b=p?s.warehouse_bases.find(b=>b.id===p.base_id):null;
   if(!b){const matches=s.warehouse_bases.filter(b=>b.name===r.baseName&&b.variety===r.variety&&b.unit===r.unit);if(matches.length===1)b=matches[0];}
   if(!b){b=(await read(tx,'INSERT INTO warehouse_bases(name,category,variety,unit,mode,created_at,updated_at) VALUES(?,?,?,?,?,?,?) RETURNING *',[r.baseName,'Envasados',r.variety,r.unit,'purchased',now(),now()]))[0];s.warehouse_bases.push(b);created.bases.push(b.id);}
   await patch(tx,'warehouse_bases',b,{category:'Envasados',active:1},changes);baseIds.add(b.id);
   const ref={source:reference.source,photographSource:reference.photographSource,row:r,family:r.family,order:r.order,capacityPending:!!r.capacityPending&&!confirmed,bulkLinkPending:p?!!JSON.parse(p.reference_json||'{}').bulkLinkPending:created.bases.includes(b.id),initialStockPending:!p,warnings:[...(r.notes?[r.notes]:[]),...(!r.code?['Código faltante']:[]),...(r.capacityPending?['Capacidad pendiente: no se interpreta la dilución del encabezado']:[])]};
   const levels=r.packPrice>0?[{name:'Bulto catálogo',kind:'packs',minQuantity:1,minUnits:r.packUnits,priceCents:Math.round(r.packPrice*100),targetBps:0,active:true}]:[];
   const values={active:1,name:r.name,code:r.code,barcode:r.code||null,pack_units:r.packUnits,retail_cents:r.retailPrice>0?Math.round(r.retailPrice*100):null,price_levels:JSON.stringify([...(p?JSON.parse(p.price_levels).filter(l=>l.name!=='Bulto catálogo'):[]),...levels]),reference_json:JSON.stringify(ref)};
   if(p){ref.initialStockPending=JSON.parse(p.reference_json||'{}').initialStockPending||false;values.reference_json=JSON.stringify(ref);await patch(tx,'warehouse_presentations',p,values,changes);reused++;}
   else{p=(await read(tx,'INSERT INTO warehouse_presentations(base_id,name,code,barcode,quantity_per_unit,pack_units,retail_cents,price_levels,reference_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) RETURNING *',[b.id,r.name,r.code,r.code||null,quantity,r.packUnits,values.retail_cents,values.price_levels,values.reference_json,now(),now()]))[0];s.warehouse_presentations.push(p);created.presentations.push(p.id);}
   used.add(p.id);
   await tx.execute({sql:'INSERT INTO warehouse_catalog_imports(source_key,presentation_id,source_json,imported_at) VALUES(?,?,?,?) ON CONFLICT(source_key) DO UPDATE SET presentation_id=excluded.presentation_id,source_json=excluded.source_json',args:[reference.source+':'+r.key,p.id,JSON.stringify(r),now()]});
  }
  for(const p of s.warehouse_presentations)if(!used.has(p.id))await patch(tx,'warehouse_presentations',p,{active:0},changes);
  for(const b of s.warehouse_bases)if(!baseIds.has(b.id))await patch(tx,'warehouse_bases',b,{active:0},changes);
  for(const p of s.warehouse_liquid_products)await patch(tx,'warehouse_liquid_products',p,{archived:1},changes);
  let category=s.warehouse_stock_options.find(c=>c.name==='Envasados');
  if(!category){category=(await read(tx,"INSERT INTO warehouse_stock_options(business_unit_id,type,name,name_key,active,version) VALUES(?,'category','Envasados','envasados',1,0) RETURNING *",[s.unitId]))[0];created.categories.push(category.id);}else await patch(tx,'warehouse_stock_options',category,{active:1},changes);
  for(const c of s.warehouse_stock_options)await patch(tx,'warehouse_stock_options',c,{active:c.id===category.id?1:0},changes);
  const result={operation:'reorganize',unitId:s.unitId,legacyArchivedProductIds:s.business_unit_products.map(p=>p.product_id),source:reference.source,sourceHash:report.sourceHash,created,reused,imported:created.presentations.length,activePresentations:used.size,categories:['Envasados'],archived:{presentations:changes.filter(c=>c.table==='warehouse_presentations'&&c.after.active===0).length,traditional:s.business_unit_products.filter(p=>p.is_available).length,liquids:changes.filter(c=>c.table==='warehouse_liquid_products').length},changes,backup,createdAt:now()};
  const event=(await read(tx,"INSERT INTO warehouse_catalog_audit(entity,entity_id,before_json,after_json,created_at) VALUES('reorganization',0,?,?,?) RETURNING id",[JSON.stringify(report.previous),JSON.stringify(result),now()]))[0];
  if((await read(tx,'PRAGMA foreign_key_check')).length)throw Error('Referencias inválidas: se cancela la reorganización.');
  await tx.commit();return {...result,runId:event.id,idempotent:false};
 }catch(error){await tx.rollback();throw error;}finally{tx.close();}
}

export async function restoreCatalogSelectively(client,runId){
 const tx=await client.transaction('write');
 try{
  if((await read(tx,"SELECT id FROM warehouse_catalog_audit WHERE entity='catalog_restore' AND entity_id=?",[runId])).length){await tx.commit();return {idempotent:true,runId};}
  const event=(await read(tx,"SELECT after_json FROM warehouse_catalog_audit WHERE entity='reorganization' AND id=?",[runId]))[0];if(!event)throw Error('No existe el ensayo de reorganización solicitado.');
  const run=JSON.parse(event.after_json),changes=[];
  for(const change of [...run.changes].reverse()){
   if(!metadata[change.table]||Object.keys(change.before).some(k=>!metadata[change.table].includes(k)))throw Error('El historial contiene campos no recuperables.');
   const row=(await read(tx,'SELECT * FROM '+quote(change.table)+' WHERE id=?',[change.id]))[0];
   if(!row||Object.entries(change.after).some(([k,v])=>row[k]!==v))throw Error('Conflicto de recuperación en '+change.table+' #'+change.id+'. No se sobrescriben cambios posteriores.');
   await patch(tx,change.table,row,change.before,changes);
  }
  for(const [kind,table] of [['presentations','warehouse_presentations'],['bases','warehouse_bases'],['categories','warehouse_stock_options']])for(const id of run.created[kind]){const row=(await read(tx,'SELECT * FROM '+quote(table)+' WHERE id=?',[id]))[0];if(row)await patch(tx,table,row,{active:0},changes);}
  await tx.execute({sql:"INSERT INTO warehouse_catalog_audit(entity,entity_id,after_json,created_at) VALUES('catalog_restore',?,?,?)",args:[runId,JSON.stringify({operation:'selective_restore',changes,preservesStockAndLaterOperations:true}),now()]});
  await tx.commit();return {runId,restored:changes.length,idempotent:false,preservesStockAndLaterOperations:true};
 }catch(error){await tx.rollback();throw error;}finally{tx.close();}
}
