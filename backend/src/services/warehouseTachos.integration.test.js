import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import express from 'express';
import jwt from 'jsonwebtoken';
import {seedWarehouseTestDatabase} from './warehouseTestFixture.mjs';
import {warehouseTachosMigration} from '../db/warehouseTachosMigration.js';
import {warehouseTachoMinimumMigration} from '../db/warehouseTachoMinimumMigration.js';

let client, catalog, tachos, tasks, warehouseService, unit, local, customer, directory, server;
let legacy, migrationSnapshots;
const key = () => crypto.randomUUID();
const first = async (sql, ...args) => (await client.execute({sql,args})).rows[0];
const rows = async (sql, ...args) => (await client.execute({sql,args})).rows;
const formula = name => catalog.save(unit,'base',{name,mode:'bulk',unit:'L',rawCost:50},1);
const storedTacho = id => first('SELECT * FROM warehouse_tachos WHERE id=?',id);
const storedProduct = id => first('SELECT * FROM warehouse_presentations WHERE id=?',id);
const createTacho = (base, name, capacity, initial = 0, extra = {}) =>
  tachos.save(unit,{baseId:base.id,name,capacity,initial,idempotencyKey:key(),...extra},1);
const productData = (base, tacho, name, volume, extra = {}) => ({baseId:base.id,tachoId:tacho.id,
  name,volume,retailPrice:100,packUnits:1,costConfig:{},createKey:key(),...extra});
const createProduct = (...args) => catalog.save(unit,'presentation',productData(...args),1);
const snapshot = async () => Promise.all([
  rows('SELECT * FROM warehouse_tachos ORDER BY id'), rows('SELECT * FROM warehouse_presentations ORDER BY id'),
  rows('SELECT * FROM warehouse_supplies ORDER BY id'), rows('SELECT * FROM warehouse_tacho_movements ORDER BY id'),
  rows('SELECT * FROM warehouse_catalog_operations ORDER BY id'), rows('SELECT * FROM warehouse_stock_requests ORDER BY key'),
]);
const packageUnits = async (base, entries, extra = {}) => {
  const lines=[];
  for(const [p,units] of entries)lines.push({presentationId:p.id,units,expectedVersion:(await storedProduct(p.id)).version});
  return catalog.operate(unit,{kind:'packaging',baseId:base.id,expectedVersion:(await first('SELECT version FROM warehouse_bases WHERE id=?',base.id)).version,
    lines,reason:'Prueba de envasado',idempotencyKey:key(),...extra},1);
};
const operation = (tacho, kind, quantity) => ({tachoId:tacho.id,kind,quantity,expectedTachoVersion:tacho.version,
  reason:'Movimiento de prueba',idempotencyKey:key()});
const status = code => error => error.status===code;
const api = (url,{role='admin',method='GET',body,businessUnit='WAREHOUSE'}={}) => {
  const id = {admin:1,EMPLEADO_GALPON:4,cajero:2}[role];
  return fetch(`http://127.0.0.1:${server.address().port}/api/warehouse${url}`,{method,headers:{
    Authorization:'Bearer '+jwt.sign({id,role},process.env.JWT_SECRET),'X-Business-Unit':businessUnit,'Content-Type':'application/json',
  },...(body?{body:JSON.stringify(body)}:{})});
};

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(),'mrtotal-tachos-'));
  process.env.TURSO_DATABASE_URL = `file:${path.join(directory,'tachos.db')}`;
  process.env.JWT_SECRET = 'isolated-tachos-test';
  ({client}=await import('../db/client.js'));
  ({WarehouseCatalogService:catalog}=await import('./warehouseCatalog.service.js'));
  ({WarehouseTachosService:tachos}=await import('./warehouseTachos.service.js'));
  ({WarehouseProductionTasks:tasks}=await import('./warehouseProductionTasks.js'));
  ({WarehouseService:warehouseService}=await import('./warehouse.service.js'));
  await seedWarehouseTestDatabase(client,{includeTachos:false});
  unit=await first("SELECT * FROM business_units WHERE code='WAREHOUSE'");
  local=await first("SELECT * FROM business_units WHERE code='LOCAL'");
  customer=2;
  await seedLegacyInventory();
  const app=express();
  app.use(express.json());
  app.use('/api/warehouse',(await import('../routes/warehouse.routes.js')).default);
  await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve);});
});

