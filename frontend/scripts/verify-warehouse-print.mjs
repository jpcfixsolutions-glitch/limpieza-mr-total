// Renderiza los componentes reales. No necesita credenciales ni base de datos.
// PLAYWRIGHT_MODULE y PRINT_BROWSER pueden apuntar al runtime ya instalado.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createServer} from 'vite';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const output=resolve(process.env.PRINT_CHECK_OUTPUT||'tmp/warehouse-print');
await mkdir(output,{recursive:true});
const fixture=`<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
import React from '/node_modules/.vite/deps/react.js';
import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
import ReactDOMLegacy from '/node_modules/.vite/deps/react-dom.js';
import {A4SaleDocument} from '/src/app/components/A4SaleDocument.jsx';
import {WarehouseRemitDocument} from '/src/app/components/WarehouseRemit.jsx';
import '/src/styles/index.css';
const q=new URLSearchParams(location.search),count=Number(q.get('count')),prices=q.get('prices')==='true',kind=q.get('kind');
const items=Array.from({length:count},(_,i)=>({id:i+1,productId:i+1,name:'LINEA-'+String(i+1).padStart(3,'0')+' · Lavandina de prueba con descripción larga x 5 L',code:'7797999000663',presentation:'5 L',quantity:19,unitsPerPack:8,packUnits:8,packs:2,loose:3,unit:'u.',price:1234.56,total:23456.64}));
const common={number:123,orderId:42,orderVersion:1,issuedAt:'2026-12-05 16:30',customerName:'Cliente de prueba',phone:'3510000000',address:'Domicilio de prueba 123',observations:'Control de impresión',items,totalCents:2345664*count};
const transaction={...common,id:123,date:'05/12/2026',time:'16:30',total:23456.64*count,payments:[{type:'Transferencia',amount:23456.64*count}]};
const preview=q.get('preview')==='true',warehouseDoc=React.createElement(WarehouseRemitDocument,{remit:common,prices,preview});
ReactDOM.createRoot(document.getElementById('root')).render(kind==='local'?React.createElement(A4SaleDocument,{transaction}):preview?warehouseDoc:ReactDOMLegacy.createPortal(warehouseDoc,document.body));
</script></body></html>`;
const server=await createServer({server:{port:0,host:'127.0.0.1'},plugins:[{name:'warehouse-print-fixture',configureServer(vite){vite.middlewares.use('/__warehouse-print',async(req,res,next)=>{try{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(await vite.transformIndexHtml(req.originalUrl,fixture));}catch(e){next(e);}});}}]});
let browser;
try {
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.PRINT_BROWSER});
 const page=await browser.newPage({viewport:{width:794,height:1123}}),errors=[],results=[],headers=new Map();
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 for(const kind of ['local','warehouse'])for(const count of [1,100])for(const prices of kind==='local'?[true]:[false,true]) {
  const url=`http://127.0.0.1:${server.httpServer.address().port}/__warehouse-print?kind=${kind}&count=${count}&prices=${prices}`;
  await page.emulateMedia({media:'print'});await page.goto(url);
  const doc=page.locator('.a4-ticket');await doc.waitFor({state:'attached'});
  await doc.waitFor({state:'visible'});
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));});
  const geometry=await doc.evaluate(el=>{
   const box=el.getBoundingClientRect(),header=el.querySelector('header'),style=getComputedStyle(el);
   return {rows:el.querySelectorAll('tbody tr').length,text:el.textContent,width:box.width,font:style.fontFamily,fontSize:style.fontSize,
    headerHeight:header.getBoundingClientRect().height,headerWidth:header.getBoundingClientRect().width,
    overflow:[...el.querySelectorAll('th,td,img')].filter(c=>c.scrollWidth>c.clientWidth+1||c.getBoundingClientRect().right>box.right+1).map(c=>c.tagName)};
  });
  assert.equal(geometry.rows,count);assert.deepEqual(geometry.overflow,[]);
  if(kind==='warehouse'&&!prices)assert.doesNotMatch(geometry.text,/P\. unitario|Importe|TOTAL|1\.234/);
  assert.match(geometry.text,/LINEA-001/);assert.match(geometry.text,new RegExp('LINEA-'+String(count).padStart(3,'0')));
  const header={width:geometry.headerWidth,height:geometry.headerHeight,font:geometry.font,fontSize:geometry.fontSize};
  if(kind==='local')headers.set(count,header);else assert.deepEqual(header,headers.get(count),'mismo encabezado, ancho y tipografía del Local');
  const name=`${kind}-${count}-${prices?'precios':'operativo'}`;
  await page.pdf({path:resolve(output,name+'.pdf'),format:'A4',preferCSSPageSize:true,printBackground:true,displayHeaderFooter:false});
  // Una segunda salida debe conservar el contenido y las dimensiones.
  assert.deepEqual(await doc.evaluate(el=>({rows:el.querySelectorAll('tbody tr').length,width:el.getBoundingClientRect().width})),{rows:count,width:geometry.width});
  if(kind==='warehouse'&&count===1){
   await page.emulateMedia({media:'screen'});await page.goto(url+'&preview=true');await page.locator('.a4-ticket').waitFor({state:'visible'});
   const preview=await page.locator('.a4-ticket').evaluate(el=>({width:el.getBoundingClientRect().width,font:getComputedStyle(el).fontFamily,fontSize:getComputedStyle(el).fontSize}));
   assert.deepEqual(preview,{width:geometry.width,font:geometry.font,fontSize:geometry.fontSize});
   await page.locator('.a4-ticket').screenshot({path:resolve(output,name+'-preview.png')});
  }
  results.push({kind,count,prices,status:'PASS'});
 }
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'results.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}finally{await browser?.close();await server.close();}
