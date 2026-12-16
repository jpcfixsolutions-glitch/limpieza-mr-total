import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=process.env.TACHOS_CHECK_OUTPUT||join(tmpdir(),'mr-total-tachos-browser');
const backend=fileURLToPath(new URL('../../backend/',import.meta.url));
const fixture=fork(join(backend,'src/services/catalog-ui-preview.mjs'),[],{
  cwd:backend,env:{...process.env,WAREHOUSE_PREVIEW_PORT:'0'},stdio:['ignore','pipe','inherit','ipc'],
});

const url=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('El servidor temporal no respondió.')),30000);
  fixture.once('exit',code=>{clearTimeout(timer);reject(new Error(`El servidor temporal salió con código ${code}.`));});
  fixture.stdout.on('data',chunk=>{
    const match=String(chunk).match(/Prueba temporal (http:\/\/127\.0\.0\.1:\d+)/);
    if(match){clearTimeout(timer);resolve(match[1]);}
  });
}).catch(error=>{fixture.kill();throw error;});

let browser;
const errors=[];
const api = (page,session,path,data) => page.request.post(url+'/api/warehouse'+path,{data,headers:{
  Authorization:'Bearer '+session.token,'X-Business-Unit':'WAREHOUSE',
}});
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const modal = (page,name) => page.getByRole('dialog',{name,exact:true});
const tabs = page => page.getByRole('navigation',{name:'Inventario de Stock'});
const openTab = (page,name) => button(tabs(page),name).click();
const card = (page,name) => page.getByRole('button',{name:new RegExp('^'+name+' ·|^'+name+' ')});
const close = dialog => button(dialog,'Cerrar').click();
const select = async (dialog,label,text) => {
  const field=dialog.getByRole('combobox',{name:new RegExp('^'+label)});
  await field.selectOption(await field.locator('option').filter({hasText:text}).getAttribute('value'));
};

async function session(email, stockLabel) {
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  const response=await page.request.post(url+'/api/auth/login',{data:{email,password:'demo-only'}});
  assert.equal(response.status(),200,await response.text());
  const session=await response.json();
  await page.addInitScript(({token,user})=>{
    localStorage.setItem('token',token);
    localStorage.setItem('user',JSON.stringify(user));
    localStorage.setItem('businessUnit','WAREHOUSE');
  },session);
  await page.goto(url);
  await button(page,stockLabel).first().click();
  await openTab(page,'Tachos');
  return {page,session};
}

async function createTacho(page,name,initial,{formula='Detergente de prueba',minimum='0',newFormula=null}={}) {
  await button(page,'Nuevo tacho').click();
  const dialog=modal(page,'Nuevo tacho');
  await dialog.getByLabel('Nombre',{exact:true}).fill(name);
  if(newFormula){
    await select(dialog,'Fórmula',/^Crear una fórmula$/);
    await dialog.getByLabel('Nombre de la fórmula',{exact:true}).fill(newFormula);
  }else await select(dialog,'Fórmula',new RegExp('^'+formula));
  await dialog.getByLabel('Capacidad total del tacho (L)',{exact:true}).fill('100');
  const min=dialog.getByLabel('Stock mínimo (L)',{exact:true});
  assert.equal(await dialog.getByText(/^(Activo|Unidad base|Categoría|Variedad \/ aroma)$/).count(),0);
  assert.equal(await dialog.getByText(/materia prima/i).count(),0);
  await dialog.getByLabel('Carga inicial nueva (L)',{exact:true}).fill(initial);
  if(minimum!=='0'){
    await min.fill('100,001');
    await button(dialog,'Guardar').click();
    await dialog.getByRole('alert').getByText('El stock mínimo puede ser de hasta 100 L.').waitFor();
    assert.equal(await min.inputValue(),'100,001');
  }
  await min.fill(minimum);
  await button(dialog,'Guardar').click();
  await dialog.waitFor({state:'hidden'});
  await card(page,name).waitFor();
}

async function createProduct(page,name,volume,units) {
  await button(page,'Agregar producto').click();
  const dialog=modal(page,'Agregar producto');
  await dialog.getByLabel('Nombre',{exact:true}).fill(name);
  await dialog.getByLabel('Vincular a una fórmula',{exact:true}).check();
  await select(dialog,'Fórmula',/^Detergente de prueba/);
  await select(dialog,'Tacho de origen',/^Tacho recorrido/);
  await dialog.getByLabel('Contenido por unidad (L)',{exact:true}).fill(volume);
  if(units){
    await dialog.getByLabel('Unidades recién elaboradas',{exact:true}).fill(units);
    await dialog.getByText('+50 unidades al stock · Consumo 50 L · Saldo restante 50 L.',{exact:true}).waitFor();
  }
  await button(dialog,units?'Guardar y envasar':'Guardar con stock cero').click();
  await dialog.waitFor({state:'hidden'});
}

