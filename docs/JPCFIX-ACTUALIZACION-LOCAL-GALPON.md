# JPCFIX — Actualización de Local y Galpón

Fecha: 04/12/2026. Cambios sobre la rama actual `main`, sin commits, pushes ni despliegues automáticos. Se conservaron React, Express, Turso/libSQL y Drizzle, sin agregar dependencias.

## Auditoría del funcionamiento anterior

- El catálogo tradicional es compartido; las existencias operativas se separan por `business_unit_products.business_unit_id`. Los líquidos del Galpón tienen catálogo, envases y movimientos propios. El stock de elaboración se administra por los servicios existentes.
- La preparación sólo calcula disponibilidad y faltantes FIFO; no reserva ni consume stock físico. El descuento se ejecutaba al despachar. Se conservó ese momento, extendiéndolo a cada producto.
- Los estados físicos del pedido admitían borrador, confirmado, preparación, despachado y cancelado. `ready_at` y `delivered_at` permitían representar elaborado y entregado. La columna histórica de preparación sólo aceptaba dos valores mediante un CHECK.
- El despacho podía generar un cargo de cuenta corriente. Se trasladó la emisión de cargos nuevos a la entrega completa. Los cargos históricos se detectan y compensan por diferencia, sin volver a emitirlos.
- Los cobros por pedido y los pagos de cuentas ya tenían registros separados, claves de idempotencia y desglose de medios. Se reutilizaron. Ninguna transición nueva genera cobros.
- JWT se valida contra el usuario vigente en base de datos. El empleado tiene una lista cerrada de rutas y proyecciones explícitas que excluyen información económica. Anteriormente podía crear pedidos; ahora esa operación es exclusiva del administrador.
- Los clientes de cuentas se separan por unidad y se relacionan por ID interno. El contacto general del Galpón agrega domicilio mediante `warehouse_customer_details`.
- Estadísticas ya admitía día, semana, mes y todo, pero predeterminaba el día y valorizaba pedidos por creación. Ahora predetermina semana y valoriza ventas por entrega.

## Funcionalidades implementadas

### Mario

Cuarta pestaña de Estadísticas del Local. La migración resuelve la cuenta `admin@mrtotal.com`, indicada por el usuario, y guarda su ID en `app_settings.mario_owner_id`. La autorización exige ese ID, rol administrador vigente y unidad Local; no depende del nombre visible ni de un dato enviado por el frontend. Si la cuenta no existe al migrar, el acceso queda cerrado.

La capacidad se consulta en `GET /api/mario/access`. Consultar o modificar gastos exige la misma comprobación en backend. La clave del propietario no tiene un endpoint de edición general.

Permite crear, editar, eliminar con confirmación, seleccionar fechas anteriores, filtrar medio y ordenar cronológicamente. Registra motivo, centavos, medio, fecha/hora Córdoba, propietario, fechas de creación/actualización, versión y clave de operación. Los totales de hoy, semana y mes y el desglose del período se calculan en SQL. La semana comienza el lunes; el final es exclusivo a las 00:00 del lunes siguiente. La eliminación es lógica.

Los gastos privados únicamente escriben `mario_expenses`. No se vinculan con caja, cuentas, pedidos, estadísticas comerciales ni inventario. Las pruebas comparan las tablas comerciales antes y después de crear, editar y eliminar gastos.

### Clientes y cuentas corrientes

El alta rápida de cuentas del Local y Galpón exige sólo nombre. Teléfono, documento y deuda inicial son opcionales. Los documentos existentes se conservan. La ausencia de documento se representa como cadena vacía, compatible con la columna histórica NOT NULL; un índice único parcial excluye esos valores vacíos.

La edición de cuenta cambia nombre, apellido, teléfono y documento sobre el mismo ID. No inserta clientes ni escribe cargos, pagos, compras o saldos. El formulario general del Galpón se distingue del alta rápida: exige nombre, teléfono como texto y domicilio. Su edición actualiza el contacto existente. Los pedidos nuevos guardan una dirección de entrega propia, que no cambia al editar el cliente.

