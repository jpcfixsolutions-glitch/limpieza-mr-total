import { productAmountDatesMigration } from "../db/productAmountDatesMigration.js";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";
import express from "express";

let client, WarehouseService, CustomerService, MarioService, WarehouseActivityService;
let directory;
const local = { id: 1, code: "LOCAL", name: "Local" };
const warehouse = { id: 2, code: "WAREHOUSE", name: "Galpón" };

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "mrtotal-business-integration-"));
  process.env.TURSO_DATABASE_URL = `file:${path.join(directory, "integration.db")}`;
  process.env.JWT_SECRET = "integration-secret";
  ({ client } = await import("../db/client.js"));
  ({ WarehouseService } = await import("./warehouse.service.js"));
  ({ CustomerService } = await import("./customer.service.js"));
  await client.batch([
    "PRAGMA foreign_keys = ON",
    "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, password TEXT, role TEXT, created_at TEXT)",
    "CREATE TABLE business_units (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL, is_active INTEGER NOT NULL, created_at TEXT, updated_at TEXT)",
    "CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL)",
    "CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, cod_barra TEXT UNIQUE, category_id INTEGER, price_group_id INTEGER, pack_type_id INTEGER, cost REAL NOT NULL, price REAL NOT NULL, units_per_pack INTEGER NOT NULL, pack_price REAL, use_suggested_price INTEGER NOT NULL DEFAULT 0, suggested_price_percent REAL, stock INTEGER NOT NULL, min_stock INTEGER NOT NULL, icon TEXT NOT NULL, is_available INTEGER NOT NULL, created_at TEXT)",
    "CREATE TABLE business_unit_products (id INTEGER PRIMARY KEY AUTOINCREMENT, business_unit_id INTEGER NOT NULL, product_id INTEGER NOT NULL, stock INTEGER NOT NULL CHECK(stock >= 0), min_stock INTEGER NOT NULL, cost REAL NOT NULL, sale_price REAL NOT NULL, wholesale_price REAL NOT NULL DEFAULT 0, is_available INTEGER NOT NULL, fulfillment_mode TEXT NOT NULL, updated_at TEXT, UNIQUE(business_unit_id, product_id))",
    ...productAmountDatesMigration.statements,
    "CREATE TABLE inventory_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, business_unit_id INTEGER NOT NULL, product_id INTEGER NOT NULL, movement_type TEXT NOT NULL, direction TEXT NOT NULL, quantity INTEGER NOT NULL, unit_cost REAL NOT NULL, stock_before INTEGER NOT NULL, stock_after INTEGER NOT NULL, counterpart_business_unit_id INTEGER, source_type TEXT, source_id TEXT, source_item_id TEXT, idempotency_key TEXT NOT NULL UNIQUE, reversal_of_movement_id INTEGER, user_id INTEGER, notes TEXT, created_at TEXT)",
    "CREATE TABLE inventory_transfers (id INTEGER PRIMARY KEY AUTOINCREMENT, from_business_unit_id INTEGER NOT NULL, to_business_unit_id INTEGER NOT NULL, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, unit_cost REAL NOT NULL, idempotency_key TEXT NOT NULL UNIQUE, user_id INTEGER, notes TEXT, created_at TEXT)",
    "CREATE TABLE cash_registers (id INTEGER PRIMARY KEY, opened_by INTEGER, initial_cash REAL NOT NULL, is_open INTEGER NOT NULL, opened_at TEXT, closed_at TEXT, expected_cash REAL, counted_cash REAL, cash_difference REAL, arqueo_notes TEXT, next_initial_cash REAL)",
    "CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, register_id INTEGER NOT NULL, total REAL NOT NULL, status TEXT NOT NULL DEFAULT 'completed', discount_percent REAL NOT NULL DEFAULT 0, discount_amount REAL NOT NULL DEFAULT 0, date TEXT NOT NULL, time TEXT NOT NULL, created_at TEXT, business_unit_id INTEGER, idempotency_key TEXT, UNIQUE(business_unit_id, idempotency_key))",
    "CREATE TABLE transaction_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, transaction_id INTEGER NOT NULL, payment_method_id INTEGER, method_name TEXT NOT NULL, base_amount REAL NOT NULL, surcharge_percent REAL NOT NULL, amount REAL NOT NULL)",
    "CREATE TABLE transaction_items (id INTEGER PRIMARY KEY AUTOINCREMENT, transaction_id INTEGER NOT NULL, product_id INTEGER, promotion_id INTEGER, product_name TEXT NOT NULL, unit_cost REAL, category_name TEXT, price REAL NOT NULL, quantity INTEGER NOT NULL, total REAL NOT NULL, sale_mode TEXT NOT NULL, pack_size INTEGER NOT NULL, promotion_composition TEXT)",
    "CREATE TABLE promotions (id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT, price REAL NOT NULL, is_available INTEGER NOT NULL, created_at TEXT)",
    "CREATE TABLE promotion_items (id INTEGER PRIMARY KEY, promotion_id INTEGER NOT NULL, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, UNIQUE(promotion_id, product_id))",
    "CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, last_name TEXT NOT NULL, document TEXT NOT NULL, phone TEXT, is_active INTEGER NOT NULL, created_at TEXT, business_unit_id INTEGER, internal_code TEXT, is_internal INTEGER NOT NULL DEFAULT 0, CHECK(length(name)>0))",
    "CREATE TABLE account_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, type TEXT NOT NULL, amount REAL NOT NULL, transaction_id INTEGER, method_name TEXT, detail TEXT, register_id INTEGER, user_id INTEGER, created_at TEXT, business_unit_id INTEGER, source_type TEXT, source_id TEXT, reversal_of_movement_id INTEGER, idempotency_key TEXT)",
    "CREATE TABLE account_payment_details (id INTEGER PRIMARY KEY AUTOINCREMENT, account_movement_id INTEGER NOT NULL, payment_method_id INTEGER, method_name TEXT NOT NULL, amount REAL NOT NULL)",
    "CREATE UNIQUE INDEX account_movements_source_unique ON account_movements(business_unit_id, source_type, source_id, type) WHERE source_type IS NOT NULL",
    "CREATE UNIQUE INDEX account_movements_payment_idempotency_unique ON account_movements(business_unit_id, idempotency_key) WHERE idempotency_key IS NOT NULL",
    "CREATE TABLE warehouse_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, business_unit_id INTEGER NOT NULL, customer_id INTEGER, status TEXT NOT NULL CHECK(status IN ('draft','confirmed','preparing','dispatched','cancelled')), total REAL NOT NULL, observations TEXT, charge_to_account INTEGER NOT NULL, user_id INTEGER, idempotency_key TEXT, confirmed_at TEXT, dispatched_at TEXT, delivered_at TEXT, ready_at TEXT, version INTEGER NOT NULL DEFAULT 0, cancelled_at TEXT, created_at TEXT, updated_at TEXT, UNIQUE(business_unit_id, idempotency_key))",
    "CREATE TABLE warehouse_customer_details (customer_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE, business_unit_id INTEGER NOT NULL, address TEXT NOT NULL, contact_key TEXT NOT NULL, UNIQUE(business_unit_id, contact_key))",
    "CREATE TABLE warehouse_order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, product_id INTEGER, product_name TEXT NOT NULL, quantity INTEGER NOT NULL, preparation_status TEXT NOT NULL DEFAULT 'preparing', unit_price REAL NOT NULL, unit_cost REAL NOT NULL, total REAL NOT NULL)",
    "CREATE TABLE warehouse_purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, business_unit_id INTEGER NOT NULL, supplier TEXT NOT NULL, status TEXT NOT NULL, total REAL NOT NULL, observations TEXT, user_id INTEGER, idempotency_key TEXT, received_at TEXT, cancelled_at TEXT, created_at TEXT, updated_at TEXT, UNIQUE(business_unit_id, idempotency_key))",
    "CREATE TABLE warehouse_purchase_items (id INTEGER PRIMARY KEY AUTOINCREMENT, purchase_id INTEGER NOT NULL, product_id INTEGER NOT NULL, product_name TEXT NOT NULL, quantity INTEGER NOT NULL, unit_cost REAL NOT NULL, total REAL NOT NULL)",
    "CREATE TABLE payment_methods (id INTEGER PRIMARY KEY, name TEXT NOT NULL, surcharge REAL NOT NULL)",
    "CREATE TABLE price_groups (id INTEGER PRIMARY KEY, name TEXT, type TEXT, last_increase_percent REAL)",
    "CREATE TABLE pack_types (id INTEGER PRIMARY KEY, name TEXT)",
    "CREATE TABLE product_price_tiers (id INTEGER PRIMARY KEY, product_id INTEGER, quantity INTEGER, price REAL)",
    "CREATE TABLE stock_modifications (id INTEGER PRIMARY KEY, product_id INTEGER, product_name TEXT, old_stock INTEGER, new_stock INTEGER, created_at TEXT)",
    "CREATE TABLE daily_expenses (id INTEGER PRIMARY KEY, reason TEXT, amount REAL, method TEXT, register_id INTEGER, created_at TEXT)",
    "CREATE TABLE fixed_expenses (id INTEGER PRIMARY KEY, name TEXT, amount REAL)",
    "CREATE TABLE internal_withdrawals (id INTEGER PRIMARY KEY, product_id INTEGER, product_name TEXT, quantity INTEGER, created_at TEXT)",
    "CREATE TABLE product_extractions (id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, reason TEXT, reason_detail TEXT, observations TEXT, total_cost REAL, total_units INTEGER, created_at TEXT)",
    "CREATE TABLE product_extraction_items (id INTEGER PRIMARY KEY, extraction_id INTEGER, product_id INTEGER, product_name TEXT, quantity INTEGER, unit_cost REAL, subtotal_cost REAL)",
    "INSERT INTO users VALUES (1, 'Admin', 'admin@test', 'x', 'admin', NULL), (2, 'Caja', 'caja@test', 'x', 'cajero', NULL)",
    "INSERT INTO business_units VALUES (1, 'LOCAL', 'Local', 'retail', 1, NULL, NULL), (2, 'WAREHOUSE', 'Galpón', 'warehouse', 1, NULL, NULL)",
    "INSERT INTO categories VALUES (1, 'General')",
    "INSERT INTO products VALUES (1, 'Producto propio', '1', 1, NULL, NULL, 10, 20, 1, NULL, 0, NULL, 10, 1, 'Package', 1, NULL), (2, 'Producto directo', '2', 1, NULL, NULL, 5, 15, 1, NULL, 0, NULL, 5, 1, 'Package', 1, NULL)",
    "INSERT INTO business_unit_products (business_unit_id, product_id, stock, min_stock, cost, sale_price, wholesale_price, is_available, fulfillment_mode) VALUES (1,1,10,1,10,20,17,1,'OWN_STOCK'), (2,1,20,1,8,18,0,1,'OWN_STOCK'), (1,2,5,1,5,15,13,1,'WAREHOUSE_DIRECT'), (2,2,8,1,4,12,0,1,'OWN_STOCK')",
    "INSERT INTO cash_registers VALUES (1,1,0,1,NULL,NULL,NULL,NULL,NULL,NULL,NULL)",
    "INSERT INTO customers (id,name,last_name,document,is_active,business_unit_id,is_internal) VALUES (1,'Cliente','Local','DUP',1,1,0),(2,'Cliente','Mayorista','DUP',1,2,0),(3,'Local','Mr.Total','INTERNAL-LOCAL',1,2,1)",
    "INSERT INTO payment_methods VALUES (1, 'Efectivo', 0), (2, 'Transferencia', 0), (3, 'Tarjeta de débito', 0)",
    "INSERT INTO promotions VALUES (1, 'Promo mixta', NULL, 35, 1, NULL), (2, '3 productos por $50', NULL, 50, 1, NULL)",
    "INSERT INTO promotion_items VALUES (1,1,1,1),(2,1,2,1),(3,2,1,3)",
  ], "write");
  const { warehouseLiquidsMigration } = await import("../db/warehouseLiquidsMigration.js");
  await client.batch(warehouseLiquidsMigration.statements, "write");
  await client.execute("CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)");
  const { functionalUpdateMigration } = await import('../db/functionalUpdateMigration.js');
  await client.batch(functionalUpdateMigration.statements,'write');
  const {warehouseCatalogMigration}=await import('../db/warehouseCatalogMigration.js');
  await client.batch(warehouseCatalogMigration.statements,'write');
  await client.batch((await import('../db/warehouseStockEditorMigration.js')).warehouseStockEditorMigration.statements,'write');
  await client.batch((await import('../db/warehouseProductionTasksMigration.js')).warehouseProductionTasksMigration.statements,'write');
  await client.batch((await import('../db/warehouseTachosMigration.js')).warehouseTachosMigration.statements,'write');
  const { warehouseStockOptionsMigration } = await import("../db/warehouseStockOptionsMigration.js");
  await client.batch(warehouseStockOptionsMigration.statements,"write");
  ({MarioService}=await import('./mario.service.js'));
  ({WarehouseActivityService}=await import('./warehouseActivity.service.js'));
  for(const file of ['warehouseFinanceMigration','warehouseSettingsMigration','warehouseExpenseStatesMigration']) {
    const migration=(await import('../db/'+file+'.js'))[file];await client.batch(migration.statements,'write');
  }
  await client.execute("INSERT INTO app_settings VALUES('mario_owner_id','1')");
  await client.execute("INSERT INTO users VALUES(3,'Mario homónimo','other@test','x','admin',NULL),(4,'Empleado','worker@test','x','EMPLEADO_GALPON',NULL)");
  await client.execute("CREATE TABLE subscription_config(id INTEGER PRIMARY KEY,cutoff_day INTEGER,last_paid_at TEXT,updated_at TEXT)");
  for (const name of ["Tacho","Tarro","Bidón"]) await client.execute({sql:"INSERT INTO warehouse_stock_options(business_unit_id,type,name,name_key) VALUES(2,'container-type',?,?)",args:[name,name.toLowerCase()]});
});