try {
  await mkdir(output,{recursive:true});
  browser=await chromium.launch({headless:true,executablePath:process.env.KEYBOARD_BROWSER});
  const {page,session:admin}=await session('admin@test','Stock e insumos');
  await createTacho(page,'Tacho recorrido','100,000',{minimum:'60,5'});
  await openTab(page,'Envasados');
  await createProduct(page,'Detergente recorrido 1 L','1','50');
  await page.setViewportSize({width:390,height:844});
  await createProduct(page,'Detergente recorrido 100 ml','0,1',null);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.setViewportSize({width:1440,height:1000});
  await button(page,'Detergente recorrido 100 ml').click();
  const small=modal(page,'Detergente recorrido 100 ml');
  await button(small,'Envasar').click();
  const operation=modal(page,'Envasar producto');
  await operation.getByLabel('Unidades',{exact:true}).fill('20');
  await operation.getByText('Tacho recorrido · Consumo 2 L · Saldo resultante 48 L',{exact:true}).waitFor();
  await operation.getByLabel('Motivo / observaciones',{exact:true}).fill('Envasado separado de 20 botellas');
  await button(operation,'Confirmar operación').click();
  await operation.waitFor({state:'hidden'});
  await small.getByText('20 u.',{exact:true}).first().waitFor();
  await close(small);

  await openTab(page,'Tachos');
  await page.getByLabel('Buscar tacho').fill('detergente');
  await card(page,'Tacho recorrido').getByText('Bajo el mínimo de 60,5 L',{exact:true}).waitFor();
  await card(page,'Tacho recorrido').click();
  const detail=modal(page,'Tacho recorrido');
  await button(detail,'Editar fórmula').click();
  const formula=modal(page,'Editar fórmula');
  assert.equal(await formula.getByLabel('Nombre',{exact:true}).inputValue(),'Detergente de prueba');
  assert.equal(await formula.getByText(/Categoría|Variedad|Unidad base|Materia prima|Activo/).count(),0);
  await close(formula);
  await detail.getByText('48 L',{exact:true}).waitFor();
  await button(detail,'Reponer litros').click();
  const refill=modal(page,'Reponer litros');
  await refill.getByLabel('Cantidad (L)',{exact:true}).fill('25,000');
  await refill.getByLabel('Motivo',{exact:true}).fill('Reposición del recorrido');
  await refill.getByText('Saldo después de guardar: 73 L',{exact:true}).waitFor();
  await button(refill,'Guardar').click();
  await refill.waitFor({state:'hidden'});
  await detail.getByText('73 L',{exact:true}).waitFor();
  await button(detail,'Historial').click();
  const history=modal(page,'Historial · Tacho recorrido');
  await history.getByText('Reposición · +25 L',{exact:true}).waitFor();
  assert.deepEqual(await history.getByRole('heading',{level:4}).allTextContents(),[
    'Reposición · +25 L','Envasado · −2 L','Envasado · −50 L','Carga inicial · +100 L',
  ]);
  await page.screenshot({path:join(output,'escritorio-historial.png')});
  await close(history);
  await close(detail);
  await page.setViewportSize({width:390,height:844});
  await page.getByLabel('Buscar tacho').clear();
  await createTacho(page,'Tacho vacío prueba','0',{newFormula:'Lavandina'});
  await card(page,'Tacho vacío prueba').click();
  await button(modal(page,'Tacho vacío prueba'),'Archivar').click();
  await button(modal(page,'Archivar tacho'),'Confirmar archivo').click();
  await modal(page,'Archivar tacho').waitFor({state:'hidden'});
  await card(page,'Tacho vacío prueba').waitFor();

  const {page:employee}=await session('worker@test','Stock');
  await employee.setViewportSize({width:390,height:844});
  assert.equal(await employee.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await button(employee,'Nuevo tacho').count(),0);
  await card(employee,'Tacho recorrido').click();
  const employeeDetail=modal(employee,'Tacho recorrido');
  assert.equal(await button(employeeDetail,'Editar').count(),0);
  assert.equal(await button(employeeDetail,'Archivar').count(),0);
  assert.doesNotMatch(await employeeDetail.innerText(),/Costo|Precio|Rentabilidad/);
  await employee.screenshot({path:join(output,'empleado-movil.png')});
  await button(employeeDetail,'Registrar salida').click();
  const loss=modal(employee,'Registrar salida');
  await loss.getByLabel('Cantidad (L)',{exact:true}).fill('0,1');
  await loss.getByLabel('Motivo',{exact:true}).fill('Volumen anotado mientras cambia el saldo');
  const catalog=await page.request.get(url+'/api/warehouse/catalog',{headers:{Authorization:'Bearer '+admin.token,'X-Business-Unit':'WAREHOUSE'}});
  const tacho=(await catalog.json()).tachos.find(t=>t.name==='Tacho recorrido');
  const written=await api(page,admin,'/catalog/operations',{kind:'receipt',tachoId:tacho.id,expectedTachoVersion:tacho.version,
    quantity:'0,1',reason:'Otra sesión',idempotencyKey:crypto.randomUUID()});
  assert.equal(written.status(),200,await written.text());
  await button(loss,'Guardar').click();
  await loss.getByRole('alert').getByText('El tacho cambió. Actualizá y revisá el saldo antes de guardar.').waitFor();
  assert.equal(await loss.getByLabel('Cantidad (L)',{exact:true}).inputValue(),'0,1');
  assert.equal(await loss.getByLabel('Motivo',{exact:true}).inputValue(),'Volumen anotado mientras cambia el saldo');
  await close(loss);
  await close(employeeDetail);
  await openTab(employee,'Envasados');
  await openTab(employee,'Tachos');
  await card(employee,'Tacho recorrido').click();
  await button(employeeDetail,'Historial').click();
  await modal(employee,'Historial · Tacho recorrido').getByText('Otra sesión',{exact:false}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('OK escritorio: capacidad en litros, límite del mínimo, alerta de stock, envasado y reposición a 73 L.');
  console.log('OK móvil (390 px): alta con fórmula nueva, decimal con coma, archivo, permisos e historial.');
  console.log('Capturas: '+output);
} catch (error) {
  const page=browser?.contexts().flatMap(context=>context.pages()).at(-1);
  if(page)await page.screenshot({path:join(output,'fallo.png')});
  throw error;
} finally {
  await browser?.close();
  if(fixture.connected){
    const exited=once(fixture,'exit');
    const deadline=setTimeout(()=>fixture.kill(),8000).unref();
    fixture.send('close');
    await exited;
    clearTimeout(deadline);
  }
}
