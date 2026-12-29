import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import {seedWarehouseTestDatabase} from './warehouseTestFixture.mjs';

const key=()=>crypto.randomUUID();
const unit={id:2,code:'WAREHOUSE'};
let directory,client,server,catalog;
before(async()=>{
  directory=await mkdtemp(path.join(tmpdir(),'warehouse-orders-flow-'));
  process.env.TURSO_DATABASE_URL='file:'+path.join(directory,'test.db');
  process.env.JWT_SECRET=key();
  ({client}=await import('../db/client.js'));
  await seedWarehouseTestDatabase(client);
  ({WarehouseCatalogService:catalog}=await import('./warehouseCatalog.service.js'));
  const app=express();
  app.use(express.json());
  app.use('/api/warehouse',(await import('../routes/warehouse.routes.js')).default);
  await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve);});
});
after(async()=>{
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  client?.close();
  if(directory)await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});

function operationalOnly(value){
  if(!value||typeof value!=='object')return;
  for(const [field,nested] of Object.entries(value)){
    assert.doesNotMatch(field,/price|cost|^total$|cents|chargeToAccount|receipt|payment|debt|balance|profit|amount|margin/i);
    operationalOnly(nested);
  }
}
async function api(url,{admin=false,body,method=body?'POST':'GET',expected=200}={}){
  const actor=admin?{id:1,role:'admin'}:{id:4,role:'EMPLEADO_GALPON'};
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/warehouse'+url,{
    method,headers:{'X-Business-Unit':'WAREHOUSE','Content-Type':'application/json',
      Authorization:'Bearer '+jwt.sign(actor,process.env.JWT_SECRET)},body:JSON.stringify(body)
  });
  const value=await response.json();
  assert.equal(response.status,expected,method+' '+url+' '+(value.message||''));
  if(!admin)operationalOnly(value);
  return value;
}
const create=(items,admin=false)=>api('/orders',{admin,expected:201,body:{items,customerId:2,status:'confirmed',idempotencyKey:key()}});
const move=(o,status,item,options={})=>api('/orders/'+o.id+(item?'/items/'+item.id:'')+'/status',{
  method:'PATCH',body:{status,expectedVersion:o.version},...options
});
const edit=(o,items)=>api('/orders/'+o.id,{method:'PUT',body:{items,expectedVersion:o.version}});
const stored=async(sql,...args)=>(await client.execute({sql,args})).rows[0];

test('asignación y faltantes coinciden en ambas cuentas, sin fabricar compras ni históricos',async()=>{
  const {WarehouseLiquidsService:liquids}=await import('./warehouseLiquids.service.js');
  const {liquidProductId}=await liquids.save(null,{name:'Histórico',price:25,cost:10,idempotencyKey:key(),
    containers:['WAREHOUSE','LOCAL'].map(location=>({kind:'Granel',capacity:0,count:1,content:1.101,location}))},1,unit);
  const base=await catalog.save(unit,'base',{name:'Comprado',unit:'L',mode:'purchased'},1);
  const p=await catalog.save(unit,'presentation',{baseId:base.id,name:'Compra',volume:1,retailPrice:10,packUnits:1,createKey:key()},1);
  let o=await create([{productId:1,quantity:21},{productId:'liquid:'+liquidProductId,quantity:1.102},{productId:'presentation:'+p.id,quantity:4}]);
  const ids=o.items.map(i=>i.id);
  for(const admin of [false,true]){
    const orders=await api('/operations?view=orders',{admin});
    const home=await api('/overview',{admin});
    const board=await api('/production/tasks',{admin});
    assert.deepEqual(home.counts,orders.counts);
    assert.deepEqual(home.production.shortages,board.shortages);
    assert.deepEqual(board.tasks,[]);
    assert.deepEqual(board.shortages.map(i=>[i.orderId,i.itemId,i.assignedStock,i.toProduce,i.reason]),[
      [o.id,ids[0],20,1,'legacyProduct'],[o.id,ids[1],1.101,0.001,'legacyLiquid'],[o.id,ids[2],0,4,'purchase']
    ]);
    assert.deepEqual(orders.orders[0].items.map(i=>i.toProduce),[1,0.001,4]);
  }
  await api('/operations');
  const edited=[{id:ids[0],productId:1,quantity:20}];
  const preview=await api('/production-preview',{body:{orderId:o.id,items:edited}});
  assert.equal(preview.items[0].toProduce,0);
  o=await edit(o,edited);
  assert.deepEqual((await api('/overview')).production.shortages,[]);
  assert.equal(o.items[0].id,ids[0]);
  await move(o,'cancelled',null,{admin:true});
});

