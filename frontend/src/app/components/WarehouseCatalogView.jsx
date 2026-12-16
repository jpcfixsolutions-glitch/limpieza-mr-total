import {visibleWarehouseCatalog} from '../../utils/warehouseCatalogSearch.js';
import {Search,Plus,Package,Pencil,Boxes} from 'lucide-react';
import {SettingsAddCard} from './WarehouseSettingsCards.jsx';
import {WarehouseCommercialCatalog} from './WarehouseCommercialCatalog.jsx';
import {Input} from './FormControls.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import api from '../../services/api.js';
import { WarehouseModal } from './WarehouseModal.jsx';
import {WarehousePresentationEditor} from './WarehousePresentationEditor.jsx';
import {WarehouseContainerSettings} from './WarehouseContainerSettings.jsx';
import {WarehousePackTypes} from './WarehousePackTypes.jsx';
import {WarehouseTachos} from './WarehouseTachos.jsx';
import {WarehouseEmployeeStockView} from './WarehouseEmployeeStockView.jsx';
import { WarehouseLiquidStockView } from './WarehouseLiquidStockView.jsx';
import { CatalogEditor, CatalogOperationModal, catalogInput as input, catalogButton as button, catalogMoney as money, catalogNumber as number } from './WarehouseCatalogForms.jsx';
const card='bg-surface border border-foreground/15 rounded-2xl p-4 sm:p-5 min-w-0';
const entities={base:'bases',supply:'supplies',presentation:'presentations'};
const focusRefreshInterval=30_000;

function mergeRows(rows, updates, allowNew=true) {
 const byId=new Map(updates.map(row=>[row.id,row]));
 const merged=rows.map(row=>{
  if(!byId.has(row.id))return row;
  const update=byId.get(row.id);
  byId.delete(row.id);
  return {...row,...update};
 });
 return allowNew?[...merged,...byId.values()]:merged;
}

function mergeCatalogSave(previous,{entity,record,changes=[],balances}) {
 const next={...previous};
 if(record){
  const {affectedPresentations,base,refreshCatalog,...row}=record;
  if(base)next.bases=mergeRows(next.bases,[base]);
  if(entity!=='presentation')next[entities[entity]]=mergeRows(next[entities[entity]],[row]);
  if(affectedPresentations?.length)next.presentations=mergeRows(next.presentations,affectedPresentations);
  const availableCategories=next.categoryOptions??next.categories;
  if(entity==='base'&&row.active&&row.category&&!availableCategories.includes(row.category)){
   next.categoryOptions=[...availableCategories,row.category];
  }
 }

 for(const [kind,key] of Object.entries(entities)){
  const stockChanges=changes.filter(change=>change.entity===kind).map(change=>({
   id:change.id,version:change.version,
   ...(kind==='base'?{legacy_stock_qty:change.after,stock_qty:change.after+(previous.tachos??[]).filter(t=>t.base_id===change.id).reduce((total,t)=>total+t.stock_ml,0)}:{stock_units:change.after}),
   ...(kind==='presentation'?{initialStockPending:false}:{}),
  }));
  if(stockChanges.length)next[key]=mergeRows(next[key],stockChanges,false);
 }
 if(balances?.stock?.length)next.presentations=mergeRows(next.presentations,balances.stock.map(balance=>({
  id:balance.presentationId,reserved_units:balance.reservedUnits,available_units:balance.availableUnits,pending_units:balance.pendingUnits,
 })),false);
 if(balances?.bulk?.length)next.bases=mergeRows(next.bases,balances.bulk.map(balance=>({
  id:balance.baseId,reserved_qty:balance.reservedQty,available_qty:balance.availableQty,
 })),false);

 if(entity==='base'||entity==='presentation'||changes.some(change=>change.entity!=='supply')){
  const packaged=new Map();
  next.presentations=next.presentations.map(p=>{
   const equivalent=p.stock_units*p.quantity_per_unit;
   packaged.set(p.base_id,(packaged.get(p.base_id)??0)+equivalent);
   return {...p,equivalent:p.capacityPending?null:equivalent/(p.unit==='L'?1000:1)};
  });
  next.bases=next.bases.map(base=>{
   const quantity=packaged.get(base.id)??0;
   return {...base,packaged_qty:quantity,total_qty:base.stock_qty+quantity};
  });
 }
 return next;
}

