import {syncForPresentations,WarehouseProductionTasks} from './warehouseProductionTasks.js';
import {orderCounts, operationalOrder} from './warehouseOrderScope.js';
import {archivedWarehouseProducts} from './warehouseCatalogArchive.js';
import { WarehouseCatalogService, catalogRows } from './warehouseCatalog.service.js';
import { compositionCost, quotePresentation, integer, presentationCategory, presentationCode } from './warehouseCatalogRules.js';
import { activityPeriod } from './accountingPeriod.js';
import { mutateWarehouseOrder } from './warehouseOrderLifecycle.js';
import { liquidInventory, milliliters } from './warehouseLiquids.service.js';
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "../db/client.js";
import {
  businessUnitProducts, customers, inventoryMovements, products,
  warehouseOrderItems, warehouseOrders, warehousePurchaseItems, warehousePurchases, warehouseCustomerDetails, packTypes,
} from "../db/schema.js";
import { getArgentinaTime, cordobaNow } from "../db/timeUtils.js";
import { adjustInventoryInTransaction, ensureInventoryBalance } from "./inventory.service.js";
import { calculateWarehouseProduction, calculateWarehousePackaging } from "./warehouseProduction.js";

import { runWarehouseTransaction } from './warehouseTransaction.js';
export { runWarehouseTransaction } from './warehouseTransaction.js';

function positiveInteger(value, label = "La cantidad") {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw { status: 400, message: `${label} debe ser un entero mayor a cero.` };
  return parsed;
}

function assertWarehouse(unit) {
  if (unit?.code !== "WAREHOUSE") throw { status: 403, message: "Esta operación pertenece exclusivamente al Galpón." };
}

function operationalStatus(order) {
  if (order.status === "dispatched") return order.deliveredAt ? "delivered" : "dispatched";
  if (["confirmed", "preparing"].includes(order.status) && order.readyAt) return "ready";
  return order.status;
}

const warehouseDatetime = cordobaNow;

export async function hydrateOrders(rows, executor = db) {
  if (!rows.length) return [];
  const items = await executor.select().from(warehouseOrderItems)
    .where(inArray(warehouseOrderItems.orderId, rows.map((row) => row.id)));
  const byOrder = new Map();
  for (const item of items.filter(item=>!item.removedAt)) (byOrder.get(item.orderId) || (byOrder.set(item.orderId, []), byOrder.get(item.orderId))).push(item);
  return rows.map((row) => {
    const status = operationalStatus(row);
    return { ...row, status, items: (byOrder.get(row.id) || []).map((item) => ({
      ...item, productId: item.presentationId ? `presentation:${item.presentationId}` : item.liquidProductId ? `liquid:${item.liquidProductId}` : item.productId, unit: item.liquidProductId ? "L" : "u.", unitsPerPack:item.snapshotPackUnits,code:item.snapshotCode, status: item.preparationStatus,
    })) };
  });
}

async function hydratePurchases(rows, executor = db) {
  if (!rows.length) return [];
  const items = await executor.select().from(warehousePurchaseItems)
    .where(inArray(warehousePurchaseItems.purchaseId, rows.map((row) => row.id)));
  const byPurchase = new Map();
  for (const item of items) (byPurchase.get(item.purchaseId) || (byPurchase.set(item.purchaseId, []), byPurchase.get(item.purchaseId))).push(item);
  return rows.map((row) => ({ ...row, items: byPurchase.get(row.id) || [] }));
}

