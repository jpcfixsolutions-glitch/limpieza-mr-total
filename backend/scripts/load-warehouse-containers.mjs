import 'dotenv/config';
import {createClient} from '@libsql/client';
import {createHash} from 'node:crypto';
import {access,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {cordobaNow} from '../src/db/timeUtils.js';

// Carga explícita de datos. Sin migraciones ni ejecución automática al iniciar.
const arg=name=>{const index=process.argv.indexOf(name);return index<0?null:process.argv[index+1];};
const applying=process.argv.includes('--apply'),database=arg('--database');
if(applying&&!arg('--expect-plan'))throw Error('Aplicar requiere el hash de un plan previamente revisado: --expect-plan HASH.');
if(arg('--out')){let exists=false;try{await access(arg('--out'));exists=true;}catch{}if(exists)throw Error('El informe de destino ya existe. No se sobrescribe.');}
const client=createClient(database?{url:pathToFileURL(path.resolve(database)).href}:{url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN});
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const quote=name=>'"'+name.replaceAll('"','""')+'"';
const read=async(tx,sql,args=[])=>[...(await tx.execute({sql,args})).rows].map(row=>({...row}));
const title=ml=>'Envase de '+(ml>=1000?String(ml/1000)+' L':ml+' ml');
const marker='Compartido por capacidad';
let tx;
try{
 tx=await client.transaction(applying?'write':'read');
 const tables=(await read(tx,"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map(row=>row.name);
 const before={};for(const table of tables)before[table]=await read(tx,'SELECT * FROM '+quote(table)+' ORDER BY rowid');
 if(!before.business_units.some(u=>u.code==='WAREHOUSE'))throw Error('Falta la unidad Galpón.');
 const bases=new Map(before.warehouse_bases.map(b=>[b.id,b]));
 const groups=new Map(),pending=[];
 for(const p of before.warehouse_presentations.filter(p=>p.active)){
  const reference=JSON.parse(p.reference_json||'{}'),base=bases.get(p.base_id);
  if(reference.capacityPending||base.unit!=='L'){pending.push({id:p.id,name:p.name,reason:'Capacidad sin confirmar'});continue;}
  const ml=p.quantity_per_unit;if(!Number.isSafeInteger(ml)||ml<=0)throw Error('Capacidad inválida en presentación #'+p.id);
  if(!groups.has(ml))groups.set(ml,[]);groups.get(ml).push(p);
 }
 const planned=[...groups].sort(([a],[b])=>a-b).map(([capacityMl,rows])=>{
  const matches=before.warehouse_supplies.filter(s=>s.kind==='container'&&s.capacity_ml===capacityMl&&(s.model===marker||s.name===title(capacityMl)));
  if(matches.length>1||matches.some(s=>!s.active))throw Error('Hay modelos duplicados o inactivos para '+title(capacityMl)+'. No se modifica nada.');
  const existing=matches[0];
  for(const p of rows){const config=JSON.parse(p.cost_config||'{}'),c=config.container||{};
   if(c.supplyId&&c.supplyId!==existing?.id)throw Error('La presentación #'+p.id+' ya tiene otro envase. No se sobrescriben vínculos existentes.');
   if(c.amountCents!=null||(c.quantity!=null&&c.quantity!==1)||c.capSupplyId)throw Error('La presentación #'+p.id+' tiene una composición específica de envase. Requiere revisión.');
  }
  return {capacityMl,name:title(capacityMl),existingId:existing?.id||null,presentationIds:rows.map(p=>p.id)};
 });
 const planHash=digest({before,planned,pending}),report={format:'jpcfix-envases-por-capacidad-v1',planHash,applied:applying,containers:planned,pending,created:0,linked:0,unchanged:0};
 if(applying){
  if(arg('--expect-plan')!==planHash)throw Error('Los datos cambiaron respecto del plan. Generá y revisá un plan nuevo.');
  const now=cordobaNow();
  const audit=async(entity,id,previous,next)=>{await tx.execute({sql:'INSERT INTO warehouse_catalog_audit(entity,entity_id,user_id,before_json,after_json,created_at) VALUES(?,?,NULL,?,?,?)',args:[entity,id,previous?JSON.stringify(previous):null,JSON.stringify({...next,source:'jpcfix-envases-por-capacidad',actorUserId:null}),now]});};
  for(const group of planned){
   let supply=before.warehouse_supplies.find(s=>s.id===group.existingId);
   if(!supply){[supply]=await read(tx,'INSERT INTO warehouse_supplies(name,kind,capacity_ml,model,cost_cents,track_stock,stock_units,active,version,updated_at) VALUES(?,\'container\',?,?,NULL,1,0,1,0,?) RETURNING *',[group.name,group.capacityMl,marker,now]);await audit('supply',supply.id,null,supply);report.created++;}
   group.supplyId=supply.id;
   for(const id of group.presentationIds){const previous=before.warehouse_presentations.find(p=>p.id===id),config=JSON.parse(previous.cost_config||'{}');
    if(config.container?.supplyId===supply.id){report.unchanged++;continue;}
    const nextConfig={...config,container:{...config.container,supplyId:supply.id,quantity:1,amountCents:null,mode:'unit'}};
    const [next]=await read(tx,'UPDATE warehouse_presentations SET cost_config=?,version=version+1,updated_at=? WHERE id=? AND version=? RETURNING *',[JSON.stringify(nextConfig),now,id,previous.version]);
    if(!next)throw Error('Conflicto de versión.');await audit('presentation',id,previous,next);report.linked++;
   }
  }
  // Comprueba todos los datos anteriores antes de confirmar la transacción.
  for(const table of tables){const after=await read(tx,'SELECT * FROM '+quote(table)+' ORDER BY rowid');
   if(table==='warehouse_catalog_audit'){if(digest(after.slice(0,before[table].length))!==digest(before[table]))throw Error('Se alteró auditoría anterior.');continue;}
   if(table==='warehouse_supplies'){if(digest(after.filter(s=>before[table].some(old=>old.id===s.id)))!==digest(before[table]))throw Error('Se alteraron envases existentes.');continue;}
   if(table==='warehouse_presentations'){
    for(const row of after){const old=before[table].find(p=>p.id===row.id);if(!old)throw Error('Se creó una presentación inesperada.');const {cost_config,version,updated_at,...rest}=row,{cost_config:oldConfig,version:oldVersion,updated_at:oldTime,...oldRest}=old;if(digest(rest)!==digest(oldRest))throw Error('Se alteraron datos del producto #'+row.id);if(!planned.some(g=>g.presentationIds.includes(row.id))&&digest(row)!==digest(old))throw Error('Se alteró una presentación ajena al plan.');const c=JSON.parse(cost_config),o=JSON.parse(oldConfig||'{}');delete c.container;delete o.container;if(digest(c)!==digest(o))throw Error('Se alteró otro componente de costo.');}
    continue;
   }
   if(digest(after)!==digest(before[table]))throw Error('Se alteró una tabla ajena al plan: '+table);
  }
  if((await read(tx,'PRAGMA foreign_key_check')).length)throw Error('Falló la verificación de claves foráneas.');
  if((await read(tx,'PRAGMA integrity_check')).some(row=>Object.values(row)[0]!=='ok'))throw Error('Falló la verificación de integridad.');
  report.validation={allOtherTablesUnchanged:true,productPricesAndStockUnchanged:true,otherCostComponentsUnchanged:true,foreignKeys:'ok',integrity:'ok'};
 }
 await tx.commit();tx=null;
 if(arg('--out'))await writeFile(arg('--out'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(report,null,2));
}finally{if(tx)await tx.rollback();client.close();}
