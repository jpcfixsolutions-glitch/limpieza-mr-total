import {useRef,useState} from 'react';
import api from '../../services/api.js';
import {WarehouseModal} from './WarehouseModal.jsx';
import {DistributionEditor} from './WarehouseLiquidStockView.jsx';
import {Input,Form} from './FormControls.jsx';

export function ArchivedOrderStockModal({order,product,onClose,onSaved}){
 const [quantity,setQuantity]=useState(String(product.stock)),[reason,setReason]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=useRef(crypto.randomUUID());
 if(String(product.id).startsWith('liquid:'))return <DistributionEditor product={{...product,liquidProductId:Number(String(product.id).split(':')[1])}} employee orderId={order.id} onClose={onClose} onSaved={onSaved}/>;
 const save=async e=>{e.preventDefault();if(busy)return;const units=Number(quantity);if(!quantity.trim()||!Number.isSafeInteger(units)||units<0||!reason.trim()){setError('Indicá una cantidad entera y el motivo del ajuste.');return;}setBusy(true);setError('');try{
  if(String(product.id).startsWith('presentation:'))await api.post('/warehouse/catalog/operations',{kind:'adjust',presentationId:Number(String(product.id).split(':')[1]),units,expectedVersion:product.version,orderId:order.id,reason,idempotencyKey:key.current});
  else await api.patch('/warehouse/stock/'+product.id,{stock:units,expectedStock:product.stock,orderId:order.id,reason,idempotencyKey:key.current});
  await onSaved();
 }catch(e){setError(e.response?.data?.message||'No se pudo ajustar el stock.');}finally{setBusy(false);}};
 return <WarehouseModal title={'Stock del pedido #'+order.id+' · '+product.name} onClose={onClose} busy={busy}><Form onSubmit={save} className="space-y-4"><p>Producto archivado. Este ajuste sólo permite completar el pedido existente y no lo reactiva en el catálogo.</p><label className="block font-bold">Cantidad física total envasada<Input required type="number" min="0" step="1" value={quantity} onChange={e=>setQuantity(e.target.value)} className="block w-full border rounded-xl p-3"/></label><label className="block font-bold">Motivo<Input required value={reason} onChange={e=>setReason(e.target.value)} className="block w-full border rounded-xl p-3"/></label>{error&&<p role="alert">{error}</p>}<button type="submit" disabled={busy} className="rounded-xl bg-primary text-white font-bold p-3">Guardar cantidad física</button></Form></WarehouseModal>;
}
