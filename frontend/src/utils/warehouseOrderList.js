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
export function hasOrderStage(order,stage){
 if(!activeOrder(order))return false;
 if(order.items?.length)return order.items.some(item=>item.status===stage);
 return (order.status==='confirmed'?'preparing':order.status)===stage;
}

export function visibleWarehouseOrders(orders,{day=argentinaToday(),today=argentinaToday(),employee=false,search='',filter=''}={}){
 const week=orderWeek(day),current=week.start===orderWeek(today).start,inWeek=value=>{const d=orderDay(value);return !!d&&d>=week.start&&d<week.end;};
 const term=normalizeProductSearch(search.replace(/#/g,''));
 return orders.filter(order=>{
  const delivered=order.status==='delivered'&&inWeek(order.deliveredAt);
  if(employee&&!activeOrder(order)&&!(current&&delivered&&(filter==='deliveredWeek'||filter?.orderId)))return false;
  if(filter?.orderId)return order.id===filter.orderId;
  if(filter==='deliveredWeek'){
   if(!delivered)return false;
  }else if(filter){
   const stage=filter==='pending'?'preparing':filter;
   if(!hasOrderStage(order,stage))return false;
  }else if(!employee&&!(inWeek(order.createdAt)||delivered||(current&&activeOrder(order)&&orderDay(order.createdAt)<week.start)))return false;
  return normalizeProductSearch(`${order.id} ${order.customerName||''} ${order.customerLastName||''}`).includes(term);
 }).sort((a,b)=>employee?String(a.createdAt).localeCompare(String(b.createdAt))||a.id-b.id:String(b.createdAt).localeCompare(String(a.createdAt))||b.id-a.id);
}
export function orderPacks(item,product){
 if(item.unit==='L')return null;
 const size=Number(item.unitsPerPack||product?.unitsPerPack||1),quantity=Number(item.quantity);
 return {size,packs:size>1?Math.floor(quantity/size):0,loose:size>1?quantity%size:quantity};
}
