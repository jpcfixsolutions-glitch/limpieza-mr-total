// Browser regression against real controls and application components; no database.
// Use PLAYWRIGHT_MODULE / KEYBOARD_BROWSER to reuse installed browser tooling.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer,transformWithEsbuild} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve(process.env.KEYBOARD_CHECK_OUTPUT||'tmp/form-keyboard');
const fixture=`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module">
import React from '/node_modules/.vite/deps/react.js';
import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
const {useState}=React;const {createRoot}=ReactDOM;
import {Input,Form} from '/src/app/components/FormControls.jsx';
import {ModalShell,FormKeyboardRoot} from '/src/app/components/ModalShell.jsx';
import {OpenCajaModal} from '/src/app/components/OpenCajaModal.jsx';
import {PaymentModal} from '/src/app/components/PaymentModal.jsx';
import {CustomerPickerModal} from '/src/app/components/CustomerPickerModal.jsx';
import {InventarioView} from '/src/app/components/InventarioView.jsx';
import {CuentasCorrientesView} from '/src/app/components/CuentasCorrientesView.jsx';
import {PromotionModal} from '/src/app/components/PromotionModal.jsx';
import {WarehouseProductionBoard} from '/src/app/components/WarehouseProductionBoard.jsx';
import {CatalogOperationModal} from '/src/app/components/WarehouseCatalogForms.jsx';
import {CatalogEditor} from '/src/app/components/WarehouseCatalogForms.jsx';
import {DailyExpenseModal} from '/src/app/components/DailyExpenseModal.jsx';
import {NewOrderModal} from '/src/app/components/WarehouseOrdersView.jsx';
import api from '/src/services/api.js';
import '/src/styles/index.css';
window.results=[];window.calls=[];window.hold=false;window.fail=false;
const products=[{id:1,name:'Vaso azul',codbarra:'111',stock:20,price:150,cost:50,minStock:0,unitsPerPack:1,isAvailable:true,icon:'package'},{id:2,name:'Vaso rojo',codbarra:'222',stock:20,price:150,cost:50,minStock:0,unitsPerPack:1,isAvailable:true,icon:'package'}];
const catalog={bases:[{id:1,name:'Lavandina',variety:'',unit:'L',mode:'bulk',stock_qty:20000,version:0,active:true}],presentations:[{id:1,base_id:1,name:'Lavandina 1 L',stock_units:4,quantity_per_unit:1000,version:0,active:true}],supplies:[],categories:[]};
const customers=[{id:1,name:'Ana',lastName:'Gomez',document:'123',debt:20},{id:2,name:'Ana',lastName:'Perez',document:'456',debt:30}];
api.defaults.adapter=async config=>{
 const write=config.method!=='get';if(write){window.calls.push({url:config.url,body:JSON.parse(config.data||'{}')});if(window.hold)await new Promise(r=>window.release=r);if(window.fail)throw {response:{data:{message:'Fallo simulado'}}};}
 let data=[];if(config.url==='/products')data=write?{...products[0],...JSON.parse(config.data),id:3}:products;
 if(config.url==='/customers')data=write?{...JSON.parse(config.data),id:3,debt:0}:customers;
 if(config.url==='/payment-methods')data=[{id:1,name:'Efectivo',surcharge:0}];
 if(config.url==='/warehouse/catalog')data=catalog;
 if(config.url==='/warehouse/catalog/operations')data={balances:{stock:[],bulk:[]}};
 if(config.url==='/warehouse/production-preview')data={items:[],production:{items:[]}};
 if(config.url.includes('/cost-preview'))data={};
 return {data,status:200,statusText:'OK',headers:{},config};
};
function App(){const [mode,setMode]=useState(''),[nested,setNested]=useState(false),[values,setValues]=useState({draft:0,saved:0,existing:150.25,decimal:'',name:'',search:'',notes:''});
 const change=key=>e=>setValues(v=>({...v,[key]:e.target.value}));
 const close=()=>setMode('');const finish=async value=>{window.results.push(value);if(window.hold)await new Promise(r=>window.release=r);if(window.fail)throw new Error('Fallo simulado');close();};
 return <FormKeyboardRoot><nav>{['controls','destructive','cash','payment','picker','inventory','accounts','promotion','production','packaging','order','expense','cost','pricelevels'].map(x=><button id={'open-'+x} key={x} onClick={()=>setMode(x)}>{x}</button>)}</nav>
 <Form onSubmit={()=>window.results.push('background')}><Input aria-label="Fondo"/><button type="submit">Guardar fondo</button></Form>
 {['controls','destructive'].includes(mode)&&<ModalShell onClose={close} aria-label="Controles" className="fixed inset-0 z-50 flex justify-center items-center bg-black/50 p-4"><div className="bg-white p-5 max-w-lg w-full"><h1>Controles</h1><Form destructive={mode==='destructive'} onSubmit={async()=>{await finish({...values});}}><label>Nombre<Input autoFocus required aria-label="Nombre" value={values.name} onChange={change('name')}/></label><label>Cero inicial<Input type="number" emptyZero aria-label="Inicial" value={values.draft} onChange={change('draft')} step="0.01" min="0"/></label><label>Cero guardado<Input type="number" aria-label="Guardado" value={values.saved} onChange={change('saved')}/></label><Input type="number" aria-label="Existente" value={values.existing} onChange={change('existing')} step="0.01"/><Input aria-label="Decimal" required type="number" min="0" step="0.001" value={values.decimal} onChange={change('decimal')}/><Input type="search" aria-label="Búsqueda" value={values.search} onChange={change('search')}/><textarea aria-label="Notas" value={values.notes} onChange={change('notes')}/><button type="button" onClick={()=>setNested(true)}>Abrir secundaria</button><button type="submit">Guardar controles</button></Form><button onClick={close}>Cerrar controles</button>
 {nested&&<ModalShell onClose={()=>setNested(false)} aria-label="Secundaria" className="fixed inset-0 z-[70] bg-black/50 p-6 flex items-center justify-center"><div className="bg-white p-4"><Form onSubmit={()=>{window.results.push('secondary');setNested(false);}}><Input aria-label="Segundo nombre"/><button type="submit">Guardar secundaria</button></Form></div></ModalShell>}</div></ModalShell>}
 {mode==='cash'&&<OpenCajaModal isOpen onClose={close} onConfirm={finish}/>}
 {mode==='payment'&&<PaymentModal total={100} paymentMethods={[{id:1,name:'Efectivo',surcharge:0}]} onClose={close} onConfirm={finish}/>}
 {mode==='picker'&&<CustomerPickerModal onClose={close} onSelect={x=>finish({customerId:x.id})}/>}
 {mode==='inventory'&&<InventarioView/>}{mode==='accounts'&&<CuentasCorrientesView/>}
 {mode==='promotion'&&<PromotionModal products={products} onClose={close} onCreated={x=>window.results.push(x)}/>}
 {mode==='production'&&<WarehouseProductionBoard employee={false} onRefresh={()=>window.results.push('refreshed')} data={{summary:{},tasks:[]}}/>}
 {mode==='packaging'&&<CatalogOperationModal data={catalog} initial={{kind:'packaging',baseId:1,presentationId:1,units:4}} employee onClose={close} onSaved={close}/>}
 {mode==='order'&&<NewOrderModal data={{customers,products}} onClose={close} onSaved={close} onCustomerCreated={()=>{}}/>}
 {mode==='expense'&&<DailyExpenseModal onClose={close} onSubmit={finish}/>}
 {mode==='cost'&&<CatalogEditor entity="base" data={catalog} onClose={close} onSaved={close}/>}
 {mode==='pricelevels'&&<CatalogEditor entity="presentation" record={{id:1,name:'Presentación',base_id:1,volume:1,pack_units:8,min_units:0,retail_cents:1000,target_bps:0,active:true,version:0,price_levels:[{name:'Mayorista',minQuantity:2,kind:'units',priceCents:0,targetBps:0,active:true}]}} data={catalog} onClose={close} onSaved={close}/>}
 </FormKeyboardRoot>;
}
createRoot(document.getElementById('root')).render(<App/>);
</script></html>`;
const script=fixture.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const transformed=fixture.replace(script,(await transformWithEsbuild(script,'keyboard-fixture.jsx',{loader:'jsx',jsx:'transform'})).code);
const server=await createServer({server:{port:0,host:'127.0.0.1'},plugins:[{name:'keyboard-fixture',configureServer(vite){vite.middlewares.use('/__keyboard',async(req,res,next)=>{try{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(await vite.transformIndexHtml(req.originalUrl,transformed));}catch(error){next(error);}});}}]});
let browser;const passed=[],errors=[];
try{
 await mkdir(output,{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.KEYBOARD_BROWSER});
 const page=await browser.newPage({viewport:{width:1280,height:900}});page.on('pageerror',e=>{errors.push(e.message);console.error('Browser: '+e.message);});
 const url='http://127.0.0.1:'+server.httpServer.address().port+'/__keyboard';
 const open=async mode=>{await page.goto(url);await page.locator('#open-'+mode).click();};
 const check=async(label,fn)=>{await fn();passed.push(label);console.log('OK '+label);};
 const result=()=>page.evaluate(()=>window.results);
 await check('cero inicial, valor guardado, cero intencional, decimales y abandono',async()=>{
  await open('controls');const initial=page.getByLabel('Inicial');await initial.focus();assert.equal(await initial.inputValue(),'');await page.getByLabel('Nombre',{exact:true}).focus();assert.equal(await initial.inputValue(),'0');await initial.fill('0');await page.getByLabel('Nombre',{exact:true}).focus();await initial.focus();assert.equal(await initial.inputValue(),'0');await page.getByLabel('Guardado').focus();assert.equal(await page.getByLabel('Guardado').inputValue(),'0');await page.getByLabel('Existente').focus();assert.equal(await page.getByLabel('Existente').inputValue(),'150.25');await page.getByLabel('Decimal').fill('0.125');assert.equal(await page.getByLabel('Decimal').inputValue(),'0.125');
 });
 await check('rueda, flechas, spinners y teclado móvil',async()=>{
  const input=page.getByLabel('Existente');await input.focus();await input.press('ArrowUp');await input.press('ArrowDown');await input.hover();await page.mouse.wheel(0,-120);assert.equal(await input.inputValue(),'150.25');assert.equal(await input.evaluate(n=>getComputedStyle(n).appearance),'textfield');assert.equal(await page.getByLabel('Decimal').getAttribute('inputmode'),'decimal');
 });
 await check('validación requerida, búsqueda y multilínea no envían',async()=>{
  await page.getByLabel('Nombre',{exact:true}).fill('');await page.getByLabel('Decimal').press('Enter');assert.equal((await result()).length,0);await page.getByLabel('Búsqueda').fill('vaso');await page.getByLabel('Búsqueda').press('Enter');assert.equal((await result()).length,0);await page.getByLabel('Notas').fill('uno');await page.getByLabel('Notas').press('Enter');await page.getByLabel('Notas').press('a');assert.match(await page.getByLabel('Notas').inputValue(),/\n/);assert.equal((await result()).length,0);
 });
 await check('Tab, Shift+Tab y foco aislado de modal superpuesta',async()=>{
  await page.getByRole('button',{name:'Abrir secundaria'}).click();await page.getByLabel('Segundo nombre').waitFor();await page.getByRole('button',{name:'Guardar secundaria'}).focus();await page.keyboard.press('Tab');assert.equal(await page.getByLabel('Segundo nombre').evaluate(n=>n===document.activeElement),true);await page.keyboard.press('Shift+Tab');assert.equal(await page.getByRole('button',{name:'Guardar secundaria'}).evaluate(n=>n===document.activeElement),true);await page.getByLabel('Segundo nombre').press('Enter');assert.deepEqual(await result(),['secondary']);await page.getByLabel('Fondo').evaluate(n=>n.focus());assert.equal(await page.getByLabel('Fondo').evaluate(n=>n===document.activeElement),false);
 });
 await check('Enter repetido y clic simultáneo producen una sola operación',async()=>{
  await open('controls');await page.getByLabel('Nombre',{exact:true}).fill('Prueba');await page.getByLabel('Decimal').fill('1.25');await page.evaluate(()=>window.hold=true);await page.getByLabel('Decimal').focus();await page.keyboard.down('Enter');await page.keyboard.down('Enter');await page.keyboard.up('Enter');await page.waitForFunction(()=>window.results.length===1);assert.equal(await page.getByRole('button',{name:'Guardar controles'}).isDisabled(),true);await page.getByRole('button',{name:'Guardar controles'}).evaluate(n=>n.click());assert.equal((await result()).length,1);await page.evaluate(()=>window.release());await page.getByRole('dialog').waitFor({state:'detached'});assert.equal(await page.locator('#open-controls').evaluate(n=>n===document.activeElement),true);
 });
 await check('Escape con cambios permite conservar; sin cambios cierra',async()=>{
  await open('controls');await page.getByLabel('Nombre',{exact:true}).fill('Cambio');page.once('dialog',d=>d.dismiss());await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').count(),1);page.once('dialog',d=>d.accept());await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});await open('controls');await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'detached'});
 });
 await check('Enter en campo no ejecuta acción destructiva',async()=>{
  await open('destructive');await page.getByLabel('Nombre',{exact:true}).fill('Prueba');await page.getByLabel('Decimal').fill('1');await page.getByLabel('Decimal').press('Enter');assert.equal((await result()).length,0);
 });
 await check('apertura real de caja: cero inicial y Enter',async()=>{
  await open('cash');const input=page.getByRole('spinbutton');assert.equal(await input.inputValue(),'');await input.fill('150.25');await input.press('Enter');await page.waitForFunction(()=>window.results.length===1);assert.equal((await result())[0],150.25);
 });
 await check('producto real: alta por Enter y cantidades sin cero impuesto',async()=>{
  await open('inventory');await page.getByRole('button',{name:/Nuevo Producto/i}).click();const modal=page.getByRole('dialog');await modal.locator('input').first().fill('Producto teclado');const costs=modal.locator('input[inputmode="decimal"]');await costs.first().focus();assert.equal(await costs.first().inputValue(),'');await costs.first().fill('10.25');await costs.nth(1).fill('20.5');await costs.nth(1).press('Enter');await page.waitForFunction(()=>window.calls.some(c=>c.url==='/products'));assert.equal((await page.evaluate(()=>window.calls.filter(c=>c.url==='/products'))).length,1);await modal.waitFor({state:'detached'});
 });
 await check('cliente real: Enter registra sin imprimir ni cerrar por error',async()=>{
  await open('accounts');await page.getByRole('button',{name:/Nuevo Cliente/i}).click();await page.getByRole('dialog').getByLabel('Nombre del cliente').fill('Cliente teclado');await page.getByRole('dialog').getByLabel('Nombre del cliente').press('Enter');await page.waitForFunction(()=>window.calls.some(c=>c.url==='/customers'));assert.equal(await page.getByRole('dialog').count(),0);
 });
 await check('cobro real: descuento usa Enter sin confirmar venta',async()=>{
  await open('payment');const numbers=page.getByRole('spinbutton');await numbers.first().fill('10');await numbers.first().press('Enter');assert.equal((await result()).length,0);await numbers.last().fill('90');await numbers.last().press('Enter');await page.waitForFunction(()=>window.results.length===1);
 });
 await check('autocompletado: varias coincidencias no agregan; flecha+Enter selecciona',async()=>{
  await open('promotion');const search=page.getByRole('combobox');await search.fill('Vaso');await search.press('Enter');assert.equal(await page.getByLabel('Cantidad',{exact:true}).count(),0);await search.press('ArrowDown');await search.press('Enter');assert.equal(await page.getByLabel('Cantidad',{exact:true}).count(),1);assert.equal(await page.getByRole('dialog').count(),1);
 });
 await check('cliente superpuesto: Enter selecciona opción activa',async()=>{
  await open('picker');const search=page.getByRole('combobox');await search.fill('Ana');await search.press('Enter');assert.equal((await result()).length,0);await search.press('ArrowDown');await search.press('Enter');await page.waitForFunction(()=>window.results.length===1);assert.equal((await result())[0].customerId,1);
 });
 await check('selector real dentro del cobro mantiene el foco y no confirma la venta',async()=>{
  await open('payment');await page.getByRole('button',{name:'Cargar a cuenta corriente',exact:true}).click();await page.getByRole('button',{name:'Buscar cliente por DNI',exact:true}).click();const search=page.locator('input[role="combobox"]');await search.fill('Ana');await search.press('ArrowDown');await search.press('Enter');assert.equal(await page.getByRole('dialog').count(),1);assert.equal((await result()).length,0);assert.equal(await page.getByRole('button',{name:'Cambiar',exact:true}).count(),1);
 });
 await check('escaneo exacto conserva la selección rápida',async()=>{
  await open('promotion');await page.getByRole('combobox').fill('222');await page.getByRole('combobox').press('Enter');assert.equal(await page.getByLabel('Cantidad',{exact:true}).count(),1);assert.match(await page.getByRole('dialog').innerText(),/Vaso rojo/);assert.equal((await page.evaluate(()=>window.calls)).length,0);
 });
 await check('fallo de guardado conserva modal y borrador; reintento explícito funciona',async()=>{
  await open('production');await page.getByRole('button',{name:'Nueva producción'}).click();await page.getByLabel('Producto base').selectOption('1');const quantity=page.getByLabel('Cantidad solicitada (L o unidad base)');await quantity.fill('60.5');await page.evaluate(()=>window.fail=true);await quantity.press('Enter');await page.getByRole('alert').filter({hasText:'Fallo simulado'}).waitFor();assert.equal(await page.getByRole('dialog').count(),1);assert.equal(await quantity.inputValue(),'60.5');assert.equal((await page.evaluate(()=>window.calls)).length,1);await page.evaluate(()=>window.fail=false);await quantity.press('Enter');await page.getByRole('dialog').waitFor({state:'detached'});assert.equal((await page.evaluate(()=>window.calls)).length,2);
 });
 await check('producción manual real: validación y envío por Enter',async()=>{
  await open('production');await page.getByRole('button',{name:'Nueva producción'}).click();await page.getByLabel('Producto base').selectOption('1');const qty=page.getByLabel('Cantidad solicitada (L o unidad base)');await qty.fill('100.5');await qty.press('Enter');await page.waitForFunction(()=>window.calls.some(c=>c.url==='/warehouse/production/tasks'));assert.equal(await page.getByRole('dialog').count(),0);
 });
 await check('pedido real: buscador no envía ni elige entre coincidencias; selección y Enter guardan',async()=>{
  await open('order');await page.getByLabel('Cliente registrado').selectOption('1');const search=page.locator('input[role="combobox"]');await search.fill('Vaso');await search.press('Enter');assert.equal(await page.getByRole('button',{name:'Registrar pedido',exact:true}).isDisabled(),true);await search.press('ArrowDown');await search.press('Enter');const quantity=page.getByLabel('Cantidad de Vaso azul',{exact:true});await quantity.fill('2');await quantity.press('Enter');await page.waitForFunction(()=>window.calls.some(c=>c.url==='/warehouse/orders'));const order=(await page.evaluate(()=>window.calls)).find(c=>c.url==='/warehouse/orders');assert.equal(order.body.items[0].quantity,2);assert.equal(await page.getByRole('dialog').count(),0);
 });
 await check('envasado real del empleado: decimales y Enter sin campos financieros',async()=>{
  await open('packaging');await page.getByLabel('Motivo / observaciones').fill('Envasado teclado');await page.getByLabel('Motivo / observaciones').press('Enter');await page.waitForFunction(()=>window.calls.some(c=>c.url==='/warehouse/catalog/operations'));const calls=await page.evaluate(()=>window.calls);assert.equal(calls[0].body.lines[0].units,4);assert.equal('batchCost' in calls[0].body,false);
 });
 await check('gasto real del Local conserva importe decimal y validación',async()=>{
  await open('expense');const fields=page.getByRole('dialog').locator('input');await fields.first().fill('Gasto teclado');const amount=page.locator('input[inputmode="decimal"]');await amount.fill('125.75');await amount.press('Enter');await page.waitForFunction(()=>window.results.length===1);assert.equal((await result())[0].amount,125.75);
 });
 await check('costos reales del catálogo: cero nuevo y envío decimal por Enter',async()=>{
  await open('cost');await page.getByLabel('Nombre',{exact:true}).fill('Base teclado');const minimum=page.getByLabel('Stock mínimo',{exact:true});await minimum.focus();assert.equal(await minimum.inputValue(),'');await minimum.fill('5.25');const cost=page.getByLabel('Materia prima por litro / unidad ($)',{exact:true});await cost.fill('100.25');await cost.press('Enter');await page.waitForFunction(()=>window.calls.some(c=>c.url==='/warehouse/catalog/base'));const payload=(await page.evaluate(()=>window.calls)).find(c=>c.url==='/warehouse/catalog/base').body;assert.equal(Number(payload.rawCost),100.25);assert.equal(Number(payload.minStock),5.25);
 });
 await check('nivel nuevo dentro de edición diferencia cero inicial de cero guardado',async()=>{
  await open('pricelevels');const targets=page.getByLabel('Rentabilidad objetivo (%)',{exact:true});await targets.first().focus();assert.equal(await targets.first().inputValue(),'0');await page.getByRole('button',{name:'Agregar nivel',exact:true}).click();await targets.last().focus();assert.equal(await targets.last().inputValue(),'');await targets.last().fill('0');await targets.first().focus();await targets.last().focus();assert.equal(await targets.last().inputValue(),'0');
 });
 await check('móvil 390px: formulario operativo sin desbordamiento',async()=>{
  await page.setViewportSize({width:390,height:844});await open('production');await page.getByRole('button',{name:'Nueva producción'}).click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.getByLabel('Cantidad solicitada (L o unidad base)').fill('60.125');assert.equal(await page.getByLabel('Cantidad solicitada (L o unidad base)').getAttribute('inputmode'),'decimal');await page.screenshot({path:resolve(output,'mobile-production.png'),fullPage:true});
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'results.json'),JSON.stringify({passed,errors,browser:await browser.version()},null,2));console.log(passed.length+' verificaciones de navegador aprobadas.');
}finally{await browser?.close();await server.close();}
