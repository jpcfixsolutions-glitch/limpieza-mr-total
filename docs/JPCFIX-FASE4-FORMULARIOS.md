# JPCFIX — Fase 4: inputs, formularios y teclado

Fecha de cierre: 6 de diciembre de 2026, Argentina. Implementación sobre el proyecto existente, sin cambios de base de datos, reglas de negocio ni permisos. No se hizo push ni despliegue.

## Auditoría y alcance

Se revisaron los controles JSX, formularios, overlays, búsquedas, autocompletados, estilos y mecanismos de guardado del Local y Galpón. Se encontraron formularios HTML existentes, modales que dependían exclusivamente de botones, manejadores Enter aislados y comportamientos numéricos repetidos. Se conservaron las funciones de guardado y validaciones comerciales existentes.

El inventario reproducible está en `JPCFIX-FASE4-AUDITORIA.json`, generado por `frontend/scripts/phase4-audit.mjs --write`. Registra **130 sitios JSX de inputs, 38 formularios y 52 usos de contenedores modales**. Son sitios de código, no cantidades de controles simultáneamente visibles: los helpers y mapas generan campos adicionales. Incluye 46 sitios numéricos explícitos, cinco tipos dinámicos y búsquedas. Los únicos elementos nativos `input` y `form` directos quedan centralizados en `FormControls.jsx`.

Componentes auditados e integrados: Caja, carrito, apertura y cierre de caja, Configuración, Creador, cuentas corrientes, clientes, gastos, Inicio, inventario, login, cobros, impresión, extracciones, promociones y usuarios; además de catálogo, costos, insumos, pedidos, pagos, producción, stock histórico, líquidos, actividad, remitos y configuración del Galpón. El JSON enumera los archivos y sus sitios de uso.

## Controles numéricos

`Input` conserva `type`, `min`, `max`, `step`, `required`, manejadores y valores del componente consumidor. El CSS global elimina los steppers mediante `appearance: textfield`, `-moz-appearance` y los pseudoelementos WebKit. No se modificaron los botones personalizados del carrito.

Las flechas Arriba/Abajo no incrementan los inputs nativos de tipo number; las otras teclas mantienen su función. Un único listener de rueda no pasivo impide el stepping accidental sobre el campo numérico enfocado, también fuera de modales. Los campos mantienen el teclado móvil numérico o decimal según tipo y precisión.

El vaciado de cero utiliza un contexto explícito de nueva carga (`initialZero`) o la opción `emptyZero`. Sólo se presenta vacío un cero inicial aún no tocado. Recibir foco no emite `onChange` ni modifica el estado o los cálculos. Si se abandona sin escribir se restaura el valor subyacente y sus reglas. Un cero escrito deliberadamente queda marcado como editado y se conserva al volver a enfocar. Los registros existentes no usan ese vaciado; los valores distintos de cero se conservan y se seleccionan cuando corresponde.

Se contemplan tanto inputs numéricos como importes de texto con teclado decimal y cantidades identificadas expresamente. Los códigos de barras y documentos no se tratan como importes ni se les eliminan sus ceros. Se retiró el vaciado local repetido del formulario de pago de gastos.

## Enter, validación y concurrencia

`Form` renderiza un formulario HTML y ejecuta el mismo `onSubmit` desde botón o Enter. Los botones principales son `submit`; los secundarios son `button`. Se convirtieron las modales de alta/edición de productos, usuarios, configuración, clientes, pagos, promociones y extracciones que carecían de formulario.

Se respetan las restricciones nativas y las validaciones de cada servicio. Un bloqueo inmediato mediante referencia impide entradas simultáneas; el formulario indica procesamiento y deshabilita sus controles hasta finalizar. Las repeticiones de Enter se descartan. No se agregaron solicitudes de guardado diferentes a las existentes ni se modificaron claves de idempotencia del backend.

Los botones Registrar sin imprimir / Registrar e imprimir comparten un solo envío y usan el botón remitente para conservar la elección. Enter adopta Registrar sin imprimir. El descuento del cobro conserva una acción local: Enter aplica el descuento, sin confirmar la venta. El alta rápida de cliente dentro de un pedido intercepta Enter en esa sección y no envía el pedido principal; no se crearon formularios anidados.

Las áreas multilínea conservan saltos de línea. Las búsquedas no envían el formulario contenedor ni reiteran una consulta que ya funciona en tiempo real. Los selectores nativos conservan su selección por teclado. Los formularios de eliminación, devolución/reversión y cancelación están exceptuados del envío implícito desde campos cuando corresponde: requieren accionar explícitamente su botón de confirmación. Las confirmaciones existentes se conservan.

Los errores de las operaciones mantienen el diálogo y el borrador, según el comportamiento existente. Se comprobó un error de guardado de producción y un reintento posterior exitoso.

## Búsquedas y sugerencias

`useKeyboardSuggestions` centraliza Arriba/Abajo, opción activa, Enter y Escape para las sugerencias de clientes, promociones, extracciones y productos en pedidos. Se añadieron roles y estados de accesibilidad e indicación visual de la opción activa. Una búsqueda con múltiples coincidencias y ninguna seleccionada no agrega un producto por defecto.

