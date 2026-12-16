import {useEffect, useState} from 'react';
import {toast} from 'sonner';
import api from '../../services/api.js';
import {litersToMl} from '../../utils/warehouseVolume.js';
import {Form, Input} from './FormControls.jsx';
import {WarehouseModal} from './WarehouseModal.jsx';
import {catalogButton as button, catalogInput as input, catalogNumber as number} from './WarehouseCatalogForms.jsx';

const card = 'min-w-0 rounded-2xl border border-foreground/15 bg-surface p-4';
const primary = button+' bg-primary text-white';
const ml = value => `${number(value / 1000)} L`;
const formulaName = base => [base?.name, base?.variety].filter(Boolean).join(' · ');
const searchKey = text => text.toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu, '');
const kinds = {initial:'Carga inicial', allocation:'Asignación de saldo anterior', receipt:'Reposición', production:'Elaboración', loss:'Salida manual', packaging:'Envasado'};

function TachoForm({mode, tacho, formulas, presentations, defaultBase, onClose, onSaved}) {
  const [draft, setDraft] = useState(() => ({name:tacho?.name??'', baseId:tacho?.base_id??defaultBase??(formulas.length?'':'new'), formulaName:'',
    capacity:tacho ? tacho.capacity_ml/1000 : '', minStock:(tacho?.min_stock_ml??0)/1000,
    initial:'0', allocation:'0', quantity:'', reason:'', links:[], key:crypto.randomUUID()}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const base = formulas.find(row => row.id === Number(draft.baseId));
  const newFormula = draft.baseId==='new';
  const pending = presentations.filter(p=>p.active&&p.tachoPending&&p.base_id===base?.id);
  const physical = mode === 'receipt' || mode === 'loss';
  const archive = mode === 'archive';
  const sign = mode === 'loss' ? -1 : 1;
  const amount = litersToMl(draft.quantity);
  const capacity = litersToMl(draft.capacity);
  const minStock = litersToMl(draft.minStock);
  const after = amount === null || !tacho ? null : tacho.stock_ml + sign * amount;
  const bounds = after === null || after < 0 || after > (tacho?.capacity_ml??0);
  const change = (key, value) => {
    setError('');
    setDraft(previous => ({...previous, [key]:value, key:crypto.randomUUID(), ...(key==='baseId'?{allocation:'0',links:[]}:{})}));
  };
  const field = (key, label, props = {}) => <label className="block text-sm font-bold">{label}
    <Input className={input} value={draft[key]} onChange={e=>change(key,e.target.value)} {...props}/>
  </label>;
  const submit = async () => {
    if (busy) return;
    setError('');
    if (physical && (!amount || bounds)) {
      setError(!amount ? 'Indicá una cantidad positiva de hasta tres decimales.' :
        after < 0 ? `Hay ${ml(tacho.stock_ml)} y faltan ${ml(-after)}.` : `Espacio libre: ${ml(tacho.capacity_ml-tacho.stock_ml)}.`);
      return;
    }
    if (!physical && !archive) {
      if (!capacity || minStock===null || litersToMl(draft.initial)===null || litersToMl(draft.allocation)===null) {
        setError('Indicá una capacidad positiva y cantidades con hasta tres decimales.');
        return;
      }
      if (minStock>capacity) {
        setError(`El stock mínimo puede ser de hasta ${ml(capacity)}.`);
        return;
      }
    }
    setBusy(true);
    try {
      const key = draft.key;
      if (physical) {
        await api.post('/warehouse/catalog/operations', {kind:mode,tachoId:tacho.id,quantity:draft.quantity,
          reason:draft.reason,expectedTachoVersion:tacho.version,idempotencyKey:key});
      } else {
        const formula = newFormula ? {formulaName:draft.formulaName} : {baseId:Number(draft.baseId)};
        const payload = archive ? {archive:true} : {name:draft.name,...formula,capacity:draft.capacity,minStock:draft.minStock,
          initial:draft.initial,legacyAllocation:draft.allocation,expectedFormulaVersion:base?.version,
          links:pending.filter(p=>draft.links.includes(p.id)).map(p=>({id:p.id,expectedVersion:p.version}))};
        const body = {...payload,idempotencyKey:key,expectedVersion:tacho?.version};
        if (tacho) await api.put(`/warehouse/catalog/tachos/${tacho.id}`,body);
        else await api.post('/warehouse/catalog/tachos',body);
      }
      await onSaved(mode);
    } catch (e) {
      setError(e.response?.data?.message || 'No se pudo guardar. Podés reintentar con los mismos datos.');
    } finally {
      setBusy(false);
    }
  };
  const title = {new:'Nuevo tacho',edit:'Editar tacho',receipt:'Reponer litros',loss:'Registrar salida',archive:'Archivar tacho'}[mode];
  return <WarehouseModal title={title} onClose={onClose} busy={busy}>
    <Form className="space-y-4" onSubmit={submit}>
      {archive ? <p>¿Archivar {tacho.name}? Su historial seguirá disponible.</p> : physical ? <>
        <p>{tacho.name} · Saldo actual {ml(tacho.stock_ml)}</p>
        {field('quantity','Cantidad (L)',{inputMode:'decimal',required:true,autoFocus:true})}
        {field('reason','Motivo',{required:true,maxLength:2000})}
        {after !== null && <p aria-live="polite" className={bounds?'text-red-700 dark:text-red-300':'font-bold'}>
          {after < 0 ? `Faltan ${ml(-after)}` : after > tacho.capacity_ml ? `Supera la capacidad en ${ml(after-tacho.capacity_ml)}` : `Saldo después de guardar: ${ml(after)}`}
        </p>}
      </> : <>
        {field('name','Nombre',{required:true,maxLength:160,autoFocus:true})}
        <label className="block text-sm font-bold">Fórmula<select className={input} required disabled={!!tacho} value={draft.baseId} onChange={e=>change('baseId',e.target.value)}>
          <option value="">Seleccioná una fórmula</option>
          {formulas.map(row=><option key={row.id} value={row.id}>{formulaName(row)}</option>)}
          {!tacho && <option value="new">Crear una fórmula</option>}
        </select></label>
        {newFormula && field('formulaName','Nombre de la fórmula',{required:true,maxLength:160})}
        {base?.description && <p className="text-sm text-foreground/70">{base.description}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {field('capacity','Capacidad total del tacho (L)',{required:true,inputMode:'decimal'})}
          <div>
            {field('minStock','Stock mínimo (L)',{required:true,inputMode:'decimal','aria-describedby':capacity?'tacho-stock-minimum-hint':undefined})}
            {!!capacity && <p id="tacho-stock-minimum-hint" className="mt-1 text-sm text-foreground/70">Máximo {ml(capacity)}</p>}
          </div>
        </div>
        {!tacho && field('initial','Carga inicial nueva (L)',{required:true,inputMode:'decimal'})}
        {base?.legacy_stock_qty > 0 && <div className="rounded-xl bg-primary/5 p-3 space-y-2">
          <p className="text-sm">Saldo anterior sin asignar: {ml(base.legacy_stock_qty)}. Confirmá los litros que corresponden a este tacho.</p>
          {field('allocation','Asignar del saldo anterior (L)',{required:true,inputMode:'decimal'})}
        </div>}
        {!!pending.length && <details open><summary className="cursor-pointer font-bold">Vincular presentaciones pendientes</summary>
          {pending.map(p=><label key={p.id} className="flex gap-2 py-1 text-sm">
            <Input type="checkbox" checked={draft.links.includes(p.id)} onChange={e=>change('links',e.target.checked?[...draft.links,p.id]:draft.links.filter(id=>id!==p.id))}/>{p.name}
          </label>)}
        </details>}
      </>}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={button} onClick={onClose}>Cancelar</button>
        <button type="submit" className={primary} disabled={busy}>{busy?'Guardando…':archive?'Confirmar archivo':'Guardar'}</button>
      </div>
    </Form>
  </WarehouseModal>;
}

function TachoHistory({tacho, onClose}) {
  const [page,setPage] = useState(1);
  const [attempt,setAttempt] = useState(0);
  const [history,setHistory] = useState({});
  useEffect(() => {
    let active = true;
    api.get(`/warehouse/catalog/tachos/${tacho.id}/history`,{params:{page}})
      .then(({data}) => { if (active) setHistory({page,attempt,rows:data.rows}); })
      .catch(e => { if (active) setHistory({page,attempt,error:e.response?.data?.message||'No se pudo cargar el historial.'}); });
    return () => { active = false; };
  }, [tacho.id,page,attempt]);
  const current = history.page===page && history.attempt===attempt;
  return <WarehouseModal title={'Historial · '+tacho.name} onClose={onClose}>
    {!current && <p role="status">Cargando historial…</p>}
    {current && history.error && <p role="alert">{history.error} <button className={button} onClick={()=>setAttempt(attempt+1)}>Reintentar</button></p>}
    {current && history.rows?.length===0 && <p>Todavía no hay movimientos.</p>}
    {current && history.rows?.map(row=><article key={row.id} className="space-y-1 border-b border-foreground/15 py-3">
      <h4 className="font-bold">{kinds[row.kind]||row.kind} · {row.after_ml>row.before_ml?'+':'−'}{ml(row.quantity_ml)}</h4>
      <p className="text-sm">{row.occurred_at} · {row.user_name || (row.user_id ? `Usuario #${row.user_id}` : 'Sistema')}</p>
      <p>{row.reason} · {ml(row.before_ml)} → {ml(row.after_ml)}</p>
      {row.details?.presentations?.map(item=><p key={item.presentationId} className="text-sm">{item.name} · {item.units} u. de {ml(item.volumePerUnitMl)}</p>)}
      {!!row.details?.lossMl && <p className="text-sm">Merma: {ml(row.details.lossMl)}</p>}
    </article>)}
    {current && (page>1||history.rows?.length===50) && <nav aria-label="Páginas del historial" className="flex gap-2 mt-4">
      <button className={button} disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</button>
      <button className={button} disabled={history.rows?.length!==50} onClick={()=>setPage(page+1)}>Siguiente</button>
    </nav>}
  </WarehouseModal>;
}

export function WarehouseTachos({data, employee, onEdit, onRefresh, onOperation}) {
  const [search,setSearch] = useState('');
  const [archived,setArchived] = useState(false);
  const [detailId,setDetailId] = useState(null);
  const [form,setForm] = useState(null);
  const [history,setHistory] = useState(false);
  const formulas = data.bases.filter(b=>b.mode==='bulk'&&b.unit==='L'&&b.active);
  const byId = new Map(data.bases.map(b=>[b.id,b]));
  const tachos = data.tachos??[];
  const detail = tachos.find(t=>t.id===detailId);
  const linked = id => data.presentations.filter(p=>p.tacho_id===id);
  const matches = tachos.filter(t=>(archived?!t.active:t.active) && searchKey(`${t.name} ${formulaName(byId.get(t.base_id))}`).includes(searchKey(search.trim())));
  const pending = formulas.filter(b=>b.tachoPending);
  const saved = async mode => {
    setForm(null);
    if (mode==='archive') { setDetailId(null); setArchived(true); }
    await onRefresh();
    toast.success(mode==='archive'?'Tacho archivado.':'Tacho actualizado.');
  };
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-2">
      <label className="grow min-w-0 text-sm font-bold">Buscar tacho<Input type="search" className={input} placeholder="Nombre o fórmula" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {!employee && <button type="button" className={primary} onClick={()=>setForm({mode:'new'})}>Nuevo tacho</button>}
    </div>
    {!employee && <button type="button" className={button} aria-pressed={archived} onClick={()=>setArchived(!archived)}>{archived?'Ver activos':'Ver archivados'}</button>}
    {!matches.length && <p className={card}>{search?'No se encontraron tachos para esa búsqueda.':archived?'No hay tachos archivados.':'Todavía no hay tachos activos.'}</p>}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {matches.map(t=><button key={t.id} type="button" onClick={()=>setDetailId(t.id)} className={`${card} text-left space-y-2 hover:border-primary focus-visible:outline-2 focus-visible:outline-primary`}>
        <span className="block break-words text-lg font-black">{t.name}</span>
        <span className="block text-sm text-foreground/70">{formulaName(byId.get(t.base_id))}</span>
        <span className="flex flex-wrap justify-between gap-1 font-bold"><span>{ml(t.stock_ml)} / {ml(t.capacity_ml)}</span>
          <span>{!t.active?'Archivado':t.stock_ml===0?'Vacío':t.stock_ml===t.capacity_ml?'Lleno':''}</span></span>
        <progress className="block w-full h-2 accent-primary" value={t.stock_ml} max={t.capacity_ml} aria-label={'Nivel de '+t.name}/>
        {!!t.active && t.stock_ml<t.min_stock_ml && <span className="block text-sm font-bold text-amber-700 dark:text-amber-300">Bajo el mínimo de {ml(t.min_stock_ml)}</span>}
        <span className="block text-sm">{linked(t.id).filter(p=>p.active).length} presentaciones activas</span>
      </button>)}
    </div>
    {!!pending.length && <section className={card} aria-label="Tachos pendientes de configurar">
      <h3 className="font-black">Pendientes de configurar</h3>
      {pending.map(base=><div className="space-y-2 border-t border-foreground/15 py-3" key={base.id}>
        <h4 className="break-words font-bold">{formulaName(base)}</h4>
        <p className="text-sm">Saldo anterior sin asignar: {ml(base.legacy_stock_qty)}</p>
        {!employee && <div className="flex flex-wrap gap-2"><button className={button} onClick={()=>setForm({mode:'new',defaultBase:base.id})}>Agregar tacho a la fórmula</button>
          <button className={button} onClick={()=>onEdit({entity:'base',record:base,formulaOnly:true})}>Editar fórmula</button></div>}
        <ul>{data.presentations.filter(p=>p.active&&p.base_id===base.id&&p.tachoPending).map(p=><li className="flex flex-wrap items-center gap-2 py-1 text-sm" key={p.id}>
          {p.name}{!employee && tachos.some(t=>t.base_id===base.id&&t.active) && <button className={button} onClick={()=>onEdit({entity:'presentation',record:p})}>Vincular tacho</button>}
        </li>)}</ul>
      </div>)}
    </section>}
    {detail && <WarehouseModal title={detail.name} onClose={()=>{setDetailId(null);setHistory(false);}}>
      <div className="space-y-4">
        <div><strong>Fórmula</strong><p>{formulaName(byId.get(detail.base_id))}</p><p className="text-sm">{[byId.get(detail.base_id)?.category,byId.get(detail.base_id)?.description].filter(Boolean).join(' · ')}</p></div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[['Capacidad total',detail.capacity_ml],['Litros actuales',detail.stock_ml],['Espacio libre',detail.capacity_ml-detail.stock_ml],['Stock mínimo',detail.min_stock_ml??0]].map(([label,value])=><div key={label}><dt className="text-sm">{label}</dt><dd className="text-lg font-black">{ml(value)}</dd></div>)}</dl>
        <div><h4 className="font-bold">Presentaciones vinculadas</h4>
          {linked(detail.id).length===0 && <p className="text-sm">Sin presentaciones vinculadas.</p>}
          <ul>{linked(detail.id).map(p=><li key={p.id} className="py-1 text-sm break-words">{p.name} · {p.capacityPending?'Contenido pendiente':ml(p.quantity_per_unit)} por unidad · {p.stock_units} u. envasadas{p.active?'':' · Archivada'}{!employee && p.active && <button className={button+' ml-2'} onClick={()=>onEdit({entity:'presentation',record:p})}>Cambiar vínculo</button>}</li>)}</ul>
        </div>
        <div className="flex flex-wrap gap-2">
          {Boolean(detail.active) && <>
            <button className={primary} onClick={()=>setForm({mode:'receipt'})}>Reponer litros</button>
            <button className={button} onClick={()=>setForm({mode:'loss'})}>Registrar salida</button>
            {linked(detail.id).some(p=>p.active&&!p.capacityPending) && <button className={button} onClick={()=>onOperation({kind:'packaging',baseId:detail.base_id,presentationId:linked(detail.id).find(p=>p.active&&!p.capacityPending).id})}>Envasar</button>}
            {!employee && <><button className={button} onClick={()=>setForm({mode:'edit'})}>Editar</button><button className={button} onClick={()=>onEdit({entity:'base',record:byId.get(detail.base_id),formulaOnly:true})}>Editar fórmula</button>
              <button className={button} disabled={!!detail.stock_ml||linked(detail.id).some(p=>p.active)} onClick={()=>setForm({mode:'archive'})}>Archivar</button></>}
          </>}
          <button className={button} onClick={()=>setHistory(true)}>Historial</button>
        </div>
        {!employee && detail.active && (detail.stock_ml>0||linked(detail.id).some(p=>p.active)) && <p className="text-sm text-foreground/70">Para archivar, vaciá el tacho y reasigná sus presentaciones activas.</p>}
      </div>
    </WarehouseModal>}
    {form && <TachoForm {...form} tacho={form.mode==='new'?null:detail} formulas={formulas} presentations={data.presentations} onClose={()=>setForm(null)} onSaved={saved}/>}
    {history && detail && <TachoHistory tacho={detail} onClose={()=>setHistory(false)}/>}
  </div>;
}
