import {createClient} from '@libsql/client';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const argument=key=>process.argv[process.argv.indexOf(key)+1];
if(!process.argv.includes('--database')||!process.argv.includes('--out'))throw Error('Uso: --database respaldo.db --out .backups/catalogo.json');
const source=path.resolve(argument('--database')),out=path.resolve(argument('--out'));
const hash=buffer=>createHash('sha256').update(buffer).digest('hex');
const sourceHash=hash(await readFile(source));
const client=createClient({url:pathToFileURL(source).href});
try{
 const integrity=(await client.execute('PRAGMA integrity_check')).rows;
 if(integrity.some(row=>Object.values(row)[0]!=='ok')||(await client.execute('PRAGMA foreign_key_check')).rows.length)throw Error('El respaldo no superó la integridad. No se exportó.');
 const names=new Set((await client.execute("SELECT name FROM sqlite_master WHERE type='table'")).rows.map(r=>r.name));
 const unit=(await client.execute("SELECT id FROM business_units WHERE code='WAREHOUSE'")).rows[0];if(!unit)throw Error('No existe la unidad Galpón.');
 const tables={};
 for(const table of ['warehouse_bases','warehouse_presentations','warehouse_supplies','warehouse_catalog_imports','warehouse_stock_options','warehouse_liquid_products','warehouse_liquid_containers','warehouse_production_tasks'])if(names.has(table))tables[table]=(await client.execute('SELECT * FROM "'+table+'" ORDER BY id'.replace(' ORDER BY id',table==='warehouse_catalog_imports'?' ORDER BY source_key':' ORDER BY id'))).rows;
 tables.business_unit_products=(await client.execute({sql:'SELECT * FROM business_unit_products WHERE business_unit_id=? ORDER BY id',args:[unit.id]})).rows;
 tables.products=(await client.execute({sql:'SELECT p.* FROM products p JOIN business_unit_products b ON b.product_id=p.id WHERE b.business_unit_id=? ORDER BY p.id',args:[unit.id]})).rows;
 for(const table of ['categories','price_groups','pack_types','product_price_tiers'])if(names.has(table))tables[table]=(await client.execute('SELECT * FROM "'+table+'"')).rows;
 const data={format:'jpcfix-warehouse-catalog-backup-v1',createdAt:new Date().toISOString(),source:source,sourceSha256:sourceHash,unitId:unit.id,tables};
 const encoded=JSON.stringify(data,null,2)+'\n';await writeFile(out,encoded,{flag:'wx',mode:0o600});
 if(JSON.parse(await readFile(out,'utf8')).sourceSha256!==sourceHash||hash(await readFile(source))!==sourceHash)throw Error('Falló la verificación del archivo exportado o cambió el respaldo.');
 const manifest={createdAt:data.createdAt,database:source,databaseSha256:sourceHash,catalog:out,catalogSha256:hash(encoded),integrity:'ok',foreignKeys:'ok',sourceUnchanged:true,counts:Object.fromEntries(Object.entries(tables).map(([table,rows])=>[table,rows.length]))};
 await writeFile(out+'.manifest.json',JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({backupVerified:true,counts:manifest.counts,catalogExport:out}));
}finally{client.close();}
