import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, CreditCard, Minus, Plus, ShoppingCart, Trash2, X } from "lucide-react";
import { maxQuantityForLine, saleLabel } from "../../utils/pack.js";
import { formatCatalogPrice } from "../../utils/price.js";
import { Input } from "./FormControls.jsx";
import { ModalShell } from "./ModalShell.jsx";

const quantityButton = "grid size-9 shrink-0 place-items-center rounded-md text-foreground hover:bg-background disabled:opacity-40";

function CartLine({ item, latest, maxQuantity, onUpdateQuantity, onRemoveItem }) {
  const [draft, setDraft] = useState(null);
  const variant = item.saleMode === "promocion" ? item.compositionLabel || "Promoción combinada" : saleLabel(item);

  const changeBy = (amount) => {
    setDraft(null);
    onUpdateQuantity(item.lineId, item.quantity + amount);
  };

  const changeDraft = (event) => {
    const value = event.target.value;
    setDraft(value);
    if (!/^\d+$/.test(value)) return;
    const quantity = Number(value);
    if (Number.isSafeInteger(quantity) && quantity > 0 && quantity <= maxQuantity) onUpdateQuantity(item.lineId, quantity);
  };

  return (
    <li className={`rounded-xl border px-3 py-2.5 ${latest ? "border-primary/40 bg-primary/5" : "border-foreground/12 bg-surface"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {latest && <p className="mb-0.5 text-xs font-bold text-primary">Último agregado</p>}
          <h3 className="text-sm font-bold leading-snug [overflow-wrap:anywhere]">{item.name}</h3>
          <p className="mt-0.5 text-xs text-foreground/75 [overflow-wrap:anywhere]">
            {variant} · ${formatCatalogPrice(item.price)}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Quitar ${item.name} del carrito`}
          onClick={() => onRemoveItem(item.lineId)}
          className="grid size-9 shrink-0 place-items-center rounded-md text-foreground/65 hover:bg-primary/10 hover:text-primary"
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex items-center gap-0.5 rounded-lg border border-foreground/10 bg-surface">
          <button
            type="button"
            aria-label={`Reducir cantidad de ${item.name}`}
            onClick={() => changeBy(-1)}
            disabled={item.quantity <= 1}
            className={quantityButton}
          >
            <Minus size={15} aria-hidden="true" />
          </button>
          <Input
            inputMode="numeric"
            value={draft ?? String(item.quantity)}
            onFocus={(event) => event.currentTarget.select()}
            onChange={changeDraft}
            onBlur={() => setDraft(null)}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
            aria-label={`Cantidad de ${item.name}`}
            className="h-8 w-12 rounded-md border border-foreground/15 bg-background px-1 text-center text-sm font-bold tabular-nums"
          />
          <button
            type="button"
            aria-label={`Aumentar cantidad de ${item.name}`}
            onClick={() => changeBy(1)}
            disabled={item.quantity >= maxQuantity}
            className={quantityButton}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="ml-auto text-right tabular-nums">
          <p className="text-sm font-black">${formatCatalogPrice(item.price * item.quantity)}</p>
          {item.stock != null && item.stock <= 5 && (
            <p className="text-xs font-bold text-primary">Stock: {item.stock} u.</p>
          )}
        </div>
      </div>
    </li>
  );
}

function CartPanel({ items, total, itemCount, onUpdateQuantity, onRemoveItem, onCheckout, onClose, getMaxQuantity }) {
  const scrollArea = useRef(null);
  const latestAddition = items[0]?.lastAdded ?? 0;
  const previousAddition = useRef(latestAddition);
  const [scrolled, setScrolled] = useState(false);

  useLayoutEffect(() => {
    if (latestAddition > previousAddition.current) {
      scrollArea.current.scrollTop = 0;
      setScrolled(false);
    }
    previousAddition.current = latestAddition;
  }, [latestAddition]);

  const jumpToLatest = () => {
    const area = scrollArea.current;
    area.focus({ preventScroll: true });
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    area.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  };

  return (
    <>
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-foreground/15 px-4 py-3 lg:px-5 lg:py-4">
        <div>
          <h2 className="text-xl font-black leading-tight text-primary md:text-2xl">Carrito</h2>
          <p className="mt-0.5 text-sm font-medium text-foreground/70">
            {itemCount} {itemCount === 1 ? "producto" : "productos"}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {scrolled && items.length > 0 && (
            <button
              type="button"
              onClick={jumpToLatest}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-primary/20 px-2.5 text-xs font-bold text-primary hover:bg-primary/10"
            >
              <ArrowUp size={15} aria-hidden="true" />
              Ir al último agregado
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar carrito"
              data-modal-initial-focus
              className="grid size-10 shrink-0 place-items-center rounded-lg text-foreground/75 hover:bg-background"
            >
              <X size={22} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      <div
        ref={scrollArea}
        role="region"
        aria-label="Productos del carrito"
        tabIndex={items.length ? 0 : undefined}
        onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 12)}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-background/65 p-3 [overflow-anchor:none] focus-visible:outline-offset-[-3px]"
      >
        {items.length ? (
          <ol className="space-y-2">
            {items.map((item, index) => (
              <CartLine
                key={item.lineId}
                item={item}
                latest={index === 0}
                maxQuantity={getMaxQuantity?.(item) ?? maxQuantityForLine(items, item)}
                onUpdateQuantity={onUpdateQuantity}
                onRemoveItem={onRemoveItem}
              />
            ))}
          </ol>
        ) : (
          <div className="px-4 py-10 text-center text-foreground/70">
            <ShoppingCart size={25} className="mx-auto mb-3 text-primary" aria-hidden="true" />
            <p className="font-bold text-foreground">Carrito vacío</p>
            <p className="mt-1 text-sm">Agregá o escaneá un producto para empezar.</p>
          </div>
        )}
      </div>

      <footer className="shrink-0 space-y-2.5 border-t border-foreground/15 bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:px-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-bold text-foreground/80">Total</span>
          <strong className="text-xl font-black tabular-nums">${formatCatalogPrice(total)}</strong>
        </div>
        <button
          type="button"
          onClick={onCheckout}
          disabled={!items.length}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 font-bold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:bg-background"
        >
          <CreditCard size={19} aria-hidden="true" />
          Finalizar venta
        </button>
      </footer>
    </>
  );
}

export function CartSidebar({ items, isMobileOpen, onMobileClose, ...actions }) {
  const orderedItems = useMemo(() => [...items].sort((a, b) => b.lastAdded - a.lastAdded), [items]);
  const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const panelProps = { ...actions, items: orderedItems, total, itemCount };

  return (
    <>
      <aside aria-label="Carrito" className="hidden min-h-0 w-80 shrink-0 flex-col border-l border-foreground/15 bg-surface md:flex xl:w-96">
        <CartPanel {...panelProps} />
      </aside>
      {isMobileOpen && (
        <ModalShell onClose={onMobileClose} aria-label="Carrito" className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onMobileClose} />
          <div className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl border-t border-foreground/15 bg-surface shadow-2xl">
            <CartPanel {...panelProps} onClose={onMobileClose} />
          </div>
        </ModalShell>
      )}
    </>
  );
}
