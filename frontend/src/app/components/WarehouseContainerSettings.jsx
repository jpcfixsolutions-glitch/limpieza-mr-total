import {useMemo,useRef,useState} from 'react';
import {Package,Pencil,Plus,Trash2} from 'lucide-react';
import {toast} from 'sonner';
import api from '../../services/api.js';
import {Input,Form} from './FormControls.jsx';
import {WarehouseModal} from './WarehouseModal.jsx';
import {SettingsEmptyState} from './WarehouseSettingsCards.jsx';
import {catalogInput as input,catalogButton as button,catalogMoney as money,catalogNumber as number} from './WarehouseCatalogForms.jsx';

const primary=button+' bg-primary text-white';
const numericInput=input+' text-right tabular-nums';
const containerError=e=>e.response?.data?.message||'No se pudo guardar el envase. Podés reintentar.';

export function WarehouseContainerSettings({data,onClose,onSaved}){
 const [editing,setEditing]=useState(null);
 const containers=data.supplies.filter(s=>s.kind==='container'&&s.active);
 const linked=useMemo(()=>{
  const counts=new Map();
  for(const product of data.presentations){
   const id=product.cost_config?.container?.supplyId;
   if(id&&product.active)counts.set(id,(counts.get(id)??0)+1);
  }
  return counts;
 },[data.presentations]);

 return <>
  <WarehouseModal title="Envases" onClose={onClose}>
   <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
    <p className="text-sm text-foreground/65">Costo unitario y stock físico de los envases del Galpón.</p>
    <button type="button" className={primary+' inline-flex items-center gap-2'} onClick={()=>setEditing({record:null})}>
     <Plus size={16} aria-hidden="true"/>Nuevo envase
    </button>
   </div>
   <div className="grid gap-4 sm:grid-cols-2">
    {containers.map(s=><article key={s.id} className="min-w-0 rounded-2xl border border-foreground/15 p-4">
     <h3 className="font-bold break-words">{s.name}</h3>
     <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
      <div><dt className="text-xs text-foreground/65">Costo unitario</dt><dd className="font-bold tabular-nums">{money(s.cost_cents)}</dd></div>
      <div><dt className="text-xs text-foreground/65">Stock</dt><dd className="font-bold tabular-nums">{number(s.stock_units)} u.</dd></div>
     </dl>
     <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" className={button+' inline-flex items-center gap-2'} aria-label={'Editar '+s.name} onClick={()=>setEditing({record:s})}>
       <Pencil size={15} aria-hidden="true"/>Editar
      </button>
      <button type="button" className={button+' inline-flex items-center gap-2 text-primary'} disabled={s.stock_units>0}
       title={s.stock_units>0?'Registrá la salida para poder eliminar el envase.':undefined}
       aria-label={'Eliminar '+s.name} aria-describedby={s.stock_units>0?'container-stock-'+s.id:undefined}
       onClick={()=>setEditing({record:s,remove:true})}>
       <Trash2 size={15} aria-hidden="true"/>Eliminar
      </button>
     </div>
     {s.stock_units>0&&<p id={'container-stock-'+s.id} className="mt-2 text-xs text-foreground/65">Para eliminar, el stock debe estar en cero.</p>}
    </article>)}
   </div>
   {!containers.length&&<SettingsEmptyState icon={Package} title="Sin envases" description="Agregá un tipo de envase para asociarlo a un producto."/>}
  </WarehouseModal>
  {editing?.remove?<RemoveContainer record={editing.record} linked={linked.get(editing.record.id)??0}
   onClose={()=>setEditing(null)} onSaved={onSaved}/>:
   editing&&<ContainerEditor record={editing.record} onClose={()=>setEditing(null)} onSaved={onSaved}/>}
 </>;
}

