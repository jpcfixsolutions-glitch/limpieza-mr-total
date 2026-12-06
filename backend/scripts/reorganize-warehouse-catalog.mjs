import 'dotenv/config';
import {createClient} from '@libsql/client';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {catalogDigest,phase5Reference,planCatalogReorganization,reorganizeCatalog,restoreCatalogSelectively} from '../src/services/warehouseCatalogReorganization.js';

const arg=key=>process.argv.includes(key)?process.argv[process.argv.indexOf(key)+1]:null;
if(!arg('--database')&&!process.argv.includes('--production'))throw Error('Indicá --database copia.db. Para el entorno configurado existe --production explícito.');
if(arg('--database')&&process.argv.includes('--production'))throw Error('Elegí sólo un destino.');
const manifestPath=arg('--backup-manifest');let manifest,backupData;
const hash=data=>createHash('sha256').update(data).digest('hex');
if(manifestPath){
 manifest=JSON.parse(await readFile(path.resolve(manifestPath),'utf8'));
 if(manifest.integrity!=='ok'||manifest.foreignKeys!=='ok'||!manifest.sourceUnchanged)throw Error('Respaldo sin verificación de integridad.');
 if(hash(await readFile(manifest.database))!==manifest.databaseSha256||hash(await readFile(manifest.catalog))!==manifest.catalogSha256)throw Error('Los archivos de respaldo cambiaron o están incompletos.');
 backupData=JSON.parse(await readFile(manifest.catalog,'utf8'));
 if(arg('--database')&&path.resolve(arg('--database')).toLowerCase()===path.resolve(manifest.database).toLowerCase())throw Error('No se permite modificar el propio respaldo. Usá una copia de ensayo.');
}
const client=createClient(process.argv.includes('--production')?{url:process.env.TURSO_DATABASE_URL,authToken:process.env.TURSO_AUTH_TOKEN}:{url:pathToFileURL(path.resolve(arg('--database'))).href});
try{
 if(arg('--restore')){
  if(!manifest)throw Error('La recuperación requiere --backup-manifest.');
  console.log(JSON.stringify(await restoreCatalogSelectively(client,Number(arg('--restore')))));
 }else{
  const plan=await planCatalogReorganization(client);
  if(!process.argv.includes('--apply')){
   console.log(JSON.stringify({source:plan.source,sourceHash:plan.sourceHash,previewToken:plan.token,identified:plan.identified,previous:plan.previous,families:plan.families,warnings:plan.warnings,productionModified:false},null,2));
  }else{
   if(!manifest)throw Error('Aplicar requiere --backup-manifest y respaldo JSON verificado.');
   const expected={unitId:backupData.unitId};for(const key of Object.keys(plan.current).filter(k=>k!=='unitId'))expected[key]=key==='warehouse_stock_options'?backupData.tables[key].filter(r=>r.business_unit_id===backupData.unitId&&r.type==='category'):backupData.tables[key];
   if(catalogDigest(expected)!==catalogDigest(plan.current)){
    // Repeating the exact operation is allowed; its domain transaction verifies the prior audit.
    const matches=(await client.execute("SELECT r.after_json FROM warehouse_catalog_audit r WHERE r.entity='reorganization' AND NOT EXISTS (SELECT 1 FROM warehouse_catalog_audit s WHERE s.entity='catalog_restore' AND s.entity_id=r.id)")).rows.some(r=>JSON.parse(r.after_json).sourceHash===plan.sourceHash);
    if(!matches)throw Error('El catálogo o las cantidades cambiaron desde el respaldo. Generá un respaldo actualizado.');
   }
   const result=await reorganizeCatalog(client,{reference:phase5Reference,previewToken:arg('--preview-token'),sourceConfirmed:process.argv.includes('--confirm-source'),backup:{verified:true,database:manifest.database,catalog:manifest.catalog,databaseSha256:manifest.databaseSha256,catalogSha256:manifest.catalogSha256}});
   if(arg('--private-report'))await writeFile(path.resolve(arg('--private-report')),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
   const {changes,legacyArchivedProductIds,...publicResult}=result;console.log(JSON.stringify({...publicResult,changesCount:changes.length},null,2));
  }
 }
}finally{client.close();}
