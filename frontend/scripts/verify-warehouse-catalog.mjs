import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer,transformWithEsbuild} from 'vite';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
// Fixture del catálogo transcrito: stock cero y costos pendientes. No requiere respaldos privados.
const admin=JSON.parse(await readFile(process.env.CATALOG_ADMIN_PREVIEW||new URL('./fixtures/warehouse-catalog.json',import.meta.url),'utf8'));
const pick=(row,keys)=>Object.fromEntries(keys.split(' ').filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
const operationalCatalog=data=>({bases:data.bases.map(b=>pick(b,'id name category variety unit mode stock_qty min_qty active version packaged_qty total_qty reserved_qty available_qty')),supplies:[],presentations:data.presentations.map(p=>pick(p,'id base_id name code barcode category variety baseName unit mode family catalogOrder capacityPending bulkLinkPending initialStockPending quantity_per_unit pack_units stock_units min_units active version volume equivalent reserved_units available_units pending_units')),categories:data.categories});
const employee=process.env.CATALOG_EMPLOYEE_PREVIEW?JSON.parse(await readFile(process.env.CATALOG_EMPLOYEE_PREVIEW,'utf8')):operationalCatalog(admin);
const output=resolve(process.env.CATALOG_CHECK_OUTPUT||'tmp/stock-simple');
const jsx=`
import React from '/node_modules/.vite/deps/react.js';
import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
import {WarehouseSettingsView} from '/src/app/components/WarehouseSettingsView.jsx';
import {WarehouseCatalogView} from '/src/app/components/WarehouseCatalogView.jsx';
import {FormKeyboardRoot} from '/src/app/components/ModalShell.jsx';
import api from '/src/services/api.js';
import '/src/styles/index.css';
const params=new URLSearchParams(location.search),isEmployee=params.get('profile')==='employee';
const data=await(await fetch('/__phase5-data?'+params)).json();window.writes=[];window.reads=[];
api.defaults.adapter=async config=>{
 let response=data;
 if(config.method==='get')window.reads.push(config.url);
 if(config.url==='/warehouse/settings')response={methods:[],expenses:[],monthlyEstimateCents:0};
 if(config.url.startsWith('/warehouse/stock-options'))response={categories:[],containerTypes:[]};
 if(['/warehouse/liquids','/warehouse/legacy-stock'].includes(config.url))response=[];
 if(config.url==='/warehouse/operations')response={products:[],orders:[],counts:{},production:{items:[]}};
 if(config.url==='/warehouse/catalog/import/reference')response={source:'isolated-reference',rows:[]};
 if(config.url==='/warehouse/catalog/operations'&&config.method==='get')response={rows:[{id:1,operation:'receipt',occurred_at:'2026-12-06 12:00:00',reason:'Ingreso físico comprobado',snapshot_json:JSON.stringify({changes:[{entity:'presentation',id:(data.presentations.find(p=>p.catalogOrder===1)||data.presentations[0]).id,before:0,after:5}]})}],page:1};
 if(config.url==='/warehouse/catalog/cost-preview')response={unitCents:null,packCents:null,components:{},pending:['raw','container','label','wrap','labor'],suggestedCents:null};
 else if(config.method!=='get'){
  const body=JSON.parse(config.data);window.writes.push(body);
  if(config.url==='/warehouse/catalog/base'){const base={...body,id:999,variety:body.variety||'',stock_qty:0,active:1,version:0,raw_cost_cents:null};response=base;}
  if(config.url==='/warehouse/catalog/presentation'){const base=data.bases.find(b=>b.id===Number(body.baseId))||{name:'Nuevo',category:'Envasados',unit:'L'};const p={id:1000,base_id:Number(body.baseId),name:body.name,category:base.category,unit:base.unit,mode:base.mode||'bulk',pack_units:Number(body.packUnits),stock_units:0,quantity_per_unit:Number(body.volume)*1000,volume:Number(body.volume),active:1,version:0,code:'',cost:{unitCents:null},price_levels:[],referenceWarnings:[]};response={...p,affectedPresentations:[p]};}
  if(config.url==='/warehouse/catalog/operations'){
   const presentation=body.presentationId?data.presentations.find(p=>p.id===Number(body.presentationId)):null,base=presentation?data.bases.find(b=>b.id===presentation.base_id):data.bases.find(b=>b.id===Number(body.baseId));
   const before=presentation?presentation.stock_units:base.stock_qty,after=presentation?Number(body.units):Math.round(Number(body.quantity)*(base.unit==='L'?1000:1));
   response={changes:[{entity:presentation?'presentation':'base',id:presentation?.id||base.id,before,after,version:(presentation?.version||base.version)+1}],balances:{stock:[],bulk:[]}};
  }
 }
 return {data:structuredClone(response),status:200,statusText:'OK',headers:{},config};
};
ReactDOM.createRoot(document.getElementById('root')).render(<FormKeyboardRoot>{params.get('view')==='settings'?<WarehouseSettingsView/>:<WarehouseCatalogView employee={isEmployee}/>} </FormKeyboardRoot>);
`;
const code=(await transformWithEsbuild(jsx,'catalog-fixture.jsx',{loader:'jsx',jsx:'transform'})).code;
const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module">'+code+'</script></body></html>';
const server=await createServer({server:{port:0,host:'127.0.0.1'},plugins:[{name:'phase5-catalog',configureServer(vite){
 vite.middlewares.use('/__phase5-data',(req,res)=>{const query=new URL(req.url,'http://localhost').searchParams,data=structuredClone(query.get('profile')==='employee'?employee:admin);if(query.get('scenario')==='shared'){const base=data.bases.find(b=>b.name==='Lavandina');base.mode='bulk';base.stock_qty=150000;for(const p of data.presentations.filter(p=>p.base_id===base.id)){p.mode='bulk';p.bulkLinkPending=false;}}if(query.get('scenario')==='future'){data.categories.push('Otra');data.presentations.push({...data.presentations[0],id:9999,name:'Producto futuro',category:'Otra',catalogOrder:100});}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));});
 vite.middlewares.use('/__phase5',async(req,res,next)=>{try{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(await vite.transformIndexHtml(req.originalUrl,html));}catch(e){next(e);}});
}}]});
let browser;const passed=[],errors=[];
try{
 await mkdir(output,{recursive:true});await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.KEYBOARD_BROWSER});const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 const open=async(profile,scenario='',view='')=>{await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/__phase5?profile='+profile+'&scenario='+scenario+'&view='+view);if(view==='settings')await page.getByRole('heading',{name:'Configuración',exact:true}).waitFor();else await page.locator('tbody tr:has(td)').first().waitFor();};
 const check=async(name,fn)=>{await fn();passed.push(name);console.log('OK '+name);};
 await check('administrador: 54 filas, 21 familias, ocho columnas y orden fotográfico',async()=>{
  await open('admin');assert.equal(await page.locator('tbody tr:has(td)').count(),54);assert.equal(await page.locator('th[scope="rowgroup"]').count(),21);assert.equal(await page.locator('thead th').count(),8);assert.match(await page.locator('tbody tr:has(td)').first().innerText(),/LAVANDINA x 1 lt/);assert.match(await page.locator('tbody tr:has(td)').last().innerText(),/REGULADOR DE PH/);assert.equal(await page.locator('select').count(),0);assert.equal(await page.getByRole('navigation',{name:'Categorías de productos'}).getByRole('button',{name:'Envasados',exact:true}).count(),1);await page.screenshot({path:resolve(output,'admin.png')});
 });
 await check('buscador por descripción y código conserva coincidencias diferentes',async()=>{
  const input=page.getByPlaceholder('Buscar producto por nombre o código...');await input.fill('7797999000502');await input.press('Enter');assert.equal(await page.locator('tbody tr:has(td)').count(),5);await input.fill('JABÓN');assert.equal(await page.locator('tbody tr:has(td)').count(),3);await input.fill('');assert.equal(await page.locator('tbody tr:has(td)').count(),54);
 });
 await check('modal de costo conserva los cinco componentes y envases centralizados',async()=>{
  await page.locator('tbody tr:has(td)').first().getByRole('button',{name:'Sin configurar',exact:true}).click();const dialog=page.getByRole('dialog');for(const label of ['Materia prima','Envase','Etiqueta','Envoltorio','Mano de obra'])assert.ok((await dialog.innerText()).includes(label));assert.ok((await dialog.innerText()).includes('Componente centralizado'));await page.screenshot({path:resolve(output,'cost-modal.png')});await page.keyboard.press('Escape');
 });
 await check('capacidades ambiguas quedan sin configurar y no se muestran como medio litro',async()=>{
  await page.getByPlaceholder('Buscar producto por nombre o código...').fill('BASE');const rows=page.locator('tbody tr:has(td)');assert.equal(await rows.count(),2);for(const row of await rows.all()){assert.match(await row.innerText(),/Capacidad sin confirmar/);assert.ok(!(await row.innerText()).includes('0,5 L'));}
 });
 await check('editar costo pendiente no obliga a inventar una capacidad',async()=>{
  await page.locator('tbody tr:has(td)').first().getByRole('button',{name:'Editar',exact:true}).click();const dialog=page.getByRole('dialog');assert.match(await dialog.innerText(),/envase comercial y no un litro/);assert.equal(await dialog.getByLabel('Contenido por unidad (L o unidades base)',{exact:true}).inputValue(),'1');await page.keyboard.press('Escape');
 });
 await check('empleado: mismo catálogo y familias sin columnas ni datos económicos',async()=>{
  await open('employee');assert.equal(await page.locator('tbody tr:has(td)').count(),54);assert.equal(await page.locator('th[scope="rowgroup"]').count(),21);assert.equal(await page.locator('thead th').count(),5);assert.ok(!/Precio|Costo|Rentabilidad|Estadísticas/.test(await page.locator('main').innerText()));await page.screenshot({path:resolve(output,'employee.png')});
 });
 await check('empleado ajusta unidades desde detalle y Enter conserva el progreso sin precios',async()=>{
  await page.locator('tbody tr:has(td)').first().getByRole('button',{name:'Detalle',exact:true}).click();await page.getByRole('button',{name:'Ajustar envasadas',exact:true}).click();await page.getByLabel('Stock final en unidades',{exact:true}).fill('7');await page.getByLabel('Motivo / observaciones').fill('Comprobación aislada de interfaz');await page.getByLabel('Motivo / observaciones').press('Enter');await page.waitForFunction(()=>window.writes.length===1);assert.equal(await page.getByRole('dialog').count(),1);assert.match(await page.getByRole('dialog').innerText(),/7 u\./);const write=(await page.evaluate(()=>window.writes))[0];assert.equal(write.units,'7');assert.equal('batchCost' in write,false);
 });
 await check('granel compartido: tres filas, un saldo, una actualización y total sin duplicación',async()=>{
  await open('employee','shared');assert.equal(await page.getByRole('button',{name:'150 L',exact:true}).count(),3);assert.ok(!(await page.locator('main').innerText()).includes('Granel total:'));await page.getByRole('button',{name:'150 L',exact:true}).last().click();await page.getByLabel('Stock final (L)',{exact:true}).fill('200');await page.getByLabel('Motivo / observaciones').fill('Comprobación aislada de granel compartido');await page.getByLabel('Motivo / observaciones').press('Enter');await page.waitForFunction(()=>window.writes.length===1);assert.equal(await page.getByRole('button',{name:'200 L',exact:true}).count(),3);await page.locator('tbody tr:has(td)').first().getByRole('button',{name:'Detalle',exact:true}).click();await page.getByText('Información de granel compartido',{exact:true}).click();assert.match(await page.getByRole('dialog').innerText(),/Granel total: 200 L/);assert.equal((await page.evaluate(()=>window.writes)).length,1);
 });
 await check('móvil: tabla compacta con desplazamiento interno y acciones operativas',async()=>{
  await page.setViewportSize({width:390,height:844});await open('employee');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:resolve(output,'employee-mobile.png'),fullPage:false});
 });

 await check('stock principal contiene sólo búsqueda, categorías y catálogo en ambos perfiles',async()=>{
  for(const profile of ['admin','employee']){await open(profile);const text=await page.locator('main').innerText();for(const label of ['Productos a granel','Insumos y envases','Inventario histórico','Nuevo producto base','Nueva presentación','Nuevo envase / insumo','Envasar producto','Conciliar / importar catálogo','Granel total:','Familias del catálogo comercial'])assert.ok(!text.includes(label),label);assert.equal(await page.locator('main select').count(),0);const order=await page.evaluate(()=>{const input=document.querySelector('main input[type=search]'),nav=document.querySelector('nav[aria-label="Categorías de productos"]'),table=document.querySelector('main table');return !!(input.compareDocumentPosition(nav)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(nav.compareDocumentPosition(table)&Node.DOCUMENT_POSITION_FOLLOWING);});assert.equal(order,true);assert.equal(await page.getByRole('button',{name:'Agregar producto',exact:true}).count(),profile==='admin'?1:0);}
 });
 await check('búsqueda universal por presentación, variedad y nombre completo no duplica consultas',async()=>{
  await open('admin');const input=page.getByPlaceholder('Buscar producto por nombre o código...');await input.fill('900ml');await input.press('Enter');assert.equal(await page.locator('tbody tr:has(td)').count(),10);await input.fill('pino');assert.equal(await page.locator('tbody tr:has(td)').count(),2);await input.fill('lavandina x1L');assert.equal(await page.locator('tbody tr:has(td)').count(),1);await input.fill('DESODORANTE LIMÓN x 900 ml.');assert.equal(await page.locator('tbody tr:has(td)').count(),1);await input.fill('');assert.equal(await page.locator('tbody tr:has(td)').count(),54);assert.deepEqual(await page.evaluate(()=>window.reads),['/warehouse/catalog']);
 });
 await check('categorías futuras usan el mismo listado sin sumar filtros',async()=>{
  await open('employee','future');await page.getByRole('button',{name:'Otra',exact:true}).click();assert.equal(await page.locator('tbody tr:has(td)').count(),1);assert.match(await page.locator('tbody').innerText(),/Producto futuro/);await page.getByRole('button',{name:'Envasados',exact:true}).click();assert.equal(await page.locator('tbody tr:has(td)').count(),54);
 });
 await check('movimientos físicos permanecen disponibles en el detalle del empleado',async()=>{
  await open('employee');await page.locator('tbody tr:has(td)').first().getByRole('button',{name:'Detalle',exact:true}).click();await page.getByRole('button',{name:'Movimientos físicos',exact:true}).click();await page.getByText('Ingreso físico comprobado',{exact:true}).waitFor();assert.ok(!/Precio|Costo|Rentabilidad/.test(await page.getByRole('dialog').last().innerText()));
 });
 await check('configuración muestra sólo métodos, gastos y envases sin herramientas adicionales',async()=>{
  await open('admin','','settings');await page.getByRole('region',{name:'Envases',exact:true}).getByRole('button',{name:'Nuevo envase',exact:true}).waitFor();assert.equal(await page.locator('main section').count(),3);assert.equal(await page.locator('main details,main nav,main table').count(),0);assert.equal(await page.getByText('Administración del catálogo e inventario',{exact:true}).count(),0);assert.equal((await page.evaluate(()=>window.writes)).length,0);if(process.env.CATALOG_EXPECT_CONTAINERS){assert.equal(await page.getByRole('region',{name:'Envases',exact:true}).getByRole('button',{name:/^Editar Envase de /}).count(),Number(process.env.CATALOG_EXPECT_CONTAINERS));await page.screenshot({path:resolve(output,'settings.png'),fullPage:true});}
 });
 await check('creación discreta permite elegir una base y crear otra sin perder el siguiente paso',async()=>{
  await open('admin');await page.getByRole('button',{name:'Agregar producto',exact:true}).click();const chooser=page.getByRole('dialog',{name:'Nuevo producto'});await chooser.getByRole('button',{name:'Continuar',exact:true}).click();assert.equal(await chooser.count(),1);await chooser.getByRole('combobox').selectOption('1');await chooser.getByRole('button',{name:'Continuar',exact:true}).click();await page.getByRole('dialog').getByLabel('Nombre',{exact:true}).waitFor();assert.equal(await page.getByRole('dialog').getByRole('combobox',{name:/^Producto base/}).inputValue(),'1');await page.keyboard.press('Escape');await page.getByRole('button',{name:'Agregar producto',exact:true}).click();await page.getByRole('button',{name:'Crear un producto distinto',exact:true}).click();await page.getByRole('dialog').getByLabel('Nombre',{exact:true}).fill('Nueva fórmula aislada');await page.getByRole('dialog').getByLabel('Nombre',{exact:true}).press('Enter');await page.waitForFunction(()=>window.writes.some(w=>w.name==='Nueva fórmula aislada'));await page.getByRole('dialog').getByRole('combobox',{name:/^Producto base/}).waitFor();assert.equal(await page.getByRole('dialog').getByRole('combobox',{name:/^Producto base/}).inputValue(),'999');assert.equal(await page.getByRole('dialog').getByLabel('Nombre',{exact:true}).inputValue(),'');
 });
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'results.json'),JSON.stringify({passed,errors,browser:await browser.version(),dataSource:'isolated-rehearsal',sharedScenario:'Only browser memory; no database changes'},null,2)+'\n');console.log(passed.length+' comprobaciones de catálogo aprobadas.');
}finally{await browser?.close();await server.close();}
