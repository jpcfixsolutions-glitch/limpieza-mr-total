import {Input, Form} from './FormControls.jsx';
import {ModalShell} from './ModalShell.jsx';
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Search, Plus, Edit2, Trash2, AlertTriangle, X, Package, ScanBarcode, Tags, PackageMinus, ChevronDown, Printer } from "lucide-react";
import { Loader } from "./Loader.jsx";
import { LowStockReport } from "./LowStockReport.jsx";
import { toast } from "sonner";
import api from "../../services/api.js";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner.js";
import { formatStock, hasPackSale, packTypeLabel } from "../../utils/pack.js";
import { calculateOptionalProfitabilityPercent, calculatePriceForProfitability, calculateProductProfitabilities, calculateProfitabilityPercent, formatCatalogPrice, roundPriceInput } from "../../utils/price.js";
import { PaginationBar, paginate, byNameEs } from "./PaginationBar.jsx";
import { PromotionModal } from "./PromotionModal.jsx";
import { ProductExtractionModal } from "./ProductExtractionModal.jsx";
import { ProductAmountMonth } from "./ProductAmountMonth.jsx";
import { getCurrentAmountMonth } from "../../utils/productAmountDate.js";
import { filterCategories } from "../../utils/categorySearch.js";
import { normalizeProductSearch, searchProducts } from "../../utils/productSearch.js";
import { promotionCategoryNames, promotionMatchesCategory, withPromotionsCategory } from "../../utils/promotionCategories.js";

const EMPTY_PRODUCT = { name: "", codbarra: "", price: "", wholesalePrice: "", cost: "", targetProfitability: "40", targetWholesaleProfitability: "", categoryId: null, priceGroupId: null, stock: "", minStock: "", unitsPerPack: "", packPrice: "", packTypeId: null, priceTiers: [], fulfillmentMode: "OWN_STOCK" };
const PRODUCT_DRAFT_STORAGE_KEY = "descartables-yofre:product-draft";

const normalizeSearch = normalizeProductSearch;

function loadProductDraft() {
  try {
    const rawDraft = localStorage.getItem(PRODUCT_DRAFT_STORAGE_KEY);
    if (!rawDraft) return null;

    const draft = JSON.parse(rawDraft);
    if (!draft?.item || typeof draft.item !== "object") return null;

    return {
      item: { ...EMPTY_PRODUCT, ...draft.item },
      isNew: Boolean(draft.isNew),
    };
  } catch {
    try {
      localStorage.removeItem(PRODUCT_DRAFT_STORAGE_KEY);
    } catch {
      // El almacenamiento local puede estar bloqueado por el navegador.
    }
    return null;
  }
}

function saveProductDraft(modal) {
  try {
    localStorage.setItem(PRODUCT_DRAFT_STORAGE_KEY, JSON.stringify({
      item: modal.item,
      isNew: modal.isNew,
      savedAt: new Date().toISOString(),
    }));
  } catch {
    // La app sigue funcionando aunque el navegador no permita almacenamiento local.
  }
}

function clearProductDraft() {
  try {
    localStorage.removeItem(PRODUCT_DRAFT_STORAGE_KEY);
  } catch {
    // No se requiere acción adicional si el navegador no permite almacenamiento local.
  }
}

function isRequestTimeout(error) {
  return error?.code === "ECONNABORTED" || error?.code === "ETIMEDOUT";
}

function toModalItem(product) {
  const { retail: profitability, wholesale: wholesaleProfitability } = calculateProductProfitabilities(product.cost, product.price, product.wholesalePrice);
  return {
    ...product,
    codbarra: product.codbarra || "",
    price: String(product.price),
    wholesalePrice: product.wholesalePrice != null ? String(product.wholesalePrice) : "",
    cost: String(product.cost ?? ""),
    targetProfitability: profitability == null ? "" : profitability.toFixed(2),
    targetWholesaleProfitability: wholesaleProfitability == null ? "" : wholesaleProfitability.toFixed(2),
    stock: String(product.stock),
    minStock: String(product.minStock),
    priceGroupId: product.priceGroupId ?? null,
    packTypeId: product.packTypeId ?? null,
    unitsPerPack: Number(product.unitsPerPack) > 1 ? String(product.unitsPerPack) : "",
    packPrice: product.packPrice != null && product.packPrice !== "" ? String(product.packPrice) : "",
    priceTiers: (product.priceTiers || []).map((t) => ({ quantity: String(t.quantity), price: String(t.price) })),
  };
}

