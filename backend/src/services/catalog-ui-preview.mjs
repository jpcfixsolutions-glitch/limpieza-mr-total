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


await(async()=>{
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
await client.batch((await import('../db/warehouseProductionTasksMigration.js')).warehouseProductionTasksMigration.statements,'write');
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
})();
const bcrypt=(await import('bcryptjs')).default;await client.execute({sql:'UPDATE users SET password=? WHERE id IN (1,3,4)',args:[await bcrypt.hash('demo-only',10)]});
for(const file of ['localExpenseStatesMigration','localPartialPaymentsMigration']){const m=(await import('../db/'+file+'.js'))[file];await client.batch(m.statements,'write');}
const {WarehouseCatalogService:catalog}=await import('./warehouseCatalog.service.js');
const base=await catalog.save(warehouse,'base',{name:'Lavandina de prueba',category:'Lavandinas',unit:'L',mode:'bulk',rawCost:800},1);
await catalog.operate(warehouse,{kind:'production',baseId:base.id,quantity:4,reason:'Saldo sintético de prueba',expectedVersion:0,idempotencyKey:'seed-bulk'},1);
const supply=await catalog.save(warehouse,'supply',{name:'Botella 1 L de prueba',kind:'container',capacity:1,cost:100},1);
const demoPresentation=await catalog.save(warehouse,'presentation',{name:'Lavandina 1 L de prueba',baseId:base.id,volume:1,packUnits:8,code:'PRUEBA',retailPrice:1200,costConfig:{raw:{mode:'volume'},container:{supplyId:supply.id,quantity:1},label:{amountCents:1000},wrap:{amountCents:0},labor:{amountCents:5000}},targetBps:3000,priceLevels:[{name:'Mayorista de prueba',kind:'units',minQuantity:8,priceCents:100000,targetBps:0,active:true}]},1);
await catalog.operate(warehouse,{kind:'receipt',presentationId:demoPresentation.id,units:4,reason:'Saldo sintético envasado',expectedVersion:0,idempotencyKey:'seed-units'},1);
await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+demoPresentation.id,packs:2,looseUnits:0}]},1,warehouse);
await catalog.save(warehouse,'base',{name:'Detergente de prueba',category:'Detergentes',unit:'L',mode:'bulk'},1);
const app=express();app.use(express.json());app.use((await import('cors')).default());
for(const [url,file] of [['auth','auth'],['warehouse','warehouse'],['mario','mario'],['customers','customer'],['business-units','businessUnit'],['payment-methods','paymentMethod'],['subscription','subscription'],['cash-register','cashRegister'],['products','product'],['fixed-expenses','fixedExpense'],['daily-expenses','dailyExpense'],['stats','stats'],['product-extractions','productExtraction'],['categories','category'],['promotions','promotion'],['transactions','transaction']])app.use('/api/'+url,(await import('../routes/'+file+'.routes.js')).default);
app.use(express.static(path.resolve('../frontend/dist')));const server=app.listen(3102,'127.0.0.1',()=>console.log('Prueba temporal http://127.0.0.1:3102'));
process.on('SIGINT',()=>{server.close();client.close();process.exit(0);});
