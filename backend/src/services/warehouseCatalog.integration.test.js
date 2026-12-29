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

let catalog,base,bottle,bidon,supply;
const key=()=>crypto.randomUUID();
const costs=container=>({raw:{mode:'volume'},container:{supplyId:container,quantity:1},label:{amountCents:1000},wrap:{amountCents:2000},labor:{amountCents:3000}});
const refresh=()=>catalog.list(warehouse);
const op=(data,employee=false)=>catalog.operate(warehouse,{reason:'Prueba controlada',idempotencyKey:key(),...data},employee?4:1,employee);
const basePayload={name:'Lavandina prueba',category:'Lavandinas',variety:'Original',unit:'L',mode:'bulk',rawCost:800,minStock:5};
const presentationPayload=(name,volume,packUnits,container)=>({baseId:base.id,name,code:'DUPLICADO',volume,packUnits,costConfig:costs(container),retailPrice:1000,targetBps:10000,priceLevels:[]});

test('configuración simple de envases: costo vinculado y stock auditado sin cambiar precios, productos ni Local',async()=>{
 const {WarehouseCatalogService:service}=await import('./warehouseCatalog.service.js');
 const localBefore=(await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows;
 const productsBefore=(await client.execute('SELECT * FROM products')).rows;
 const b=await service.save(warehouse,'base',{...basePayload,name:'Base de control de envases',rawCost:10,minStock:0,mode:'purchased'},1);
 let s=await service.save(warehouse,'supply',{name:'Envase de control',kind:'container',capacity:1,cost:100,trackStock:true},1);
 const p=await service.save(warehouse,'presentation',{baseId:b.id,name:'Producto de control',volume:1,packUnits:1,costConfig:costs(s.id),retailPrice:1000,targetBps:10000,priceLevels:[]},1);
 const before=(await service.list(warehouse)).presentations.find(row=>row.id===p.id);
 const preview=await service.preview(warehouse,'supply',s.id,{cost:125.50});
 s=await service.save(warehouse,'supply',{name:s.name,kind:'container',capacity:1,cost:125.50,trackStock:true,expectedVersion:s.version,impactToken:preview.token},1,s.id);
 const afterCost=(await service.list(warehouse)).presentations.find(row=>row.id===p.id);
 assert.equal(afterCost.cost.components.container,12550);
 assert.equal(afterCost.cost.unitCents,before.cost.unitCents+2550);
 assert.equal(afterCost.retail_cents,before.retail_cents);
 assert.equal(afterCost.stock_units,before.stock_units);
 const request={kind:'supply-adjust',supplyId:s.id,units:17,expectedVersion:s.version,reason:'Ajuste físico desde Configuración',idempotencyKey:key()};
 const adjusted=await service.operate(warehouse,request,1);
 assert.equal((await service.operate(warehouse,request,1)).duplicated,true);
 const final=await service.list(warehouse),afterStock=final.presentations.find(row=>row.id===p.id);
 assert.deepEqual(afterStock,afterCost);
 assert.equal(final.supplies.find(row=>row.id===s.id).stock_units,17);
 assert.equal(final.supplies.find(row=>row.id===s.id).cost_cents,12550);
 const movement=(await client.execute({sql:'SELECT * FROM warehouse_catalog_operations WHERE id=?',args:[adjusted.id]})).rows[0];
 assert.equal(movement.operation,'supply-adjust');assert.equal(movement.reason,request.reason);
 assert.deepEqual((await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows,localBefore);
 assert.deepEqual((await client.execute('SELECT * FROM products')).rows,productsBefore);
});

test('inventario independiente: 168 L físicos, transformación múltiple atómica, merma e idempotencia',async()=>{
 ({WarehouseCatalogService:catalog}=await import('./warehouseCatalog.service.js'));
 const localBefore=(await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows;
 base=await catalog.save(warehouse,'base',basePayload,1);
 supply=await catalog.save(warehouse,'supply',{name:'Botella estándar',kind:'container',capacity:1,cost:100,trackStock:false},1);
 const drum=await catalog.save(warehouse,'supply',{name:'Bidón 5 L',kind:'container',capacity:5,cost:600,trackStock:false},1);
 bottle=await catalog.save(warehouse,'presentation',presentationPayload('Lavandina 1 L',1,8,supply.id),1);
 bidon=await catalog.save(warehouse,'presentation',presentationPayload('Lavandina 5 L',5,1,drum.id),1);
 await op({kind:'production',baseId:base.id,quantity:150,expectedVersion:0},true);
 await op({kind:'receipt',presentationId:bottle.id,units:3,expectedVersion:0});
 await op({kind:'receipt',presentationId:bidon.id,units:3,expectedVersion:0});
 let data=await refresh(),b=data.bases.find(b=>b.id===base.id);
 assert.equal(b.total_qty,168000);assert.equal(b.packaged_qty,18000);
 const request={kind:'packaging',baseId:base.id,expectedVersion:b.version,lines:[{presentationId:bidon.id,units:10,expectedVersion:1}],idempotencyKey:key()};
 await op(request,true);await op(request,true);
 data=await refresh();b=data.bases.find(b=>b.id===base.id);assert.equal(b.stock_qty,100000);assert.equal(data.presentations.find(p=>p.id===bidon.id).stock_units,13);assert.equal(b.total_qty,168000);
 await assert.rejects(()=>op({...request,idempotencyKey:key()}),e=>e.status===409);
 const before=JSON.stringify((await refresh()).bases);
 await assert.rejects(()=>op({kind:'packaging',baseId:base.id,expectedVersion:b.version,lines:[{presentationId:bottle.id,units:20,expectedVersion:1},{presentationId:bidon.id,units:99,expectedVersion:2}]}),e=>e.status===409);
 assert.equal(JSON.stringify((await refresh()).bases),before);
 await op({kind:'packaging',baseId:base.id,expectedVersion:b.version,lines:[{presentationId:bottle.id,units:20,expectedVersion:1},{presentationId:bidon.id,units:5,expectedVersion:2}],loss:0.5},true);
 data=await refresh();b=data.bases.find(b=>b.id===base.id);assert.equal(b.stock_qty,54500);assert.equal(b.total_qty,167500);
 const attempts=await Promise.allSettled([op({kind:'production',baseId:base.id,quantity:1,expectedVersion:b.version},true),op({kind:'production',baseId:base.id,quantity:1,expectedVersion:b.version},true)]);
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 assert.deepEqual((await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows,localBefore);
});

test('costos centralizados, pendientes, cinco componentes, precios explícitos y stock de insumos',async()=>{
 let data=await refresh();const p=data.presentations.find(p=>p.id===bottle.id);
 assert.equal(p.cost.unitCents,96000);
 const preview=await catalog.preview(warehouse,'supply',supply.id,{cost:150});
 assert.equal(preview.count,1);assert.equal(preview.changes[0].id,bottle.id);
 await assert.rejects(()=>catalog.save(warehouse,'supply',{name:'Botella estándar',kind:'container',capacity:1,cost:150,expectedVersion:supply.version},1,supply.id),e=>e.status===409);
 supply=await catalog.save(warehouse,'supply',{name:'Botella estándar',kind:'container',capacity:1,cost:150,expectedVersion:supply.version,impactToken:preview.token,trackStock:true},1,supply.id);
 data=await refresh();const updated=data.presentations.find(p=>p.id===bottle.id);
 assert.equal(updated.cost.unitCents,101000);assert.equal(updated.retail_cents,100000);
 const pBase=data.bases.find(b=>b.id===base.id),before=data.presentations.find(p=>p.id===bidon.id).stock_units;
 await assert.rejects(()=>op({kind:'packaging',baseId:base.id,expectedVersion:pBase.version,lines:[{presentationId:bottle.id,units:1,expectedVersion:updated.version}]}),e=>e.status===409);
 assert.equal((await refresh()).presentations.find(p=>p.id===bidon.id).stock_units,before);
 await op({kind:'supply-receipt',supplyId:supply.id,units:10,expectedVersion:supply.version});
 const pricePreview=updated.suggestedCents;
 await catalog.applyPrices(warehouse,{items:[{id:updated.id,expectedVersion:updated.version,previewCents:pricePreview}]},1);
 data=await refresh();assert.equal(data.presentations.find(p=>p.id===bottle.id).retail_cents,202000);
 assert.equal(data.presentations.find(p=>p.id===bottle.id).cost.unitCents,101000);
 const unknown=await catalog.save(warehouse,'presentation',{...presentationPayload('Costo pendiente',0.9,10,supply.id),costConfig:{},retailPrice:0},1);
 const result=(await refresh()).presentations.find(p=>p.id===unknown.id);assert.equal(result.cost.unitCents,null);assert.equal(result.pricePending,true);
 await assert.rejects(()=>catalog.quote(warehouse,{id:unknown.id,quantity:1}),e=>e.status===400);
});

test('precios por bulto y unidades, pedidos con faltantes, costo histórico y remitos sin efectos comerciales',async()=>{
 const data=await refresh(),current=data.presentations.find(p=>p.id===bottle.id);
 bottle=await catalog.save(warehouse,'presentation',{...presentationPayload('Lavandina 1 L',1,8,supply.id),retailPrice:15,priceLevels:[{name:'Bulto',kind:'packs',minQuantity:1,priceCents:10000,targetBps:0}],expectedVersion:current.version},1,bottle.id);
 const q=await catalog.quote(warehouse,{id:bottle.id,quantity:19});assert.equal(q.totalCents,24500);
 let order=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+bottle.id,packs:2,looseUnits:3,priceLevel:'auto'}]},1,warehouse);
 assert.equal(order.items[0].quantity,19);assert.equal(order.total,245);
 const bulkBefore=(await refresh()).bases.find(b=>b.id===base.id).stock_qty;
 for(const status of ['ready','dispatched']) order=await WarehouseService.changeOrderStatus(order.id,status,1,warehouse,order.version);
 order=await WarehouseService.changeOrderStatus(order.id,'delivered',1,warehouse,order.version);
 assert.equal((await refresh()).bases.find(b=>b.id===base.id).stock_qty,bulkBefore,'la venta no descuenta granel');
 const originalCost=order.items[0].unitCost;
 const {warehouseProfitability,WarehouseRemitService}=await import('./warehouseReporting.service.js');
 const snapshot=await warehouseProfitability(warehouse,{period:'all'});assert.equal(snapshot.summary.salesCents,24500);assert.equal(snapshot.summary.costCents,Math.round(originalCost*19*100));
 const count=(await client.execute('SELECT count(*) n FROM warehouse_catalog_operations')).rows[0].n;
 const remit=await WarehouseRemitService.issue(warehouse,order.id,1),again=await WarehouseRemitService.issue(warehouse,order.id,4,true);
 assert.equal(remit.number,again.number);assert.equal(remit.items[0].packs,2);assert.equal(remit.items[0].loose,3);assert.equal(again.items[0].price,undefined);assert.equal(again.totalCents,undefined);
 assert.equal((await client.execute('SELECT count(*) n FROM warehouse_catalog_operations')).rows[0].n,count);
 const impact=await catalog.preview(warehouse,'base',base.id,{rawCost:900});const b=(await refresh()).bases.find(b=>b.id===base.id);
 await catalog.save(warehouse,'base',{...basePayload,rawCost:900,expectedVersion:b.version,impactToken:impact.token},1,b.id);
 assert.deepEqual((await warehouseProfitability(warehouse,{period:'all'})).summary,snapshot.summary);
 assert.deepEqual(await WarehouseRemitService.get(warehouse,remit.number),remit);
 const pending=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+bottle.id,quantity:100}]},1,warehouse);
 const operations=await WarehouseService.operations(warehouse);assert.ok(operations.packaging.find(p=>p.presentationId===bottle.id).toPackage>0);
 await assert.rejects(()=>WarehouseService.changeOrderStatus(pending.id,'dispatched',1,warehouse,pending.version),e=>e.status===409);
});

