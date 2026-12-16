export const catalogFail = (message, status = 400) => { throw { status, message }; };
export function integer(value, label = 'Cantidad', min = 0) {
  const n = Number(value);
  if (!['string','number'].includes(typeof value) || typeof value==='string'&&!/^-?\d+$/.test(value.trim()) || !Number.isSafeInteger(n) || n < min) catalogFail(`${label}: indicá un entero desde ${min}.`);
  return n;
}
export function moneyCents(value, nullable = true) {
  if (value === null || value === undefined || value === '') {
    if (nullable) return null;
    catalogFail('Configurá el importe.');
  }
  const n = Number(value), cents = Math.round(n * 100);
  if (!["string","number"].includes(typeof value) || !Number.isSafeInteger(cents) || cents < 0 || Math.abs(n * 100 - cents) > 1e-6) catalogFail('El importe debe ser positivo o cero, con hasta dos decimales.');
  return cents;
}
export function stockQuantity(value, unit = 'L') {
  if (unit !== 'L') return integer(value, 'Cantidad');
  const raw = ['string','number'].includes(typeof value) ? String(value).trim() : '';
  if (!/^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(raw)) {
    catalogFail('Indicá los litros con hasta tres decimales (coma o punto).');
  }
  const [whole, fraction = ''] = raw.split(/[.,]/);
  const result = Number((whole || '0') + fraction.padEnd(3, '0'));
  if (!Number.isSafeInteger(result)) catalogFail('La cantidad excede el límite permitido.');
  return result;
}
export function safeProduct(a,b) { const n=a*b;if(!Number.isSafeInteger(n))catalogFail('La cantidad excede el límite permitido.');return n; }
export function roundRatio(value, multiplier, divisor = 1) {
  const numerator = BigInt(integer(value)) * BigInt(integer(multiplier));
  const d = BigInt(integer(divisor, 'Divisor', 1));
  const result = Number((numerator + d / 2n) / d);
  if (!Number.isSafeInteger(result)) catalogFail('El importe excede el límite permitido.');
  return result;
}
export function normalizeCosts(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) catalogFail('Composición de costos inválida.');
  const result = {};
  for (const key of ['raw','container','label','wrap','labor']) {
    const item = raw[key] || {};
    result[key] = {
      supplyId: item.supplyId ? integer(item.supplyId, 'Insumo', 1) : null,
      quantity: integer(item.quantity ?? 1, 'Cantidad de componentes', 1),
      amountCents: item.amountCents == null ? null : integer(item.amountCents, 'Costo en centavos'),
      mode: key === 'raw' ? (item.mode || 'volume') : key === 'wrap' ? (item.mode || 'unit') : 'unit',
    };
    if (key === 'raw' && !['volume','specific'].includes(result[key].mode)) catalogFail('Método de materia prima inválido.');
    if (key === 'wrap' && !['unit','pack'].includes(result[key].mode)) catalogFail('Método de envoltorio inválido.');
    if (['raw','labor'].includes(key) && result[key].supplyId) catalogFail('Este componente requiere un importe específico.');
    if (result[key].supplyId && result[key].amountCents !== null) catalogFail('Elegí costo centralizado o específico, sin duplicarlo.');
    if(key==='container') {
      result[key].capSupplyId=item.capSupplyId?integer(item.capSupplyId,'Tapa',1):null;
      result[key].capQuantity=integer(item.capQuantity??1,'Cantidad de tapas',1);
    }
  }
  return result;
}
export function compositionCost(p, base, supplies) {
  const config = typeof p.cost_config === 'string' ? JSON.parse(p.cost_config) : p.cost_config;
  const byId = supplies instanceof Map ? supplies : new Map(supplies.map(s => [s.id,s]));
  const components = {}, pending = [];
  for (const name of ['raw','container','label','wrap','labor']) {
    const c = config[name] || {}, source = c.supplyId ? byId.get(c.supplyId) : null;
    let cents = name === 'raw' && (c.mode || 'volume') === 'volume'
      ? base.raw_cost_cents == null ? null : roundRatio(base.raw_cost_cents,p.quantity_per_unit,base.unit === 'L' ? 1000 : 1)
      : c.supplyId ? source?.cost_cents ?? null : c.amountCents ?? null;
    if (cents !== null && name !== 'raw') cents = roundRatio(cents,c.quantity ?? 1,name === 'wrap' && c.mode === 'pack' ? p.pack_units : 1);
    if(name==='container'&&c.capSupplyId) {
      const cap=byId.get(c.capSupplyId);
      cents=cents===null||cap?.cost_cents==null?null:cents+roundRatio(cap.cost_cents,c.capQuantity||1);
    }
    components[name] = cents;
    if (cents === null) pending.push(name);
  }
  const unitCents = pending.length ? null : Object.values(components).reduce((sum,n) => sum+n,0);
  if (unitCents !== null && !Number.isSafeInteger(unitCents)) catalogFail('Costo fuera de rango.');
  return {components,pending,unitCents,packCents:unitCents===null?null:safeProduct(unitCents,p.pack_units)};
}
// Mismo criterio que el Local: recargo sobre costo y redondeo de venta hacia arriba a decenas de pesos.
export function suggestedCents(costCents,targetBps) {
  if (costCents === null) return null;
  const raw=roundRatio(costCents,10000+targetBps,10000);
  const result=Math.ceil(raw/1000)*1000;if(!Number.isSafeInteger(result))catalogFail('El precio excede el límite permitido.');return result;
}
export function editorPrice(price, costCents, marginBps) {
  if (marginBps == null || costCents == null || costCents === 0) return price;
  return roundRatio(costCents, 10000 + integer(marginBps, 'Rentabilidad', -9999), 10000);
}

