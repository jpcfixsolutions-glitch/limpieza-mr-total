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

const mario={id:1,role:'admin'}, other={id:3,role:'admin'}, worker={id:4,role:'EMPLEADO_GALPON'};
const stock=async(unit=2)=>Number((await client.execute({sql:'SELECT stock FROM business_unit_products WHERE business_unit_id=? AND product_id=1',args:[unit]})).rows[0].stock);
const change=(order,status)=>WarehouseService.changeOrderStatus(order.id,status,1,warehouse,order.version);
const create=items=>WarehouseService.createOrder({customerId:2,status:'confirmed',chargeToAccount:true,items:items||[{productId:1,quantity:2,unitPrice:18},{productId:2,quantity:1,unitPrice:12}]},1,warehouse);

test('Mario: permisos por ID, efectivo y virtual, períodos Córdoba, edición, eliminación e independencia',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-07T02:59:00Z')});
 try {
  for(const user of [other,worker]) {
   await assert.rejects(()=>MarioService.list(user,local),e=>e.status===403);
   await assert.rejects(()=>MarioService.save(user,local,{}),e=>e.status===403);
  }
  await assert.rejects(()=>MarioService.list(mario,warehouse),e=>e.status===403);
  const snapshots=async()=>Promise.all(['inventory_movements','business_unit_products','cash_registers','account_movements','warehouse_orders'].map(async table=>(await client.execute('SELECT * FROM '+table)).rows));
  const before=await snapshots();
  const cash=await MarioService.save(mario,local,{amount:10,reason:'Domingo',method:'cash',occurredAt:'2026-12-06T23:58',idempotencyKey:'cash'});
  await MarioService.save(mario,local,{amount:20,reason:'Lunes',method:'virtual',occurredAt:'2026-11-30T00:00',idempotencyKey:'virtual'});
  await MarioService.save(mario,local,{amount:30,reason:'Anterior',method:'cash',occurredAt:'2026-11-29T23:59',idempotencyKey:'previous'});
  let data=await MarioService.list(mario,local,{from:'2026-11-01',to:'2026-12-31'});
  assert.deepEqual({...data.summary},{today:1000,week:3000,month:1000});
  assert.equal(data.rows.length,3);
  assert.equal((await MarioService.list(mario,local,{from:'2026-11-01',to:'2026-12-31',method:'virtual'})).rows.length,1);
  await MarioService.save(mario,local,{amount:10,reason:'Domingo',method:'cash',occurredAt:'2026-12-06T23:58',idempotencyKey:'cash'});
  const updated=await MarioService.save(mario,local,{amount:15,reason:'Corregido',method:'virtual',occurredAt:'2026-12-06T23:58',expectedVersion:cash.version},cash.id);
  await assert.rejects(()=>MarioService.save(mario,local,{expectedVersion:cash.version},cash.id,true),e=>e.status===409);
  assert.equal((await MarioService.list(mario,local)).summary.today,1500);
  await MarioService.save(mario,local,{expectedVersion:updated.version},cash.id,true);
  assert.equal((await MarioService.list(mario,local)).summary.today,0);
  assert.deepEqual(await snapshots(),before);
  t.mock.timers.setTime(new Date('2026-12-07T03:00:00Z').getTime());
  assert.equal((await MarioService.list(mario,local)).summary.week,0);
  await assert.rejects(()=>MarioService.save(mario,local,{amount:0,reason:'Inválido',method:'cash'}),e=>e.status===400);
 } finally {t.mock.timers.reset();}
});

test('API privada: otro administrador, empleado y sesión ausente no consultan ni mutan gastos',async()=>{
 const app=express();app.use(express.json());app.use('/api/mario',(await import('../routes/mario.routes.js')).default);
 const server=app.listen(0);await new Promise(r=>server.once('listening',r));
 try {
  const url='http://127.0.0.1:'+server.address().port+'/api/mario';
  for(const user of [mario,other,worker]) {
   const headers={Authorization:'Bearer '+jwt.sign(user,process.env.JWT_SECRET),'Content-Type':'application/json','X-Business-Unit':'LOCAL'};
   assert.equal((await fetch(url,{headers})).status,user===mario?200:403);
   if(user!==mario) for(const method of ['POST','PUT','DELETE']) assert.equal((await fetch(url+(method==='POST'?'':'/1'),{method,headers,body:'{}'})).status,403);
  }
  assert.equal((await fetch(url)).status,401);
 } finally {await new Promise(r=>server.close(r));}
});

