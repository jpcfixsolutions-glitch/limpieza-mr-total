import {useOperationalAccessSync} from '../modules/subscription/SubscriptionContext.jsx';
import {useCallback,useEffect,useState} from 'react';
import api from '../../services/api.js';
import {useWarehouseWelcome} from './WarehouseWelcome.jsx';
import {WarehouseProductionBoard} from './WarehouseProductionBoard.jsx';
import {catalogButton as button,catalogNumber as number} from './WarehouseCatalogForms.jsx';
export function WarehouseOperationalHome({user,onNavigate}){
 const syncAccess=useOperationalAccessSync();
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false);const welcome=useWarehouseWelcome(user),employee=user.role==='EMPLEADO_GALPON';
 const load=useCallback(async()=>{setLoading(true);try{const next=(await api.get('/warehouse/overview')).data;setData(next);if(next.access)syncAccess?.(next.access);setError('');}catch(e){setError(e.response?.data?.message||'No se pudo actualizar el panel.');}finally{setLoading(false);}},[syncAccess]);
 useEffect(()=>{load();const update=()=>{if(!document.hidden)load();};window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);return()=>{window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);};},[load]);
 const metrics=[['pending','Pedidos pendientes','pending'],...(employee?[['ready','Pedidos listos para reparto','ready']]:[]),['inDelivery','Pedidos en reparto','dispatched'],['soldWeek','Pedidos entregados esta semana','deliveredWeek']];
 return <main className="flex-1 min-w-0 p-4 md:p-8 pb-24"><header className="flex flex-wrap justify-between gap-3 mb-5"><div><p className="font-black text-primary text-xs">GALPÓN · {employee?'EQUIPO OPERATIVO':'ADMINISTRACIÓN'}</p><h1 className="font-black text-3xl">{welcome.title}</h1><p>{welcome.dateText}</p></div><button className={button} disabled={loading} onClick={load}>{loading?'Actualizando…':'Actualizar'}</button></header>{error&&<p role="alert">{error}</p>}
 <div className={'grid gap-4 grid-cols-1 sm:grid-cols-2 '+(employee?'xl:grid-cols-4':'xl:grid-cols-3')}>{metrics.map(([key,title,filter])=><button key={key} className="bg-surface border border-foreground/15 rounded-2xl p-5 text-left hover:border-primary" disabled={!data} onClick={()=>onNavigate('warehouse-orders',filter)}><h2 className="font-bold">{title}</h2><strong className="block text-4xl mt-3">{data?number(data.counts[key]):'…'}</strong><span className="text-primary text-sm">Ver pedidos</span></button>)}</div>
 {data&&<WarehouseProductionBoard data={data.production} employee={employee} onRefresh={load} compactSummary/>}
 <nav className="flex flex-wrap gap-2 mt-5" aria-label="Accesos operativos"><button className={button} onClick={()=>onNavigate('warehouse-orders','pending')}>Pedidos</button><button className={button} onClick={()=>onNavigate('warehouse-production')}>Producción pendiente</button><button className={button} onClick={()=>onNavigate('warehouse-stock')}>Stock</button><button className={button} onClick={()=>onNavigate('warehouse-orders','dispatched')}>Reparto</button></nav>
 </main>;
}