test('conciliación e importación: códigos repetidos y vacíos, precios cero, referencias e idempotencia',async()=>{
 const {WarehouseCatalogImport:importer}=await import('./warehouseCatalogImport.service.js');
 const payload={source:'prueba-sintética-no-fotografías',rows:[{key:'1',name:'A referencia',baseName:'Referencia A',category:'Prueba',unit:'L',volume:1,packUnits:8,code:'111',retailPrice:0,packPrice:100},{key:'2',name:'B referencia',baseName:'Referencia B',category:'Prueba',unit:'L',volume:5,packUnits:1,code:'111',retailPrice:20,packPrice:19},{key:'3',name:'C referencia',baseName:'Referencia C',category:'Prueba',unit:'u',volume:1,packUnits:1,retailPrice:30}]};
 const preview=await importer.preview(warehouse,payload);assert.equal(preview.duplicates.length,1);assert.equal(preview.counts.review,3);
 assert.equal((await importer.apply(warehouse,{...payload,previewToken:preview.token},1)).imported,3);
 const retry=await importer.preview(warehouse,payload);assert.equal((await importer.apply(warehouse,{...payload,previewToken:retry.token},1)).imported,0);
 const p=(await refresh()).presentations.find(p=>p.name==='A referencia');assert.equal(p.retail_cents,null);assert.equal(p.stock_units,0);assert.equal(p.cost.unitCents,null);
 const conflict=await importer.preview(warehouse,{...payload,rows:[{...payload.rows[0],retailPrice:99}]});assert.equal(conflict.rows[0].status,'source-conflict');
});

