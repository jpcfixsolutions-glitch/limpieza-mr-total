// Transcripción de las dos fotografías del catálogo aportadas por el usuario.
// Los valores de la imagen de composición de costos son ilustrativos y se excluyen.
const rows = [];
function add(page, category, baseName, variety, volume, packUnits, code, retailPrice, packPrice, name, notes = '') {
  rows.push({key:`p${page}-${String(rows.filter(r=>r.page===page).length+1).padStart(2,'0')}`,page,
    category,baseName,variety,name,unit:'L',volume,packUnits,code,barcode:code||null,retailPrice,packPrice,
    // La foto sólo acredita venta envasada; el modo de elaboración se configura aparte.
    mode:'purchased',notes,...(category==='Insecticidas K-Otrina base'?{reviewRequired:true}:{})});
}
add(1,'Lavandinas','Lavandina','',1,8,'7797395000403',797,6376,'LAVANDINA x 1 lt.');
add(1,'Lavandinas','Lavandina','',2,6,'7797395000502',1528,9168,'LAVANDINA x 2 LTS.');
add(1,'Lavandinas','Lavandina','',5,1,'7797999000663',2715.67,2715.67,'LAVANDINA x 5 lts.');
add(1,'Detergentes','Detergente','Limón (cristal)',5,1,'7797999000533',8748,8748,'LIMÓN (CRISTAL) x 5 L');
add(1,'Detergentes','Detergente','Glicerina (cremoso)',5,1,'7797999000540',8748,8748,'GLICERINA (CREMOSO) x 5 L');
for (const [variety,code] of [['Pino','7797410001248'],['Limón','7797410001231'],['Lavanda','7797410001255'],['Floral','7797410001217'],['Flores de algodón','7797410001200'],['Brisa de mar','7797410001200'],['Caricias de bebé','7797410001224']])
  add(1,'Desodorantes desinfectantes para pisos','Desodorante de pisos',variety,.9,10,code,935,9350,`DESODORANTE ${variety.toUpperCase()} x 900 ml.`);
for (const [variety,code] of [['Pino','7797999000595'],['Limón','7797999000571'],['Lavanda','7797999000564'],['Floral','7797999000557'],['Flores de algodón','7797999000588'],['Citronella','7797999000625'],['Brisa de mar','7797999000618'],['Caricias de bebé','7797999000601']])
  add(1,'Desodorantes desinfectantes para pisos','Desodorante de pisos',variety,5,1,code,3400,3400,`DESODORANTE ${variety.toUpperCase()} x 5 LTS.`);
add(1,'Jabones líquidos para ropa Ariel','Jabón líquido Ariel','',.8,10,'7794866002546',1507,15070,'JABÓN LÍQUIDO PARA ROPA ARIEL x 800 ml.');
add(1,'Jabones líquidos para ropa Ariel','Jabón líquido Ariel','',5,1,'7797999000519',6537,6537,'JABÓN LÍQUIDO PARA ROPA ARIEL x 5 lts.');
add(1,'Jabones líquidos para ropa Skip','Jabón líquido Skip','',5,1,'7797999000526',6537,6537,'JABÓN LÍQUIDO PARA ROPA SKIP x 5 lts.');
const softeners=['Rocío de Cielo (celeste)','Caricias de Sol (amarillo)','Ternura Matinal (rosa)','Brisa Otoñal (blanco)','Vida Libre (lila)'];
for (const variety of softeners) add(1,'Suavizantes','Suavizante',variety,1,10,'',1830,18300,`SUAVIZANTE x 1 lt. ${variety}`);
for (const variety of softeners) add(1,'Suavizantes','Suavizante',variety,5,1,'7797999000502',6480,6480,`SUAVIZANTE x 5 LTS. ${variety}`);
add(1,'Líquidos para lampazos siliconados','Líquido para lampazos siliconado','',.9,10,'7797420001016',4717,47170,'LÍQUIDO PARA LAMPAZOS SILICONADO x 900 ml.','La fotografía escribe SILICANADO en el encabezado y SILICONADO en la fila.');
add(2,'Insecticidas K-Otrina','Insecticida K-Otrina','Cucaracha',.9,10,'7797395000304',915,9150,'INSECTICIDA (K-OTRINA) x 900 ml. (CUCARACHA)');
add(2,'Insecticidas K-Otrina','Insecticida K-Otrina','Cucaracha',5,1,'7797395000311',2842,2842,'INSECTICIDA (K-OTRINA) x 5 lts. (CUCARACHA)');
add(2,'Insecticidas K-Otrina','Insecticida K-Otrina','Alacrán',.9,10,'7797999000632',955,9550,'INSECTICIDA (K-OTRINA) x 900 ml. (ALACRÁN)');
add(2,'Insecticidas K-Otrina','Insecticida K-Otrina','Alacrán',5,1,'7797999000656',3305,3305,'INSECTICIDA (K-OTRINA) x 5 lts. (ALACRÁN)');
for (const [variety,unit,pack] of [['Cucaracha',2481,24810],['Alacrán',3100,31000]])
  add(2,'Insecticidas K-Otrina base','Insecticida K-Otrina base',variety,.5,10,'',unit,pack,`INSECTICIDA (K-OTRINA) BASE ${variety.toUpperCase()}`,'Encabezado: BASE 1/2 EN 5 LTS. Capacidad interpretada como 0,5 L; confirmar antes de importar. No se configura dilución ni rendimiento.');
add(2,'Flit','Flit','',.5,10,'7797392706087',2841,28410,'FLIT x 500 ML.');
add(2,'Creolina','Creolina','',.5,10,'7797392408066',0,0,'CREOLINA x 500 ML.');
add(2,'Gel capilar','Gel Total','Efecto húmedo',.47,24,'',0,0,'GEL TOTAL x 470 ml. (Efecto Húmedo)');
add(2,'Gel capilar','Gel Total','Efecto húmedo',.25,30,'',0,0,'GEL TOTAL x 250 ml. (Efecto Húmedo)');
add(2,'Gel capilar','Gel Master','',.47,24,'',1747,41928,'GEL MASTER x 470 ml.');
add(2,'Gel capilar','Gel Master','',.25,30,'',1472.8,35347.2,'GEL MASTER x 250 ml.');
add(2,'Silicona al solvente','Silicona al solvente','Premium',.25,12,'7794866002539',2592,31104,'SILICONA AL SOLVENTE (Premium) x 250 ml.');
add(2,'Banda negra','Banda negra','Revividor de caucho',.25,12,'7794866002522',1490,17880,'BANDA NEGRA (Revividor de Caucho) x 250 ml.');
add(2,'Shampoo para auto siliconado','Shampoo para auto siliconado','',1,10,'7794866002515',2695,26950,'SHAMPOO PARA AUTO SILICONADO x 1 lt.');
add(2,'Cloro','Cloro pileta','Al 100%',5,1,'7797391105195',3878,3878,'CLORO PILETA AL 100% x 5 lt.');
add(2,'Cloro','Cloro pileta','Al 100%',10,1,'7797391105195',6775,6775,'CLORO PILETA AL 100% x 10 lt.');
add(2,'Precipitante','Precipitante','',1,10,'7797392058216',1978.2,19782,'PRECIPITANTE x 1 lt.');
add(2,'Alguicida','Alguicida','',1,10,'7797392409148',3185,31850,'ALGUICIDA x 1 lt.');
add(2,'Regulador de pH','Regulador de pH','',1,10,'7797392008549',2195,21950,'REGULADOR DE PH x 1 lt.');

export const warehouseCatalogReference = {source:'jpcfix-fotos-envasados-20261204',rows};
