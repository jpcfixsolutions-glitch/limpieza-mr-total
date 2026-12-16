import { productAmountDatesMigration } from "../db/productAmountDatesMigration.js";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createClient } from "@libsql/client";

let client, CashRegisterService, ProductService, PromotionService, StatsService, TransactionService;
let memoryConnection;
const local = { id: 1, code: "LOCAL", name: "Local" };

before(async () => {
  const url = "file::memory:?cache=shared";
  process.env.TURSO_DATABASE_URL = url;
  process.env.TURSO_AUTH_TOKEN = "";
  // libSQL abre otra conexión después de cada transacción. Esta mantiene viva la base en memoria.
  memoryConnection = createClient({ url });
  ({ client } = await import("../db/client.js"));
  ({ CashRegisterService } = await import("./cashRegister.service.js"));
  ({ ProductService } = await import("./product.service.js"));
  ({ PromotionService } = await import("./promotion.service.js"));
  ({ StatsService } = await import("./stats.service.js"));
  ({ TransactionService } = await import("./transaction.service.js"));
  await client.execute("PRAGMA foreign_keys = ON");
  await client.batch([
    "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, password TEXT, role TEXT, created_at TEXT)",
    "CREATE TABLE business_units (id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, type TEXT NOT NULL, is_active INTEGER NOT NULL, created_at TEXT, updated_at TEXT)",
    "CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL)",
    "CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, cod_barra TEXT UNIQUE, category_id INTEGER, price_group_id INTEGER, pack_type_id INTEGER, cost REAL NOT NULL, price REAL NOT NULL, units_per_pack INTEGER NOT NULL, pack_price REAL, use_suggested_price INTEGER NOT NULL DEFAULT 0, suggested_price_percent REAL, stock INTEGER NOT NULL, min_stock INTEGER NOT NULL, icon TEXT NOT NULL, is_available INTEGER NOT NULL, created_at TEXT)",
    "CREATE TABLE business_unit_products (id INTEGER PRIMARY KEY AUTOINCREMENT, business_unit_id INTEGER NOT NULL, product_id INTEGER NOT NULL, stock INTEGER NOT NULL CHECK(stock >= 0), min_stock INTEGER NOT NULL, cost REAL NOT NULL, sale_price REAL NOT NULL, wholesale_price REAL NOT NULL DEFAULT 0, is_available INTEGER NOT NULL, fulfillment_mode TEXT NOT NULL, updated_at TEXT, UNIQUE(business_unit_id, product_id))",
    ...productAmountDatesMigration.statements,
    "CREATE TABLE inventory_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, business_unit_id INTEGER NOT NULL, product_id INTEGER NOT NULL, movement_type TEXT NOT NULL, direction TEXT NOT NULL, quantity INTEGER NOT NULL, unit_cost REAL NOT NULL, stock_before INTEGER NOT NULL, stock_after INTEGER NOT NULL, counterpart_business_unit_id INTEGER, source_type TEXT, source_id TEXT, source_item_id TEXT, idempotency_key TEXT NOT NULL UNIQUE, reversal_of_movement_id INTEGER, user_id INTEGER, notes TEXT, created_at TEXT)",
    "CREATE TABLE cash_registers (id INTEGER PRIMARY KEY, opened_by INTEGER, initial_cash REAL NOT NULL, is_open INTEGER NOT NULL, opened_at TEXT, closed_at TEXT, expected_cash REAL, counted_cash REAL, cash_difference REAL, arqueo_notes TEXT, next_initial_cash REAL)",
    "CREATE TABLE transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, register_id INTEGER NOT NULL, total REAL NOT NULL, status TEXT NOT NULL DEFAULT 'completed', discount_percent REAL NOT NULL DEFAULT 0, discount_amount REAL NOT NULL DEFAULT 0, date TEXT NOT NULL, time TEXT NOT NULL, created_at TEXT, business_unit_id INTEGER, idempotency_key TEXT, UNIQUE(business_unit_id, idempotency_key))",
    "CREATE TABLE transaction_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, transaction_id INTEGER NOT NULL, payment_method_id INTEGER, method_name TEXT NOT NULL, base_amount REAL NOT NULL, surcharge_percent REAL NOT NULL, amount REAL NOT NULL)",
    "CREATE TABLE transaction_items (id INTEGER PRIMARY KEY AUTOINCREMENT, transaction_id INTEGER NOT NULL, product_id INTEGER, promotion_id INTEGER REFERENCES promotions(id) ON DELETE SET NULL, product_name TEXT NOT NULL, unit_cost REAL, category_name TEXT, price REAL NOT NULL, quantity INTEGER NOT NULL, total REAL NOT NULL, sale_mode TEXT NOT NULL, pack_size INTEGER NOT NULL, promotion_composition TEXT)",
    "CREATE TABLE promotions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, description TEXT, price REAL NOT NULL, is_available INTEGER NOT NULL DEFAULT 1, created_at TEXT)",
    "CREATE TABLE promotion_items (id INTEGER PRIMARY KEY, promotion_id INTEGER NOT NULL REFERENCES promotions(id) ON DELETE CASCADE, product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL, UNIQUE(promotion_id, product_id))",
    "CREATE TABLE customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, last_name TEXT NOT NULL, document TEXT NOT NULL, phone TEXT, is_active INTEGER NOT NULL, created_at TEXT, business_unit_id INTEGER, internal_code TEXT, is_internal INTEGER NOT NULL DEFAULT 0, UNIQUE(business_unit_id, document))",
    "CREATE TABLE account_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, type TEXT NOT NULL, amount REAL NOT NULL, transaction_id INTEGER, method_name TEXT, detail TEXT, register_id INTEGER, user_id INTEGER, created_at TEXT, business_unit_id INTEGER, source_type TEXT, source_id TEXT, reversal_of_movement_id INTEGER, idempotency_key TEXT)",
    "CREATE TABLE account_payment_details (id INTEGER PRIMARY KEY AUTOINCREMENT, account_movement_id INTEGER NOT NULL, payment_method_id INTEGER, method_name TEXT NOT NULL, amount REAL NOT NULL)",
    "CREATE TABLE payment_methods (id INTEGER PRIMARY KEY, name TEXT NOT NULL, surcharge REAL NOT NULL)",
    "CREATE TABLE price_groups (id INTEGER PRIMARY KEY, name TEXT, type TEXT, last_increase_percent REAL)",
    "CREATE TABLE pack_types (id INTEGER PRIMARY KEY, name TEXT)",
    "CREATE TABLE product_price_tiers (id INTEGER PRIMARY KEY, product_id INTEGER, quantity INTEGER, price REAL)",
    "CREATE TABLE daily_expenses (id INTEGER PRIMARY KEY, reason TEXT, amount REAL, method TEXT, register_id INTEGER, created_at TEXT)",
    "CREATE TABLE fixed_expenses (id INTEGER PRIMARY KEY, name TEXT, amount REAL)",
    "INSERT INTO users VALUES (1, 'Admin', 'admin@test', 'x', 'admin', NULL)",
    "INSERT INTO business_units VALUES (1, 'LOCAL', 'Local', 'retail', 1, NULL, NULL), (2, 'WAREHOUSE', 'Galpón', 'warehouse', 1, NULL, NULL)",
    "INSERT INTO categories VALUES (1, 'Limpieza')",
    "INSERT INTO products VALUES (1, 'Detergente 1 litro', '1', 1, NULL, NULL, 1200, 2500, 1, NULL, 0, NULL, 5, 1, 'Package', 1, NULL), (2, 'Esponja', '2', 1, NULL, NULL, 200, 500, 1, NULL, 0, NULL, 5, 1, 'Package', 1, NULL)",
    "INSERT INTO business_unit_products (business_unit_id, product_id, stock, min_stock, cost, sale_price, is_available, fulfillment_mode) VALUES (1,1,5,1,1200,2500,1,'OWN_STOCK'), (2,1,10,1,1100,2500,1,'OWN_STOCK'), (1,2,5,1,200,500,1,'OWN_STOCK')",
    "INSERT INTO cash_registers VALUES (1,1,0,1,NULL,NULL,NULL,NULL,NULL,NULL,NULL)",
    "INSERT INTO payment_methods VALUES (1, 'Efectivo', 0)",
  ], "write");
  const { localExpenseStatesMigration } = await import("../db/localExpenseStatesMigration.js");
  await client.batch(localExpenseStatesMigration.statements, "write");
  const { localPartialPaymentsMigration } = await import("../db/localPartialPaymentsMigration.js");
  await client.batch(localPartialPaymentsMigration.statements, "write");
});

