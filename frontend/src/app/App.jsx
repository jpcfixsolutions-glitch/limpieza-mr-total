import {WarehouseOperationalHome} from './components/WarehouseOperationalHome.jsx';
import {WarehouseProductionView} from './components/WarehouseProductionBoard.jsx';
import {WarehouseCatalogView} from './components/WarehouseCatalogView.jsx';
import { WarehouseLiquidStockView } from './components/WarehouseLiquidStockView.jsx';
import { WarehouseSettingsView } from "./components/WarehouseSettingsView.jsx";
import { useState, useEffect, useCallback } from "react";
import { Toaster, toast } from "sonner";
import { Sidebar } from "./components/Sidebar.jsx";
import { VentasView } from "./components/VentasView.jsx";
import { InventarioView } from "./components/InventarioView.jsx";
import { CajaView } from "./components/CajaView.jsx";
import { CashRegisterTicket } from "./components/CashRegisterTicket.jsx";
import { LoginView } from "./components/LoginView.jsx";
import { InicioView } from "./components/InicioView.jsx";
import { ConfiguracionView } from "./components/ConfiguracionView.jsx";
import { EstadisticasView } from "./components/EstadisticasView.jsx";
import { UsuariosView } from "./components/UsuariosView.jsx";
import { CuentasCorrientesView } from "./components/CuentasCorrientesView.jsx";
import { CreadorView } from "./components/CreadorView.jsx";
import { Loader } from "./components/Loader.jsx";
import { SubscriptionProvider } from "./modules/subscription/SubscriptionContext.jsx";
import { SubscriptionOverlay } from "./modules/subscription/SubscriptionOverlay.jsx";
import { BusinessUnitSelection } from "./components/BusinessUnitSelection.jsx";
import { WarehouseHomeView, WarehouseOrdersView, WarehouseStockView, WarehouseCustomersView } from "./components/WarehouseViews.jsx";
import { WarehouseStatisticsView as WarehouseStatsView } from "./components/WarehouseStatisticsView.jsx";
import api from "../services/api.js";
import { WarehouseEmployeeStockView } from "./components/WarehouseEmployeeStockView.jsx";

const toastOptions = {
  duration: 2000,
  style: {
    background: "var(--color-surface)",
    color: "var(--color-foreground)",
    border: "1px solid color-mix(in srgb, var(--color-foreground) 15%, transparent)",
  },
};