La selección explícita tiene prioridad sobre guardar. Las coincidencias únicas y los códigos exactos mantienen la selección rápida donde corresponde. Las búsquedas existentes de ventas/inventario y sus lectores de códigos conservan sus handlers; la envoltura evita su propagación accidental al formulario general. Las categorías mantienen su navegación específica ya existente. Los restantes buscadores de stock, pedidos y cuentas continúan filtrando en tiempo real.

## Foco y modales

`ModalShell` sustituye los overlays de las modales existentes, incluido el carrito móvil; `WarehouseModal` conserva su presentación y delega la interacción al mismo contenedor. Un único administrador de modales instala listeners sólo mientras hay diálogos abiertos.

La modal activa se determina por anidamiento, orden visual y z-index. Se enfoca el primer campo relevante; Tab y Shift+Tab permanecen dentro de ella. Al cerrar se devuelve el foco al elemento anterior si sigue presente. Se bloquea el envío de un formulario situado detrás de la modal activa.

Escape primero permite cerrar un autocompletado abierto. Para cerrar la modal, respeta el procesamiento; si hubo cambios en un formulario solicita confirmación de descarte. La gestión de foco conserva los botones explícitos de cierre y la estética existente. No se agregó una confirmación de descarte al cierre exitoso de un guardado.

## Archivos

Nuevos componentes y utilidades:

- `frontend/src/app/components/FormControls.jsx`
- `frontend/src/app/components/ModalShell.jsx`
- `frontend/src/app/hooks/useKeyboardSuggestions.js`
- `frontend/src/utils/formKeyboard.js`
- `frontend/src/utils/formKeyboard.test.js`
- `frontend/scripts/verify-form-keyboard.mjs`
- `frontend/scripts/phase4-audit.mjs`

Integraciones globales: `frontend/src/main.jsx`, `frontend/src/styles/index.css` y los componentes enumerados por el JSON de auditoría. `WarehouseOrdersView.jsx` también expone su modal de carga para verificar el componente real de forma aislada. Los scripts temporales de transformación fueron retirados; no se incluyen herramientas que puedan volver a aplicar la transformación por accidente.

## Verificación

Las pruebas de navegador montan los componentes reales en un servidor Vite temporal con adaptador API de demostración en memoria. No acceden a bases de datos, credenciales ni servicios productivos. El servidor y navegador se cierran al terminar, incluso cuando falla una comprobación.

Se verificaron controles compartidos, foco de modales anidadas, Tab inverso, restauración de foco, confirmación de descarte, bloqueo de acciones destructivas implícitas y rechazo de Enter mantenido o clicks simultáneos. Se probaron los componentes reales de apertura de caja, alta de productos, alta de clientes en cuentas, cobro con descuento y selector de clientes superpuesto, promociones con búsqueda y escaneo, producción manual, pedido con selección y cantidad, y envasado del empleado. Se comprobó que el payload operativo del empleado siga sin `batchCost`.

También se revisó visualmente una captura de producción a **390 × 844 px**, con teclado decimal declarado y sin desbordamiento horizontal. La captura queda en `frontend/tmp/form-keyboard/mobile-production.png` y los resultados del navegador en `frontend/tmp/form-keyboard/results.json`.

Resultados finales:

- Backend: **147 aprobadas, 0 fallidas**. `node --test --test-reporter=tap`; registro `phase4-backend-tests.txt`.
- Frontend: **26 aprobadas, 0 fallidas**, incluidas tres nuevas pruebas de clasificación numérica y de búsqueda. `npm test`; registro `phase4-frontend-tests.txt`.
- Navegador: **23 comprobaciones aprobadas**, sin errores JavaScript. También se probaron gasto del Local con importe decimal, costos de catálogo y un nivel de precio nuevo dentro de una edición, diferenciando su cero inicial del cero guardado. Registro `phase4-browser-tests.txt`.
- Compilación final Vite: correcta con `VITE_API_URL=http://localhost:3102/api`, URL de comprobación local. Registro `phase4-build.txt`. Al publicar se debe proporcionar la URL correspondiente al entorno, como ya exige la configuración existente.
- `git diff --check`: correcto.

Para repetir la prueba de navegador desde `frontend`, utilizando Playwright y Edge ya instalados:

```powershell
$env:PLAYWRIGHT_MODULE = 'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\dependencies\node\node_modules\playwright'
$env:KEYBOARD_BROWSER = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node scripts/verify-form-keyboard.mjs
```

Las rutas son las del entorno verificado; las variables permiten utilizar otras instalaciones sin agregar dependencias al producto.

## Excepciones y límites

- Las pruebas de navegador se ejecutaron en Microsoft Edge/Chromium instalado. Las reglas incluyen las variantes necesarias para Firefox y WebKit, pero no se ejecutaron Firefox ni Safari porque esos navegadores/motores no estaban disponibles. Tampoco se afirma una prueba en dispositivo móvil físico.
- Las modales de sólo consulta, impresión o decisiones destructivas mantienen sus botones explícitos; Enter sobre un botón enfocado conserva su activación nativa. Los buscadores en tiempo real no hacen otra petición al pulsar Enter.
- La cobertura visual no equivale a una prueba manual de cada combinación de campos y perfil: el inventario de código cubre la integración global; la suite de navegador comprueba los componentes y escenarios indicados.
- Se conserva la advertencia de Vite por el tamaño del bundle. Dividir el empaquetado queda fuera de esta fase, que no agrega dependencias de ejecución.
- Esta fase no requiere migraciones. La configuración de publicación y los datos pendientes de fases anteriores no se modificaron.
