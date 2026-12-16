import assert from "node:assert/strict";
import test from "node:test";
import { getCurrentAmountMonth, getProductAmountDate } from "./productAmountDate.js";

test("clasifica cada importe por el mes calendario argentino, incluso al cambiar de año", () => {
  const january = getCurrentAmountMonth(new Date("2027-01-01T03:00:00.000Z"));

  assert.deepEqual(getProductAmountDate("2027-01-01T03:00:00.000Z", january), {
    monthLabel: "Ene", dateLabel: "01/01/2027", monthsAgo: 0,
  });
  assert.deepEqual(getProductAmountDate("2027-01-01T02:59:59.000Z", january), {
    monthLabel: "Dic", dateLabel: "31/12/2026", monthsAgo: 1,
  });
  assert.deepEqual(getProductAmountDate("2026-11-02T14:30:00.000Z", january), {
    monthLabel: "Nov", dateLabel: "02/11/2026", monthsAgo: 2,
  });
  assert.equal(getProductAmountDate("2026-01-05T14:30:00.000Z", january).monthsAgo, 12);
});

test("los importes sin una fecha válida quedan sin clasificar", () => {
  const currentMonth = getCurrentAmountMonth(new Date("2026-12-16T12:00:00.000Z"));
  assert.equal(getProductAmountDate(null, currentMonth), null);
  assert.equal(getProductAmountDate("fecha inválida", currentMonth), null);
  assert.equal(getProductAmountDate("2027-01-16T12:00:00.000Z", currentMonth), null);
});