export const presentationCategory=(p,base)=>p.category_override??base.category;
export const presentationCode=p=>p.barcode||p.code||'';
export const presentationAliases=p=>[...new Set([p.code,...JSON.parse(p.barcode_aliases||'[]')].filter(code=>code&&code!==p.barcode))];

export const activePriceRules=levels=>levels.filter(level=>level.active!==false).sort((a,b)=>b.minUnits-a.minUnits);
export function normalizeLevels(rows, packUnits) {
  if (!Array.isArray(rows) || rows.length>100) catalogFail('Niveles de precio inválidos.');
  const seen=new Set(),names=new Set();
  return rows.map(row=>{
    if(row.active!==undefined&&typeof row.active!=='boolean')catalogFail('El estado del nivel debe ser activo o inactivo.');
    const name=String(row.name||'').trim();
    const kind=row.kind||'units';
    if(!name||name.length>100||!['units','packs'].includes(kind)||names.has(name.toLowerCase())) catalogFail('Cada nivel necesita nombre único y tipo válido.');
    names.add(name.toLowerCase());
    const minQuantity=integer(row.minQuantity,'Cantidad mínima',1),minUnits=safeProduct(minQuantity,kind==='packs'?packUnits:1);
    if(seen.has(minUnits)) catalogFail('Hay niveles superpuestos con la misma cantidad mínima.');
    seen.add(minUnits);
    const priceCents=integer(row.priceCents,'Precio del nivel',1);
    return {name,kind,minQuantity,minUnits,priceCents,targetBps:integer(row.targetBps??0,'Rentabilidad',-10000),active:row.active!==false};
  });
}
export function quotePresentation(p, quantity, selected = 'auto') {
  integer(quantity,'Unidades',1);
  const levels=activePriceRules(JSON.parse(p.price_levels||'[]')).filter(l=>l.minUnits<=quantity);
  const level=selected==='retail'?null:selected==='auto'?levels[0]:levels.find(l=>l.name===(selected?.name??selected));
  if(!['auto','retail'].includes(selected)&&!level) catalogFail('El nivel no corresponde a esta cantidad.');
  if(!(p.retail_cents>0) && (!level||level.kind==='packs'&&quantity%p.pack_units)) catalogFail('Configurá el precio de venta por unidad para cotizar las unidades sueltas.');
  const totalCents=!level?safeProduct(p.retail_cents,quantity):level.kind==='units'?safeProduct(level.priceCents,quantity):safeProduct(Math.floor(quantity/p.pack_units),level.priceCents)+safeProduct(quantity%p.pack_units,p.retail_cents||0);
  if(!Number.isSafeInteger(totalCents)||totalCents<=0) catalogFail('Precio pendiente o fuera de rango.');
  return {totalCents,unitPrice:totalCents/100/quantity,level:level?.name||'Minorista'};
}