### Pedidos y permisos

Estados operativos centralizados: `preparing` (cargado), `ready` (elaborado), `dispatched` (en reparto), `delivered` (entregado). Se conserva la representación física histórica de la cabecera para evitar reconstruir tablas y romper relaciones. Borrador y cancelado permanecen como situaciones administrativas existentes.

Cada producto activo tiene estado propio. La cabecera refleja el menor avance. La acción sobre el estado general actualiza todos los productos; la interfaz confirma la operación. Se muestra el progreso de elaboración. Agregar un producto lo inicia cargado y puede hacer retroceder la cabecera, con advertencia al guardar.

Administrador y empleado pueden editar productos y cantidades de pedidos abiertos, incluidos pedidos elaborados o en reparto. Los IDs de las líneas existentes se conservan y las eliminaciones son lógicas. El empleado no puede crear pedidos nuevos, asignar condiciones financieras ni enviar precios. Para sus cambios se conservan los precios históricos de líneas existentes y se usan precios del catálogo para altas. Las respuestas se filtran por listas explícitas de campos.

Todo cambio sensible exige `expectedVersion`. Dos escrituras con la misma versión producen una operación válida y un conflicto 409. Un reintento con una versión vencida no repite movimientos. Repetir un estado ya aplicado con la versión vigente devuelve la situación existente sin consumir stock.

El pedido completamente entregado bloquea su edición ordinaria. `POST /api/warehouse/orders/:id/reopen`, sólo para administrador, exige versión y motivo. Devuelve el stock, compensa los cargos del pedido y conserva los cobros recibidos. La reapertura y una eventual nueva entrega quedan auditadas; no se eliminan movimientos ejecutados.

### Stock y auditoría

El consumo de una línea es su cantidad cuando está en reparto o entregada; antes de ello es cero. Cada operación calcula consumo nuevo menos consumo anterior. Un incremento descuenta sólo la diferencia; una disminución o eliminación devuelve sólo lo correspondiente. Las devoluciones se procesan antes de los consumos dentro de la misma transacción.

En líquidos se mantienen mililitros enteros como precisión de stock y hasta tres decimales en litros. Para salidas se exige selección explícita de envases del Galpón. Los incrementos de una línea en reparto solicitan envases sólo para los litros adicionales. Las devoluciones vuelven a granel, siguiendo la lógica existente; no reconstruyen envases que pueden haber cambiado.

Se reutilizan `adjustInventoryInTransaction`, `dispatchLiquid` y la cola transaccional del Galpón. Las claves de movimientos incluyen pedido, versión, producto del pedido y dirección. Si falla una asignación o falta stock, se revierte toda la operación, incluyendo estados, importes y auditoría. Los productos ya despachados no siguen sumando faltantes de producción aunque otros productos del pedido estén cargados.

`warehouse_order_audit` registra creación, edición, estados y reapertura con responsable, fecha/hora y snapshots anterior/posterior. Esos snapshots contienen IDs de productos, cantidades, estados y motivo de corrección; el ID del actor también queda dentro del snapshot aunque posteriormente se elimine su cuenta.

### Gestión semanal y contabilidad

Inicio muestra entregas de la semana actual y el rango correspondiente. Pedidos ofrece semana actual, navegación entre semanas, historial completo y pedidos activos de cualquier semana. El cambio de fecha no reinicia pedidos, deuda ni stock. El empleado conserva además su vista de preparación pendiente por antigüedad.

Estadísticas predetermina semana y permite anterior, siguiente, fecha concreta y volver a la actual. Mantiene día, mes y todo. Usa `America/Argentina/Cordoba`, lunes 00:00 hasta el siguiente lunes 00:00 exclusivo.

