import { sql } from 'drizzle-orm';
import { db } from '../db/client.js';
import { activityDate, activityPeriod } from './accountingPeriod.js';
import { cordobaNow } from '../db/timeUtils.js';
import { runWarehouseTransaction } from './warehouseTransaction.js';
export async function marioAllowed(user,unit,tx=db) {
 if(user?.role!=='admin'||unit?.code!=='LOCAL') return false;
 const [owner]=await tx.all(sql`SELECT value FROM app_settings WHERE key='mario_owner_id'`);
 return !!owner && String(user.id)===String(owner.value);
}
const fail=(status,message)=>{throw {status,message};};
export const MarioService={
 async list(user,unit,query={}) {
  if(!await marioAllowed(user,unit)) fail(403,'Esta sección es privada de Mario.');
  const today=cordobaNow().slice(0,10),week=activityPeriod('week',today),month=activityPeriod('month',today),day=activityPeriod('day',today);
  const from=query.from ? activityDate(query.from):month.start;
  const to=query.to ? activityPeriod('day',query.to).end:month.end;
  if(from>=to) fail(400,'El rango de fechas no es válido.');
  if(query.method && !['cash','virtual'].includes(query.method)) fail(400,'Medio de pago inválido.');
  const method=query.method ? sql`AND method=${query.method}`:sql``;
  const rows=await db.all(sql`SELECT * FROM mario_expenses WHERE owner_id=${user.id} AND deleted_at IS NULL AND occurred_at>=${from} AND occurred_at<${to} ${method} ORDER BY occurred_at DESC,id DESC`);
  const [summary]=await db.all(sql`SELECT
   COALESCE(SUM(CASE WHEN occurred_at>=${day.start} AND occurred_at<${day.end} THEN amount_cents ELSE 0 END),0) today,
   COALESCE(SUM(CASE WHEN occurred_at>=${week.start} AND occurred_at<${week.end} THEN amount_cents ELSE 0 END),0) week,
   COALESCE(SUM(CASE WHEN occurred_at>=${month.start} AND occurred_at<${month.end} THEN amount_cents ELSE 0 END),0) month
   FROM mario_expenses WHERE owner_id=${user.id} AND deleted_at IS NULL AND occurred_at>=${[day.start,week.start,month.start].sort()[0]} AND occurred_at<${[day.end,week.end,month.end].sort().at(-1)}`);
  const breakdown=await db.all(sql`SELECT method,SUM(amount_cents) cents FROM mario_expenses WHERE owner_id=${user.id} AND deleted_at IS NULL AND occurred_at>=${from} AND occurred_at<${to} ${method} GROUP BY method`);
  return {rows,summary,breakdown,from,to};
 },
 async save(user,unit,data,id=null,remove=false) {
  return runWarehouseTransaction(async tx=>{
   if(!await marioAllowed(user,unit,tx)) fail(403,'Esta sección es privada de Mario.');
   const now=cordobaNow(); let previous;
   if(id) {
    [previous]=await tx.all(sql`SELECT * FROM mario_expenses WHERE id=${Number(id)} AND owner_id=${user.id} AND deleted_at IS NULL`);
    if(!previous) fail(404,'Gasto no encontrado.');
    if(data.expectedVersion!==previous.version) fail(409,'El gasto cambió. Actualizá antes de guardar.');
   }
   if(remove) {await tx.run(sql`UPDATE mario_expenses SET deleted_at=${now},updated_at=${now},version=version+1 WHERE id=${previous.id}`);return {deleted:true};}
   const cents=Math.round(Number(data.amount)*100),reason=String(data.reason||'').trim(),occurred=String(data.occurredAt||now).replace('T',' ');
   if(!Number.isSafeInteger(cents)||cents<=0||Math.abs(Number(data.amount)*100-cents)>1e-6) fail(400,'Indicá un importe positivo con hasta dos decimales.');
   if(!reason||reason.length>1000) fail(400,'Indicá el motivo (hasta 1000 caracteres).');
   if(!['cash','virtual'].includes(data.method)) fail(400,'Medio de pago inválido.');
   activityDate(occurred.slice(0,10));
   if(!/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(occurred)) fail(400,'Fecha u hora inválida.');
   if(id) return (await tx.all(sql`UPDATE mario_expenses SET amount_cents=${cents},reason=${reason},method=${data.method},occurred_at=${occurred},updated_at=${now},version=version+1 WHERE id=${previous.id} RETURNING *`))[0];
   if(typeof data.idempotencyKey!=='string'||!data.idempotencyKey.trim()||data.idempotencyKey.length>160) fail(400,'Falta la clave de operación.');
   const [duplicate]=await tx.all(sql`SELECT * FROM mario_expenses WHERE owner_id=${user.id} AND idempotency_key=${data.idempotencyKey}`);
   if(duplicate) return duplicate;
   return (await tx.all(sql`INSERT INTO mario_expenses(owner_id,amount_cents,reason,method,occurred_at,created_at,updated_at,idempotency_key) VALUES(${user.id},${cents},${reason},${data.method},${occurred},${now},${now},${data.idempotencyKey}) RETURNING *`))[0];
  });
 }
};
