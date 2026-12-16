import {useLayoutEffect, useRef} from 'react';

const entries=new Map();
const visible=node=>node.isConnected&&node.getClientRects().length>0;
const focusable=node=>[...node.querySelectorAll('input:not([type="hidden"]), select, textarea, button, a[href], [tabindex]')].filter(el=>!el.matches(':disabled,[aria-disabled="true"]')&&el.tabIndex>=0&&visible(el)&&el.closest('[data-keyboard-modal]')===node);
export function activeModal(){
 return [...entries.keys()].filter(visible).sort((a,b)=>{
  if(a.contains(b))return -1;if(b.contains(a))return 1;
  return (Number(getComputedStyle(a).zIndex)||0)-(Number(getComputedStyle(b).zIndex)||0)||(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
 }).at(-1);
}
const processing=node=>node.querySelector('[data-submitting="true"],[aria-busy="true"]')||entries.get(node)?.busy();
function close(node){const entry=entries.get(node);if(!entry||!entry.close||processing(node))return;if(entry.dirty&&!window.confirm('Hay cambios sin guardar. ¿Querés descartarlos y cerrar?'))return;entry.close();}
function keyboard(e){
 const node=activeModal();if(!node)return;
 if(!node.contains(e.target)){if(e.key==='Enter'){e.preventDefault();e.stopImmediatePropagation();}return;}
 if(e.isComposing)return;
 if(e.key==='Enter'&&e.repeat&&e.target.tagName!=='TEXTAREA'){e.preventDefault();e.stopImmediatePropagation();}
 if(e.key==='Escape'&&!e.defaultPrevented){
  // Let an open custom autocomplete consume Escape before closing the dialog.
  if(e.target.closest('[aria-expanded="true"]'))return;
  e.preventDefault();e.stopImmediatePropagation();close(node);
 }
 if(e.key==='Tab'){
  const items=focusable(node),first=items[0],last=items.at(-1);
  if(!first){e.preventDefault();node.focus();}
  else if(e.shiftKey&&(document.activeElement===first||document.activeElement===node)){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&(document.activeElement===last||document.activeElement===node)){e.preventDefault();first.focus();}
 }
}
function keepFocus(e){const node=activeModal();if(node&&!node.contains(e.target))(focusable(node)[0]||node).focus();}
function wheel(e){if(e.target instanceof HTMLInputElement&&e.target.type==='number'&&document.activeElement===e.target)e.preventDefault();}
let previousOverflow='';
// Only one modal manager, regardless of the number of nested dialogs.
export function ModalShell({children,onClose,busy=false,...props}){
 const node=useRef(null),settings=useRef({onClose,busy});settings.current={onClose,busy};
 const opener=useRef(typeof document==='undefined'?null:document.activeElement);
 useLayoutEffect(()=>{
  const el=node.current;
  if(!entries.size){previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';document.addEventListener('keydown',keyboard,true);document.addEventListener('focusin',keepFocus);}
  entries.set(el,{close:()=>settings.current.onClose?.(),busy:()=>settings.current.busy,dirty:false});
  const frame=requestAnimationFrame(()=>{if(activeModal()===el){const fields=focusable(el);(fields.find(n=>n.hasAttribute('data-modal-initial-focus')||n.autofocus)||fields.find(n=>n.matches('input,select,textarea'))||fields.find(n=>!/eliminar|borrar|cancelar pedido/i.test(n.textContent))||el).focus();}});
  return()=>{cancelAnimationFrame(frame);entries.delete(el);if(!entries.size){document.body.style.overflow=previousOverflow;document.removeEventListener('keydown',keyboard,true);document.removeEventListener('focusin',keepFocus);}if(opener.current?.isConnected)opener.current.focus();};
 },[]);
 return <div {...props} ref={node} data-keyboard-modal role="dialog" aria-modal="true" aria-busy={busy||undefined} tabIndex={-1}
  onChangeCapture={e=>{if(e.target.closest('form')&&!e.target.dataset.search){const entry=entries.get(node.current);if(entry)entry.dirty=true;}props.onChangeCapture?.(e);}}>{children}</div>;
}

// A single non-passive wheel listener is required by browsers to cancel native
// number stepping. Mounted once at the app root, including inputs outside modals.
export function FormKeyboardRoot({children}){
 useLayoutEffect(()=>{document.addEventListener('wheel',wheel,{passive:false});return()=>document.removeEventListener('wheel',wheel);},[]);
 return <div className="contents" onKeyDownCapture={e=>{if(e.key==='Enter'&&e.repeat&&e.target.tagName!=='TEXTAREA'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();}}}>{children}</div>;
}
