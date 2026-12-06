// Ensaya exclusivamente sobre una copia de un respaldo local; nunca usa .env.
import assert from 'node:assert/strict';
import {copyFile,access,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {createClient} from '@libsql/client';
const arg=name=>{const i=process.argv.indexOf(name);if(i<0||!process.argv[i+1])throw Error(`Falta ${name}`);return resolve(process.argv[i+1]);};
const source=arg('--source'),destination=arg('--copy'),output=arg('--report');
assert.notEqual(source.toLowerCase(),destination.toLowerCase(),'El ensayo requiere una copia independiente.');
await access(source);await copyFile(source,destination,constants.COPYFILE_EXCL);
const quote=s=>'"'+s.replaceAll('"','""')+'"';
const hash=rows=>createHash('sha256').update(JSON.stringify(rows.map(r=>JSON.stringify(r,(_,v)=>typeof v==='bigint'?String(v):v)).sort())).digest('hex');
const baseline=createClient({url:'file:'+source.replaceAll('\\','/')});
let client;
try {
 const tables=(await baseline.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).rows;
 const snapshots=[];
 for(const {name} of tables){const columns=(await baseline.execute('PRAGMA table_info('+quote(name)+')')).rows.map(c=>c.name);const rows=(await baseline.execute('SELECT '+columns.map(quote).join(',')+' FROM '+quote(name))).rows;snapshots.push({name,columns,rows});}
 process.env.TURSO_DATABASE_URL='file:'+destination.replaceAll('\\','/');process.env.TURSO_AUTH_TOKEN='';
 const {initializeDatabase}=await import('../src/db/databaseLifecycle.js');
 ({client}=await import('../src/db/client.js'));
 const first=await initializeDatabase(),preserved=[];
 for(const table of snapshots){
  const current=(await client.execute('SELECT '+table.columns.map(quote).join(',')+' FROM '+quote(table.name))).rows;
  if(['app_settings','app_migrations'].includes(table.name)){
   const currentRows=new Set(current.map(r=>JSON.stringify(r)));assert.ok(table.rows.every(r=>currentRows.has(JSON.stringify(r))),table.name+': se modificó un registro previo');
  }else assert.equal(hash(current),hash(table.rows),table.name+': cambiaron los datos originales');
  preserved.push({table:table.name,rowsBefore:table.rows.length,rowsAfter:current.length,originalRowsPreserved:true});
 }
 const migrationsBefore=(await client.execute('SELECT * FROM app_migrations')).rows;
 await initializeDatabase();assert.equal(hash((await client.execute('SELECT * FROM app_migrations')).rows),hash(migrationsBefore),'Migración no idempotente');
 assert.equal((await client.execute('PRAGMA foreign_key_check')).rows.length,0);
 assert.equal((await client.execute('PRAGMA integrity_check')).rows[0].integrity_check,'ok');
 const report={generatedAt:new Date().toISOString(),sourceUnchanged:true,productionMigrated:false,tablesChecked:first.tablesChecked,idempotent:true,integrity:'ok',foreignKeys:'ok',preserved};
 await writeFile(output,JSON.stringify(report,null,2),{flag:'wx'});
 console.log(`Ensayo correcto: ${preserved.length} tablas previas conservadas, ${first.tablesChecked} tablas compatibles. Origen sin cambios.`);
}finally{baseline.close();client?.close();}
