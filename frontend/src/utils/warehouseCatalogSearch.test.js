import assert from 'node:assert/strict';
import {test} from 'node:test';
import {matchesWarehouseCatalog as matches,visibleWarehouseCatalog} from './warehouseCatalogSearch.js';
const product={id:1,name:'DESODORANTE LIMÓN x 900 ml.',baseName:'Desodorante de pisos',variety:'Limón',family:'Desodorantes desinfectantes para pisos',category:'Envasados',unit:'L',volume:.9,code:'COM-42',barcode:'7797410001231',active:1,catalogOrder:2};
test('buscador universal admite nombre parcial, variedad sin tildes, código y barcode',()=>{
 for(const term of ['desodorante limon','LIMÓN','pisos','COM-42','com42','7797410001231','0001231'])assert.equal(matches(product,term),true,term);
 assert.equal(matches(product,'suavizante'),false);
});
test('encuentra presentaciones en litros o mililitros sin atribuir capacidades desconocidas',()=>{
 for(const term of ['900 ml','900ml','0,9 litros','0.9 L','x900ml','x0,9L'])assert.equal(matches(product,term),true,term);
 assert.equal(matches({...product,name:'Cloro al 100% x 5 L',baseName:'Cloro',volume:5},'1 litro'),false);
 assert.equal(matches({name:'K-Otrina base',unit:'u',volume:null,capacityPending:true},'0.5 L'),false);
});
test('conserva todos los códigos duplicados y excluye archivados',()=>{
 const data={presentations:[product,{...product,id:2,variety:'Brisa de mar',catalogOrder:1},{...product,id:3,active:0}]};
 assert.deepEqual(visibleWarehouseCatalog(data,product.barcode,'Envasados').map(p=>p.id),[2,1]);
});
test('respeta el orden fotográfico al limpiar la búsqueda y permite otras categorías',()=>{
 const data={presentations:[product,{...product,id:2,catalogOrder:1},{...product,id:3,category:'Otra',catalogOrder:0}]};
 assert.deepEqual(visibleWarehouseCatalog(data,'  ','Envasados').map(p=>p.id),[2,1]);
 assert.deepEqual(visibleWarehouseCatalog(data,'','Otra').map(p=>p.id),[3]);
});
test('los alias preservan ceros iniciales y las coincidencias múltiples de escaneo',()=>{
 const data={presentations:[
  {id:7,name:'Primero',active:true,barcode:'0002',codeAliases:['0001']},
  {id:8,name:'Segundo',active:true,barcode:'0001'},
 ]};
 assert.deepEqual(visibleWarehouseCatalog(data,'0001').map(p=>p.id),[7,8]);
});
