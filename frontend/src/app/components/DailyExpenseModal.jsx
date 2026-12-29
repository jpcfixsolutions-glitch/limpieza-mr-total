import {Input, Form} from './FormControls.jsx';
import { X, Wallet } from "lucide-react";
import {ModalShell} from './ModalShell.jsx';
import { useEffect, useState } from "react";
import api from '../../services/api.js';
import {pendingByName, sumExpenses} from '../../utils/localExpenses.js';

const money = value => value.toLocaleString('es-AR',{style:'currency',currency:'ARS'});

export function DailyExpenseModal({ onClose, onSubmit, expenses, initialReason="" }) {
  const [reason, setReason] = useState(initialReason);
  const [loaded,setLoaded]=useState([]);
  useEffect(()=>{
    if(expenses)return;
    const controller=new AbortController();
    api.get('/daily-expenses',{signal:controller.signal})
      .then(({data})=>{if(!controller.signal.aborted && Array.isArray(data))setLoaded(data);})
      .catch(()=>{}); // El servidor vuelve a buscar el pendiente al confirmar.
    return ()=>controller.abort();
  },[expenses]);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("efectivo");
  const [status,setStatus] = useState('pending');
  const [paidAt,setPaidAt] = useState('');
  const [idempotencyKey] = useState(()=>crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [error,setError]=useState('');

  const pending=status==='pending' ? pendingByName(expenses??loaded,reason) : null;
  const validAmount=/^\d*\.?\d{0,2}$/.test(amount)&&Number(amount)>0&&Number.isSafeInteger(Math.round(Number(amount)*100));
  const total=pending && sumExpenses([{amount:pending.balance},{amount:validAmount?amount:0}]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !reason.trim() || !validAmount) return;
    setSubmitting(true);
    setError('');
    try {
      await onSubmit({ reason, amount: Number(amount), method:pending?.expenses[0]?.method??method, status, paidAt:status==='paid'?paidAt:undefined, idempotencyKey });
      window.dispatchEvent(new Event('local-expenses-changed'));
    } catch(err) {
      setError(err.response?.data?.message||'No se pudo registrar el gasto. Podés reintentar sin duplicarlo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell onClose={onClose} className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-background rounded-2xl w-full max-w-md max-h-[90dvh] overflow-y-auto border border-surface shadow-2xl">
        <div className="p-6 border-b border-surface flex items-center justify-between">
          <h2 className="text-primary font-bold text-2xl flex items-center gap-2">
            <Wallet size={24} className="text-primary" />
            {initialReason?'Sumar al pendiente':'Registrar Gasto Diario'}
          </h2>
          <button onClick={onClose} className="text-foreground/60 hover:text-foreground transition-colors">
            <X size={24} />
          </button>
        </div>
        <Form initialZero={true} onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="text-foreground/80 font-bold text-sm block mb-2">Motivo de extracción</label>
            <Input
              type="text"
              aria-label="Motivo de extracción"
              readOnly={!!initialReason}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Compra de bolsas, Pago proveedor..."
              className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
              required
              autoFocus={!initialReason}
            />
          </div>
          <div>
            <label className="text-foreground/80 font-bold text-sm block mb-2">{pending?'Importe a sumar ($)':'Monto ($)'}</label>
            <Input
              type="text"
              aria-label={pending?'Importe a sumar':'Monto'}
              autoFocus={!!initialReason}
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                const val=e.target.value.replace(',','.');
                if(/^\d*\.?\d*$/.test(val))setAmount(val.replace(/^0+(?=\d)/,''));
              }}
              onFocus={(e) => e.target.select()}
              placeholder="0.00"
              className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
              required
            />
          </div>
          {pending && <div className="rounded-xl bg-primary/10 p-3 space-y-1 text-sm" aria-live="polite">
            <p className="break-words">Se suma al pendiente de <strong>{pending.reason}</strong>.</p>
            <p>Saldo actual {money(pending.balance)}</p>
            {validAmount && <p className="font-bold">Nuevo saldo pendiente {money(total)}</p>}
          </div>}
          {!pending && <div>
            <label className="text-foreground/80 font-bold text-sm block mb-2">Método de extracción</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
            >
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
            </select>
          </div>}
          {!initialReason && <label className="block text-sm font-bold">Estado del gasto<select required value={status} onChange={e=>setStatus(e.target.value)} className="w-full mt-2 bg-surface rounded-xl px-4 py-3"><option value="pending">Pendiente de pago</option><option value="paid">Ya pagado</option></select></label>}
          {status==='paid' && <label className="block text-sm font-bold">Fecha y hora efectiva de pago (Argentina)<Input required type="datetime-local" value={paidAt} onChange={e=>setPaidAt(e.target.value)} className="w-full mt-2 bg-surface rounded-xl px-4 py-3"/></label>}
          <p className="text-sm text-foreground/60">Los pendientes no afectan el balance. Los pagos en efectivo se descuentan de la caja correspondiente a su fecha efectiva.</p>
          {amount && !validAmount && <p role="alert" className="text-sm text-red-600">Ingresá un importe positivo con hasta dos decimales.</p>}
          {error&&<p role="alert" className="text-red-600 text-sm">{error}</p>}
          <div className="pt-4 flex gap-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 bg-surface hover:bg-surface text-foreground font-bold py-4 rounded-xl transition-all shadow-sm"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting||!validAmount}
              className="flex-1 bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/50 disabled:cursor-not-allowed text-foreground font-bold py-4 rounded-xl transition-all shadow-md shadow-secondary/20"
            >
              {submitting ? "Guardando..." : pending ? "Confirmar suma" : "Confirmar"}
            </button>
          </div>
        </Form>
      </div>
    </ModalShell>
  );
}
