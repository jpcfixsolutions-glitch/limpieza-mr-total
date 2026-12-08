import { sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { db } from '../db/client.js';
import { cordobaNow } from '../db/timeUtils.js';
import { runWarehouseTransaction } from './warehouseTransaction.js';
import { catalogRows, assertCatalogUnit } from './warehouseCatalog.service.js';
import { catalogFail as fail, integer, stockQuantity, moneyCents, presentationAliases } from './warehouseCatalogRules.js';

async function plan(unit,data,tx=db) {
 assertCatalogUnit(unit);
 if(typeof data.source!=='string'||!data.source.trim()||data.source.length>100||!Array.isArray(data.rows)||!data.rows.length||data.rows.length>2000)fail('Indicá fuente y filas de catálogo (hasta 2000).');
 const current=await catalogRows(tx),imports=await tx.all(sql`SELECT * FROM warehouse_catalog_imports`);
 const legacy=await tx.all(sql`SELECT p.name,p.cod_barra code FROM business_unit_products b JOIN products p ON p.id=b.product_id WHERE b.business_unit_id=${unit.id}`);
 const legacyLiquids=await tx.all(sql`SELECT id,name,barcode code FROM warehouse_liquid_products`);
 const seen=new Set(),codes=new Map();
 const rows=data.rows.map((row,index)=>{
  if(!row.key||!row.name||!row.baseName||!row.category||!['L','u'].includes(row.unit))fail('Cada fila requiere key, name, baseName, category y unit.');
  const key=data.source+':'+String(row.key);if(seen.has(key))fail('La referencia de fila se repite.');seen.add(key);
  const quantity=row.capacityPending&&row.unit==='u'&&row.volume===null?1:stockQuantity(row.volume,row.unit),pack=integer(row.packUnits,'Unidades por bulto',1);if(!quantity)fail('Capacidad inválida.');
  const retail=moneyCents(row.retailPrice),packPrice=moneyCents(row.packPrice),code=String(row.code||''),barcode=String(row.barcode||'');
  const warnings=[];
  if(row.notes)warnings.push(String(row.notes));
  if(!code&&!barcode)warnings.push('Código faltante');
  if(!retail)warnings.push('Precio unitario pendiente');
  if(packPrice!==null&&retail!==null&&packPrice!==retail*pack)warnings.push('Precio por pack distinto de unidades × precio unitario');
  const previous=imports.find(i=>i.source_key===key);
  const matches=current.presentations.filter(p=>[code,barcode].filter(Boolean).some(c=>c===p.barcode||presentationAliases(p).includes(c))||p.name.trim().toLowerCase()===String(row.name).trim().toLowerCase());
  const legacyMatches=[...legacy.map(p=>({...p,kind:'traditional'})),...legacyLiquids.map(p=>({...p,kind:'liquid'}))].filter(p=>((code||barcode)&&[code,barcode].filter(Boolean).includes(p.code))||p.name.trim().toLowerCase()===String(row.name).trim().toLowerCase()||p.name.trim().toLowerCase()===String(row.baseName).trim().toLowerCase());
  const changed=previous&&previous.source_json!==JSON.stringify(row);
  const status=previous?changed?'source-conflict':'imported':matches.length||legacyMatches.length||row.reviewRequired?'review':'new';
  for(const c of [code,barcode].filter(Boolean)){if(!codes.has(c))codes.set(c,[]);codes.get(c).push(index);}
  return {key,row,quantity,pack,retail:retail>0?retail:null,packPrice:packPrice>0?packPrice:null,status,matches:matches.map(p=>({id:p.id,name:p.name})),legacyMatches,warnings};
 });
 const duplicates=[...codes].filter(([,indices])=>new Set(indices).size>1).map(([code,indices])=>({code,rows:[...new Set(indices)]}));
 for(const d of duplicates)for(const i of d.rows)rows[i].warnings.push('Código repetido: '+d.code);
 const token=createHash('sha256').update(JSON.stringify({rows,existing:current.presentations.map(p=>[p.id,p.version])})).digest('hex');
 return {rows,duplicates,token,counts:{identified:rows.length,new:rows.filter(r=>r.status==='new').length,imported:rows.filter(r=>r.status==='imported').length,review:rows.filter(r=>['review','source-conflict'].includes(r.status)||r.warnings.length).length}};
}
export const WarehouseCatalogImport={
 preview:(unit,data)=>plan(unit,data),
 async apply(unit,data,userId){return runWarehouseTransaction(async tx=>{
  const report=await plan(unit,data,tx);if(report.token!==data.previewToken)fail('La conciliación cambió. Volvé a generar la vista previa.',409);
  let imported=0;const now=cordobaNow();
  for(const entry of report.rows){
   if(entry.status==='imported'||data.resolutions?.[entry.key]==='skip')continue;
   if(entry.status==='source-conflict')fail('La fuente ya importada cambió: requiere conciliación sin sobrescritura.',409);
   if(entry.status==='review'&&data.resolutions?.[entry.key]!=='create')fail('Hay filas que requieren resolución explícita.',409);
   const r=entry.row;
   let base=currentBase(await tx.all(sql`SELECT * FROM warehouse_bases`),r);
   if(!base)[base]=await tx.all(sql`INSERT INTO warehouse_bases(name,category,variety,unit,mode,created_at,updated_at) VALUES(${String(r.baseName).trim()},${r.category},${r.variety||''},${r.unit},${r.mode==='purchased'?'purchased':'bulk'},${now},${now}) RETURNING *`);
   const levels=entry.packPrice===null?[]:[{name:'Bulto catálogo',kind:'packs',minQuantity:1,minUnits:entry.pack,priceCents:entry.packPrice,targetBps:0,active:true}];
   const [p]=await tx.all(sql`INSERT INTO warehouse_presentations(base_id,name,code,barcode,quantity_per_unit,pack_units,retail_cents,price_levels,reference_json,created_at,updated_at) VALUES(${base.id},${r.name},${String(r.code||'')},${r.barcode||null},${entry.quantity},${entry.pack},${entry.retail},${JSON.stringify(levels)},${JSON.stringify({source:data.source,row:r,warnings:entry.warnings,...(r.family?{family:r.family,order:r.order,capacityPending:!!r.capacityPending,bulkLinkPending:true,initialStockPending:true}:{})})},${now},${now}) RETURNING id`);
   await tx.run(sql`INSERT INTO warehouse_catalog_imports(source_key,presentation_id,source_json,imported_at) VALUES(${entry.key},${p.id},${JSON.stringify(r)},${now})`);
   await tx.run(sql`INSERT INTO warehouse_catalog_audit(entity,entity_id,user_id,after_json,created_at) VALUES('presentation',${p.id},${userId},${JSON.stringify({operation:'import',source:entry.key,reference:r})},${now})`);imported++;
  }
  return {...report,imported};
 });},
};
function currentBase(rows,r){return rows.find(b=>b.name===String(r.baseName).trim()&&b.variety===(r.variety||'')&&b.category===r.category&&b.unit===r.unit&&b.mode===(r.mode==='purchased'?'purchased':'bulk'));}
