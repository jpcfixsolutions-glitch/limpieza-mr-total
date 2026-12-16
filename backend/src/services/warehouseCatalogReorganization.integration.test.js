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

test('fase 5: reorganización, continuidad operativa, permisos y recuperación selectiva',async t=>{
 const {phase5Reference,planCatalogReorganization,reorganizeCatalog,restoreCatalogSelectively}=await import('./warehouseCatalogReorganization.js');
 const backup={verified:true,databaseSha256:'fixture-verified',catalogSha256:'fixture-verified'};
 const localBefore=JSON.stringify((await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows);
 const productsBefore=JSON.stringify((await client.execute('SELECT * FROM products')).rows);
 const categoriesBefore=JSON.stringify((await client.execute('SELECT * FROM categories')).rows);
 const original=await fixture('Lavandina',4,10);
 await client.execute({sql:'UPDATE warehouse_presentations SET name=?,code=?,barcode=? WHERE id=?',args:[phase5Reference.rows[0].name,phase5Reference.rows[0].code,phase5Reference.rows[0].code,original.presentation.id]});
 const old=await fixture('Producto fuera del catálogo',10,0);
 let oldOrder=await order(old.presentation,5);
 const manualTask=await manual(old.base,2);
 await record(manualTask,1);
 const liquid=(await client.execute("INSERT INTO warehouse_liquid_products(name,category,price) VALUES('Líquido histórico','Anterior',7) RETURNING id")).rows[0];
 const container=(await client.execute({sql:"INSERT INTO warehouse_liquid_containers(product_id,kind,capacity_ml,count,content_ml,location) VALUES(?,'Granel',0,1,5000,'WAREHOUSE') RETURNING id",args:[liquid.id]})).rows[0];
 let allocationContainerId=container.id;
 let liquidOrder=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'liquid:'+liquid.id,quantity:3,unitPrice:7}]},1,warehouse);
 let traditionalOrder=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:1,quantity:2,unitPrice:18}]},1,warehouse);
 let oldDraft=await WarehouseService.createOrder({customerId:2,status:'draft',items:[{productId:2,quantity:1,unitPrice:12}]},1,warehouse);
 await client.execute("INSERT INTO warehouse_stock_options(business_unit_id,type,name,name_key) VALUES(2,'category','Anterior','anterior')");
 let result;
 await t.test('respaldo y confirmación obligatorios; 54 presentaciones y 21 familias',async()=>{
  const plan=await planCatalogReorganization(client);assert.equal(plan.identified,54);assert.equal(plan.families.length,21);
  await assert.rejects(()=>reorganizeCatalog(client,{previewToken:plan.token,sourceConfirmed:true}),/respaldo/);
  await assert.rejects(()=>reorganizeCatalog(client,{previewToken:plan.token,backup}),/confirmar/);
  result=await reorganizeCatalog(client,{previewToken:plan.token,backup,sourceConfirmed:true});
  assert.equal(result.reused,1);assert.equal(result.imported,53);assert.equal(result.activePresentations,54);
  assert.deepEqual((await client.execute("SELECT name FROM warehouse_stock_options WHERE type='category' AND active=1")).rows.map(r=>r.name),['Envasados']);
  const data=await catalog.list(warehouse);assert.equal(data.presentations.filter(p=>p.active).length,54);assert.deepEqual(data.categories,['Envasados']);
  assert.equal(data.presentations.find(p=>p.id===original.presentation.id).stock_units,10);assert.equal(data.bases.find(b=>b.id===original.base.id).stock_qty,4000);
  assert.equal((await reorganizeCatalog(client,{previewToken:'retry',backup,sourceConfirmed:true})).idempotent,true);
  assert.equal(Number((await client.execute('SELECT count(*) n FROM warehouse_presentations')).rows[0].n),55);
 });
 await t.test('códigos duplicados no fusionan; precios por pack y capacidades desconocidas',async()=>{
  const data=await catalog.list(warehouse),active=data.presentations.filter(p=>p.active);
  assert.equal(active.filter(p=>p.code==='7797999000502').length,5);
  assert.equal(active.filter(p=>p.capacityPending).length,2);assert.ok(active.filter(p=>p.capacityPending).every(p=>p.volume===null&&p.unit==='u'&&p.mode==='purchased'));
  const gel=active.find(p=>p.name==='GEL MASTER x 250 ml.');assert.equal(gel.retail_cents,147280);assert.equal(gel.price_levels.find(p=>p.name==='Bulto catálogo').priceCents,3534720);
  const zero=active.find(p=>p.name==='CREOLINA x 500 ML.');assert.equal(zero.retail_cents,null);await assert.rejects(()=>order(zero,1));
  assert.ok(active.filter(p=>p.id!==original.presentation.id).every(p=>p.stock_units===0&&p.cost.unitCents===null));
  const {operationalCatalog}=await import('./warehouseCatalog.service.js');const employee=operationalCatalog(data);assert.equal(employee.presentations.length,54);assert.equal('retail_cents' in employee.presentations[0],false);assert.equal('cost' in employee.presentations[0],false);
  const {ProductService}=await import('./product.service.js');assert.equal((await ProductService.getAll(warehouse)).length,0);assert.equal((await ProductService.getAll(local)).length,2);
  const app=express();app.use(express.json());app.use('/api/warehouse',(await import('../routes/warehouse.routes.js')).default);const server=app.listen(0);await new Promise(r=>server.once('listening',r));
  try{const headers={Authorization:'Bearer '+jwt.sign({id:4,role:'EMPLEADO_GALPON'},process.env.JWT_SECRET),'X-Business-Unit':'WAREHOUSE'},response=await fetch('http://127.0.0.1:'+server.address().port+'/api/warehouse/catalog',{headers});assert.equal(response.status,200);const body=await response.json();assert.equal(body.presentations.length,54);const check=value=>{if(value&&typeof value==='object')for(const [key,child]of Object.entries(value)){assert.ok(!/cost|price|retail|profit|margin|money/i.test(key),key);check(child);}};check(body);}finally{await new Promise(r=>server.close(r));}
 });
 await t.test('las ventas directas del Local siguen operativas sin modificar su catálogo',async()=>{
  const {TransactionService}=await import('./transaction.service.js');const before=(await client.execute('SELECT stock,is_available FROM business_unit_products WHERE business_unit_id=2 AND product_id=2')).rows[0];assert.equal(before.is_available,1);
  const sale=await TransactionService.create({total:15,payments:[{methodId:1,type:'Efectivo',amount:15}],items:[{productId:2,quantity:1,price:15,saleMode:'unidad'}],idempotencyKey:key()},1,local);
  assert.ok(sale.id);assert.equal((await client.execute('SELECT stock FROM business_unit_products WHERE business_unit_id=2 AND product_id=2')).rows[0].stock,before.stock-1);
 });
 await t.test('archivados no entran en pedidos nuevos; continúan sólo sus líneas y tareas activas',async()=>{
  await assert.rejects(()=>order(old.presentation,1));
  await assert.rejects(()=>WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'liquid:'+liquid.id,quantity:1,unitPrice:7}]},1,warehouse));
  const operations=await WarehouseService.operations(warehouse);assert.ok(operations.products.some(p=>p.id==='presentation:'+old.presentation.id&&!p.isAvailable));
  assert.ok(operations.products.some(p=>p.id===2&&!p.isAvailable),'El borrador anterior conserva la referencia operativa archivada');
  const {mutateWarehouseOrder}=await import('./warehouseOrderLifecycle.js');
  const stored=(await client.execute({sql:'SELECT version FROM warehouse_presentations WHERE id=?',args:[old.presentation.id]})).rows[0];
  await assert.rejects(()=>catalog.operate(warehouse,{kind:'adjust',presentationId:old.presentation.id,units:0,expectedVersion:stored.version,reason:'Fuera del pedido',idempotencyKey:key()},4,true));
  await catalog.operate(warehouse,{kind:'adjust',presentationId:old.presentation.id,units:0,expectedVersion:stored.version,orderId:oldOrder.id,reason:'Recuento dentro del pedido',idempotencyKey:key()},4,true);
  await assert.rejects(()=>WarehouseService.updateStock(1,{stock:20,expectedStock:20,reason:'Fuera del pedido',idempotencyKey:key()},4,warehouse,true));
  await WarehouseService.updateStock(1,{stock:20,expectedStock:20,orderId:traditionalOrder.id,reason:'Recuento dentro del pedido',idempotencyKey:key()},4,warehouse,true);
  const {WarehouseLiquidsService}=await import('./warehouseLiquids.service.js'),liquidVersion=(await client.execute({sql:'SELECT version FROM warehouse_liquid_products WHERE id=?',args:[liquid.id]})).rows[0].version;
  const liquidPayload={containers:[{kind:'Granel',capacity:0,count:1,content:5,location:'WAREHOUSE'}],expectedVersion:liquidVersion,notes:'Recuento dentro del pedido',idempotencyKey:key()};
  await assert.rejects(()=>WarehouseLiquidsService.save(liquid.id,liquidPayload,4,warehouse,true));
  await WarehouseLiquidsService.save(liquid.id,{...liquidPayload,orderId:liquidOrder.id},4,warehouse,true);
  allocationContainerId=(await client.execute({sql:'SELECT id FROM warehouse_liquid_containers WHERE product_id=?',args:[liquid.id]})).rows[0].id;
  oldOrder=await mutateWarehouseOrder(oldOrder.id,{operation:'edit',expectedVersion:oldOrder.version,items:[{id:oldOrder.items[0].id,productId:'presentation:'+old.presentation.id,quantity:3}]},1,warehouse);
  oldDraft=await mutateWarehouseOrder(oldDraft.id,{operation:'edit',expectedVersion:oldDraft.version,items:[{id:oldDraft.items[0].id,productId:2,quantity:1,unitPrice:12}]},1,warehouse);
  oldDraft=await WarehouseService.changeOrderStatus(oldDraft.id,'confirmed',1,warehouse,oldDraft.version);
  await assert.rejects(()=>tasks.saveManual(warehouse,{baseId:old.base.id,quantity:1,idempotencyKey:key()},1));
  const pending=(await list()).tasks.find(p=>p.id===manualTask.id);await record(pending,1);
  const packaging=await task(old.base.id,'packaging');await record(packaging,3);
  for(const status of ['ready','dispatched','delivered'])oldOrder=await WarehouseService.changeOrderStatus(oldOrder.id,status,4,warehouse,oldOrder.version,{},true);
  for(const status of ['ready','dispatched','delivered'])liquidOrder=await WarehouseService.changeOrderStatus(liquidOrder.id,status,4,warehouse,liquidOrder.version,{[liquidOrder.items[0].id]:[{containerId:allocationContainerId,liters:3}]},true);
  for(const status of ['ready','dispatched','delivered'])traditionalOrder=await WarehouseService.changeOrderStatus(traditionalOrder.id,status,4,warehouse,traditionalOrder.version,{},true);
  for(const status of ['ready','dispatched','delivered'])oldDraft=await WarehouseService.changeOrderStatus(oldDraft.id,status,4,warehouse,oldDraft.version,{},true);
  assert.equal(oldOrder.status,'delivered');assert.equal(liquidOrder.status,'delivered');assert.equal(traditionalOrder.status,'delivered');
  assert.equal((await WarehouseService.operations(warehouse)).products.some(p=>p.id==='presentation:'+old.presentation.id),false);
 });
 await t.test('configuración inicial de granel exige datos explícitos y no altera stock',async()=>{
  let data=await catalog.list(warehouse);const p=data.presentations.find(p=>p.name==='PRECIPITANTE x 1 lt.'),b=data.bases.find(b=>b.id===p.base_id);
  const updated=await catalog.save(warehouse,'base',{name:b.name,category:b.category,variety:b.variety,unit:'L',mode:'bulk',rawCost:'',expectedVersion:b.version},1,b.id);
  assert.equal(updated.stock_qty,0);assert.equal(updated.mode,'bulk');
  const unknown=data.presentations.find(p=>p.capacityPending),unknownBase=data.bases.find(b=>b.id===unknown.base_id);
  const setup=await catalog.save(warehouse,'base',{name:unknownBase.name,category:'Envasados',variety:unknownBase.variety,unit:'L',mode:'bulk',rawCost:'',expectedVersion:unknownBase.version},1,unknownBase.id);
  await assert.rejects(()=>catalog.operate(warehouse,{kind:'packaging',baseId:setup.id,expectedVersion:setup.version,lines:[{presentationId:unknown.id,units:1,expectedVersion:unknown.version}],reason:'Capacidad no confirmada',idempotencyKey:key()},1));
 });
 await t.test('recuperación selectiva conserva stock nuevo, pedidos, auditoría y finanzas posteriores',async()=>{
  const fresh=(await catalog.list(warehouse)).presentations.find(p=>p.name==='LAVANDINA x 2 LTS.');
  await catalog.operate(warehouse,{kind:'receipt',presentationId:fresh.id,units:7,expectedVersion:fresh.version,reason:'Existencia real posterior',idempotencyKey:key()},4,true);
  const orderCount=(await client.execute('SELECT count(*) n FROM warehouse_orders')).rows[0].n;
  const operationsCount=(await client.execute('SELECT count(*) n FROM warehouse_catalog_operations')).rows[0].n;
  const salesCount=(await client.execute('SELECT count(*) n FROM transactions')).rows[0].n;
  await client.execute('UPDATE business_unit_products SET stock=99 WHERE business_unit_id=2 AND product_id=2');
  await client.execute({sql:'UPDATE warehouse_presentations SET name=?,retail_cents=12345 WHERE id=?',args:['Cambio administrativo posterior',original.presentation.id]});
  await assert.rejects(()=>restoreCatalogSelectively(client,result.runId),/Conflicto de recuperación/);
  assert.equal((await client.execute({sql:'SELECT name FROM warehouse_presentations WHERE id=?',args:[original.presentation.id]})).rows[0].name,'Cambio administrativo posterior');
  await client.execute({sql:'UPDATE warehouse_presentations SET retail_cents=? WHERE id=?',args:[Math.round(phase5Reference.rows[0].retailPrice*100),original.presentation.id]});
  const restored=await restoreCatalogSelectively(client,result.runId);assert.equal(restored.preservesStockAndLaterOperations,true);
  assert.equal((await client.execute({sql:'SELECT stock_units FROM warehouse_presentations WHERE id=?',args:[fresh.id]})).rows[0].stock_units,7);
  assert.equal((await client.execute('SELECT count(*) n FROM warehouse_orders')).rows[0].n,orderCount);
  assert.equal((await client.execute('SELECT count(*) n FROM warehouse_catalog_operations')).rows[0].n,operationsCount);
  assert.equal((await client.execute('SELECT count(*) n FROM transactions')).rows[0].n,salesCount);
  assert.equal((await client.execute('SELECT stock FROM business_unit_products WHERE business_unit_id=2 AND product_id=2')).rows[0].stock,99);
  assert.equal((await client.execute({sql:'SELECT name FROM warehouse_presentations WHERE id=?',args:[original.presentation.id]})).rows[0].name,'Cambio administrativo posterior');
  assert.equal((await restoreCatalogSelectively(client,result.runId)).idempotent,true);
  assert.equal(JSON.stringify((await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows),localBefore);
  assert.equal(JSON.stringify((await client.execute('SELECT * FROM products')).rows),productsBefore);
  assert.equal(JSON.stringify((await client.execute('SELECT * FROM categories')).rows),categoriesBefore);
  assert.equal((await client.execute('PRAGMA foreign_key_check')).rows.length,0);
 });
});