test('tacho, avance parcial, edición y baja de líneas conservan lo registrado',async()=>{
  const {WarehouseTachosService:tachos}=await import('./warehouseTachos.service.js');
  const b=await catalog.save(unit,'base',{name:'Base',mode:'bulk',unit:'L',rawCost:1},1);
  const t=await tachos.save(unit,{name:'Azul',baseId:b.id,initial:0,capacity:10,idempotencyKey:key()},1);
  const p=await catalog.save(unit,'presentation',{name:'Botella',baseId:b.id,tachoId:t.id,volume:1,retailPrice:100,packUnits:1,createKey:key()},1);
  const productId='presentation:'+p.id;
  let o=await create([{productId,quantity:2},{productId:2,quantity:1,unitPrice:12}],true);
  const list=async()=>(await api('/production/tasks')).tasks;
  const initial=await list();
  for(const task of initial){
    assert.equal(task.tachoId,t.id);
    assert.deepEqual(task.sources.map(s=>[s.orderId,s.itemId]),[[o.id,o.items[0].id]]);
  }
  assert.equal(initial.length,2);
  for(const kind of ['production','packaging']){
    const task=(await list()).find(row=>row.kind===kind);
    const body={action:'record',quantity:1,expectedVersion:task.version,idempotencyKey:key()};
    const url='/production/tasks/'+task.id+'/actions';
    await api(url,{body});
    assert.equal((await api(url,{body})).duplicated,true);
    await api(url,{body:{...body,idempotencyKey:key()},expected:409});
  }
  const line={productId,id:o.items[0].id,quantity:3};
  const other={productId:2,id:o.items[1].id,quantity:1};
  o=await edit(o,[line,other]);
  assert.deepEqual((await list()).map(t=>[t.kind,t.pendingQty]).sort(),[['packaging',2],['production',2000]]);
  o=await edit(o,[other]);
  assert.deepEqual(await list(),[]);
  o=await edit(o,[other,{productId,quantity:3}]);
  assert.equal((await list()).length,2);
  await move(o,'cancelled',null,{admin:true});
  assert.deepEqual(await list(),[]);
  assert.equal((await stored('SELECT stock_units FROM warehouse_presentations WHERE id=?',p.id)).stock_units,1);
  assert.equal((await stored('SELECT stock_ml FROM warehouse_tachos WHERE id=?',t.id)).stock_ml,0);
});

test('pedidos mixtos, reintentos, semana de Córdoba e historial restringido',async()=>{
  let o=await create([{productId:1,quantity:2},{productId:2,quantity:1}]);
  const [a,b]=o.items;
  await client.execute({sql:"UPDATE warehouse_orders SET created_at='2020-01-01' WHERE id=?",args:[o.id]});
  assert.equal((await api('/orders',{admin:true})).find(row=>row.id===o.id).total,48);
  const stock=async()=> (await stored('SELECT stock FROM business_unit_products WHERE business_unit_id=2 AND product_id=1')).stock;
  await move(o,'dispatched',null,{admin:true,expected:409});
  o=await move(o,'ready',a,{admin:true});
  const ready=o;
  o=await move(o,'dispatched',a);
  await move(ready,'dispatched',a,{expected:409});
  await move(o,'dispatched',a);
  assert.equal(await stock(),18);
  assert.equal(o.status,'confirmed');
  const home=await api('/overview');
  assert.equal(home.counts.pending,1);
  assert.equal(home.counts.inDelivery,1);
  assert.deepEqual((await api('/operations?view=orders')).counts,home.counts);
  o=await move(o,'delivered',a);
  assert.equal(o.deliveredAt,null);
  o=await move(o,'ready');
  assert.deepEqual(o.items.map(i=>[i.id,i.status]),[[a.id,'delivered'],[b.id,'ready']]);
  assert.equal((await move(o,'ready')).version,o.version);
  o=await move(o,'dispatched');
  assert.equal(await stock(),18);
  o=await move(o,'delivered');
  assert.ok(o.deliveredAt);
  assert.equal((await move(o,'delivered')).deliveredAt,o.deliveredAt);
  assert.equal(await stock(),18);
  assert.equal((await api('/overview')).counts.soldWeek,1);
  assert.deepEqual((await api('/orders')).map(r=>r.id),[o.id]);
  for(const [hour,count] of [['02',0],['03',1]]){
    await client.execute({sql:'UPDATE warehouse_orders SET delivered_at=? WHERE id=?',args:[home.week.start+'T'+hour+':30:00Z',o.id]});
    assert.equal((await api('/overview')).counts.soldWeek,count);
    assert.equal((await api('/orders')).length,count);
    assert.equal((await api('/operations?view=orders')).orders.length,count);
    assert.ok((await api('/orders',{admin:true})).some(r=>r.id===o.id));
    if(!count)await api('/catalog/orders/'+o.id+'/remits',{body:{},expected:404});
  }
});
