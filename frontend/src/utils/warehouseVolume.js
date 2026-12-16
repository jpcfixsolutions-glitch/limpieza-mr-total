export function litersToMl(value) {
  const raw = String(value ?? '').trim();
  if (!/^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split(/[.,]/);
  const ml = Number((whole || '0') + fraction.padEnd(3, '0'));
  return Number.isSafeInteger(ml) ? ml : null;
}
