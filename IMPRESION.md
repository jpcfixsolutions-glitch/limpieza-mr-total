# Verificación de impresión

Se conserva la impresión HTML/CSS con `window.print()`. No se cambiaron datos,
cálculos, persistencia ni métodos de pago. No se agregaron dependencias.

## Diagnóstico y cambios

- El ticket forzaba 58 mm en `html`, `body` y el comprobante, con un contenido
  de 52 mm (58 menos 6 de padding). Un driver POS-58 puede exponer sólo unos
  48 mm imprimibles (384 puntos a 203 dpi). El centrado sobre los 58 mm que
  recibe el navegador agregaba 5 mm de desplazamiento a esa franja. Los tickets
  de venta, cuenta corriente y cierre de caja usan hasta 48 mm desde el origen
  del controlador y dejan 2 mm internos por lado. Los importes que exceden el
  espacio de su fila pueden bajar a otra línea.
- Con `size: auto`, una venta de 96 mm ocupaba los 3000 mm de largo que
  ofrecía el controlador simulado. El resto de la página quedaba en blanco.
  La prueba anterior ocultaba este problema porque asignaba al PDF el alto
  del contenido antes de imprimir.
- Antes de abrir el diálogo, `usePrintJob` espera el logo y las fuentes, mide
  el comprobante oculto y pide una página térmica de 58 mm de ancho y el
  alto medido, redondeado hacia arriba más 1 mm. Al cerrar o cancelar se
  quita esa medida. Si falta la medida dinámica, el CSS define un formato
  de respaldo de 58 × 150 mm. Los remitos A4 conservan su propia página.
- Se permite envolver fecha/número de venta e importes muy grandes
  sin perder su alineación. El logo es un bloque centrado. Se quitó el filtro
  de contraste del contenedor; el texto ya utiliza negro puro y se evita una
  composición gráfica adicional en la salida térmica.
- La plantilla y el logo no contienen la secuencia extraña de la foto. No existe
  una ruta ESC/POS en esta impresión: el navegador entrega gráficos al driver.
  Los PDF de prueba comienzan con el logo, sin esos caracteres. No se puede
  atribuir su origen exacto ni garantizar su eliminación física sin la POS-58.
  No se agregaron ni eliminaron comandos de control.
- La fecha superior, título y URL corresponden a los márgenes automáticos del
  navegador, no a los datos del remito. Las cajas de margen A4 ahora se declaran
  explícitamente vacías, salvo la inferior derecha con página/total. En Chromium
  152 se comprobó su supresión incluso solicitando encabezados automáticos.
  La fecha comercial dentro del remito se conserva.
- Los valores de la tabla A4 tenían `text-align: right`. Ahora encabezados y
  valores comparten centrado, salvo la descripción, que queda a la izquierda.
  Se conservan las proporciones de las seis columnas y el ajuste de texto largo.
  Se evita partir filas, resumen y conformidad entre páginas. El ancho A4 se
  limita al área disponible, hasta 190 mm dentro de una hoja con margen de 10 mm.

## Configuración de impresión física

1. En Chrome/Edge, abrir Más configuraciones: escala 100 %, sin escalado extra
   del driver. Desactivar **Encabezados y pies de página** como respaldo para
   navegadores que no implementan cajas de margen CSS. En Chromium moderno el
   remito conserva su numeración propia aunque se desactive esa casilla.
2. Para ticket, seleccionar la POS-58, papel de **58 mm**, márgenes **ninguno**
   y una copia. Revisar la vista previa de una venta corta. Si después del
   total queda una franja muy larga en blanco, cancelar antes de gastar papel.
   En las preferencias de la POS-58, elegir ajuste al contenido o recorte del
   espacio en blanco si está disponible. Si el controlador solo acepta tamaños
   fijos, probar un formato corto, por ejemplo 58 × 100 mm para un ticket que
   quepa en ese largo. Evitar formatos de varios metros. Un controlador que
   impone su propio largo de página puede ignorar el tamaño pedido por la web.
3. Para remito, seleccionar **A4 vertical**; respetar los márgenes CSS de 10 mm.
4. Para la primera prueba física, reimprimir una venta corta ya registrada.
   Comprobar que salgan el último importe y el pie, y que se detenga el papel.
5. Si persisten los caracteres extraños: guardar la misma venta como PDF y
   comparar. Si sólo aparecen en papel, revisar el controlador instalado en
   Windows, el modelo y la emulación configurados con el fabricante. Para esta
   ruta de navegador usar un controlador gráfico compatible con la POS-58;
   comprobar que no se esté usando Generic / Text Only ni un procesador RAW
   incompatible. Comparar con la página de prueba de Windows y con la impresión
   del PDF. Esta comprobación permite localizar el origen sin cambiar la aplicación.

Referencia sobre márgenes automáticos y su configuración:
https://developer.chrome.com/blog/print-margins

## Pruebas ejecutadas

- Pasaron 42 pruebas de frontend y la compilación, con el aviso de tamaño del
  bundle. La compilación de prueba usó `VITE_API_URL=/api`.
- `scripts/verify-print.mjs` comprobó 48 renderizados en Edge. Verificó venta,
  deuda, recibo de pago, estado de cuenta y cierre de caja a 42, 48 y 58 mm,
  además de remitos A4. Las dos copias de cada caso coincidieron.
- Con papel simulado de 58 × 3000 mm y preferencia por el tamaño CSS,
  los siete PDF térmicos ocuparon una página cada uno, con menos de 3 mm
  adicionales sobre el contenido. La venta de un producto usó 97 mm.
  Se verificaron una llamada a imprimir por acción y la retirada del estilo
  temporal al cerrar el diálogo.
- `scripts/verify-accounts.mjs` pasó la prueba del recibo de pago y las
  demás comprobaciones de cuentas corrientes.
- Queda pendiente validar el resultado con la impresora y el rollo físicos.

Para repetir la prueba desde `frontend`, usar una instalación existente de
Playwright y Chromium (no se agregan al proyecto):

```powershell
$env:PLAYWRIGHT_MODULE = 'RUTA_ABSOLUTA_A_PLAYWRIGHT'
$env:PRINT_BROWSER = 'RUTA_ABSOLUTA_A_CHROMIUM.exe'
$env:PRINT_CHECK_OUTPUT = 'DIRECTORIO_DE_SALIDA'
# Opcional para guardar en disco los PDF de diagnóstico.
$env:PRINT_CHECK_PDF = '1'
node scripts/verify-print.mjs
```

El script monta únicamente los comprobantes con datos ficticios en un servidor
Vite temporal. No llama a la API ni registra ventas. Las comparaciones de copias
verifican renderizados sucesivos; la opción de dos copias del driver requiere
verificación física.
