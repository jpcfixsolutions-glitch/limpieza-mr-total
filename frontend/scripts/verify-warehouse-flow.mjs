// Ejecutar desde frontend con Playwright instalado o PLAYWRIGHT_MODULE.
// El proxy, los tokens y la base sólo existen durante esta verificación.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {createServer} from 'vite';
import {seedWarehouseTestDatabase} from '../../backend/src/services/warehouseTestFixture.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const backend=createRequire(new URL('../../backend/package.json',import.meta.url));
const express=backend('express'), jwt=backend('jsonwebtoken');
const directory=await mkdtemp(join(tmpdir(),'warehouse-flow-'));
process.env.TURSO_DATABASE_URL='file:'+join(directory,'flow.db');
process.env.JWT_SECRET=crypto.randomUUID();
process.env.VITE_API_URL='/api';
const {client}=await import('../../backend/src/db/client.js');
const errors=[];
let server,vite,browser;

async function start(){
  await seedWarehouseTestDatabase(client);
  const {WarehouseCatalogService:catalog}=await import('../../backend/src/services/warehouseCatalog.service.js');
  const {WarehouseTachosService:tachos}=await import('../../backend/src/services/warehouseTachos.service.js');
  const unit={id:2,code:'WAREHOUSE'};
  const base=await catalog.save(unit,'base',{name:'Espuma',mode:'bulk',unit:'L',rawCost:5},1);
  const tacho=await tachos.save(unit,{baseId:base.id,name:'Tacho Azul',capacity:30,initial:0,idempotencyKey:crypto.randomUUID()},1);
  await catalog.save(unit,'presentation',{baseId:base.id,tachoId:tacho.id,name:'Espuma botella',volume:1,
    retailPrice:100,packUnits:1,costConfig:{},createKey:crypto.randomUUID()},1);
  const app=express();
  app.use(express.json());
  for(const name of ['warehouse','subscription']){
    app.use('/api/'+name,(await import('../../backend/src/routes/'+name+'.routes.js')).default);
  }
  await new Promise(resolve=>{server=app.listen(0,'127.0.0.1',resolve);});
  const target='http://127.0.0.1:'+server.address().port;
  vite=await createServer({server:{host:'127.0.0.1',port:0,proxy:{'/api':{target}}}});
  await vite.listen();
  browser=await chromium.launch({executablePath:process.env.KEYBOARD_BROWSER});
}

async function open(user){
  const page=await browser.newPage({viewport:{width:1480,height:1060}});
  page.on('dialog',d=>d.accept());
  page.on('pageerror',err=>errors.push(err.message));
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  await page.addInitScript(({user,token})=>{
    localStorage.setItem('user',JSON.stringify(user));
    localStorage.setItem('token',token);
    localStorage.setItem('businessUnit','WAREHOUSE');
  },{user,token:jwt.sign(user,process.env.JWT_SECRET)});
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port,{waitUntil:'domcontentloaded',timeout:60000});
  await page.getByText('Pedidos pendientes',{exact:true}).waitFor();
  return page;
}

