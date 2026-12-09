import assert from "node:assert/strict";
import test from "node:test";
import { isValidPromotionComposition, normalizePromotionItems, normalizePromotionPrice } from "./promotion.rules.js";

test("acepta una promoción con varias unidades del mismo producto", () => {
  assert.deepEqual(normalizePromotionItems([{ productId: "7", quantity: "3" }]), [
    { productId: 7, quantity: 3 },
  ]);
  assert.equal(isValidPromotionComposition([{ productId: 7, quantity: 3 }]), true);
});

test("acepta una promoción de un producto y una unidad", () => {
  const items = [{ productId: 7, quantity: 1 }];
  assert.deepEqual(normalizePromotionItems(items), items);
  assert.equal(isValidPromotionComposition(items), true);
});

test("sigue aceptando promociones de productos distintos", () => {
  assert.deepEqual(normalizePromotionItems([
    { productId: 7, quantity: 1 },
    { productId: 8, quantity: 1 },
  ]), [
    { productId: 7, quantity: 1 },
    { productId: 8, quantity: 1 },
  ]);
});

test("rechaza promociones vacías, cantidades inválidas y productos repetidos", () => {
  const invalidComposition = [[], [{ productId: 7, quantity: 0 }], [{ productId: 7, quantity: 1.5 }]];
  for (const items of invalidComposition) {
    assert.throws(() => normalizePromotionItems(items), { status: 400 });
    assert.equal(isValidPromotionComposition(items), false);
  }
  assert.throws(() => normalizePromotionItems([{ productId: 7, quantity: 1 }, { productId: 7, quantity: 2 }]), { status: 400 });
});

test("el precio promocional guardado debe ser positivo y finito", () => {
  assert.equal(normalizePromotionPrice(2000), 2000);
  assert.equal(normalizePromotionPrice(1999), 2000);
  for (const price of ["", 0, -1, 1e-12, Infinity, "inválido"]) {
    assert.throws(() => normalizePromotionPrice(price), { status: 400 });
  }
});
