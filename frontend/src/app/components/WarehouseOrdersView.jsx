import {ArchivedOrderStockModal} from './ArchivedOrderStockModal.jsx';
import {Input, Form} from './FormControls.jsx';
import {useKeyboardSuggestions} from '../hooks/useKeyboardSuggestions.js';
import {WarehouseRemit} from './WarehouseRemit.jsx';
import {argentinaToday,orderWeek,orderDay,visibleWarehouseOrders,orderPacks} from '../../utils/warehouseOrderList.js';
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, Trash2, UserPlus, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import api from "../../services/api.js";
import { normalizeProductSearch, searchProducts } from "../../utils/productSearch.js";
import { useWarehouseOperations } from "../hooks/useWarehouseOperations.js";
import { WarehouseModal } from "./WarehouseModal.jsx";



import { warehouseOrderInput,warehouseOrderItems } from '../../utils/warehouseOrderInput.js';

const card = "bg-surface border border-foreground/10 rounded-2xl p-5 shadow-sm";
const input = "w-full min-w-0 bg-background border border-foreground/15 rounded-xl px-3 py-2 outline-none focus:border-primary";
const button = "bg-primary text-white font-bold rounded-xl px-4 py-2 disabled:opacity-50";
const secondary = "border border-foreground/15 font-bold rounded-xl px-4 py-2 disabled:opacity-50";
const labels = { draft: "Borrador", confirmed: "Pedido cargado", preparing: "Pedido cargado", ready: "Pedido elaborado", dispatched: "Pedido en reparto", delivered: "Pedido entregado", cancelled: "Cancelado" };
const money=value=>Number(value||0).toLocaleString('es-AR',{style:'currency',currency:'ARS'});
const number = (value) => Number(value).toLocaleString("es-AR");
const dateFormat = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Cordoba", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function date(value) {
  if (!value) return "Sin fecha";
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) ? value.replace(" ", "T") + "-03:00" : value;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? "Sin fecha" : dateFormat.format(parsed);
}
function Status({ status }) {
  const colors = status === "delivered" ? "bg-success/10 text-success" : status === "ready" ? "bg-amber-100 text-amber-900" : status === "dispatched" ? "bg-violet-100 text-violet-800" : status === "cancelled" ? "bg-foreground/10 text-foreground/60" : "bg-sky-100 text-sky-800";
  return <span className={`inline-block rounded-lg px-2 py-1 text-xs font-bold ${colors}`}>{labels[status] || status}</span>;
}

