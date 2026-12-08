export const costComponents = [
  ['raw', 'Materia prima'],
  ['container', 'Envase'],
  ['label', 'Etiqueta'],
  ['wrap', 'Envoltorio'],
  ['labor', 'Mano de obra'],
];

function roundedCost(cents, quantity, divisor = 1) {
  if (![cents, quantity, divisor].every(Number.isSafeInteger) || cents < 0 || quantity < 1 || divisor < 1) return NaN;
  const denominator = BigInt(divisor);
  return Number((BigInt(cents) * BigInt(quantity) + denominator / 2n) / denominator);
}

// The frontend and API deploy separately. warehousePriceEditor.test.js checks
// this calculation against the server's compositionCost for both cost formats.
export function previewEditorCost({costs, unit, volume, packUnits, base, supplies, storedQuantity, original}) {
  const factor = unit === 'L' ? 1000 : 1;
  const scaledQuantity = Number(volume) * factor;
  const quantity = storedQuantity ?? Math.round(scaledQuantity);
  const pack = Number(packUnits);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || !Number.isSafeInteger(pack) || pack < 1 ||
      (storedQuantity == null && Math.abs(quantity - scaledQuantity) > 1e-6)) return null;

  const components = {};
  let error = '';
  for (const [key] of costComponents) {
    const cost = costs[key];
    const source = supplies.get(cost.supplyId);
    const unchangedContainer=source?.id===original?.cost_config?.container?.supplyId &&
      quantity===original?.quantity_per_unit && unit===original?.unit;
    if (key === 'container' && unit === 'L' && source?.capacity_ml && quantity > source.capacity_ml && !unchangedContainer) {
      error = 'La capacidad del envase es menor al contenido de la presentación.';
    }
    let cents = source ? source.cost_cents : cost.supplyId ? null : cost.amountCents ?? null;
    if (key === 'raw' && (cost.mode ?? 'volume') === 'volume') {
      cents = base?.raw_cost_cents == null ? null : roundedCost(base.raw_cost_cents, quantity, factor);
    } else if (key !== 'raw' && cents != null) {
      cents = roundedCost(cents, cost.quantity ?? 1, key === 'wrap' && cost.mode === 'pack' ? pack : 1);
    }
    if (key === 'container' && cost.capSupplyId) {
      const cap = supplies.get(cost.capSupplyId)?.cost_cents;
      cents = cents == null || cap == null ? null : cents + roundedCost(cap, cost.capQuantity ?? 1);
    }
    components[key] = cents;
  }
  const values = Object.values(components);
  const pending = Object.keys(components).filter(key => components[key] == null);
  const unitCents = pending.length ? null : values.reduce((total,cents) => total+cents,0);
  const packCents = unitCents == null ? null : unitCents*pack;
  if (values.some(cents => cents != null && !Number.isSafeInteger(cents)) ||
      (unitCents != null && (!Number.isSafeInteger(unitCents) || !Number.isSafeInteger(packCents)))) {
    return {components, pending, error:'El costo excede el importe permitido.'};
  }
  return {components, pending, unitCents, packCents, error};
}
