import 'dotenv/config';
import { createClient } from '@libsql/client';
import { mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { client as source } from '../src/db/client.js';

const quote=name=>'"'+name.replaceAll('"','""')+'"';
const outIndex=process.argv.indexOf('--out');
if(outIndex<0||!process.argv[outIndex+1])throw Error('Uso: node scripts/backup-database.mjs --out .backups/respaldo.db');
const destination=path.resolve(process.argv[outIndex+1]);
let exists=false;try{await access(destination);exists=true;}catch{}
if(exists)throw Error('El destino ya existe. No se sobrescriben respaldos.');
await mkdir(path.dirname(destination),{recursive:true});
const backup=createClient({url:'file:'+destination.replaceAll('\\','/')});
let read,write;
try {
 read=await source.transaction('read');
 const schema=(await read.execute("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END,name")).rows;
 await backup.execute('PRAGMA foreign_keys=OFF');write=await backup.transaction('write');
 const counts=[];
 for(const entry of schema.filter(s=>s.type==='table')) {
  if(/CREATE\s+VIRTUAL/i.test(entry.sql))throw Error('Esta base contiene tablas virtuales: usá el respaldo nativo del proveedor.');
  await write.execute(entry.sql);
  const columns=(await read.execute('PRAGMA table_xinfo('+quote(entry.name)+')')).rows.filter(c=>!c.hidden).map(c=>String(c.name));
  const rows=(await read.execute('SELECT '+columns.map(quote).join(',')+' FROM '+quote(entry.name))).rows;
  const insert='INSERT INTO '+quote(entry.name)+'('+columns.map(quote).join(',')+') VALUES('+columns.map(()=>'?').join(',')+')';
  for(const row of rows)await write.execute({sql:insert,args:columns.map(c=>row[c])});
  counts.push({table:entry.name,rows:rows.length});
 }
 for(const entry of schema.filter(s=>s.type!=='table'))await write.execute(entry.sql);
 const hasSequence=(await read.execute("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'")).rows.length;
 if(hasSequence){await write.execute('DELETE FROM sqlite_sequence');for(const row of (await read.execute('SELECT name,seq FROM sqlite_sequence')).rows)await write.execute({sql:'INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)',args:[row.name,row.seq]});}
 await write.commit();write=null;await read.commit();read=null;
 await backup.execute('PRAGMA foreign_keys=ON');
 if((await backup.execute('PRAGMA foreign_key_check')).rows.length)throw Error('El respaldo tiene referencias inválidas. No utilizar para recuperación.');
 for(const count of counts){const n=Number((await backup.execute('SELECT count(*) n FROM '+quote(count.table))).rows[0].n);if(n!==count.rows)throw Error('Conteo de respaldo inconsistente.');}
 console.log('Respaldo local verificado: '+destination+' · '+counts.length+' tablas. El origen no fue modificado.');
}catch(e){if(write)await write.rollback();if(read)await read.rollback();throw e;}finally{source.close();backup.close();}