after(async () => { client?.close(); if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const key=()=>crypto.randomUUID();
let catalog,tasks;
async function fixture(name,bulk=0,units=0,capacity=1){
 ({WarehouseCatalogService:catalog}=await import('./warehouseCatalog.service.js'));
 ({WarehouseProductionTasks:tasks}=await import('./warehouseProductionTasks.js'));
 const base=await catalog.save(warehouse,'base',{name,category:'Prueba fase 3',unit:'L',mode:'bulk',rawCost:1},1);
 const presentation=await catalog.save(warehouse,'presentation',{baseId:base.id,name:name+' x '+capacity+' L',volume:capacity,packUnits:8,retailPrice:10,costConfig:{}},1);
 if(bulk)await catalog.operate(warehouse,{kind:'production',baseId:base.id,quantity:bulk,expectedVersion:0,reason:'Saldo inicial de prueba',idempotencyKey:key()},1);
 if(units)await catalog.operate(warehouse,{kind:'receipt',presentationId:presentation.id,units,expectedVersion:0,reason:'Saldo inicial de prueba',idempotencyKey:key()},1);
 return {base,presentation};
}
const order=(p,quantity)=>WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+p.id,quantity}]},1,warehouse);
const list=()=>tasks.list(warehouse);
async function task(baseId,kind,origin='automatic'){return (await list()).tasks.find(t=>t.baseId===baseId&&t.kind===kind&&t.origin===origin);}
const record=(t,quantity,extra={})=>tasks.action(warehouse,t.id,{action:'record',quantity,expectedVersion:t.version,idempotencyKey:key(),...extra},4,true);
const balance=async baseId=>(await client.execute({sql:'SELECT * FROM warehouse_bases WHERE id=?',args:[baseId]})).rows[0];
const manual=(b,quantity,assignable=true)=>tasks.saveManual(warehouse,{baseId:b.id,quantity,assignable,idempotencyKey:key()},1);

