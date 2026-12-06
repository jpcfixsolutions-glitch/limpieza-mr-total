import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compositionCost, normalizeCosts, normalizeLevels, quotePresentation, suggestedCents, stockQuantity, moneyCents } from './warehouseCatalogRules.js';

test('volúmenes exactos y validación monetaria: no acepta booleanos ni fracciones de mililitro',()=>{
 for(const [liters,ml] of [[0.25,250],[0.47,470],[0.5,500],[0.8,800],[0.9,900],[1,1000],[2,2000],[5,5000],[10,10000]])assert.equal(stockQuantity(liters),ml);
 assert.throws(()=>stockQuantity(0.0001));assert.throws(()=>stockQuantity(1.5,'u'));assert.throws(()=>stockQuantity(true));assert.throws(()=>moneyCents(true));assert.equal(moneyCents(''),null);assert.equal(moneyCents(0),0);
});
test('cinco componentes: materia prima de 900 ml, envoltorio distribuido y cero explícito',()=>{
 const config=normalizeCosts({raw:{mode:'volume'},container:{amountCents:0},label:{amountCents:0},wrap:{amountCents:1000,mode:'pack'},labor:{amountCents:0}});
 const cost=compositionCost({cost_config:config,quantity_per_unit:900,pack_units:10},{raw_cost_cents:80000,unit:'L'},[]);
 assert.equal(cost.components.raw,72000);assert.equal(cost.unitCents,72100);assert.equal(cost.packCents,721000);
 assert.equal(compositionCost({cost_config:{},quantity_per_unit:1000,pack_units:1},{raw_cost_cents:null,unit:'L'},[]).unitCents,null);
});
test('precios por bulto: completas más sueltas; niveles superpuestos se rechazan',()=>{
 const levels=normalizeLevels([{name:'Mayorista',kind:'units',minQuantity:4,priceCents:1400},{name:'Bulto',kind:'packs',minQuantity:1,priceCents:10000}],8);
 const p={retail_cents:1500,pack_units:8,price_levels:JSON.stringify(levels)};
 assert.equal(quotePresentation(p,19).totalCents,24500);assert.equal(quotePresentation(p,5).totalCents,7000);
 assert.throws(()=>normalizeLevels([{name:'A',kind:'units',minQuantity:8,priceCents:100},{name:'B',kind:'packs',minQuantity:1,priceCents:100}],8));
 assert.throws(()=>quotePresentation({...p,retail_cents:null,price_levels:'[]'},1));
});
test('rentabilidad sobre costo y redondeo coherentes con el Local',()=>{
 assert.equal(suggestedCents(72100,10000),145000);
 assert.equal(suggestedCents(null,3000),null);
 assert.equal(suggestedCents(100000,3000),130000);
});

test('un nivel inactivo no cotiza y conserva su configuración al reactivarlo',()=>{
 const input=[{name:'Mayorista',kind:'units',minQuantity:8,priceCents:1200,active:false}];
 const inactive=normalizeLevels(input,8);
 const p={retail_cents:1500,pack_units:8,price_levels:JSON.stringify(inactive)};
 assert.equal(quotePresentation(p,10).totalCents,15000);
 assert.throws(()=>quotePresentation(p,10,'Mayorista'));
 p.price_levels=JSON.stringify(normalizeLevels([{...input[0],active:true}],8));
 assert.equal(quotePresentation(p,10).totalCents,12000);
});