const operationalStates = ["preparing", "ready", "dispatched", "delivered"];
const canTransition = (current,next) => operationalStates.indexOf(next)<=operationalStates.indexOf(current)+1;
function Progress({order}) {
  const count = stage => order.items.filter(item=>item.status===stage).length;
  return <span className="block mt-1 text-xs font-semibold">
    Por preparar {count('preparing')} · Elaborados {count('ready')} · En reparto {count('dispatched')} · Entregados {count('delivered')}
  </span>;
}
function OrderStatusControl({ order, disabled, onChange }) {
  const current = order.status === "confirmed" ? "preparing" : order.status;
  const allowed = current === "draft" ? ["preparing"] : ["delivered","cancelled"].includes(current) ? [] : operationalStates.filter(next=>canTransition(current,next));

  return <div className="space-y-2 min-w-0">
    <Status status={order.status} />
    <select aria-label={`Estado del pedido #${order.id}`} value={current} disabled={disabled || !allowed.length}
      onChange={(event) => onChange(order, event.target.value === "preparing" && order.status === "draft" ? "confirmed" : event.target.value)}
      className="block w-full max-w-44 min-w-0 rounded-lg border border-foreground/15 bg-background text-xs py-1.5 px-2 disabled:opacity-60">
      {![...operationalStates].includes(current) && <option value={current}>{labels[current]}</option>}
      {operationalStates.map((state) => <option key={state} value={state} disabled={state !== current && (!allowed.includes(state))}>{labels[state]}</option>)}
    </select>

  </div>;
}
export function NewOrderModal({ data, onClose, onSaved, onCustomerCreated, isEmployee=false, order=null }) {
  const [customerId, setCustomerId] = useState(order ? String(order.customerId) : "");
  const [customerSearch, setCustomerSearch] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [items, setItems] = useState(order ? order.items.map(i=>({...i})) : []);
  const [editAllocations,setEditAllocations]=useState({});
  const [observations, setObservations] = useState(order?.observations || "");
  const [chargeToAccount, setChargeToAccount] = useState(order?.chargeToAccount || false);
  const [customerForm, setCustomerForm] = useState(null);
  const [extraCustomers, setExtraCustomers] = useState([]);
  const [error, setError] = useState("");
  const [customerError, setCustomerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const savingRef = useRef(false);
  const customerSavingRef = useRef(false);
  // Se conserva incluso después de un error de red: el servidor puede haber
  // guardado el pedido aunque la respuesta no haya llegado al navegador.
  const requestKey = useRef(crypto.randomUUID());
  const edited = () => setError("");
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const customers = [...new Map([...data.customers, ...extraCustomers].map((row) => [row.id, row])).values()];
  const selectedCustomer = customers.find((row) => row.id === Number(customerId));
  const customerMatches = customers.filter((row) => normalizeProductSearch(`${row.name} ${row.lastName} ${row.phone || ""}`).includes(normalizeProductSearch(customerSearch)));
  const productMatches=searchProducts(data.products.filter(row=>row.isAvailable).map(row=>({...row,searchName:row.name,name:[row.name,row.category,row.barcode,row.volume?row.volume+' L':''].filter(Boolean).join(' ')})),productSearch).map(row=>({...row,name:row.searchName}));
  const products = new Map(data.products.map((row) => [row.id, row]));
  const productNavigation=useKeyboardSuggestions(productMatches.slice(0,30),productSearch,product=>addProduct(product));
  // La previsualización usa exactamente el cálculo de Inicio y Pedidos.
  // No reserva stock ni persiste un pedido provisional.
  useEffect(() => {
    setPreview(null); setPreviewError("");
    if (!items.length || items.some((item) => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || (String(item.productId).startsWith("liquid:") ? Math.abs(Number(item.quantity)*1000-Math.round(Number(item.quantity)*1000))>1e-6 : !Number.isSafeInteger(Number(item.quantity))))) { setPreviewLoading(false); return; }
    const controller = new AbortController();
    setPreviewLoading(true);
    const timeout = window.setTimeout(() => {
      const lines=warehouseOrderItems(items,isEmployee);
      const payload=order ? {orderId:order.id,items:lines.map((line,i)=>({...line,id:items[i].id}))} : {items:lines};
      api.post("/warehouse/production-preview", payload, { signal: controller.signal })
        .then(({ data: result }) => { if (!controller.signal.aborted) setPreview(result); })
        .catch(() => { if (!controller.signal.aborted) setPreviewError("No se pudo estimar la producción. Podés registrar el pedido y actualizar el resumen."); })
        .finally(() => { if (!controller.signal.aborted) setPreviewLoading(false); });
    }, 300);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [items, data,isEmployee,order]);
  const warnings = (preview?.items || []).filter((item) => item.toProduce > 0);
  const addProduct = (product) => {
    edited();
    setItems(previous=>{
      const target=previous.find(item=>item.productId===product.id && !['delivered','dispatched'].includes(item.status));
      if(target)return previous.map(item=>item===target?{...item,quantity:Number(item.quantity||0)+1}:item);
      return [...previous,{productId:product.id,quantity:1,...(isEmployee?{}:{unitPrice:product.price})}];
    });
  };

  const createCustomer = async () => {
    if (customerSavingRef.current) return;
    const form = { name: customerForm.name.trim(), phone: customerForm.phone.trim(), address: customerForm.address.trim() };
    const digits = form.phone.replace(/\D/g, "");
    if (!form.name || !form.address || !/^[+\d\s().-]+$/.test(form.phone) || digits.length < 6 || digits.length > 20) {
      setCustomerError("Completá nombre, dirección y un teléfono válido (entre 6 y 20 dígitos)."); return;
    }
    customerSavingRef.current = true; setSavingCustomer(true); setCustomerError("");
    try {
      const { data: customer } = await api.post("/warehouse/customers", form);
      setExtraCustomers((previous) => [...previous.filter((row) => row.id !== customer.id), customer]);
      edited(); setCustomerId(String(customer.id)); setCustomerSearch(""); setCustomerForm(null);
      toast.success(customer.duplicated ? "Seleccionamos el cliente que ya estaba registrado." : "Cliente registrado y seleccionado.");
      onCustomerCreated();
    } catch (err) { setCustomerError(err.response?.data?.message || "No se pudo guardar el cliente. Conservamos sus datos."); }
    finally { customerSavingRef.current = false; setSavingCustomer(false); }
  };

  const save = async (event) => {
    event.preventDefault();
    if (savingRef.current || customerSavingRef.current) return;
    if (!customerId || !items.length) { setError("Seleccioná un cliente y agregá al menos un producto."); return; }
    if (items.some((item) => !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || (String(item.productId).startsWith("liquid:") ? Math.abs(Number(item.quantity)*1000-Math.round(Number(item.quantity)*1000))>1e-6 : !Number.isSafeInteger(Number(item.quantity))))) { setError("Indicá cantidades positivas: litros con hasta tres decimales o unidades enteras."); return; }
    savingRef.current = true; setSaving(true); setError("");
    try {
      if(order) {
        if(!window.confirm('¿Guardar los cambios? Agregar productos cargados puede hacer retroceder el estado general del pedido.')) return;
        const payload={expectedVersion:order.version,items:warehouseOrderItems(items,isEmployee).map((i,n)=>({...i,...(items[n].id?{id:items[n].id}:{})})),observations,liquidAllocations:Object.fromEntries(Object.entries(editAllocations).map(([id,rows])=>[id,Object.entries(rows).filter(([,v])=>Number(v)>0).map(([containerId,liters])=>({containerId:Number(containerId),liters:Number(liters)}))]))};
        if(!isEmployee) Object.assign(payload,{customerId:Number(customerId),chargeToAccount});
        await api.put('/warehouse/orders/'+order.id,payload);
      } else await api.post("/warehouse/orders", warehouseOrderInput({customerId,items,observations,chargeToAccount,idempotencyKey:requestKey.current},isEmployee));
      toast.success(order ? "Pedido actualizado." : "Pedido cargado.");
      onSaved();
    } catch (err) { setError(err.response?.data?.message || "No se pudo guardar el pedido. Conservamos los datos para reintentar."); }
    finally { savingRef.current = false; setSaving(false); }
  };

  return <WarehouseModal title={order ? "Editar pedido #"+order.id : "Nuevo pedido"} onClose={onClose} busy={saving || savingCustomer}>
    <Form initialZero={!order} onSubmit={save} className="space-y-6">
      <fieldset disabled={saving || savingCustomer} className="space-y-6 min-w-0">
        <section className="space-y-3">
          <div className="flex flex-wrap justify-between gap-2 items-center"><h3 className="font-black">1. Cliente</h3>
            {(!isEmployee || !order) && !customerForm && <button type="button" className="text-primary font-bold flex items-center gap-2 text-sm" onClick={() => setCustomerForm({ name: "", phone: "", address: "" })}><UserPlus size={17} />Nuevo cliente</button>}
          </div>
          {customerForm ? <div onKeyDown={e=>{if(e.key==="Enter"&&e.target.tagName==="INPUT"){e.preventDefault();e.stopPropagation();if(!savingCustomer)createCustomer();}}} className="rounded-xl border border-foreground/10 bg-background/50 p-4 space-y-3">
            <label className="block text-sm font-bold">Nombre del cliente<Input className={`${input} mt-1`} maxLength={160} value={customerForm.name} onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })} /></label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-sm font-bold">Número de contacto<Input type="tel" className={`${input} mt-1`} maxLength={40} value={customerForm.phone} onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })} placeholder="+54 351 123-4567" /></label>
              <label className="block text-sm font-bold">Dirección<Input className={`${input} mt-1`} maxLength={300} value={customerForm.address} onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })} /></label>
            </div>
            {customerError && <p role="alert" className="text-primary text-sm">{customerError}</p>}
            <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={createCustomer}>Guardar cliente</button><button type="button" className={secondary} onClick={() => { setCustomerForm(null); setCustomerError(""); }}>Volver al selector</button></div>
          </div> : <>
            <label className="block text-sm font-bold">Buscar cliente<Input type="search" className={`${input} mt-1`} disabled={isEmployee && !!order} placeholder="Nombre o teléfono" value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} /></label>
            <label className="block text-sm font-bold">Cliente registrado<select aria-label="Cliente registrado" disabled={isEmployee && !!order} required className={`${input} mt-1`} value={customerId} onChange={(e) => { edited(); setCustomerId(e.target.value); }}>
              <option value="">Seleccioná un cliente</option>
              {(selectedCustomer && !customerMatches.some((row) => row.id === selectedCustomer.id) ? [selectedCustomer, ...customerMatches] : customerMatches).map((row) => <option key={row.id} value={row.id}>{row.name} {row.lastName}{row.phone ? ` · ${row.phone}` : ""}</option>)}
            </select></label>
            {customerMatches.length === 0 && <p className="text-sm text-foreground/60">No hay clientes que coincidan. Podés registrar uno nuevo.</p>}
            {selectedCustomer && <p className="text-sm text-foreground/60 break-words">{selectedCustomer.phone || "Sin teléfono registrado"} · {selectedCustomer.address || "Sin dirección registrada"}</p>}
          </>}
        </section>
        {selectedCustomer && !customerForm && <section className="space-y-3">
          {order&&items.filter(i=>i.liquidProductId && ['dispatched','delivered'].includes(i.status) && Number(i.quantity)>order.items.find(old=>old.id===i.id)?.quantity).map(i=><section key={i.id}><p className="font-bold">Asignar litros adicionales de {i.productName}: {Number(i.quantity)-order.items.find(old=>old.id===i.id).quantity} L</p>{(products.get(i.productId)?.containers||[]).filter(c=>c.location==='WAREHOUSE'&&c.content>0).map(c=><label className="block" key={c.id}>{c.kind} · {c.content} L disponibles<Input className={input} type="number" min="0" max={c.content} step="0.001" value={editAllocations[i.id]?.[c.id]||''} onChange={e=>setEditAllocations(prev=>({...prev,[i.id]:{...prev[i.id],[c.id]:e.target.value}}))}/></label>)}</section>)}
          <h3 className="font-black">2. Productos del Galpón</h3>
          <label className="block text-sm font-bold">Buscar producto<Input type="search" className={`${input} mt-1`} role="combobox" aria-expanded={productNavigation.open&&productMatches.length>0} aria-controls="order-product-suggestions" aria-activedescendant={productNavigation.index>=0?`order-product-${productNavigation.index}`:undefined} onKeyDown={e=>{if(productNavigation.onKeyDown(e))return;if(e.key==="Enter"){e.preventDefault();const exact=productMatches.filter(p=>[p.codbarra,p.barcode,...(p.codeAliases||[])].some(code=>code===productSearch.trim()));if(exact.length===1)addProduct(exact[0]);else if(productMatches.length===1&&productSearch.trim())addProduct(productMatches[0]);}}} placeholder="Nombre o código" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} /></label>
          <div id="order-product-suggestions" role="listbox" hidden={!productNavigation.open} className="max-h-48 overflow-y-auto border border-foreground/10 rounded-xl divide-y divide-foreground/10">
            {productMatches.slice(0, 30).map((product,index) => <button role="option" id={`order-product-${index}`} aria-selected={productNavigation.index===index} data-active={productNavigation.index===index||undefined} key={product.id} type="button" onClick={() => addProduct(product)} className="w-full text-left px-3 py-2 flex items-center justify-between gap-3 hover:bg-background">
              <span className="min-w-0 break-words text-sm"><span className="font-bold">{product.name}</span><span className="block text-foreground/60">{product.codbarra ? "C\u00f3digo " + product.codbarra + " \u00b7 " : ""}Cantidad disponible: {number(product.availableStock ?? product.stock)} {product.unit || "u."}{product.packTypeName ? " \u00b7 Presentaci\u00f3n: " + product.packTypeName : ""}</span></span>
              <Plus size={18} className="shrink-0 text-primary" aria-label="Agregar" />
            </button>)}
            {!productMatches.length && <p className="p-3 text-sm text-foreground/60">No se encontraron productos disponibles.</p>}
          </div>
          {productMatches.length > 30 && <p className="text-xs text-foreground/60">Mostrando 30 resultados. Escribí para afinar la búsqueda.</p>}
          <div className="space-y-2">{items.map((item) => <div key={item.id?'item:'+item.id:'new:'+item.productId} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] gap-2 items-center bg-background rounded-xl p-3">
            <div className="min-w-0"><p className="font-bold text-sm break-words">{products.get(item.productId)?.name}</p><p className="text-xs text-foreground/60">Cantidad disponible: {number(products.get(item.productId)?.availableStock ?? products.get(item.productId)?.stock ?? 0)} {products.get(item.productId)?.unit || "u."}{products.get(item.productId)?.packTypeName ? " \u00b7 Presentaci\u00f3n: " + products.get(item.productId).packTypeName : ""}</p></div>
            <label className="text-xs font-bold">Cantidad<Input className={input + " mt-1"} aria-label={"Cantidad de " + (products.get(item.productId)?.name || "producto")} required type="number" step={String(item.productId).startsWith("liquid:") ? "0.001" : "1"} min={String(item.productId).startsWith("liquid:") ? "0.001" : "1"} value={item.quantity} onChange={(e) => { edited(); setItems(items.map((row) => row === item ? { ...row, quantity: e.target.value } : row)); }} /></label>
            {String(item.productId).startsWith('presentation:')&&<div className="col-span-full grid sm:grid-cols-3 gap-2"><label className="text-xs font-bold">Bultos<Input className={input} type="number" min="0" step="1" value={Math.floor(Number(item.quantity)/(products.get(item.productId)?.unitsPerPack||1))} onChange={e=>setItems(items.map(row=>row===item?{...row,quantity:Number(e.target.value)*(products.get(item.productId)?.unitsPerPack||1)+Number(row.quantity)%(products.get(item.productId)?.unitsPerPack||1)}:row))}/></label><label className="text-xs font-bold">Unidades sueltas<Input className={input} type="number" min="0" step="1" value={Number(item.quantity)%(products.get(item.productId)?.unitsPerPack||1)} onChange={e=>setItems(items.map(row=>row===item?{...row,quantity:Math.floor(Number(row.quantity)/(products.get(item.productId)?.unitsPerPack||1))*(products.get(item.productId)?.unitsPerPack||1)+Number(e.target.value)}:row))}/></label>{!isEmployee&&<label className="text-xs font-bold">Precio<select className={input} value={item.priceLevel?.name ? 'rule:'+item.priceLevel.name : item.priceLevel||'auto'} onChange={e=>setItems(items.map(row=>row===item?{...row,priceLevel:e.target.value.startsWith('rule:')?{name:e.target.value.slice(5)}:e.target.value}:row))}><option value="auto">Automático por cantidad</option><option value="retail">Minorista</option>{(products.get(item.productId)?.priceLevels||[]).filter(l=>l.active).map(l=><option key={l.name} value={'rule:'+l.name}>{l.name}</option>)}</select></label>}<p className="text-xs font-bold col-span-full">{number(item.quantity)} unidades · {number(Number(item.quantity)*(products.get(item.productId)?.volume||0))} L / unidades base</p></div>}
            <button type="button" className="p-2 text-primary" aria-label={`Quitar ${products.get(item.productId)?.name}`} onClick={() => { edited(); setItems(items.filter((row) => row !== item)); }}><Trash2 size={18} /></button>
          </div>)}</div>
          {previewLoading && <p role="status" className="text-sm text-foreground/60">Calculando disponibilidad y producción…</p>}
          {previewError && <p role="status" className="text-sm text-primary">{previewError}</p>}
          {warnings.length > 0 && <div role="status" className="bg-primary/5 border border-primary/15 rounded-xl p-3 text-sm">
            <p className="font-bold">Hay faltantes de stock. Podés registrar el pedido.</p>
            {warnings.map((row) => <p key={row.id?'item:'+row.id:'new:'+row.productId} className="mt-1 break-words">{row.productName}: {number(row.toProduce)} {String(row.productId).startsWith("liquid:") ? "L" : "u."} adicionales · pendiente global previsto: {number(preview.production.items.find((item) => item.productId === row.productId)?.toProduce || 0)} {String(row.productId).startsWith("liquid:") ? "L" : "u."}</p>)}
            <p className="mt-2 text-xs text-foreground/60">Estimación con el stock asignable actual; se recalcula al actualizar los pedidos.</p>
          </div>}
          <label className="block text-sm font-bold">Observaciones<textarea className={`${input} mt-1`} value={observations} onChange={(e) => { edited(); setObservations(e.target.value); }} rows={2} /></label>
          {!isEmployee && <label className="flex items-center gap-2 text-sm"><Input type="checkbox" checked={chargeToAccount} onChange={(e) => { edited(); setChargeToAccount(e.target.checked); }} />Cargar a cuenta al entregar</label>}
        </section>}
      </fieldset>
      {error && <p role="alert" className="text-sm text-primary">{error}</p>}
      <div className="flex flex-wrap justify-end gap-3 border-t border-foreground/10 pt-4">
        <button type="button" className={secondary} disabled={saving || savingCustomer} onClick={onClose}>Cerrar sin guardar</button>
        <button type="submit" disabled={saving || savingCustomer || Boolean(customerForm) || !customerId || !items.length} className={button}>{saving ? "Guardando…" : order ? "Guardar cambios" : "Registrar pedido"}</button>
      </div>
    </Form>
  </WarehouseModal>;
}

