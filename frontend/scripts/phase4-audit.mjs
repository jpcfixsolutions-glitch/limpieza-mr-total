import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const fromReact=createRequire(require.resolve('@vitejs/plugin-react'));
const fromBabel=createRequire(fromReact.resolve('@babel/core'));
const parser=fromBabel('@babel/parser');
const root=path.resolve('src/app/components');
function walk(node,visit){if(!node||typeof node!=='object')return;if(node.type)visit(node);for(const [key,value] of Object.entries(node)){if(['loc','start','end','extra','comments','tokens'].includes(key))continue;if(Array.isArray(value))value.forEach(n=>walk(n,visit));else if(value&&typeof value==='object')walk(value,visit);}}
const files=[];
for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.jsx'))){
 const code=fs.readFileSync(path.join(root,file),'utf8'),entry={file,inputs:0,numericSites:0,dynamicInputTypes:0,forms:0,modals:0,searches:0,rawInputs:0,rawForms:0};
 walk(parser.parse(code,{sourceType:'module',plugins:['jsx']}),n=>{if(n.type!=='JSXElement')return;const name=n.openingElement.name.name,attributes=n.openingElement.attributes;const attr=key=>attributes.find(a=>a.name?.name===key);const value=key=>attr(key)?.value?.value;
  if(name==='Input'){entry.inputs++;if(value('type')==='number'||['decimal'].includes(value('inputMode'))||attr('data-numeric'))entry.numericSites++;if(attr('type')?.value?.type==='JSXExpressionContainer')entry.dynamicInputTypes++;if(value('type')==='search'||/buscar|búsqueda|escan/i.test(value('placeholder')||''))entry.searches++;}
  if(name==='Form')entry.forms++;if(['ModalShell','WarehouseModal'].includes(name))entry.modals++;if(name==='input')entry.rawInputs++;if(name==='form')entry.rawForms++;
 });
 if(entry.inputs||entry.forms||entry.modals||entry.rawInputs||entry.rawForms)files.push(entry);
}
const total=Object.fromEntries(['inputs','numericSites','dynamicInputTypes','forms','modals','searches'].map(key=>[key,files.reduce((sum,f)=>sum+f[key],0)]));
const report={generatedAt:new Date().toISOString(),note:'Conteos de sitios JSX; los campos generados por map/helper pueden producir múltiples controles. Los únicos elementos nativos directos pertenecen a FormControls.jsx.',total,files};
if(process.argv.includes('--write'))fs.writeFileSync('../docs/JPCFIX-FASE4-AUDITORIA.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
