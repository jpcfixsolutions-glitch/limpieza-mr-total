import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import logo from "../../img/Logotipo Mister Total con Aro Azul.png";

const formatMoney = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS" });

function formatClosingDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(value);
  if (!match) return value;
  const [, year, month, day, time] = match;
  return `${day}/${month}/${year} · ${time}`;
}

function TicketAmount({ label, amount, total }) {
  return (
    <div className={total ? "sale-ticket__grand-total" : undefined}>
      <span>{label}</span>
      <strong>{formatMoney.format(amount)}</strong>
    </div>
  );
}

export function CashRegisterTicket({ ticket, onAfterPrint }) {
  const logoRef = useRef(null);

  useEffect(() => {
    let active = true;
    window.addEventListener("afterprint", onAfterPrint, { once: true });
    logoRef.current.decode().catch(() => {}).then(() => {
      if (active) window.print();
    });
    return () => {
      active = false;
      window.removeEventListener("afterprint", onAfterPrint);
    };
  }, [ticket, onAfterPrint]);

  const totalVirtual = Number(ticket.totalTransferencia ?? 0);
  const totalCobrado = ticket.totalCobrado ?? (Number(ticket.totalEfectivo) + totalVirtual);
  const totalFiado = Number(ticket.totalCuentaCorriente ?? 0);
  const cobrosCuenta = Number(ticket.totalCobrosCuenta ?? 0);
  const expectedCash = ticket.recordedExpectedCash ?? ticket.expectedCash;
  const cashDifference = ticket.recordedCashDifference ?? ticket.cashDifference;

  return createPortal(
    <section className="print-document sale-ticket cash-register-ticket" aria-hidden="true">
      <header className="sale-ticket__header">
        <img ref={logoRef} src={logo} alt="Mr. Total Limpieza" className="sale-ticket__logo" />
        <h1>Cierre de caja</h1>
      </header>
      <div className="sale-ticket__meta">
        <p>Caja #{ticket.id} · {formatClosingDate(ticket.closedAt)}</p>
      </div>
      <div className="sale-ticket__divider" />
      <div className="sale-ticket__totals">
        <TicketAmount label="Efectivo cobrado" amount={ticket.totalEfectivo} />
        <TicketAmount label="Transferencias / virtual" amount={totalVirtual} />
        <TicketAmount label="TOTAL COBRADO" amount={totalCobrado} total />
        {cobrosCuenta > 0 && <TicketAmount label="Cobros de cuenta incluidos" amount={cobrosCuenta} />}
        <TicketAmount label="Cuenta corriente (fiado)" amount={totalFiado} />
        <TicketAmount label="Total de ventas" amount={ticket.totalIngresos} />
      </div>
      <div className="sale-ticket__divider" />
      <div className="sale-ticket__totals">
        <TicketAmount label="Fondo inicial" amount={ticket.initialCash} />
        {Boolean(ticket.totalGastosEfectivo) && <TicketAmount label="Gastos en efectivo" amount={ticket.totalGastosEfectivo} />}
        {expectedCash != null && <TicketAmount label="Efectivo esperado" amount={expectedCash} />}
        {ticket.countedCash != null && <TicketAmount label="Efectivo contado" amount={ticket.countedCash} />}
        {cashDifference != null && <TicketAmount label="Diferencia" amount={cashDifference} />}
      </div>
    </section>,
    document.body
  );
}
