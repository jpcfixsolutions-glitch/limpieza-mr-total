import {normalizeProductSearch} from './productSearch.js';
const normalize=value=>normalizeProductSearch(String(value||'').replace(/(\p{L})(\p{N})/gu,'$1 $2').replace(/(\p{N})(\p{L})/gu,'$1 $2'));

export function matchesWarehouseCatalog(product,query){
 const term=normalize(query);if(!term)return true;
 const code=term.replace(/\s/g,'');
 if([product.code,product.barcode,...(product.codeAliases||[])].some(value=>value&&normalize(value).replace(/\s/g,'').includes(code)))return true;
 let presentation='';
 if(product.unit==='L'&&product.volume!=null&&!product.capacityPending){
  const liters=Number(product.volume),ml=Math.round(liters*1000);
  presentation=`${liters} L ${liters}l ${liters} litro ${liters} litros ${liters} lt ${liters}lt ${liters} lts ${ml} ml ${ml}ml ${ml} mililitros`;
 }
 const text=normalize([product.name,product.baseName,product.variety,product.family,presentation].filter(Boolean).join(' '));
 const words=text.split(' ');
 return term.split(' ').every(word=>/^\d+$/.test(word)?words.includes(word):text.includes(word));
}

export function visibleWarehouseCatalog(data,query,category){
 return (data?.presentations||[]).filter(p=>p.active&&(!category||p.category===category)&&matchesWarehouseCatalog(p,query))
  .sort((a,b)=>(a.catalogOrder??Number.MAX_SAFE_INTEGER)-(b.catalogOrder??Number.MAX_SAFE_INTEGER)||a.name.localeCompare(b.name,'es'));
}
