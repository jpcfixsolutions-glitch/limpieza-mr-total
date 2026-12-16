import assert from 'node:assert/strict';
import {test} from 'node:test';
import {litersToMl} from './warehouseVolume.js';

test('la vista opera con mililitros exactos y acepta coma o punto',()=>{
  for(const [input,expected] of [['1,001',1001],['.1',100],['0,001',1],['25,000',25000],['0',0]]){
    assert.equal(litersToMl(input),expected);
  }
  for(const input of ['0,0001','1.0000','1e2','-0,1','1,2.3','',Infinity,null,'99999999999999']){
    assert.equal(litersToMl(input),null);
  }
});
