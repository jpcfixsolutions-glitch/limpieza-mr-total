import {useKeyboardSuggestions} from '../hooks/useKeyboardSuggestions.js';
import {Input, Form} from './FormControls.jsx';
import {ModalShell} from './ModalShell.jsx';
import { useEffect, useMemo, useState } from "react";
import { X, Search, UserPlus, IdCard, Users } from "lucide-react";
import { toast } from "sonner";
import api from "../../services/api.js";

export function CustomerPickerModal({ initialDocument = "", onClose, onSelect }) {
  const [customers, setCustomers] = useState([]);
  const [listSearch, setListSearch] = useState("");
  const [loadingCustomers, setLoadingCustomers] = useState(true);
  const [documentInput, setDocumentInput] = useState(initialDocument);
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [form, setForm] = useState({ name: "", lastName: "", phone: "" });
  const [creating, setCreating] = useState(false);

  const documentValue = documentInput.trim();

  useEffect(() => {
    let active = true;
    api.get("/customers")
      .then(({ data }) => {
        if (active) setCustomers(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (active) toast.error(err.response?.data?.message || "No se pudieron cargar las cuentas existentes");
      })
      .finally(() => {
        if (active) setLoadingCustomers(false);
      });
    return () => { active = false; };
  }, []);

  const filteredCustomers = useMemo(() => {
    const term = listSearch.trim().toLowerCase();
    if (!term) return customers;
    return customers.filter((customer) =>
      `${customer.name} ${customer.lastName}`.toLowerCase().includes(term) ||
      String(customer.document || "").toLowerCase().includes(term)
    );
  }, [customers, listSearch]);

  const navigation=useKeyboardSuggestions(filteredCustomers,listSearch,onSelect);
  const handleSearch = async () => {
    if (!documentValue || searching) return;
    setSearching(true);
    setFound(null);
    setNotFound(false);
    try {
      const { data } = await api.get(`/customers/document/${encodeURIComponent(documentValue)}`);
      setFound(data);
    } catch (err) {
      if (err.response?.status === 404) {
        setNotFound(true);
      } else {
        toast.error(err.response?.data?.message || "Error al buscar el cliente");
      }
    } finally {
      setSearching(false);
    }
  };

  const handleCreate = async () => {
    if (creating) return;
    if (!form.name.trim()) {
      toast.error("El nombre es requerido");
      return;
    }
    setCreating(true);
    try {
      const { data } = await api.post("/customers", {
        name: form.name,
        lastName: form.lastName,
        document: documentValue,
        phone: form.phone,
      });
      toast.success("Cliente creado correctamente");
      onSelect(data);
    } catch (err) {
      toast.error(err.response?.data?.message || "No se pudo crear el cliente");
    } finally {
      setCreating(false);
    }
  };

  const resetSearch = () => {
    setFound(null);
    setNotFound(false);
  };

  return (
    <ModalShell onClose={onClose} className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[70] p-4">
      <Form onSubmit={e=>{e.preventDefault();if(notFound||!documentValue)return handleCreate();if(found)onSelect(found);}} className="bg-background rounded-2xl w-full max-w-2xl max-h-[92vh] border border-surface shadow-2xl flex flex-col">
        <div className="p-6 border-b border-surface flex items-center justify-between">
          <h2 className="text-primary font-bold text-xl flex items-center gap-2">
            <IdCard size={22} /> Cliente de la cuenta
          </h2>
          <button type="button" onClick={onClose} className="text-foreground/60 hover:text-foreground transition-colors">
            <X size={22} />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-foreground font-black flex items-center gap-2">
                <Users size={19} className="text-secondary" /> Cuentas existentes
              </h3>
              <span className="text-xs font-bold text-foreground/55">{customers.length} cuentas</span>
            </div>

            <div className="relative">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/45" />
              <Input
                type="text"
                value={listSearch}
                role="combobox" aria-expanded={navigation.open} aria-controls="customer-suggestions" aria-activedescendant={navigation.index>=0?`customer-option-${navigation.index}`:undefined}
                onKeyDown={e=>{if(navigation.onKeyDown(e))return;if(e.key==="Enter"){e.preventDefault();if(filteredCustomers.length===1)onSelect(filteredCustomers[0]);}}}
                onChange={(e) => setListSearch(e.target.value)}
                autoFocus
                placeholder="Buscar por nombre o DNI"
                className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl pl-11 pr-11 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
              />
              {listSearch && (
                <button
                  type="button"
                  onClick={() => setListSearch("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-foreground/45 hover:text-foreground rounded-full"
                  title="Limpiar búsqueda"
                  aria-label="Limpiar búsqueda"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            <div id="customer-suggestions" role="listbox" hidden={!navigation.open} className="max-h-56 overflow-y-auto rounded-xl border border-foreground/15 divide-y divide-foreground/10 bg-surface/40">
              {loadingCustomers ? (
                <p className="p-5 text-center text-foreground/60 font-medium text-sm">Cargando cuentas...</p>
              ) : filteredCustomers.length === 0 ? (
                <p className="p-5 text-center text-foreground/60 font-medium text-sm">No se encontraron cuentas.</p>
              ) : filteredCustomers.map((customer,index) => (
                <button
                  type="button"
                  key={customer.id} id={`customer-option-${index}`} role="option" aria-selected={navigation.index===index} data-active={navigation.index===index||undefined}
                  onClick={() => onSelect(customer)}
                  className="w-full px-4 py-3 text-left hover:bg-primary/10 transition-colors flex items-center justify-between gap-4"
                >
                  <span className="min-w-0">
                    <span className="block font-black text-foreground truncate">{customer.name} {customer.lastName}</span>
                    <span className="block text-xs font-medium text-foreground/60">DNI {customer.document}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[11px] font-bold uppercase text-foreground/50">Deuda actual</span>
                    <span className="block font-black text-secondary">
                      ${Number(customer.debt || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <div className="flex items-center gap-3 text-foreground/45">
            <span className="h-px bg-foreground/15 flex-1" />
            <span className="text-xs font-bold uppercase">Nueva cuenta o búsqueda exacta</span>
            <span className="h-px bg-foreground/15 flex-1" />
          </div>

          <div>
            <label className="text-foreground/80 font-bold text-sm block mb-2">DNI / Documento (opcional)</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Input
                  type="text"
                  value={documentInput}
                  onChange={(e) => { setDocumentInput(e.target.value); resetSearch(); }}
                  onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();return handleSearch();}}}
                  placeholder="Ej. 30123456"
                  className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl pl-4 pr-11 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                />
                {documentInput && <button type="button" onClick={() => { setDocumentInput(""); resetSearch(); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-foreground/45 hover:text-foreground rounded-full" title="Limpiar búsqueda" aria-label="Limpiar búsqueda"><X size={18} /></button>}
              </div>
              <button type="button"
                onClick={handleSearch}
                disabled={!documentValue || searching}
                className="bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/40 text-foreground font-bold px-4 rounded-xl transition-all shadow-sm flex items-center gap-2"
              >
                <Search size={18} />
                {searching ? "..." : "Buscar"}
              </button>
            </div>
          </div>

          {found && (
            <div className="bg-surface border border-foreground/15 rounded-xl p-4 space-y-1 shadow-sm">
              <p className="text-foreground font-black text-lg">{found.name} {found.lastName}</p>
              <p className="text-foreground/70 font-medium text-sm">DNI {found.document}</p>
              {found.phone && <p className="text-foreground/70 font-medium text-sm">Tel. {found.phone}</p>}
              <p className="text-secondary font-bold text-sm pt-1">
                Deuda actual: ${Number(found.debt || 0).toFixed(2)}
              </p>
            </div>
          )}

          {(notFound || !documentValue) && (
            <div className="space-y-4">
              <div className="bg-primary/10 border border-primary/40 rounded-xl p-3 flex items-start gap-2">
                <UserPlus size={18} className="text-secondary shrink-0 mt-0.5" />
                <p className="text-foreground/80 font-medium text-sm">
                  No existe un cliente con ese documento. Completá los datos para crearlo.
                </p>
              </div>
              <div>
                <label className="text-foreground/80 font-bold text-sm block mb-2">Nombre</label>
                <Input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl px-4 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  placeholder="Ej. Juan"
                />
              </div>
              <div>
                <label className="text-foreground/80 font-bold text-sm block mb-2">Apellido</label>
                <Input
                  type="text"
                  value={form.lastName}
                  onChange={(e) => setForm((prev) => ({ ...prev, lastName: e.target.value }))}
                  className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl px-4 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  placeholder="Ej. Pérez"
                />
              </div>
              <div>
                <label className="text-foreground/80 font-bold text-sm block mb-2">Teléfono (opcional)</label>
                <Input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm((prev) => ({ ...prev, phone: e.target.value }))}
                  className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl px-4 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  placeholder="Ej. 3511234567"
                />
              </div>
            </div>
          )}
        </div>

        <div className="p-6 border-t border-surface flex gap-4">
          <button type="button" onClick={onClose} className="flex-1 bg-surface hover:bg-primary/10 text-foreground font-bold py-3 rounded-xl transition-all shadow-sm">
            Cancelar
          </button>
          {(notFound || !documentValue) ? (
            <button type="submit"

              disabled={creating}
              className="flex-1 bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/50 text-foreground font-bold py-3 rounded-xl transition-all shadow-md"
            >
              {creating ? "Creando..." : "Crear y usar"}
            </button>
          ) : (
            <button type="submit"

              disabled={!found}
              className="flex-1 bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/50 text-foreground font-bold py-3 rounded-xl transition-all shadow-md"
            >
              Usar cliente
            </button>
          )}
        </div>
      </Form>
    </ModalShell>
  );
}