const click=(page,name)=>page.getByRole('button',{name,exact:true}).first().click();
const list=page=>page.locator('section[aria-label="Listado de pedidos"][aria-busy="false"]');
const detail=(page,id)=>page.locator('#order-detail-'+id);
async function card(page,title,expected){
  const button=page.getByRole('button',{name:title});
  await button.locator('strong').filter({hasText:new RegExp('^'+expected.length+'$')}).waitFor();
  await button.click();
  await list(page).waitFor();
  const labels=await list(page).getByRole('button',{name:/^Pedido #/}).evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label')));
  const ids=labels.map(label=>Number(label.match(/#(\d+)/)[1])).sort();
  assert.deepEqual(ids,expected);
  console.log(title.source,ids);
}

async function create(page,products,newCustomer=false){
  await click(page,'Pedidos');
  await click(page,'Nuevo pedido');
  const dialog=page.getByRole('dialog');
  if(newCustomer){
    await click(dialog,'Nuevo cliente');
    await dialog.getByLabel('Nombre del cliente').fill('Prueba Operativa');
    await dialog.getByLabel('Número de contacto').fill('3510000000');
    await dialog.getByLabel('Dirección').fill('Calle de prueba 123');
    await click(dialog,'Guardar cliente');
  }else await dialog.getByLabel('Cliente registrado',{exact:true}).selectOption('2');
  for(const [product,quantity] of products){
    const input=dialog.getByPlaceholder('Nombre o código');
    await input.fill(product);
    await input.press('Enter');
    await dialog.getByLabel('Cantidad de '+product,{exact:true}).fill(String(quantity));
  }
  await dialog.getByLabel('Observaciones').fill('Prueba ficticia');
  const response=page.waitForResponse(r=>r.url().endsWith('/warehouse/orders')&&r.request().method()==='POST');
  await click(dialog,'Registrar pedido');
  const created=await response;
  assert.equal(created.status(),201);
  const order=await created.json();
  await dialog.waitFor({state:'hidden'});
  console.log('Alta',order.id,order.items.map(i=>i.id));
  return order;
}

async function confirm(page){
  const response=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().endsWith('/status'));
  await click(page.getByRole('dialog'),'Confirmar');
  const result=await response;
  assert.equal(result.status(),200);
  const order=await result.json();
  await page.getByRole('dialog').waitFor({state:'hidden'});
  await list(page).waitFor();
  console.log('Estado',order.id,order.version,order.status,order.items.map(i=>[i.id,i.status]));
  return order;
}
async function change(page,id,value,product){
  const label=product?'Estado de '+product:'Estado del pedido #'+id;
  await page.getByLabel(label,{exact:true}).selectOption(value);
  return confirm(page);
}
async function origin(page){
  await page.locator('summary').filter({hasText:'Origen y pedidos asociados'}).first().click();
  await click(page,'Pedido #1 · Ítem #1');
  await detail(page,1).getByText('Faltante: 2 u.',{exact:true}).waitFor();
}
async function record(page,kind){
  await click(page,'Registrar '+kind+' parcial / completo');
  await page.getByLabel('Cantidad realmente terminada').fill('2');
  await click(page,'Registrar cantidad real');
  await page.getByRole('dialog').waitFor({state:'hidden'});
}

try{
  await start();
  const admin=await open({id:1,role:'admin',name:'Admin'});
  const employee=await open({id:4,role:'EMPLEADO_GALPON',name:'Empleado'});
  await create(admin,[['Espuma botella',2]]);
  await client.execute("UPDATE warehouse_orders SET created_at='2020-03-01 12:34:00' WHERE id=1");
  await create(admin,[['Producto propio',21]]);
  await employee.reload();
  await employee.getByText('Faltan 1 u.',{exact:false}).waitFor();
  await origin(employee);
  await click(employee,'Producción');
  await origin(employee);
  await click(employee,'Producción');
  await record(employee,'elaboración');
  await record(employee,'envasado');
  await click(employee,'Inicio');
  await card(employee,/Pedidos pendientes/,[1,2]);
  await click(employee,/^Pedido #1 ·/);
  await detail(employee,1).getByText('Faltante: 0 u.',{exact:true}).waitFor();
  await change(employee,1,'ready');
  await click(admin,'Inicio');
  await card(admin,/Listos para salir/,[1]);
  for(const page of [admin,employee]){
    await click(page,'Reparto');
    await click(page,/^Pedido #1 ·/);
    await detail(page,1).getByText('Despachar pedido').waitFor();
  }
  await click(employee,'Despachar pedido');
  await confirm(employee);
  await click(admin,'Inicio');
  await card(admin,/Pedidos en reparto/,[1]);
  await click(employee,'Confirmar entrega');
  const delivered=await confirm(employee);
  assert.ok(delivered.deliveredAt);
  assert.equal((await client.execute('SELECT stock_units FROM warehouse_presentations WHERE id=1')).rows[0].stock_units,0);
  for(const page of [admin,employee]){
    await page.reload();
    await card(page,/entregados esta semana/i,[1]);
    await click(page,/^Pedido #1 ·/);
    await detail(page,1).getByText(/Entregado: /).waitFor();
  }
  const other=await create(employee,[['Producto directo',2],['Producto propio',1]],true);
  assert.equal(other.total,undefined);
  await click(admin,'Pedidos');
  await click(admin,/^Pedido #3 ·/);
  await detail(admin,3).getByText('Prueba Operativa',{exact:true}).waitFor();
  await change(admin,3,'ready','Producto directo');
  await click(employee,'Reparto');
  await click(employee,/^Pedido #3 ·/);
  await change(employee,3,'dispatched','Producto directo');
  const mixed=await change(employee,3,'delivered','Producto directo');
  assert.equal(mixed.status,'confirmed');
  await click(admin,'Producción');
  await click(admin,'Pedido #2 · Ítem #2');
  await click(admin,'Cancelar pedido');
  await confirm(admin);
  await click(employee,'Pedidos');
  await click(employee,/^Pedido #3 ·/);
  for(const state of ['ready','dispatched','delivered'])await change(employee,3,state,'Producto propio');
  await click(admin,'Inicio');
  await card(admin,/entregados esta semana/i,[1,3]);
  assert.deepEqual(errors,[]);
}finally{
  await browser?.close();
  await vite?.close();
  if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});
  client.close();
  // En Windows, libSQL puede retener el archivo hasta la próxima recolección.
  global.gc?.();
  await new Promise(resolve=>setImmediate(resolve));
  await rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200});
}
