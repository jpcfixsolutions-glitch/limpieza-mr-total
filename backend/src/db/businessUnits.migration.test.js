import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let client;
let applyDatabaseMigrations;
let directory;

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "mrtotal-business-migration-"));
  process.env.TURSO_DATABASE_URL = `file:${path.join(directory, "legacy.db")}`;
  ({ client } = await import("./client.js"));
  ({ applyDatabaseMigrations } = await import("./databaseLifecycle.js"));
  await client.batch([
    "PRAGMA foreign_keys = ON",
    "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, password TEXT, role TEXT, created_at TEXT)",
    "CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, cod_barra TEXT, category_id INTEGER, price_group_id INTEGER, pack_type_id INTEGER, cost REAL NOT NULL, price REAL NOT NULL, units_per_pack INTEGER, pack_price REAL, use_suggested_price INTEGER, suggested_price_percent REAL, stock INTEGER NOT NULL, min_stock INTEGER NOT NULL, icon TEXT, is_available INTEGER NOT NULL, created_at TEXT)",
    "CREATE TABLE cash_registers (id INTEGER PRIMARY KEY)",
    'CREATE TABLE fixed_expenses(id INTEGER PRIMARY KEY,name TEXT,amount REAL)',
    'CREATE TABLE daily_expenses(id INTEGER PRIMARY KEY,reason TEXT,amount REAL,method TEXT,register_id INTEGER,created_at TEXT)',
    "INSERT INTO fixed_expenses VALUES(1,'Alquiler local histórico',350000)",
    "INSERT INTO daily_expenses VALUES(1,'Servicio local histórico',40000,'transferencia',NULL,'2026-10-30 10:20:00')",
    "CREATE TABLE transactions (id INTEGER PRIMARY KEY, register_id INTEGER NOT NULL, total REAL NOT NULL, status TEXT NOT NULL DEFAULT 'completed', discount_percent REAL NOT NULL DEFAULT 0, discount_amount REAL NOT NULL DEFAULT 0, date TEXT, time TEXT, created_at TEXT)",
    "CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, last_name TEXT NOT NULL, document TEXT NOT NULL, phone TEXT, is_active INTEGER NOT NULL, created_at TEXT)",
    "CREATE UNIQUE INDEX customers_document_unique ON customers(document)",
    "CREATE TABLE account_movements (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, type TEXT NOT NULL, amount REAL NOT NULL, transaction_id INTEGER, method_name TEXT, detail TEXT, register_id INTEGER, user_id INTEGER, created_at TEXT)",
    "CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    "CREATE TABLE app_migrations (id TEXT PRIMARY KEY, applied_at TEXT)",
    "CREATE TABLE warehouse_orders (id INTEGER PRIMARY KEY, business_unit_id INTEGER, customer_id INTEGER, status TEXT NOT NULL, total REAL, observations TEXT, charge_to_account INTEGER, user_id INTEGER, idempotency_key TEXT, confirmed_at TEXT, dispatched_at TEXT, cancelled_at TEXT, created_at TEXT, updated_at TEXT)",
    "CREATE TABLE warehouse_order_items (id INTEGER PRIMARY KEY, order_id INTEGER, product_id INTEGER, product_name TEXT, quantity INTEGER, unit_price REAL, unit_cost REAL, total REAL)",
    "INSERT INTO warehouse_orders (id, business_unit_id, status, dispatched_at, created_at) VALUES (41, 2, 'dispatched', '2026-10-01 10:00:00', '2026-10-01 09:00:00'), (42, 2, 'confirmed', NULL, '2026-10-02 09:00:00')",
    "INSERT INTO warehouse_order_items VALUES (51, 41, 7, 'Producto histórico', 3, 250, 125.5, 750), (52, 42, 7, 'Producto histórico', 2, 250, 125.5, 500)",
    "INSERT INTO users VALUES(10,'Mario','admin@mrtotal.com','x','admin',NULL),(11,'Mario','otro@test','x','admin',NULL)",
    "INSERT INTO products VALUES (7, 'Producto histórico', NULL, NULL, NULL, NULL, 125.5, 250, 1, NULL, 0, NULL, 23, 4, 'Package', 1, '2026-01-01')",
    "INSERT INTO transactions VALUES (3, 1, 500, 'completed', 0, 0, '01/01/2026', '10:00', '2026-01-01 10:00:00')",
    "INSERT INTO customers VALUES (5, 'Ana', 'Pérez', '123', NULL, 1, '2026-01-01')",
  ], "write");
  const previousIds = [
    "20261011_011_transaction_discount_metadata", "20261011_010_transaction_item_historical_cost", "20261010_009_product_extractions",
    "20261009_008_combined_promotions", "20260903_001_customer_accounts", "20260903_002_round_product_prices_to_tens",
    "20260903_003_cash_register_arqueo", "20260905_004_single_open_cash_register", "20260919_005_disposable_product_icons",
    "20260919_006_refine_disposable_product_icons", "20260919_007_accented_disposable_icons",
  ];
  for (const id of previousIds) await client.execute({ sql: "INSERT INTO app_migrations (id) VALUES (?)", args: [id] });
  // Preparar el esquema anterior, con gastos reales previos a la migración 021.
  await client.execute("INSERT INTO app_migrations(id) VALUES('20261116_021_warehouse_expense_states')");
  await applyDatabaseMigrations();
  await client.batch([
    "DELETE FROM app_migrations WHERE id='20261116_021_warehouse_expense_states'",
    "INSERT INTO warehouse_expenses(id,business_unit_id,concept,description,amount_cents,method,occurred_at,idempotency_key,created_at,updated_at,version) VALUES(61,2,'Flete histórico','Conservar',3015,'transfer','2026-10-01 13:15:00','old-variable','2026-09-30 09:10:00','2026-10-01 14:00:00',3),(62,2,'Alquiler octubre','Contrato',15000000,'cash','2026-10-05 10:20:00','fixed:71','2026-10-05 10:20:00','2026-10-05 10:20:00',0)",
    "INSERT INTO warehouse_fixed_expenses(id,business_unit_id,name,name_key,description,amount_cents,frequency,due_day,start_date,next_due) VALUES(70,2,'Alquiler','alquiler','Contrato',15000000,'month',1,'2026-10-01','2026-12-01')",
    "INSERT INTO warehouse_fixed_occurrences(id,business_unit_id,fixed_expense_id,due_date,concept,description,amount_cents,expense_id) VALUES(71,2,70,'2026-10-01','Alquiler octubre','Contrato',15000000,62),(72,2,70,'2026-11-01','Alquiler noviembre','Contrato',15000000,NULL)",
    "INSERT INTO warehouse_expense_audit(expense_id,action,snapshot,created_at) VALUES(62,'create','{\"historical\":true}','2026-10-05 10:20:00')",
  ], 'write');
});

