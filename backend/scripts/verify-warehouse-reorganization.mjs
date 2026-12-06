import 'dotenv/config';
import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {client,db} from '../src/db/client.js';
import {WarehouseCatalogService,operationalCatalog} from '../src/services/warehouseCatalog.service.js';
import {archivedWarehouseProducts} from '../src/services/warehouseCatalogArchive.js';
import {phase5Reference,catalogDigest} from '../src/services/warehouseCatalogReorganization.js';

const arg=name=>process.argv[process.argv.indexOf(name)+1];
if(!process.argv.includes('--backup')||!process.argv.includes('--report'))throw Error('Uso: --backup respaldo.db --report verificacion.json. Sólo lectura.');
const source=createClient({url:pathToFileURL(path.resolve(arg('--backup'))).href});
const quote=value=>'"'+value.replaceAll('"','""')+'"';
try{
 const tables=(await source.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).rows.map(r=>r.name);
 const queries=tables.map(table=>'SELECT * FROM '+quote(table));
 const [before,after]=await Promise.all([source.batch(queries,'read'),client.batch(queries,'read')]);
 const preserved=[];
 for(let i=0;i<tables.length;i++){
  const table=tables[i],rows=before[i].rows,latest=after[i].rows,key=rows[0]?.id!==undefined?'id':rows[0]?.key!==undefined?'key':null;
  const indexed=key?new Map(latest.map(row=>[row[key],row])):new Map(latest.map(row=>[catalogDigest({...row}),row]));
  for(const row of rows){const found=indexed.get(key?row[key]:catalogDigest({...row}));assert.ok(found,'Fila original ausente: '+table);const original={...row},current=Object.fromEntries(Object.keys(row).map(k=>[k,found[k]]));
   if(table==='warehouse_liquid_products'){delete original.archived;delete current.archived;delete original.version;delete current.version;}
   if(table==='warehouse_stock_options'&&row.type==='category'&&row.business_unit_id===2){delete original.active;delete current.active;delete original.version;delete current.version;}
   assert.equal(catalogDigest(original),catalogDigest(current),'Cambio inesperado en '+table+' #'+(row[key]??'registro'));
  }
  preserved.push({table,originalRows:rows.length,preserved:true});
 }
 const unit=(await client.execute("SELECT id FROM business_units WHERE code='WAREHOUSE'")).rows[0],data=await WarehouseCatalogService.list({id:unit.id,code:'WAREHOUSE'}),active=data.presentations.filter(p=>p.active);
 assert.equal(active.length,54);assert.deepEqual(data.categories,['Envasados']);
 for(const row of phase5Reference.rows){const p=active.find(p=>p.name===row.name);assert.ok(p,row.name);assert.equal(p.code,row.code);assert.equal(p.pack_units,row.packUnits);assert.equal(p.retail_cents,row.retailPrice>0?Math.round(row.retailPrice*100):null);assert.equal(p.price_levels.find(p=>p.name==='Bulto catálogo')?.priceCents??null,row.packPrice>0?Math.round(row.packPrice*100):null);assert.equal(p.family,row.family);assert.equal(p.catalogOrder,row.order);if(row.capacityPending){assert.equal(p.volume,null);assert.equal(p.unit,'u');}else assert.equal(p.volume,row.volume);}
 const worker=operationalCatalog(data);assert.equal(worker.presentations.length,54);
 const safe=value=>{if(value&&typeof value==='object')for(const [key,child]of Object.entries(value)){assert.ok(!/cost|price|retail|profit|margin|money/i.test(key),key);safe(child);}};safe(worker);
 assert.equal((await client.execute('PRAGMA integrity_check')).rows[0].integrity_check,'ok');assert.equal((await client.execute('PRAGMA foreign_key_check')).rows.length,0);
 const report={verifiedAt:new Date().toISOString(),environment:'configured-database',readOnlyVerification:true,activePresentations:active.length,bases:data.bases.filter(b=>b.active).length,categories:data.categories,families:[...new Set(active.sort((a,b)=>a.catalogOrder-b.catalogOrder).map(p=>p.family))],archivedTraditionalMemberships:(await archivedWarehouseProducts(db,unit.id)).size,archivedLiquids:Number((await client.execute('SELECT count(*) n FROM warehouse_liquid_products WHERE archived=1')).rows[0].n),unknownCosts:active.filter(p=>p.cost.unitCents===null).length,initialStockPending:active.filter(p=>p.initialStockPending).length,unconfirmedCapacities:active.filter(p=>p.capacityPending).map(p=>p.name),zeroPricesBlocked:active.filter(p=>p.retail_cents===null).map(p=>p.name),employeeProjection:'no-economic-fields',integrity:'ok',foreignKeys:'ok',preserved};
 await writeFile(path.resolve(arg('--report')),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({verified:true,active:54,categories:data.categories,protectedTables:preserved.length,initialStockPending:report.initialStockPending,unknownCosts:report.unknownCosts}));
}finally{source.close();client.close();}
