import { sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { cordobaNow } from '../db/timeUtils.js';
import { activityPeriod } from './accountingPeriod.js';
import { assertCatalogUnit } from './warehouseCatalog.service.js';
import { catalogFail as fail, integer } from './warehouseCatalogRules.js';

export async function warehouseProfitability(unit,query={},tx=db) {
 assertCatalogUnit(unit);const range=activityPeriod(query.period,query.date);
 const filter=range.start===null?sql``:sql`AND o.delivered_at>=${range.start} AND o.delivered_at<${range.end}`;
 const rows=await tx.all(sql`SELECT COALESCE('presentation:'||i.presentation_id,'liquid:'||i.liquid_product_id,'legacy:'||i.product_id,'historical:'||i.product_name) productKey,
  i.product_name name,i.snapshot_category category,SUM(i.quantity) units,SUM(CASE WHEN i.presentation_id IS NOT NULL AND i.snapshot_base_unit='L' THEN i.quantity*i.snapshot_volume_qty/1000.0 WHEN i.liquid_product_id IS NOT NULL THEN i.quantity ELSE 0 END) liters,
  SUM(CAST(round(i.total*100) AS INTEGER)) salesCents,SUM(CASE WHEN i.cost_pending=0 THEN CAST(round(i.unit_cost*i.quantity*100) AS INTEGER) ELSE 0 END) knownCostCents,SUM(i.cost_pending) pendingCosts
  FROM warehouse_order_items i JOIN warehouse_orders o ON o.id=i.order_id
  WHERE o.business_unit_id=${unit.id} AND o.delivered_at IS NOT NULL AND o.status<>'cancelled' AND i.removed_at IS NULL ${filter}
  GROUP BY productKey,i.product_name,i.snapshot_category ORDER BY salesCents DESC`);
 const finish=row=>{const cost=row.pendingCosts?null:Number(row.knownCostCents);return {...row,costCents:cost,gainCents:cost===null?null:row.salesCents-cost,profitability:cost>0?(row.salesCents-cost)/cost*100:null};};
 const sum=rows.reduce((a,r)=>{for(const k of ['units','liters','salesCents','knownCostCents','pendingCosts'])a[k]+=Number(r[k]||0);return a;},{units:0,liters:0,salesCents:0,knownCostCents:0,pendingCosts:0});
 const categories=new Map();for(const r of rows){const key=r.category||'Sin categoría histórica';const v=categories.get(key)||{category:key,units:0,liters:0,salesCents:0,knownCostCents:0,pendingCosts:0};for(const k of ['units','liters','salesCents','knownCostCents','pendingCosts'])v[k]+=Number(r[k]||0);categories.set(key,v);}
 const [debt]=await tx.all(sql`SELECT COALESCE(SUM(CASE WHEN type='cargo' THEN amount WHEN type IN ('pago','reversion_cargo') THEN -amount ELSE 0 END),0) debt FROM account_movements WHERE business_unit_id=${unit.id}`);
 return {...range,summary:finish(sum),products:rows.map(finish),categories:[...categories.values()].map(finish),accountDebtCents:Math.max(0,Math.round(Number(debt.debt)*100))};
}

export async function warehouseCommercialHistory(unit,query={}) {
 assertCatalogUnit(unit);const range=activityPeriod(query.period,query.date),page=integer(query.page??1,'Página',1);
 if(query.kind&&!['order','delivery','receipt','expense','account'].includes(query.kind))fail('Tipo de movimiento inválido.');
 const date=range.start===null?sql``:sql`AND occurredAt>=${range.start} AND occurredAt<${range.end}`;
 const kind=query.kind?sql`AND kind=${query.kind}`:sql``,user=query.userId?sql`AND userId=${integer(query.userId,'Usuario',1)}`:sql``;
 const rows=await db.all(sql`WITH events AS (
  SELECT id,'order' kind,created_at occurredAt,user_id userId,'Pedido #'||id description,CAST(round(total*100) AS INTEGER) amountCents FROM warehouse_orders WHERE business_unit_id=${unit.id}
  UNION ALL SELECT id,'delivery',delivered_at,user_id,'Entrega pedido #'||id,CAST(round(total*100) AS INTEGER) FROM warehouse_orders WHERE business_unit_id=${unit.id} AND delivered_at IS NOT NULL AND status<>'cancelled'
  UNION ALL SELECT r.id,'receipt',r.occurred_at,r.user_id,'Cobro / devolución pedido #'||r.order_id,COALESCE((SELECT SUM(base_cents+surcharge_cents) FROM warehouse_payment_parts WHERE receipt_id=r.id),r.cash_cents+r.transfer_cents) FROM warehouse_receipts r WHERE r.business_unit_id=${unit.id}
  UNION ALL SELECT id,'expense',paid_at,user_id,concept,-amount_cents FROM warehouse_expenses WHERE business_unit_id=${unit.id} AND status='paid' AND deleted_at IS NULL
  UNION ALL SELECT id,'account',created_at,user_id,type||' cuenta cliente #'||customer_id,CAST(round(amount*100) AS INTEGER) FROM account_movements WHERE business_unit_id=${unit.id}
 ) SELECT events.*,u.name userName FROM events LEFT JOIN users u ON u.id=events.userId WHERE 1=1 ${date} ${kind} ${user} ORDER BY occurredAt DESC,id DESC LIMIT 50 OFFSET ${(page-1)*50}`);
 return {...range,rows,page};
}

import {operationalOrder} from './warehouseOrderScope.js';
function operationalRemit(snapshot) {
 return {number:snapshot.number,orderId:snapshot.orderId,orderVersion:snapshot.orderVersion,issuedAt:snapshot.issuedAt,customerName:snapshot.customerName,phone:snapshot.phone,address:snapshot.address,observations:snapshot.observations,
  items:snapshot.items.map(i=>({id:i.id,code:i.code,name:i.name,presentation:i.presentation,quantity:i.quantity,packUnits:i.packUnits,packs:i.packs,loose:i.loose,unit:i.unit}))};
}
export const WarehouseRemitService={
 async issue(unit,orderId,userId,employee=false,tx=db) {
  assertCatalogUnit(unit);
  const [o]=await tx.all(sql`SELECT o.*,c.name customerName,c.last_name customerLastName,c.phone FROM warehouse_orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.business_unit_id=${unit.id} AND o.id=${integer(orderId)}`);
  if(!o||employee&&!operationalOrder({...o,deliveredAt:o.delivered_at}))fail('Pedido no encontrado.',404);
  let [existing]=await tx.all(sql`SELECT * FROM warehouse_remits WHERE order_id=${o.id} AND order_version=${o.version}`);
  if(!existing){
   const items=await tx.all(sql`SELECT * FROM warehouse_order_items WHERE order_id=${o.id} AND removed_at IS NULL ORDER BY id`);
   const snapshot={orderId:o.id,orderVersion:o.version,issuedAt:cordobaNow(),customerName:[o.customerName,o.customerLastName].filter(Boolean).join(' '),phone:o.phone||'',address:o.delivery_address||'',observations:o.observations||'',totalCents:Math.round(o.total*100),items:items.map(i=>({id:i.id,code:i.snapshot_code||'',name:i.product_name,presentation:i.snapshot_presentation,quantity:i.quantity,packUnits:i.snapshot_pack_units,packs:i.liquid_product_id?0:Math.floor(i.quantity/i.snapshot_pack_units),loose:i.liquid_product_id?i.quantity:i.quantity%i.snapshot_pack_units,unit:i.liquid_product_id?'L':'u.',price:i.unit_price,total:i.total}))};
   await tx.run(sql`INSERT OR IGNORE INTO warehouse_remits(order_id,order_version,snapshot_json,issued_at,user_id) VALUES(${o.id},${o.version},${JSON.stringify(snapshot)},${snapshot.issuedAt},${userId})`);
   [existing]=await tx.all(sql`SELECT * FROM warehouse_remits WHERE order_id=${o.id} AND order_version=${o.version}`);
  }
  const snapshot=JSON.parse(existing.snapshot_json),result={...snapshot,number:existing.id};return employee?operationalRemit(result):result;
 },
 async get(unit,id,employee=false) {assertCatalogUnit(unit);const [row]=await db.all(sql`SELECT r.*,o.status,o.delivered_at deliveredAt FROM warehouse_remits r JOIN warehouse_orders o ON o.id=r.order_id WHERE r.id=${integer(id)} AND o.business_unit_id=${unit.id}`);if(!row||employee&&!operationalOrder(row))fail('Remito no encontrado.',404);const data={...JSON.parse(row.snapshot_json),number:row.id};return employee?operationalRemit(data):data;},
};