test('API: empleado opera sin precios y no configura costos, precios ni finanzas',async()=>{
 const app=express();app.use(express.json());app.use('/api/warehouse',(await import('../routes/warehouse.routes.js')).default);
 const server=app.listen(0);await new Promise(r=>server.once('listening',r));
 const url='http://127.0.0.1:'+server.address().port+'/api/warehouse/catalog';
 const headers={Authorization:'Bearer '+jwt.sign({id:4,role:'EMPLEADO_GALPON'},process.env.JWT_SECRET),'X-Business-Unit':'WAREHOUSE','Content-Type':'application/json'};
 try {
  const response=await fetch(url,{headers});assert.equal(response.status,200);const data=await response.json();
  const check=v=>{if(v&&typeof v==='object')for(const [k,n] of Object.entries(v)){assert.ok(!/cost|price|profit|gain|retail|reference|target/i.test(k),k);check(n);}};check(data);
  for(const path of ['/profitability','/presentation/1/history','/import/reference'])assert.equal((await fetch(url+path,{headers})).status,403);
  for(const path of ['/base','/supply','/pack-types','/prices/apply','/cost-preview'])assert.equal((await fetch(url+path,{headers,method:'POST',body:'{}'})).status,403);
  assert.equal((await fetch(url+'/containers/'+supply.id,{headers,method:'DELETE',body:'{}'})).status,403);
  assert.equal((await fetch(url+'/operations',{headers,method:'POST',body:JSON.stringify({kind:'adjust',baseId:base.id,quantity:999})})).status,400);
  assert.equal((await fetch(url+'/operations',{headers:{...headers,'X-Business-Unit':'LOCAL'},method:'POST',body:JSON.stringify({kind:'production'})})).status,403);
  const row=(await client.execute('SELECT id,order_id FROM warehouse_remits LIMIT 1')).rows[0];
  const remitResponse=await fetch(url+'/orders/'+row.order_id+'/remits',{headers,method:'POST',body:'{}'});assert.equal(remitResponse.status,200);check(await remitResponse.json());
  const oldRemit=await fetch(url+'/remits/'+row.id,{headers});assert.equal(oldRemit.status,200);check(await oldRemit.json());
 }finally{await new Promise(r=>server.close(r));}
});

