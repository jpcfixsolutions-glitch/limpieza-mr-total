import {Input} from './FormControls.jsx';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { A4BusinessHeader,A4PageStyle } from './A4BusinessHeader.jsx';
import { WarehouseModal } from './WarehouseModal.jsx';
import { catalogButton as button,catalogMoney as money } from './WarehouseCatalogForms.jsx';

export function WarehouseRemitDocument({remit,prices,preview=false}) {
 return <article className={(preview?'warehouse-remit-preview ':'print-document ')+'a4-ticket'}>
   <style>{`.warehouse-remit-table th:first-child{width:30%}.warehouse-remit-table th:nth-child(n+2){width:auto}@media print{.warehouse-remit-preview{display:none!important}.warehouse-remit-table thead{display:table-header-group}.warehouse-remit-table tr{break-inside:avoid}}`}</style><A4PageStyle/><A4BusinessHeader number={remit.number}/>
  <section className="a4-ticket__customer"><div className="a4-ticket__customer-row"><div><strong>CLIENTE:</strong> {remit.customerName}</div><div><strong>EMISIÓN:</strong> {remit.issuedAt}</div></div><p><strong>DIRECCIÓN:</strong> {remit.address}</p><p><strong>TELÉFONO:</strong> {remit.phone} · <strong>PEDIDO:</strong> #{remit.orderId} · Versión {remit.orderVersion}</p></section>
  <table className="a4-ticket__table warehouse-remit-table"><thead><tr>{['Descripción / presentación','Código','Unidades','Bultos','Sueltas',...(prices?['P. unitario','Importe']:[])].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{remit.items.map(i=><tr key={i.id}><td>{i.name}<small className="block">{i.presentation}</small></td><td>{i.code||'—'}</td><td>{Number(i.quantity).toLocaleString('es-AR')} {i.unit}</td><td>{i.packs}</td><td>{i.loose}</td>{prices&&<><td>{money(Math.round(i.price*100))}</td><td>{money(Math.round(i.total*100))}</td></>}</tr>)}</tbody></table>
  {prices&&<section className="a4-ticket__summary"><div className="a4-ticket__total"><span>TOTAL</span><strong>{money(remit.totalCents)}</strong></div></section>}
  {remit.observations&&<p className="mt-4"><strong>OBSERVACIONES:</strong> {remit.observations}</p>}
  <footer className="a4-ticket__footer"><div>RECIBÍ CONFORME: <span/></div><strong>Remito #{remit.number}</strong></footer>
 </article>;
}
export function WarehouseRemit({remit,employee,onClose}) {
 const [prices,setPrices]=useState(false),[printing,setPrinting]=useState(false);
 useEffect(()=>{if(!printing)return;const timer=setTimeout(()=>window.print(),80);const done=()=>setPrinting(false);window.addEventListener('afterprint',done);return()=>{clearTimeout(timer);window.removeEventListener('afterprint',done);};},[printing]);
 return <><WarehouseModal title={'Remito A4 #'+remit.number} onClose={onClose}><div className="flex flex-wrap gap-3 items-center mb-4">{!employee&&<label className="flex gap-2 items-center"><Input type="checkbox" checked={prices} onChange={e=>setPrices(e.target.checked)}/>Incluir precios de venta</label>}<button className={button+' bg-primary text-white'} disabled={printing} onClick={()=>setPrinting(true)}>Imprimir A4 / Guardar como PDF</button><p className="text-sm text-foreground/60">Se puede reimprimir. La impresión no cambia el pedido ni el stock.</p></div><div className="overflow-x-auto"><WarehouseRemitDocument remit={remit} prices={!employee&&prices} preview/></div></WarehouseModal>

 {printing&&createPortal(<WarehouseRemitDocument remit={remit} prices={!employee&&prices}/>,document.body)}</>;
}
