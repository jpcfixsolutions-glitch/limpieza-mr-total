import {Input, Form} from './FormControls.jsx';
import {useState,useEffect,useCallback} from 'react';
import {toast} from 'sonner';
import api from '../../services/api.js';
import {WarehouseModal} from './WarehouseModal.jsx';
import {catalogInput as input,catalogButton as button,catalogNumber as number} from './WarehouseCatalogForms.jsx';
const labels={pending:'Pendiente',in_progress:'En proceso',completed:'Completada',cancelled:'Cancelada'};
const amount=(t,qty)=>number(qty/(t.kind==='production'&&t.unit==='L'?1000:1));
const supplyLabels={
 legacyProduct:'Producto histórico sin presentación fabricable',
 legacyLiquid:'Líquido histórico sin presentación fabricable',
 purchase:'Recibir producto de compra',
 capacity:'Confirmar capacidad y revisar vínculo de catálogo',
 bulkLink:'Compra · vincular a granel para fabricar',
 tacho:'Revisar el tacho de la presentación',
 missingCatalog:'Revisar la asociación de catálogo'
};

function OrderLink({source,onNavigate}){
 const {orderId,itemId}=source;
 return <button type="button" className="font-bold text-primary underline underline-offset-2"
  onClick={()=>onNavigate('warehouse-orders',{orderId,itemId})}>Pedido #{orderId} · Ítem #{itemId}</button>;
}