test('cuentas: sólo nombre, teléfono opcional y edición preservan deuda, pagos e identidad en ambos módulos',async()=>{
 for(const unit of [local,warehouse]) {
  const a=await CustomerService.create({name:'Sólo nombre',initialDebt:100},unit);
  const b=await CustomerService.create({name:'Otro nombre',phone:'+54 351 123456'},unit);
  assert.equal(a.document,'');assert.equal(b.document,'');
  await CustomerService.registerPayment(a.id,{payments:[{paymentMethodId:1,amount:25}],idempotencyKey:'edit-customer-payment-'+unit.id},1,unit);
  const history=(await CustomerService.getDetail(a.id,unit)).movements;
  await CustomerService.update(a.id,{name:'Nombre editado',phone:'(351) 999999',document:''},unit);
  const detail=await CustomerService.getDetail(a.id,unit);
  assert.equal(detail.id,a.id);assert.equal(detail.debt,75);assert.deepEqual(detail.movements,history);
  await assert.rejects(()=>CustomerService.update(a.id,{name:'Ajeno'},unit===local?warehouse:local),e=>e.status===404);
 }
});

test('un pedido del lunes continúa activo y su entrega del viernes se registra en la misma semana',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-30T13:00:00Z')});
 try {
  let order=await create([{productId:1,quantity:1,unitPrice:18}]);
  t.mock.timers.setTime(new Date('2026-12-01T13:00:00Z').getTime());
  order=await change(order,'ready');
  t.mock.timers.setTime(new Date('2026-12-03T13:00:00Z').getTime());
  order=await change(order,'dispatched');
  assert.ok((await WarehouseService.operations(warehouse)).orders.some(o=>o.id===order.id));
  t.mock.timers.setTime(new Date('2026-12-04T13:00:00Z').getTime());
  order=await change(order,'delivered');
  assert.equal(order.createdAt.slice(0,10),'2026-11-30');assert.equal(order.deliveredAt.slice(0,10),'2026-12-04');
  assert.ok((await WarehouseActivityService.stats(warehouse,{period:'week',date:'2026-12-04'})).summary.orderCents>=1800);
  await WarehouseService.reopenOrder(order.id,{expectedVersion:order.version,reason:'Restaurar prueba semanal'},1,warehouse);
 } finally {t.mock.timers.reset();}
});

test('clientes generales: campos requeridos, edición y dirección histórica del pedido',async()=>{
 for(const invalid of [{name:'A'},{name:'A',phone:'+54 351 123456'},{name:'A',address:'Calle'}]) await assert.rejects(()=>WarehouseService.createCustomer(invalid,warehouse),e=>e.status===400);
 const c=await WarehouseService.createCustomer({name:'Cliente domicilio',phone:'+54 (351) 555-5555',address:'Dirección anterior'},warehouse);
 const order=await WarehouseService.createOrder({customerId:c.id,status:'confirmed',items:[{productId:1,quantity:1,unitPrice:18}]},1,warehouse);
 const updated=await WarehouseService.updateCustomer(c.id,{name:'Nuevo nombre',phone:'+54 351 5555555',address:'Dirección nueva'},warehouse);
 assert.equal(updated.id,c.id);
 assert.equal((await WarehouseService.listOrders(warehouse)).find(o=>o.id===order.id).customerAddress,'Dirección anterior');
 await change(order,'cancelled');
});