export function WarehouseCatalogPanel({employee=false,suppliesOnly=false,administration=false}) {
 const management=!employee&&(suppliesOnly||administration);
 const [data,setData]=useState(null),[error,setError]=useState(''),[tab,setTab]=useState(!employee&&suppliesOnly?'supplies':!employee&&administration?'bulk':'packaged'),[search,setSearch]=useState(''),[category,setCategory]=useState(''),[page,setPage]=useState(1);
 const [catalogModal,setCatalogModal]=useState('');
 const catalogRequest=useRef({generation:0,pending:null,loadedAt:0});
 const [editor,setEditor]=useState(null),[operation,setOperation]=useState(null),[history,setHistory]=useState(null),[movements,setMovements]=useState([]),[movementPage,setMovementPage]=useState(1),[importForm,setImportForm]=useState(null),[prices,setPrices]=useState(null),[busy,setBusy]=useState(false);
 const load=useCallback(()=>{
  const state=catalogRequest.current;
  if(state.pending)return state.pending;
  const generation=state.generation;
  const pending=api.get('/warehouse/catalog').then(({data:next})=>{
   if(generation===state.generation){state.loadedAt=Date.now();setData(next);setError('');}
  }).catch(e=>{
   if(generation===state.generation)setError(e.response?.data?.message||'No se pudo cargar el catálogo.');
  }).finally(()=>{
   if(state.pending===pending)state.pending=null;
  });
  state.pending=pending;
  return pending;
 },[]);
 useEffect(()=>{
  load();
  if(management)return;
  const refresh=()=>{if(!document.hidden&&Date.now()-catalogRequest.current.loadedAt>=focusRefreshInterval)load();};
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',refresh);
  return ()=>{
   window.removeEventListener('focus',refresh);
   document.removeEventListener('visibilitychange',refresh);
  };
 },[load,management]);
 useEffect(()=>{setPage(1);},[search,category]);
 useEffect(()=>{if(tab==='movements')api.get('/warehouse/catalog/operations',{params:{page:movementPage}}).then(r=>setMovements(r.data.rows)).catch(()=>setError('No se pudieron cargar los movimientos.'));},[tab,movementPage]);
 const invalidateLoad=()=>{
  const state=catalogRequest.current;
  state.generation++;
  state.pending=null;
 };
 const applySave=result=>{
  invalidateLoad();
  if(!result||result.refreshCatalog||result.entity==='base'&&(data.tachos??[]).some(t=>t.base_id===result.record?.id))return load();
  setData(previous=>mergeCatalogSave(previous,result));
 };
 const afterSave=async result=>{
  setEditor(null);
  setOperation(null);
  toast.success(result?.entity==='presentation'?'Producto guardado.':'Operación guardada.');
  await applySave(result);
 };
 const openHistory=async(entity,record)=>{try{setHistory({name:record.name,rows:(await api.get('/warehouse/catalog/'+entity+'/'+record.id+'/history')).data});}catch(e){toast.error(e.response?.data?.message||'No se pudo cargar el historial.');}};
 const categories=useMemo(()=>[...new Set([...(data?.categoryOptions??data?.categories??[]),...(data?.presentations||[]).filter(p=>p.active).map(p=>p.category)].filter(Boolean))],[data]);
 const linkedContainers=useMemo(()=>{
  const active=new Map(),archived=new Set();
  for(const p of data?.presentations||[]){const id=p.cost_config?.container?.supplyId;if(!id)continue;if(p.active)active.set(Number(id),(active.get(Number(id))||0)+1);else archived.add(Number(id));}
  return {active,archived};
 },[data]);
 const containers=(data?.supplies||[]).filter(s=>s.kind==='container'&&s.active&&(linkedContainers.active.has(s.id)||!linkedContainers.archived.has(s.id)));
 const activeCategory=categories.includes(category)?category:'';
 const visible=useMemo(()=>visibleWarehouseCatalog(data,search,activeCategory),[data,search,activeCategory]);
 const groups=new Map();for(const p of visible.slice((page-1)*100,page*100)){const key=p.family||p.category||'Sin familia';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(p);}
 const loadReference=async()=>{if(busy)return;setBusy(true);try{const reference=(await api.get('/warehouse/catalog/import/reference')).data;setImportForm({text:JSON.stringify(reference,null,2),preview:null,resolutions:{}});}catch(e){toast.error(e.response?.data?.message||'No se pudo cargar la referencia.');}finally{setBusy(false);}};
 const importAction=async apply=>{if(busy)return;setBusy(true);try{const payload=JSON.parse(importForm.text);if(apply){await api.post('/warehouse/catalog/import/apply',{...payload,previewToken:importForm.preview.token,resolutions:importForm.resolutions});setImportForm(null);await load();toast.success('Importación aplicada.');}else setImportForm(f=>({...f,preview:null}));if(!apply){const preview=(await api.post('/warehouse/catalog/import/preview',payload)).data;setImportForm(f=>({...f,preview,pending:false}));}}catch(e){toast.error(e.response?.data?.message||e.message||'No se pudo importar.');}finally{setBusy(false);}};
 if(!data)return <div className={card}>{error||'Cargando catálogo…'}{error&&<button className={button} onClick={load}>Reintentar</button>}</div>;
 return <section className="space-y-5">
  {!management&&<nav className="flex gap-2" aria-label="Inventario de Stock">
   {[['packaged','Envasados'],['tachos','Tachos']].map(([key,label])=><button type="button" key={key} aria-pressed={tab===key}
    className={button+(tab===key?' bg-primary text-white':' bg-surface')} onClick={()=>setTab(key)}>{label}</button>)}
  </nav>}
  {tab==='tachos'&&<WarehouseTachos data={data} employee={employee} onEdit={setEditor} onOperation={setOperation} onRefresh={()=>applySave()}/>}
  {!management&&tab==='packaged'&&!employee&&<div className="flex flex-wrap items-center gap-2">
   <button type="button" onClick={()=>setEditor({entity:'presentation'})} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"><Plus size={18} aria-hidden="true"/>Agregar producto</button>
   <button type="button" className={button+' inline-flex items-center gap-2 bg-surface'} onClick={()=>setCatalogModal('containers')}><Package size={17} aria-hidden="true"/>Envases</button>
   <button type="button" className={button+' inline-flex items-center gap-2 bg-surface'} onClick={()=>setCatalogModal('pack-types')}><Boxes size={17} aria-hidden="true"/>Tipos de bulto</button>
  </div>}
  {!management&&tab==='packaged'&&<><div className="relative"><Search size={20} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/50"/><Input type="search" aria-label="Buscar producto por nombre o código" placeholder="Buscar producto por nombre o código..." className="w-full bg-surface rounded-xl border border-foreground/15 pl-12 pr-4 py-3.5 font-medium outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" value={search} onChange={e=>setSearch(e.target.value)}/></div><nav className="flex flex-wrap gap-2" aria-label="Categorías de productos">{['',...categories].map(name=><button type="button" key={name} aria-pressed={activeCategory===name} onClick={()=>setCategory(name)} className={'px-4 py-2 rounded-xl font-bold text-sm border transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30 '+(activeCategory===name?'bg-primary text-white border-primary':'bg-surface text-foreground border-foreground/15 hover:bg-primary/10')}>{name||'Todas'}</button>)}</nav></>}
  {management&&administration&&<><h2 className="text-xl font-black">Herramientas administrativas del catálogo</h2><nav className="flex flex-wrap gap-2" aria-label="Herramientas administrativas">{[['bulk','Productos base y granel'],['movements','Movimientos'],['legacy','Inventario histórico'],['import','Conciliación e importación']].map(([value,label])=><button type="button" key={value} className={button+(tab===value?' bg-primary text-white':'')} onClick={()=>{setTab(value);if(value==='import')loadReference();}}>{label}</button>)}</nav></>}
  {error&&<p role="alert" className="text-red-600">{error}<button type="button" onClick={load} className={button+' ml-2'}>Reintentar</button></p>}
  {management&&!suppliesOnly&&<div className="flex flex-wrap gap-2">{<><button type="button" className={button} onClick={()=>setEditor({entity:'base'})}>Nuevo producto base</button><button type="button" className={button} onClick={()=>setEditor({entity:'presentation'})}>Nueva presentación</button>{tab==='import'&&<button type="button" className={button} disabled={busy} onClick={loadReference}>Abrir conciliación</button>}</>}</div>}
  {management&&!suppliesOnly&&data.presentations.some(p=>p.active&&p.suggestedCents!=null)&&<button type="button" className={button} onClick={()=>setPrices(data.presentations.filter(p=>p.active&&p.suggestedCents>0).map(p=>({id:p.id,name:p.name,current:p.retail_cents,previewCents:p.suggestedCents,expectedVersion:p.version})))}>Revisar precios sugeridos</button>}
  {tab==='packaged'&&<>

  {!visible.length&&<p className={card}>No se encontraron productos para esta búsqueda.</p>}
  <WarehouseCommercialCatalog data={data} groups={groups} employee={employee} onEdit={setEditor} onOperation={setOperation} onHistory={openHistory}/>
  {visible.length>100&&<div className="flex gap-3 items-center"><button className={button} disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page}</span><button className={button} disabled={page*100>=visible.length} onClick={()=>setPage(page+1)}>Siguiente</button></div>}</>}
  {tab==='bulk'&&<div className="grid lg:grid-cols-2 gap-4">{data.bases.filter(b=>b.active).map(b=><article className={card} key={b.id}><h2 className="font-black text-xl">{b.name} {b.variety}</h2><p className="text-sm text-foreground/60">{b.category} · {b.active?'Activo':'Inactivo'} · {b.mode==='purchased'&&data.presentations.some(p=>p.base_id===b.id&&p.bulkLinkPending)?'Relación con granel sin configurar':b.mode==='purchased'?'Adquirido envasado':'Granel para envasar'}</p><dl className="grid grid-cols-2 gap-3 my-4">{[['Granel físico',b.stock_qty],['Granel reservado',b.reserved_qty],['Granel disponible',b.available_qty],['Equivalente envasado',b.packaged_qty],['Total físico informativo',b.total_qty],['Mínimo a granel',b.min_qty]].map(([label,value])=><div key={label}><dt className="text-sm text-foreground/60">{label}</dt><dd className="font-black text-xl">{number(value/(b.unit==='L'?1000:1))} {b.unit}</dd></div>)}</dl><p className="text-sm">Asignación FIFO a pedidos; el stock se descuenta físicamente al salir a reparto.</p>{!employee&&<p>Materia prima por {b.unit}: {money(b.raw_cost_cents)}</p>}<ul className="my-3 space-y-1">{data.presentations.filter(p=>p.base_id===b.id).map(p=><li key={p.id}>{p.name}: {p.stock_units} u. · {number(p.equivalent)} {b.unit}</li>)}</ul><div className="flex flex-wrap gap-2"><button className={button} disabled={b.mode!=='bulk'||!b.active} onClick={()=>setOperation({kind:'production',baseId:b.id})}>Elaboración / ingreso</button><button className={button} disabled={b.mode!=='bulk'||!b.active} onClick={()=>setOperation({kind:'packaging',baseId:b.id})}>Envasar producto</button>{!employee&&<><button className={button} onClick={()=>setEditor({entity:'base',record:b})}>Editar base</button></>}<button className={button} onClick={()=>setOperation({kind:'loss',baseId:b.id})}>Merma / ajuste</button>{!employee&&<><button className={button} onClick={()=>openHistory('base',b)}>Historial</button></>}</div></article>)}</div>}
  {tab==='supplies'&&<>
   <div className="grid auto-rows-fr grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4" aria-label="Envases del catálogo">{containers.map(s=><button type="button" key={s.id} onClick={()=>setEditor({entity:'supply',record:s,containerOnly:true})} className="h-full min-w-0 text-left rounded-2xl border border-foreground/15 bg-surface p-4 transition-colors hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
    <div className="flex items-start justify-between gap-3"><Package size={27} aria-hidden="true" className="text-primary shrink-0"/><span className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Pencil size={15} aria-hidden="true"/>Editar</span></div><h3 className="mt-3 font-black break-words">{s.name}</h3>{s.model&&<p className="text-xs text-foreground/60 break-words">{s.model}</p>}
    <dl className="mt-3 space-y-1 text-sm"><div className="flex flex-wrap justify-between gap-2"><dt>Capacidad</dt><dd className="font-bold">{s.capacity_ml?number(s.capacity_ml/1000)+' L':'Sin configurar'}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt>Costo unitario</dt><dd className="font-bold">{s.cost_cents==null?'Sin configurar':money(s.cost_cents)}</dd></div><div className="flex flex-wrap justify-between gap-2"><dt>Productos asociados</dt><dd className="font-bold">{linkedContainers.active.get(s.id)||0}</dd></div></dl>
   </button>)}<SettingsAddCard label="Nuevo envase" onClick={()=>setEditor({entity:'supply',containerOnly:true})}/></div>
   <details className={card}><summary className="font-bold cursor-pointer">Stock de envases y otros insumos</summary><div className="mt-4 space-y-4"><button type="button" className={button} onClick={()=>setEditor({entity:'supply'})}>Nuevo envase / insumo</button>{containers.length>0&&<div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{containers.map(s=><article key={s.id} className={card}><h3 className="font-bold">{s.name}</h3><p className="my-2 text-sm">{s.track_stock?number(s.stock_units)+' unidades disponibles':'Control de cantidades deshabilitado'}</p><div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>setOperation({kind:'supply-receipt',supplyId:s.id})}>Ingreso</button><button type="button" className={button} onClick={()=>setOperation({kind:'supply-loss',supplyId:s.id})}>Merma / ajuste</button><button type="button" className={button} onClick={()=>openHistory('supply',s)}>Historial</button></div></article>)}</div>}
   {data.supplies.some(s=>s.kind==='container'&&!s.active&&!linkedContainers.archived.has(s.id))&&<div className="flex flex-wrap gap-2">{data.supplies.filter(s=>s.kind==='container'&&!s.active&&!linkedContainers.archived.has(s.id)).map(s=><button type="button" key={s.id} className={button} onClick={()=>setEditor({entity:'supply',record:s,containerOnly:true})}>Editar {s.name} · Inactivo</button>)}</div>}
   <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">{data.supplies.filter(s=>s.kind!=='container').map(s=><article key={s.id} className={card}><h3 className="font-black">{s.name}</h3><p>{s.model} · {number(s.capacity_ml/1000)} L · {s.active?'Activo':'Inactivo'}</p>{!employee&&<p className="text-xl font-black my-2">{money(s.cost_cents)}</p>}<p>{s.track_stock?number(s.stock_units)+' unidades disponibles':'Stock físico sin control habilitado'}</p><div className="flex gap-2 flex-wrap mt-3">{!employee&&<button className={button} onClick={()=>setEditor({entity:'supply',record:s})}>Editar costo / modelo</button>}<button className={button} onClick={()=>setOperation({kind:'supply-receipt',supplyId:s.id})}>Ingreso</button><button className={button} onClick={()=>setOperation({kind:'supply-loss',supplyId:s.id})}>Merma / ajuste</button>{!employee&&<button className={button} onClick={()=>openHistory('supply',s)}>Historial</button>}</div></article>)}</div>
   </div></details>
  </>}
  {tab==='movements'&&<section className={card}><h2 className="font-black text-xl mb-3">Historial de inventario</h2>{movements.map(m=><details className="border-t border-foreground/10 py-3" key={m.id}><summary className="cursor-pointer font-bold">#{m.id} · {m.occurred_at} · {m.operation} · Usuario {m.user_id||'histórico'}</summary><p className="my-2">{m.reason}</p>{JSON.parse(m.snapshot_json).changes?.map((c,i)=><p key={i}>{c.entity} #{c.id}: {number(c.before)} → {number(c.after)} {c.entity==='base'?'(unidad interna: ml para líquidos)':'u.'}</p>)}</details>)}<div className="flex gap-3 mt-4"><button className={button} disabled={movementPage===1} onClick={()=>setMovementPage(movementPage-1)}>Anterior</button><span>Página {movementPage}</span><button className={button} disabled={movements.length<50} onClick={()=>setMovementPage(movementPage+1)}>Siguiente</button></div></section>}
  {tab==='legacy'&&<><p className={card}>Este inventario conserva sus unidades y relaciones originales. No se convirtió automáticamente en productos base ni presentaciones. La conciliación del catálogo compara nombres y códigos, sin sobrescribir registros ni distribuir cantidades.</p><WarehouseLiquidStockView employee={employee}/><WarehouseEmployeeStockView/></>}
  {catalogModal==='containers'&&<WarehouseContainerSettings data={data} onClose={()=>setCatalogModal('')}
   onSaved={record=>applySave({entity:'supply',record,refreshCatalog:record.refreshCatalog})}/>}
  {catalogModal==='pack-types'&&<WarehousePackTypes types={data.packTypes} onClose={()=>setCatalogModal('')} onSaved={row=>{
   invalidateLoad();
   setData(previous=>({...previous,packTypes:[...previous.packTypes.filter(type=>type.id!==row.id),row].sort((a,b)=>a.name.localeCompare(b.name,'es')),
    presentations:previous.presentations.map(p=>p.pack_type_id===row.id?{...p,packTypeName:row.name}:p)}));
  }}/>}
  {editor?.entity==='presentation'&&<WarehousePresentationEditor key={editor.record?.id??'new'} record={editor.record}
   initialCategory={activeCategory} data={data} onClose={()=>setEditor(null)} onSaved={afterSave}/>}
  {editor&&editor.entity!=='presentation'&&<CatalogEditor key={editor.entity+':'+(editor.record?.id||'new')} {...editor} initialCategory={activeCategory} data={data} onClose={()=>setEditor(null)} onSaved={afterSave}/>}
  {operation&&<CatalogOperationModal data={data} initial={operation} employee={employee} onClose={()=>setOperation(null)} onSaved={afterSave}/>}
  {history&&<WarehouseModal title={'Historial de '+history.name} onClose={()=>setHistory(null)}>{history.rows.map(r=><details key={r.id} className="py-3 border-b border-foreground/10"><summary>#{r.id} · {r.created_at} · Usuario {r.user_id||'histórico'}</summary><p className="break-words text-sm whitespace-pre-wrap mt-2">Anterior: {r.before_json||'Alta'}{ '\n' }Nuevo: {r.after_json}</p></details>)}</WarehouseModal>}
  {prices&&<WarehouseModal title="Confirmar precios sugeridos" onClose={()=>setPrices(null)} busy={busy}><p className="mb-3">Recargo sobre costo; redondeo hacia arriba a decenas de pesos. Se aplican a nuevas operaciones.</p>{prices.map(p=><p key={p.id}>{p.name}: {money(p.current)} → {money(p.previewCents)}</p>)}<button className={button+' mt-4 bg-primary text-white'} disabled={busy} onClick={async()=>{setBusy(true);try{const result=(await api.post('/warehouse/catalog/prices/apply',{items:prices})).data;const changed=new Map(result.updated.map(p=>[p.id,p]));setData(previous=>({...previous,presentations:previous.presentations.map(p=>changed.has(p.id)?{...p,...changed.get(p.id)}:p)}));setPrices(null);toast.success('Precios actualizados.');}catch(e){toast.error(e.response?.data?.message||'No se pudo aplicar.');}finally{setBusy(false);}}}>Aplicar {prices.length} precios</button></WarehouseModal>}
  {importForm&&<WarehouseModal title="Conciliación del catálogo de referencia" onClose={()=>setImportForm(null)} busy={busy}><p className="mb-3">La carga conserva las referencias y no asigna stock ni costos. Revisá las coincidencias y advertencias antes de confirmar. Los códigos repetidos se conservan y no identifican por sí solos un producto.</p><button className={button+' mb-3'} disabled={busy} onClick={loadReference}>Cargar las 54 presentaciones de las fotografías</button><p className="text-sm mb-3">Las fotos no acreditan stock, costos ni modelo de envase. Se cargan como productos envasados; la elaboración a granel se configura cuando corresponda.</p><details><summary className="cursor-pointer font-bold mb-2">Editar fuente de importación</summary><label>Transcripción JSON<textarea className={input+' min-h-64 font-mono text-xs'} value={importForm.text} onChange={e=>setImportForm({...importForm,text:e.target.value,preview:null})}/></label><p className="text-sm mt-2">Fila: key, name, baseName, category, variety, unit (L/u), volume, packUnits, code, barcode, retailPrice, packPrice.</p></details><button disabled={busy} className={button+' mt-3'} onClick={()=>importAction(false)}>Conciliar y previsualizar</button>{importForm.preview&&<div className="space-y-2 mt-4"><p className="font-black">Identificados: {importForm.preview.counts.identified} · Nuevos: {importForm.preview.counts.new} · Revisión: {importForm.preview.counts.review}</p>{importForm.preview.rows.map(r=><article key={r.key} className="rounded-xl border border-foreground/15 p-3"><p className="font-bold">{r.row.name} · {r.status}</p><p>{r.warnings.join(' · ')}</p>{[...(r.matches||[]),...(r.legacyMatches||[])].map((m,i)=><p className="text-sm" key={i}>Coincidencia: {m.name}{m.id?' · #'+m.id:''}{m.kind?' · '+m.kind:''}</p>)}{r.status==='review'&&<select className={input} value={importForm.resolutions[r.key]||''} onChange={e=>setImportForm({...importForm,resolutions:{...importForm.resolutions,[r.key]:e.target.value}})}><option value="">Revisar esta fila antes de importar</option><option value="skip">Omitir esta fila</option><option value="create">Crear registro independiente revisado</option></select>}</article>)}<button disabled={busy} className={button+' bg-primary text-white'} onClick={()=>importAction(true)}>Confirmar importación revisada</button></div>}</WarehouseModal>}
 </section>;
}
export function WarehouseCatalogView({employee=false}) {return <main className="flex-1 min-w-0 p-4 md:p-8 pb-24"><WarehouseCatalogPanel employee={employee}/></main>;}