- Pedidos cargados: fecha de creación.
- Elaborados y en reparto: fechas operativas de la cabecera.
- Ventas entregadas: fecha de entrega completa.
- Pendientes anteriores: pedidos abiertos creados antes del período.
- Ingresos: pagos efectivamente registrados, incluyendo devoluciones con su signo y fecha propios.
- Gastos: sólo pagos efectuados, por fecha efectiva de pago. Pendientes se muestran informativamente.
- Balance: ingresos cobrados menos gastos pagados. Entregar a cuenta corriente genera deuda, sin simular efectivo.

El detalle diario incluye pedidos creados o entregados ese día, para localizar entregas de pedidos cargados en semanas anteriores. Se retiró el polling de 15 y 30 segundos de las pantallas modificadas; se conservan actualización manual, al volver al foco y tras mutaciones. Las agregaciones financieras permanecen en backend.

## Migración y cambios de base

Nueva migración `20261204_001_functional_update`, en `backend/src/db/functionalUpdateMigration.js`, integrada al registro transaccional existente de `databaseLifecycle.js`.

- Crea `mario_expenses` y su índice por propietario/fecha.
- Crea `warehouse_order_audit` y su índice por pedido.
- Agrega `warehouse_order_items.operational_status` con los cuatro estados y `removed_at` para conservar líneas eliminadas.
- Conserva `preparation_status` y su CHECK histórico; inicializa el nuevo estado a partir de la preparación y entrega/despacho existentes.
- Agrega `warehouse_orders.delivery_address`, copiando únicamente el domicilio actualmente disponible; no inventa domicilios anteriores.
- Agrega índices por unidad y fechas de elaboración, despacho y entrega.
- Sustituye los índices nombrados de documento por unicidad parcial por unidad, preservando documentos y relaciones.
- Vincula el ID administrador de Mario sin modificar usuarios ni contraseñas.

No reconstruye tablas, elimina filas ni cambia importes o movimientos históricos. El ejecutor registra la migración y permite reejecutar `db:migrate` sin repetirla. Se probó la migración sobre una base temporal con registros históricos.

## Archivos nuevos

- `backend/src/db/functionalUpdateMigration.js`
- `backend/src/routes/mario.routes.js`
- `backend/src/services/accountingPeriod.js`
- `backend/src/services/mario.service.js`
- `backend/src/services/warehouseOrderLifecycle.js`
- `backend/src/services/functionalUpdate.integration.test.js`
- `frontend/src/app/components/CustomerEditModal.jsx`
- `frontend/src/app/components/MarioExpensesPanel.jsx`
- Este informe y `backend-test-results.txt`, registro de la ejecución completa de pruebas.

## Archivos modificados

Backend:

- `src/controllers/customer.controller.js`, `src/controllers/warehouse.controller.js`.
- `src/db/schema.js`, `src/db/databaseLifecycle.js`, `src/db/timeUtils.js`, `src/db/businessUnits.migration.test.js`.
- `src/index.js`, `src/middleware/auth.middleware.js`, `src/routes/customer.routes.js`, `src/routes/warehouse.routes.js`.
- `src/services/customer.service.js`, `src/services/warehouse.service.js`, `src/services/warehouseActivity.service.js`, `src/services/warehouseEmployee.js`, `src/services/warehouseLiquids.service.js`, `src/services/warehouseProduction.js`.
- Pruebas `businessUnits.integration.test.js`, `warehouseActivity.integration.test.js`, `warehouseEmployee.integration.test.js`, `warehouseOrders.integration.test.js`.

Frontend:

- `src/app/components/CuentasCorrientesView.jsx`, `CustomerPickerModal.jsx`, `EstadisticasView.jsx`, `WarehouseActivityView.jsx`, `WarehouseOrdersView.jsx`, `WarehouseViews.jsx`.
- `src/app/hooks/useWarehouseOperations.js`.

## Pruebas ejecutadas y resultados

### Backend