test('costos por lote y tapas separadas: rendimiento real, vista previa, consumo y rollback',async()=>{
 const newBase=await catalog.save(warehouse,'base',{...basePayload,name:'Producto con tapa separada'},1);
 const cap=await catalog.save(warehouse,'supply',{name:'Tapa no incluida',kind:'cap',cost:10,trackStock:true},1);
 const cfg=costs(supply.id);cfg.container.capSupplyId=cap.id;
 const p=await catalog.save(warehouse,'presentation',{...presentationPayload('Unidad con tapa',1,1,supply.id),baseId:newBase.id,costConfig:cfg},1);
 const impact=await catalog.preview(warehouse,'base',newBase.id,{rawCost:400});
 const financeBefore=(await client.execute('SELECT count(*) n FROM account_movements')).rows[0].n;
 await op({kind:'production',baseId:newBase.id,quantity:2.5,batchCost:1000,costImpactToken:impact.token,expectedVersion:0});
 let data=await refresh(),b=data.bases.find(b=>b.id===newBase.id);
 assert.equal(b.raw_cost_cents,40000);assert.equal(b.stock_qty,2500);
 assert.equal(data.presentations.find(row=>row.id===p.id).cost.components.container,16000);
 await assert.rejects(()=>op({kind:'packaging',baseId:b.id,expectedVersion:b.version,lines:[{presentationId:p.id,units:1,expectedVersion:0}]}),e=>e.status===409);
 assert.equal((await refresh()).bases.find(row=>row.id===b.id).stock_qty,2500);
 await op({kind:'supply-receipt',supplyId:cap.id,units:2,expectedVersion:0});
 await op({kind:'packaging',baseId:b.id,expectedVersion:b.version,lines:[{presentationId:p.id,units:1,expectedVersion:0}]},true);
 data=await refresh();assert.equal(data.supplies.find(s=>s.id===cap.id).stock_units,1);assert.equal(data.bases.find(row=>row.id===b.id).stock_qty,1500);
 assert.equal((await client.execute('SELECT count(*) n FROM account_movements')).rows[0].n,financeBefore);
});

