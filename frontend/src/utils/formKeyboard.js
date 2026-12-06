export const isZeroDraft=value=>(typeof value==='number'||typeof value==='string'&&value.trim()!=='')&&Number.isFinite(Number(value))&&Number(value)===0;
export const shouldBlockNumberKey=key=>key==='ArrowUp'||key==='ArrowDown';
export const isSearchField=({type,placeholder='',search})=>search===true||search==='true'||type==='search'||/buscar|búsqueda|busqueda|escan|nombre o.*código/i.test(placeholder);
