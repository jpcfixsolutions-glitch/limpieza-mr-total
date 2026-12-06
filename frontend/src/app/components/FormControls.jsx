import {createContext, forwardRef, useContext, useRef, useState} from 'react';
import {isSearchField, isZeroDraft, shouldBlockNumberKey} from '../../utils/formKeyboard.js';
import {activeModal} from './ModalShell.jsx';

// Preserve native types/constraints and the original change handlers. Only a new,
// untouched default zero can be visually blanked; focusing never writes data.
const DraftContext=createContext(false);
export const Input=forwardRef(function Input({emptyZero, selectOnFocus=true, onFocus, onBlur, onChange, onKeyDown, type='text', inputMode, ...props},ref){
 const draft=useContext(DraftContext);emptyZero??=draft;
 const touched=useRef(false),[blank,setBlank]=useState(false);
 const numeric=type==='number'||inputMode==='decimal'||props['data-numeric'];
 const search=isSearchField({type,placeholder:props.placeholder,search:props['data-search']});
 return <input {...props} ref={ref} type={type} inputMode={inputMode||(type==='number'?(props.step&&String(props.step)!=='1'?'decimal':'numeric'):undefined)}
  {...(blank&&isZeroDraft(props.value)?{value:''}:{})} data-search={search||undefined}
  onFocus={e=>{onFocus?.(e);if(numeric&&emptyZero&&!touched.current&&isZeroDraft(props.value))setBlank(true);else if(numeric&&selectOnFocus){try{e.currentTarget.select();}catch{/* native number selection varies by browser */}}}}
  onBlur={e=>{if(blank){setBlank(false);return;}onBlur?.(e);}}
  onChange={e=>{touched.current=true;setBlank(numeric&&e.target.value==='');onChange?.(e);}}
  onKeyDown={e=>{if(type==='number'&&shouldBlockNumberKey(e.key)){e.preventDefault();return;}onKeyDown?.(e);if(e.key==='Enter'&&search)e.preventDefault();}}/>;
});

export function Form({onSubmit, onKeyDown, onKeyDownCapture, initialZero=false, destructive=false, children, ...props}){
 const lock=useRef(false),[busy,setBusy]=useState(false);
 const submit=async e=>{
  e.preventDefault();
  const modal=activeModal();
  if(lock.current||(modal&&!modal.contains(e.currentTarget)))return;
  lock.current=true;setBusy(true);
  try{await onSubmit?.(e);}finally{lock.current=false;setBusy(false);}
 };
 return <DraftContext.Provider value={initialZero}><form {...props} onSubmit={submit} data-submitting={busy||undefined} aria-busy={busy||undefined}
  onKeyDownCapture={e=>{if(e.nativeEvent.isComposing)return;if(e.key==='Enter'&&e.target.tagName!=='TEXTAREA'&&(e.repeat||busy)){e.preventDefault();e.stopPropagation();return;}onKeyDownCapture?.(e);}}
  onKeyDown={e=>{onKeyDown?.(e);if(e.defaultPrevented||e.nativeEvent.isComposing||e.key!=='Enter'||e.target.tagName!=='INPUT'||e.target.dataset.search||e.target.getAttribute('role')==='combobox'||e.target.hasAttribute('list')||['checkbox','radio','file','button','submit'].includes(e.target.type))return;
   e.preventDefault();const primary=e.currentTarget.querySelector('[type="submit"]');if(!destructive&&primary&&!primary.disabled)e.currentTarget.requestSubmit(primary);
  }}><fieldset disabled={busy} className="contents">{children}</fieldset></form></DraftContext.Provider>;
}