test('remitos extensos conservan todas las líneas, código, bultos y cantidades históricas',async()=>{
 const {WarehouseRemitService}=await import('./warehouseReporting.service.js');
 const order=await WarehouseService.createOrder({customerId:2,status:'confirmed',items:Array.from({length:100},()=>({productId:'presentation:'+bottle.id,quantity:9}))},1,warehouse);
 const remit=await WarehouseRemitService.issue(warehouse,order.id,1);
 assert.equal(remit.items.length,100);assert.ok(remit.items.every(i=>i.packs===1&&i.loose===1&&i.packUnits===8));
 assert.deepEqual(await WarehouseRemitService.get(warehouse,remit.number),remit);
});

test('54 referencias fotográficas: conciliación, revisión de capacidad, importación sin stock y reintento',async()=>{
 const {warehouseCatalogReference:payload}=await import('./warehouseCatalogReference.js');
 const {WarehouseCatalogImport:importer}=await import('./warehouseCatalogImport.service.js');
 assert.equal(payload.rows.length,54);
 assert.equal(new Set(payload.rows.map(r=>r.category)).size,19);
 assert.equal(payload.rows.filter(r=>!r.code).length,11);
 assert.equal(payload.rows.filter(r=>r.retailPrice===0).length,3);
 const localBefore=(await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows;
 // El catálogo de líquidos también debe conciliarse; el código está en barcode.
 await client.execute("INSERT INTO warehouse_liquid_products(name,barcode) VALUES('Histórico por código','7797395000403')");
 const preview=await importer.preview(warehouse,payload);
 assert.equal(preview.duplicates.length,3);
 assert.equal(preview.rows[0].status,'review');assert.equal(preview.rows[0].legacyMatches[0].kind,'liquid');
 assert.equal(preview.rows.filter(r=>r.row.reviewRequired).length,2);
 assert.ok(preview.rows.filter(r=>r.row.reviewRequired).every(r=>r.status==='review'));
 const mismatch=preview.rows.filter(r=>r.warnings.some(w=>w.includes('distinto de')));
 assert.deepEqual(mismatch.map(r=>r.row.name),['GEL MASTER x 250 ml.']);
 await assert.rejects(()=>importer.apply(warehouse,{...payload,previewToken:preview.token},1),e=>e.status===409);
 assert.equal((await client.execute({sql:'SELECT count(*) n FROM warehouse_catalog_imports WHERE source_key LIKE ?',args:[payload.source+':%']})).rows[0].n,0);
 // La aceptación de los casos ambiguos se simula sólo en esta base temporal.
 const resolutions=Object.fromEntries(preview.rows.filter(r=>r.status==='review').map(r=>[r.key,'create']));
 assert.equal((await importer.apply(warehouse,{...payload,previewToken:preview.token,resolutions},1)).imported,54);
 const imported=(await client.execute({sql:'SELECT p.* FROM warehouse_presentations p JOIN warehouse_catalog_imports i ON i.presentation_id=p.id WHERE i.source_key LIKE ?',args:[payload.source+':%']})).rows;
 assert.equal(imported.length,54);assert.ok(imported.every(p=>p.stock_units===0&&p.cost_config==='{}'));
 assert.equal(imported.filter(p=>p.retail_cents===null).length,3);
 assert.equal(imported.filter(p=>p.code==='7797999000502').length,5);
 const master=imported.find(p=>p.name==='GEL MASTER x 250 ml.');
 assert.equal(master.retail_cents,147280);assert.equal(JSON.parse(master.price_levels)[0].priceCents,3534720);
 const retry=await importer.preview(warehouse,payload);
 assert.equal((await importer.apply(warehouse,{...payload,previewToken:retry.token},1)).imported,0);
 assert.deepEqual((await client.execute('SELECT * FROM business_unit_products WHERE business_unit_id=1')).rows,localBefore);
});

test('editor de Stock: alta atómica, centavos, envase vigente, categoría, alias y bulto archivado',async()=>{
 const {WarehouseStockOptionsService}=await import('./warehouseStockOptions.service.js');
 await WarehouseStockOptionsService.save(warehouse,'category',{name:'Editor Galpón'},1);
 let type=await catalog.savePackType(warehouse,{name:'Caja de prueba'},1);
 type=await catalog.savePackType(warehouse,{name:'Fardo de prueba',expectedVersion:type.version},1,type.id);
 await client.execute("INSERT INTO warehouse_catalog_pack_types(id,business_unit_id,name,name_key) VALUES(999,1,'Ajeno','ajeno')");
 const container=await catalog.save(warehouse,'supply',{name:'Envase editor',kind:'container',cost:600,trackStock:true},1);
 const costConfig={raw:{mode:'specific',amountCents:440000},container:{supplyId:container.id},label:{amountCents:0},wrap:{amountCents:0},labor:{amountCents:0}};
 const draft={name:'Producto del editor',category:'Editor Galpón',createBase:true,unit:'u',volume:2,packUnits:6,packTypeId:type.id,barcode:'00071',minStock:3,
  editorPricing:true,retailPrice:7000,priceLevels:[],costConfig,createKey:key()};
 const basesBefore=(await refresh()).bases.length;
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...draft,packTypeId:999},1),e=>e.status===400);
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...draft,minStock:-1},1),e=>e.status===400);
 assert.equal((await refresh()).bases.length,basesBefore);
 const pending={...draft,costConfig:{...costConfig,labor:{amountCents:null}}};
 assert.deepEqual((await catalog.costPreview(warehouse,pending)).pending,['labor']);
 const created=await catalog.save(warehouse,'presentation',pending,1);
 assert.equal((await catalog.save(warehouse,'presentation',pending,1)).id,created.id);
 assert.equal((await refresh()).bases.length,basesBefore+1);
 const findProduct=async()=>(await refresh()).presentations.find(p=>p.id===created.id);
 assert.equal((await findProduct()).cost.unitCents,null);
 assert.equal((await findProduct()).retail_cents,700000);

 const edit={...draft,createBase:false,baseId:created.base_id,expectedVersion:created.version,barcode:'00072'};
 const preview=await catalog.costPreview(warehouse,{...edit,presentationId:created.id});
 assert.equal(preview.components.labor,0);
 assert.equal(preview.unitCents,500000);
 assert.equal(preview.packCents,3000000);
 const priced=await catalog.save(warehouse,'presentation',{...edit,marginBps:3500,priceLevels:[
  {name:'Desde tres',kind:'units',minQuantity:3,priceCents:660000},
  {name:'Fardo de seis',kind:'packs',minQuantity:1,priceCents:3900000},
 ]},1,created.id);
 assert.equal(priced.retail_cents,675000);
 assert.equal((await catalog.quote(warehouse,{id:created.id,quantity:13})).totalCents,8475000);
 assert.equal((await catalog.quote(warehouse,{id:created.id,quantity:3})).totalCents,1980000);
 const updated={...edit,expectedVersion:priced.version,priceLevels:JSON.parse(priced.price_levels)};
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...updated,priceLevels:[...updated.priceLevels,
  {name:'Mismo umbral',kind:'units',minQuantity:6,priceCents:1}]},1,created.id),e=>e.status===400);
 const manual=await catalog.save(warehouse,'presentation',updated,1,created.id);
 assert.equal((await findProduct()).profitability,40);
 assert.deepEqual((await findProduct()).codeAliases,['00071']);
 type=await catalog.savePackType(warehouse,{active:false,expectedVersion:type.version},1,type.id);
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...draft,createKey:key()},1),e=>e.status===400);
 const changed=await catalog.save(warehouse,'presentation',{...updated,expectedVersion:manual.version,category:'Lavandinas'},1,created.id);
 let data=await refresh();
 assert.equal(data.bases.find(b=>b.id===created.base_id).category,'Editor Galpón');
 assert.equal((await findProduct()).category,'Lavandinas');
 assert.equal((await findProduct()).packTypeName,type.name);
 const order=await WarehouseService.createOrder({customerId:2,status:'draft',items:[{productId:'presentation:'+created.id,quantity:13}]},1,warehouse);
 const snapshot=async()=>(await client.execute({sql:'SELECT snapshot_code,snapshot_category,snapshot_price_rule,unit_cost,total FROM warehouse_order_items WHERE order_id=?',args:[order.id]})).rows[0];
 const before=await snapshot();
 assert.equal(before.snapshot_code,'00072');
 assert.equal(before.snapshot_category,'Lavandinas');
 assert.equal(before.total,85000);
 assert.equal(before.unit_cost,5000);
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...updated,expectedVersion:changed.version,packUnits:10},1,created.id),e=>e.status===400);
 const impact=await catalog.preview(warehouse,'supply',container.id,{cost:700});
 await catalog.save(warehouse,'supply',{name:container.name,kind:'container',cost:700,trackStock:true,impactToken:impact.token,expectedVersion:container.version},1,container.id);
 assert.equal((await findProduct()).cost.unitCents,510000);
 assert.equal((await findProduct()).retail_cents,700000);
 assert.deepEqual(await snapshot(),before);
});

