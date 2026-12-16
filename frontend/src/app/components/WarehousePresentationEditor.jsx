import {useMemo, useRef, useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import api from '../../services/api.js';
import {editedPrice, toHundredths} from '../../utils/warehousePriceEditor.js';
import {costComponents as components, previewEditorCost} from '../../utils/warehouseEditorCost.js';
import {Input, Form} from './FormControls.jsx';
import {WarehouseModal} from './WarehouseModal.jsx';
import {catalogInput, catalogButton as button, catalogMoney as money} from './WarehouseCatalogForms.jsx';
import {catalogNumber as number} from './WarehouseCatalogForms.jsx';
import {litersToMl} from '../../utils/warehouseVolume.js';

const panel = 'min-w-0 rounded-2xl border border-foreground/12 bg-background/55 p-3 sm:p-4';
const grid = 'grid gap-3 sm:grid-cols-2';
const muted = 'text-xs text-foreground/65';
const amountProps = {type:'number', step:'0.01', min:0};
const integerProps = {type:'number', step:1, min:1};
const input = catalogInput + ' focus-visible:outline-2 focus-visible:outline-primary';
const asPesos = cents => cents == null ? '' : cents / 100;
const priceDraft = cents => ({price:asPesos(cents), margin:'', driver:'price'});
const fixedCost = key => ({mode:key === 'raw' ? 'specific' : 'unit', quantity:1, amountCents:null});
const historicalCost = (key, cost) => key === 'raw' && cost.mode === 'volume' ||
  key !== 'container' && (cost.supplyId || cost.mode === 'pack' || (cost.quantity ?? 1) !== 1);
const initialComponent = (key, record) => record?.cost_config?.[key] || (key === 'raw' && record
  ? {...fixedCost(key), mode:'volume'} : fixedCost(key));

function Field({id, label, error, children, className='', ...props}) {
  return <div className={'min-w-0 ' + className}>
    <label htmlFor={id} className="block text-sm font-bold">{label}</label>
    {children || <Input id={id} name={id} className={input + (props.type === 'number' ? ' text-right tabular-nums' : '')}
      aria-invalid={error ? true : undefined} aria-describedby={error ? id+'-error' : props['aria-describedby']} {...props}/>}
    {error && <p id={id+'-error'} className="mt-1 text-sm text-red-700 dark:text-red-300" role="alert">{error}</p>}
  </div>;
}

function PriceFields({id, draft, cost, onChange, errors, tier=false, packs=false}) {
  const value = editedPrice(draft, cost);
  const marginId = id + '-margin', priceId = id + '-price';
  return <div>
    <div className={grid}>
      <Field id={marginId} label={tier ? 'Rentabilidad (%)' : 'Rentabilidad sobre costo (%)'}
        type="number" step="0.01" min={draft.driver === 'margin' ? '-99.99' : undefined} value={value.margin} error={errors[marginId]}
        aria-describedby={cost > 0 ? undefined : id+'-availability'}
        onChange={e => onChange({...draft, margin:e.target.value, driver:'margin'})}/>
      <Field id={priceId} label={tier ? packs ? 'Precio por bulto ($)' : 'Precio por unidad ($)' : 'Precio de venta por unidad ($)'}
        {...amountProps} min="0.01" value={value.price} error={errors[priceId]} required={tier}
        onChange={e => onChange({...draft, price:e.target.value, driver:'price'})}/>
    </div>
    {!(cost > 0) && <p id={id+'-availability'} className={muted+' mt-2'}>
      {cost === 0 ? 'Con costo $0, ingresá el precio directamente.' :
        <>El cálculo en ambos sentidos necesita un costo total mayor a $0. <a href="#warehouse-product-costs" className="font-bold underline">Revisar costos</a></>}
    </p>}
    {cost > 0 && value.cents > 0 && value.cents < cost &&
      <p className="mt-2 text-sm font-semibold text-amber-800 dark:text-amber-300">Precio por debajo del costo.</p>}
  </div>;
}

export function WarehousePresentationEditor({record, data, initialCategory, onClose, onSaved}) {
  const [form, setForm] = useState(() => ({
    name:record?.name ?? '', category:record?.category ?? initialCategory ?? '', barcode:record?.barcode ?? '',
    minStock:record?.min_units ?? 0, unit:record?.unit ?? 'u', volume:record?.capacityPending && record.unit === 'L' ? '' :
      record ? record.quantity_per_unit / (record.unit === 'L' ? 1000 : 1) : 1,
    packTypeId:record?.pack_type_id ?? '', packUnits:record?.pack_units ?? 1,
    baseId:record?.base_id ?? '', tachoId:record?.tacho_id??'', initialUnits:'', usesFormula:record?.mode === 'bulk', active:record ? !!record.active : true,
    costs:Object.fromEntries(components.map(([key]) => [key, initialComponent(key, record)])),
    retail:priceDraft(record?.retail_cents),
    levels:(record?.price_levels ?? []).filter(level => level.active !== false).map(level => ({
      ...level, id:crypto.randomUUID(), pricing:priceDraft(level.priceCents),
    })),
    conversions:[],
  }));
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const createKey = useRef(crypto.randomUUID());
  const formRef = useRef(null);
  const set = (key, value) => {
    setFieldErrors({});
    setForm(previous => ({...previous, [key]:value}));
  };
  const changeCost = (key, cost) => set('costs', {...form.costs, [key]:cost});
  const changeLevel = (id, patch) => set('levels', form.levels.map(level => level.id === id ? {...level, ...patch} : level));
  const formulas = data.bases.filter(base => base.mode === 'bulk' && (base.active || base.id === record?.base_id));
  const selectedBase = data.bases.find(base => base.id === Number(form.baseId));
  const unitLocked = record
    ? record.mode === 'bulk' || Boolean(record.stock_units) || data.presentations.some(p => p.id !== record.id && p.base_id === record.base_id)
    : form.usesFormula && Boolean(selectedBase);
  const sizeLocked = Boolean(record?.stock_units);
  const liters = form.unit === 'L';
  const needsTacho = form.usesFormula && liters;
  const tachos = (data.tachos??[]).filter(t=>t.base_id===selectedBase?.id && (t.active||t.id===record?.tacho_id));
  const tacho = tachos.find(t=>t.id===Number(form.tachoId));
  const volumeMl = litersToMl(form.volume);
  const initialUnits = Number(form.initialUnits);
  const consumedMl = volumeMl * initialUnits;
  const validInitial = /^\d+$/.test(form.initialUnits) && Number.isSafeInteger(initialUnits) && initialUnits>0;
  const previewPackaging = needsTacho && tacho && validInitial && volumeMl>0 && Number.isSafeInteger(consumedMl);
  const categoryOptions = [...new Set([...(data.categoryOptions ?? data.categories), record?.category, selectedBase?.category].filter(Boolean))];
  const currentContainer = form.costs.container;
  const containerValue = currentContainer.supplyId || (currentContainer.amountCents === 0 ? 'none'
    : currentContainer.amountCents != null || currentContainer.capSupplyId ? 'legacy' : '');
  const availableContainers = data.supplies.filter(s => s.kind === 'container' && (s.active || s.id === currentContainer.supplyId));
  const validCostInputs = components.every(([key]) => {
    const value = form.costs[key].amountCents;
    return value == null || Number.isSafeInteger(value) && value >= 0;
  });
  const preserveCapacity = record?.capacityPending && form.volume === '' && record.unit === form.unit;
  const storedQuantity = preserveCapacity ? record.quantity_per_unit : undefined;
  const supplies = useMemo(() => new Map(data.supplies.map(supply => [supply.id, supply])), [data.supplies]);
  const preview = useMemo(() => previewEditorCost({
    costs:form.costs, unit:form.unit, volume:form.volume, packUnits:form.packUnits,
    base:selectedBase, supplies, storedQuantity, original:record,
  }), [form.costs, form.unit, form.volume, form.packUnits, selectedBase, supplies, storedQuantity, record]);
  const reject = issues => {
    setFieldErrors(issues);
    requestAnimationFrame(() => formRef.current?.querySelector('#'+Object.keys(issues)[0])?.focus());
  };

  async function save(event) {
    if (busy) return;
    const addInitial = !record && event.nativeEvent.submitter?.value==='initial';
    setError('');
    const issues = {};
    const thresholds = new Set(), names = new Set();
    const margin = (draft, id) => {
      if (draft.driver !== 'margin' || draft.margin === '') return null;
      const value = toHundredths(draft.margin);
      if (!Number.isSafeInteger(value) || value <= -10000) issues[id] = 'Ingresá una rentabilidad desde −99,99 %.';
      return value;
    };
    const cents = (draft, cost, id, required) => {
      const value = editedPrice(draft, cost).cents;
      if ((required || value !== null) && (!Number.isSafeInteger(value) || value < 1)) issues[id] = 'Ingresá un precio positivo con hasta dos decimales.';
      return value;
    };
    const retail = cents(form.retail, preview?.unitCents, 'retail-price', false);
    const marginBps = margin(form.retail, 'retail-margin');
    const priceLevels = form.levels.map(level => {
      const id = 'rule-'+level.id, quantity = Number(level.minQuantity);
      const threshold = quantity * (level.kind === 'packs' ? Number(form.packUnits) : 1);
      const label = level.name.trim().toLocaleLowerCase('es');
      if (!label) issues[id+'-name'] = 'Ingresá un nombre.';
      else if (names.has(label)) issues[id+'-name'] = 'Usá un nombre diferente para cada precio.';
      if (!/^\d+$/.test(String(level.minQuantity)) || !Number.isSafeInteger(threshold) || quantity < 1) issues[id+'-quantity'] = 'Ingresá un entero desde 1.';
      else if (thresholds.has(threshold)) issues[id+'-quantity'] = 'Ya hay un precio para esta cantidad equivalente de unidades.';
      names.add(label);
      thresholds.add(threshold);
      return {
        name:level.name, kind:level.kind, minQuantity:quantity, targetBps:level.targetBps,
        marginBps:margin(level.pricing, id+'-margin'),
        priceCents:cents(level.pricing, level.kind === 'packs' ? preview?.packCents : preview?.unitCents, id+'-price', true),
      };
    });
    if (!validCostInputs) {
      for (const [key] of components) {
        const amount = form.costs[key].amountCents;
        if (amount != null && (!Number.isSafeInteger(amount) || amount < 0)) issues['cost-'+key] = 'Ingresá un importe válido con hasta dos decimales.';
      }
    }
    if (!form.name.trim()) issues['product-name'] = 'Ingresá el nombre del producto.';
    if (liters && !preserveCapacity && !volumeMl) issues['product-volume'] = 'Ingresá un contenido positivo con hasta tres decimales.';
    if (needsTacho && ((!record && !tacho)||form.active&&tacho&&!tacho.active)) issues['product-tacho'] = 'Seleccioná un tacho activo de la fórmula.';
    if (addInitial && !validInitial) issues['product-initial-units'] = 'Ingresá un número entero positivo de unidades.';
    if (addInitial && needsTacho && !previewPackaging && !issues['product-tacho'] && !issues['product-volume']) issues['product-initial-units'] = 'La cantidad supera el límite permitido.';
    if (addInitial && previewPackaging && consumedMl>tacho.stock_ml) issues['product-initial-units'] = `Hay ${number(tacho.stock_ml/1000)} L y faltan ${number((consumedMl-tacho.stock_ml)/1000)} L.`;
    if (Object.keys(issues).length) return reject(issues);
    setBusy(true);
    try {
      const body = {
        baseId:form.baseId === 'new' ? undefined : form.baseId || undefined, editorPricing:true,
        createBase:!record && (!form.usesFormula || form.baseId === 'new'), createBulk:!record && form.usesFormula && form.baseId === 'new',
        unit:form.unit, volume:form.volume, packUnits:form.packUnits, costConfig:form.costs,
        name:form.name, category:form.category, barcode:form.barcode, minStock:form.minStock,
        packTypeId:form.packTypeId, active:form.active, expectedVersion:record?.version,
        retailPrice:asPesos(retail), marginBps, priceLevels, fixedConversions:form.conversions,
        ...(record ? {} : {createKey:createKey.current}),
        ...(needsTacho ? {tachoId:form.tachoId||null} : {}),
        ...(addInitial && needsTacho ? {initialPackaging:{units:initialUnits,expectedTachoVersion:tacho.version}} : {}),
        ...(addInitial && !form.usesFormula ? {initialReceipt:initialUnits} : {}),
      };
      const response = record ? await api.put('/warehouse/catalog/presentation/'+record.id, body)
        : await api.post('/warehouse/catalog/presentation', body);
      await onSaved({entity:'presentation', record:response.data, refreshCatalog:response.data.refreshCatalog||!response.data.affectedPresentations?.length});
    } catch (e) {
      const message = e.response?.data?.message || 'No se pudo guardar el producto. Podés reintentar con los datos ingresados.';
      if (message.includes('capacidad del envase') || message.includes('tipo requerido')) reject({'cost-container':message});
      else if (message.includes('tipo de bulto')) reject({'product-pack-type':message});
      else if (message.includes('categoría')) reject({'product-category':message});
      else if (message.includes('capacidad') && !message.includes('bulto')) reject({'product-volume':message});
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  function changeContainer(value) {
    changeCost('container', {
      ...currentContainer,
      supplyId:value && value !== 'none' ? Number(value) : null,
      amountCents:value === 'none' ? 0 : null,
    });
  }

  function toggleConversion(key, convert) {
    const effective = preview?.components[key];
    setForm(previous => ({
      ...previous,
      conversions:convert ? [...previous.conversions,key] : previous.conversions.filter(value => value !== key),
      costs:{...previous.costs, [key]:convert ? {...fixedCost(key), amountCents:Number.isSafeInteger(effective) ? effective : null} : initialComponent(key, record)},
    }));
  }

  return <WarehouseModal title={record ? 'Editar producto' : 'Agregar producto'} onClose={onClose} busy={busy} flush>
    <div ref={formRef}><Form onSubmit={save}>
      <div className="space-y-4 p-4 sm:p-6">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-4 min-w-0">
          <section className={panel} aria-labelledby="warehouse-product-data">
            <h3 id="warehouse-product-data" className="mb-3 text-lg font-black">Datos del producto</h3>
            <div className={grid}>
              <Field id="product-name" label="Nombre" className="sm:col-span-2" autoFocus required maxLength={160}
                value={form.name} error={fieldErrors['product-name']} onChange={e => set('name',e.target.value)}/>
              <Field id="product-category" label="Categoría" error={fieldErrors['product-category']}>
                <select id="product-category" className={input} value={form.category} onChange={e => set('category',e.target.value)}
                  aria-invalid={!!fieldErrors['product-category']} aria-describedby={fieldErrors['product-category'] ? 'product-category-error' : undefined}>
                  <option value="">Sin categoría</option>
                  {categoryOptions.map(category => <option key={category}>{category}</option>)}
                </select>
              </Field>
              <Field id="product-barcode" label="Código de barras" maxLength={100} autoComplete="off" value={form.barcode}
                onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} onChange={e => set('barcode',e.target.value)}/>
              <Field id="product-unit" label="Se mide en">
                <select id="product-unit" className={input} value={form.unit} disabled={unitLocked} onChange={e => setForm(previous => ({
                  ...previous, unit:e.target.value, volume:e.target.value === record?.unit ? record.quantity_per_unit / (record.unit === 'L' ? 1000 : 1) : e.target.value === 'L' ? '' : 1,
                }))}>
                  <option value="L">Litros</option><option value="u">Unidades</option>
                </select>
              </Field>
              <Field id="product-min-stock" label="Stock mínimo en unidades" {...integerProps} min={0} required
                value={form.minStock} onChange={e => set('minStock',e.target.value)}/>
              {record && <label className="flex gap-2 items-center self-end pb-2 text-sm font-bold">
                <Input type="checkbox" checked={form.active} onChange={e => set('active',e.target.checked)}/> Activo
              </label>}
            </div>
            {record?.capacityPending && (preserveCapacity||!liters) && <p className={muted+' mt-2'}>Capacidad en litros pendiente de confirmar.</p>}
            {(!record || form.usesFormula || record?.bulkLinkPending) && <div className="space-y-2 border-t border-foreground/12 mt-4 pt-3">
              <h4 className="font-bold text-sm">Elaboración propia</h4>
              {!record && <label className="flex items-center gap-2 text-sm">
                <Input type="checkbox" checked={form.usesFormula} onChange={e => setForm(previous => ({
                  ...previous, usesFormula:e.target.checked, baseId:'', tachoId:'', initialUnits:'',
                }))}/> Vincular a una fórmula
              </label>}
              {form.usesFormula && <Field id="product-formula" label="Fórmula">
                <select id="product-formula" required disabled={!!record} className={input} value={form.baseId} onChange={e => {
                  const base = formulas.find(item => item.id === Number(e.target.value));
                  setForm(previous => ({...previous, baseId:e.target.value, tachoId:'', unit:base?.unit ?? previous.unit,
                    volume:base?.unit === previous.unit ? previous.volume : base?.unit === 'L' ? '' : 1,
                    category:previous.category || base?.category || '',
                  }));
                }}>
                  <option value="">Seleccioná una fórmula</option>
                  {formulas.map(base => <option key={base.id} value={base.id}>{[base.name,base.variety].filter(Boolean).join(' · ')}</option>)}
                  {!record && !liters && <option value="new">Crear fórmula para este producto</option>}
                </select>
              </Field>}
              {record?.bulkLinkPending && <p className={muted}>Vínculo a granel pendiente. La fórmula se configura desde el producto base.</p>}
            </div>}
            <div className={`${grid} mt-3`}>
              {needsTacho && <Field id="product-tacho" label="Tacho de origen" error={fieldErrors['product-tacho']}>
                <select id="product-tacho" className={input} value={form.tachoId} onChange={e=>set('tachoId',e.target.value)}>
                  <option value="">{record?.tachoPending?'Pendiente de configurar':'Seleccioná un tacho'}</option>
                  {tachos.map(t=><option key={t.id} value={t.id} disabled={!t.active}>{t.name} · {number(t.stock_ml/1000)} L{t.active?'':' · Archivado'}</option>)}
                </select>
                {!tachos.some(t=>t.active) && <p className={muted}>Creá un tacho de la fórmula desde Stock → Tachos.</p>}
              </Field>}
              <Field id="product-volume" label={liters ? 'Contenido por unidad (L)' : 'Unidades por presentación'}
                {...(liters?{type:'text',inputMode:'decimal'}:{...integerProps,min:1,step:1})} required={!preserveCapacity} disabled={sizeLocked&&!record.capacityPending}
                value={form.volume} error={fieldErrors['product-volume']} onChange={e => set('volume',e.target.value)}/>
            </div>
            {!record && (needsTacho||!form.usesFormula) && <div className="mt-4 space-y-2">
              <Field id="product-initial-units" label={needsTacho?'Unidades recién elaboradas':'Unidades de mercadería comprada'}
                {...integerProps} min={1} value={form.initialUnits} error={fieldErrors['product-initial-units']} onChange={e=>set('initialUnits',e.target.value)}/>
              {previewPackaging && <p aria-live="polite" className="rounded-xl bg-primary/5 p-3 text-sm font-bold">
                +{number(initialUnits)} unidades al stock · Consumo {number(consumedMl/1000)} L · {consumedMl>tacho.stock_ml
                  ? `Hay ${number(tacho.stock_ml/1000)} L y faltan ${number((consumedMl-tacho.stock_ml)/1000)} L.`
                  : `Saldo restante ${number((tacho.stock_ml-consumedMl)/1000)} L.`}
              </p>}
            </div>}
          </section>
          <section className={panel} aria-labelledby="warehouse-product-pack">
            <h3 id="warehouse-product-pack" className="mb-3 text-lg font-black">Bulto</h3>
            <div className={grid}>
              <Field id="product-pack-type" label="Tipo de bulto" error={fieldErrors['product-pack-type']}>
                <select id="product-pack-type" className={input} value={form.packTypeId} onChange={e => set('packTypeId',e.target.value)}
                  aria-invalid={!!fieldErrors['product-pack-type']} aria-describedby={fieldErrors['product-pack-type'] ? 'product-pack-type-error' : undefined}>
                  <option value="">Sin tipo asignado</option>
                  {data.packTypes.filter(type => type.active || type.id === record?.pack_type_id).map(type =>
                    <option key={type.id} value={type.id} disabled={!type.active && Number(form.packTypeId) !== type.id}>{type.name}{type.active ? '' : ' (archivado)'}</option>)}
                </select>
              </Field>
              <Field id="product-pack-units" label="Unidades por bulto" {...integerProps} required disabled={sizeLocked}
                value={form.packUnits} onChange={e => set('packUnits',e.target.value)}/>
            </div>
            {sizeLocked && <p className={muted+' mt-2'}>El contenido y la cantidad por bulto están fijados por el stock registrado.</p>}
          </section>
        </div>
        <section className={panel} aria-labelledby="warehouse-product-costs">
          <h3 id="warehouse-product-costs" className="text-lg font-black">Costos</h3>
          <p className={muted}>Importes en ARS por unidad de venta. Ingresá 0 para confirmar que un componente no tiene costo.</p>
          <div className="mt-2 divide-y divide-foreground/12">
            {components.map(([key,label]) => {
              const cost = form.costs[key], effective = preview?.components[key];
              const historical = historicalCost(key,cost);
              return <div className="py-2.5" key={key}>
                {key === 'container' ? <>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                    <Field id="cost-container" label="Envase · Tipo de envase" error={fieldErrors['cost-container']}>
                      <select id="cost-container" className={input} value={containerValue} onChange={e => changeContainer(e.target.value)}
                        aria-invalid={!!fieldErrors['cost-container']} aria-describedby={fieldErrors['cost-container'] ? 'cost-container-error' : undefined}>
                        <option value="">Seleccioná un envase</option>
                        <option value="none">Sin envase ($0)</option>
                        {containerValue === 'legacy' && <option value="legacy">Importe anterior</option>}
                        {availableContainers.map(item => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (inactivo)'}</option>)}
                      </select>
                    </Field>
                    <span className="pb-2.5 text-right text-sm font-bold tabular-nums">{Number.isSafeInteger(effective) ? money(effective) : '—'}</span>
                  </div>
                  {(cost.capSupplyId || cost.quantity > 1) && <p className={muted+' mt-1'}>Configuración anterior · {cost.quantity || 1} envase(s) por unidad{cost.capSupplyId ? ' y tapa vinculada' : ''}.</p>}
                </> : historical ? <>
                  <div className="flex justify-between gap-2 text-sm font-bold"><span>{label}</span><span className="tabular-nums">{Number.isSafeInteger(effective) ? money(effective) : '—'}</span></div>
                  <p className={muted+' mt-1'}>{cost.mode === 'volume' ? 'Calculado desde el costo de la fórmula.' :
                    [cost.supplyId && data.supplies.find(s => s.id === cost.supplyId)?.name, cost.mode === 'pack' && 'Calculado por bulto'].filter(Boolean).join(' · ') || 'Configuración anterior.'}</p>
                  <details className="mt-1 text-xs">
                    <summary className="cursor-pointer font-semibold text-primary">Convertir a importe fijo</summary>
                    <p className="my-2">El costo pasará a ser manual. Los insumos vinculados en esta fila dejarán de descontarse al envasar.</p>
                    <button type="button" className={button} onClick={() => toggleConversion(key,true)}>Confirmar conversión</button>
                  </details>
                </> : <>
                  <div className="grid grid-cols-[minmax(0,1fr)_minmax(6.25rem,42%)] items-baseline gap-2">
                    <label htmlFor={'cost-'+key} className="text-sm font-bold">{label}</label>
                    <Input id={'cost-'+key} className={input+' text-right tabular-nums mt-0'} {...amountProps}
                      aria-invalid={!!fieldErrors['cost-'+key]} aria-describedby={fieldErrors['cost-'+key] ? 'cost-'+key+'-error' : undefined}
                      value={cost.draft ?? asPesos(cost.amountCents)} onChange={e => changeCost(key,{...cost, draft:e.target.value, amountCents:toHundredths(e.target.value)})}
                      placeholder="—"/>
                  </div>
                  {fieldErrors['cost-'+key] && <p id={'cost-'+key+'-error'} role="alert" className="mt-1 text-xs text-red-700 dark:text-red-300">{fieldErrors['cost-'+key]}</p>}
                  {form.conversions.includes(key) && <button type="button" onClick={() => toggleConversion(key,false)} className="mt-1 text-xs font-semibold text-primary">Deshacer conversión</button>}
                </>}
              </div>;
            })}
          </div>
          <div className="mt-3 space-y-2 rounded-xl bg-slate-900 p-3 text-white" aria-live="polite">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="text-sm font-bold">Total por unidad</span>
              <strong className="text-xl tabular-nums">{preview?.unitCents == null ? '—' : money(preview.unitCents)}</strong></div>
            {(!!form.packTypeId || Number(form.packUnits) > 1) && <div className="flex flex-wrap justify-between gap-2 border-t border-white/20 pt-2 text-sm">
              <span>Total por bulto</span><strong className="tabular-nums">{preview?.packCents == null ? '—' : money(preview.packCents)}</strong>
            </div>}
          </div>
          {preview?.pending.length > 0 && <p role="status" className={muted+' mt-2'}>Falta configurar {components.filter(([key]) => preview.pending.includes(key)).map(([,label]) => label.toLocaleLowerCase('es')).join(', ')}.</p>}
          {!preview && <p className={muted+' mt-2'}>Completá los datos de la presentación para calcular el costo.</p>}
          {preview?.error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{preview.error}</p>}
        </section>
      </div>
      <section className={panel} aria-labelledby="warehouse-product-prices">
        <h3 id="warehouse-product-prices" className="mb-3 text-lg font-black">Precios</h3>
        <PriceFields id="retail" draft={form.retail} cost={preview?.unitCents} errors={fieldErrors} onChange={value => set('retail',value)}/>
        <div className="mt-4 border-t border-foreground/12 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-black">Precios por cantidad</h4>
            <button type="button" className={button+' inline-flex gap-1.5 items-center'} disabled={form.levels.length >= 100} onClick={() => set('levels',[
              ...form.levels,{id:crypto.randomUUID(), name:'', minQuantity:1, kind:'units', pricing:priceDraft()},
            ])}><Plus size={16} aria-hidden="true"/>Agregar precio</button>
          </div>
          <p className={muted+' mt-1'}>Cada precio aplica desde la cantidad indicada. Los bultos se cobran completos y las unidades sueltas usan el precio de venta por unidad.</p>
          {form.levels.map(level => {
            const id = 'rule-'+level.id, packs = level.kind === 'packs';
            return <fieldset key={level.id} className="mt-3 min-w-0 space-y-3 rounded-xl border border-foreground/15 bg-surface p-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                <Field id={id+'-name'} label="Nombre" required maxLength={100} value={level.name}
                  error={fieldErrors[id+'-name']} onChange={e => changeLevel(level.id,{name:e.target.value})}/>
                <Field id={id+'-quantity'} label="Cantidad desde" {...integerProps} required value={level.minQuantity}
                  error={fieldErrors[id+'-quantity']} onChange={e => changeLevel(level.id,{minQuantity:e.target.value})}/>
                <Field id={id+'-kind'} label="Unidad de aplicación">
                  <select id={id+'-kind'} className={input} value={level.kind} onChange={e => changeLevel(level.id,{kind:e.target.value})}>
                    <option value="units">Unidades</option><option value="packs">Bultos</option>
                  </select>
                </Field>
              </div>
              <PriceFields id={id} tier packs={packs} draft={level.pricing} cost={packs ? preview?.packCents : preview?.unitCents}
                errors={fieldErrors} onChange={pricing => changeLevel(level.id,{pricing})}/>
              <button type="button" className="inline-flex items-center gap-1.5 text-sm font-bold text-red-700 dark:text-red-300"
                onClick={() => set('levels',form.levels.filter(row => row.id !== level.id))}><Trash2 size={15} aria-hidden="true"/>Quitar precio</button>
            </fieldset>;
          })}
        </div>
      </section>
      </div>
      <div className="sticky bottom-0 z-10 border-t border-foreground/15 bg-surface px-4 py-3 sm:px-6">
        {error && <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={button} onClick={onClose} disabled={busy}>Cancelar</button>
          {!record && form.initialUnits!=='' && (needsTacho||!form.usesFormula) && <button type="submit" value="initial" disabled={busy}
            className={button+' border-primary bg-primary px-5 text-white'}>{busy?'Guardando…':needsTacho?'Guardar y envasar':'Guardar e ingresar'}</button>}
          <button type="submit" value="save" disabled={busy} className={button+(!form.initialUnits||record?' border-primary bg-primary px-5 text-white':'')}>{busy?'Guardando…':record?'Guardar':'Guardar con stock cero'}</button>
        </div>
      </div>
    </Form></div>
  </WarehouseModal>;
}
