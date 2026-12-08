import {X} from 'lucide-react';
import {ModalShell} from './ModalShell.jsx';
export function WarehouseModal({title,children,onClose,busy=false,flush=false,compact=false}){
 return <ModalShell onClose={onClose} busy={busy} aria-label={title} className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm p-3 sm:p-6 flex items-center justify-center">
  <section className={'bg-surface border border-foreground/10 rounded-2xl shadow-2xl w-full max-h-[90dvh] flex flex-col min-w-0 outline-none '+(compact?'max-w-lg':'max-w-4xl')}>
   <div className="flex items-center justify-between gap-3 border-b border-foreground/10 p-4 sm:p-6">
    <h2 className="text-xl sm:text-2xl font-black break-words min-w-0">{title}</h2>
    <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="p-2 rounded-xl hover:bg-background disabled:opacity-50"><X size={22}/></button>
   </div>
   <div className={(flush?'':'p-4 sm:p-6 ')+'overflow-y-auto min-w-0'}>{children}</div>
  </section>
 </ModalShell>;
}