test('editar una presentación anterior conserva fórmula, otras categorías, consumos y precios inactivos',async()=>{
 const formula=await catalog.save(warehouse,'base',{...basePayload,name:'Fórmula histórica del editor'},1);
 const cap=await catalog.save(warehouse,'supply',{name:'Tapa histórica editor',kind:'cap',cost:20,trackStock:true},1);
 const label=await catalog.save(warehouse,'supply',{name:'Etiqueta histórica editor',kind:'label',cost:30,trackStock:true},1);
 const wrap=await catalog.save(warehouse,'supply',{name:'Envoltorio histórico editor',kind:'wrap',cost:30,trackStock:true},1);
 const priorCost={...costs(),container:{amountCents:0,capSupplyId:cap.id},label:{supplyId:label.id},wrap:{supplyId:wrap.id,mode:'pack'}};
 const historical={...presentationPayload('Presentación histórica del editor',0.9,4),baseId:formula.id,costConfig:priorCost,
  priceLevels:[{name:'Anterior',kind:'units',minQuantity:2,priceCents:1000,active:false}]};
 const prior=await catalog.save(warehouse,'presentation',historical,1);
 const sibling=await catalog.save(warehouse,'presentation',{...historical,name:'Otra presentación de la fórmula'},1);
 const edit={...historical,editorPricing:true,category:'Editor Galpón',priceLevels:[],expectedVersion:prior.version,costConfig:JSON.parse(prior.cost_config)};
 const saved=await catalog.save(warehouse,'presentation',edit,1,prior.id);
 assert.equal(saved.base_id,prior.base_id);
 assert.equal(saved.cost_config,prior.cost_config);
 assert.deepEqual(JSON.parse(saved.price_levels),JSON.parse(prior.price_levels));
 const view=async()=>(await refresh()).presentations.find(p=>p.id===prior.id);
 assert.equal((await refresh()).presentations.find(p=>p.id===sibling.id).category,formula.category);
 for(const s of [cap,label,wrap])await op({kind:'supply-receipt',supplyId:s.id,units:4,expectedVersion:s.version});
 await op({kind:'production',baseId:formula.id,quantity:2,expectedVersion:formula.version});
 const packaging=await op({kind:'packaging',baseId:formula.id,expectedVersion:formula.version+1,lines:[{presentationId:prior.id,units:2,expectedVersion:saved.version}]});
 assert.equal(packaging.changes.find(c=>c.entity==='supply'&&c.id===wrap.id).difference,-1);
 assert.equal(packaging.changes.find(c=>c.entity==='supply'&&c.id===cap.id).difference,-2);
 assert.equal(packaging.changes.find(c=>c.entity==='supply'&&c.id===label.id).difference,-2);
 const p=await view();
 const conversion={...edit,expectedVersion:p.version,costConfig:{...p.cost_config,wrap:{mode:'unit',amountCents:p.cost.components.wrap}}};
 await assert.rejects(()=>catalog.save(warehouse,'presentation',conversion,1,p.id),e=>e.status===400);
 await catalog.save(warehouse,'presentation',{...conversion,fixedConversions:['wrap']},1,p.id);
 assert.equal((await view()).cost.unitCents,p.cost.unitCents);
 assert.deepEqual(JSON.parse((await catalog.history(warehouse,'presentation',p.id))[0].after_json).fixedConversions,['wrap']);
});