after(() => {
  client?.close();
  memoryConnection?.close();
});

async function stock(unitId, productId) {
  const { rows } = await client.execute({
    sql: "SELECT stock FROM business_unit_products WHERE business_unit_id = ? AND product_id = ?",
    args: [unitId, productId],
  });
  return Number(rows[0].stock);
}

test("las promociones individuales se pueden crear, editar, vender y eliminar sin perder el historial", async () => {
  const item = { productId: 1, quantity: 1 };
  const single = await PromotionService.create({ name: "Promo individual", price: 1990, items: [item] }, local);
  assert.equal(single.items.length, 1);
  assert.equal(single.items[0].quantity, 1);
  assert.equal(single.price, 1990);
  assert.equal(single.availableQuantity, await stock(1, 1));
  const multiple = await PromotionService.create({ name: "Promo de tres unidades", price: 5500, items: [{ ...item, quantity: 3 }] }, local);
  const mixed = await PromotionService.create({ name: "Promo de dos productos", price: 2300, items: [item, { productId: 2, quantity: 1 }] }, local);
  assert.equal(multiple.items[0].quantity, 3);
  assert.deepEqual(mixed.items.map(({ productId }) => productId).sort(), [1, 2]);

  const promotion = await PromotionService.update(single.id, { name: "Oferta individual", price: 1999, items: [item] }, local);
  assert.equal(promotion.name, "Oferta individual");
  assert.equal(promotion.price, 2000);
  assert.equal(promotion.items[0].quantity, 1);
  assert.equal((await ProductService.getByCodbarra("1", local)).price, 2500);

  const localStockBefore = await stock(1, 1);
  const warehouseStockBefore = await stock(2, 1);
  const payload = {
    total: 1800,
    discountPercent: 10,
    discountAmount: 200,
    payments: [{ methodId: 1, type: "Efectivo", amount: 1800, baseAmount: 1800 }],
    items: [{ promotionId: promotion.id, quantity: 1, price: 2000, total: 1800 }],
    idempotencyKey: "sale-one-unit-promotion",
  };
  const sale = await TransactionService.create(payload, 1, local);
  const retry = await TransactionService.create(payload, 1, local);
  assert.equal(retry.id, sale.id);
  assert.equal(retry.duplicated, true);
  assert.equal(await stock(1, 1), localStockBefore - 1);
  assert.equal(await stock(2, 1), warehouseStockBefore);
  const movements = await client.execute({
    sql: "SELECT product_id, quantity FROM inventory_movements WHERE source_type = 'local_transaction' AND source_id = ?",
    args: [String(sale.id)],
  });
  assert.deepEqual(movements.rows.map((row) => [row.product_id, row.quantity]), [[1, 1]]);

  const printable = await TransactionService.getById(sale.id, local);
  assert.equal(printable.total, 1800);
  assert.equal(printable.discountAmount, 200);
  assert.equal(printable.payments[0].amount, 1800);
  assert.equal(printable.items.length, 1);
  assert.equal(printable.items[0].productName, promotion.name);
  assert.equal(printable.items[0].price, 1800);
  assert.equal(printable.items[0].saleMode, "promocion");
  assert.equal(JSON.parse(printable.items[0].promotionComposition)[0].quantity, 1);

  await PromotionService.remove(promotion.id);
  assert.equal((await PromotionService.getAll(local)).some(({ id }) => id === promotion.id), false);
  assert.equal((await TransactionService.getById(sale.id, local)).items[0].promotionId, null);
  const topAfter = (await StatsService.getTopProducts({}, local)).find(({ productId }) => productId === 1);
  assert.equal(topAfter.quantitySold, 1);
  assert.equal(topAfter.netRevenue, 1800);
  assert.equal(topAfter.totalCost, 1200);
  const profitability = (await StatsService.getProfitability({}, local)).products.find(({ name }) => name === promotion.name);
  assert.equal(profitability.isPromotion, true);
  assert.equal(profitability.netRevenue, 1800);
  assert.equal(profitability.totalProfit, 600);

  const { register } = await CashRegisterService.close(1, { countedCash: 1800 });
  assert.equal(register.cashDifference, 0);
  const [history] = await CashRegisterService.getClosed();
  assert.equal(history.transactionsCount, 1);
  assert.deepEqual(history.soldItems.find(({ name }) => name === promotion.name), { name: promotion.name, quantity: 1, total: 1800 });
});
