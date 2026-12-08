import {useState} from 'react';
import {Archive, Pencil, Plus, RotateCcw} from 'lucide-react';
import api from '../../services/api.js';
import {Form, Input} from './FormControls.jsx';
import {WarehouseModal} from './WarehouseModal.jsx';
import {catalogInput as input, catalogButton as button} from './WarehouseCatalogForms.jsx';

export function WarehousePackTypes({types, onClose, onSaved}) {
  const [action, setAction] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = (kind, type) => {
    setName(type?.name ?? '');
    setError('');
    setAction({kind,type});
  };

  async function save() {
    const {kind,type} = action;
    setBusy(true);
    setError('');
    try {
      const path = '/warehouse/catalog/pack-types';
      const body = {name:name.trim(), expectedVersion:type?.version,
        ...(kind === 'archive' || kind === 'restore' ? {active:kind === 'restore'} : {})};
      const {data} = type ? await api.put(path+'/'+type.id,body) : await api.post(path,body);
      onSaved(data);
      setAction(null);
    } catch (e) {
      setError(e.response?.data?.message || 'No se pudo guardar el tipo de bulto. Podés reintentar.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <WarehouseModal title="Tipos de bulto" onClose={onClose}>
      <div className="mb-4 flex items-start justify-between gap-3 flex-wrap">
        <p className="text-sm text-foreground/65">Opciones para los productos del Galpón.</p>
        <button type="button" className={button+' bg-primary text-white inline-flex items-center gap-2'} onClick={() => open('edit')}>
          <Plus size={16} aria-hidden="true"/>Nuevo tipo de bulto
        </button>
      </div>
      {types.length ? <ul className="divide-y divide-foreground/12 rounded-xl border border-foreground/15">
        {types.map(type => <li key={type.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <span className="min-w-0 break-words font-bold">{type.name}{!type.active && <small className="ml-2 font-normal text-foreground/65">Archivado</small>}</span>
          <div className="flex gap-2">
            <button type="button" aria-label={'Editar '+type.name} className={button} onClick={() => open('edit',type)}><Pencil size={16} aria-hidden="true"/></button>
            {type.active
              ? <button type="button" aria-label={'Archivar '+type.name} className={button} onClick={() => open('archive',type)}><Archive size={16} aria-hidden="true"/></button>
              : <button type="button" aria-label={'Reactivar '+type.name} className={button} onClick={() => open('restore',type)}><RotateCcw size={16} aria-hidden="true"/></button>}
          </div>
        </li>)}
      </ul> : <p className="rounded-xl border border-foreground/15 p-4 text-sm">Todavía no hay tipos de bulto. Podés crear Caja, Fardo o Pack.</p>}
    </WarehouseModal>
    {action && <WarehouseModal title={action.kind === 'archive' ? 'Archivar tipo de bulto' :
      action.kind === 'restore' ? 'Reactivar tipo de bulto' : action.type ? 'Editar tipo de bulto' : 'Nuevo tipo de bulto'}
      busy={busy} onClose={() => setAction(null)}>
      <Form onSubmit={save} destructive={action.kind === 'archive'} className="space-y-4">
        {action.kind === 'edit' ? <label className="block text-sm font-bold">Nombre
          <Input autoFocus required maxLength={160} className={input} value={name} onChange={e => { setName(e.target.value); setError(''); }}
            aria-invalid={!!error} aria-describedby={error ? 'pack-type-error' : undefined}/>
        </label> : action.kind === 'archive' ? <p>Los productos que usan <strong>{name}</strong> conservarán ese tipo. Dejará de estar disponible para nuevas asignaciones.</p>
          : <p><strong>{name}</strong> volverá a estar disponible en el selector.</p>}
        {error && <p id="pack-type-error" role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={button} onClick={() => setAction(null)}>Cancelar</button>
          <button type="submit" className={button+' bg-primary text-white'}>{busy ? 'Guardando…' : action.kind === 'archive' ? 'Archivar' : action.kind === 'restore' ? 'Reactivar' : 'Guardar'}</button>
        </div>
      </Form>
    </WarehouseModal>}
  </>;
}