test('costos confirmados en cero, unidad editable sin historial y nueva fórmula de granel',async()=>{
 const zero=Object.fromEntries(['raw','container','label','wrap','labor'].map(key=>[key,{mode:key==='raw'?'specific':'unit',amountCents:0}]));
 const draft={name:'Producto de costo cero',unit:'u',volume:3,packUnits:1,createBase:true,editorPricing:true,retailPrice:12.34,priceLevels:[],costConfig:zero};
 const p=await catalog.save(warehouse,'presentation',draft,1);
 const stored=(await refresh()).presentations.find(row=>row.id===p.id);
 assert.equal(stored.cost.unitCents,0);
 assert.equal(stored.retail_cents,1234);
 assert.equal(stored.profitability,null);
 const edit={...draft,baseId:p.base_id,unit:'L',volume:0.875,expectedVersion:p.version};
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...edit,volume:0.8751},1,p.id),e=>e.status===400);
 const updated=await catalog.save(warehouse,'presentation',edit,1,p.id);
 assert.equal(updated.quantity_per_unit,875);
 assert.equal((await refresh()).bases.find(base=>base.id===p.base_id).unit,'L');
 const bulk=await catalog.save(warehouse,'presentation',{...draft,name:'Nueva fórmula atómica',createBulk:true,unit:'L',volume:1.25},1);
 assert.equal((await refresh()).bases.find(base=>base.id===bulk.base_id).mode,'bulk');
 assert.equal(bulk.quantity_per_unit,1250);
});

