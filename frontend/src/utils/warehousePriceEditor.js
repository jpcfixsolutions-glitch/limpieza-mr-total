export function toHundredths(value) {
  if (value == null || value === '') return null;
  const match = String(value).match(/^(-?)(\d*)(?:\.(\d{0,2}))?$/);
  if (!match || !match[2] && !match[3]) return NaN;
  const scaled = BigInt(match[2] || '0') * 100n + BigInt((match[3] || '').padEnd(2, '0'));
  if (scaled > BigInt(Number.MAX_SAFE_INTEGER)) return NaN;
  return Number(scaled) * (match[1] ? -1 : 1);
}

export function editedPrice(draft, costCents) {
  const knownCost = costCents > 0;
  const currentCents = toHundredths(draft.price);
  if (draft.driver !== 'margin') {
    const margin = knownCost && currentCents > 0 ? ((currentCents - costCents) / costCents * 100).toFixed(2) : '';
    return {price: draft.price, margin, cents: currentCents};
  }
  const bps = toHundredths(draft.margin);
  if (!knownCost || bps === null) return {price: draft.price, margin: draft.margin, cents: currentCents};
  if (!Number.isSafeInteger(bps) || bps <= -10000) return {price: '', margin: draft.margin, cents: null};
  const cents = Number((BigInt(costCents) * (10000n + BigInt(bps)) + 5000n) / 10000n);
  return {price: Number.isSafeInteger(cents) ? cents / 100 : '', margin: draft.margin, cents};
}
