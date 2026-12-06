import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {copyFile,readFile,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {catalogDigest,phase5Reference,planCatalogReorganization,reorganizeCatalog,restoreCatalogSelectively} from '../src/services/warehouseCatalogReorganization.js';
const arg=name=>process.argv[process.argv.indexOf(name)+1];
if(!process.argv.includes('--source')||!process.argv.includes('--copy')||!process.argv.includes('--report'))throw Error('Uso: --source respaldo.db --copy nuevo-ensayo.db --report informe.json');
const source=path.resolve(arg('--source')),copy=path.resolve(arg('--copy')),output=path.resolve(arg('--report'));
if(source===copy)throw Error('El destino debe ser una copia independiente.');
const sha=buffer=>createHash('sha256').update(buffer).digest('hex'),sourceHash=sha(await readFile(source));
await copyFile(source,copy,constants.COPYFILE_EXCL);
const client=createClient({url:pathToFileURL(copy).href}),original=createClient({url:pathToFileURL(source).href});
const read=async(c,query)=>(await c.execute(query)).rows.map(r=>({...r}));
const escaped=name=>'"'+name.replaceAll('"','""')+'"';
try{
 const tables=await read(original,"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
 const backup={verified:true,database:source,databaseSha256:sourceHash,catalogSha256:'isolated-rehearsal'};
 const plan=await planCatalogReorganization(client),run=await reorganizeCatalog(client,{previewToken:plan.token,backup,sourceConfirmed:true});
 assert.equal(run.activePresentations,54);
 assert.equal((await reorganizeCatalog(client,{previewToken:plan.token,backup,sourceConfirmed:true})).idempotent,true);
 const recovery=await restoreCatalogSelectively(client,run.runId);assert.equal((await restoreCatalogSelectively(client,run.runId)).idempotent,true);
 const preserved=[];
 for(const {name}of tables){
  const before=await read(original,'SELECT * FROM '+escaped(name)),after=await read(client,'SELECT * FROM '+escaped(name));
  const key=name==='app_settings'?'key':name==='warehouse_catalog_imports'?'source_key':'id';
  for(const row of before){const found=after.find(a=>row[key]===undefined?catalogDigest(a)===catalogDigest(row):a[key]===row[key]);assert.ok(found,'Falta una fila original en '+name);const expected={...row},actual=Object.fromEntries(Object.keys(row).map(k=>[k,found[k]]));if(['warehouse_bases','warehouse_presentations','warehouse_liquid_products','warehouse_stock_options'].includes(name)){delete expected.version;delete actual.version;}assert.equal(catalogDigest(expected),catalogDigest(actual),'Cambió una fila histórica de '+name);}
  preserved.push({table:name,originalRows:before.length,preserved:true});
 }
 const next=await planCatalogReorganization(client),final=await reorganizeCatalog(client,{previewToken:next.token,backup,sourceConfirmed:true});assert.equal(final.activePresentations,54);assert.equal(final.created.presentations.length,0);
 process.env.TURSO_DATABASE_URL=pathToFileURL(copy).href;process.env.TURSO_AUTH_TOKEN='';
 const {WarehouseCatalogService,operationalCatalog}=await import('../src/services/warehouseCatalog.service.js');
 const data=await WarehouseCatalogService.list({id:next.current.unitId,code:'WAREHOUSE'});
 await writeFile(copy+'.admin-preview.json',JSON.stringify(data),{flag:'wx',mode:0o600});await writeFile(copy+'.employee-preview.json',JSON.stringify(operationalCatalog(data)),{flag:'wx',mode:0o600});
 const codes=new Map();for(const row of phase5Reference.rows)if(row.code){if(!codes.has(row.code))codes.set(row.code,[]);codes.get(row.code).push(row.name);}
 assert.equal((await read(client,'PRAGMA integrity_check'))[0].integrity_check,'ok');assert.equal((await read(client,'PRAGMA foreign_key_check')).length,0);assert.equal(sha(await readFile(source)),sourceHash);
 const {changes,legacyArchivedProductIds,backup:privateBackup,...importSummary}=run;
 const report={generatedAt:new Date().toISOString(),environment:'isolated-copy',productionModified:false,sourceUnchanged:true,sourceSha256:sourceHash,import:importSummary,repeatImport:'idempotent',recovery,repeatRecovery:'idempotent',reimportReusesAllIds:final.reused,integrity:'ok',foreignKeys:'ok',preserved,
  issues:{missingCodes:phase5Reference.rows.filter(r=>!r.code).map(r=>r.name),duplicateCodes:[...codes].filter(([,rows])=>rows.length>1).map(([code,products])=>({code,products})),zeroPrices:phase5Reference.rows.filter(r=>!r.retailPrice).map(r=>r.name),independentPackPrices:phase5Reference.rows.filter(r=>r.packPrice!==r.retailPrice*r.packUnits).map(r=>({name:r.name,unitPrice:r.retailPrice,unitsPerPack:r.packUnits,packPrice:r.packPrice})),unconfirmedCapacities:phase5Reference.rows.filter(r=>r.capacityPending).map(r=>r.name),pendingCosts:data.presentations.filter(p=>p.active&&p.cost.unitCents===null).length,pendingInitialStock:data.presentations.filter(p=>p.active&&p.initialStockPending).length},
  previewFiles:{admin:copy+'.admin-preview.json',employee:copy+'.employee-preview.json'}};
 await writeFile(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({tablesPreserved:preserved.length,active:54,imported:run.imported,reused:run.reused,recovery:'verified',sourceUnchanged:true,report:output}));
 const {client:dbClient}=await import('../src/db/client.js');dbClient.close();
}finally{client.close();original.close();}
