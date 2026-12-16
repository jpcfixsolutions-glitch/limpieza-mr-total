import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import express from 'express';
import {seedWarehouseTestDatabase} from './warehouseTestFixture.mjs';

const directory = await mkdtemp(path.join(tmpdir(),'mrtotal-warehouse-browser-'));
process.env.TURSO_DATABASE_URL = `file:${path.join(directory,'integration.db')}`;
process.env.JWT_SECRET = 'integration-secret';
const {client} = await import('../db/client.js');
const {WarehouseService} = await import('./warehouse.service.js');
const warehouse = {id:2,code:'WAREHOUSE',name:'Galpón'};
await seedWarehouseTestDatabase(client);
const bcrypt=(await import('bcryptjs')).default;await client.execute({sql:'UPDATE users SET password=? WHERE id IN (1,3,4)',args:[await bcrypt.hash('demo-only',10)]});
for(const file of ['localExpenseStatesMigration','localPartialPaymentsMigration']){const m=(await import('../db/'+file+'.js'))[file];await client.batch(m.statements,'write');}
const {WarehouseCatalogService:catalog}=await import('./warehouseCatalog.service.js');
const base=await catalog.save(warehouse,'base',{name:'Lavandina de prueba',category:'Lavandinas',unit:'L',mode:'bulk',rawCost:800},1);
await catalog.operate(warehouse,{kind:'production',baseId:base.id,quantity:4,reason:'Saldo sintético de prueba',expectedVersion:0,idempotencyKey:'seed-bulk'},1);
const supply=await catalog.save(warehouse,'supply',{name:'Botella 1 L de prueba',kind:'container',capacity:1,cost:100},1);
const demoPresentation=await catalog.save(warehouse,'presentation',{name:'Lavandina 1 L de prueba',baseId:base.id,volume:1,packUnits:8,code:'PRUEBA',retailPrice:1200,costConfig:{raw:{mode:'volume'},container:{supplyId:supply.id,quantity:1},label:{amountCents:1000},wrap:{amountCents:0},labor:{amountCents:5000}},targetBps:3000,priceLevels:[{name:'Mayorista de prueba',kind:'units',minQuantity:8,priceCents:100000,targetBps:0,active:true}]},1);
await catalog.operate(warehouse,{kind:'receipt',presentationId:demoPresentation.id,units:4,reason:'Saldo sintético envasado',expectedVersion:0,idempotencyKey:'seed-units'},1);
await WarehouseService.createOrder({customerId:2,status:'confirmed',items:[{productId:'presentation:'+demoPresentation.id,packs:2,looseUnits:0}]},1,warehouse);
await catalog.save(warehouse,'base',{name:'Detergente de prueba',category:'Detergentes',unit:'L',mode:'bulk'},1);
const app=express();app.use(express.json());app.use((await import('cors')).default());
for(const [url,file] of [['auth','auth'],['warehouse','warehouse'],['mario','mario'],['customers','customer'],['business-units','businessUnit'],['payment-methods','paymentMethod'],['subscription','subscription'],['cash-register','cashRegister'],['products','product'],['fixed-expenses','fixedExpense'],['daily-expenses','dailyExpense'],['stats','stats'],['product-extractions','productExtraction'],['categories','category'],['promotions','promotion'],['transactions','transaction']])app.use('/api/'+url,(await import('../routes/'+file+'.routes.js')).default);
app.use(express.static(path.resolve('../frontend/dist')));const server=app.listen(Number(process.env.WAREHOUSE_PREVIEW_PORT??3102),'127.0.0.1',()=>console.log('Prueba temporal http://127.0.0.1:'+server.address().port));
async function close() {
  await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  client.close();
  try {
    await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  } finally {
    if(process.connected)process.disconnect();
  }
}
process.on('SIGINT',close);
process.on('SIGTERM',close);
process.on('message',message=>{if(message==='close')void close();});
