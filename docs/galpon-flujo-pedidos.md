# Galpón · Pedidos, producción y reparto

## Reproducción y resultado

Se usó una base SQLite temporal por ejecución con el esquema de `warehouseTestFixture.mjs`, dos usuarios ficticios y el router real de Express. Las dos sesiones de Chromium usaron contextos independientes, con tokens de prueba firmados para los usuarios de esa base. Los números de esta sección identifican la prueba. La validación de los datos existentes se hizo por separado y sólo con consultas SELECT.

Todas las rutas de la tabla llevan el prefijo `/api/warehouse`. Las lecturas devolvieron HTTP 200.

| Ruta y paso | Respuesta y pantalla antes de la corrección | Resultado verificado |
| --- | --- | --- |
| POST `/orders` como admin | 201, pedido #1, versión 0, ítem #1 en preparación. Dos botellas de 1 L, tacho vacío. | Mismos IDs y cantidades. Se cambió la fecha de creación en la base temporal para simular un pendiente anterior. |
| POST `/orders` como admin y GET `/operations?view=orders` | 201, pedido #2, ítem #2. Pedidos asignó 20 de 21 unidades históricas. | Pedidos muestra 1 unidad faltante. Inicio y Producción muestran el mismo faltante con acceso al ítem. |
| GET `/overview` y GET `/production/tasks` | Sólo aparecían las tareas #1 de 2000 ml y #2 de 2 unidades para #1. El origen era texto. | Ambas tareas mantienen `orderId=1` e `itemId=1`. El enlace abre el pedido con la línea resaltada. El faltante histórico está separado de las tareas. |
| POST `/production/tasks/1/actions` | 200, elaboración completada, 2000 ml. | Saldo de 2 L asignado al envasado, 0 L libres. Pedidos todavía necesita las dos botellas. |
| POST `/production/tasks/2/actions` | 200, envasado completado, 2 unidades. | Tacho en 0, dos unidades terminadas asignadas. Faltante 0. El pedido sigue pendiente de confirmación. |
| PATCH `/orders/1/status` con `ready` | 200, versión 1. Inicio contó 2 pendientes, 1 listo y 0 en reparto. Operaciones contó 1 pendiente y 1 en reparto. Reparto quedó vacío. | 1 pendiente (#2), 1 listo (#1), 0 en reparto. Los dos perfiles pueden abrir #1 antes de despacharlo. |
| PATCH `/orders/1/status` con `dispatched` | 200, versión 2. Reparto recién entonces mostró #1. | Se consumen las 2 unidades. La tarjeta de reparto abre #1. |
| PATCH `/orders/1/status` con `delivered` | 200, versión 3, fecha efectiva. Inicio contó 1 entrega, pero el empleado abrió el pendiente #2. | Ambos perfiles abren sólo #1 desde la tarjeta semanal, incluso al recargar. El stock sigue en 0. |
| POST `/customers` y POST `/orders` como empleado | El alta del pedido devolvía 403 y faltaba el botón. | Cliente ficticio nuevo, pedido #3 con ítems #3 y #4. El administrador consultó el mismo ID. El servidor resolvió los importes. |
| PATCH `/orders/3/items/3/status` y `/orders/3/items/4/status` | El estado mínimo ocultaba salidas parciales en los filtros. | En v1, v2 y v3 el ítem #3 pasó por elaborado, en reparto y entregado. El #4 siguió en preparación. Tras cancelar #2 como admin, #4 avanzó en v4, v5 y v6. La lista semanal final contiene #1 y #3. |

## Causas y decisiones

- El plan hacía un JOIN obligatorio a presentaciones y descartaba las bases de compra. El tablero ahora separa el abastecimiento de la elaboración y el envasado. Sólo se planifica una fabricación si el catálogo la respalda. Se mantienen los saldos anteriores a la incorporación de tachos y se valida el tacho cuando hay un vínculo.
- La primera estimación FIFO se sobrescribía sólo en algunos campos de Pedidos. Ahora las reservas de líneas elaboradas tienen prioridad. El resto se asigna por fecha, pedido e ítem. Los litros históricos se calculan en mililitros. Al editar, la vista previa reemplaza la demanda anterior.
- El menú Reparto aplicaba sólo el filtro de despachados. Los contadores de Inicio y Operaciones usaban criterios diferentes. Ahora cada lista cuenta una vez cada pedido con al menos un ítem en esa etapa. Un pedido mixto puede pertenecer a varias listas. Los contadores no se suman. La entrega semanal se cuenta una vez al completar el pedido, de lunes a lunes en Córdoba.
- El empleado perdía el filtro de entregados y recibía historial de más. La API limita los pedidos a activos y entregas de la semana operativa. El administrador conserva el calendario histórico. Al recargar Galpón con una sesión administrativa guardada se abre Inicio.
- El alta estaba bloqueada por la vista, la lista de operaciones permitidas y la ruta. Se reutilizan la validación de entrada y la proyección del empleado. Precios, cuenta corriente, finanzas, cancelación, reapertura y solicitudes manuales siguen restringidos.
- Ambos roles confirman cada paso. Una transición general hacia adelante conserva las líneas adelantadas. El descuento ocurre al despachar. Las correcciones con reversión y las ediciones usan las diferencias físicas. Las versiones obsoletas devuelven 409 y repetir una clave de alta o avance válido no duplica el registro.

## Verificación

| Prueba | Resultado |
| --- | --- |
| Backend, Node con recolección antes de limpiar archivos temporales | 173 aprobadas, 0 fallidas |
| Frontend, `npm test` | 44 aprobadas, 0 fallidas |
| Build con `VITE_API_URL=/api` | Correcto. Vite advirtió sobre un bloque JavaScript mayor de 500 kB. |
| `verify-warehouse-orders.mjs` | Pedidos, historial, carga operativa, remito, tablet y móvil con datos simulados |
| `verify-warehouse-flow.mjs` | Dos sesiones en la aplicación con API y base temporal compartidas |

Para repetir las verificaciones de interfaz desde `frontend`, usar `node scripts/verify-warehouse-orders.mjs` y `node --expose-gc scripts/verify-warehouse-flow.mjs`. Requieren Playwright y Chromium. Se pueden indicar sus rutas con `PLAYWRIGHT_MODULE` y `KEYBOARD_BROWSER`. La segunda prueba crea su propia base, levanta Express en loopback y configura el proxy de Vite.

En Windows, el comando normal de backend tuvo bloqueos EBUSY al eliminar bases de prueba. La pasada completa usó `node --expose-gc --require <preload.cjs> --test --test-concurrency=2` desde `backend`. El archivo temporal de precarga ejecutó el siguiente código antes de delegar el borrado original, sin omitir fallos ni modificar las aserciones.

```js
const fs = require('node:fs/promises');
const remove = fs.rm;
fs.rm = async (...args) => {
  global.gc();
  await new Promise(resolve => setImmediate(resolve));
  return remove(...args);
};
require('node:module').syncBuiltinESMExports();
```

## Archivos

- Acceso y API en `backend/src` — `middleware/auth.middleware.js`, `routes/warehouse.routes.js`, `controllers/warehouse.controller.js`.
- Servicios en `backend/src/services` — `warehouse.service.js`, `warehouseEmployee.js`, `warehouseOrderLifecycle.js`, `warehouseOrderScope.js`, `warehouseProduction.js`, `warehouseProductionTasks.js` y `warehouseReporting.service.js`.
- Pruebas de integración en el mismo directorio — `functionalUpdate.integration.test.js`, `warehouseCatalog.integration.test.js`, `warehouseEmployee.integration.test.js`, `warehouseFlow.integration.test.js` y `warehouseOrders.integration.test.js`.
- Interfaz en `frontend/src/app` — `App.jsx`, `components/WarehouseOperationalHome.jsx`, `components/WarehouseOrdersView.jsx` y `components/WarehouseProductionBoard.jsx`.
- Filtros y verificaciones en `frontend` — `src/utils/warehouseOrderList.js`, `src/utils/warehouseOrderList.test.js`, `scripts/verify-warehouse-orders.mjs` y `scripts/verify-warehouse-flow.mjs`.