`npm test`: **121 pruebas, 121 aprobadas, 0 fallidas**. Bases SQLite temporales, sin usar credenciales de producción. Incluye suites existentes y nuevas verificaciones de permisos por API, aislamiento de Mario, semana/mes/medianoche Córdoba, clientes sin documento, edición con cargos y pagos históricos en ambos módulos, domicilios de entrega, cantidades decimales, ajustes y devolución de stock, rollback por faltantes, repetición de estados, concurrencia, cargos al entregar y acceso económico del empleado. Incluye pedido de lunes a viernes y pedido entregado en la semana siguiente.

La prueba de migración verifica además que Mario se vincula al ID del correo indicado y no a otro administrador con el mismo nombre. Las pruebas anteriores que exigían creación de pedidos por empleados o preparación masiva prohibida se adaptaron al nuevo contrato, conservando sus verificaciones de aislamiento, stock y seguridad.

### Frontend

`npm test`: **23 pruebas, 23 aprobadas, 0 fallidas**.

`npm run build`, con `VITE_API_URL` temporal hacia localhost: **compilación correcta**. La primera ejecución sin esa variable se detuvo por la validación existente de Vite; no se alteraron los archivos `.env`.

### Prueba funcional en navegador

Se sirvió el frontend compilado y las rutas reales contra otra base temporal en el puerto 3101. Se verificó inicio de sesión, pestaña Mario, registro de gasto y actualización visible de totales, creación de cuenta sólo con nombre, semana predeterminada y rango 30/11/2026–06/12/2026, creación administrativa de pedido, aumento de cantidades y agregado de producto, persistencia del detalle, inicio del empleado, ausencia de botón de nuevo pedido y campos económicos, y cambio individual de estado con progreso 1 de 2 elaborados. Se inspeccionó visualmente el detalle. El servidor de prueba se detuvo y su archivo auxiliar se retiró.

## Ejecución y revisión previa a producción

La migración utiliza el mecanismo manual ya existente del proyecto; no requiere generar una segunda migración con Drizzle Kit. El backend también ejecuta `initializeDatabase()` al iniciar, como lo hacía antes: revisar y respaldar la base de destino antes de arrancar esta versión contra ella.

Desde `backend`, con las variables apuntando a una copia revisada de la base:

```powershell
npm run db:migrate
npm run db:check
npm test
npm run dev
```

Desde `frontend`:

```powershell
npm test
npm run dev
# Para verificar compilación local sin modificar .env:
$env:VITE_API_URL = 'http://localhost:3001/api'
npm run build
```

Para un despliegue posterior, usar la URL real y revisada del backend; localhost sólo se utilizó en las verificaciones. Confirmar antes que `admin@mrtotal.com` existe y tiene rol administrador, y después que `app_settings.mario_owner_id` corresponde a su ID. Si la cuenta no estaba presente al migrar, la sección permanece cerrada: se requiere una vinculación administrativa revisada en base de datos, no cambiar el nombre visible.

## Límites y consideraciones pendientes

- No se efectuó un despliegue ni una validación sobre datos de producción. La revisión del respaldo, la base destino y el correo de Mario corresponde a la puesta en servicio.
- El build advierte un chunk JavaScript de aproximadamente 718 kB sin comprimir. No bloquea la compilación; se conservó el empaquetado del proyecto sin introducir dependencias ni una reestructuración ajena al alcance.
- La comprobación visual se hizo en navegador, no en un teléfono físico. Se reutilizaron los componentes adaptables y las vistas móviles existentes.
- Los domicilios históricos que nunca se guardaron no pueden reconstruirse; la migración toma el domicilio disponible y los pedidos nuevos lo conservan como snapshot.
- Reabrir una entrega modifica su estado actual y la venta por fecha de entrega hasta una nueva entrega. La fecha anterior y los ajustes quedan en auditoría; los cobros permanecen. No representa una devolución automática de dinero ni crea asignaciones históricas de pagos por pedido que el sistema no tenía.
- Se mantiene el significado de pagos de cuentas por cliente y cobros por pedido existente; no se atribuyen cobros históricos a pedidos mediante suposiciones.

Desarrollado bajo los requerimientos funcionales de JPCFIX.
