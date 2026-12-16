import assert from "node:assert/strict";
import test from "node:test";
import { seedWarehouseTestDatabase } from "./warehouseTestFixture.mjs";

test("el inventario registra las fechas de costo y precio minorista de forma independiente", async (t) => {
  process.env.TURSO_DATABASE_URL = "file::memory:?cache=shared";
  const { client } = await import("../db/client.js");
  t.after(() => client.close());
  await seedWarehouseTestDatabase(client);
  const { PriceGroupService } = await import("./priceGroup.service.js");
  const { ProductService } = await import("./product.service.js");
  const local = { id: 1, code: "LOCAL" };

  const group = await PriceGroupService.create({ name: "Proveedor de prueba", type: "proveedor" });
  const created = await ProductService.create({
    name: "Producto con fechas de importes",
    codbarra: "4455",
    cost: 95.25,
    price: 200,
    wholesalePrice: 160,
    priceGroupId: group.id,
  }, local);
  assert.ok(Number.isFinite(Date.parse(created.costUpdatedAt)));
  assert.equal(created.costUpdatedAt, created.priceUpdatedAt);

  const oldDate = "2026-10-02T12:00:00.000Z";
  await client.execute({
    sql: "UPDATE business_unit_products SET cost_updated_at = ?, price_updated_at = ? WHERE product_id = ? AND business_unit_id = ?",
    args: [oldDate, oldDate, created.id, local.id],
  });

  const stockEdit = await ProductService.update(created.id, {
    stock: 2,
    name: "Producto con fechas de importes renombrado",
    wholesalePrice: 180,
    cost: 95.25,
    price: 200,
  }, local);
  assert.equal(stockEdit.costUpdatedAt, oldDate);
  assert.equal(stockEdit.priceUpdatedAt, oldDate);

  const costEdit = await ProductService.update(created.id, { cost: 100.5 }, local);
  assert.ok(Number.isFinite(Date.parse(costEdit.costUpdatedAt)));
  assert.notEqual(costEdit.costUpdatedAt, oldDate);
  assert.equal(costEdit.priceUpdatedAt, oldDate);

  await PriceGroupService.applyIncrease(group.id, { percent: 10 }, local);
  const saved = (await ProductService.getAll(local)).find(({ id }) => id === created.id);
  assert.equal(saved.price, 220);
  assert.equal(saved.costUpdatedAt, costEdit.costUpdatedAt);
  assert.ok(Number.isFinite(Date.parse(saved.priceUpdatedAt)));
  assert.notEqual(saved.priceUpdatedAt, oldDate);
});