test('A/B/C: stock suficiente, sólo envasado y ejemplo obligatorio de dos packs',async()=>{
 for(const [name,units,bulk,expectedMl,expectedUnits] of [['A suficiente',20,0,0,0],['B envasado',4,20,0,12],['C dos packs',4,4,8000,12]]){
  const {base,presentation}=await fixture(name,bulk,units);
  const o=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+presentation.id,packs:2,looseUnits:0}]},1,warehouse);
  assert.equal(o.items[0].quantity,16);
  assert.equal((await task(base.id,'production'))?.pendingQty||0,expectedMl);
  assert.equal((await task(base.id,'packaging'))?.pendingQty||0,expectedUnits);
  const allocation=(await list()).stock.find(s=>s.presentationId===presentation.id);
  assert.equal(allocation.reservedUnits,Math.min(units,16));
  if(expectedMl)await assert.rejects(()=>WarehouseService.changeOrderStatus(o.id,'ready',4,warehouse,o.version,{},true),e=>e.status===409);
 }
});

test('D/E/M: flujo integral parcial, autonomía del empleado, entrega semanal y aislamiento',async()=>{
 const localBefore=(await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows;
 const moneyBefore=(await client.execute('SELECT count(*) n FROM warehouse_receipts')).rows[0].n;
 const {base,presentation}=await fixture('Integral lavandina',4,4);
 let o=await order(presentation,16);
 await client.execute({sql:"UPDATE warehouse_orders SET created_at='2026-11-27 12:00:00' WHERE id=?",args:[o.id]});
 await list();let pack=await task(base.id,'packaging'),production=await task(base.id,'production');
 assert.equal(pack.pendingQty,12);assert.equal(production.pendingQty,8000);
 await tasks.action(warehouse,production.id,{action:'start',expectedVersion:production.version,idempotencyKey:key()},4,true);
 assert.equal((await balance(base.id)).stock_qty,4000,'iniciar no crea stock');
 await record(pack,4);assert.equal((await task(base.id,'packaging')).pendingQty,8);assert.equal((await balance(base.id)).stock_qty,0);
 production=await task(base.id,'production');await record(production,3);
 production=await task(base.id,'production');assert.equal(production.completedQty,3000);assert.equal(production.pendingQty,5000);assert.equal(production.status,'in_progress');
 await record(production,5);assert.equal((await balance(base.id)).stock_qty,8000);
 pack=await task(base.id,'packaging');const payload={action:'record',quantity:8,expectedVersion:pack.version,idempotencyKey:key()};
 await tasks.action(warehouse,pack.id,payload,4,true);assert.equal((await tasks.action(warehouse,pack.id,payload,4,true)).duplicated,true);
 assert.equal((await balance(base.id)).stock_qty,0);assert.equal(await task(base.id,'packaging'),undefined);
 o=(await WarehouseService.listOrders(warehouse)).find(r=>r.id===o.id);
 await assert.rejects(()=>WarehouseService.changeOrderStatus(o.id,'delivered',4,warehouse,o.version,{},true),e=>e.status===409);
 for(const state of ['ready','dispatched','delivered'])o=await WarehouseService.changeOrderStatus(o.id,state,4,warehouse,o.version,{},true);
 const stock=(await client.execute({sql:'SELECT stock_units FROM warehouse_presentations WHERE id=?',args:[presentation.id]})).rows[0].stock_units;
 await WarehouseService.changeOrderStatus(o.id,'delivered',4,warehouse,o.version,{},true);assert.equal(stock,0);
 assert.equal((await client.execute('SELECT count(*) n FROM warehouse_receipts')).rows[0].n,moneyBefore,'entregar no cobra');
 const {warehouseOverview}=await import('./warehouseProductionTasks.js');const overview=await warehouseOverview(warehouse);assert.ok(overview.counts.soldWeek>=1);assert.ok(o.deliveredAt.slice(0,10)>=overview.week.start);
 assert.deepEqual((await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows,localBefore);
});

test('F/G: FIFO entre pedidos y tamaños, reserva de granel y ajuste protegido',async()=>{
 const {base,presentation}=await fixture('Compartida',20,0);
 const bidon=await catalog.save(warehouse,'presentation',{baseId:base.id,name:'Compartida 5 L',volume:5,packUnits:1,retailPrice:20,costConfig:{}},1);
 const first=await order(presentation,10),second=await order(bidon,5);
 const planned=await list();assert.equal((await task(base.id,'production')).pendingQty,15000);
 assert.equal(planned.bulk.find(r=>r.baseId===base.id).reservedQty,20000);
 const b=await balance(base.id);
 await assert.rejects(()=>catalog.operate(warehouse,{kind:'packaging',baseId:base.id,expectedVersion:b.version,lines:[{presentationId:bidon.id,units:4,expectedVersion:0}],reason:'No puede tomar el granel anterior',idempotencyKey:key()},4,true),e=>e.status===409);
 await assert.rejects(()=>catalog.operate(warehouse,{kind:'adjust',baseId:base.id,quantity:5,expectedVersion:b.version,reason:'Debe revisar compromisos',idempotencyKey:key()},4,true),e=>e.status===409);
 assert.equal((await balance(base.id)).stock_qty,20000);
 assert.ok((await task(base.id,'packaging')).sources.some(s=>[first.id,second.id].includes(s.orderId)));
});

test('H/I/J: manual compatible/exclusiva, cancelación y conservación de producción realizada',async()=>{
 const {base,presentation}=await fixture('Manual compatible');
 const request=await manual(base,100);assert.equal((await balance(base.id)).stock_qty,0);
 let o=await order(presentation,40);let data=await list();let m=data.tasks.find(t=>t.id===request.id);
 assert.equal(await task(base.id,'production'),undefined);assert.equal(m.sources.reduce((n,s)=>n+s.quantity,0),40000);
 await record(m,60);m=(await list()).tasks.find(t=>t.id===request.id);assert.equal(m.pendingQty,40000);assert.equal(m.status,'in_progress');
 o=await WarehouseService.updateDraftOrder(o.id,{items:[{id:o.items[0].id,productId:'presentation:'+presentation.id,quantity:10}],expectedVersion:o.version},warehouse,1);
 await WarehouseService.changeOrderStatus(o.id,'cancelled',1,warehouse,o.version);
 assert.equal((await balance(base.id)).stock_qty,60000);assert.equal((await list()).tasks.find(t=>t.id===request.id).pendingQty,40000);
 m=(await list()).tasks.find(t=>t.id===request.id);await tasks.saveManual(warehouse,{cancel:true,expectedVersion:m.version,quantity:100},1,m.id);
 assert.equal((await balance(base.id)).stock_qty,60000);assert.ok((await tasks.history(warehouse,m.id)).length>=3);
 const exclusive=await fixture('Manual exclusiva');await manual(exclusive.base,100,false);await order(exclusive.presentation,40);assert.equal((await task(exclusive.base.id,'production')).pendingQty,40000);
});

test('avances simultáneos, exceso confirmado y rollback de stock insuficiente',async()=>{
 const {base}=await fixture('Concurrencia manual');const requested=await manual(base,100);const t=(await list()).tasks.find(t=>t.id===requested.id);
 const changes=await Promise.allSettled([record(t,60),record(t,60)]);assert.equal(changes.filter(r=>r.status==='fulfilled').length,1);assert.equal((await balance(base.id)).stock_qty,60000);
 const updated=(await list()).tasks.find(t=>t.id===requested.id);await assert.rejects(()=>record(updated,50),e=>e.status===400);
 await record(updated,50,{confirmExcess:true,notes:'Rendimiento real de lote superior al plan'});assert.equal((await balance(base.id)).stock_qty,110000);
 const {base:b,presentation:p}=await fixture('Rollback envasado',1,0);await order(p,10);const pack=await task(b.id,'packaging');
 await assert.rejects(()=>record(pack,10),e=>e.status===409);assert.equal((await balance(b.id)).stock_qty,1000);assert.equal((await task(b.id,'packaging')).completedQty,0);
});

test('una cantidad agregada a un pedido anterior no roba la reserva válida de otro ya elaborado',async()=>{
 const {base,presentation}=await fixture('Reserva preparada',0,20);
 let first=await order(presentation,10),second=await order(presentation,10);
 second=await WarehouseService.changeOrderStatus(second.id,'ready',4,warehouse,second.version,{},true);
 first=await WarehouseService.updateDraftOrder(first.id,{items:[{id:first.items[0].id,productId:'presentation:'+presentation.id,quantity:20}],expectedVersion:first.version},warehouse,1);
 const plan=await list();
 assert.equal(plan.reservations.find(r=>r.orderId===second.id).assignedUnits,10);
 assert.equal(plan.reservations.find(r=>r.orderId===first.id).assignedUnits,10);
 await assert.rejects(()=>WarehouseService.changeOrderStatus(first.id,'ready',4,warehouse,first.version,{},true),e=>e.status===409);
 second=await WarehouseService.changeOrderStatus(second.id,'dispatched',4,warehouse,second.version,{},true);
 assert.equal(second.status,'dispatched');assert.equal((await task(base.id,'packaging')).pendingQty,10);
});

test('dos tareas de envasado simultáneas no consumen el mismo granel',async()=>{
 const {base,presentation}=await fixture('Competencia de envasado',10,0);
 const bidon=await catalog.save(warehouse,'presentation',{baseId:base.id,name:'Competencia 5 L',volume:5,packUnits:1,retailPrice:20,costConfig:{}},1);
 await order(presentation,10);await order(bidon,2);
 const pending=(await list()).tasks.filter(t=>t.baseId===base.id&&t.kind==='packaging');
 const attempts=await Promise.allSettled(pending.map(t=>record(t,t.presentationId===presentation.id?10:2)));
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await balance(base.id)).stock_qty,0);
 assert.ok((await client.execute({sql:'SELECT stock_units FROM warehouse_presentations WHERE base_id=?',args:[base.id]})).rows.every(r=>r.stock_units>=0));
});

