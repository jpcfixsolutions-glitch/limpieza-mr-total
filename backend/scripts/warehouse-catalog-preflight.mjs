import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import { client } from '../src/db/client.js';
import { warehouseCatalogReference } from '../src/services/warehouseCatalogReference.js';

// Exclusivamente SELECT/PRAGMA. No importa el ciclo de inicialización ni aplica migraciones.
try {
 const names=new Set((await client.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.map(r=>r.name));
 const report={generatedAt:new Date().toISOString(),sourceImagesPresent:true,photographProductsIdentified:warehouseCatalogReference.rows.length,photographProductsImported:0,legacyProducts:[],legacyLiquids:[],newCatalogCounts:null,warnings:[]};
 if(names.has('business_unit_products'))report.legacyProducts=(await client.execute("SELECT p.id,p.name,p.cod_barra code,p.units_per_pack packUnits,b.stock FROM products p JOIN business_unit_products b ON b.product_id=p.id JOIN business_units u ON u.id=b.business_unit_id WHERE u.code='WAREHOUSE' ORDER BY p.id")).rows.map(r=>({...r,classification:'Requiere conciliación: no se infiere granel ni presentación desde el nombre'}));
 if(names.has('warehouse_liquid_products'))report.legacyLiquids=(await client.execute("SELECT p.id,p.name,p.barcode,COALESCE((SELECT SUM(content_ml) FROM warehouse_liquid_containers c WHERE c.product_id=p.id AND c.location='WAREHOUSE'),0) warehouseMl FROM warehouse_liquid_products p ORDER BY p.id")).rows.map(r=>({...r,classification:'Distribución histórica conservada; requiere vinculación revisada'}));
 if(names.has('warehouse_presentations'))report.newCatalogCounts=(await client.execute("SELECT (SELECT count(*) FROM warehouse_bases) bases,count(*) presentations,(SELECT count(*) FROM warehouse_supplies) supplies FROM warehouse_presentations")).rows[0];
 const codes=new Map();for(const p of [...report.legacyProducts,...report.legacyLiquids]){const code=p.code||p.barcode;if(!code)continue;if(!codes.has(code))codes.set(code,[]);codes.get(code).push({id:p.id,name:p.name});}
 report.duplicateLegacyCodes=[...codes].filter(([,rows])=>rows.length>1).map(([code,rows])=>({code,rows}));
 const current=names.has('warehouse_presentations')?(await client.execute('SELECT id,name,code,barcode FROM warehouse_presentations')).rows:[];
 const imported=names.has('warehouse_catalog_imports')?(await client.execute('SELECT source_key,source_json FROM warehouse_catalog_imports')).rows:[];
 const codeGroups=new Map();
 report.photographRows=warehouseCatalogReference.rows.map(row=>{
  if(row.code){if(!codeGroups.has(row.code))codeGroups.set(row.code,[]);codeGroups.get(row.code).push(row.key);}
  const lower=s=>String(s||'').trim().toLowerCase();
  const matches=[...report.legacyProducts.map(p=>({...p,kind:'traditional'})),...report.legacyLiquids.map(p=>({...p,kind:'liquid'})),...current.map(p=>({...p,kind:'presentation'}))].filter(p=>(row.code&&[p.code,p.barcode].includes(row.code))||[lower(row.name),lower(row.baseName)].includes(lower(p.name))).map(p=>({id:p.id,name:p.name,kind:p.kind}));
  const prior=imported.find(p=>p.source_key===warehouseCatalogReference.source+':'+row.key);
  const warnings=[];
  if(!row.code)warnings.push('Código faltante');
  if(!row.retailPrice)warnings.push('Precio pendiente; no habilita venta gratuita');
  if(Math.round(row.retailPrice*100)*row.packUnits!==Math.round(row.packPrice*100))warnings.push('Precio de pack distinto de unidades × precio unitario');
  if(row.notes)warnings.push(row.notes);
  return {row,matches,status:prior?prior.source_json===JSON.stringify(row)?'imported':'source-conflict':matches.length||row.reviewRequired?'review':'new',warnings};
 });
 report.duplicatePhotographCodes=[...codeGroups].filter(([,keys])=>keys.length>1).map(([code,rows])=>({code,rows}));
 for(const group of report.duplicatePhotographCodes)for(const entry of report.photographRows)if(group.rows.includes(entry.row.key))entry.warnings.push('Código repetido: '+group.code);
 report.photographProductsImported=report.photographRows.filter(r=>r.status==='imported').length;
 report.photographCounts={identified:report.photographRows.length,new:report.photographRows.filter(r=>r.status==='new').length,matched:report.photographRows.filter(r=>r.matches.length).length,review:report.photographRows.filter(r=>r.status==='review'||r.status==='source-conflict'||r.warnings.length).length,missingCodes:report.photographRows.filter(r=>!r.row.code).length,pendingPrices:report.photographRows.filter(r=>!r.row.retailPrice).length};
 report.warnings.push('Transcripción de dos fotografías: 54 presentaciones. Los costos ilustrativos no se cargaron.','La foto no acredita fabricación: modo inicial adquirido envasado, sin stock ni costos. Configurar elaboración y envase explícitamente.','Dos bases K-Otrina requieren confirmar la interpretación del encabezado BASE 1/2 EN 5 LTS.','No se modificó stock, costos, precios ni registros históricos.');
 const output=process.argv.indexOf('--out');
 const json=JSON.stringify(report,null,2);
 if(output>=0){if(!process.argv[output+1])throw Error('Falta la ruta --out.');await writeFile(process.argv[output+1],json,{flag:'wx'});console.log('Informe de conciliación guardado.');}
 else console.log(json);
} finally {client.close();}
