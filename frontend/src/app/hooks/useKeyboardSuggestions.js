import {useEffect, useState} from 'react';

// An unselected list never silently chooses its first match on Enter.
export function useKeyboardSuggestions(items,query,onSelect){
 const [index,setIndex]=useState(-1),[open,setOpen]=useState(true);
 useEffect(()=>{setIndex(-1);setOpen(true);},[query]);
 const onKeyDown=e=>{
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();setOpen(true);setIndex(i=>e.key==='ArrowDown'?Math.min(i+1,items.length-1):Math.max(0,i<0?items.length-1:i-1));return true;
  }
  if(e.key==='Escape'&&open){e.preventDefault();e.stopPropagation();setOpen(false);setIndex(-1);return true;}
  if(e.key==='Enter'&&open&&index>=0&&items[index]){e.preventDefault();onSelect(items[index]);return true;}
  return false;
 };
 return {index,open,onKeyDown};
}
