import {Input, Form} from './FormControls.jsx';
import { useRef, useState } from 'react';
import api from '../../services/api.js';
import { WarehouseModal } from './WarehouseModal.jsx';
export function CustomerEditModal({customer,onClose,onSaved,generalWarehouse=false}){
 const [form,setForm]=useState({name:customer.name,lastName:customer.lastName||'',phone:customer.phone||'',document:customer.document||'',address:customer.address||''}),[busy,setBusy]=useState(false),[error,setError]=useState('');const lock=useRef(false);
 const save=async e=>{e.preventDefault();if(lock.current)return;lock.current=true;setBusy(true);try{await api.put((generalWarehouse?'/warehouse/customers/':'/customers/')+customer.id,form);onSaved();}catch(e){setError(e.response?.data?.message||'No se pudo guardar el cliente.');}finally{lock.current=false;setBusy(false);}};
 return <WarehouseModal title="Editar cliente" onClose={onClose} busy={busy}><Form onSubmit={save} className="space-y-3">{[['name','Nombre'],...(!generalWarehouse?[['lastName','Apellido']]:[]),['phone','Teléfono'],...(generalWarehouse?[['address','Dirección']]:[['document','Documento (opcional)']])].map(([key,label])=><label className="block font-bold text-sm" key={key}>{label}<Input className="block w-full bg-background border border-foreground/20 rounded-xl p-3 mt-1" type={key==='phone'?'tel':'text'} required={key==='name'||generalWarehouse&&['phone','address'].includes(key)} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}{error&&<p role="alert" className="text-red-600">{error}</p>}<button type="submit" disabled={busy} className="bg-primary text-white rounded-xl px-4 py-2 font-bold">{busy?'Guardando…':'Guardar cambios'}</button></Form></WarehouseModal>;
}