function ProductCategoryCombobox({ categories, value, onChange }) {
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const matches = useMemo(() => filterCategories(categories, query), [categories, query]);
  const selectedCategory = useMemo(
    () => categories.find((category) => String(category.id) === String(value)) || null,
    [categories, value]
  );
  const safeActiveIndex = Math.min(activeIndex, matches.length);

  useEffect(() => {
    setActiveIndex(query && matches.length > 0 ? 1 : 0);
  }, [query, matches.length]);

  useEffect(() => {
    if (!isOpen) return;
    document.getElementById(`product-category-option-${safeActiveIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [isOpen, safeActiveIndex]);

  const selectCategory = (category) => {
    onChange(category?.id ?? null);
    setQuery("");
    setIsOpen(false);
  };

  const handleKeyDown = (event) => {
    const optionCount = matches.length + 1;
    if (event.key === "Escape") {
      setIsOpen(false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => Math.min(current + 1, optionCount - 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === "Enter" && isOpen) {
      event.preventDefault();
      if (query && matches.length === 0) return;
      selectCategory(safeActiveIndex === 0 ? null : matches[safeActiveIndex - 1]);
    }
  };

  return (
    <div className="relative" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
    }}>
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/60" size={18} aria-hidden="true" />
        <Input
          id="product-category"
          type="text"
          role="combobox"
          autoComplete="off"
          value={query}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          onChange={(event) => { setQuery(event.target.value); setIsOpen(true); }}
          onKeyDown={handleKeyDown}
          aria-expanded={isOpen}
          aria-controls="product-category-listbox"
          aria-activedescendant={isOpen ? `product-category-option-${safeActiveIndex}` : undefined}
          aria-autocomplete="list"
          placeholder="Buscar categoría..."
          className="w-full bg-surface text-foreground placeholder-foreground/60 font-medium rounded-xl pl-11 pr-11 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
        />
        {query && <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setQuery(""); setIsOpen(true); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-foreground/45 hover:text-foreground rounded-full" title="Limpiar búsqueda" aria-label="Limpiar búsqueda"><X size={17} /></button>}
      </div>
      {selectedCategory && (
        <div className="mt-2 flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate text-foreground/75 font-medium">Seleccionada: <strong className="text-foreground">{selectedCategory.name}</strong></span>
          <button type="button" onClick={() => selectCategory(null)} className="shrink-0 rounded-md px-2 py-1 text-primary font-bold hover:bg-primary/10 focus:outline-none focus:ring-2 focus:ring-primary/30">Limpiar</button>
        </div>
      )}
      {isOpen && (
        <div className="z-40 mt-2 w-full rounded-xl border border-foreground/15 bg-background p-2 shadow-2xl sm:absolute">
          <div id="product-category-listbox" role="listbox" aria-label="Resultados de categorías" className="max-h-[min(15rem,calc(100vh-14rem))] overflow-y-auto space-y-1">
            <button id="product-category-option-0" type="button" role="option" aria-selected={value == null} onMouseDown={(event) => event.preventDefault()} onClick={() => selectCategory(null)} className={`w-full rounded-lg px-3 py-2 text-left text-sm font-bold outline-none focus:ring-2 focus:ring-primary/30 ${value == null ? "bg-primary/15 text-primary" : "hover:bg-surface"} ${safeActiveIndex === 0 ? "ring-2 ring-primary/30" : ""}`}>Sin categoría</button>
            {matches.map((category, index) => (
              <button key={category.id} id={`product-category-option-${index + 1}`} type="button" role="option" aria-selected={String(value) === String(category.id)} onMouseDown={(event) => event.preventDefault()} onClick={() => selectCategory(category)} className={`w-full rounded-lg px-3 py-2 text-left text-sm font-bold outline-none focus:ring-2 focus:ring-primary/30 ${String(value) === String(category.id) ? "bg-primary/15 text-primary" : "hover:bg-surface"} ${safeActiveIndex === index + 1 ? "ring-2 ring-primary/30" : ""}`}>{category.name}</button>
            ))}
            {matches.length === 0 && <p className="px-3 py-4 text-center text-sm text-foreground/60">No se encontraron categorías</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function InventarioView() {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState(null);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [categoryQuery, setCategoryQuery] = useState("");
  const [activeCategoryIndex, setActiveCategoryIndex] = useState(0);
  const [inventory, setInventory] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [promotionModalOpen, setPromotionModalOpen] = useState(false);
  const [extractionModalOpen, setExtractionModalOpen] = useState(false);
  const [editingPromotion, setEditingPromotion] = useState(null);
  const [categories, setCategories] = useState([]);
  const [initialProductDraft] = useState(() => loadProductDraft());
  const [productModal, setProductModal] = useState(() => initialProductDraft
    ? { isOpen: true, item: initialProductDraft.item, isNew: initialProductDraft.isNew }
    : { isOpen: false, item: null, isNew: false });
  const [deleteModal, setDeleteModal] = useState({ isOpen: false, product: null });
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [lowStockExpanded, setLowStockExpanded] = useState(false);
  const [selectedLowStockCategory, setSelectedLowStockCategory] = useState(null);
  const [lowStockReport, setLowStockReport] = useState(null);
  const [brands, setBrands] = useState([]);
  const [collections, setCollections] = useState([]);
  const [packTypes, setPackTypes] = useState([]);
  const [groupFilter, setGroupFilter] = useState("todos");
  const [selectedIds, setSelectedIds] = useState([]);
  const [assignModal, setAssignModal] = useState(null);
  const [page, setPage] = useState(1);
  const [currentAmountMonth, setCurrentAmountMonth] = useState(getCurrentAmountMonth);
  const saveInFlightRef = useRef(false);

  useEffect(() => {
    const refreshMonth = () => setCurrentAmountMonth(getCurrentAmountMonth());
    const timer = window.setInterval(refreshMonth, 60_000);
    window.addEventListener("focus", refreshMonth);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshMonth);
    };
  }, []);

  useEffect(() => {
    if (initialProductDraft) {
      toast.info("Recuperamos un producto sin guardar", {
        description: "Podés continuar completándolo y guardarlo cuando quieras.",
      });
    }
  }, [initialProductDraft]);

  useEffect(() => {
    if (productModal.isOpen && productModal.item) {
      saveProductDraft(productModal);
    }
  }, [productModal]);

  const closeProductModal = () => {
    clearProductDraft();
    setProductModal({ isOpen: false, item: null, isNew: false });
  };

  async function fetchData() {
    try {
      const [pRes, cRes, bRes, colRes, packRes, promoRes] = await Promise.all([
        api.get("/products"),
        api.get("/categories"),
        api.get("/price-groups", { params: { type: "proveedor" } }),
        api.get("/price-groups", { params: { type: "coleccion" } }),
        api.get("/pack-types"),
        api.get("/promotions"),
      ]);
      setInventory(pRes.data);
      setCategories(cRes.data);
      setBrands(bRes.data);
      setCollections(colRes.data);
      setPackTypes(packRes.data);
      setPromotions(promoRes.data);
    } catch { toast.error("Error al cargar datos"); }
    finally { setLoading(false); }
  }

  useEffect(() => { fetchData(); }, []);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => byNameEs(a.name, b.name)),
    [categories]
  );
  const categoryFilterOptions = useMemo(() => {
    return filterCategories(withPromotionsCategory(sortedCategories).sort((a, b) => byNameEs(a.name, b.name)), categoryQuery);
  }, [sortedCategories, categoryQuery]);
  const selectedCategory = useMemo(
    () => withPromotionsCategory(sortedCategories).find((category) => String(category.id) === String(selectedCategoryId)) || null,
    [sortedCategories, selectedCategoryId]
  );
  const activeCategoryOptionIndex = Math.min(activeCategoryIndex, categoryFilterOptions.length);
  const sortedBrands = useMemo(
    () => [...brands].sort((a, b) => byNameEs(a.name, b.name)),
    [brands]
  );
  const sortedCollections = useMemo(
    () => [...collections].sort((a, b) => byNameEs(a.name, b.name)),
    [collections]
  );

  const filteredInventory = useMemo(() => {
    const term = normalizeSearch(searchTerm);
    const matchingFilters = inventory.filter((p) => {
      const matchesCategory = selectedCategoryId == null || String(p.categoryId) === String(selectedCategoryId);
      const matchesGroup =
        groupFilter === "todos" ||
        (groupFilter === "sin-grupo" && !p.priceGroupId) ||
        (groupFilter === "proveedores" && p.priceGroupType === "proveedor") ||
        (groupFilter === "colecciones" && p.priceGroupType === "coleccion") ||
        String(p.priceGroupId) === String(groupFilter);
      return matchesCategory && matchesGroup;
    });
    return term ? searchProducts(matchingFilters, searchTerm) : matchingFilters.sort((a, b) => byNameEs(a.name, b.name));
  }, [inventory, searchTerm, selectedCategoryId, groupFilter]);

  const filteredRows = useMemo(() => {
    const term = normalizeSearch(searchTerm);
    const code = searchTerm.trim();
    const promotionRows = groupFilter === "todos"
      ? promotions
        .filter((promotion) => promotionMatchesCategory(promotion, selectedCategory, inventory))
        .filter((promotion) => !term || normalizeSearch(`${promotion.name} ${promotion.description || ""}`).includes(term) || promotion.items.some((item) => normalizeSearch(item.name).includes(term) || String(item.codbarra || "").includes(code)))
        .map((promotion) => ({ ...promotion, rowType: "promotion", rowId: `promotion-${promotion.id}` }))
      : [];
    const rows = [...filteredInventory.map((product) => ({ ...product, rowType: "product", rowId: `product-${product.id}` })), ...promotionRows];
    return term ? rows : rows.sort((a, b) => byNameEs(a.name, b.name));
  }, [filteredInventory, promotions, inventory, searchTerm, selectedCategory, groupFilter]);

  useEffect(() => { setPage(1); }, [searchTerm, selectedCategoryId, groupFilter]);

  useEffect(() => {
    setActiveCategoryIndex(categoryQuery && categoryFilterOptions.length > 0 ? 1 : 0);
  }, [categoryQuery, categoryFilterOptions.length]);

  useEffect(() => {
    if (!categoryMenuOpen) return;
    document.getElementById(`category-filter-option-${activeCategoryOptionIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [categoryMenuOpen, activeCategoryOptionIndex]);

  const paged = paginate(filteredRows, page);
  const lowStockItems = useMemo(
    () => inventory.filter((p) => p.stock <= p.minStock).sort((a, b) => byNameEs(a.name, b.name)),
    [inventory]
  );
  const lowStockByCategory = useMemo(() => {
    const groups = new Map();

    lowStockItems.forEach((product) => {
      const category = String(product.category || "").trim() || "Sin categoría";
      const products = groups.get(category) || [];
      products.push(product);
      groups.set(category, products);
    });

    return [...groups.entries()]
      .sort(([categoryA], [categoryB]) => byNameEs(categoryA, categoryB))
      .map(([category, products]) => ({ category, products }));
  }, [lowStockItems]);

  const selectedLowStockGroup = lowStockByCategory.find(
    ({ category }) => category === selectedLowStockCategory
  );

  const finishLowStockPrint = useCallback(() => setLowStockReport(null), []);

  const handleAddProduct = () => {
    setProductModal({
      isOpen: true,
      item: { ...EMPTY_PRODUCT, categoryId: sortedCategories[0]?.id ?? null },
      isNew: true,
    });
  };

  const inventoryByBarcode = useMemo(() => {
    const map = new Map();
    for (const p of inventory) {
      const code = p.codbarra && String(p.codbarra);
      if (code && !map.has(code)) map.set(code, p);
    }
    return map;
  }, [inventory]);

  const openNewProductWithBarcode = useCallback((code) => {
    setProductModal({
      isOpen: true,
      item: { ...EMPTY_PRODUCT, codbarra: code, categoryId: sortedCategories[0]?.id ?? null },
      isNew: true,
    });
    setSearchTerm("");
    toast.info("Código no registrado", { description: "Completá los datos del nuevo producto" });
  }, [sortedCategories]);

  const openEditProduct = useCallback((product) => {
    setProductModal({ isOpen: true, item: toModalItem(product), isNew: false });
    toast.success(`Producto encontrado: ${product.name}`);
  }, []);

  const openInactiveProduct = useCallback((product) => {
    setProductModal({
      isOpen: true,
      item: toModalItem({ ...product, isAvailable: true }),
      isNew: false,
    });
    setSearchTerm("");
    toast.info("Producto encontrado en productos dados de baja", {
      description: "Revisá sus datos y guardalo para volver a activarlo.",
      duration: 7000,
    });
  }, []);

  const findProductByBarcode = useCallback((code) => {
    return inventoryByBarcode.get(String(code));
  }, [inventoryByBarcode]);

  const handleBarcodeScan = useCallback(async (code) => {
    const product = findProductByBarcode(code);
    if (product) {
      openEditProduct(product);
      return;
    }

    try {
      const response = await api.get(`/products/by-barcode/${encodeURIComponent(code)}?includeInactive=true`);
      openInactiveProduct(response.data);
    } catch (error) {
      if (error.response?.status === 404) {
        openNewProductWithBarcode(code);
      } else {
        toast.error(error.response?.data?.message || "No se pudo verificar el código de barras");
      }
    }
  }, [findProductByBarcode, openEditProduct, openInactiveProduct, openNewProductWithBarcode]);

  useBarcodeScanner({
    onScan: handleBarcodeScan,
    enabled: !productModal.isOpen && !deleteModal.isOpen && !extractionModalOpen,
  });

  const handleSearchKeyDown = (e) => {
    if (e.key !== "Enter" || !searchTerm.trim()) return;
    const code = searchTerm.trim();
    if (!/^\d+$/.test(code)) return;

    e.preventDefault();
    handleBarcodeScan(code);
  };

  const handleDeleteProduct = async () => {
    if (!deleteModal.product || deleting) return;
    setDeleting(true);
    try {
      const removed = deleteModal.product;
      await api.delete(`/products/${removed.id}`);
      setInventory((current) => current.filter((product) => product.id !== removed.id));
      setSelectedIds((current) => current.filter((id) => id !== removed.id));
      setProductModal((current) => current.item?.id === removed.id
        ? { isOpen: false, item: null, isNew: false }
        : current);
      toast.success(`"${removed.name}" dado de baja del catálogo`);
      setDeleteModal({ isOpen: false, product: null });
    } catch (err) {
      toast.error(err.response?.data?.message || "Error al eliminar el producto");
    } finally {
      setDeleting(false);
    }
  };

  const handleDeletePromotion = async (promotion) => {
    if (!window.confirm(`¿Eliminar la promoción "${promotion.name}"?`)) return;
    try {
      await api.delete(`/promotions/${promotion.id}`);
      setPromotions((current) => current.filter((item) => item.id !== promotion.id));
      toast.success(`"${promotion.name}" eliminada`);
    } catch (error) {
      toast.error(error.response?.data?.message || "No se pudo eliminar la promoción");
    }
  };

  const handleSaveProduct = async () => {
    if (!productModal.item?.name) { toast.error("El nombre del producto es obligatorio"); return; }
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setSubmitting(true);
    try {
      const payload = {
        name: productModal.item.name,
        codbarra: productModal.item.codbarra?.trim() || null,
        categoryId: productModal.item.categoryId ? Number(productModal.item.categoryId) : null,
        isAvailable: productModal.item.isAvailable !== false,
        price: parseFloat(productModal.item.price) || 0,
        wholesalePrice: parseFloat(productModal.item.wholesalePrice) || 0,
        cost: parseFloat(productModal.item.cost) || 0,
        stock: parseInt(productModal.item.stock, 10) || 0,
        minStock: parseInt(productModal.item.minStock, 10) || 0,
        priceGroupId: productModal.item.priceGroupId || null,
        packTypeId: productModal.item.packTypeId || null,
        unitsPerPack: parseInt(productModal.item.unitsPerPack, 10) || 1,
        packPrice: productModal.item.packPrice === "" || productModal.item.packPrice == null
          ? null
          : parseFloat(productModal.item.packPrice),
        priceTiers: (productModal.item.priceTiers || [])
          .map((t) => ({ quantity: parseInt(t.quantity, 10), price: parseFloat(t.price) }))
          .filter((t) => t.quantity >= 2 && Number.isFinite(t.price) && t.price >= 0),
        fulfillmentMode: productModal.item.fulfillmentMode === "WAREHOUSE_DIRECT" ? "WAREHOUSE_DIRECT" : "OWN_STOCK",
      };

      let savedProduct;
      if (productModal.isNew) {
        const response = await api.post("/products", payload);
        savedProduct = response.data;
        toast.success(savedProduct.reactivated ? "Producto recuperado y activado nuevamente" : "Producto creado exitosamente");
      } else {
        const response = await api.put(`/products/${productModal.item.id}`, {
          ...payload,
          recordStockModification: true,
        });
        savedProduct = response.data;
        toast.success(savedProduct.reactivated ? "Producto recuperado y activado nuevamente" : "Producto actualizado exitosamente");
      }

      setInventory((current) => current.some((product) => product.id === savedProduct.id)
        ? current.map((product) => product.id === savedProduct.id ? savedProduct : product)
        : [...current, savedProduct]);
      clearProductDraft();
      setProductModal({ isOpen: false, item: null, isNew: false });
    } catch (err) {
      if (isRequestTimeout(err)) {
        toast.error("El guardado tardó demasiado", {
          description: "Tus datos siguen guardados en este dispositivo. Revisá la conexión e intentá nuevamente.",
          duration: 8000,
        });
      } else {
        toast.error(err.response?.data?.message || "Error al guardar");
      }
    } finally {
      saveInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const toggleSelected = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const visibleProducts = paged.slice.filter((row) => row.rowType === "product");
  const allVisibleSelected = visibleProducts.length > 0 && visibleProducts.every((p) => selectedIds.includes(p.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visible = new Set(visibleProducts.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visible.has(id)));
    } else {
      setSelectedIds((prev) => [...new Set([...prev, ...visibleProducts.map((p) => p.id)])]);
    }
  };

  const handleBulkAssign = async (priceGroupId) => {
    if (selectedIds.length === 0) return;
    setSubmitting(true);
    try {
      await api.post("/products/bulk-assign", { productIds: selectedIds, priceGroupId });
      toast.success(priceGroupId ? `Asignados ${selectedIds.length} productos` : "Grupo quitado");
      setSelectedIds([]);
      setAssignModal(null);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.message || "Error al asignar");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedBrandId = brands.some((b) => b.id === Number(productModal.item?.priceGroupId))
    ? Number(productModal.item.priceGroupId)
    : "";
  const selectedCollectionId = collections.some((c) => c.id === Number(productModal.item?.priceGroupId))
    ? Number(productModal.item.priceGroupId)
    : "";

  const selectCategoryFilter = (category) => {
    setSelectedCategoryId(category?.id ?? null);
    setCategoryQuery("");
    setCategoryMenuOpen(false);
  };

  const handleCategoryKeyDown = (event) => {
    const optionCount = categoryFilterOptions.length + 1;

    if (event.key === "Escape") {
      setCategoryMenuOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setCategoryMenuOpen(true);
      setActiveCategoryIndex((current) => Math.min(current + 1, optionCount - 1));
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setCategoryMenuOpen(true);
      setActiveCategoryIndex((current) => Math.max(current - 1, 0));
      return;
    }

    if (event.key === "Enter" && categoryMenuOpen) {
      event.preventDefault();
      if (categoryQuery && categoryFilterOptions.length === 0) return;
      selectCategoryFilter(activeCategoryOptionIndex === 0 ? null : categoryFilterOptions[activeCategoryOptionIndex - 1]);
    }
  };

  return (
    <div className="flex-1 min-w-0 p-4 pb-20 md:p-8 overflow-y-auto relative">
      {loading && <Loader />}
      <div className="mb-6 md:mb-8">
        <h1 className="text-foreground font-bold text-2xl md:text-4xl mb-1 md:mb-2">Gestión de Inventario</h1>
        <p className="text-foreground/80 font-medium text-sm">Controlá tu stock y productos</p>
      </div>

      {lowStockItems.length > 0 && (
        <div className="bg-primary/20 border border-primary/40 rounded-xl mb-6 shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-2 sm:flex-nowrap">
            <button
              type="button"
              onClick={() => setLowStockExpanded((current) => !current)}
              aria-expanded={lowStockExpanded}
              className="w-full min-w-0 flex items-center gap-3 p-4 text-left hover:bg-primary/10 transition-colors sm:w-auto sm:flex-1"
            >
              <AlertTriangle className="text-foreground shrink-0" size={22} />
              <div className="flex-1 min-w-0">
                <h3 className="text-foreground font-bold">Alerta de Stock Bajo</h3>
                <p className="text-foreground/80 font-medium text-sm">{lowStockItems.length} productos en {lowStockByCategory.length} categorías.</p>
              </div>
              <ChevronDown className={`shrink-0 text-foreground transition-transform ${lowStockExpanded ? "rotate-180" : ""}`} size={22} />
            </button>
            <button
              type="button"
              onClick={() => setLowStockReport({
                groups: lowStockByCategory,
                productCount: lowStockItems.length,
                date: new Date(),
              })}
              disabled={Boolean(lowStockReport)}
              className="mx-4 mb-3 inline-flex shrink-0 items-center gap-2 rounded-lg border border-primary/40 bg-surface px-3 py-2 text-sm font-bold text-foreground transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 sm:ml-0 sm:mb-0"
            >
              <Printer size={17} aria-hidden="true" />
              Imprimir faltantes (A4)
            </button>
          </div>

          {lowStockExpanded && (
            <div className="border-t border-primary/30 p-4">

              <div className="flex flex-wrap gap-2 max-h-36 overflow-y-auto pr-1" aria-label="Categorías con stock bajo">
                {lowStockByCategory.map(({ category, products }) => {
                  const isSelected = selectedLowStockCategory === category;
                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setSelectedLowStockCategory(isSelected ? null : category)}
                      aria-pressed={isSelected}
                      className={`rounded-full border px-3 py-1.5 text-sm font-bold transition-all ${
                        isSelected
                          ? "bg-primary border-primary text-foreground shadow-sm"
                          : "bg-surface border-primary/30 text-primary hover:bg-primary/10"
                      }`}
                    >
                      {category} <span className="opacity-80">· {products.length}</span>
                    </button>
                  );
                })}
              </div>

              {selectedLowStockGroup && (
                <div className="mt-4 rounded-xl border border-primary/30 bg-surface/90 shadow-sm overflow-hidden">
                  <div className="flex items-center justify-between gap-3 border-b border-foreground/10 px-4 py-3">
                    <div>
                      <h4 className="text-foreground font-bold">{selectedLowStockGroup.category}</h4>
                      <p className="text-foreground/60 text-xs font-medium">{selectedLowStockGroup.products.length} productos con faltantes</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedLowStockCategory(null)}
                      className="text-primary hover:text-secondary text-sm font-bold transition-colors"
                    >
                      Cerrar
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto divide-y divide-foreground/10">
                    {selectedLowStockGroup.products.map((product) => (
                      <div key={product.id} className="flex items-center justify-between gap-4 px-4 py-3">
                        <span className="min-w-0 flex-1 text-foreground font-bold text-sm leading-snug break-words">{product.name}</span>
                        <div className="shrink-0 flex items-center gap-3 text-right text-xs font-bold whitespace-nowrap">
                          <span className="text-red-600">Stock: {product.stock}</span>
                          <span className="text-foreground/60">Mín.: {product.minStock}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {lowStockReport && <LowStockReport {...lowStockReport} onAfterPrint={finishLowStockPrint} />}

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="flex-1 relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/60" size={20} />
          <Input
            type="text"
            placeholder="Buscar o escanear código de barras..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            className="w-full bg-surface text-foreground placeholder-foreground/60 font-medium rounded-xl pl-12 pr-20 py-3 md:py-4 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
          />
          {searchTerm && <button type="button" onClick={() => setSearchTerm("")} className="absolute right-11 top-1/2 -translate-y-1/2 p-1 text-foreground/45 hover:text-foreground rounded-full" title="Limpiar búsqueda" aria-label="Limpiar búsqueda"><X size={18} /></button>}
          <ScanBarcode className="absolute right-4 top-1/2 -translate-y-1/2 text-foreground/40" size={20} title="Escaneá para abrir edición" />
        </div>
        <div className="flex gap-2 shrink-0 flex-wrap"><button onClick={() => setPromotionModalOpen(true)} className="bg-primary hover:brightness-110 text-foreground font-bold px-4 py-3 md:py-4 rounded-xl flex items-center justify-center gap-2 transition-all text-sm shadow-md"><Tags size={18} /> Nueva Promoción</button><button onClick={() => setExtractionModalOpen(true)} className="bg-surface border border-foreground/20 hover:bg-background text-foreground font-bold px-4 py-3 md:py-4 rounded-xl flex items-center justify-center gap-2 transition-all text-sm shadow-md"><PackageMinus size={18} /> Extraer productos</button><button onClick={handleAddProduct} className="bg-secondary hover:brightness-125 text-foreground font-bold px-5 py-3 md:py-4 rounded-xl flex items-center justify-center gap-2 transition-all text-sm md:text-base shadow-md shadow-secondary/20"><Plus size={20} /> Nuevo Producto</button></div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
        <div>
          <label htmlFor="category-filter" className="text-foreground/80 font-bold text-sm block mb-2">Categoría</label>
          <div
            className="relative"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setCategoryMenuOpen(false);
            }}
          >
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-foreground/60" size={18} aria-hidden="true" />
              <Input
                id="category-filter"
                type="text"
                role="combobox"
                autoComplete="off"
                value={categoryQuery}
                onFocus={() => setCategoryMenuOpen(true)}
                onClick={() => setCategoryMenuOpen(true)}
                onChange={(event) => { setCategoryQuery(event.target.value); setCategoryMenuOpen(true); }}
                onKeyDown={handleCategoryKeyDown}
                aria-expanded={categoryMenuOpen}
                aria-controls="category-filter-listbox"
                aria-activedescendant={categoryMenuOpen ? `category-filter-option-${activeCategoryOptionIndex}` : undefined}
                aria-autocomplete="list"
                placeholder="Buscar categoría..."
                className="w-full bg-surface text-foreground placeholder-foreground/60 font-medium rounded-xl pl-11 pr-11 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
              />
              {categoryQuery && <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setCategoryQuery(""); setCategoryMenuOpen(true); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-foreground/45 hover:text-foreground rounded-full" title="Limpiar búsqueda" aria-label="Limpiar búsqueda"><X size={17} /></button>}
            </div>
            {selectedCategory && (
              <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-foreground/75 font-medium">Seleccionada: <strong className="text-foreground">{selectedCategory.name}</strong></span>
                <button
                  type="button"
                  onClick={() => selectCategoryFilter(null)}
                  className="shrink-0 rounded-md px-2 py-1 text-primary font-bold hover:bg-primary/10 focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  Limpiar
                </button>
              </div>
            )}
            {categoryMenuOpen && (
              <div className="z-30 mt-2 w-full rounded-xl border border-foreground/15 bg-background p-2 shadow-2xl sm:absolute">
                <div id="category-filter-listbox" role="listbox" aria-label="Resultados de categorías" className="max-h-[min(15rem,calc(100vh-14rem))] overflow-y-auto space-y-1">
                  <button
                    id="category-filter-option-0"
                    type="button"
                    role="option"
                    aria-selected={selectedCategoryId == null}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectCategoryFilter(null)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm font-bold outline-none focus:ring-2 focus:ring-primary/30 ${selectedCategoryId == null ? "bg-primary/15 text-primary" : "hover:bg-surface"} ${activeCategoryOptionIndex === 0 ? "ring-2 ring-primary/30" : ""}`}
                  >
                    Todas las categorías
                  </button>
                  {categoryFilterOptions.map((category, index) => (
                    <button
                      key={category.id}
                      id={`category-filter-option-${index + 1}`}
                      type="button"
                      role="option"
                      aria-selected={String(selectedCategoryId) === String(category.id)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectCategoryFilter(category)}
                      className={`w-full rounded-lg px-3 py-2 text-left text-sm font-bold outline-none focus:ring-2 focus:ring-primary/30 ${String(selectedCategoryId) === String(category.id) ? "bg-primary/15 text-primary" : "hover:bg-surface"} ${activeCategoryOptionIndex === index + 1 ? "ring-2 ring-primary/30" : ""}`}
                    >
                      {category.name}
                    </button>
                  ))}
                  {categoryFilterOptions.length === 0 && <p className="px-3 py-4 text-center text-sm text-foreground/60">No se encontraron categorías</p>}
                </div>
              </div>
            )}
          </div>
        </div>
        <div>
          <label className="text-foreground/80 font-bold text-sm block mb-2">Proveedor / Colección</label>
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-foreground/15 focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm"
          >
            <option value="todos">Todos los grupos</option>
            <option value="sin-grupo">Sin proveedor/colección</option>
            <option value="proveedores">Solo proveedores</option>
            <option value="colecciones">Solo colecciones</option>
            {sortedBrands.length > 0 && (
              <optgroup label="Proveedores">
                {sortedBrands.map((b) => (
                  <option key={b.id} value={String(b.id)}>{b.name}</option>
                ))}
              </optgroup>
            )}
            {sortedCollections.length > 0 && (
              <optgroup label="Colecciones">
                {sortedCollections.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      </div>

      {searchTerm.trim() && (
        <p className="mb-4 text-sm font-medium text-foreground/70">
          {filteredRows.length} resultado{filteredRows.length === 1 ? "" : "s"} para “{searchTerm.trim()}”
        </p>
      )}

      {searchTerm.trim() && filteredRows.length === 0 && (selectedCategoryId != null || groupFilter !== "todos") && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground/80">
          <span className="font-medium">Revisá los filtros activos: pueden estar ocultando productos.</span>
          <button
            type="button"
            onClick={() => { setSelectedCategoryId(null); setGroupFilter("todos"); }}
            className="text-primary font-bold hover:underline focus:outline-none focus:ring-2 focus:ring-primary/30 rounded"
          >
            Limpiar filtros
          </button>
        </div>
      )}

      {selectedIds.length > 0 && (
        <div className="mb-4 bg-secondary text-foreground rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 shadow-md">
          <span className="font-bold text-sm flex-1">{selectedIds.length} productos seleccionados</span>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setAssignModal("proveedor")} className="bg-foreground/15 hover:bg-foreground/25 font-bold text-xs px-3 py-2 rounded-lg">Asignar proveedor</button>
            <button onClick={() => setAssignModal("coleccion")} className="bg-foreground/15 hover:bg-foreground/25 font-bold text-xs px-3 py-2 rounded-lg">Asignar colección</button>
            <button onClick={() => handleBulkAssign(null)} className="bg-foreground/15 hover:bg-foreground/25 font-bold text-xs px-3 py-2 rounded-lg">Quitar grupo</button>
            <button onClick={() => setSelectedIds([])} className="bg-foreground/15 hover:bg-foreground/25 font-bold text-xs px-3 py-2 rounded-lg">Cancelar</button>
          </div>
        </div>
      )}

      <div className="bg-surface rounded-xl overflow-hidden border border-foreground/15 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1140px]">
            <thead>
              <tr className="border-b border-foreground/15">
                <th className="p-4 w-10">
                  <Input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAllVisible} className="accent-primary w-4 h-4" />
                </th>
                <th className="text-left text-foreground/80 font-bold p-4">Producto</th>
                <th className="text-center text-foreground/80 font-bold p-4 whitespace-nowrap">Acciones</th>
                <th className="text-left text-foreground/80 font-bold p-4 whitespace-nowrap">Cód. Barras</th>
                <th className="text-left text-foreground/80 font-bold p-4">Categoría</th>
                <th className="text-left text-foreground/80 font-bold p-4">Costo</th>
                <th className="text-left text-foreground/80 font-bold p-4">Precio</th>
                <th className="text-left text-foreground/80 font-bold p-4">Rentabilidad</th>
                <th className="text-left text-foreground/80 font-bold p-4">Stock</th>
                <th className="text-left text-foreground/80 font-bold p-4 whitespace-nowrap">Min. Stock</th>
                <th className="text-left text-foreground/80 font-bold p-4">Estado</th>
              </tr>
            </thead>
            <tbody>
              {paged.slice.length === 0 && (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-foreground/60 font-medium">
                    No hay productos para mostrar
                  </td>
                </tr>
              )}
              {paged.slice.map((row) => {
                if (row.rowType === "promotion") {
                  const hasStock = Number(row.availableQuantity) > 0;
                  const profitability = calculateProfitabilityPercent(row.cost, row.price);
                  const categoryLabel = promotionCategoryNames(row, inventory).join(" · ");
                  const detail = [
                    row.items.map((item) => `${item.quantity}× ${item.name}`).join(" · "),
                    row.description,
                  ].filter(Boolean).join("\n");
                  return (
                    <tr key={row.rowId} className="border-b border-foreground/15 bg-primary/[0.06] hover:bg-primary/[0.1] transition-colors">
                      <td className="p-4"><span className="block w-4 h-4" title="Las promociones no participan de la selección masiva" /></td>
                      <td className="p-4 min-w-[260px] max-w-[420px] align-top"><div className="flex items-center gap-2 min-w-0" title={detail}><span className="text-foreground font-bold block truncate leading-snug">{row.name}</span><span className="shrink-0 bg-primary/15 text-primary px-2 py-0.5 rounded-full text-[10px] font-black uppercase">Promoción</span></div></td>
                      <td className="p-3 text-center whitespace-nowrap"><div className="flex items-center justify-center gap-2"><button onClick={() => { setEditingPromotion(row); setPromotionModalOpen(true); }} className="text-primary hover:text-secondary transition-colors p-1" title="Editar promoción"><Edit2 size={18} /></button><button onClick={() => handleDeletePromotion(row)} className="text-foreground/60 hover:text-red-500 transition-colors p-1" title="Eliminar promoción"><Trash2 size={18} /></button></div></td>
                      <td className="p-4 whitespace-nowrap"><span className="text-foreground/40 font-medium text-sm">—</span></td>
                      <td className="p-4 max-w-[140px]"><span className="block max-w-[140px] truncate text-foreground/80 font-medium text-sm" title={categoryLabel}>{categoryLabel}</span></td>
                      <td className="p-4 whitespace-nowrap"><span className="text-foreground font-bold">${formatCatalogPrice(row.cost || 0)}</span></td>
                      <td className="p-4 whitespace-nowrap"><span className="text-foreground font-black">${formatCatalogPrice(row.price)}</span></td>
                      <td className="p-4 whitespace-nowrap">
                        {profitability == null
                          ? <span className="text-foreground/50 font-medium text-sm">Sin costo</span>
                          : <span className={`font-black ${profitability >= 40 ? "text-success" : profitability >= 0 ? "text-yellow-700" : "text-red-600"}`}>{profitability.toFixed(2)}%</span>}
                      </td>
                      <td className="p-4 whitespace-nowrap"><span className="text-foreground font-bold">{row.availableQuantity} u.</span></td>
                      <td className="p-4 whitespace-nowrap"><span className="text-foreground/40 font-medium text-sm">—</span></td>
                      <td className="p-3"><span className={`inline-flex items-center justify-center whitespace-nowrap shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold leading-none ${hasStock ? "bg-success/10 text-success" : "bg-red-500/15 text-red-600"}`}>{hasStock ? "OK" : "Sin stock"}</span></td>
                    </tr>
                  );
                }
                const product = row;
                const noStock = product.stock === 0;
                const lowStock = !noStock && product.stock <= product.minStock;
                const profitability = calculateProfitabilityPercent(product.cost, product.price);
                const wholesaleProfitability = calculateOptionalProfitabilityPercent(product.cost, product.wholesalePrice);
                return (
                  <tr key={product.id} className="border-b border-foreground/15 hover:bg-background/50 transition-colors">
                    <td className="p-4">
                      <Input type="checkbox" checked={selectedIds.includes(product.id)} onChange={() => toggleSelected(product.id)} className="accent-primary w-4 h-4" />
                    </td>
                    <td className="p-4 min-w-[260px] max-w-[420px] align-top">
                      <span className="text-foreground font-bold block whitespace-normal break-words leading-snug" title={product.name}>
                        {product.name}
                      </span>
                      {product.fulfillmentMode === "WAREHOUSE_DIRECT" && <span className="inline-block mt-1 text-[10px] font-black uppercase bg-primary/15 text-primary px-2 py-0.5 rounded-full">Directo desde Galpón · disponible {product.warehouseStock || 0}</span>}
                    </td>
                    <td className="p-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-2">
                        <button
                          onClick={() => openEditProduct(product)}
                          className="text-primary hover:text-secondary transition-colors p-1"
                          title="Editar producto"
                        >
                          <Edit2 size={18} />
                        </button>
                        <button
                          onClick={() => setDeleteModal({ isOpen: true, product })}
                          className="text-foreground/60 hover:text-red-500 transition-colors p-1"
                          title="Eliminar producto"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </td>
                    <td className="p-4 whitespace-nowrap">
                      <span className="text-foreground/80 font-medium font-mono text-sm">
                        {product.codbarra || "—"}
                      </span>
                    </td>
                    <td className="p-4 max-w-[140px]"><span className="text-foreground/80 font-medium block truncate">{product.category}</span></td>
                    <td className="p-4">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="whitespace-nowrap text-foreground/80 font-medium">${Number(product.cost || 0).toFixed(2)}</span>
                        <ProductAmountMonth label="Costo" updatedAt={product.costUpdatedAt} currentMonth={currentAmountMonth} />
                      </div>
                    </td>
                    <td className="p-4 whitespace-nowrap">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-foreground font-black">Minorista: ${formatCatalogPrice(product.price)}</span>
                        <ProductAmountMonth label="Precio minorista" updatedAt={product.priceUpdatedAt} currentMonth={currentAmountMonth} />
                      </div>
                      {Number(product.wholesalePrice) > 0 && <span className="text-success font-bold text-xs block">Mayorista: ${formatCatalogPrice(product.wholesalePrice)}</span>}
                      {hasPackSale(product) && (
                        <span className="text-foreground/60 font-medium text-xs">{packTypeLabel(product)} x{product.unitsPerPack} ${formatCatalogPrice(product.packPrice)}</span>
                      )}
                      {Array.isArray(product.priceTiers) && product.priceTiers.length > 0 && (
                        <span className="text-foreground/50 font-medium text-[11px] block">
                          {product.priceTiers.map((t) => `x${t.quantity}`).join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="p-4 whitespace-nowrap">
                      {profitability == null
                        ? <span className="text-foreground/50 font-medium text-sm">Sin costo</span>
                        : <span className={`font-black block ${profitability >= 40 ? "text-success" : profitability >= 0 ? "text-yellow-700" : "text-red-600"}`}>Minorista: {profitability.toFixed(2)}%</span>}
                      {wholesaleProfitability != null && <span className={`font-bold text-xs block ${wholesaleProfitability >= 40 ? "text-success" : wholesaleProfitability >= 0 ? "text-yellow-700" : "text-red-600"}`}>Mayorista: {wholesaleProfitability.toFixed(2)}%</span>}
                    </td>
                    <td className="p-4 whitespace-nowrap">
                      <span className="text-foreground font-bold">{formatStock(product.stock, product.unitsPerPack, packTypeLabel(product))}</span>
                    </td>
                    <td className="p-4 whitespace-nowrap"><span className="text-foreground/80 font-medium">{product.minStock} u.</span></td>
                    <td className="p-3">
                      <span
                        title={noStock ? "Sin stock" : lowStock ? "Stock bajo" : "Stock OK"}
                        className={`inline-flex items-center justify-center whitespace-nowrap shrink-0 px-2 py-0.5 rounded-full text-[11px] font-bold leading-none ${noStock ? "bg-red-500/15 text-red-600" : lowStock ? "bg-primary/30 text-foreground" : "bg-success/10 text-success"}`}
                      >
                        {noStock ? "Sin stock" : lowStock ? "Bajo" : "OK"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {paged.total > 0 && (
          <div className="px-4 border-t border-foreground/15">
            <PaginationBar
              page={paged.page}
              pageCount={paged.pageCount}
              total={paged.total}
              start={paged.start}
              end={paged.end}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>

      {extractionModalOpen && <ProductExtractionModal products={inventory} onClose={() => setExtractionModalOpen(false)} onCreated={fetchData} />}

      {productModal.isOpen && productModal.item && (
        <ModalShell onClose={closeProductModal} className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <Form initialZero={productModal.isNew} onSubmit={e => { e.preventDefault(); return (handleSaveProduct)(); }} className="bg-background rounded-2xl w-full max-w-md border border-surface h-[calc(100dvh-2rem)] max-h-[860px] grid grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden shadow-2xl">
            <div className="p-6 border-b border-surface flex items-center justify-between bg-background relative z-10">
              <h2 className="text-primary font-bold text-2xl flex items-center gap-2">
                <Package size={24} className="text-foreground" />
                {productModal.isNew ? "Nuevo Producto" : "Editar Producto"}
              </h2>
              <button type="button" onClick={closeProductModal} disabled={submitting} className="text-foreground/60 hover:text-foreground transition-colors disabled:opacity-50">
                <X size={24} />
              </button>
            </div>
            <fieldset disabled={submitting} className="min-h-0 p-6 space-y-4 overflow-y-auto overscroll-contain disabled:opacity-70">
              {[
                { label: "Nombre del producto", field: "name", type: "text", placeholder: "Ej. Vaso térmico 180 cc" },
                { label: "Código de barras", field: "codbarra", type: "text", placeholder: "Escaneá o ingresá solo números", numeric: true },
              ].map(({ label, field, type, placeholder, numeric }) => (
                <div key={field}>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">{label}</label>
                  <Input
                    type={type}
                    value={productModal.item[field] ?? ""}
                    onChange={(e) => {
                      const val = numeric ? e.target.value.replace(/[^0-9]/g, "") : e.target.value;
                      setProductModal((prev) => ({ ...prev, item: { ...prev.item, [field]: val } }));
                    }}
                    className="w-full bg-surface text-foreground placeholder-foreground/50 font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all font-mono"
                    placeholder={placeholder}
                    inputMode={numeric ? "numeric" : undefined}
                  />
                </div>
              ))}
              <div>
                <label htmlFor="product-category" className="text-foreground/80 font-bold text-sm block mb-2">Categoría</label>
                <ProductCategoryCombobox
                  categories={sortedCategories}
                  value={productModal.item.categoryId ?? ""}
                  onChange={(categoryId) => setProductModal((prev) => ({
                    ...prev,
                    item: { ...prev.item, categoryId: categoryId == null ? null : Number(categoryId) },
                  }))}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Proveedor</label>
                  <select
                    value={selectedBrandId}
                    onChange={(e) => setProductModal((prev) => ({
                      ...prev,
                      item: { ...prev.item, priceGroupId: e.target.value ? Number(e.target.value) : null },
                    }))}
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  >
                    <option value="">Sin proveedor</option>
                    {sortedBrands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Colección</label>
                  <select
                    value={selectedCollectionId}
                    disabled={Boolean(selectedBrandId)}
                    onChange={(e) => setProductModal((prev) => ({
                      ...prev,
                      item: { ...prev.item, priceGroupId: e.target.value ? Number(e.target.value) : null },
                    }))}
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all disabled:opacity-50"
                  >
                    <option value="">{selectedBrandId ? "Usá proveedor o colección, no ambas" : "Sin colección"}</option>
                    {sortedCollections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Costo ($)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={productModal.item.cost}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                      setProductModal((prev) => {
                        const profitability = calculateProfitabilityPercent(val, prev.item.price);
                        const wholesaleProfitability = calculateOptionalProfitabilityPercent(val, prev.item.wholesalePrice);
                        return { ...prev, item: { ...prev.item, cost: val, targetProfitability: profitability == null ? "" : profitability.toFixed(2), targetWholesaleProfitability: wholesaleProfitability == null ? "" : wholesaleProfitability.toFixed(2) } };
                      });
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="0"
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  />
                </div>
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Precio minorista ($)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={productModal.item.price}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                      setProductModal((prev) => {
                        const profitability = calculateProfitabilityPercent(prev.item.cost, val);
                        return { ...prev, item: { ...prev.item, price: val, targetProfitability: profitability == null ? "" : profitability.toFixed(2) } };
                      });
                    }}
                    onBlur={(e) => setProductModal((prev) => {
                      const price = roundPriceInput(e.target.value);
                      const profitability = calculateProfitabilityPercent(prev.item.cost, price);
                      return { ...prev, item: { ...prev.item, price, targetProfitability: profitability == null ? "" : profitability.toFixed(2) } };
                    })}
                    onFocus={(e) => e.target.select()}
                    placeholder="0"
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  />
                </div>
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Precio mayorista ($)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={productModal.item.wholesalePrice ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                      setProductModal((prev) => {
                        const profitability = calculateOptionalProfitabilityPercent(prev.item.cost, val);
                        return { ...prev, item: { ...prev.item, wholesalePrice: val, targetWholesaleProfitability: profitability == null ? "" : profitability.toFixed(2) } };
                      });
                    }}
                    onBlur={(e) => setProductModal((prev) => {
                      const wholesalePrice = roundPriceInput(e.target.value);
                      const profitability = calculateOptionalProfitabilityPercent(prev.item.cost, wholesalePrice);
                      return { ...prev, item: { ...prev.item, wholesalePrice, targetWholesaleProfitability: profitability == null ? "" : profitability.toFixed(2) } };
                    })}
                    onFocus={(e) => e.target.select()}
                    placeholder="0"
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  />
                </div>
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Rentabilidad minorista (%)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={productModal.item.targetProfitability ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                      setProductModal((prev) => {
                        const price = calculatePriceForProfitability(prev.item.cost, val);
                        return { ...prev, item: { ...prev.item, targetProfitability: val, price: Number.isFinite(price) ? String(price) : prev.item.price } };
                      });
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="40"
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  />
                </div>
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Rentabilidad mayorista (%)</label>
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={productModal.item.targetWholesaleProfitability ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                      setProductModal((prev) => {
                        const wholesalePrice = calculatePriceForProfitability(prev.item.cost, val);
                        return { ...prev, item: { ...prev.item, targetWholesaleProfitability: val, wholesalePrice: Number.isFinite(wholesalePrice) ? String(wholesalePrice) : prev.item.wholesalePrice } };
                      });
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="40"
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  />
                </div>
                <p className="sm:col-span-2 text-foreground/60 font-medium text-xs">
                  Los precios de venta se redondean hacia arriba a la próxima decena y se guardan sin centavos. El costo conserva el valor exacto ingresado.
                </p>
              </div>
              <div>
                <label className="text-foreground/80 font-bold text-sm block mb-2">Abastecimiento de la venta local</label>
                <select value={productModal.item.fulfillmentMode || "OWN_STOCK"} onChange={(e) => setProductModal((prev) => ({ ...prev, item: { ...prev.item, fulfillmentMode: e.target.value } }))} className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary outline-none">
                  <option value="OWN_STOCK">Descontar del stock del Local</option>
                  <option value="WAREHOUSE_DIRECT">Abastecer directamente desde Galpón</option>
                </select>
                {productModal.item.fulfillmentMode === "WAREHOUSE_DIRECT" && <p className="text-xs text-foreground/60 mt-2">La venta no descontará stock Local; validará y descontará únicamente el Galpón.</p>}
              </div>
              <div className="rounded-xl border border-foreground/15 bg-background/60 p-4 space-y-4">
                <div>
                  <p className="text-foreground font-bold text-sm">Venta por bulto</p>
                  <p className="text-foreground/60 font-medium text-xs mt-1">
                    El stock siempre se cuenta en unidades. Si vendés una caja de 100, elegí el tipo (caja, paquete, rollo...) y el precio de ese bulto.
                  </p>
                </div>
                <div>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">Tipo de bulto</label>
                  <select
                    value={productModal.item.packTypeId ?? ""}
                    onChange={(e) => setProductModal((prev) => ({
                      ...prev,
                      item: { ...prev.item, packTypeId: e.target.value ? Number(e.target.value) : null },
                    }))}
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  >
                    <option value="">Sin tipo (se muestra como Paquete)</option>
                    {packTypes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-foreground/80 font-bold text-sm block mb-2">Unidades por bulto</label>
                    <Input data-numeric
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={productModal.item.unitsPerPack ?? ""}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
                        setProductModal((prev) => ({ ...prev, item: { ...prev.item, unitsPerPack: val } }));
                      }}
                      onFocus={(e) => e.target.select()}
                      placeholder="1"
                      className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                    />
                  </div>
                  <div>
                    <label className="text-foreground/80 font-bold text-sm block mb-2">Precio bulto ($)</label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={productModal.item.packPrice ?? ""}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                        setProductModal((prev) => ({ ...prev, item: { ...prev.item, packPrice: val } }));
                      }}
                      onBlur={(e) => setProductModal((prev) => ({ ...prev, item: { ...prev.item, packPrice: roundPriceInput(e.target.value) } }))}
                      onFocus={(e) => e.target.select()}
                      placeholder="0"
                      disabled={!(parseInt(productModal.item.unitsPerPack, 10) > 1)}
                      className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-foreground/15 bg-background/60 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-foreground font-bold text-sm">Precios por cantidad</p>
                    <p className="text-foreground/60 font-medium text-xs mt-1">
                      Como en la lista: venta por 10, 25, 100 o cualquier número.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setProductModal((prev) => ({
                      ...prev,
                      item: { ...prev.item, priceTiers: [...(prev.item.priceTiers || []), { quantity: "", price: "" }] },
                    }))}
                    className="shrink-0 bg-secondary text-foreground font-bold text-xs px-3 py-2 rounded-lg"
                  >
                    + Cantidad
                  </button>
                </div>
                {(productModal.item.priceTiers || []).map((tier, idx) => (
                  <div key={idx} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                    <div>
                      <label className="text-foreground/80 font-bold text-xs block mb-1">Cantidad</label>
                      <Input data-numeric
                        type="text"
                        inputMode="numeric"
                        value={tier.quantity}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
                          setProductModal((prev) => {
                            const next = [...(prev.item.priceTiers || [])];
                            next[idx] = { ...next[idx], quantity: val };
                            return { ...prev, item: { ...prev.item, priceTiers: next } };
                          });
                        }}
                        placeholder="10"
                        className="w-full bg-surface text-foreground font-bold rounded-xl px-3 py-2.5 border border-surface focus:border-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-foreground/80 font-bold text-xs block mb-1">Precio ($)</label>
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={tier.price}
                        onChange={(e) => {
                          const val = e.target.value.replace(/[^0-9.]/g, "").replace(/^0+(?=\d)/, "");
                          setProductModal((prev) => {
                            const next = [...(prev.item.priceTiers || [])];
                            next[idx] = { ...next[idx], price: val };
                            return { ...prev, item: { ...prev.item, priceTiers: next } };
                          });
                        }}
                        onBlur={(e) => setProductModal((prev) => {
                          const next = [...(prev.item.priceTiers || [])];
                          next[idx] = { ...next[idx], price: roundPriceInput(e.target.value) };
                          return { ...prev, item: { ...prev.item, priceTiers: next } };
                        })}
                        placeholder="0"
                        className="w-full bg-surface text-foreground font-bold rounded-xl px-3 py-2.5 border border-surface focus:border-primary outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setProductModal((prev) => ({
                        ...prev,
                        item: { ...prev.item, priceTiers: (prev.item.priceTiers || []).filter((_, i) => i !== idx) },
                      }))}
                      className="h-10 w-10 flex items-center justify-center text-foreground/50 hover:text-red-500"
                      title="Quitar"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-4">
              {[{ label: "Stock actual (unidades)", field: "stock" }, { label: "Stock mínimo (unidades)", field: "minStock" }].map(({ label, field }) => (
                <div key={field}>
                  <label className="text-foreground/80 font-bold text-sm block mb-2">{label}</label>
                  <Input data-numeric
                    type="text"
                    inputMode="numeric"
                    value={productModal.item[field]}
                    onChange={(e) => {
                      const val = e.target.value.replace(/[^0-9]/g, "").replace(/^0+(?=\d)/, "");
                      setProductModal((prev) => ({ ...prev, item: { ...prev.item, [field]: val } }));
                    }}
                    onFocus={(e) => e.target.select()}
                    placeholder="0"
                    className="w-full bg-surface text-foreground font-bold rounded-xl px-4 py-3 border border-surface focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none shadow-sm transition-all"
                  />
                </div>
              ))}
              </div>
              {parseInt(productModal.item.unitsPerPack, 10) > 1 && (
                <p className="text-foreground/60 font-medium text-xs -mt-2">
                  Con este stock: {formatStock(
                    productModal.item.stock,
                    productModal.item.unitsPerPack,
                    packTypes.find((t) => t.id === Number(productModal.item.packTypeId))?.name
                  )}
                </p>
              )}
            </fieldset>
            <div className="p-6 border-t border-surface flex gap-4 bg-background relative z-10">
              <button type="button" onClick={closeProductModal} disabled={submitting} className="flex-1 bg-surface hover:bg-surface text-foreground font-bold py-4 rounded-xl transition-all shadow-sm disabled:opacity-50">Cancelar</button>
              <button type="submit"  disabled={submitting} className="flex-1 bg-secondary hover:brightness-125 disabled:bg-surface disabled:text-foreground/50 disabled:cursor-not-allowed text-foreground font-bold py-4 rounded-xl transition-all shadow-md">{submitting ? "Guardando..." : "Guardar"}</button>
            </div>
          </Form>
        </ModalShell>
      )}
      {promotionModalOpen && <PromotionModal products={inventory} promotion={editingPromotion} onClose={() => { setPromotionModalOpen(false); setEditingPromotion(null); }} onCreated={(promotion) => setPromotions((current) => [...current.filter((item) => item.id !== promotion.id), promotion].sort((a, b) => a.name.localeCompare(b.name, "es")))} />}

      {/* Modal de confirmación de eliminación */}
      {deleteModal.isOpen && deleteModal.product && (
        <ModalShell onClose={() => setDeleteModal({ isOpen: false, product: null })} className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-background rounded-2xl w-full max-w-sm border border-surface shadow-2xl">
            <div className="p-6 flex flex-col items-center text-center gap-4">
              <div className="w-16 h-16 bg-red-500/15 rounded-full flex items-center justify-center">
                <Trash2 size={28} className="text-red-500" />
              </div>
              <div>
                <h2 className="text-primary text-xl font-bold mb-1">Eliminar producto</h2>
                <p className="text-foreground/80 font-medium text-sm">
                  ¿Estás seguro que querés eliminar{" "}
                  <span className="text-foreground font-bold">"{deleteModal.product.name}"</span>?
                  Esta acción no se puede deshacer.
                </p>
              </div>
            </div>
            <div className="px-6 pb-6 flex gap-3">
              <button
                onClick={() => setDeleteModal({ isOpen: false, product: null })}
                disabled={deleting}
                className="flex-1 bg-surface hover:bg-surface text-foreground font-bold py-3 rounded-xl transition-all disabled:opacity-50 shadow-sm"
              >
                Cancelar
              </button>
              <button
                onClick={handleDeleteProduct}
                disabled={deleting}
                className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed text-foreground font-bold py-3 rounded-xl transition-all shadow-md"
              >
                {deleting ? "Eliminando..." : "Eliminar"}
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {assignModal && (
        <ModalShell onClose={() => setAssignModal(null)} className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-background rounded-2xl w-full max-w-md border border-surface shadow-2xl">
            <div className="p-6 border-b border-surface flex items-center justify-between">
              <h2 className="text-primary font-bold text-xl">
                Asignar {assignModal === "proveedor" ? "proveedor" : "colección"}
              </h2>
              <button onClick={() => setAssignModal(null)} className="text-foreground/60 hover:text-foreground"><X size={22} /></button>
            </div>
            <div className="p-6 space-y-2 max-h-72 overflow-y-auto">
              {(assignModal === "proveedor" ? sortedBrands : sortedCollections).length === 0 && (
                <p className="text-foreground/60 font-medium text-sm">Creá {assignModal === "proveedor" ? "proveedores" : "colecciones"} en Configuración.</p>
              )}
              {(assignModal === "proveedor" ? sortedBrands : sortedCollections).map((group) => (
                <button
                  key={group.id}
                  onClick={() => handleBulkAssign(group.id)}
                  disabled={submitting}
                  className="w-full text-left bg-surface hover:bg-surface text-foreground font-bold px-4 py-3 rounded-xl border border-foreground/15 transition-colors"
                >
                  {group.name}
                </button>
              ))}
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
}
