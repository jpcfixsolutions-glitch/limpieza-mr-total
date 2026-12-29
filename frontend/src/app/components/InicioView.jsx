import {Input, Form} from './FormControls.jsx';
import {ModalShell} from './ModalShell.jsx';
import { LocalExpensesPanel } from './LocalExpensesPanel.jsx';
import { cashExpensesForRegister, sumExpenses, groupLocalExpenses } from '../../utils/localExpenses.js';
import { useState, useEffect } from "react";
import { TrendingUp, Activity, Clock, Lock, Unlock, Receipt, Package, Wallet, BookUp, PackageMinus, X, Printer } from "lucide-react";
import { toast } from "sonner";
import api from "../../services/api.js";
import { Loader } from "./Loader.jsx";
import { formatStock } from "../../utils/pack.js";
import { ACCOUNT_METHOD_NAME } from "../constants.js";
import { ClosureModal } from "./ClosureModal.jsx";
import { OpenCajaModal } from "./OpenCajaModal.jsx";
import { PrintOptionsModal } from "./PrintOptionsModal.jsx";
import { SaleTicket } from "./SaleTicket.jsx";
import { A4SaleDocument } from "./A4SaleDocument.jsx";
import { useSalePrinting } from "../hooks/useSalePrinting.js";

export function InicioView({ isCajaOpen, onOpenCaja, onCloseCaja, transactions, suggestedInitialCash = 0 }) {
  const [showOpenModal, setShowOpenModal] = useState(false);
  const [showClosureModal, setShowClosureModal] = useState(false);
  const [expenses, setExpenses] = useState([]);
  const [showExpenses,setShowExpenses]=useState(false);
  useEffect(()=>{if(showExpenses)document.getElementById('local-home-expenses')?.scrollIntoView({behavior:'smooth',block:'start'});},[showExpenses]);
  const [expenseRevision,setExpenseRevision]=useState(0);
  useEffect(()=>{const update=()=>setExpenseRevision(n=>n+1);window.addEventListener('local-expenses-changed',update);return()=>window.removeEventListener('local-expenses-changed',update);},[]);
  const [systemLog, setSystemLog] = useState([]);
  const [products, setProducts] = useState([]);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawProductId, setWithdrawProductId] = useState("");
  const [withdrawQty, setWithdrawQty] = useState("");
  const [withdrawDestination, setWithdrawDestination] = useState("");
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [searchWithdraw, setSearchWithdraw] = useState("");
  const [loading, setLoading] = useState(true);

  const [registerData, setRegisterData] = useState(null);
  const [gastosEfectivo, setGastosEfectivo] = useState(0);
  const [cobrosCuenta, setCobrosCuenta] = useState([]);
  const {
    printTransaction,
    printJob,
    loadingPrintId,
    openSalePrintOptions,
    closePrintOptions,
    startThermalPrint,
    startA4Print,
  } = useSalePrinting();

  const LOG_ICONS = {
    Unlock,
    Lock,
    Wallet,
    BookUp,
    PackageMinus,
    Package
  };

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([
      api.get("/daily-expenses"),
      api.get("/stats/activity-log"),
      api.get("/products")
    ])
      .then(([rExp, rLog, rProd]) => {
        if (rExp.status === "fulfilled") setExpenses(rExp.value.data);
        if (rLog.status === "fulfilled") setSystemLog(rLog.value.data);
        if (rProd.status === "fulfilled") setProducts(rProd.value.data.sort((a, b) => (a.name || "").localeCompare(b.name || "")));
      })
      .finally(() => setLoading(false));
  }, [expenseRevision]);

  useEffect(() => {
    if (isCajaOpen) {
      api.get("/cash-register/status")
        .then((r) => {
          if (r.data?.register) {
            setRegisterData(r.data.register);
            api.get("/daily-expenses")
              .then((eRes) => {
                const total = cashExpensesForRegister(eRes.data,r.data.register.id);
                setGastosEfectivo(total);
              })
              .catch(() => setGastosEfectivo(0));

            api.get(`/customers/payments/register/${r.data.register.id}`)
              .then((pRes) => setCobrosCuenta(pRes.data))
              .catch(() => setCobrosCuenta([]));
          }
        })
        .catch(() => {});
    } else {
      setRegisterData(null);
      setGastosEfectivo(0);
      setCobrosCuenta([]);
    }
  }, [isCajaOpen, transactions,expenseRevision]);

  const isAccount = (method) => String(method || "").trim().toLowerCase() === ACCOUNT_METHOD_NAME.toLowerCase();
  const isCash = (method) => String(method || "").toLowerCase().includes("efectivo");

  const cobrosCuentaEfectivo = cobrosCuenta
    .filter((c) => isCash(c.methodName))
    .reduce((sum, c) => sum + Number(c.amount), 0);
  const cobrosCuentaVirtual = cobrosCuenta
    .filter((c) => !isCash(c.methodName))
    .reduce((sum, c) => sum + Number(c.amount), 0);

  const totalIngresos = transactions.reduce((sum, t) => sum + t.total, 0);
  const totalEfectivo = transactions.reduce((sum, t) =>
    sum + t.payments.filter((p) => !isAccount(p.type) && isCash(p.type)).reduce((s, p) => s + p.amount, 0), 0
  ) + cobrosCuentaEfectivo;
  const totalTransferencia = transactions.reduce((sum, t) =>
    sum + t.payments.filter((p) => !isAccount(p.type) && !isCash(p.type)).reduce((s, p) => s + p.amount, 0), 0
  ) + cobrosCuentaVirtual;

  const initialCash = registerData?.initialCash || 0;

  const recentSales = transactions.slice(0, 5).map((t) => {
    const payments = t.payments || [];
    return {
      id: t.id,
      date: t.date,
      time: t.time,
      total: Number(t.total || 0),
      itemCount: t.items?.reduce((sum, item) => sum + Number(item.quantity || 0), 0) || 0,
      items: t.items || [],
      payments,
      discountPercent: Number(t.discountPercent || 0),
      discountAmount: Number(t.discountAmount || 0),
      accountAmount: payments
        .filter((payment) => isAccount(payment.type))
        .reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
    };
  });

  const ventasHoy = isCajaOpen ? transactions.reduce((sum, t) => sum + t.total, 0) : 0;
  const expenseGroups = groupLocalExpenses(expenses);
  const totalExpenses = sumExpenses(expenseGroups.map(e=>({amount:e.balance})));

  const handleConfirmOpen = async (amount) => {
    try {
      await onOpenCaja(amount);
      setShowOpenModal(false);
      toast.success("Caja abierta exitosamente");
    } catch (err) {
      toast.error(err.response?.data?.message || "Error al abrir caja");
      throw err;
    }
  };

  const handleConfirmClose = async (closureData, printTicket) => {
    try {
      await onCloseCaja(closureData, printTicket);
      setShowClosureModal(false);
      toast.success("Caja cerrada exitosamente con arqueo");
    } catch (err) {
      toast.error(err.response?.data?.message || "Error al cerrar caja");
      throw err;
    }
  };

  const handleWithdraw = async (e) => {
    e.preventDefault();
    const quantity = Number(withdrawQty);
    if (!withdrawProductId || !Number.isInteger(quantity) || quantity <= 0 || !withdrawDestination) return;
    setSubmittingWithdraw(true);
    try {
      await api.post("/product-extractions", {
        items: [{ productId: Number(withdrawProductId), quantity }],
        reason: withdrawDestination,
      });
      toast.success("Mercadería retirada correctamente");
      setShowWithdrawModal(false);
      setWithdrawProductId("");
      setWithdrawQty("");
      setWithdrawDestination("");
      setSearchWithdraw("");
      const [rLog, rProd] = await Promise.allSettled([api.get("/stats/activity-log"), api.get("/products")]);
      if (rLog.status === "fulfilled") setSystemLog(rLog.value.data);
      if (rProd.status === "fulfilled") setProducts(rProd.value.data.sort((a, b) => (a.name || "").localeCompare(b.name || "")));
    } catch (err) {
      toast.error("Error al retirar", { description: err.response?.data?.message || err.message });
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  return (
    <div className="flex-1 p-4 pb-20 md:p-8 overflow-y-auto relative">
      {loading && <Loader />}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between mb-6 md:mb-8 gap-3">
        <div>
          <h1 className="text-foreground font-bold text-2xl md:text-4xl mb-1 md:mb-2">Panel de Inicio</h1>
          <p className="text-foreground/80 text-sm font-medium">Resumen en vivo de tu negocio</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setShowWithdrawModal(true)} className="bg-primary hover:bg-secondary text-foreground px-3 md:px-6 py-2.5 md:py-3 rounded-xl flex items-center gap-2 transition-all text-sm md:text-base font-bold shadow-sm">
            <PackageMinus size={18} /> <span>Retirar</span>
          </button>
          {isCajaOpen ? (
            <button onClick={() => setShowClosureModal(true)} className="bg-secondary hover:brightness-125 text-foreground px-3 md:px-6 py-2.5 md:py-3 rounded-xl flex items-center gap-2 transition-all text-sm md:text-base font-medium shadow-md">
              <Lock size={18} /> <span>Cerrar Caja</span>
            </button>
          ) : (
            <button onClick={() => setShowOpenModal(true)} className="bg-success hover:brightness-125 text-foreground px-3 md:px-6 py-2.5 md:py-3 rounded-xl flex items-center gap-2 transition-all text-sm md:text-base">
              <Unlock size={18} /> <span>Abrir Caja</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <div className="bg-surface rounded-xl p-6 border border-foreground/15 relative overflow-hidden shadow-sm">
          <div className="absolute -right-4 -top-4 w-24 h-24 bg-primary/10 rounded-full blur-xl"></div>
          <div className="flex items-center gap-4 mb-4">
            <div className="bg-background p-3 rounded-lg text-primary shadow-inner"><Activity size={24} /></div>
            <h3 className="text-foreground/80 font-medium">Estado de Caja</h3>
          </div>
          <div className="flex items-center gap-3">
            <div className={`w-3 h-3 rounded-full ${isCajaOpen ? "bg-success/100 animate-pulse" : "bg-red-500"}`}></div>
            <p className="text-foreground text-2xl font-bold">{isCajaOpen ? "Operando" : "Cerrada"}</p>
          </div>
        </div>

        <div className="bg-surface rounded-xl p-6 border border-primary/30 shadow-sm">
          <div className="flex items-center gap-4 mb-4">
            <div className="bg-primary/10 p-3 rounded-lg text-primary"><TrendingUp size={24} /></div>
            <h3 className="text-foreground/80 font-medium">Ventas de Hoy</h3>
          </div>
          <p className="text-primary text-3xl font-bold">${ventasHoy.toFixed(2)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        <div className="xl:col-span-2 flex flex-col gap-8">
          <div className="bg-surface rounded-xl border border-foreground/15 shadow-sm flex flex-col" style={{ height: "420px" }}>
            <div className="p-6 border-b border-foreground/15 flex items-center justify-between shrink-0">
              <h2 className="text-primary text-xl font-bold">Actividad Reciente</h2>
              <Clock size={20} className="text-foreground/60" />
            </div>
            <div className="p-2 overflow-y-auto flex-1">
              {recentSales.length > 0 ? (
                recentSales.map((sale) => (
                  <div key={sale.id} className="flex flex-col p-4 hover:bg-background/50 rounded-lg transition-colors border-b border-foreground/15 last:border-0">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-full bg-background shadow-inner flex items-center justify-center text-foreground font-bold text-xs">#{sale.id}</div>
                        <div>
                          <p className="text-foreground font-bold">Venta en salón</p>
                          <p className="text-foreground/70 font-medium text-sm">{sale.date ? `${sale.date} • ` : ""}{sale.time} • {sale.itemCount} producto{sale.itemCount !== 1 ? "s" : ""}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-foreground font-black text-lg">+${sale.total.toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => openSalePrintOptions(sale.id)}
                          disabled={loadingPrintId === String(sale.id)}
                          className="text-secondary hover:text-foreground disabled:text-foreground/30 p-2 rounded-lg hover:bg-surface transition-colors"
                          title="Imprimir comprobante"
                          aria-label={`Imprimir venta ${sale.id}`}
                        >
                          <Printer size={19} />
                        </button>
                      </div>
                    </div>
                    <div className="ml-0 sm:ml-14 rounded-lg p-3 border border-foreground/15 bg-background space-y-3">
                      <div>
                        <p className="text-xs font-bold mb-1.5 uppercase tracking-wider text-foreground/60">Método de pago</p>
                        <div className="flex flex-wrap gap-2">
                          {sale.payments.length > 0 ? sale.payments.map((payment, index) => (
                            <span key={`${payment.type}-${index}`} className="rounded-full bg-surface border border-foreground/10 px-2.5 py-1 text-xs font-bold text-foreground">
                              {payment.type}: ${Number(payment.amount || 0).toFixed(2)}
                            </span>
                          )) : <span className="text-xs font-medium text-foreground/60">Sin método registrado</span>}
                        </div>
                      </div>
                      {sale.items.length > 0 && (
                        <div>
                          <p className="text-xs font-bold mb-1.5 uppercase tracking-wider text-foreground/60">Productos vendidos</p>
                          <ul className="m-0 p-0 list-none space-y-1">
                            {sale.items.map((item, index) => (
                              <li key={`${item.name}-${index}`} className="flex items-center justify-between gap-3 text-sm font-semibold text-foreground">
                                <span className="min-w-0"><span className="text-primary">{item.quantity}×</span> {item.name}</span>
                                <span className="shrink-0">${Number(item.total || 0).toFixed(2)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 text-xs font-bold">
                        {sale.discountAmount > 0 ? (
                          <span className="rounded-full bg-success/10 text-success px-2.5 py-1">
                            Descuento{sale.discountPercent > 0 ? ` ${sale.discountPercent}%` : ""}: -${sale.discountAmount.toFixed(2)}
                          </span>
                        ) : (
                          <span className="rounded-full bg-surface text-foreground/60 px-2.5 py-1">Sin descuento</span>
                        )}
                        {sale.accountAmount > 0 && (
                          <span className="rounded-full bg-primary/15 text-primary px-2.5 py-1">
                            Cuenta corriente: ${sale.accountAmount.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-foreground/50">
                  <Clock size={48} className="mb-4 opacity-20 text-foreground" />
                  <p className="text-lg text-foreground font-bold">{isCajaOpen ? "No hay operaciones aún" : "La caja está cerrada"}</p>
                  <p className="text-sm mt-1 text-foreground/70 font-medium">{isCajaOpen ? "Las ventas aparecerán aquí" : "Abre la caja para comenzar"}</p>
                </div>
              )}
            </div>
          </div>

          <div className="bg-surface rounded-xl border border-foreground/15 p-6 flex flex-col shadow-sm" style={{ height: "420px" }}>
            <div className="flex items-center gap-3 mb-6 shrink-0">
              <Receipt className="text-primary" size={24} />
              <h2 className="text-primary text-xl font-bold">Gastos del Local</h2><button type="button" className="ml-auto text-sm font-bold underline" onClick={()=>setShowExpenses(true)}>Gestionar</button>
            </div>
            <div className="overflow-y-auto flex-1 space-y-4">
              {expenses.length === 0 ? (
                <p className="text-foreground/60 text-sm font-medium">Sin gastos configurados</p>
              ) : (
                expenseGroups.map(group => (
                  <div key={group.key} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words text-foreground/80 font-medium">
                      {group.reason} · {group.balance===0?'Pagado':group.expenses.some(e=>e.status==='partial')?'Parcialmente pagado':'Pendiente'}
                    </span>
                    <span className="shrink-0 font-bold">{(group.balance||group.amount).toLocaleString('es-AR',{style:'currency',currency:'ARS'})}</span>
                  </div>
                ))
              )}
            </div>
            <div className="mt-auto pt-6 border-t border-foreground/15 shrink-0">
              <div className="flex items-center justify-between mb-2">
                <span className="text-foreground/80 font-medium">Pendientes de pago:</span>
                <span className="text-foreground font-black">{totalExpenses.toLocaleString('es-AR',{style:'currency',currency:'ARS'})}</span>
              </div>
            </div>
          </div>
        </div>

      <div className="xl:col-span-1 flex flex-col gap-8">
        <div className="bg-surface rounded-xl border border-foreground/15 p-6 flex flex-col shadow-sm" style={{ height: "420px" }}>
            <div className="flex items-center gap-3 mb-6 shrink-0">
              <Clock className="text-foreground" size={24} />
              <h2 className="text-primary text-xl font-bold">Historial de Movimientos</h2>
            </div>
            <div className="overflow-y-auto flex-1 space-y-3">
              {systemLog.length === 0 ? (
                <p className="text-foreground/60 font-medium text-sm">No hay movimientos registrados</p>
              ) : (
                systemLog.map((log) => {
                  const Icon = LOG_ICONS[log.icon] || Clock;
                  return (
                  <div key={log.id} className="bg-background rounded-lg p-3 border border-foreground/15 shadow-sm flex items-start gap-3">
                    <div className={`p-2 rounded-lg ${log.bg} ${log.color} shrink-0 mt-0.5`}><Icon size={16} /></div>
                    <div className="flex-1 min-w-0">
                      <p className="text-foreground text-sm font-bold">{log.type}</p>
                      <p className="text-foreground/70 font-medium text-xs leading-relaxed">{log.details}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-foreground/80 font-bold text-xs block">{new Date(log.date.replace(" ", "T")).toLocaleDateString("es-AR")}</span>
                      <span className="text-foreground/60 font-medium text-[10px]">{new Date(log.date.replace(" ", "T")).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      <ClosureModal
        isOpen={showClosureModal}
        onClose={() => setShowClosureModal(false)}
        onConfirm={handleConfirmClose}
        initialCash={initialCash}
        cashSales={totalEfectivo}
        cashExpenses={gastosEfectivo}
        otherPayments={totalTransferencia}
        totalSales={totalIngresos}
      />

      <OpenCajaModal
        isOpen={showOpenModal}
        onClose={() => setShowOpenModal(false)}
        onConfirm={handleConfirmOpen}
        suggestedAmount={suggestedInitialCash}
      />

      {showWithdrawModal && (
        <ModalShell onClose={() => { setShowWithdrawModal(false); setSearchWithdraw(""); setWithdrawQty(""); setWithdrawDestination(""); }} className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-background rounded-2xl w-full max-w-md border border-surface shadow-2xl">
            <div className="p-6 border-b border-surface flex items-center justify-between">
              <h2 className="text-primary font-bold text-2xl flex items-center gap-2"><PackageMinus size={24} className="text-primary" /> Retirar Uso Interno</h2>
              <button onClick={() => { setShowWithdrawModal(false); setSearchWithdraw(""); setWithdrawQty(""); setWithdrawDestination(""); }} className="text-foreground/60 hover:text-foreground transition-colors"><X size={24} /></button>
            </div>
            <Form onSubmit={handleWithdraw} className="p-6 space-y-4">
              <p className="text-foreground/80 font-medium text-sm mb-4">Seleccioná el producto, la cantidad y el destino del consumo. Se descuenta en unidades del stock y queda registrado en el historial.</p>
              <div>
                <label className="text-foreground/80 font-bold text-sm block mb-2">Producto</label>
                <div className="relative mb-3">
                  <Input
                    type="text"
                    placeholder="Buscar por nombre..."
                    value={searchWithdraw}
                    onChange={(e) => setSearchWithdraw(e.target.value)}
                    className="w-full bg-surface text-foreground placeholder-foreground/50 rounded-xl pl-4 pr-11 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none font-bold shadow-sm"
                  />
                  {searchWithdraw && <button type="button" onClick={() => setSearchWithdraw("")} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-foreground/45 hover:text-foreground rounded-full" title="Limpiar búsqueda" aria-label="Limpiar búsqueda"><X size={18} /></button>}
                </div>
                <select
                  value={withdrawProductId}
                  onChange={(e) => setWithdrawProductId(e.target.value)}
                  className="w-full bg-surface text-foreground rounded-xl px-4 py-3 border border-surface focus:border-primary outline-none font-bold shadow-sm"
                  required
                >
                  <option value="">Seleccione un producto...</option>
                  {products.filter(p => (p.name || "").toLowerCase().includes(searchWithdraw.toLowerCase()) && Number(p.stock) > 0).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Stock: {formatStock(p.stock, p.unitsPerPack)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-foreground/80 font-bold text-sm block mb-2">Cantidad a retirar (unidades)</label>
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={withdrawQty}
                  onChange={(e) => setWithdrawQty(e.target.value)}
                  className="w-full bg-surface text-foreground rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none font-bold shadow-sm"
                  required
                />
              </div>
              <fieldset>
                <legend className="text-foreground/80 font-bold text-sm block mb-2">Destino del consumo</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    ["consumo_local", "Consumo del local"],
                    ["consumo_casa", "Consumo de casa"],
                  ].map(([value, label]) => (
                    <label key={value} className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer transition-colors ${withdrawDestination === value ? "border-primary bg-primary/10" : "border-foreground/15 bg-surface hover:border-primary/50"}`}>
                      <Input
                        type="radio"
                        name="withdrawDestination"
                        value={value}
                        checked={withdrawDestination === value}
                        onChange={(e) => setWithdrawDestination(e.target.value)}
                        className="accent-primary"
                        required
                      />
                      <span className="text-foreground font-bold text-sm">{label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="pt-4 flex gap-4">
                <button type="button" onClick={() => { setShowWithdrawModal(false); setSearchWithdraw(""); setWithdrawQty(""); setWithdrawDestination(""); }} className="flex-1 bg-surface hover:bg-surface text-foreground font-bold py-4 rounded-xl transition-all shadow-sm">Cancelar</button>
                <button type="submit" disabled={submittingWithdraw || !withdrawProductId || !Number.isInteger(Number(withdrawQty)) || Number(withdrawQty) <= 0 || !withdrawDestination} className="flex-1 bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/50 text-foreground font-bold py-4 rounded-xl transition-all shadow-md">{submittingWithdraw ? "Retirando..." : "Confirmar Retiro"}</button>
              </div>
            </Form>
          </div>
        </ModalShell>
      )}

      {printTransaction && (
        <PrintOptionsModal
          key={printTransaction.id}
          transaction={printTransaction}
          onClose={closePrintOptions}
          onPrintThermal={startThermalPrint}
          onPrintA4={startA4Print}
        />
      )}
      {showExpenses&&<section id="local-home-expenses" className="mt-6 scroll-mt-6"><button className="mb-3 text-sm font-bold underline" onClick={()=>setShowExpenses(false)}>Cerrar gestión de gastos</button><LocalExpensesPanel onChange={setExpenses}/></section>}
      <SaleTicket transaction={printJob?.format === "thermal" ? printJob.transaction : null} />
      <A4SaleDocument transaction={printJob?.format === "a4" ? printJob.transaction : null} />
    </div>
  );
}