test('productos entregados quedan protegidos aun cuando el resto del pedido sigue abierto',async()=>{
 const a=await fixture('Entrega parcial A',0,5),b=await fixture('Entrega parcial B',0,5);
 let o=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+a.presentation.id,quantity:5},{productId:'presentation:'+b.presentation.id,quantity:5}]},1,warehouse);
 const item=o.items[0];for(const state of ['ready','dispatched','delivered'])o=await WarehouseService.changeItemStatus(o.id,item.id,state,warehouse,o.version,4,{},true);
 await assert.rejects(()=>WarehouseService.changeOrderStatus(o.id,'delivered',4,warehouse,o.version,{},true),e=>e.status===409);
 await assert.rejects(()=>WarehouseService.updateDraftOrder(o.id,{expectedVersion:o.version,items:o.items.map(i=>({id:i.id,productId:i.productId,quantity:i.id===item.id?4:i.quantity}))},warehouse,4,true),e=>e.status===409);
 await assert.rejects(()=>WarehouseService.updateDraftOrder(o.id,{expectedVersion:o.version,items:[{id:o.items[1].id,productId:o.items[1].productId,quantity:5}]},warehouse,4,true),e=>e.status===409);
});

test('K: pedido del viernes y tareas activas continúan el martes; venta por fecha efectiva',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-27T15:00:00Z')});
 try{
  const {base,presentation}=await fixture('Cambio de semana',0,8);let o=await order(presentation,8);const requested=await manual(base,20);
  assert.equal(o.createdAt.slice(0,10),'2026-11-27');
  t.mock.timers.tick(4*86400000);
  assert.equal((await list()).tasks.find(t=>t.id===requested.id).pendingQty,20000);
  assert.ok((await WarehouseService.listOrders(warehouse)).some(r=>r.id===o.id&&r.status!=='delivered'));
  for(const state of ['ready','dispatched','delivered'])o=await WarehouseService.changeOrderStatus(o.id,state,4,warehouse,o.version,{},true);
  assert.equal(o.deliveredAt.slice(0,10),'2026-12-01');
  const {warehouseOverview}=await import('./warehouseProductionTasks.js');const overview=await warehouseOverview(warehouse);
  assert.equal(overview.week.start,'2026-11-30');assert.ok(overview.counts.soldWeek>=1);
 }finally{t.mock.timers.reset();}
});

