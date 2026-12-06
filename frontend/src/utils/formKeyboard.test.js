import assert from 'node:assert/strict';
import {test} from 'node:test';
import {isSearchField,isZeroDraft,shouldBlockNumberKey} from './formKeyboard.js';

test('distingue cero numérico de datos vacíos, inválidos o booleanos',()=>{
 for(const value of [0,'0','0.00','-0'])assert.equal(isZeroDraft(value),true);
 for(const value of ['',null,undefined,false,true,' ',NaN,Infinity,'texto',150.25,'0.125'])assert.equal(isZeroDraft(value),false);
});
test('protege sólo teclas de stepping; conserva decimales y navegación',()=>{
 for(const key of ['ArrowUp','ArrowDown'])assert.equal(shouldBlockNumberKey(key),true);
 for(const key of ['ArrowLeft','ArrowRight','Tab','Enter','0','.',',','Backspace'])assert.equal(shouldBlockNumberKey(key),false);
});
test('reconoce búsquedas y escaneo sin confundir datos del formulario',()=>{
 for(const input of [{type:'search'},{placeholder:'Buscar por nombre'},{placeholder:'Nombre o escaneá código de barras'},{search:true}])assert.equal(isSearchField(input),true);
 for(const input of [{type:'number',placeholder:'0.00'},{placeholder:'Nombre del cliente'},{placeholder:'Motivo del ajuste'}])assert.equal(isSearchField(input),false);
});