export async function snapshotItems(tx, unitId, rawItems, kind, useCatalogPrices=false, existingItems=[]) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw { status: 400, message: "Agregá al menos un producto." };
  if (rawItems.some((item) => !item || typeof item !== "object" || Array.isArray(item))) throw { status: 400, message: "Los productos del pedido no son válidos." };
  const normalized = rawItems.map((item) => ({
    productId: /^(liquid|presentation):[1-9]\d*$/.test(String(item.productId)) ? String(item.productId) : positiveInteger(item.productId, "El producto"),
    quantity: String(item.productId).startsWith("presentation:") ? item.quantity == null ? null : positiveInteger(item.quantity) : String(item.productId).startsWith("liquid:") ? (milliliters(item.quantity) > 0 ? milliliters(item.quantity) / 1000 : positiveInteger(0)) : positiveInteger(item.quantity),
    priceLevel:item.priceLevel, packs:item.packs, looseUnits:item.looseUnits,
    allowArchived:existingItems.some(old=>old.id===Number(item.id)&&String(old.presentationId?'presentation:'+old.presentationId:old.liquidProductId?'liquid:'+old.liquidProductId:old.productId)===String(item.productId)),
    value: Number(String(item.productId).startsWith("presentation:") ? 0 : kind === "order" ? (item.unitPrice ?? item.price ?? (useCatalogPrices ? 0 : undefined)) : item.unitCost),
  }));
  if (normalized.some((item) => !Number.isFinite(item.value) || item.value < 0)) throw { status: 400, message: "Hay un precio o costo inv\u00e1lido." };
  const commercial=normalized.some(i=>String(i.productId).startsWith("presentation:"))?await catalogRows(tx):null;
  const liquids = await liquidInventory(tx,existingItems.length?null:false);
  const archivedLegacy=await archivedWarehouseProducts(tx,unitId);
  const ids = [...new Set(normalized.filter(item => typeof item.productId === "number").map((item) => item.productId))];
  const rows = await tx.select({ product: products, inventory: businessUnitProducts })
    .from(products).leftJoin(businessUnitProducts, and(
      eq(businessUnitProducts.productId, products.id), eq(businessUnitProducts.businessUnitId, unitId)
    )).where(inArray(products.id, ids));
  const byId = new Map(rows.map((row) => [row.product.id, row]));
  return normalized.map((item) => {
    if(String(item.productId).startsWith('presentation:')) {
      if(kind!=='order') throw {status:400,message:'Registrá el ingreso desde Productos envasados.'};
      const p=commercial.presentations.find(p=>p.id===Number(item.productId.split(':')[1]));
      const base=p&&commercial.bases.find(b=>b.id===p.base_id);
      if(!p||!base||(!item.allowArchived&&(!p.active||!base.active))) throw {status:400,message:'Presentación inactiva o inexistente.'};
      if(base.unit==='L'&&JSON.parse(p.reference_json||'{}').capacityPending)throw {status:400,message:'Confirmá la capacidad antes de utilizar esta presentación en litros.'};
      const quantity=item.quantity??(integer(item.packs??0)*p.pack_units+integer(item.looseUnits??0));
      positiveInteger(quantity);
      const quote=quotePresentation(p,quantity,item.priceLevel||'auto'),cost=compositionCost(p,base,commercial.supplies);
      return {productId:null,presentationId:p.id,productName:p.name,quantity,unitPrice:quote.unitPrice,unitCost:cost.unitCents===null?0:cost.unitCents/100,total:quote.totalCents/100,costPending:cost.unitCents===null?1:0,priceLevel:quote.level,
        snapshotPriceRule:JSON.stringify({retail_cents:p.retail_cents,pack_units:p.pack_units,price_levels:p.price_levels}),snapshotCode:presentationCode(p),snapshotPresentation:(p.quantity_per_unit/(base.unit==='L'?1000:1))+' '+base.unit,snapshotPackUnits:p.pack_units,snapshotVolumeQty:p.quantity_per_unit,snapshotBaseUnit:base.unit,snapshotCategory:presentationCategory(p,base)};
    }
    if (typeof item.productId === "string") {
      if (kind !== "order") throw { status: 400, message: "Registrá el ingreso de líquidos desde Distribución del stock." };
      const p = liquids.find(p => p.id === item.productId&&(p.isAvailable||item.allowArchived));
      if (!p) throw { status: 400, message: "El líquido no pertenece al inventario del Galpón." };
      const unitPrice = useCatalogPrices ? Number(p.price) : item.value;
      if (!Number.isFinite(unitPrice) || unitPrice < 0) throw { status: 400, message: "No se pudo preparar el producto del catálogo." };
      return { productId: null, liquidProductId: p.liquidProductId, productName: p.name, quantity: item.quantity, unitPrice, unitCost: p.cost, snapshotCode:p.codbarra||'',snapshotPresentation:'Granel (L)',snapshotBaseUnit:'L',snapshotCategory:p.category||'', total: item.quantity * unitPrice };
    }
    const row = byId.get(item.productId);
    if (!row) throw { status: 400, message: `Producto inexistente (id ${item.productId}).` };
    const inventory = row.inventory;
    if (kind === "order" && (!inventory || ((!inventory.isAvailable||archivedLegacy.has(item.productId))&&!item.allowArchived))) throw { status: 400, message: "Producto no disponible en Galp\u00f3n: " + row.product.name };
    const unitPrice = kind === "order" ? (useCatalogPrices ? Number(inventory.salePrice) : item.value) : 0;
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw { status: 400, message: "No se pudo preparar el producto del cat\u00e1logo." };
    const unitCost = kind === "purchase" ? item.value : Number(inventory?.cost ?? 0);
    return { snapshotCode:row.product.codbarra||'',snapshotPackUnits:row.product.unitsPerPack||1, productId: item.productId, productName: row.product.name, quantity: item.quantity, unitPrice, unitCost, total: item.quantity * (kind === "order" ? unitPrice : unitCost) };
  });
}

