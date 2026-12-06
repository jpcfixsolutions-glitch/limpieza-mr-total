import {normalizeProductSearch} from './productSearch.js';
export const argentinaToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Cordoba'}).format(new Date());
export function orderDay(value){
 if(!value)return '';
 if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
 const text=/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(value)?value.replace(' ','T')+'-03:00':value;
 const date=new Date(text);return Number.isNaN(date.getTime())?'':new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Cordoba'}).format(date);
}
export function orderWeek(day){
 const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
 const start=date.toISOString().slice(0,10);date.setUTCDate(date.getUTCDate()+6);const last=date.toISOString().slice(0,10);date.setUTCDate(date.getUTCDate()+1);
 return {start,last,end:date.toISOString().slice(0,10)};
}
export const activeOrder=order=>['confirmed','preparing','ready','dispatched'].includes(order.status);
export function visibleWarehouseOrders(orders,{day=argentinaToday(),today=argentinaToday(),employee=false,search='',filter=''}={}){
 const week=orderWeek(day),current=week.start===orderWeek(today).start,inWeek=value=>{const d=orderDay(value);return !!d&&d>=week.start&&d<week.end;};
 const term=normalizeProductSearch(search.replace(/#/g,''));
 return orders.filter(order=>{
  if(employee?!activeOrder(order):!(inWeek(order.createdAt)||inWeek(order.deliveredAt)||(current&&activeOrder(order)&&orderDay(order.createdAt)<week.start)))return false;
  if(filter==='deliveredWeek'&&!inWeek(order.deliveredAt))return false;
  if(filter&&filter!=='deliveredWeek'&&!(filter==='pending'?['confirmed','preparing','ready'].includes(order.status):filter==='preparing'?['confirmed','preparing'].includes(order.status):order.status===filter))return false;
  return normalizeProductSearch(`${order.id} ${order.customerName||''} ${order.customerLastName||''}`).includes(term);
 }).sort((a,b)=>employee?String(a.createdAt).localeCompare(String(b.createdAt))||a.id-b.id:String(b.createdAt).localeCompare(String(a.createdAt))||b.id-a.id);
}
export function orderPacks(item,product){
 if(item.unit==='L')return null;
 const size=Number(item.unitsPerPack||product?.unitsPerPack||1),quantity=Number(item.quantity);
 return {size,packs:size>1?Math.floor(quantity/size):0,loose:size>1?quantity%size:quantity};
}
