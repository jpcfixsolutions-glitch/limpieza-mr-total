import {Input, Form} from './FormControls.jsx';
import { useRef, useState } from 'react';
import api from '../../services/api.js';
import {litersToMl} from '../../utils/warehouseVolume.js';
import { WarehouseModal } from './WarehouseModal.jsx';
export const catalogInput='w-full min-w-0 rounded-xl border border-foreground/20 bg-background p-2.5 mt-1';
export const catalogButton='rounded-xl border border-foreground/20 px-3 py-2 font-bold text-sm disabled:opacity-50';
export const catalogMoney=c=>c==null?'Pendiente':(c/100).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
export const catalogNumber=n=>Number(n||0).toLocaleString('es-AR',{maximumFractionDigits:3});
const dateNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Cordoba',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');

export function CatalogEditor({entity,record,data,onClose,onSaved,initialCategory,containerOnly=false,formulaOnly=false}) {
 const [form,setForm]=useState(()=>entity==='base'?{name:record?.name||'',category:record?.category||(formulaOnly?'':initialCategory||data.categories[0]||''),variety:record?.variety||'',description:record?.description||'',unit:record?.unit||'L',mode:record?.mode||'bulk',rawCost:record?.raw_cost_cents==null?'':record.raw_cost_cents/100,minStock:(record?.min_qty||0)/(record?.unit==='u'?1:1000),active:record?!!record.active:true,expectedVersion:record?.version}
  :{name:record?.name||'',kind:record?.kind||'container',capacity:(record?.capacity_ml||0)/1000,model:record?.model||'',cost:record?.cost_cents==null?'':record.cost_cents/100,trackStock:!!record?.track_stock,active:record?!!record.active:true,expectedVersion:record?.version});
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[impact,setImpact]=useState(null);const lock=useRef(false);
 const update=patch=>{setForm(f=>({...f,...patch}));setImpact(null);};
 const save=async e=>{e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);setError('');try{
  const costChanged=record&&(entity==='supply'?((form.cost===''?null:Math.round(Number(form.cost)*100))!==record.cost_cents):entity==='base'?((form.rawCost===''?null:Math.round(Number(form.rawCost)*100))!==record.raw_cost_cents):false);
  if(costChanged&&!impact){setImpact((await api.post('/warehouse/catalog/impact/'+entity+'/'+record.id,form)).data);return;}
  const payload={...form,...(impact?{impactToken:impact.token}:{})};
  const response=record?await api.put('/warehouse/catalog/'+entity+'/'+record.id,payload):await api.post('/warehouse/catalog/'+entity,payload);
  await onSaved({entity,record:response.data});
 }catch(e){setError(e.response?.data?.message||'No se pudo guardar.');setImpact(null);}finally{lock.current=false;setBusy(false);}};
 const field=(key,label,props={})=><label className="block text-sm font-bold">{label}<Input className={catalogInput} value={form[key]??''} onChange={e=>update({[key]:e.target.value})} {...props}/></label>;
 const select=(key,label,options)=><label className="block text-sm font-bold">{label}<select className={catalogInput} value={form[key]} onChange={e=>update({[key]:e.target.value})}>{options.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>;
 const title=formulaOnly?'Editar fórmula':containerOnly?(record?'Editar envase':'Nuevo envase'):(record?'Editar ':'Crear ')+({base:'producto base',supply:'envase o insumo'}[entity]);
 return <WarehouseModal title={title} onClose={onClose} busy={busy}><Form initialZero={!record} onSubmit={save} className="space-y-4"><fieldset disabled={busy} className="space-y-4">
  {field('name','Nombre',{required:true,maxLength:160})}
  {entity==='base'&&<>{!formulaOnly&&<div className="grid sm:grid-cols-2 gap-3">{field('category','Categoría',{list:'catalog-categories'})}{field('variety','Variedad / aroma')}{select('unit','Unidad base',[['L','Litros'],['u','Unidades']])}{select('mode','Modalidad',[['bulk','Producto a granel para envasar'],['purchased','Adquirido directamente envasado']])}{field('rawCost','Costo de materia prima por litro / unidad ($)',{type:'number',min:0,step:'0.01'})}{field('minStock','Stock mínimo',{type:'number',min:0,step:form.unit==='L'?'0.001':'1'})}</div>}{field('description','Descripción opcional')}</>}
  {entity==='supply'&&<><div className="grid sm:grid-cols-2 gap-3">{!containerOnly&&select('kind','Tipo',[['container','Envase'],['label','Etiqueta'],['wrap','Envoltorio'],['cap','Tapa'],['other','Otro']])}{field('model','Modelo')}{field('capacity','Capacidad (L)',{type:'number',min:0,step:'0.001'})}{field('cost','Costo unitario ($) · vacío = pendiente',{type:'number',min:0,step:'0.01'})}</div><label className="flex items-center gap-2"><Input type="checkbox" checked={form.trackStock} onChange={e=>update({trackStock:e.target.checked})}/>Controlar cantidades físicas de este insumo</label></>}
  {!formulaOnly&&<><datalist id="catalog-categories">{data.categories.map(c=><option key={c} value={c}/>)}</datalist><label className="flex gap-2 items-center"><Input type="checkbox" checked={form.active} onChange={e=>update({active:e.target.checked})}/>Activo</label></>}
  {impact&&<section className="rounded-xl bg-amber-100 text-amber-950 p-4"><h3 className="font-bold">Cambiará el costo de {impact.count} presentaciones</h3>{impact.changes.map(c=><p key={c.id}>{c.name}: {catalogMoney(c.beforeCents)} → {catalogMoney(c.afterCents)}</p>)}<p className="mt-2">Los precios de venta, stock y operaciones anteriores se conservan.</p></section>}
 </fieldset>{error&&<p role="alert" className="text-red-600">{error}</p>}<button type="submit" disabled={busy} className={catalogButton+' bg-primary text-white'}>{busy?'Guardando…':impact?'Confirmar costo y guardar':'Guardar'}</button></Form></WarehouseModal>;
}