after(async () => {
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  client?.close();
  if(directory)await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
});

const order = (p,quantity) => warehouseService.createOrder({customerId:customer,status:'confirmed',items:[{productId:'presentation:'+p.id,quantity}]},1,unit);

async function seedLegacyInventory() {
  legacy=[];
  const now='2026-06-02 11:00:00';
  for(const [name,quantity] of [['Pendiente',9],['Un tacho',11],['Dos tachos',25]]){
    const base=await first("INSERT INTO warehouse_bases(name,unit,mode,stock_qty,created_at,updated_at) VALUES(?,'L','bulk',?,?,?) RETURNING *",name,quantity*1000,now,now);
    const p=await first('INSERT INTO warehouse_presentations(base_id,name,quantity_per_unit,pack_units,stock_units,retail_cents,created_at,updated_at) VALUES(?,?,1000,1,3,8000,?,?) RETURNING *',base.id,name,now,now);
    await first(`INSERT INTO warehouse_catalog_operations(operation,base_id,user_id,occurred_at,reason,request_json,snapshot_json,idempotency_key)
      VALUES('receipt',?,1,?,'Unidades anteriores','{}',?,?)`,base.id,now,JSON.stringify({changes:[{entity:'presentation',id:p.id,before:0,after:3}]}),key());
    legacy.push({id:base.id,p,quantity,base});
  }
  const pending=legacy[0];
  const o=await first("INSERT INTO warehouse_orders(business_unit_id,customer_id,status,total,charge_to_account,user_id,created_at,updated_at) VALUES(?,?,'confirmed',400,0,1,?,?) RETURNING id",unit.id,customer,now,now);
  await first(`INSERT INTO warehouse_order_items(order_id,product_name,quantity,unit_price,unit_cost,total,presentation_id)
    VALUES(?,'Pedido previo',5,80,30,400,?)`,o.id,pending.p.id);
  await first(`INSERT INTO warehouse_production_tasks(business_unit_id,kind,origin,base_id,target_qty,original_qty,status,requested_at,created_at,updated_at)
    VALUES(?,'production','manual',?,1000,1000,'pending',?,?,?)`,unit.id,pending.id,now,now,now);
  const inventory = async () => Promise.all([
    rows('SELECT * FROM warehouse_bases ORDER BY id'),rows('SELECT id,base_id,stock_units,retail_cents,version FROM warehouse_presentations ORDER BY id'),
    rows('SELECT id,request_json,snapshot_json FROM warehouse_catalog_operations ORDER BY id'),
    rows('SELECT * FROM warehouse_orders ORDER BY id'),rows('SELECT * FROM warehouse_order_items ORDER BY id'),
    rows('SELECT id,base_id,target_qty,completed_qty,status,version FROM warehouse_production_tasks ORDER BY id'),
    rows('SELECT * FROM warehouse_production_events ORDER BY id'),rows('SELECT * FROM business_unit_products WHERE business_unit_id=?',local.id),
  ]);
  migrationSnapshots=[await inventory()];
  for(let i=0;i<2;i++){
    await client.batch(await warehouseTachosMigration.prepare(client),'write');
    const minimumMigration=await warehouseTachoMinimumMigration.prepare(client);
    if(minimumMigration.length)await client.batch(minimumMigration,'write');
    migrationSnapshots.push(await inventory());
  }
}