test('envases: guarda nombre, costo y stock juntos, pide impacto sólo cuando corresponde y conserva historial al quitar',async()=>{
 const original={kind:'container',name:'Envase por editar',capacity:1,cost:500,trackStock:true,stockUnits:4,saveKey:key()};
 const created=await catalog.save(warehouse,'supply',original,1);
 const createReplay=await catalog.save(warehouse,'supply',original,1);
 assert.equal(createReplay.id,created.id);
 assert.equal(created.stock_units,4);
 assert.equal((await catalog.history(warehouse,'supply',created.id)).length,1);
 await assert.rejects(()=>catalog.archiveContainer(warehouse,created.id,created.version,1),e=>e.status===409);
 await assert.rejects(()=>catalog.save(warehouse,'supply',{...original,active:false,stockUnits:0,expectedVersion:created.version,saveKey:key()},1,created.id),e=>e.status===409);
 const renamed=await catalog.save(warehouse,'supply',{...original,name:'Envase renombrado',cost:525,stockUnits:2,
  expectedVersion:created.version,saveKey:key()},1,created.id);
 assert.equal(renamed.name,'Envase renombrado');
 assert.equal(renamed.cost_cents,52500);
 assert.equal(renamed.stock_units,2);
 const containerConfig={...costs(created.id),raw:{mode:'specific',amountCents:400000}};
 const product=await catalog.save(warehouse,'presentation',{...presentationPayload('Producto con envase renombrado',0.5,2,created.id),
  costConfig:containerConfig},1);
 const stockAndCost={...original,name:renamed.name,cost:600,stockUnits:0,expectedVersion:renamed.version,saveKey:key()};
 const quote=await catalog.save(warehouse,'supply',stockAndCost,1,created.id);
 assert.equal(quote.requiresConfirmation,true);
 assert.equal(quote.impact.count,1);
 assert.equal((await refresh()).supplies.find(s=>s.id===created.id).stock_units,2);
 const updated=await catalog.save(warehouse,'supply',{...stockAndCost,impactToken:quote.impact.token},1,created.id);
 assert.equal(updated.stock_units,0);
 assert.equal(updated.affectedPresentations[0].id,product.id);
 assert.equal(updated.affectedPresentations[0].retail_cents,product.retail_cents);
 const replay=await catalog.save(warehouse,'supply',{...stockAndCost,impactToken:quote.impact.token},1,created.id);
 assert.equal(replay.version,updated.version);
 const archived=await catalog.archiveContainer(warehouse,created.id,updated.version,1);
 assert.equal(archived.active,0);
 const historical=(await refresh()).presentations.find(row=>row.id===product.id);
 assert.equal(historical.cost_config.container.supplyId,created.id);
 assert.equal(historical.cost.components.container,60000);
 assert.equal(JSON.parse((await catalog.history(warehouse,'supply',created.id))[0].after_json).action,'archive');
 const movements=(await catalog.operations(warehouse)).rows.filter(row=>JSON.parse(row.snapshot_json).changes?.some(c=>c.entity==='supply'&&c.id===created.id));
 assert.deepEqual(movements.map(row=>JSON.parse(row.snapshot_json).changes[0].after),[0,2,4]);
 await assert.rejects(()=>catalog.save(warehouse,'presentation',{...presentationPayload('Asignación de envase retirado',0.5,2,created.id),
  costConfig:containerConfig},1),e=>e.status===400);
});