test('L: API operativa sin información económica; ajustes físicos y rechazo de peticiones manipuladas',async()=>{
 const app=express();app.use(express.json());app.use('/api/warehouse',(await import('../routes/warehouse.routes.js')).default);const server=app.listen(0);await new Promise(r=>server.once('listening',r));
 const url='http://127.0.0.1:'+server.address().port+'/api/warehouse',headers={Authorization:'Bearer '+jwt.sign({id:4,role:'EMPLEADO_GALPON'},process.env.JWT_SECRET),'X-Business-Unit':'WAREHOUSE','Content-Type':'application/json'};
 const check=v=>{if(v&&typeof v==='object')for(const [k,n] of Object.entries(v)){assert.ok(!/cost|price|retail|profit|margin|money|amountCents|totalCents/i.test(k),k);check(n);}};
 try{
  for(const path of ['/overview','/production/tasks','/catalog']){const response=await fetch(url+path,{headers});assert.equal(response.status,200);check(await response.json());}
  for(const path of ['/stats','/catalog/profitability','/catalog/commercial-history'])assert.equal((await fetch(url+path,{headers})).status,403);
  assert.equal((await fetch(url+'/production/tasks',{headers,method:'POST',body:'{}'})).status,403);
  const {base,presentation}=await fixture('Ajustes físicos empleado',0,2);
  let response=await fetch(url+'/catalog/operations',{headers,method:'POST',body:JSON.stringify({kind:'adjust',presentationId:presentation.id,units:3,expectedVersion:1,reason:'Recuento físico documentado',idempotencyKey:key()})});assert.equal(response.status,200);check(await response.json());
  response=await fetch(url+'/catalog/operations',{headers,method:'POST',body:JSON.stringify({kind:'production',baseId:base.id,quantity:3,expectedVersion:0,reason:'Manipulada',idempotencyKey:key(),batchCost:123})});assert.equal(response.status,403);
  response=await fetch(url+'/catalog/operations',{headers,method:'POST',body:JSON.stringify({kind:'packaging',baseId:base.id,expectedVersion:0,reason:'Manipulada',idempotencyKey:key(),lines:[{presentationId:presentation.id,units:1,expectedVersion:2,unitPrice:1}]})});assert.equal(response.status,403);
 }finally{await new Promise(r=>server.close(r));}
});