test('migración repetible: saldo pendiente, reparto entre uno y dos tachos, histórico y Local',async()=>{
  const [before,firstMigration,secondMigration]=migrationSnapshots;
  assert.deepEqual(firstMigration,before);
  assert.deepEqual(secondMigration,before);
  assert.equal((await rows('SELECT * FROM warehouse_tachos')).length,0);
  const [,single,split]=legacy;
  const linked=await createTacho(single.base,'Único',20,0,{legacyAllocation:11,expectedFormulaVersion:single.base.version,
    links:[{id:single.p.id,expectedVersion:single.p.version}]});
  await createTacho(split.base,'Parte A',20,0,{legacyAllocation:8,expectedFormulaVersion:split.base.version});
  await createTacho(split.base,'Parte B',20,0,{legacyAllocation:17,expectedFormulaVersion:split.base.version+1});
  const data=await catalog.list(unit);
  assert.equal(data.presentations.find(p=>p.id===single.p.id).tacho_id,linked.id);
  assert.equal(data.presentations.find(p=>p.id===split.p.id).tachoPending,true);
  for(const record of legacy){
    const b=data.bases.find(b=>b.id===record.id);
    assert.equal(b.stock_qty,record.quantity*1000);
    assert.equal(b.total_qty,record.quantity*1000+3000);
    assert.equal(b.legacy_stock_qty,record===legacy[0]?9000:0);
    assert.equal(data.presentations.find(p=>p.id===record.p.id).stock_units,3);
  }
  assert.deepEqual(await rows('SELECT * FROM business_unit_products WHERE business_unit_id=?',local.id),before.at(-1));
  assert.deepEqual(await rows('SELECT id,request_json,snapshot_json FROM warehouse_catalog_operations ORDER BY id'),before[2]);
  assert.deepEqual(await rows('SELECT * FROM warehouse_order_items ORDER BY id'),before[4]);
});

test('alta atómica idempotente, recorrido hasta 73 L, merma, rechazos y archivo',async()=>{
  const base=await formula('Lavandina operación');
  const tacho=await createTacho(base,'Lavandina 100 L',100,100);
  const supply=await catalog.save(unit,'supply',{name:'Botella controlada',kind:'container',capacity:1,cost:10,trackStock:true},1);
  const cap=await catalog.save(unit,'supply',{name:'Tapa controlada',kind:'cap',cost:1,trackStock:true},1);
  for(const item of [supply,cap])await catalog.operate(unit,{kind:'supply-receipt',supplyId:item.id,units:55,expectedVersion:item.version,reason:'Insumos de prueba',idempotencyKey:key()},1);
  const linkedCost={container:{supplyId:supply.id,capSupplyId:cap.id}};
  const opening=productData(base,tacho,'Lavandina 1 L','1,000',{costConfig:linkedCost,initialPackaging:{units:50,expectedTachoVersion:tacho.version}});
  const p=await catalog.save(unit,'presentation',opening,1);
  assert.equal(p.stock_units,50);
  assert.equal((await storedTacho(tacho.id)).stock_ml,50000);
  const saved=await snapshot();
  assert.deepEqual(await catalog.save(unit,'presentation',opening,1),p);
  await assert.rejects(()=>catalog.save(unit,'presentation',{...opening,name:'Otro nombre'},1),status(409));
  assert.deepEqual(await snapshot(),saved);

  const small=await createProduct(base,tacho,'Lavandina 0,1 L','0,1');
  await packageUnits(base,[[small,20]]);
  assert.equal((await storedTacho(tacho.id)).stock_ml,48000);
  assert.equal((await storedProduct(small.id)).stock_units,20);
  const receipt=operation(await storedTacho(tacho.id),'receipt','25,000');
  const receiptResult=await catalog.operate(unit,receipt,4,true);
  assert.equal((await storedTacho(tacho.id)).stock_ml,73000);
  assert.deepEqual(await catalog.operate(unit,receipt,4,true),{...receiptResult,duplicated:true});
  await assert.rejects(()=>catalog.operate(unit,{...receipt,quantity:'24'},4,true),status(409));
  await packageUnits(base,[[small,10]],{loss:'0,25'});
  assert.equal((await storedTacho(tacho.id)).stock_ml,71750);
  const beforeErrors=await snapshot();
  const current=await storedTacho(tacho.id);
  for(const [name,units,expectedTachoVersion] of [
    ['Saldo insuficiente',80,current.version],['Faltan insumos',6,current.version],['Versión anterior',1,tacho.version],
  ]){
    await assert.rejects(()=>catalog.save(unit,'presentation',productData(base,tacho,name,1,{costConfig:linkedCost,
      initialPackaging:{units,expectedTachoVersion}}),1),status(409));
    assert.deepEqual(await snapshot(),beforeErrors);
  }
  for(const quantity of ['0,0001','-1','1e2','1,0000'])await assert.rejects(()=>catalog.operate(unit,operation(current,'receipt',quantity),1),status(400));
  await assert.rejects(()=>catalog.operate(unit,operation(current,'receipt',29),1),status(409));
  await assert.rejects(()=>tachos.save(unit,{capacity:70,expectedVersion:current.version,idempotencyKey:key()},1,tacho.id),status(409));
  await assert.rejects(()=>tachos.save(unit,{archive:true,expectedVersion:current.version,idempotencyKey:key()},1,tacho.id),status(409));
  await assert.rejects(()=>catalog.operate(unit,operation(current,'loss',72),1),status(409));
  assert.deepEqual(await snapshot(),beforeErrors);
  assert.equal((await first('SELECT stock_units FROM warehouse_supplies WHERE id=?',supply.id)).stock_units,5);
  assert.equal((await first('SELECT stock_units FROM warehouse_supplies WHERE id=?',cap.id)).stock_units,5);
  const history=await tachos.history(unit,tacho.id);
  assert.equal(history.rows[0].details.lossMl,250);
  assert.deepEqual(history.rows[0].details.presentations[0],{presentationId:small.id,name:small.name,units:10,volumePerUnitMl:100,volumeMl:1000});
  const other=await createTacho(base,'Tacho de reemplazo',20);
  const loss=await catalog.operate(unit,operation(current,'loss','71,750'),1);
  const afterLoss=loss.changes[0];
  await assert.rejects(()=>tachos.save(unit,{archive:true,expectedVersion:afterLoss.version,idempotencyKey:key()},1,tacho.id),status(409));
  for(const product of [p,small]){
    const stored=await storedProduct(product.id);
    await catalog.save(unit,'presentation',{...productData(base,other,product.name,product.quantity_per_unit/1000),
      expectedVersion:stored.version,costConfig:JSON.parse(stored.cost_config)},1,product.id);
  }
  const archived=await tachos.save(unit,{archive:true,expectedVersion:afterLoss.version,idempotencyKey:key()},1,tacho.id);
  assert.equal(archived.active,0);
  await assert.rejects(()=>catalog.operate(unit,operation(archived,'receipt',1),1),status(409));
  assert.ok((await tachos.history(unit,tacho.id)).rows.some(row=>row.details?.presentations?.some(item=>item.presentationId===p.id)));
});

