import { useState } from 'react';
import { toast } from 'sonner';
import api from '../../services/api.js';
import { CatalogOperationModal, catalogButton as button, catalogNumber as number } from './WarehouseCatalogForms.jsx';

export function WarehousePackagingPanel({ rows = [], employee = false, onSaved }) {
  const [operation,setOperation] = useState(null), [catalog,setCatalog] = useState(null), [busy,setBusy] = useState(false);
  const open = async (row,kind) => {
    if(busy)return;
    setBusy(true);
    try {
      setCatalog((await api.get('/warehouse/catalog')).data);
      setOperation({kind,baseId:row.baseId,...(kind==='packaging'?{presentationId:row.presentationId,units:row.toPackage}:kind==='receipt'?{presentationId:row.presentationId,units:row.toReceive}:{quantity:row.toProduceQty/(row.unit==='L'?1000:1)})});
    } catch(e) { toast.error(e.response?.data?.message||'No se pudo cargar el stock.'); }
    finally { setBusy(false); }
  };
  if(!rows.length)return null;
  return <section className="bg-surface border border-foreground/15 rounded-2xl p-5 mt-5" aria-label="Pendiente de envasado">
    <h2 className="font-black text-xl">Envasado y abastecimiento pendientes</h2>
    <p className="text-sm text-foreground/60 mt-1">El granel se asigna informativamente por antigüedad de pedido entre presentaciones. No hay reservas físicas.</p>
    {rows.map(row=><article key={row.presentationId} className="border-t border-foreground/10 py-3 mt-2">
      <p className="font-bold">{row.productName}: {number(row.toPackage)} unidades pendientes</p>
      {row.mode==='bulk'?<>
        <p>Necesario para envasar: {number(row.requiredQty/(row.unit==='L'?1000:1))} {row.unit} · Granel físico: {number(row.availableBulk/(row.unit==='L'?1000:1))} {row.unit}</p>
        <p>Granel asignable: {number(row.assignedBulk/(row.unit==='L'?1000:1))} {row.unit} · Falta elaborar: {number(row.toProduceQty/(row.unit==='L'?1000:1))} {row.unit}</p>
        <div className="flex flex-wrap gap-2 mt-2"><button className={button} disabled={busy} onClick={()=>open(row,'packaging')}>Envasar {row.productName}</button>
        {row.toProduceQty>0&&<button className={button} disabled={busy} onClick={()=>open(row,'production')}>Elaborar {row.baseName}</button>}</div>
      </>:<><p>Adquirido envasado · Pendiente de ingreso: {number(row.toReceive)} unidades.</p>{!employee&&<button className={button+' mt-2'} disabled={busy} onClick={()=>open(row,'receipt')}>Registrar ingreso de {row.productName}</button>}</>}
    </article>)}
    {operation&&catalog&&<CatalogOperationModal data={catalog} initial={operation} employee={employee} onClose={()=>setOperation(null)} onSaved={async()=>{setOperation(null);toast.success('Stock actualizado.');await onSaved?.();}}/>}
  </section>;
}
