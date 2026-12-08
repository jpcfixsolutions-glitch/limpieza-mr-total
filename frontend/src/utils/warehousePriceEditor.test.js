import assert from 'node:assert/strict';
import {test} from 'node:test';
import {editedPrice, toHundredths} from './warehousePriceEditor.js';
import {previewEditorCost} from './warehouseEditorCost.js';
import {compositionCost, normalizeCosts} from '../../../backend/src/services/warehouseCatalogRules.js';

test('el último campo editado mantiene el control cuando llega otro costo', () => {
  const margin = {driver:'margin', margin:'35', price:''};
  assert.equal(editedPrice(margin,500000).price,6750);
  const manual = {...margin, driver:'price', price:'7000'};
  assert.equal(editedPrice(manual,500000).margin,'40.00');
  assert.equal(editedPrice(manual,500000).price,'7000');
  assert.equal(editedPrice(manual,800000).margin,'-12.50');
  assert.equal(editedPrice(manual,800000).price,'7000');
  assert.equal(editedPrice({...manual, driver:'margin', margin:''},800000).price,'7000');
  assert.equal(editedPrice({driver:'margin', margin:'35', price:''},333).price,4.5);
});

test('importe pendiente y cero son distintos y el precio manual funciona sin costo', () => {
  assert.equal(toHundredths(''),null);
  assert.equal(toHundredths('0'),0);
  assert.equal(toHundredths('5000.09'),500009);
  assert.ok(Number.isNaN(toHundredths('0.009')));
  for (const cost of [null,0]) {
    assert.deepEqual(editedPrice({driver:'price',price:'7000'},cost),{price:'7000',margin:'',cents:700000});
  }
});

test('el cálculo local coincide con el servidor para costos históricos, faltantes y cero', () => {
  const rows = [
    {id:1, capacity_ml:1200, cost_cents:737}, {id:2, cost_cents:15},
    {id:3, cost_cents:29}, {id:4, cost_cents:41},
  ];
  const supplies = new Map(rows.map(row=>[row.id,row]));
  const base = {unit:'L', raw_cost_cents:517031};
  const legacy = {
    raw:{mode:'volume'}, container:{supplyId:1, quantity:2, capSupplyId:2, capQuantity:2},
    label:{supplyId:3}, wrap:{supplyId:4, mode:'pack', quantity:2}, labor:{amountCents:0},
  };
  const fixed = {raw:{mode:'specific',amountCents:500000},container:{amountCents:0},label:{amountCents:0},
    wrap:{amountCents:0},labor:{amountCents:0}};
  for(const raw of [legacy,fixed,{...fixed,labor:{amountCents:null}},{...fixed,raw:{mode:'specific',amountCents:0}}]){
    const costs=normalizeCosts(raw);
    const {error,...local}=previewEditorCost({costs,unit:'L',volume:'0.875',packUnits:'6',base,supplies});
    assert.equal(error,'');
    assert.deepEqual(local,compositionCost({cost_config:costs,quantity_per_unit:875,pack_units:6},base,rows));
  }
  assert.equal(previewEditorCost({costs:normalizeCosts(legacy),unit:'L',volume:'1.25',packUnits:6,base,supplies}).error,
    'La capacidad del envase es menor al contenido de la presentación.');
  const pendingMargin={driver:'margin', margin:'35', price:''};
  assert.equal(editedPrice(pendingMargin,null).margin,'35');
  assert.equal(editedPrice(pendingMargin,500000).price,6750);
  assert.equal(editedPrice({driver:'price',price:'7000'},500000).margin,'40.00');
});
