import {useState} from 'react';
import {WarehouseModal} from './WarehouseModal.jsx';
import {WarehouseProductMovements} from './WarehouseProductMovements.jsx';
import {catalogButton as button,catalogMoney as money,catalogNumber as number} from './WarehouseCatalogForms.jsx';

const price=value=>value==null?'Sin configurar':money(value);
const code=p=>p.barcode||p.code||'Sin código';
const pack=p=>p.packTypeName ? p.packTypeName+' · '+number(p.pack_units)+' u.' : number(p.pack_units)+' u.';
function QuantityPrices({rules=[],limit=rules.length}){
 return rules.length ? <ul className="space-y-1 text-xs">
  {rules.slice(0,limit).map(rule=><li key={rule.name}>
   <strong className="break-words">{rule.name}</strong>
   <span className="block text-foreground/70">Desde {number(rule.minQuantity)} {rule.kind==='packs'?(rule.minQuantity===1?'bulto':'bultos'):(rule.minQuantity===1?'unidad':'unidades')} · <span className="whitespace-nowrap tabular-nums">{money(rule.priceCents)} / {rule.kind==='packs'?'bulto':'u.'}</span></span>
  </li>)}
 </ul> : <span className="text-foreground/60">—</span>;
}
export function WarehouseCommercialCatalog({data,groups,employee,onEdit,onOperation,onHistory}){
 const [detailId,setDetailId]=useState(null),[movementProduct,setMovementProduct]=useState(null),detail=data.presentations.find(p=>p.id===detailId);
 const byBase=new Map(data.bases.map(b=>[b.id,b]));
 const byTacho=new Map((data.tachos??[]).map(t=>[t.id,t]));
 const physicalBases=data.bases.filter(b=>b.active&&b.mode==='bulk'&&b.unit==='L');
 const bulk=(p,interactive=true)=>{const base=byBase.get(p.base_id);if(!base||p.capacityPending||p.bulkLinkPending)return <span className="text-foreground/60">Sin configurar</span>;if(base.mode!=='bulk'||base.unit!=='L')return <span className="text-foreground/60">No aplica</span>;
  const tacho=byTacho.get(p.tacho_id);
  if(tacho)return <><strong>{number(tacho.stock_ml/1000)} L</strong><span className="block text-xs text-foreground/70">{tacho.name}</span></>;
  const pending=base.legacy_stock_qty??base.stock_qty;
  return <><button type="button" disabled={!p.active||!interactive} title={'Saldo anterior de '+base.name} onClick={()=>onOperation({kind:'adjust',baseId:base.id,quantity:pending/1000})} className="font-bold underline decoration-dotted underline-offset-4 disabled:no-underline">{number(pending/1000)} L</button><span className="block text-xs text-foreground/70">Tacho pendiente</span></>;
 };
 return <>
  <div className="space-y-4 lg:hidden">{[...groups].map(([family,rows])=><section key={family}>
   <h2 className="mb-2 text-sm font-black text-primary">{family}</h2>
   <ul className="space-y-2">{rows.map(p=><li key={p.id} className="rounded-xl border border-foreground/15 bg-surface p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
     <div className="min-w-0"><h3 className="font-bold break-words">{p.name}</h3><p className="break-all text-xs text-foreground/65">{code(p)}</p></div>
     <span className="rounded-md bg-primary/10 px-2 py-1 text-xs font-bold">{pack(p)} por bulto</span>
    </div>
    <p className="mt-2 text-sm"><strong className="tabular-nums">{number(p.stock_units)} u.</strong> envasadas{p.initialStockPending?' · Carga inicial pendiente':''}</p>
    {!employee&&<dl className="mt-2 grid grid-cols-2 gap-2 text-sm"><div><dt className="text-xs text-foreground/65">Costo por unidad</dt><dd className="font-bold tabular-nums">{price(p.cost?.unitCents)}</dd></div>
     <div><dt className="text-xs text-foreground/65">Precio por unidad</dt><dd className="font-bold tabular-nums">{price(p.retail_cents)}</dd></div></dl>}
    <div className="mt-3 flex flex-wrap items-center gap-2">
     <button type="button" className={button} onClick={()=>setDetailId(p.id)}>Detalle</button>
     {!employee&&<button type="button" className={button+' text-primary'} onClick={()=>onEdit({entity:'presentation',record:p})}>Editar</button>}
    </div>
   </li>)}</ul>
  </section>)}</div>
  {groups.size>0&&<div className="hidden lg:block overflow-x-auto rounded-xl border border-foreground/15 bg-surface"><table className="w-full text-sm"><thead className="bg-background"><tr>{['Descripción','Código','Bulto',...(!employee?['Costo por unidad','Precio por unidad','Precios por cantidad']:[]),'Tacho / saldo','Acción'].map(label=><th key={label} className="p-2 text-left font-bold whitespace-nowrap">{label}</th>)}</tr></thead>
   <tbody>{[...groups].map(([family,rows])=><Group key={family} title={family} span={employee?5:8}>{rows.map(p=><tr key={p.id} className="border-t border-foreground/10 align-top">
    <td className="p-2 min-w-56"><button type="button" onClick={()=>setDetailId(p.id)} className="text-left font-semibold hover:text-primary">{p.name}</button>{!p.active&&<span className="ml-2 text-xs">Archivado</span>}<span className="block text-xs text-foreground/60">{number(p.stock_units)} u. envasadas{p.initialStockPending?' · Carga inicial pendiente':''}{p.capacityPending?' · Capacidad sin confirmar':''}</span></td>
    <td className="p-2 break-all font-mono text-xs">{code(p)}</td><td className="p-2">{pack(p)}</td>
    {!employee&&<><td className="p-2 whitespace-nowrap tabular-nums"><button type="button" onClick={()=>onEdit({entity:'presentation',record:p})} className="text-primary font-semibold underline decoration-dotted">{price(p.cost?.unitCents)}</button></td>
     <td className="p-2 whitespace-nowrap tabular-nums">{price(p.retail_cents)}</td>
     <td className="p-2"><QuantityPrices rules={p.quantityPrices} limit={2}/>{p.quantityPrices?.length>2&&<button type="button" className="mt-1 text-xs font-bold text-primary underline" onClick={()=>setDetailId(p.id)}>Ver todos</button>}</td></>}
    <td className="p-2 whitespace-nowrap">{bulk(p)}</td><td className="p-2"><div className="flex items-center gap-2">{!employee&&<button type="button" className="font-bold text-primary" onClick={()=>onEdit({entity:'presentation',record:p})}>Editar</button>}<button type="button" className={button} onClick={()=>setDetailId(p.id)}>Detalle</button></div></td>
   </tr>)}</Group>)}</tbody></table></div>}
  {detail&&<WarehouseModal title={detail.name} onClose={()=>setDetailId(null)}><div className="space-y-4"><p className="text-sm">{[detail.category,detail.family!==detail.category&&detail.family,code(detail),pack(detail)+' por bulto'].filter(Boolean).join(' · ')}</p><p>Presentación: {detail.capacityPending?'Capacidad sin configurar':number(detail.volume)+' '+detail.unit}</p>
   <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">{[['Envasadas',detail.stock_units],['Reservadas',detail.reserved_units||0],['Disponibles',detail.available_units??detail.stock_units],['Pendientes',detail.pending_units||0]].map(([label,value])=><div key={label}><dt className="text-sm text-foreground/60">{label}</dt><dd className="font-black text-xl">{number(value)} u.</dd></div>)}</dl>
   {detail.mode==='bulk' && detail.unit==='L' && <div>Tacho de origen: {bulk(detail)}</div>}
   {detail.mode==='bulk' && <details className="text-sm"><summary className="cursor-pointer">Total de líquido de Galpón</summary><p>{physicalBases.length?number(physicalBases.reduce((sum,b)=>sum+b.stock_qty,0)/1000)+' L':'Sin configurar'}</p></details>}
   {!employee&&<div className="space-y-2"><p>Costo por unidad {price(detail.cost?.unitCents)} · Precio por unidad {price(detail.retail_cents)} · Rentabilidad {detail.profitability==null?'No disponible':number(detail.profitability)+'%'}</p>
    {detail.quantityPrices?.length>0&&<section className="rounded-xl border border-foreground/15 p-3"><h3 className="mb-2 font-bold">Precios por cantidad</h3><QuantityPrices rules={detail.quantityPrices}/></section>}
   </div>}
   {!employee&&detail.referenceWarnings?.length>0&&<details><summary className="cursor-pointer font-bold">Revisiones de la referencia</summary>{detail.referenceWarnings.map((warning,i)=><p key={i}>{warning}</p>)}</details>}
   <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={()=>setMovementProduct(detail)}>Movimientos físicos</button>{!employee&&<><button type="button" className={button} onClick={()=>onEdit({entity:'presentation',record:detail})}>Editar producto</button><button type="button" className={button} onClick={()=>onEdit({entity:'base',record:byBase.get(detail.base_id)})}>Configurar producto base</button><button type="button" className={button} onClick={()=>onHistory('presentation',detail)}>Historial</button></>}
    {!!detail.active&&<>{!detail.tacho_id&&<button type="button" className={button} onClick={()=>onOperation({kind:'receipt',baseId:detail.base_id,presentationId:detail.id})}>{detail.mode==='purchased'?'Ingresar mercadería comprada':'Ingreso físico'}</button>}<button type="button" className={button} onClick={()=>onOperation({kind:'adjust',baseId:detail.base_id,presentationId:detail.id,units:detail.stock_units})}>Ajustar envasadas</button><button type="button" className={button} onClick={()=>onOperation({kind:'loss',baseId:detail.base_id,presentationId:detail.id})}>Registrar merma</button>{detail.mode==='bulk'&&!detail.capacityPending&&<><button type="button" className={button} onClick={()=>onOperation({kind:'production',baseId:detail.base_id,tachoId:detail.tacho_id??''})}>Registrar elaboración</button><button type="button" className={button} onClick={()=>onOperation({kind:'packaging',baseId:detail.base_id,presentationId:detail.id})}>Envasar</button></>}</>}
   </div></div></WarehouseModal>}
 {movementProduct&&<WarehouseProductMovements product={movementProduct} onClose={()=>setMovementProduct(null)}/>}
 </>;
}
function Group({title,span,children}){return <><tr className="bg-primary/5 border-t border-foreground/15"><th scope="rowgroup" colSpan={span} className="text-left p-2 font-black text-primary">{title}</th></tr>{children}</>;}