export default function App() {
  const [warehouseFilter,setWarehouseFilter]=useState('');
  const navigateWarehouse=(view,filter='')=>{setWarehouseFilter(filter);setActiveView(view);};
  const [activeView, setActiveView] = useState(() => {
    const role=JSON.parse(localStorage.getItem("user") || "null")?.role;
    return role==="EMPLEADO_GALPON" || (role==="admin" && localStorage.getItem("businessUnit")==="WAREHOUSE") ? "warehouse-home" : "ventas";
  });
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem("user");
    return stored ? JSON.parse(stored) : null;
  });
  const [businessUnit, setBusinessUnit] = useState(() => {
    const storedUser = localStorage.getItem("user");
    if (!storedUser) return null;
    const parsed = JSON.parse(storedUser);
    if (parsed.role === "EMPLEADO_GALPON") return "WAREHOUSE";
    if (parsed.role === "admin") return localStorage.getItem("businessUnit") || null;
    return "LOCAL";
  });

  // Estado de caja (sincronizado con el backend)
  const [cajaStatus, setCajaStatus] = useState({ isOpen: false, register: null });
  const [appLoading, setAppLoading] = useState(false);
  const [cashRegisterTicket, setCashRegisterTicket] = useState(null);
  const clearCashRegisterTicket = useCallback(() => setCashRegisterTicket(null), []);

  // Transacciones de la caja actual (en memoria para velocidad, se persisten en el backend)
  const [transactions, setTransactions] = useState([]);
  const isEmployee = user?.role === "EMPLEADO_GALPON";

  useEffect(() => {
    document.title = "Mr.Total";
    if (user && !isEmployee && businessUnit === "LOCAL") {
      fetchCajaStatus(true);
    } else if (businessUnit === "WAREHOUSE") {
      setCajaStatus({ isOpen: false, register: null });
      setTransactions([]);
    }
  }, [user, businessUnit]);

  async function fetchCajaStatus(showLoader = false) {
    if (showLoader) setAppLoading(true);
    try {
      const { data } = await api.get("/cash-register/status");
      setCajaStatus(data);
      if (data.isOpen && data.register) {
        try {
          const txRes = await api.get(`/transactions/register/${data.register.id}`);
          setTransactions(txRes.data.map((t) => ({
            id: String(t.id),
            date: t.date,
            time: t.time,
            total: Number(t.total),
            discountPercent: Number(t.discountPercent || 0),
            discountAmount: Number(t.discountAmount || 0),
            payments: (t.payments || []).map((p) => ({
              type: p.methodName,
              amount: Number(p.amount),
              baseAmount: Number(p.baseAmount || p.amount),
              surchargePercent: Number(p.surchargePercent || 0),
            })),
            items: (t.items || []).map((i) => ({
              name: i.productName || i.name,
              quantity: Number(i.quantity),
              total: Number(i.total),
            })),
          })));
        } catch {
          setTransactions([]);
        }
      } else {
        setTransactions([]);
      }
    } catch (err) {
      console.error("[Caja] Error al obtener estado de caja:", err?.response?.data || err?.message);
    } finally {
      setAppLoading(false);
    }
  }

  async function handleOpenCaja(amount) {
    try {
      const { data } = await api.post("/cash-register/open", { initialCash: amount });
      setCajaStatus({ isOpen: true, register: data });
      setTransactions([]);
    } catch (err) {
      // Si el backend dice que ya hay una caja abierta, sincronizar el estado del frontend
      if (err.response?.status === 409) {
        await fetchCajaStatus();
      }
      throw err;
    }
  }

  async function handleCloseCaja(closureData = {}, printTicket = false) {
    if (!cajaStatus.register) return;
    const { data } = await api.post("/cash-register/close", {
      registerId: cajaStatus.register.id,
      ...closureData,
    });
    // Solo actualizar el estado local DESPUÉS de confirmar que el backend cerró la caja
    setCajaStatus({ isOpen: false, register: null, suggestedInitialCash: 0 });
    setTransactions([]);
    // Resincronizar para confirmar el estado real del backend
    await fetchCajaStatus();
    if (printTicket) {
      if (data.register && data.totals) {
        setCashRegisterTicket({ ...data.register, ...data.totals });
      } else {
        toast.error("No se pudo preparar el ticket. Podés imprimir el cierre desde el historial.");
      }
    }
  }

  async function handleAddTransaction(transaction) {
    const payload = {
      total: transaction.total,
      customerId: transaction.customerId ?? null,
      discountPercent: transaction.discountPercent ?? 0,
      discountAmount: transaction.discountAmount ?? 0,
      payments: transaction.payments,
      items: transaction.items,
      idempotencyKey: transaction.idempotencyKey || crypto.randomUUID(),
    };
    const { data } = await api.post("/transactions", payload);
    const normalized = {
      id: String(data.id),
      date: data.date,
      time: data.time,
      total: Number(data.total),
      discountPercent: Number(data.discountPercent || 0),
      discountAmount: Number(data.discountAmount || 0),
      payments: (data.payments || []).map((p) => ({
        type: p.methodName,
        amount: Number(p.amount),
        baseAmount: Number(p.baseAmount || p.amount),
        surchargePercent: Number(p.surchargePercent || 0),
      })),
      items: (data.items || []).map((i) => ({
        name: i.productName || i.name,
        quantity: Number(i.quantity),
        total: Number(i.total),
      })),
    };
    setTransactions((prev) => [normalized, ...prev]);
    return normalized;
  }

  function handleLogin(loggedUser) {
    setUser(loggedUser);
    if (loggedUser.role === "EMPLEADO_GALPON") {
      localStorage.setItem("businessUnit", "WAREHOUSE");
      setBusinessUnit("WAREHOUSE");
      setActiveView("warehouse-home");
    } else if (loggedUser.role === "creador") {
      setActiveView("creador");
    } else if (loggedUser.role === "admin") {
      localStorage.removeItem("businessUnit");
      setBusinessUnit(null);
      setActiveView("inicio");
    } else {
      localStorage.setItem("businessUnit", "LOCAL");
      setBusinessUnit("LOCAL");
      setActiveView("ventas");
    }
  }

  function handleBusinessUnitChange(code) {
    if (user.role === "EMPLEADO_GALPON") return;
    if (user.role !== "admin" && code !== "LOCAL") return;
    localStorage.setItem("businessUnit", code);
    setBusinessUnit(code);
    clearCashRegisterTicket();
    setTransactions([]);
    setCajaStatus({ isOpen: false, register: null });
    setActiveView(code === "WAREHOUSE" ? "warehouse-home" : "inicio");
  }

  function handleLogout() {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("businessUnit");
    setUser(null);
    setBusinessUnit(null);
    setActiveView("ventas");
    clearCashRegisterTicket();
    setCajaStatus({ isOpen: false, register: null });
    setTransactions([]);
  }

  if (!user) {
    return (
      <>
        <LoginView onLogin={handleLogin} />
        <Toaster position="bottom-left" toastOptions={toastOptions} />
      </>
    );
  }

  if (user.role === "admin" && !businessUnit) {
    return <BusinessUnitSelection user={user} onSelect={handleBusinessUnitChange} onLogout={handleLogout} />;
  }

  return (
    <SubscriptionProvider userRole={user.role}>
      <div key={businessUnit} className="size-full flex bg-background text-foreground relative overflow-x-hidden min-h-screen">
        {appLoading && <Loader fullScreen />}
        <Sidebar
          activeView={activeView}
          onViewChange={(view) => { if (!isEmployee || ["warehouse-home", "warehouse-orders", "warehouse-stock", "warehouse-production", "warehouse-delivery"].includes(view)) navigateWarehouse(view); }}
          role={user.role}
          onLogout={handleLogout}
          businessUnit={businessUnit}
          onBusinessUnitChange={handleBusinessUnitChange}
        />

        {businessUnit === "WAREHOUSE" && activeView === "warehouse-home" && <WarehouseOperationalHome user={user} onNavigate={navigateWarehouse}/>}
        {businessUnit === "WAREHOUSE" && activeView === "warehouse-production" && <WarehouseProductionView user={user} onNavigate={navigateWarehouse}/>}
        {businessUnit === "WAREHOUSE" && ["warehouse-orders","warehouse-delivery"].includes(activeView) && <WarehouseOrdersView key={activeView+JSON.stringify(warehouseFilter)} user={user} delivery={activeView==="warehouse-delivery"} initialFilter={warehouseFilter}/>}
          {businessUnit === "WAREHOUSE" && activeView === "warehouse-stock" && <WarehouseCatalogView employee={isEmployee}/>}
        {businessUnit === "WAREHOUSE" && user.role === "admin" && activeView === "warehouse-customers" && <WarehouseCustomersView />}
        {businessUnit === "WAREHOUSE" && user.role === "admin" && activeView === "warehouse-settings" && <WarehouseSettingsView />}
        {businessUnit === "WAREHOUSE" && user.role === "admin" && activeView === "warehouse-stats" && <WarehouseStatsView />}

        {businessUnit === "LOCAL" && activeView === "creador" && user.role === "creador" && <CreadorView />}

        {businessUnit === "LOCAL" && activeView === "inicio" && user.role === "admin" && (
          <InicioView
            isCajaOpen={cajaStatus.isOpen}
            onOpenCaja={handleOpenCaja}
            onCloseCaja={handleCloseCaja}
            transactions={transactions}
            suggestedInitialCash={cajaStatus.suggestedInitialCash || 0}
          />
        )}
        {businessUnit === "LOCAL" && activeView === "ventas" && user.role !== "creador" && (
          <VentasView
            isCajaOpen={cajaStatus.isOpen}
            onAddTransaction={handleAddTransaction}
            onSyncCaja={() => fetchCajaStatus()}
            onOpenCaja={handleOpenCaja}
            role={user.role}
            suggestedInitialCash={cajaStatus.suggestedInitialCash || 0}
          />
        )}
        {businessUnit === "LOCAL" && activeView === "inventario" && user.role === "admin" && <InventarioView />}
        {businessUnit === "LOCAL" && activeView === "caja" && user.role !== "creador" && (
          <CajaView
            role={user.role}
            isCajaOpen={cajaStatus.isOpen}
            register={cajaStatus.register}
            onOpenCaja={handleOpenCaja}
            onCloseCaja={handleCloseCaja}
            onPrintClosure={setCashRegisterTicket}
            printingClosure={Boolean(cashRegisterTicket)}
            transactions={transactions}
            onRefresh={fetchCajaStatus}
            suggestedInitialCash={cajaStatus.suggestedInitialCash || 0}
          />
        )}
        {businessUnit === "LOCAL" && activeView === "cuentas" && user.role !== "creador" && <CuentasCorrientesView />}
        {businessUnit === "LOCAL" && activeView === "estadisticas" && user.role === "admin" && <EstadisticasView />}
        {businessUnit === "LOCAL" && activeView === "usuarios" && user.role === "admin" && <UsuariosView />}
        {businessUnit === "LOCAL" && activeView === "configuracion" && user.role === "admin" && <ConfiguracionView />}

        {businessUnit === "LOCAL" && cashRegisterTicket && (
          <CashRegisterTicket ticket={cashRegisterTicket} onAfterPrint={clearCashRegisterTicket} />
        )}
        <SubscriptionOverlay userRole={user.role} onLogout={handleLogout} />
        <Toaster position="bottom-left" toastOptions={toastOptions} />
      </div>
    </SubscriptionProvider>
  );
}