export const WarehouseService = {
  async updateStock(productId, payload, userId, unit, employee=false) {
    assertWarehouse(unit);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw { status: 400, message: "Indicá la cantidad de stock y la operación a realizar." };
    if (Object.keys(payload).some((key) => !["stock", "expectedStock", "idempotencyKey", "reason", "orderId"].includes(key))) throw { status: 400, message: "Sólo se permite modificar la cantidad de stock." };
    const { stock, expectedStock, idempotencyKey } = payload;
    const reason=String(payload.reason||'').trim();if(employee&&!reason)throw {status:400,message:'El ajuste físico requiere un motivo.'};
    if (!Number.isSafeInteger(stock) || stock < 0 || !Number.isSafeInteger(expectedStock) || expectedStock < 0) throw { status: 400, message: "El stock debe ser una cantidad entera igual o mayor a cero." };
    if (typeof idempotencyKey !== "string" || !idempotencyKey.trim() || idempotencyKey.length > 160) throw { status: 400, message: "La modificación necesita una clave de operación válida." };
    const id = positiveInteger(productId, "El producto");
    const key = `warehouse-stock:${userId}:${idempotencyKey}`;
    return runWarehouseTransaction(async (tx) => {
      const balance = await tx.select().from(businessUnitProducts).where(and(eq(businessUnitProducts.businessUnitId, unit.id), eq(businessUnitProducts.productId, id))).then((rows) => rows[0]);
      if (!balance) throw { status: 404, message: "El producto no existe en el stock del Galpón." };
      const duplicate = await tx.select().from(inventoryMovements).where(eq(inventoryMovements.idempotencyKey, key)).then((rows) => rows[0]);
      if (duplicate) {
        if (duplicate.productId !== id || duplicate.stockBefore !== expectedStock || duplicate.stockAfter !== stock) throw { status: 409, message: "La clave de operación ya se utilizó para otro ajuste." };
        return { productId: id, stock: balance.stock, duplicated: true };
      }
      const archived=await archivedWarehouseProducts(tx,unit.id);
      if(!balance.isAvailable||archived.has(id)){const linked=await tx.all(sql`SELECT i.id FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id WHERE o.id=${Number(payload.orderId)||0} AND o.business_unit_id=${unit.id} AND o.delivered_at IS NULL AND o.status NOT IN ('draft','cancelled') AND i.product_id=${id} AND i.removed_at IS NULL AND i.operational_status IN ('preparing','ready')`);if(!linked.length)throw {status:409,message:'El producto archivado sólo admite ajustes dentro de su pedido activo.'};}
      if (balance.stock !== expectedStock) throw { status: 409, message: "El stock cambió en otra sesión. Actualizá y revisá la cantidad antes de guardar." };
      const [demand]=await tx.all(sql`SELECT COALESCE(SUM(i.quantity),0) quantity FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id WHERE o.business_unit_id=${unit.id} AND o.status NOT IN ('draft','cancelled') AND o.delivered_at IS NULL AND i.removed_at IS NULL AND i.operational_status IN ('preparing','ready') AND i.product_id=${id} AND i.presentation_id IS NULL AND i.liquid_product_id IS NULL`);
      if(stock<Math.min(balance.stock,Number(demand.quantity)))throw {status:409,message:'El ajuste compromete unidades asignadas a pedidos.'};
      const difference = stock - balance.stock;
      if (!difference) return { productId: id, stock, unchanged: true };
      const result = await adjustInventoryInTransaction(tx, {
        businessUnitId: unit.id, productId: id, direction: difference > 0 ? "IN" : "OUT", quantity: Math.abs(difference),
        movementType: "WAREHOUSE_STOCK_ADJUSTMENT", unitCost: balance.cost, sourceType: "warehouse_stock_adjustment", sourceId: id,
        idempotencyKey: key, userId, notes: reason||"Ajuste de cantidad de stock del Galpón",
      });
      return { productId: id, stock: result.movement.stockAfter, duplicated: false };
    });
  },
  async operations(unit, previewItems = null, {useCatalogPrices=false,includeProduction=true,previewOrderId=null}={}) {
    assertWarehouse(unit);
    return runWarehouseTransaction(async (tx) => {
      const orders = await this.listOrders(unit, tx);
      const legacyInventory = await tx.select({
        id: products.id, name: products.name, codbarra: products.codbarra,
        stock: businessUnitProducts.stock, price: businessUnitProducts.salePrice, isAvailable: businessUnitProducts.isAvailable,
        unitsPerPack:products.unitsPerPack,packTypeName:packTypes.name,
      }).from(businessUnitProducts).innerJoin(products, eq(products.id, businessUnitProducts.productId))
        .leftJoin(packTypes,eq(products.packTypeId,packTypes.id))
        .where(eq(businessUnitProducts.businessUnitId, unit.id));
      const archivedLegacy=await archivedWarehouseProducts(tx,unit.id);for(const product of legacyInventory)if(archivedLegacy.has(product.id))product.isAvailable=false;
      const commercial=await WarehouseCatalogService.list(unit,tx,{includeBalances:false});
      const activeItems=orders.filter(o=>!o.deliveredAt&&o.status!=='cancelled').flatMap(o=>o.items),activeProducts=new Set(activeItems.map(i=>i.productId));
      const inventory = [...legacyInventory.filter(p=>p.isAvailable||activeProducts.has(p.id)).map(p=>({...p,operationalOnly:!p.isAvailable})), ...(await liquidInventory(tx,null)).filter(p=>p.isAvailable||activeProducts.has(p.id)).map(p=>({...p,operationalOnly:!p.isAvailable})),...commercial.presentations.filter(p=>p.active||activeProducts.has('presentation:'+p.id)).map(p=>({id:'presentation:'+p.id,presentationId:p.id,name:p.name,codbarra:presentationCode(p),barcode:p.barcode,codeAliases:p.codeAliases,category:p.category,stock:p.stock_units,price:p.retail_cents===null?null:p.retail_cents/100,isAvailable:!!p.active,operationalOnly:!p.active,unit:'u.',unitsPerPack:p.pack_units,packTypeName:p.packTypeName,volume:p.volume,baseId:p.base_id,version:p.version,priceLevels:p.quantityPrices}))];
      const customerList = await tx.select({
        id: customers.id, name: customers.name, lastName: customers.lastName, phone: customers.phone,
        address: warehouseCustomerDetails.address,
      }).from(customers).leftJoin(warehouseCustomerDetails, and(
        eq(warehouseCustomerDetails.customerId, customers.id), eq(warehouseCustomerDetails.businessUnitId, unit.id),
      )).where(and(eq(customers.businessUnitId, unit.id), eq(customers.isActive, true)));
      const { allocations, ...production } = calculateWarehouseProduction(orders, inventory);
      const planning=includeProduction?await WarehouseProductionTasks.list(unit,{},tx):null;
      const reserved=new Map();
      for(const item of Object.values(allocations).flat()){
        const scale=item.unit==='L'?1000:1;
        reserved.set(item.productId,(reserved.get(item.productId)||0)+Math.round((item.assignedStock||0)*scale));
      }
      for(const product of inventory){
        const scale=product.unit==='L'?1000:1, assigned=reserved.get(product.id)||0;
        product.reservedStock=assigned/scale;
        product.availableStock=Math.max(0,Math.round(product.stock*scale)-assigned)/scale;
      }
      let preview;
      if (previewItems) {
        // Al editar, reemplazar la demanda original en su lugar FIFO, sin sumarla dos veces.
        const original=previewOrderId==null ? null : orders.find(o=>o.id===Number(previewOrderId));
        if(previewOrderId!=null && (!original || original.deliveredAt || original.status==='cancelled' || (useCatalogPrices && original.status==='draft')))
          throw {status:404,message:'Pedido no encontrado.'};
        const snapshots=await snapshotItems(tx,unit.id,previewItems,'order',useCatalogPrices,original?.items);
        const items=snapshots.map((item,index)=>{
          const previous=original?.items.find(i=>i.id===previewItems[index].id);
          const productId=item.presentationId?'presentation:'+item.presentationId:item.liquidProductId?'liquid:'+item.liquidProductId:item.productId;
          if(previous && previous.productId!==productId)throw {status:400,message:'Producto del pedido inválido.'};
          const consumed=['dispatched','delivered'].includes(previous?.status)?previous.quantity:0;
          return {...item,productId,id:previous?.id,status:previous?.status==='ready'?'ready':'preparing',
            quantity:Math.max(0,item.quantity-consumed)};
        });
        const candidate={id:original?.id??Number.MAX_SAFE_INTEGER,status:'confirmed',createdAt:original?.createdAt??cordobaNow(),items};
        const projected=calculateWarehouseProduction([...orders.filter(o=>o!==original),candidate],inventory);
        preview = { items: projected.allocations[candidate.id], production: { items: projected.items, totalUnits: projected.totalUnits, totalLiters: projected.totalLiters } };
      }
      const today = warehouseDatetime().slice(0, 10);
      const week = activityPeriod("week",today);
      return {
        orders: orders.map((order) => ({ ...order, items: allocations[order.id] || order.items })),
        products: inventory, customers: customerList, ...(includeProduction?{production,planning,packaging:calculateWarehousePackaging(production,commercial.bases,commercial.presentations,planning)}:{}), ...(preview ? { preview } : {}),
        week,
        counts: orderCounts(orders,week,today),
      };
    });
  },

  async createCustomer({ name, phone, address }, unit) {
    assertWarehouse(unit);
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").trim();
    const cleanAddress = String(address || "").trim();
    const digits = cleanPhone.replace(/\D/g, "");
    if (!cleanName || cleanName.length > 160) throw { status: 400, message: "Ingresá un nombre de hasta 160 caracteres." };
    if (!/^[+\d\s().-]+$/.test(cleanPhone) || digits.length < 6 || digits.length > 20) throw { status: 400, message: "Ingresá un teléfono válido, con prefijo si corresponde." };
    if (!cleanAddress || cleanAddress.length > 300) throw { status: 400, message: "Ingresá una dirección de hasta 300 caracteres." };
    const normalize = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
    const contactKey = `${normalize(cleanName)}|${digits}`;
    return runWarehouseTransaction(async (tx) => {
      const previous = await tx.select().from(warehouseCustomerDetails).where(and(
        eq(warehouseCustomerDetails.businessUnitId, unit.id), eq(warehouseCustomerDetails.contactKey, contactKey),
      )).then((rows) => rows[0]);
      let customer = previous && await tx.select().from(customers).where(and(eq(customers.id, previous.customerId), eq(customers.businessUnitId, unit.id))).then((rows) => rows[0]);
      if (customer) {
        if (!customer.isActive) throw { status: 409, message: "Este cliente está inactivo. Revisalo en Clientes y cuentas." };
        return { id: customer.id, name: customer.name, lastName: customer.lastName, phone: customer.phone, address: previous.address, duplicated: true };
      }
      // Reutilizar también contactos históricos creados desde Clientes.
      const existing = await tx.select().from(customers).where(and(eq(customers.businessUnitId, unit.id), eq(customers.isActive, true)));
      customer = existing.find((row) => normalize(`${row.name} ${row.lastName}`) === normalize(cleanName) && String(row.phone || "").replace(/\D/g, "") === digits);
      const reused = Boolean(customer);
      if (!customer) [customer] = await tx.insert(customers).values({
        name: cleanName, lastName: "", phone: cleanPhone,
        // Referencia interna, no documento personal: el modelo histórico exige
        // un document único, aunque este formulario sólo requiere contacto.
        document: "", businessUnitId: unit.id, isActive: true, createdAt: getArgentinaTime().datetime,
      }).returning();
      const detail = await tx.select().from(warehouseCustomerDetails).where(eq(warehouseCustomerDetails.customerId, customer.id)).then((rows) => rows[0]);
      if (!detail) await tx.insert(warehouseCustomerDetails).values({ customerId: customer.id, businessUnitId: unit.id, contactKey, address: cleanAddress }).returning();
      return { id: customer.id, name: customer.name, lastName: customer.lastName, phone: customer.phone, address: detail?.address || cleanAddress, duplicated: reused };
    });
  },

  async updateCustomer(id, {name,phone,address}, unit) {
    assertWarehouse(unit);
    const cleanName=String(name||'').trim(), cleanPhone=String(phone||'').trim(), cleanAddress=String(address||'').trim();
    if(!cleanName || cleanName.length>160 || !cleanPhone || !/^[+\d\s().-]+$/.test(cleanPhone) || cleanPhone.replace(/\D/g,'').length<6 || !cleanAddress || cleanAddress.length>300) throw {status:400,message:'Completá nombre, teléfono válido y dirección.'};
    return runWarehouseTransaction(async tx=>{
      const [customer]=await tx.select().from(customers).where(and(eq(customers.id,Number(id)),eq(customers.businessUnitId,unit.id)));
      if(!customer) throw {status:404,message:'Cliente no encontrado.'};
      const contactKey=cleanName.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim()+'|'+cleanPhone.replace(/\D/g,'');
      const [updated]=await tx.update(customers).set({name:cleanName,lastName:'',phone:cleanPhone}).where(eq(customers.id,customer.id)).returning();
      await tx.insert(warehouseCustomerDetails).values({customerId:customer.id,businessUnitId:unit.id,address:cleanAddress,contactKey}).onConflictDoUpdate({target:warehouseCustomerDetails.customerId,set:{address:cleanAddress,contactKey}});
      return {...updated,address:cleanAddress};
    });
  },
  async listOrders(unit, executor = db) {
    assertWarehouse(unit);
    const rows = await executor.select({
      id: warehouseOrders.id, businessUnitId: warehouseOrders.businessUnitId, customerId: warehouseOrders.customerId,
      customerName: customers.name, customerLastName: customers.lastName, status: warehouseOrders.status,
      customerPhone: customers.phone, customerAddress: sql`COALESCE(${warehouseOrders.deliveryAddress}, ${warehouseCustomerDetails.address})`, deliveredAt: warehouseOrders.deliveredAt,
      readyAt: warehouseOrders.readyAt, version: warehouseOrders.version,
      total: warehouseOrders.total, observations: warehouseOrders.observations, chargeToAccount: warehouseOrders.chargeToAccount,
      userId: warehouseOrders.userId, confirmedAt: warehouseOrders.confirmedAt, dispatchedAt: warehouseOrders.dispatchedAt,
      cancelledAt: warehouseOrders.cancelledAt, createdAt: warehouseOrders.createdAt, updatedAt: warehouseOrders.updatedAt,
    }).from(warehouseOrders).leftJoin(customers, and(eq(warehouseOrders.customerId, customers.id), eq(customers.businessUnitId, unit.id)))
      .leftJoin(warehouseCustomerDetails, and(eq(warehouseCustomerDetails.customerId, customers.id), eq(warehouseCustomerDetails.businessUnitId, unit.id)))
      .where(eq(warehouseOrders.businessUnitId, unit.id)).orderBy(desc(warehouseOrders.createdAt), desc(warehouseOrders.id));
    return hydrateOrders(rows, executor);
  },

  async createOrder({ customerId, items, observations, chargeToAccount, idempotencyKey, status = "draft" }, userId, unit, {useCatalogPrices=false}={}) {
    assertWarehouse(unit);
    if(useCatalogPrices && (status!=='confirmed'||chargeToAccount)) throw {status:403,message:'Sólo se permite registrar pedidos operativos en preparación.'};
    if (!["draft", "confirmed"].includes(status)) throw { status: 400, message: "Estado inicial inválido." };
    if (status === "confirmed" && !customerId) throw { status: 400, message: "Seleccioná un cliente para registrar el pedido." };
    if (customerId) positiveInteger(customerId, "El cliente");
    const key = String(idempotencyKey || "").trim() || null;
    return runWarehouseTransaction(async (tx) => {
      if (key) {
        const duplicate = await tx.select().from(warehouseOrders).where(and(eq(warehouseOrders.businessUnitId, unit.id), eq(warehouseOrders.idempotencyKey, key))).then((rows) => rows[0]);
        if (duplicate) {
          if(useCatalogPrices && (duplicate.userId!==userId||!operationalOrder(duplicate))) throw {status:409,message:'La clave de operación pertenece a otro pedido.'};
          return { ...(await hydrateOrders([duplicate], tx))[0], duplicated: true };
        }
      }
      if (customerId) {
        const customer = await tx.select().from(customers).where(and(eq(customers.id, Number(customerId)), eq(customers.businessUnitId, unit.id), eq(customers.isActive, true))).then((rows) => rows[0]);
        if (!customer) throw { status: 400, message: "El cliente no pertenece al Galpón o está inactivo." };
      }
      const snapshots = await snapshotItems(tx, unit.id, items, "order",useCatalogPrices);
      const total = snapshots.reduce((sum, item) => sum + item.total, 0);
      const { datetime } = getArgentinaTime();
      const [order] = await tx.insert(warehouseOrders).values({
        businessUnitId: unit.id, customerId: customerId ? Number(customerId) : null, status, total,
        observations: String(observations || "").trim() || null, chargeToAccount: Boolean(chargeToAccount), userId,
        deliveryAddress: customerId ? (await tx.select().from(warehouseCustomerDetails).where(eq(warehouseCustomerDetails.customerId,Number(customerId))).then(rows=>rows[0]?.address)) || null : null,
        idempotencyKey: key, confirmedAt: status === "confirmed" ? datetime : null, createdAt: datetime, updatedAt: datetime,
      }).returning();
      const createdItems=await tx.insert(warehouseOrderItems).values(snapshots.map((item) => ({ ...item, orderId: order.id }))).returning();
      await tx.run(sql`INSERT INTO warehouse_order_audit(order_id,user_id,operation,before_json,after_json,created_at) VALUES(${order.id},${userId},'create','{}',${JSON.stringify({order,items:createdItems})},${datetime})`);
      await syncForPresentations(tx,unit,snapshots.map(i=>i.presentationId));
      return { ...(await hydrateOrders([order], tx))[0], duplicated: false };
    });
  },

  async updateDraftOrder(id, data, unit, userId, employee=false) { return mutateWarehouseOrder(id,{...data,operation:'edit'},userId,unit,employee); },
  async changeItemStatus(id,itemId,status,unit,expectedVersion,userId,liquidAllocations={},employee=false) { return mutateWarehouseOrder(id,{operation:'status',itemId,status,expectedVersion,liquidAllocations},userId,unit,employee); },
  async changeOrderStatus(id,status,userId,unit,expectedVersion,liquidAllocations={},employee=false) { return mutateWarehouseOrder(id,{operation:'status',status,expectedVersion,liquidAllocations},userId,unit,employee); },
  async reopenOrder(id,data,userId,unit) { return mutateWarehouseOrder(id,{...data,operation:'reopen'},userId,unit); },

  async listPurchases(unit) {
    assertWarehouse(unit);
    const rows = await db.select().from(warehousePurchases).where(eq(warehousePurchases.businessUnitId, unit.id))
      .orderBy(desc(warehousePurchases.createdAt), desc(warehousePurchases.id));
    return hydratePurchases(rows);
  },

  async createPurchase({ supplier, items, observations, idempotencyKey }, userId, unit) {
    assertWarehouse(unit);
    const cleanSupplier = String(supplier || "").trim();
    if (!cleanSupplier) throw { status: 400, message: "El proveedor es obligatorio." };
    const key = String(idempotencyKey || "").trim() || null;
    return runWarehouseTransaction(async (tx) => {
      if (key) {
        const duplicate = await tx.select().from(warehousePurchases).where(and(eq(warehousePurchases.businessUnitId, unit.id), eq(warehousePurchases.idempotencyKey, key))).then((rows) => rows[0]);
        if (duplicate) return { ...(await hydratePurchases([duplicate], tx))[0], duplicated: true };
      }
      const snapshots = await snapshotItems(tx, unit.id, items, "purchase");
      const total = snapshots.reduce((sum, item) => sum + item.total, 0);
      const { datetime } = getArgentinaTime();
      const [purchase] = await tx.insert(warehousePurchases).values({
        businessUnitId: unit.id, supplier: cleanSupplier, status: "draft", total,
        observations: String(observations || "").trim() || null, userId, idempotencyKey: key,
        createdAt: datetime, updatedAt: datetime,
      }).returning();
      const createdItems = await tx.insert(warehousePurchaseItems).values(snapshots.map(({ unitPrice, ...item }) => ({ ...item, purchaseId: purchase.id }))).returning();
      return { ...purchase, items: createdItems, duplicated: false };
    });
  },

  async changePurchaseStatus(id, nextStatus, userId, unit) {
    assertWarehouse(unit);
    const requested = String(nextStatus || "").toLowerCase();
    if (!new Set(["received", "cancelled"]).has(requested)) throw { status: 400, message: "Estado de compra inválido." };
    return runWarehouseTransaction(async (tx) => {
      const purchase = await tx.select().from(warehousePurchases).where(and(eq(warehousePurchases.id, Number(id)), eq(warehousePurchases.businessUnitId, unit.id))).then((rows) => rows[0]);
      if (!purchase) throw { status: 404, message: "Compra no encontrada." };
      if (purchase.status === requested) return { ...(await hydratePurchases([purchase], tx))[0], duplicated: true };
      if (purchase.status === "cancelled" || (purchase.status === "draft" && requested !== "received" && requested !== "cancelled")) throw { status: 409, message: "La compra no admite ese cambio de estado." };
      const items = await tx.select().from(warehousePurchaseItems).where(eq(warehousePurchaseItems.purchaseId, purchase.id));
      const { datetime } = getArgentinaTime();
      if (requested === "received") {
        if (purchase.status !== "draft") throw { status: 409, message: "La compra ya fue recibida o cancelada." };
        for (const item of items) {
          await adjustInventoryInTransaction(tx, {
            businessUnitId: unit.id, productId: item.productId, direction: "IN", quantity: item.quantity,
            movementType: "PURCHASE_RECEIPT", unitCost: item.unitCost, sourceType: "warehouse_purchase",
            sourceId: purchase.id, sourceItemId: item.id, idempotencyKey: `purchase-receive:${purchase.id}:${item.id}`, userId,
          });
          await tx.update(businessUnitProducts).set({ cost: item.unitCost, updatedAt: datetime })
            .where(and(eq(businessUnitProducts.businessUnitId, unit.id), eq(businessUnitProducts.productId, item.productId)));
        }
      }
      if (requested === "cancelled" && purchase.status === "received") {
        for (const item of items) {
          const original = await tx.select().from(inventoryMovements).where(eq(inventoryMovements.idempotencyKey, `purchase-receive:${purchase.id}:${item.id}`)).then((rows) => rows[0]);
          await adjustInventoryInTransaction(tx, {
            businessUnitId: unit.id, productId: item.productId, direction: "OUT", quantity: item.quantity,
            movementType: "PURCHASE_RECEIPT_REVERSAL", unitCost: item.unitCost, sourceType: "warehouse_purchase_cancel",
            sourceId: purchase.id, sourceItemId: item.id, idempotencyKey: `purchase-cancel:${purchase.id}:${item.id}`,
            reversalOfMovementId: original?.id || null, userId,
          });
        }
      }
      const values = { status: requested, updatedAt: datetime };
      if (requested === "received") values.receivedAt = datetime;
      if (requested === "cancelled") values.cancelledAt = datetime;
      const [updated] = await tx.update(warehousePurchases).set(values)
        .where(and(eq(warehousePurchases.id, purchase.id), eq(warehousePurchases.status, purchase.status))).returning();
      if (!updated) throw { status: 409, message: "La compra cambió en otra sesión. Actualizá la pantalla." };
      return { ...(await hydratePurchases([updated], tx))[0], duplicated: false };
    });
  },

  async stats(unit) {
    assertWarehouse(unit);
    const [inventory] = await db.select({
      value: sql`COALESCE(SUM(${businessUnitProducts.stock} * ${businessUnitProducts.cost}), 0)`,
      units: sql`COALESCE(SUM(${businessUnitProducts.stock}), 0)`,
      lowStock: sql`COALESCE(SUM(CASE WHEN ${businessUnitProducts.stock} < ${businessUnitProducts.minStock} THEN 1 ELSE 0 END), 0)`,
    }).from(businessUnitProducts).where(eq(businessUnitProducts.businessUnitId, unit.id));
    const [orders] = await db.select({ count: sql`count(*)`, total: sql`COALESCE(SUM(${warehouseOrders.total}), 0)` })
      .from(warehouseOrders).where(and(eq(warehouseOrders.businessUnitId, unit.id), eq(warehouseOrders.status, "dispatched")));
    const [purchases] = await db.select({ count: sql`count(*)`, total: sql`COALESCE(SUM(${warehousePurchases.total}), 0)` })
      .from(warehousePurchases).where(and(eq(warehousePurchases.businessUnitId, unit.id), eq(warehousePurchases.status, "received")));
    return {
      inventoryValue: Number(inventory?.value || 0), stockUnits: Number(inventory?.units || 0), lowStockProducts: Number(inventory?.lowStock || 0),
      dispatchedOrders: Number(orders?.count || 0), dispatchedSales: Number(orders?.total || 0),
      receivedPurchases: Number(purchases?.count || 0), purchaseTotal: Number(purchases?.total || 0),
    };
  },
};
