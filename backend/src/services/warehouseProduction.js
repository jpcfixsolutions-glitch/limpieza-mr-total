// Las reservas de líneas elaboradas preceden al FIFO. El granel histórico se
// asigna en mililitros enteros y sólo se convierte a litros para su exposición.
export const stockId = item => item.presentationId ? 'presentation:' + item.presentationId
  : item.liquidProductId ? 'liquid:' + item.liquidProductId : item.productId;

export function allocateStock(lines, inventory) {
  const remaining = new Map(inventory);
  return [...lines].sort((a,b) => Number(!!b.reservedPriority) - Number(!!a.reservedPriority)
    || String(a.createdAt).localeCompare(String(b.createdAt)) || a.orderId-b.orderId || a.itemId-b.itemId
  ).map(line => {
    const key = stockId(line);
    const scale = String(key).startsWith('liquid:') ? 1000 : 1;
    const available = Math.max(0, Math.round((remaining.get(key) || 0) * scale));
    const requested = Math.round(line.quantity * scale);
    const assigned = Math.min(available, requested);
    remaining.set(key, (available - assigned) / scale);
    return { ...line, assigned: assigned / scale, missing: (requested - assigned) / scale };
  });
}

export function calculateWarehousePackaging(production, bases, presentations, planning = null) {
  const byBase = new Map(bases.map(base => [base.id, base]));
  const byPresentation = new Map(presentations.map(p => [`presentation:${p.id}`, p]));
  const remaining = new Map(bases.map(base => [base.id, base.stock_qty]));
  return [...production.items].sort((a,b) => String(a.oldestOrderAt).localeCompare(String(b.oldestOrderAt)) || String(a.productId).localeCompare(String(b.productId)))
    .flatMap(item => {
      const p = byPresentation.get(item.productId), base = p && byBase.get(p.base_id);
      if (!base || item.toProduce <= 0) return [];
      const planned = planning?.packaging.find(row=>row.presentationId===p.id);
      if (planning && !planned && base.mode !== 'purchased') return [];
      const requiredQty = base.mode==='purchased' ? 0 : planned?.requiredBulk ?? item.toProduce * p.quantity_per_unit;
      const availableBulk = p.tacho_id ? planning?.tachos.find(t=>t.tachoId===p.tacho_id)?.stockQty??0 : base.legacy_stock_qty??base.stock_qty;
      const assignedBulk = planned?.assignedBulk ?? (base.mode === 'bulk' && !planning ? Math.min(requiredQty, remaining.get(base.id)) : 0);
      if(!planning)remaining.set(base.id, remaining.get(base.id) - assignedBulk);
      return [{presentationId:p.id,productName:p.name,baseId:base.id,tachoId:p.tacho_id,baseName:[base.name,base.variety].filter(Boolean).join(' '),
        toPackage:base.mode==='purchased'?0:planned?.quantity??item.toProduce,requiredQty,availableBulk,assignedBulk,
        toProduceQty:base.mode==='bulk'?requiredQty-assignedBulk:0,toReceive:base.mode==='purchased'?item.toProduce:0,
        unit:base.unit,mode:base.mode,oldestOrderAt:item.oldestOrderAt}];
    });
}

export function calculateWarehouseProduction(orders, inventory) {
  const stock = new Map(inventory.map((product) => [product.id, product]));
  const demand = new Map();
  const allocations = {};
  const lines = [];
  for (const order of orders) {
    if (!["confirmed", "preparing", "ready"].includes(order.status)) continue;
    allocations[order.id] = order.items.map(item => ({...item}));
    for (const item of allocations[order.id]) {
      const status = item.status || item.preparationStatus || order.status;
      if (['dispatched','delivered'].includes(status)) continue;
      lines.push({ productId:item.productId, quantity:item.quantity, itemId:item.id, orderId:order.id, createdAt:order.createdAt,
        reservedPriority:status==='ready', item, order });
    }
  }
  const balances = inventory.map(p => [p.id, Number(p.stock)]);
  for (const {item,order,assigned,missing} of allocateStock(lines, balances)) {
      const unit = stock.get(item.productId)?.unit || item.unit || 'u.';
      const measure = value => unit === 'L' ? Math.round(value * 1000) / 1000 : value;
      const key = item.productId ?? `deleted:${item.productName}`;
      const row = demand.get(key) || {
        productId: item.productId, productName: stock.get(item.productId)?.name || item.productName,
        unit, demand: 0, toProduce: 0, stock: Number(stock.get(item.productId)?.stock || 0),
        orders: [], oldestOrderAt: null,
      };
      row.demand = measure(row.demand + item.quantity);
      if (missing > 0) {
        row.toProduce = measure(row.toProduce + missing);
        const source = row.orders.find((source) => source.id === order.id);
        if (source) source.toProduce = measure(source.toProduce + missing);
        else row.orders.push({ id: order.id, createdAt: order.createdAt, toProduce: missing });
        if (!row.oldestOrderAt) row.oldestOrderAt = order.createdAt;
      }
      demand.set(key, row);
      Object.assign(item, {unit, availableStock: row.stock, assignedStock: assigned, toProduce: missing});
  }
  const items = [...demand.values()]
    .filter((row) => row.toProduce > 0).sort((a, b) => a.productName.localeCompare(b.productName, "es-AR"));
  return { items, totalUnits: items.filter(item => item.unit !== "L").reduce((sum, item) => sum + item.toProduce, 0), totalLiters: Math.round(items.filter(item => item.unit === "L").reduce((sum, item) => sum + item.toProduce, 0) * 1000) / 1000, allocations };
}