test('gastos históricos pendientes, vínculos preservados y migración sin duplicados ni reinicio de pagos', async () => {
  await applyDatabaseMigrations();
  const expenses = (await client.execute('SELECT * FROM warehouse_expenses ORDER BY id')).rows;
  assert.equal(expenses.length,3);
  assert.ok(expenses.every(e=>e.status==='pending' && e.paid_at===null));
  assert.equal(expenses[0].amount_cents,3015);
  assert.equal(expenses[0].occurred_at,'2026-10-01 13:15:00');
  assert.equal(expenses[0].created_at,'2026-09-30 09:10:00');
  assert.equal(expenses[0].updated_at,'2026-10-01 14:00:00');
  assert.equal(expenses[0].version,3);
  assert.equal(expenses[0].description,'Conservar');
  const occurrences = (await client.execute('SELECT * FROM warehouse_fixed_occurrences ORDER BY id')).rows;
  assert.equal(occurrences[0].expense_id,62);
  assert.equal(occurrences[1].expense_id,expenses[2].id);
  assert.equal((await client.execute("SELECT snapshot FROM warehouse_expense_audit WHERE action='create'")).rows[0].snapshot,'{"historical":true}');
  assert.equal((await client.execute("SELECT count(*) n FROM warehouse_expense_audit WHERE action='migration_pending'")).rows[0].n,2);
  await client.execute("UPDATE warehouse_expenses SET status='paid',paid_at='2026-11-16 10:00:00' WHERE id=61");
  await applyDatabaseMigrations();
  assert.equal((await client.execute('SELECT status FROM warehouse_expenses WHERE id=61')).rows[0].status,'paid');
  assert.equal((await client.execute('SELECT count(*) n FROM warehouse_expenses')).rows[0].n,3);
  assert.equal((await client.execute('SELECT count(*) n FROM warehouse_fixed_occurrences')).rows[0].n,2);
  await assert.rejects(()=>client.execute("UPDATE warehouse_expenses SET status='paid' WHERE id=62"));
  const local=(await client.execute('SELECT * FROM daily_expenses WHERE id=1')).rows[0];
  assert.equal(local.amount,40000);assert.equal(local.created_at,'2026-10-30 10:20:00');assert.equal(local.status,'pending');assert.equal(local.paid_at,null);
  assert.equal((await client.execute('SELECT count(*) n FROM daily_expenses WHERE fixed_expense_id=1')).rows[0].n,1);
  await client.execute("UPDATE daily_expenses SET status='paid',paid_at='2026-11-16 12:00:00' WHERE id=1");
  await applyDatabaseMigrations();
  assert.equal((await client.execute('SELECT status FROM daily_expenses WHERE id=1')).rows[0].status,'paid');
  assert.equal((await client.execute('SELECT count(*) n FROM daily_expenses')).rows[0].n,2);
});