function ContainerEditor({record,onClose,onSaved}){
 const [name,setName]=useState(record?.name??'');
 const [capacity,setCapacity]=useState('');
 const [cost,setCost]=useState(record?.cost_cents==null?'':record.cost_cents/100);
 const [stock,setStock]=useState(record?.stock_units??0);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [impact,setImpact]=useState(null);
 const saveKey=useRef(crypto.randomUUID());

 function change(setter,value){
  setter(value);
  saveKey.current=crypto.randomUUID();
  setError('');
 }

 async function save(){
  setBusy(true);
  setError('');
  try{
   const body={
    name:name.trim(),kind:'container',capacity:record?record.capacity_ml/1000:capacity||0,model:record?.model??'',
    cost,trackStock:record?!!record.track_stock:true,
    expectedVersion:record?.version,stockUnits:stock,saveKey:saveKey.current,impactToken:impact?.token,
   };
   const {data}=record?await api.put('/warehouse/catalog/supply/'+record.id,body):await api.post('/warehouse/catalog/supply',body);
   if(data.requiresConfirmation){
    setImpact(data.impact);
    return;
   }
   onSaved(data);
   toast.success('Envase guardado.');
   onClose();
  }catch(e){setError(containerError(e));}
  finally{setBusy(false);}
 }

 return <WarehouseModal title={record?'Editar envase':'Nuevo envase'} onClose={onClose} busy={busy} compact>
  <Form onSubmit={save}>
   <label className="block max-w-sm text-sm font-bold">Nombre
    <Input autoFocus className={input} required maxLength={160} value={name} onChange={e=>change(setName,e.target.value)}/>
   </label>
   <div className="mt-5 flex flex-wrap gap-x-5 gap-y-4">
    {!record&&<label className="block w-full max-w-36 text-sm font-bold">Capacidad (L)
     <Input className={numericInput} type="number" min="0" step="0.001" value={capacity} onChange={e=>change(setCapacity,e.target.value)}/>
    </label>}
    <label className="block w-full max-w-36 text-sm font-bold">Precio de costo ($)
     <Input className={numericInput} type="number" min="0" step="0.01" value={cost}
      onChange={e=>{change(setCost,e.target.value);setImpact(null);}}/>
    </label>
    <label className="block w-full max-w-36 text-sm font-bold">Stock (unidades)
     <Input required className={numericInput} type="number" min="0" step="1" value={stock} onChange={e=>change(setStock,e.target.value)}/>
    </label>
   </div>
   {impact&&<section className="mt-6 space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3" aria-live="polite">
    <h3 className="font-bold">Revisá los costos de los productos asociados</h3>
    {impact.changes.map(p=><p key={p.id} className="text-sm">{p.name} · {money(p.beforeCents)} → {money(p.afterCents)}</p>)}
    <p className="text-sm">Este cambio actualiza el costo vigente de los productos asociados.</p>
   </section>}
   {error&&<p role="alert" className="mt-4 text-sm text-primary">{error}</p>}
   <div className="mt-6 flex justify-end gap-3 border-t border-foreground/12 pt-4">
    <button type="button" className={button} onClick={onClose}>Cancelar</button>
    <button type="submit" className={primary}>{busy?'Guardando…':impact?'Confirmar cambios':'Guardar'}</button>
   </div>
  </Form>
 </WarehouseModal>;
}

function RemoveContainer({record,linked,onClose,onSaved}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');

 async function remove(){
  setBusy(true);
  setError('');
  try{
   const {data}=await api.delete('/warehouse/catalog/containers/'+record.id,{data:{expectedVersion:record.version}});
   onSaved(data);
   toast.success('Envase eliminado.');
   onClose();
  }catch(e){setError(e.response?.data?.message||'No se pudo eliminar el envase. Podés reintentar.');}
  finally{setBusy(false);}
 }

 return <WarehouseModal title="Eliminar envase" onClose={onClose} busy={busy} compact>
  <Form onSubmit={remove} destructive className="space-y-4">
   <p>¿Querés quitar <strong>{record.name}</strong> del catálogo de envases?</p>
   {linked>0&&<p className="text-sm text-foreground/75">{linked===1?'Hay un producto asociado. Para volver a envasarlo, seleccioná otro envase.':
    `Hay ${linked} productos asociados. Para volver a envasarlos, seleccioná otro envase en cada uno.`}</p>}
   {error&&<p role="alert" className="text-sm text-primary">{error}</p>}
   <div className="mt-6 flex justify-end gap-3 border-t border-foreground/12 pt-4">
    <button type="button" className={button} onClick={onClose}>Cancelar</button>
    <button type="submit" className={primary}>{busy?'Eliminando…':'Eliminar envase'}</button>
   </div>
  </Form>
 </WarehouseModal>;
}