export function WarehouseOrdersView({ user, delivery = false, initialFilter="" }) {
  const isEmployee = user?.role === "EMPLEADO_GALPON";
  const { data, loading, error, refresh, replaceOrder } = useWarehouseOperations({ordersOnly:true});
  const [search, setSearch] = useState("");
  const [weekDate,setWeekDate]=useState(null);
  const localDay=argentinaToday();
  const today=data?.week?.start && data.week.start!==orderWeek(localDay).start ? data.week.start : localDay;
  const selectedDay=weekDate||today,week=orderWeek(selectedDay);
  const [filter,setFilter]=useState(initialFilter);
  const [deliveryStage,setDeliveryStage]=useState(null);
  const [creating, setCreating] = useState(false);
  const [editingOrder,setEditingOrder]=useState(null);
  const [remit,setRemit]=useState(null);
  const [detailId, setDetailId] = useState(initialFilter?.orderId ?? null);
  const [archivedStock,setArchivedStock]=useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [updating, setUpdating] = useState(false);
  const [updateError, setUpdateError] = useState("");
  const [liquidAllocations, setLiquidAllocations] = useState({});
  const updatingRef = useRef(false);
  const lists=useMemo(()=>{
    const list=stage=>visibleWarehouseOrders(data?.orders||[],{day:selectedDay,today,employee:isEmployee,search,filter:stage});
    return delivery ? {ready:list('ready'),dispatched:list('dispatched')} : {orders:list(filter)};
  },[data,selectedDay,today,isEmployee,search,filter,delivery]);
  const stage=deliveryStage || (lists.ready?.length || !lists.dispatched?.length ? 'ready':'dispatched');
  const orders=delivery?lists[stage]:lists.orders;
  const beginStatus = (order, status, item = null) => {
    if (isEmployee && (!operationalStates.includes(status) || order.status === "draft")) return;
    setDetailId(order.id); setUpdateError(""); setLiquidAllocations({}); setConfirmation({ order, status, item });
  };
  const changeStatus = async () => {
    if (updatingRef.current) return;
    updatingRef.current = true; setUpdating(true); setUpdateError("");
    try {
      const path = confirmation.item ? `/warehouse/orders/${confirmation.order.id}/items/${confirmation.item.id}/status` : `/warehouse/orders/${confirmation.order.id}/status`;
      const payload = { status: confirmation.status, expectedVersion: confirmation.order.version };
      payload.liquidAllocations = Object.fromEntries(Object.entries(liquidAllocations).map(([id, rows]) => [id, Object.entries(rows).filter(([,liters])=>Number(liters)>0).map(([containerId,liters])=>({containerId:Number(containerId),liters:Number(liters)}))]));
      const { data: updated } = await api.patch(path, payload);
      replaceOrder(updated);
      if(delivery&&confirmation.status==='dispatched')setDeliveryStage('dispatched');
      const returnToDetail = confirmation.order.id;
      setConfirmation(null); setDetailId(returnToDetail);
      toast.success(confirmation.item ? "Estado del producto actualizado." : "Estado del pedido actualizado."); await refresh();
    } catch (err) { setUpdateError(err.response?.data?.message || "No se pudo actualizar el estado. Se conserva el anterior."); await refresh(); }
    finally { updatingRef.current = false; setUpdating(false); }
  };

  const renderDetail=detail=><div id={'order-detail-'+detail.id} className="border-t border-foreground/10 p-4 sm:p-5">
      <div className="flex flex-wrap justify-between gap-3 mb-4"><div><p className="font-black break-words">{detail.customerName || "Sin cliente"} {detail.customerLastName}</p>{<><p className="text-sm mt-1 break-words">{detail.customerPhone || "Sin teléfono registrado"}</p><p className="text-sm break-words">{detail.customerAddress || "Sin dirección registrada"}</p></>}</div><div><Status status={detail.status} /><p className="text-xs text-foreground/60 mt-2">Creado: {date(detail.createdAt)}</p>{detail.deliveredAt && <p className="text-xs text-foreground/60">Entregado: {date(detail.deliveredAt)}</p>}</div></div>
      <div className="mb-3"><Progress order={detail}/></div>
      {['ready','dispatched'].includes(detail.status)&&<button type="button" className={button+' mb-4 mr-2'}
        disabled={updating||Boolean(error)} onClick={()=>beginStatus(detail,detail.status==='ready'?'dispatched':'delivered')}>
        {detail.status==='ready'?'Despachar pedido':'Confirmar entrega'}
      </button>}
      {!['delivered','cancelled'].includes(detail.status)&&<button className={button+' mb-4'} onClick={()=>{setEditingOrder(detail);setDetailId(null);}}>Editar pedido / agregar productos</button>}
      {!isEmployee&&detail.status==='delivered'&&<button className={secondary+' mb-4'} onClick={async()=>{const reason=window.prompt('Motivo de la corrección administrativa. Se restituirá el stock y se compensará la deuda del pedido; los cobros permanecen registrados.');if(!reason?.trim()||updatingRef.current)return;updatingRef.current=true;try{await api.post('/warehouse/orders/'+detail.id+'/reopen',{expectedVersion:detail.version,reason});setDetailId(null);await refresh();}catch(e){toast.error(e.response?.data?.message||'No se pudo corregir.');}finally{updatingRef.current=false;}}}>Reabrir con ajuste auditado</button>}
      <div className="space-y-3">{detail.items.map((item) => {const product=data.products.find(p=>p.id===item.productId),packs=orderPacks(item,product);return <div key={item.id} className={'bg-background rounded-xl p-3 text-sm '+(filter?.itemId===item.id?'ring-2 ring-primary':'')}><span className="text-xs font-bold">Ítem #{item.id}</span><p className="font-bold break-words">{item.productName}</p><p className="text-xs text-foreground/60 break-all">Código: {item.code||product?.codbarra||product?.barcode||'Sin código'}</p><div className="flex flex-wrap items-center gap-3 mt-2"><Status status={item.status} /><select aria-label={`Estado de ${item.productName}`} className="rounded-lg border border-foreground/15 bg-surface px-2 py-1.5 text-sm max-w-full" value={item.status} disabled={updating || Boolean(error) || item.status==='delivered' || !["confirmed", "preparing", "ready", "dispatched"].includes(detail.status)} onChange={(event) => beginStatus(detail, event.target.value, item)}>{operationalStates.map((state) => <option key={state} value={state} disabled={!canTransition(item.status,state)}>{labels[state]}</option>)}</select></div><p className="mt-1">Solicitado: <strong>{number(item.quantity)} {item.unit || "u."}</strong></p>{packs&&<p className="text-xs mt-1">{number(packs.packs)} bultos de {number(packs.size)} · {number(packs.loose)} unidades sueltas</p>}{!isEmployee&&<p className="text-sm mt-1">Precio unitario: {money(item.unitPrice)} · Subtotal: {money(item.total)}</p>}{item.assignedStock != null ? <div className="mt-1"><p>Stock físico: {number(item.availableStock)} {item.unit || "u."} · Asignable a este pedido: {number(item.assignedStock)} {item.unit || "u."}</p><p className={item.toProduce ? "text-primary font-bold" : "text-success"}>Faltante: {number(item.toProduce)} {item.unit || "u."}</p></div> : <p className="text-foreground/60 mt-1">Stock actual: {number(data.products.find((row) => row.id === item.productId)?.stock || 0)} {item.unit || "u."}</p>}{!['dispatched','delivered'].includes(item.status)&&data.products.some(p=>p.id===item.productId&&!p.isAvailable)&&<button type="button" className={secondary+' mt-2'} onClick={()=>setArchivedStock({order:detail,product:data.products.find(p=>p.id===item.productId)})}>Ajustar stock archivado para este pedido</button>}</div>;})}</div>
      <button className={secondary+' mt-4'} disabled={updating} onClick={async()=>{try{setRemit((await api.post('/warehouse/catalog/orders/'+detail.id+'/remits')).data);setDetailId(null);}catch(e){toast.error(e.response?.data?.message||'No se pudo emitir el remito.');}}}>Vista previa / Imprimir remito A4</button>
      {!isEmployee&&<p className="mt-4 font-black">Total: {money(detail.total)}</p>}
      {detail.observations && <p className="mt-4 text-sm break-words">Observaciones: {detail.observations}</p>}
      <div className="flex flex-wrap gap-2 mt-5">
        {!isEmployee && detail.status === "draft" && <button type="button" className={button} onClick={() => beginStatus(detail, "confirmed")}>Confirmar pedido</button>}
<OrderStatusControl order={detail} disabled={updating || Boolean(error) || (isEmployee && detail.status === "draft")} onChange={beginStatus} />

        {!isEmployee && !["delivered", "cancelled"].includes(detail.status) && <button type="button" className={secondary} onClick={() => beginStatus(detail, "cancelled")}>Cancelar pedido</button>}
      </div>
    </div>;
  return <main className="flex-1 min-w-0 p-4 md:p-8 pb-24"><div className="max-w-7xl mx-auto space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl font-black">{delivery?"Reparto":"Pedidos"}</h1>{!delivery&&<button type="button" className={button+' inline-flex items-center gap-2'} disabled={!data||Boolean(error)} onClick={()=>setCreating(true)}><Plus size={18} aria-hidden="true"/>Nuevo pedido</button>}</header>
    {error&&<div role="alert" className="text-primary">{error}<button type="button" className={secondary+' ml-2'} onClick={refresh}>Reintentar</button></div>}
    {delivery&&<nav aria-label="Etapas de reparto" className="flex flex-wrap gap-3">
      {['ready','dispatched'].map(value=><button key={value} type="button" aria-pressed={stage===value}
        className={stage===value?button:secondary} onClick={()=>{setDeliveryStage(value);setDetailId(null);}}>
        {value==='ready'?'Listos para salir':'En reparto'} · {lists[value].length}
      </button>)}
    </nav>}
    {!isEmployee&&!delivery&&<div className="flex flex-wrap items-center gap-3"><label className="text-sm font-bold">Semana<Input aria-label="Semana de pedidos" type="date" className={input+' mt-1 max-w-48'} value={selectedDay} onChange={e=>{if(e.target.value){setWeekDate(e.target.value);setFilter('');}}}/></label><p className="text-sm font-bold">Semana del {week.start.split('-').reverse().join('/')} al {week.last.split('-').reverse().join('/')}</p></div>}
    <div className="relative"><Search size={19} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground/50"/><Input aria-label="Buscar cliente o número de pedido" type="search" className={input+' pl-10 py-3 bg-surface'} placeholder="Buscar cliente o número de pedido..." value={search} onChange={e=>{if(filter?.orderId)setFilter("");setSearch(e.target.value);}}/></div>
    {filter&&!delivery&&<button type="button" className="text-primary text-sm font-bold" onClick={()=>setFilter('')}>{filter?.orderId?'Pedido #'+filter.orderId:{pending:'Pedidos pendientes',ready:'Listos para salir',dispatched:'Pedidos en reparto',deliveredWeek:'Entregados esta semana'}[filter]||labels[filter]} · Ver todos</button>}
    <section aria-label="Listado de pedidos" className="space-y-3" aria-busy={loading}>
      {!data&&loading?<p role="status">Cargando pedidos…</p>:!orders.length?<p className="py-6 text-foreground/60">{error?'No se pudo obtener el listado.':'No hay pedidos para mostrar.'}</p>:orders.map(order=><article key={order.id} className="min-w-0 rounded-2xl border border-foreground/15 bg-surface overflow-hidden">
        <button type="button" aria-expanded={detailId===order.id} aria-controls={'order-detail-'+order.id} aria-label={'Pedido #'+order.id+' · '+(order.customerName||'Sin cliente')+' '+(order.customerLastName||'')} onClick={()=>setDetailId(current=>current===order.id?null:order.id)} className="w-full min-w-0 flex items-center justify-between gap-3 p-4 text-left hover:bg-primary/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
          <span className="min-w-0 flex-1"><span className="block font-bold break-words">#{order.id} · {order.customerName||'Sin cliente'} {order.customerLastName}</span><span className="block mt-1 text-xs text-foreground/60">{date(order.createdAt)}{week.start===orderWeek(today).start&&orderDay(order.createdAt)<week.start&&['confirmed','preparing','ready','dispatched'].includes(order.status)?' · Pendiente anterior':''}</span>{new Set(order.items.map(i=>i.status)).size>1&&<Progress order={order}/>}</span>
          <span className="flex flex-wrap items-center justify-end gap-2 min-w-0 max-w-[50%]"><Status status={order.status}/>{!isEmployee&&<span className="font-black text-sm tabular-nums">{money(order.total)}</span>}</span><ChevronDown size={19} aria-hidden="true" className={'shrink-0 text-primary transition-transform '+(detailId===order.id?'rotate-180':'')}/>
        </button>{detailId===order.id&&renderDetail(order)}
      </article>)}
    </section>
    {remit&&<WarehouseRemit remit={remit} employee={isEmployee} onClose={()=>setRemit(null)}/>}
    {creating && data && <NewOrderModal data={data} isEmployee={isEmployee} onClose={() => setCreating(false)} onSaved={() => { setCreating(false);setSearch('');setWeekDate(null);setFilter('');refresh(); }} onCustomerCreated={refresh} />}
    {editingOrder&&data&&<NewOrderModal data={data} order={editingOrder} isEmployee={isEmployee} onClose={()=>setEditingOrder(null)} onSaved={()=>{setDetailId(editingOrder.id);setEditingOrder(null);refresh();}} onCustomerCreated={refresh}/>}
    {archivedStock&&<ArchivedOrderStockModal {...archivedStock} onClose={()=>setArchivedStock(null)} onSaved={async()=>{setArchivedStock(null);await refresh();}}/>}
    {confirmation && <WarehouseModal title={confirmation.item ? `Actualizar producto: ${labels[confirmation.status]}` : confirmation.status === "ready" ? "Confirmar pedido elaborado" : confirmation.status === "preparing" ? "Volver a preparación" : confirmation.status === "cancelled" ? "Cancelar pedido" : confirmation.status === "delivered" ? "Confirmar entrega" : confirmation.status === "confirmed" ? "Confirmar pedido" : "Despachar pedido"} onClose={() => setConfirmation(null)} busy={updating}><Form destructive={["cancelled","preparing"].includes(confirmation.status)} onSubmit={e=>{e.preventDefault();return changeStatus();}}>
      <p>Pedido #{confirmation.order.id} · {confirmation.order.customerName} {confirmation.order.customerLastName}</p><p className="mt-3 text-sm text-foreground/60">{confirmation.item ? `${confirmation.item.productName}: ${labels[confirmation.status]}. El stock se ajusta únicamente al entrar o salir de reparto.${confirmation.status === "preparing" && confirmation.order.status === "ready" ? " El pedido volverá a En preparación." : ""}` : confirmation.status === "ready" ? "Se marcarán como elaborados los productos pendientes. Se conservan las salidas y entregas registradas." : confirmation.status === "preparing" ? "Todos los productos volverán a cargado; el stock despachado se restituirá." : confirmation.status === "cancelled" ? "El pedido dejará de generar demanda. Si ya fue despachado, su stock volverá al Galpón." : confirmation.status === "delivered" ? "La entrega quedará registrada con la fecha y hora actual de Córdoba. El stock ya se descontó al despachar." : confirmation.status === "dispatched" ? "Se descontará únicamente el stock de los productos que salen ahora." : "El pedido comenzará a formar parte de la demanda pendiente."}</p>
      {confirmation.status==="dispatched" && confirmation.order.items.filter(item => item.liquidProductId && (!confirmation.item || item.id===confirmation.item.id) && !["dispatched","delivered"].includes(item.status)).map(item => <section key={item.id} className="my-4 rounded-xl border border-foreground/10 p-3 space-y-2"><h3 className="font-bold">{item.productName} · asignar {number(item.quantity)} L</h3><p className="text-xs text-foreground/60">Elegí litros de cada envase en Galpón. En Local no está disponible para el envío.</p>{(data.products.find(p => p.id === item.productId)?.containers || []).filter(c=>c.location==='WAREHOUSE' && c.content>0).map(c=><label key={c.id} className="flex flex-wrap items-center gap-3 text-sm">{c.count} × {c.kind} · {number(c.content)} L disponibles<Input type="number" min="0" max={c.content} step="0.001" disabled={updating} aria-label={'Litros de '+item.productName+' envase '+c.id} className="border border-foreground/15 rounded-lg bg-background p-2 w-28" value={liquidAllocations[item.id]?.[c.id] || ''} onChange={e=>setLiquidAllocations(prev=>({...prev,[item.id]:{...prev[item.id],[c.id]:e.target.value}}))}/></label>)}</section>)}
      {updateError && <p role="alert" className="text-primary mt-3">{updateError}</p>}
      <div className="flex justify-end flex-wrap gap-2 mt-5"><button type="button" className={secondary} disabled={updating} onClick={() => setConfirmation(null)}>Volver</button><button type="submit" className={button} disabled={updating} >{updating ? "Actualizando…" : "Confirmar"}</button></div>
    </Form></WarehouseModal>}
  </div></main>;
}
