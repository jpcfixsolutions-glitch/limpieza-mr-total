import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createClient } from '@libsql/client';
test('respaldo consistente sin modificar origen; referencias, secuencias e índices se conservan',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'jpcfix-backup-')),sourceFile=path.join(dir,'source.db'),output=path.join(dir,'backup.db');
 const source=createClient({url:'file:'+sourceFile.replaceAll('\\','/')});let restored;
 try {
  await source.batch(["CREATE TABLE parents(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE)","CREATE TABLE children(id INTEGER PRIMARY KEY,parent_id INTEGER REFERENCES parents(id),quantity INTEGER CHECK(quantity>=0))","INSERT INTO parents(id,name) VALUES(1,'Preservar'),(50,'Borrado histórico')","DELETE FROM parents WHERE id=50","INSERT INTO children VALUES(1,1,150000)","CREATE INDEX children_parent ON children(parent_id)"],'write');
  const before=(await source.execute('SELECT * FROM children')).rows;
  const run=spawnSync(process.execPath,['scripts/backup-database.mjs','--out',output],{cwd:process.cwd(),env:{...process.env,TURSO_DATABASE_URL:'file:'+sourceFile.replaceAll('\\','/'),TURSO_AUTH_TOKEN:''},encoding:'utf8',timeout:20000});
  assert.equal(run.status,0,run.stderr);restored=createClient({url:'file:'+output.replaceAll('\\','/')});
  assert.deepEqual((await restored.execute('SELECT * FROM children')).rows,before);assert.deepEqual((await source.execute('SELECT * FROM children')).rows,before);
  assert.equal((await restored.execute('PRAGMA foreign_key_check')).rows.length,0);
  await restored.execute("INSERT INTO parents(name) VALUES('Siguiente')");assert.equal((await restored.execute("SELECT id FROM parents WHERE name='Siguiente'")).rows[0].id,51);
  const retry=spawnSync(process.execPath,['scripts/backup-database.mjs','--out',output],{env:{...process.env,TURSO_DATABASE_URL:'file:'+sourceFile.replaceAll('\\','/'),TURSO_AUTH_TOKEN:''},encoding:'utf8',timeout:20000});assert.notEqual(retry.status,0);
 }finally{source.close();restored?.close();await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