export function WarehouseProductionBoard({data,employee=false,onRefresh,onNavigate,compactSummary=false}){
 const [editing,setEditing]=useState(null),[catalog,setCatalog]=useState(null),[record,setRecord]=useState(null),[history,setHistory]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [form,setForm]=useState({}),[progress,setProgress]=useState({quantity:'',notes:'',confirmExcess:false,idempotencyKey:crypto.randomUUID()});
 const openManual=async task=>{setBusy(true);try{setCatalog((await api.get('/warehouse/catalog')).data);setForm({baseId:task?.baseId||'',tachoId:task?.tachoId||'',quantity:task?task.targetQty/(task.unit==='L'?1000:1):'',notes:task?.notes||'',requestedAt:task?.requestedAt?.slice(0,10)||new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Cordoba'}).format(new Date()),assignable:task?.assignable??true,idempotencyKey:crypto.randomUUID(),...(task?{expectedVersion:task.version}:{})});setEditing(task||{});setError('');}catch(e){toast.error(e.response?.data?.message||'No se pudo cargar el catálogo.');}finally{setBusy(false);}};
 const save=async(e,cancel=false)=>{e.preventDefault();if(busy)return;setBusy(true);try{const payload={...form,cancel};if(editing.id)await api.put('/warehouse/production/tasks/'+editing.id,payload);else await api.post('/warehouse/production/tasks',payload);setEditing(null);await onRefresh();}catch(e){setError(e.response?.data?.message||'No se pudo guardar.');}finally{setBusy(false);}};
 const action=async(task,type)=>{if(busy)return;setBusy(true);try{await api.post('/warehouse/production/tasks/'+task.id+'/actions',{action:type,expectedVersion:task.version,...(type==='start'?{idempotencyKey:crypto.randomUUID()}:progress)});setRecord(null);toast.success(type==='start'?'Tarea iniciada.':'Cantidad real registrada.');await onRefresh();}catch(e){setError(e.response?.data?.message||'No se pudo registrar.');if(e.response?.status===409)await onRefresh();}finally{setBusy(false);}};
 const openRecord=task=>{setRecord(task);setError('');setProgress({quantity:task.kind==='packaging'?Math.min(task.pendingQty,Math.floor((task.availableQty||0)/(task.capacity||1))):task.pendingQty/(task.unit==='L'?1000:1),notes:'',loss:'0',confirmExcess:false,idempotencyKey:crypto.randomUUID()});};
 const summary=data?.summary||{};
 const destinations=(catalog?.tachos??[]).filter(t=>t.active&&t.base_id===Number(form.baseId));
 return <section className="space-y-4 mt-5" aria-label="Producción pendiente"><header className="flex flex-wrap justify-between gap-3"><div><h2 className="font-black text-2xl">Producción pendiente</h2><p className="text-sm text-foreground/60">La planificación no es stock físico. Se registra sólo la cantidad realmente terminada.</p></div>{!employee&&<button className={button} disabled={busy} onClick={()=>openManual(null)}>Nueva producción</button>}</header>
 <div className={compactSummary?'grid grid-cols-1 sm:grid-cols-2 gap-3':'grid grid-cols-2 lg:grid-cols-4 gap-3'}>{(compactSummary
  ?[['Litros pendientes de elaborar',number(summary.pendingLiters)],['Unidades pendientes de envasar',number(summary.pendingUnits)]]
  :[['Litros pendientes de elaboración',number(summary.pendingLiters)],['Unidades pendientes de envasado',number(summary.pendingUnits)],['Productos base / presentaciones',number(summary.bases)+' / '+number(summary.presentations)],['Tareas pendientes / en proceso',number(summary.pendingTasks)+' / '+number(summary.inProgress)]]
 ).map(([title,value])=><article key={title} className="bg-surface rounded-xl border border-foreground/15 p-4"><p className="text-sm">{title}</p><strong className="text-2xl">{value}</strong></article>)}</div>
 {!!data?.shortages?.length&&<section className="rounded-2xl border border-amber-500/40 bg-surface p-4">
  <h3 className="font-black text-xl">Faltantes de abastecimiento</h3>
  <p className="text-sm text-foreground/70">Reponer stock terminado o revisar la configuración del catálogo.</p>
  {data.shortages.map(row=><article key={row.itemId} className="border-t border-foreground/10 py-3 mt-2 flex flex-wrap items-center justify-between gap-2">
   <div><h4 className="font-bold break-words">{row.productName}</h4>
    <p>Faltan <strong>{number(row.toProduce)} {row.unit}</strong> · Asignado {number(row.assignedStock)} de {number(row.quantity)} {row.unit}</p>
    <p className="text-sm text-foreground/70">{supplyLabels[row.reason]}</p></div>
   <OrderLink source={row} onNavigate={onNavigate}/>
  </article>)}
 </section>}
 {!!data?.tachos?.length&&<section className="rounded-2xl border border-foreground/15 bg-surface p-4">
  <h3 className="font-black">Saldos y pedidos por tacho</h3>
  <div className="grid gap-2 mt-2 sm:grid-cols-2 xl:grid-cols-3">
   {data.tachos.map(t=><article key={t.tachoId} className="rounded-xl border border-foreground/15 p-3">
    <h4 className="font-bold">{t.name}</h4><dl className="grid grid-cols-2 gap-1 text-sm">
     {[['Saldo',t.stockQty],['Disponible',t.availableQty],['Asignado',t.reservedQty],['Faltante',t.shortageQty]].map(([label,qty])=><div key={label}><dt>{label}</dt><dd className="font-bold">{number(qty/1000)} L</dd></div>)}
    </dl>
   </article>)}
  </div>
 </section>}
 {error&&!editing&&!record&&<p role="alert" className="text-red-600">{error}</p>}
 {['production','packaging'].map(kind=><section key={kind} className="bg-surface border border-foreground/15 rounded-2xl p-4"><h3 className="font-black text-xl">{kind==='production'?'Elaboración':'Envasado'}</h3>{!(data?.tasks||[]).some(t=>t.kind===kind)&&<p className="py-3 text-foreground/60">Sin tareas en este grupo.</p>}{(data?.tasks||[]).filter(t=>t.kind===kind).map(task=><article key={task.id} className="border-t border-foreground/10 py-4 space-y-2"><div className="flex flex-wrap justify-between gap-2"><h4 className="font-bold">#{task.id} · {task.name}</h4><span>{labels[task.status]} · {task.origin==='manual'?'Solicitud manual':'Necesidad automática'}</span></div><p>{amount(task,task.completedQty)} de {amount(task,task.targetQty)} {kind==='production'?task.unit:'unidades'} terminados · Pendiente: {amount(task,task.pendingQty)}</p>
 {kind==='packaging'&&<p>Capacidad: {number((task.capacity||0)/(task.unit==='L'?1000:1))} {task.unit} · Necesario: {number(task.pendingQty*(task.capacity||0)/(task.unit==='L'?1000:1))} {task.unit} · Disponible para esta tarea: {number((task.availableQty||0)/(task.unit==='L'?1000:1))} {task.unit}</p>}
 {task.unit==='L'&&<p className="text-sm">{kind==='production'?'Tacho de destino':'Tacho de origen'} · {task.tachoName||'Pendiente de configurar (saldo anterior)'}</p>}
 <p className="text-sm">Solicitada: {task.requestedAt} {task.origin==='manual'&&(task.assignable?'· Asignable a pedidos':'· Exclusiva para stock adicional')}</p>{task.notes&&<p>{task.notes}</p>}
 {!!task.sources?.length&&<details><summary className="cursor-pointer font-bold">Origen y pedidos asociados</summary>{task.sources.map((s,i)=><p className="text-sm py-1" key={i}><OrderLink source={s} onNavigate={onNavigate}/>{s.quantity!=null?' · '+number(s.quantity/(task.unit==='L'?1000:1))+' '+task.unit+' planificados':s.packagingUnits!=null?' · '+number(s.packagingUnits)+' unidades por envasar':''}</p>)}</details>}
 <div className="flex flex-wrap gap-2">{['pending','in_progress'].includes(task.status)&&<>{task.status==='pending'&&<button className={button} disabled={busy} onClick={()=>action(task,'start')}>Iniciar {kind==='production'?'elaboración':'envasado'}</button>}<button className={button+' bg-primary text-white'} disabled={busy} onClick={()=>openRecord(task)}>Registrar {kind==='production'?'elaboración':'envasado'} parcial / completo</button>{!employee&&task.origin==='manual'&&<button className={button} disabled={busy} onClick={()=>openManual(task)}>Editar / cancelar solicitud</button>}</>}<button className={button} onClick={async()=>{try{setHistory({task,rows:(await api.get('/warehouse/production/tasks/'+task.id+'/history')).data});}catch(e){toast.error('No se pudo cargar el historial.');}}}>Historial operativo</button></div></article>)}</section>)}
 {editing&&catalog&&<WarehouseModal title={editing.id?'Editar solicitud de producción':'Nueva producción'} onClose={()=>setEditing(null)} busy={busy}><Form initialZero={!editing.id} className="space-y-4" onSubmit={save}><label>Producto base<select required disabled={!!editing.id} className={input} value={form.baseId} onChange={e=>setForm({...form,baseId:e.target.value,tachoId:''})}><option value="">Seleccioná</option>{catalog.bases.filter(b=>b.active&&b.mode==='bulk').map(b=><option key={b.id} value={b.id}>{b.name} {b.variety} · {b.unit}</option>)}</select></label>{!!destinations.length&&<label>Tacho de destino<select required={!!form.tachoId||!editing.id} className={input} value={form.tachoId} onChange={e=>setForm({...form,tachoId:e.target.value})}><option value="">Seleccioná un tacho</option>{destinations.map(t=><option key={t.id} value={t.id}>{t.name} · Espacio libre {number((t.capacity_ml-t.stock_ml)/1000)} L</option>)}</select></label>}<label>Cantidad solicitada (L o unidad base)<Input required className={input} inputMode="decimal" value={form.quantity} onChange={e=>setForm({...form,quantity:e.target.value})}/></label><label>Fecha de solicitud<Input required className={input} type="date" value={form.requestedAt} onChange={e=>setForm({...form,requestedAt:e.target.value})}/></label><label>Observaciones<Input className={input} maxLength={2000} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})}/></label><label className="flex gap-2"><Input type="checkbox" checked={form.assignable} onChange={e=>setForm({...form,assignable:e.target.checked})}/>Permitir asignar esta planificación a pedidos</label><p className="text-sm">Solicitar o iniciar producción no incrementa stock. Cancelar conserva lo ya producido.</p>{error&&<p role="alert">{error}</p>}<div className="flex gap-2"><button type="submit" className={button} disabled={busy}>Guardar solicitud</button>{editing.id&&<button type="button" className={button} disabled={busy} onClick={e=>save(e,true)}>Cancelar solicitud restante</button>}</div></Form></WarehouseModal>}
 {record&&<WarehouseModal title={'Registrar avance · '+record.name} onClose={()=>setRecord(null)} busy={busy}><Form initialZero={true} className="space-y-4" onSubmit={e=>{e.preventDefault();return action(record,'record');}}><p>Pendiente: {amount(record,record.pendingQty)} {record.kind==='production'?record.unit:'unidades'}</p>{record.tachoName&&<p>{record.kind==='production'?'Tacho de destino':'Tacho de origen'} · {record.tachoName}</p>}<label>Cantidad realmente terminada<Input className={input} required {...(record.kind==='production'&&record.unit==='L'?{inputMode:'decimal'}:{type:'number',min:1,step:1})} value={progress.quantity} onChange={e=>setProgress({...progress,quantity:e.target.value,idempotencyKey:crypto.randomUUID()})}/></label>{record.kind==='packaging'&&<label>Merma ({record.unit})<Input className={input} inputMode={record.unit==='L'?'decimal':'numeric'} value={progress.loss} onChange={e=>setProgress({...progress,loss:e.target.value,idempotencyKey:crypto.randomUUID()})}/></label>}<label>Observaciones / justificación<Input className={input} maxLength={2000} value={progress.notes} onChange={e=>setProgress({...progress,notes:e.target.value,idempotencyKey:crypto.randomUUID()})}/></label><label className="flex gap-2"><Input type="checkbox" checked={progress.confirmExcess} onChange={e=>setProgress({...progress,confirmExcess:e.target.checked,idempotencyKey:crypto.randomUUID()})}/>Confirmo registrar un excedente real sobre lo solicitado</label>{error&&<p role="alert">{error}</p>}<button type="submit" className={button+' bg-primary text-white'} disabled={busy}>Registrar cantidad real</button></Form></WarehouseModal>}
 {history&&<WarehouseModal title={'Historial tarea #'+history.task.id} onClose={()=>setHistory(null)}>{history.rows.map(e=><article key={e.id} className="border-b py-3"><p>{e.occurred_at} · {e.operation} · Usuario {e.user_id||'sistema'}</p><p>{e.quantity?amount(history.task,e.quantity)+' '+(history.task.kind==='production'?history.task.unit:'unidades'):''} {e.notes}</p></article>)}</WarehouseModal>}
 </section>;
}

export function WarehouseProductionView({user,onNavigate}){
 const [data,setData]=useState(null),[error,setError]=useState(''),[history,setHistory]=useState(false),[page,setPage]=useState(1);
 const load=useCallback(async()=>{try{setData((await api.get('/warehouse/production/tasks',{params:{history,page}})).data);setError('');}catch(e){setError(e.response?.data?.message||'No se pudo cargar producción.');}},[history,page]);
 useEffect(()=>{load();const update=()=>{if(!document.hidden)load();};window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);return()=>{window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);};},[load]);
 return <main className="flex-1 min-w-0 p-4 md:p-8 pb-24"><div className="flex flex-wrap gap-2"><button className={button} onClick={load}>Actualizar</button><button className={button} onClick={()=>{setHistory(!history);setPage(1);}}>{history?'Ver tareas activas':'Ver historial de tareas'}</button></div>{error&&<p role="alert">{error}</p>}{data?<WarehouseProductionBoard data={data} employee={user.role==='EMPLEADO_GALPON'} onRefresh={load} onNavigate={onNavigate}/>:<p>Cargando producción…</p>}<div className="flex gap-2 mt-4"><button className={button} disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page}</span><button className={button} disabled={(data?.tasks.length||0)<100} onClick={()=>setPage(page+1)}>Siguiente</button></div></main>;
}