after(async () => { client?.close(); if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

test("la migración conserva los datos históricos y los asigna al Local de forma idempotente", async () => {
  await applyDatabaseMigrations();
  await applyDatabaseMigrations();
  const [units, inventory, transaction, customer, internalCustomer, migrations, accountPaymentSchema] = await client.batch([
    "SELECT code FROM business_units ORDER BY code",
    "SELECT stock, min_stock, cost, sale_price, wholesale_price, is_available FROM business_unit_products WHERE product_id = 7 AND business_unit_id = (SELECT id FROM business_units WHERE code = 'LOCAL')",
    "SELECT business_unit_id = (SELECT id FROM business_units WHERE code = 'LOCAL') AS is_local FROM transactions WHERE id = 3",
    "SELECT business_unit_id = (SELECT id FROM business_units WHERE code = 'LOCAL') AS is_local FROM customers WHERE id = 5",
    "SELECT internal_code, is_internal FROM customers WHERE internal_code = 'LOCAL_INTERNAL' AND business_unit_id = (SELECT id FROM business_units WHERE code = 'WAREHOUSE')",
    "SELECT count(*) AS total FROM app_migrations WHERE id = '20261011_012_business_units_and_warehouse'",
    "SELECT count(*) AS total FROM app_migrations WHERE id = '20261104_016_combined_account_payments'",
  ], "read");
  assert.deepEqual(units.rows.map((row) => row.code), ["LOCAL", "WAREHOUSE"]);
  assert.deepEqual(Array.from(inventory.rows[0]), [23, 4, 125.5, 250, 0, 1]);
  assert.equal(transaction.rows[0].is_local, 1);
  assert.equal(customer.rows[0].is_local, 1);
  assert.deepEqual(Array.from(internalCustomer.rows[0]), ["LOCAL_INTERNAL", 1]);
  assert.equal(Number(migrations.rows[0].total), 1);
  assert.equal(Number(accountPaymentSchema.rows[0].total), 1);
  const deliveryColumns = await client.execute("PRAGMA table_info(warehouse_orders)");
  assert.ok(deliveryColumns.rows.some((column) => column.name === "delivered_at"));
  const deliveryContacts = await client.execute("PRAGMA table_info(warehouse_customer_details)");
  assert.ok(deliveryContacts.rows.some((column) => column.name === "address"));
  assert.equal((await client.execute("SELECT count(*) AS n FROM customers WHERE id = 5 AND name = 'Ana' AND document = '123'")).rows[0].n, 1);
  const oldOrders = await client.execute("SELECT status, ready_at, delivered_at, version FROM warehouse_orders ORDER BY id");
  assert.deepEqual(oldOrders.rows.map((row) => Array.from(row)), [["dispatched", null, null, 0], ["confirmed", null, null, 0]]);
  const oldItems = await client.execute("SELECT preparation_status, quantity FROM warehouse_order_items ORDER BY id");
  assert.deepEqual(oldItems.rows.map((row) => Array.from(row)), [["ready", 3], ["preparing", 2]]);
});

test('vincula Mario al ID de la cuenta indicada sin usar el nombre visible',async()=>{const setting=(await client.execute("SELECT value FROM app_settings WHERE key='mario_owner_id'")).rows[0];assert.equal(setting.value,'10');});