test('pedidos: mínimo individual, edición parcial y en reparto, diferencias de stock, auditoría y concurrencia',async()=>{
 const localBefore=await stock(1),before=await stock();let order=await create();
 order=await WarehouseService.changeItemStatus(order.id,order.items[0].id,'ready',warehouse,order.version,4);
 assert.equal(order.status,'confirmed');
 order=await change(order,'ready');assert.equal(order.status,'ready');assert.equal(await stock(),before);
 order=await WarehouseService.changeItemStatus(order.id,order.items[0].id,'dispatched',warehouse,order.version,4);
 assert.equal(order.status,'ready');assert.equal(await stock(),before-2);
 const firstId=order.items[0].id;
 order=await WarehouseService.updateDraftOrder(order.id,{expectedVersion:order.version,items:order.items.map(i=>({id:i.id,productId:i.productId,quantity:i.id===firstId?3:i.quantity}))},warehouse,4,true);
 assert.equal(order.items[0].id,firstId);assert.equal(await stock(),before-3);
 order=await WarehouseService.updateDraftOrder(order.id,{expectedVersion:order.version,items:order.items.map(i=>({id:i.id,productId:i.productId,quantity:i.id===firstId?1:i.quantity}))},warehouse,4,true);
 assert.equal(await stock(),before-1);
 order=await change(order,'dispatched');
 assert.equal((await CustomerService.getDetail(2,warehouse)).debt,0,'reparto no emite deuda');
 order=await WarehouseService.updateDraftOrder(order.id,{expectedVersion:order.version,items:[...order.items.map(i=>({id:i.id,productId:i.productId,quantity:i.quantity})),{productId:1,quantity:1}]},warehouse,4,true);
 assert.equal(order.status,'confirmed');assert.equal(order.items.at(-1).status,'preparing');
 const results=await Promise.allSettled([change(order,'ready'),change(order,'dispatched')]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
 order=(await WarehouseService.listOrders(warehouse)).find(o=>o.id===order.id);
 order=await WarehouseService.updateDraftOrder(order.id,{expectedVersion:order.version,items:[{id:firstId,productId:1,quantity:1}]},warehouse,4,true);
 assert.equal(order.items.length,1);
 order=await change(order,'delivered');assert.equal(order.status,'delivered');
 const movements=Number((await client.execute('SELECT count(*) n FROM inventory_movements')).rows[0].n);
 const duplicate=await change(order,'delivered');assert.equal(duplicate.duplicated,true);
 assert.equal(Number((await client.execute('SELECT count(*) n FROM inventory_movements')).rows[0].n),movements);
 await assert.rejects(()=>WarehouseService.updateDraftOrder(order.id,{expectedVersion:order.version,items:[]},warehouse,4,true),e=>e.status===409);
 assert.equal((await CustomerService.getDetail(2,warehouse)).debt,18);
 order=await WarehouseService.reopenOrder(order.id,{expectedVersion:order.version,reason:'Corrección controlada'},1,warehouse);
 assert.equal((await CustomerService.getDetail(2,warehouse)).debt,0);assert.equal(await stock(),before);
 order=await change(order,'dispatched');
 order=await change(order,'delivered');assert.equal((await CustomerService.getDetail(2,warehouse)).debt,18);
 assert.equal(await stock(1),localBefore);
 assert.ok((await client.execute('SELECT * FROM warehouse_order_audit WHERE user_id=4')).rows.length>=4);
 await WarehouseService.reopenOrder(order.id,{expectedVersion:order.version,reason:'Restaurar prueba'},1,warehouse);
});

test('fallo de stock revierte todos los productos y no deja estados ni auditoría parcial',async()=>{
 const before=await stock();const order=await create([{productId:1,quantity:1,unitPrice:18},{productId:2,quantity:99999,unitPrice:12}]);
 await assert.rejects(()=>change(order,'dispatched'),e=>e.status===409);
 assert.equal(await stock(),before);
 const persisted=(await WarehouseService.listOrders(warehouse)).find(o=>o.id===order.id);
 assert.equal(persisted.version,0);assert.ok(persisted.items.every(i=>i.status==='preparing'));
 await change(order,'cancelled');
});

test('líquidos: cantidades decimales en reparto ajustan sólo diferencias y la eliminación conserva auditoría',async()=>{
 const {WarehouseLiquidsService:liquids}=await import('./warehouseLiquids.service.js');
 await liquids.save(null,{name:'Líquido para editar',price:20,cost:5,containers:[{kind:'Granel',capacity:0,count:1,content:10,location:'WAREHOUSE'},{kind:'Granel',capacity:0,count:1,content:7,location:'LOCAL'}],idempotencyKey:'edit-liquid'},1,warehouse);
 const get=async()=>(await liquids.list(warehouse)).find(p=>p.name==='Líquido para editar');
 let p=await get(),order=await create([{productId:p.id,quantity:1.25,unitPrice:20},{productId:1,quantity:1,unitPrice:18}]);
 const itemId=order.items[0].id,source=p.containers.find(c=>c.location==='WAREHOUSE');
 order=await WarehouseService.changeItemStatus(order.id,itemId,'ready',warehouse,order.version,4);
 order=await WarehouseService.changeItemStatus(order.id,itemId,'dispatched',warehouse,order.version,4,{[itemId]:[{containerId:source.id,liters:1.25}]});
 assert.equal((await get()).stock,8.75);
 const payload=qty=>({expectedVersion:order.version,items:order.items.map(i=>({id:i.id,productId:i.productId,quantity:i.id===itemId?qty:i.quantity}))});
 await assert.rejects(()=>WarehouseService.updateDraftOrder(order.id,payload(2.5),warehouse,4,true),e=>e.status===400);
 assert.equal((await get()).stock,8.75);
 order=await WarehouseService.updateDraftOrder(order.id,{...payload(2.5),liquidAllocations:{[itemId]:[{containerId:source.id,liters:1.25}]}},warehouse,4,true);
 assert.equal((await get()).stock,7.5);
 order=await WarehouseService.updateDraftOrder(order.id,payload(1.125),warehouse,4,true);
 assert.equal((await get()).stock,8.875);
 order=await WarehouseService.updateDraftOrder(order.id,{expectedVersion:order.version,items:order.items.filter(i=>i.id!==itemId).map(i=>({id:i.id,productId:i.productId,quantity:i.quantity}))},warehouse,4,true);
 p=await get();assert.equal(p.stock,10);assert.equal(p.inLocal,7);
 assert.ok((await client.execute({sql:'SELECT removed_at FROM warehouse_order_items WHERE id=?',args:[itemId]})).rows[0].removed_at);
 await change(order,'cancelled');
});

test('gestión semanal: creación y entrega entre semanas, caja sin pagos y pendientes visibles',async t=>{
 const {activityPeriod}=await import('./warehouseActivity.service.js');
 assert.deepEqual(activityPeriod('week','2026-12-06'),{period:'week',start:'2026-11-30',end:'2026-12-07'});
 assert.equal(activityPeriod('week','2026-12-07').start,'2026-12-07');
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-04T13:00:00Z')});
 try {
  let order=await create([{productId:1,quantity:1,unitPrice:18}]);
  t.mock.timers.setTime(new Date('2026-12-08T13:00:00Z').getTime());
  assert.ok((await WarehouseService.operations(warehouse)).orders.some(o=>o.id===order.id));
  const pending=await WarehouseActivityService.stats(warehouse,{period:'week',date:'2026-12-08'});
  assert.ok(pending.operations.previousPending>=1);
  for(const status of ['ready','dispatched','delivered'])order=await change(order,status);
  const first=await WarehouseActivityService.stats(warehouse,{period:'week',date:'2026-12-04'});
  const second=await WarehouseActivityService.stats(warehouse,{period:'week',date:'2026-12-08'});
  assert.equal(first.summary.orderCents,0);assert.equal(second.summary.orderCents,1800);
  assert.equal(second.summary.incomeCents,0);assert.equal(second.summary.netCents,0);
  assert.ok((await WarehouseActivityService.day(warehouse,'2026-12-08')).orders.some(o=>o.id===order.id));
  await WarehouseActivityService.expense(warehouse,{concept:'Pendiente',amount:10,status:'pending',method:'cash',occurredAt:'2026-12-08T10:00',idempotencyKey:'weekly-pending'},1);
  assert.equal((await WarehouseActivityService.stats(warehouse,{period:'week',date:'2026-12-08'})).summary.netCents,0);
 } finally {t.mock.timers.reset();}
});
