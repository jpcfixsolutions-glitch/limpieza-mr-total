import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createClient} from '@libsql/client';
import {warehouseOperationalStatusMigration as migration} from './warehouseOperationalStatusMigration.js';

test('compatibilidad de fase 1 aplicada: agrega sólo el estado faltante y conserva valores históricos',async()=>{
 const client=createClient({url:'file::memory:'});
 try {
  await client.batch([
   'CREATE TABLE warehouse_orders(id INTEGER PRIMARY KEY,status TEXT,delivered_at TEXT,total REAL)',
   'CREATE TABLE warehouse_order_items(id INTEGER PRIMARY KEY,order_id INTEGER,preparation_status TEXT,quantity INTEGER,unit_price REAL)',
   "INSERT INTO warehouse_orders VALUES(1,'preparing',NULL,20),(2,'preparing',NULL,30),(3,'dispatched',NULL,40),(4,'dispatched','2026-12-01',50)",
   "INSERT INTO warehouse_order_items VALUES(1,1,'preparing',2,10),(2,2,'ready',3,10),(3,3,'ready',4,10),(4,4,'ready',5,10)",
  ],'write');
  const before=(await client.execute('SELECT id,order_id,preparation_status,quantity,unit_price FROM warehouse_order_items')).rows;
  await client.batch(await migration.prepare(client),'write');
  assert.deepEqual((await client.execute('SELECT operational_status FROM warehouse_order_items ORDER BY id')).rows.map(r=>r.operational_status),['preparing','ready','dispatched','delivered']);
  assert.deepEqual((await client.execute('SELECT id,order_id,preparation_status,quantity,unit_price FROM warehouse_order_items')).rows,before);
  assert.deepEqual(await migration.prepare(client),[]);
  await client.execute("UPDATE warehouse_order_items SET operational_status='delivered' WHERE id=1");
  assert.deepEqual(await migration.prepare(client),[]);
  assert.equal((await client.execute('SELECT operational_status FROM warehouse_order_items WHERE id=1')).rows[0].operational_status,'delivered');
 }finally{client.close();}
});