test('alta de tacho con fórmula en litros y mínimo limitado por su capacidad',async()=>{
  const body={name:'Tacho 200 L',formulaName:'Fórmula desde el tacho',capacity:'200',minStock:'200',initial:'50',idempotencyKey:key()};
  const before=await rows('SELECT * FROM warehouse_bases ORDER BY id');
  const rejected=await api('/catalog/tachos',{method:'POST',body:{...body,minStock:'200,001'}});
  assert.equal(rejected.status,409);
  assert.match((await rejected.json()).message,/stock mínimo.*capacidad total/);
  assert.deepEqual(await rows('SELECT * FROM warehouse_bases ORDER BY id'),before);

  const created=await api('/catalog/tachos',{method:'POST',body});
  assert.equal(created.status,200);
  const tacho=await created.json();
  assert.equal(tacho.capacity_ml,200000);
  assert.equal(tacho.min_stock_ml,200000);
  assert.equal(tacho.stock_ml,50000);
  const base=await first('SELECT * FROM warehouse_bases WHERE id=?',tacho.base_id);
  assert.deepEqual([base.name,base.unit,base.mode,base.raw_cost_cents,base.min_qty],[body.formulaName,'L','bulk',null,0]);
  const replay=await api('/catalog/tachos',{method:'POST',body});
  assert.deepEqual(await replay.json(),tacho);
  assert.equal((await rows('SELECT id FROM warehouse_bases WHERE name=?',body.formulaName)).length,1);

  const edit={capacity:'150',expectedVersion:tacho.version,idempotencyKey:key()};
  await assert.rejects(()=>tachos.save(unit,edit,1,tacho.id),status(409));
  await assert.rejects(()=>tachos.save(unit,{...edit,minStock:'0,0001'},1,tacho.id),status(400));
  assert.deepEqual(await storedTacho(tacho.id),tacho);
  await assert.rejects(()=>client.execute({sql:'UPDATE warehouse_tachos SET min_stock_ml=capacity_ml+1 WHERE id=?',args:[tacho.id]}),/CHECK constraint failed/);
  const updated=await tachos.save(unit,{...edit,minStock:'125,125'},1,tacho.id);
  assert.equal(updated.capacity_ml,150000);
  assert.equal(updated.min_stock_ml,125125);
  const listed=await (await api('/catalog',{role:'EMPLEADO_GALPON'})).json();
  assert.equal(listed.tachos.find(t=>t.id===tacho.id).min_stock_ml,125125);
});