export function CatalogOperationModal({data,initial={},employee=false,onClose,onSaved}) {
 const [form,setForm]=useState(()=>({kind:'production',baseId:'',presentationId:'',supplyId:'',tachoId:'',quantity:'',units:'',
  ...initial,reason:'',occurredAt:dateNow(),loss:'0',lossTachoId:'',batchCost:'',
  lines:initial.kind==='packaging'&&initial.presentationId?[{presentationId:initial.presentationId,units:initial.units||1}]:[],
  idempotencyKey:crypto.randomUUID()}));
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[costImpact,setCostImpact]=useState(null);
 const base=data.bases.find(b=>b.id===Number(form.baseId));
 const presentations=data.presentations.filter(p=>p.base_id===base?.id&&p.active);
 const tachos=(data.tachos??[]).filter(t=>t.base_id===base?.id&&t.active);
 const tacho=tachos.find(t=>t.id===Number(form.tachoId));
 const supplyKind=form.kind.startsWith('supply-');
 const packaging=form.kind==='packaging';
 const quantityInUnits=supplyKind||(!packaging&&!!form.presentationId);
 const factor=base?.unit==='L'?1000:1;
 const physical=base?.legacy_stock_qty??base?.stock_qty??0;
 const packagedOptions=presentations.filter(p=>!p.capacityPending&&base?.mode==='bulk');
 const groups=new Map();
 let validLines=form.lines.length>0;
 if(packaging)for(const line of form.lines){
  const p=packagedOptions.find(p=>p.id===Number(line.presentationId));
  const units=Number(line.units);
  if(!p||!Number.isSafeInteger(units)||units<1){validLines=false;continue;}
  const key=p.tacho_id||'legacy',source=tachos.find(t=>t.id===p.tacho_id);
  const group=groups.get(key)??{source,name:source?.name??'Saldo anterior',stock:source?.stock_ml??physical,consumed:0};
  group.consumed+=units*p.quantity_per_unit;
  groups.set(key,group);
 }
 const loss=base?.unit==='L'?litersToMl(form.loss):/^\d+$/.test(form.loss)?Number(form.loss):null;
 const lossGroup=groups.size===1?groups.values().next().value:groups.get(Number(form.lossTachoId)||form.lossTachoId);
 if(loss>0&&lossGroup)lossGroup.consumed+=loss;
 const poolExceeded=[...groups.values()].some(g=>!Number.isSafeInteger(g.consumed)||g.consumed>g.stock);
 const update=patch=>{
  setCostImpact(null);
  setError('');
  setForm(f=>({...f,...patch,idempotencyKey:crypto.randomUUID()}));
 };
 const save=async()=>{
  if(busy)return;
  setBusy(true);setError('');
  try{
   if(packaging&&(!validLines||loss===null||loss>0&&!lossGroup||poolExceeded)){
    setError('Revisá las presentaciones, los litros y el tacho de la merma antes de confirmar.');
    return;
   }
   if(!quantityInUnits&&!packaging&&base?.unit==='L'&&litersToMl(form.quantity)===null){
    setError('Indicá los litros con hasta tres decimales.');
    return;
   }
   const withCost=!employee&&form.kind==='production'&&form.batchCost!=='';
   if(withCost&&!costImpact){
    const quantity=base.unit==='L'?litersToMl(form.quantity)/1000:Number(form.quantity);
    const rawCost=Math.round(Number(form.batchCost)*100/quantity)/100;
    setCostImpact((await api.post('/warehouse/catalog/impact/base/'+base.id,{rawCost})).data);
    return;
   }
   const {kind,reason,occurredAt,idempotencyKey}=form;
   const body={kind,reason,occurredAt,idempotencyKey};
   if(supplyKind){
    const supply=data.supplies.find(s=>s.id===Number(form.supplyId));
    Object.assign(body,{supplyId:supply?.id,units:form.units,expectedVersion:supply?.version});
   }else if(packaging){
    Object.assign(body,{baseId:base.id,expectedVersion:base.version,loss:form.loss,lossTachoId:form.lossTachoId||undefined,
     tachoVersions:Object.fromEntries([...groups.values()].filter(g=>g.source).map(({source:s})=>[s.id,s.version])),
     lines:form.lines.map(l=>{const p=packagedOptions.find(p=>p.id===Number(l.presentationId));return {presentationId:p.id,units:Number(l.units),expectedVersion:p.version};})});
   }else if(form.presentationId){
    const p=presentations.find(p=>p.id===Number(form.presentationId));
    Object.assign(body,{presentationId:p.id,units:form.units,expectedVersion:p.version});
   }else {
    Object.assign(body,{baseId:base.id,quantity:form.quantity,expectedVersion:base.version,
     ...(tacho?{tachoId:tacho.id,expectedTachoVersion:tacho.version}:{}),
     ...(withCost?{batchCost:form.batchCost,costImpactToken:costImpact.token}:{})});
   }
   const {data:response}=await api.post('/warehouse/catalog/operations',body);
   await onSaved({changes:response.changes??[],balances:response.balances,refreshCatalog:response.refreshCatalog});
  }catch(e){setError(e.response?.data?.message||'No se pudo registrar.');}
  finally{setBusy(false);}
 };
 const field=(key,label,props={})=><label className="block font-bold text-sm">{label}
  <Input className={catalogInput} value={form[key]} onChange={e=>update({[key]:e.target.value})} {...props}/>
 </label>;
 const decimalProps=base?.unit==='L'?{inputMode:'decimal'}:{type:'number',min:0,step:1};
 const operations=[['production','Elaboración / reposición'],['packaging','Envasar producto'],['receipt','Ingreso de mercadería comprada'],
  ['loss','Merma'],['adjust','Corrección de conteo físico'],['supply-receipt','Ingreso de insumos'],['supply-loss','Merma de insumos'],['supply-adjust','Ajuste de insumos']];
 const changeKind=e=>update({kind:e.target.value,presentationId:'',tachoId:'',lines:[],loss:'0',lossTachoId:''});
 const showTacho=!!tachos.length&&!quantityInUnits&&!packaging&&form.kind!=='adjust';
 return <WarehouseModal title={packaging?'Envasar producto':'Registrar movimiento de inventario'} onClose={onClose} busy={busy}>
  <Form initialZero={!['adjust','supply-adjust'].includes(form.kind)} className="space-y-4" onSubmit={save}>
   <label className="block font-bold">Operación<select className={catalogInput} value={form.kind} onChange={changeKind}>
    {operations.map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select></label>
   {supplyKind ? <label>Insumo<select className={catalogInput} required value={form.supplyId} onChange={e=>update({supplyId:e.target.value})}>
    <option value="">Seleccioná</option>{data.supplies.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name} · {s.stock_units} unidades</option>)}
   </select></label> : <>
    <label className="block font-bold">Fórmula o producto base<select className={catalogInput} required value={form.baseId}
     onChange={e=>update({baseId:e.target.value,presentationId:'',tachoId:'',lines:[],lossTachoId:''})}>
     <option value="">Seleccioná</option>{data.bases.filter(b=>b.active&&(!packaging||b.mode==='bulk')).map(b=><option key={b.id} value={b.id}>{b.name} {b.variety}</option>)}
    </select></label>
    {packaging ? <>
     {form.lines.map((line,i)=>{
      const p=packagedOptions.find(p=>p.id===Number(line.presentationId)),source=tachos.find(t=>t.id===p?.tacho_id);
      return <div key={i} className="flex flex-wrap gap-2 items-end">
       <label className="grow min-w-0">Presentación<select className={catalogInput} required value={line.presentationId}
        onChange={e=>update({lines:form.lines.map((l,n)=>n===i?{...l,presentationId:e.target.value}:l),lossTachoId:''})}>
        <option value="">Seleccioná</option>{packagedOptions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
       </select></label>
       <label className="w-28">Unidades<Input className={catalogInput} type="number" required min="1" step="1" value={line.units}
        onChange={e=>update({lines:form.lines.map((l,n)=>n===i?{...l,units:e.target.value}:l)})}/></label>
       <button className={catalogButton} type="button" onClick={()=>update({lines:form.lines.filter((_,n)=>n!==i),lossTachoId:''})}>Quitar</button>
       {p&&base.unit==='L'&&<p className="w-full text-sm">{source?.name??'Tacho pendiente · saldo anterior'} · {catalogNumber(p.quantity_per_unit/1000)} L por unidad</p>}
      </div>;
     })}
     <button className={catalogButton} type="button" onClick={()=>update({lines:[...form.lines,{presentationId:'',units:1}]})}>Agregar presentación</button>
     {field('loss','Merma declarada ('+(base?.unit||'L')+')',decimalProps)}
     {loss>0&&groups.size>1&&<label>Tacho de la merma<select className={catalogInput} required value={form.lossTachoId} onChange={e=>update({lossTachoId:e.target.value})}>
      <option value="">Seleccioná</option>{[...groups].map(([id,g])=><option key={id} value={id}>{g.name}</option>)}
     </select></label>}
     {!!groups.size&&<div className="space-y-2 rounded-xl bg-primary/5 p-3 text-sm" aria-live="polite">
      {[...groups].map(([id,g])=><p key={id} className="font-bold">{g.name} · Consumo {catalogNumber(g.consumed/factor)} {base.unit} · {g.stock>=g.consumed
       ? 'Saldo resultante '+catalogNumber((g.stock-g.consumed)/factor)+' '+base.unit
       : 'Hay '+catalogNumber(g.stock/factor)+' '+base.unit+' y faltan '+catalogNumber((g.consumed-g.stock)/factor)+' '+base.unit}</p>)}
     </div>}
    </> : form.kind!=='production'&&<label className="block">Destino<select className={catalogInput}
     required={form.kind==='receipt'} value={form.presentationId} onChange={e=>update({presentationId:e.target.value,tachoId:''})}>
     <option value="">{form.kind==='receipt'?'Seleccioná presentación':base?.unit==='L'?'Líquido de la fórmula':'Producto a granel'}</option>
     {presentations.filter(p=>form.kind!=='receipt'||!p.tacho_id).map(p=><option key={p.id} value={p.id}>{p.name} · {p.stock_units} u.</option>)}
    </select></label>}
    {showTacho&&<label>Tacho<select className={catalogInput} value={form.tachoId} required={!base.tachoPending} onChange={e=>update({tachoId:e.target.value})}>
     <option value="">{base.tachoPending?'Saldo anterior sin asignar':'Seleccioná un tacho'}</option>
     {tachos.map(t=><option key={t.id} value={t.id}>{t.name} · {catalogNumber(t.stock_ml/1000)} L</option>)}
    </select></label>}
   </>}
   {!packaging&&(quantityInUnits?field('units',['adjust','supply-adjust'].includes(form.kind)?'Stock final en unidades':'Unidades',
    {type:'number',min:['adjust','supply-adjust'].includes(form.kind)?0:1,step:1,required:true}):field('quantity',
    (form.kind==='adjust'?'Stock final':'Cantidad')+' ('+(base?.unit||'L')+')',{...decimalProps,required:true}))}
   {!employee&&form.kind==='production'&&<>
    {field('batchCost','Costo total del lote ($) · opcional',{type:'number',min:0,step:'0.01'})}
    {costImpact&&<p className="bg-amber-100 text-amber-950 rounded-xl p-3">Costo unitario calculado del rendimiento real. Afecta {costImpact.count} presentaciones. Los precios de venta se conservan.</p>}
   </>}
   {field('occurredAt','Fecha y hora Córdoba',{type:'datetime-local',step:1,required:true})}
   {field('reason','Motivo / observaciones',{required:true,maxLength:2000})}
   {error&&<p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
   <button type="submit" className={catalogButton+' bg-primary text-white'} disabled={busy||packaging&&(!validLines||poolExceeded)}>{busy?'Registrando…':'Confirmar operación'}</button>
  </Form>
 </WarehouseModal>;
}
