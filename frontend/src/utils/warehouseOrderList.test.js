import test from 'node:test';
import assert from 'node:assert/strict';
import {orderDay,orderWeek,visibleWarehouseOrders,orderPacks} from './warehouseOrderList.js';
test('semanas de lunes a domingo, cambio de año y zona argentina',()=>{
 assert.deepEqual(orderWeek('2026-12-02'),{start:'2026-11-30',last:'2026-12-06',end:'2026-12-07'});
 assert.deepEqual(orderWeek('2027-01-01'),{start:'2026-12-28',last:'2027-01-03',end:'2027-01-04'});
 assert.equal(orderDay('2026-12-07T02:30:00Z'),'2026-12-06');
 assert.equal(orderDay('2026-12-07 00:30:00'),'2026-12-07');
});
const row=(id,status,createdAt,deliveredAt=null)=>({id,status,createdAt,deliveredAt,customerName:'José',customerLastName:'Pérez'});
const orders=[row(1,'preparing','2026-11-10'),row(2,'ready','2026-11-25'),row(3,'dispatched','2026-11-29'),row(4,'delivered','2026-11-20','2026-12-02'),row(5,'delivered','2026-12-01','2026-12-03'),row(6,'delivered','2026-11-20','2026-11-25'),row(7,'draft','2026-12-01'),row(8,'cancelled','2026-11-20'),row(9,'preparing','2026-12-08')];
test('semana actual reúne pedidos semanales, activos anteriores y entregas efectivas sin duplicados',()=>{
 assert.deepEqual(visibleWarehouseOrders(orders,{day:'2026-12-02',today:'2026-12-06'}).map(o=>o.id),[7,5,3,2,4,1]);
 assert.deepEqual(visibleWarehouseOrders(orders,{day:'2026-12-02',today:'2026-12-06',filter:'deliveredWeek'}).map(o=>o.id),[5,4]);
});
test('semana histórica no arrastra activos de otros períodos y empleado ve todos los activos',()=>{
 assert.deepEqual(visibleWarehouseOrders(orders,{day:'2026-11-24',today:'2026-12-06'}).map(o=>o.id),[3,2,6]);
 assert.deepEqual(visibleWarehouseOrders(orders,{employee:true,today:'2026-12-06'}).map(o=>o.id),[1,2,3,9]);
});
test('búsqueda local por cliente, acentos y número; desglose conserva el pack histórico',()=>{
 assert.equal(visibleWarehouseOrders(orders,{day:'2026-12-02',today:'2026-12-06',search:'jose perez'}).length,6);
 assert.deepEqual(visibleWarehouseOrders(orders,{employee:true,search:'#2'}).map(o=>o.id),[2]);
 assert.deepEqual(orderPacks({quantity:19,unitsPerPack:8},{unitsPerPack:10}),{size:8,packs:2,loose:3});
 assert.equal(orderPacks({quantity:1.5,unit:'L'}),null);
});

test('las tarjetas abren por etapa de ítem y no duplican un pedido en una misma lista',()=>{
 const mixed={...row(10,'confirmed','2026-10-10'),items:['preparing','ready','ready','dispatched','delivered'].map(status=>({status}))};
 const rows=[mixed,...orders.slice(0,5)];
 for(const employee of [false,true]){
  const ids=filter=>visibleWarehouseOrders(rows,{employee,today:'2026-12-06',day:'2026-12-06',filter}).map(o=>o.id).sort((a,b)=>a-b);
  assert.deepEqual(ids('pending'),[1,10]);
  assert.deepEqual(ids('ready'),[2,10]);
  assert.deepEqual(ids('dispatched'),[3,10]);
  assert.deepEqual(ids('deliveredWeek'),[4,5]);
  assert.deepEqual(ids({orderId:10,itemId:42}),[10]);
 }
});

test('el detalle del empleado y entregados respetan la semana efectiva de Córdoba',()=>{
 const rows=[row(1,'delivered','2025-01-01','2026-12-07T02:59:59Z'),
  row(2,'delivered','2026-12-01','2026-12-07T03:00:00Z'),row(3,'cancelled','2026-12-01','2026-12-02')];
 const ids=(filter,day='2026-12-02')=>visibleWarehouseOrders(rows,{employee:true,today:'2026-12-02',day,filter}).map(o=>o.id);
 assert.deepEqual(ids('deliveredWeek'),[1]);
 assert.deepEqual(ids('deliveredWeek','2026-12-08'),[]);
 assert.deepEqual(ids({orderId:2}),[]);
 assert.deepEqual(ids({orderId:1}),[1]);
 assert.deepEqual(ids(''),[]);
});