test('API con perfiles reales y dos sesiones sobre la misma versión',async()=>{
  const base=await formula('Fórmula permisos');
  const tacho=await createTacho(base,'Tacho simultáneo',20,8);
  const worker={role:'EMPLEADO_GALPON'};
  for(const [url,method] of [['/catalog/tachos','POST'],[`/catalog/tachos/${tacho.id}`,'PUT'],['/catalog/base','POST'],['/catalog/presentation','POST']]){
    assert.equal((await api(url,{...worker,method,body:{}})).status,403);
  }
  assert.equal((await api('/catalog',{role:'cajero'})).status,403);
  assert.equal((await api('/catalog',{businessUnit:'LOCAL'})).status,403);
  const {bases,tachos:visible}=await (await api('/catalog',worker)).json();
  assert.equal(visible.find(t=>t.id===tacho.id).stock_ml,8000);
  assert.ok(bases.every(b=>!Object.hasOwn(b,'raw_cost_cents')));
  const firstOp=operation(tacho,'loss',5),secondOp=operation(tacho,'loss',5);
  const results=await Promise.all([api('/catalog/operations',{...worker,method:'POST',body:firstOp}),
    api('/catalog/operations',{method:'POST',body:secondOp})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal((await storedTacho(tacho.id)).stock_ml,3000);
  assert.equal((await api('/catalog/operations',{...worker,method:'POST',body:{...operation(await storedTacho(tacho.id),'receipt',1),batchCost:1}})).status,403);
  const history=await (await api(`/catalog/tachos/${tacho.id}/history`,worker)).json();
  assert.equal(history.rows.length,2);
  assert.match(history.rows[0].user_name,/Admin|Empleado/);
});

test('producción por tacho, prioridad, avance parcial, despacho y devolución',async()=>{
  const base=await formula('Lavandina Producción');
  const a=await createTacho(base,'Tacho A',10,8),b=await createTacho(base,'Tacho B',30,30);
  const p=await createProduct(base,a,'Lavandina A 1 L',1),q=await createProduct(base,a,'Lavandina A 2 L',2);
  const other=await createProduct(base,b,'Lavandina B 1 L',1);
  let firstOrder=await order(p,10);
  const findTask=async(kind,presentationId,tachoId)=> (await tasks.list(unit)).tasks.find(t=>t.kind===kind&&t.presentationId===presentationId&&t.tachoId===tachoId);
  assert.equal((await findTask('production',null,a.id)).pendingQty,2000);
  assert.equal(await findTask('production',null,b.id),undefined);
  const nextOrder=await order(q,1);
  await order(other,1);
  const plan=await tasks.list(unit);
  assert.deepEqual(plan.tachos.find(t=>t.tachoId===a.id),{baseId:base.id,tachoId:a.id,stockQty:8000,availableQty:0,reservedQty:8000,shortageQty:4000,name:a.name});
  assert.equal(plan.tachos.find(t=>t.tachoId===b.id).availableQty,29000);
  const manual=await tasks.saveManual(unit,{baseId:base.id,tachoId:b.id,quantity:4,idempotencyKey:key()},1);
  assert.equal(manual.tachoId,b.id);
  assert.equal((await findTask('production',null,a.id)).pendingQty,4000);
  let production=await findTask('production',null,a.id);
  const beforeTooMuch=await snapshot();
  await assert.rejects(()=>tasks.action(unit,production.id,{action:'record',quantity:3,expectedVersion:production.version,idempotencyKey:key()},4,true),status(409));
  assert.deepEqual(await snapshot(),beforeTooMuch);
  await assert.rejects(()=>packageUnits(base,[[q,1],[other,1]]),status(409));
  assert.deepEqual(await snapshot(),beforeTooMuch);

  let pack=await findTask('packaging',p.id,a.id);
  assert.equal(pack.availableQty,8000);
  const payload={action:'record',quantity:4,expectedVersion:pack.version,idempotencyKey:key()};
  const progress=await tasks.action(unit,pack.id,payload,4,true);
  assert.deepEqual(await tasks.action(unit,pack.id,payload,4,true),{...progress,duplicated:true});
  assert.equal((await storedTacho(a.id)).stock_ml,4000);
  assert.equal((await storedProduct(p.id)).stock_units,4);
  assert.equal((await findTask('packaging',p.id,a.id)).pendingQty,6);
  production=await findTask('production',null,a.id);
  await tasks.action(unit,production.id,{action:'record',quantity:'2,0',expectedVersion:production.version,idempotencyKey:key()},4,true);
  assert.equal((await storedTacho(a.id)).stock_ml,6000);
  assert.equal((await findTask('production',null,a.id)).pendingQty,2000);
  pack=await findTask('packaging',p.id,a.id);
  await tasks.action(unit,pack.id,{action:'record',quantity:6,expectedVersion:pack.version,idempotencyKey:key()},4,true);
  assert.equal((await storedProduct(p.id)).stock_units,10);
  assert.equal((await storedTacho(a.id)).stock_ml,0);
  assert.equal(await findTask('packaging',p.id,a.id),undefined);
  assert.equal((await findTask('packaging',q.id,a.id)).pendingQty,1);
  firstOrder=await warehouseService.changeOrderStatus(firstOrder.id,'ready',4,unit,firstOrder.version,{},true);
  firstOrder=await warehouseService.changeOrderStatus(firstOrder.id,'dispatched',4,unit,firstOrder.version,{},true);
  assert.equal((await storedProduct(p.id)).stock_units,0);
  await warehouseService.changeOrderStatus(firstOrder.id,'cancelled',1,unit,firstOrder.version);
  assert.equal((await storedProduct(p.id)).stock_units,10);
  assert.equal((await storedTacho(a.id)).stock_ml,0);
  assert.equal((await storedTacho(b.id)).stock_ml,30000);
  assert.ok((await tasks.list(unit)).reservations.some(item=>item.orderId===nextOrder.id));
  const previous=await findTask('packaging',q.id,a.id);
  const version=(await storedProduct(q.id)).version;
  await catalog.save(unit,'presentation',{...productData(base,b,q.name,2),expectedVersion:version},1,q.id);
  const reassigned=await findTask('packaging',q.id,b.id);
  assert.equal(reassigned.id,previous.id);
  assert.equal(reassigned.availableQty,2000);
  assert.equal((await tasks.list(unit)).tachos.find(t=>t.tachoId===a.id).shortageQty,0);
});

test('envasado en dos tachos y mercadería comprada en unidades',async()=>{
  const base=await formula('Fórmula multiorigen');
  const a=await createTacho(base,'Origen A',10,8), b=await createTacho(base,'Origen B',10,7);
  const p=await createProduct(base,a,'Origen A 1 L',1), q=await createProduct(base,b,'Origen B 0,5 L','0,5');
  const other=await formula('Fórmula distinta');
  await assert.rejects(()=>createProduct(other,a,'Origen de otra fórmula',1),status(409));
  const before=await snapshot();
  await assert.rejects(()=>packageUnits(base,[[p,1],[q,1]],{loss:'0,1'}),status(400));
  await assert.rejects(()=>packageUnits(base,[[p,9],[q,1]]),status(409));
  assert.deepEqual(await snapshot(),before);
  await packageUnits(base,[[p,3],[q,2]],{loss:'0,1',lossTachoId:b.id});
  assert.equal((await storedTacho(a.id)).stock_ml,5000);
  assert.equal((await storedTacho(b.id)).stock_ml,5900);
  assert.equal((await storedProduct(p.id)).stock_units,3);
  assert.equal((await storedProduct(q.id)).stock_units,2);
  const purchased=await catalog.save(unit,'base',{name:'Comprado',mode:'purchased',unit:'L'},1);
  const movements=await rows('SELECT * FROM warehouse_tacho_movements');
  const stock=await catalog.save(unit,'presentation',{baseId:purchased.id,name:'Comprado 1 L',volume:1,packUnits:1,retailPrice:210,initialReceipt:7,createKey:key()},1);
  assert.equal(stock.stock_units,7);
  assert.equal(stock.retail_cents,21000);
  assert.equal(stock.tacho_id,null);
  assert.deepEqual(await rows('SELECT * FROM warehouse_tacho_movements'),movements);
});
