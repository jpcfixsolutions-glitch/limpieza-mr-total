import {useCallback,useEffect,useRef,useState} from 'react';
import {Package} from 'lucide-react';
import {toast} from 'sonner';
import api from '../../services/api.js';
import {Input,Form} from './FormControls.jsx';
import {WarehouseModal} from './WarehouseModal.jsx';
import {SettingsSectionCard,SettingsItemCard,SettingsEmptyState} from './WarehouseSettingsCards.jsx';
import {catalogInput as input,catalogButton as button,catalogMoney as money,catalogNumber as number} from './WarehouseCatalogForms.jsx';

export function WarehouseContainerSettings(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[editing,setEditing]=useState(null);
 const load=useCallback(async()=>{try{const next=(await api.get('/warehouse/catalog')).data;setData(next);setError('');return next;}catch(e){setError(e.response?.data?.message||'No se pudieron cargar los envases.');}},[]);
 useEffect(()=>{load();},[load]);
 const linked=new Set(),archived=new Set();
 for(const p of data?.presentations||[]){const id=Number(p.cost_config?.container?.supplyId);if(id)(p.active?linked:archived).add(id);}
 const containers=(data?.supplies||[]).filter(s=>s.kind==='container'&&s.active&&(linked.has(s.id)||!archived.has(s.id)));
 const saved=row=>setData(previous=>({...previous,supplies:previous.supplies.some(s=>s.id===row.id)?previous.supplies.map(s=>s.id===row.id?{...s,...row}:s):[...previous.supplies,row],presentations:previous.presentations.map(p=>row.affectedPresentations?.find(next=>next.id===p.id)||p)}));
 return <SettingsSectionCard id="warehouse-containers-title" icon={Package} title="Envases" description="Costo y stock físico de los envases del Galpón." addLabel="Nuevo envase" onAdd={()=>setEditing({record:null})}>
  {error&&<p role="alert">{error}<button type="button" className={button+' ml-2'} onClick={load}>Reintentar</button></p>}
  {!data&&!error&&<p role="status">Cargando envases…</p>}
  {containers.map(s=><SettingsItemCard key={s.id} name={s.name} value={money(s.cost_cents)} valueLabel="Costo unitario" secondaryValue={number(s.stock_units)+' u.'} secondaryLabel="Stock" onEdit={()=>setEditing({record:s})}/>)}
  {data&&!containers.length&&<SettingsEmptyState icon={Package} title="Sin envases" description="Agregá un envase con el botón +."/>}
  {editing&&<ContainerEditor initial={editing.record} onClose={()=>setEditing(null)} onSaved={saved} reload={load}/>}
 </SettingsSectionCard>;
}

function ContainerEditor({initial,onClose,onSaved,reload}){
 const [record,setRecord]=useState(initial),[name,setName]=useState(''),[capacity,setCapacity]=useState(''),[cost,setCost]=useState(initial?.cost_cents==null?'':initial.cost_cents/100),[stock,setStock]=useState(initial?.stock_units??0);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[impact,setImpact]=useState(null);
 const lock=useRef(false),stockRequest=useRef(null);
 const payload=row=>({name:row?.name||name,kind:'container',capacity:row?row.capacity_ml/1000:capacity||0,model:row?.model||'',cost,trackStock:row?!!row.track_stock:true,active:row?!!row.active:true,expectedVersion:row?.version});
 async function save(event){
  event.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setError('');let current=record,metadataSaved=false;
  try{
   const cents=cost===''?null:Math.round(Number(cost)*100),changed=current&&cents!==current.cost_cents;
   if(changed&&!impact){setImpact((await api.post('/warehouse/catalog/impact/supply/'+current.id,payload(current))).data);return;}
   if(!current||changed){
    const body={...payload(current),...(impact?{impactToken:impact.token}:{})};
    const response=current?await api.put('/warehouse/catalog/supply/'+current.id,body):await api.post('/warehouse/catalog/supply',body);
    current={...current,...response.data};setRecord(current);onSaved(current);setImpact(null);metadataSaved=true;
   }
   if(Number(stock)!==current.stock_units){
    const signature=JSON.stringify([current.id,current.version,Number(stock)]);
    if(stockRequest.current?.signature!==signature)stockRequest.current={signature,body:{kind:'supply-adjust',supplyId:current.id,units:Number(stock),expectedVersion:current.version,reason:'Ajuste físico de envases desde Configuración',idempotencyKey:crypto.randomUUID()}};
    const result=(await api.post('/warehouse/catalog/operations',stockRequest.current.body)).data;
    if(result.duplicated){const next=await reload();current=next?.supplies.find(s=>s.id===current.id)||current;}
    else {const change=result.changes.find(c=>c.entity==='supply'&&c.id===current.id);current={...current,stock_units:change.after,version:change.version};}
    setRecord(current);onSaved(current);
   }
   toast.success('Envase guardado.');onClose();
  }catch(e){setImpact(null);setError((metadataSaved?'El costo y los datos del envase quedaron guardados. Falta actualizar el stock. ':'')+(e.response?.data?.message||'No se pudo guardar. Revisá los datos y reintentá.'));}
  finally{lock.current=false;setBusy(false);}
 }
 return <WarehouseModal title={record?'Editar envase':'Nuevo envase'} busy={busy} onClose={onClose}><Form initialZero={!initial} onSubmit={save} className="space-y-4">
  {record?<p className="font-bold">{record.name}</p>:<><label className="block font-bold text-sm">Nombre<Input autoFocus className={input} required maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label><label className="block font-bold text-sm">Capacidad (L) · opcional<Input className={input} type="number" min="0" step="0.001" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label></>}
  <label className="block font-bold text-sm">Precio de costo ($)<Input autoFocus={!!record} className={input} type="number" min="0" step="0.01" value={cost} onChange={e=>{setCost(e.target.value);setImpact(null);}}/></label>
  <label className="block font-bold text-sm">Stock (unidades)<Input className={input} required type="number" min="0" step="1" value={stock} onChange={e=>setStock(e.target.value)}/></label>
  {impact&&<div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2"><p className="font-bold">Revisá los costos de los productos asociados</p>{impact.changes.map(p=><p key={p.id} className="text-sm">{p.name}: {money(p.beforeCents)} → {money(p.afterCents)}</p>)}{!impact.changes.length&&<p className="text-sm">Este envase no tiene productos asociados.</p>}<p className="text-sm">Los precios de venta y el stock de productos se conservan.</p></div>}
  {error&&<p role="alert" className="text-red-600">{error}</p>}
  <div className="flex justify-end gap-2"><button type="button" className={button} disabled={busy} onClick={onClose}>Cancelar</button><button type="submit" className={button+' bg-primary text-white'} disabled={busy}>{busy?'Guardando…':impact?'Confirmar cambios':'Guardar'}</button></div>
 </Form></WarehouseModal>;
}
