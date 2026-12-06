# JPCFIX — Fase 3: consolidación operativa del Galpón

Fecha: 5 de diciembre de 2026. Implementación local en la rama de trabajo existente. No se hizo push, despliegue ni migración de la base de producción.

## Auditoría inicial

Ya existían la separación por unidad de negocio y roles, pedidos y estados individuales, reservas y movimientos de stock, catálogo de productos base y presentaciones, packs y unidades sueltas, elaboración/envasado, costos, precios, remitos y estadísticas. Se reutilizaron sus transacciones, movimientos, autorizaciones y documentos.

La planificación anterior no resolvía en un único flujo persistente la consolidación entre pedidos y presentaciones, las solicitudes manuales, sus avances parciales y el consumo compartido del granel. El inicio y los cálculos de pedidos no ofrecían una visión operativa común. El empleado tenía restricciones de ajustes físicos de etapas anteriores que esta fase cambia expresamente. Había que reforzar las asignaciones físicas al preparar pedidos, la protección de líneas entregadas y la continuidad semanal.

Faltaban tareas persistentes con estados independientes, historial, versiones, origen, solicitudes manuales asignables o exclusivas y una pantalla compartida de producción. Se implementaron sobre el catálogo y el ciclo de pedidos existentes.

## Inicio y navegación

El administrador ve primero pendientes, en reparto y entregados esta semana. El empleado también ve listos para reparto. Los pendientes y en reparto incluyen semanas anteriores; los entregados se cuentan por fecha efectiva de entrega, con semana lunes-domingo en Argentina. Los contadores se obtienen mediante agregaciones SQL, sin descargar todos los pedidos para contarlos.

Las tarjetas abren Pedidos con el filtro correspondiente. Debajo aparece el mismo tablero de producción que utiliza el apartado Producción, con elaboración y envasado separados, indicadores, tareas pendientes/en proceso, progreso, origen y pedidos asociados. El administrador dispone de Nueva producción y edición/cancelación de solicitudes manuales. Ambos perfiles tienen accesos a Pedidos, Producción, Stock y Reparto.

El empleado no tiene Estadísticas ni accesos financieros en inicio, menú lateral o navegación móvil. Se mantienen los remitos operativos sin precios y las protecciones de rutas existentes. Las vistas refrescan tras sus operaciones, al recuperar foco/visibilidad o mediante Actualizar. No se agregó polling ni infraestructura de tiempo real.

## Motor de planificación y reservas

El servicio de dominio `warehouseProductionTasks.js` concentra el cálculo reutilizado por inicio, producción, catálogo y pedidos:

- Unidades solicitadas = packs × unidades por pack + unidades sueltas.
- Envasado pendiente = máximo(0, unidades solicitadas − stock envasado físico asignable).
- Volumen necesario = envasado pendiente × capacidad de la presentación.
- Elaboración automática pendiente = máximo(0, volumen necesario − granel físico asignable − producción manual compatible asignada).

La última resta reduce trabajo automático duplicado; **no convierte producción planificada en stock físico**. Se exponen por separado cantidades físicas, reservadas, disponibles, pendientes y cobertura manual futura.

La asignación es determinista por antigüedad y respeta las reservas válidas de líneas ya elaboradas. Una ampliación de un pedido antiguo no puede apropiarse del stock de otro pedido ya preparado. El granel se comparte una sola vez entre todas las presentaciones de una misma base. Las tareas automáticas se consolidan por base para elaboración y por presentación para envasado; conservan los pedidos de origen.

Las mutaciones sincronizan las bases afectadas. Las lecturas del tablero construyen una instantánea común del conjunto activo para mantener la coherencia global; no se materializa un segundo inventario. Las consultas de presentaciones se agrupan, sin una consulta por línea. La reserva se calcula con los estados y asignaciones del ciclo de pedidos existente.

Los ajustes que dejarían stock por debajo de las asignaciones válidas se bloquean. El envasado tampoco puede utilizar el granel asignado a otras presentaciones. Se valida stock físico antes de marcar listo, incluso en productos y líquidos históricos.

## Solicitudes y ejecución

Una solicitud manual registra base, cantidad, fecha, observaciones y destino: asignable a pedidos o exclusiva para stock adicional. Crear o iniciar no modifica existencias. La solicitud asignable muestra su cobertura de pedidos; la exclusiva no reduce sus necesidades automáticas. Cancelar un pedido no cancela una solicitud manual independiente.

Las tareas tienen estados pendiente, en proceso, completada y cancelada. Guardan cantidad original, objetivo vigente, acumulado realizado, versión y eventos. La edición no puede bajar el objetivo por debajo de lo ya producido. La cancelación conserva cantidades, movimientos e historial.

Registrar elaboración incrementa únicamente el granel real. Registrar envasado consume el volumen real y aumenta las unidades físicas. Los avances parciales conservan lo restante; empezar una tarea no mueve stock. El exceso exige confirmación explícita y justificación, y se registra completo como existencia física.

Las operaciones utilizan la transacción de inventario existente, validan versión y clave de idempotencia, y auditan usuario, momento, cantidad y observaciones. Los reintentos no duplican movimientos. Las claves únicas de tarea activa evitan duplicación durante recálculos. Las tareas ejecutadas permanecen en el historial aunque se reduzca o cancele la demanda.

## Pedidos y permisos

El empleado puede preparar con stock físico asignado, pasar de elaborado a reparto y de reparto a entregado, tanto por línea como mediante el flujo general coherente. No requiere una nueva confirmación de Mario. Se conservan fecha y responsable de cada transición. Entregar no genera automáticamente un cobro ni permite repetir salidas de stock.

Las líneas entregadas quedan protegidas ante cambios ordinarios de cantidad, precio, estado y eliminación, aunque el resto del pedido siga abierto. Las correcciones administrativas conservan el mecanismo auditado de reapertura. Se mantiene la capacidad histórica del administrador de efectuar transiciones agrupadas autorizadas, sometida a las validaciones físicas y auditoría; el empleado debe respetar la secuencia operativa.

El empleado puede registrar producción, envasado, ingresos físicos, mermas y ajustes justificados, incluidos inventarios históricos. Los ajustes registran anterior, nuevo, diferencia, motivo, usuario y fecha. Las respuestas se proyectan en el backend: no contienen costos, precios, márgenes, valor de inventario ni totales comerciales. Las listas permitidas de campos rechazan intentos de enviar datos económicos, también dentro de líneas anidadas. La autorización reutiliza roles y unidad de negocio existentes.

No hay reinicio semanal de tareas, existencias, reservas o pedidos. Creación, producción, entrega y cobro conservan sus fechas independientes. No se modificó la política financiera del Local.

## Modelo y migración

Nueva migración no destructiva: `20261205_002_warehouse_production_tasks`, registrada en el ciclo de migraciones existente.

- `warehouse_production_tasks`: unidad, tipo, origen, base/presentación, cantidades, estado, asignabilidad, observaciones, fuentes, clave activa, idempotencia, versión y fechas.
- `warehouse_production_events`: tarea, usuario, operación, cantidad, motivo, fecha, instantáneas y datos de idempotencia.

Se añadieron índices por unidad/base/estado y tarea/evento. Los modelos Drizzle acompañan el esquema SQL.

El ensayo se ejecutó exclusivamente sobre una copia del respaldo privado: preservó los registros originales de 52 tablas; verificó 59 tablas finales, integridad, claves foráneas e idempotencia. El archivo de origen permaneció intacto. Resultado reproducible: `JPCFIX-FASE3-ENSAYO-MIGRACION.json`.

Comando usado desde `backend`:

```powershell
node scripts/rehearse-warehouse-update.mjs --source .backups/pre-fase2-20261205-cierre.db --copy .backups/ensayo-fase3-20261205.db --report ../docs/JPCFIX-FASE3-ENSAYO-MIGRACION.json
```

El respaldo contiene datos privados y permanece ignorado por Git. Para aplicar a producción corresponde respaldar la base vigente y usar el mecanismo normal de migraciones del proyecto; esta entrega no ejecutó ese paso.

## Archivos de esta fase

Archivos nuevos principales:

- `backend/src/db/warehouseProductionTasksMigration.js`
- `backend/src/services/warehouseProductionTasks.js`
- `backend/src/services/warehouseProductionTasks.integration.test.js`
- `backend/src/routes/warehouseProduction.routes.js`
- `frontend/src/app/components/WarehouseOperationalHome.jsx`
- `frontend/src/app/components/WarehouseProductionBoard.jsx`
- Este informe y el JSON del ensayo de migración.

Integraciones modificadas:

- Backend: `db/databaseLifecycle.js`, `db/schema.js`, `middleware/auth.middleware.js`, `controllers/warehouse.controller.js`, `routes/warehouse.routes.js`, `routes/warehouseCatalog.routes.js`.
- Servicios: `warehouse.service.js`, `warehouseCatalog.service.js`, `warehouseOrderLifecycle.js`, `warehouseEmployee.js`, `warehouseLiquids.service.js`.
- Frontend: `App.jsx`, `Sidebar.jsx`, `WarehouseViews.jsx`, `WarehouseOrdersView.jsx`, `WarehouseCatalogView.jsx`, `WarehouseCatalogForms.jsx`, `WarehouseEmployeeStockView.jsx`.
- Fixtures y expectativas de integración de catálogo, pedidos, empleados y opciones de stock; script aislado `catalog-ui-preview.mjs`.

El directorio de trabajo incluye cambios previos de otras fases; esta lista identifica las integraciones de fase 3 y no atribuye todos los cambios pendientes a esta fase.

## Verificación integral y resultados

La suite específica contiene diez pruebas que agrupan los escenarios A–M y controles adicionales:

- A/B/C: existencia suficiente, falta sólo envasado y ejemplo exacto de dos packs.
- D/E/M: avances parciales, preparación, reparto, entrega, reintento idempotente, ausencia de cobro automático y aislamiento del Local.
- F/G: FIFO entre pedidos y presentaciones; 20 L frente a 10 × 1 L + 5 × 5 L producen exactamente 15 L faltantes, sin doble asignación.
- H/I/J: cambios y cancelación de demanda, cobertura manual asignable/exclusiva y conservación de producción efectiva.
- K: reloj controlado de viernes a martes siguiente; tareas activas continuas y entrega contabilizada en la segunda semana.
- L: permisos de API, ausencia recursiva de campos económicos, ajustes físicos permitidos y peticiones manipuladas rechazadas.
- Concurrencia: dos avances sobre una misma versión, dos envasados compitiendo por granel, exceso con justificación y rollback por insuficiencia.
- Reservas y estados: aumento de un pedido antiguo respeta otro ya elaborado; líneas entregadas protegidas en pedidos parciales.

Ejemplo obligatorio verificado por API y navegador aislado: 2 packs × 8 = 16 unidades; stock inicial 4 unidades + 4 L. Se generan 12 unidades pendientes de envasado y 8 L de elaboración. El empleado envasa primero 4 unidades; quedan 8 por envasar y no se duplica la elaboración. Registra los 8 L, envasa las 8 restantes y prepara/despacha/entrega el pedido. La entrega aparece una vez en ambos perfiles y no crea cobro.

También se verificó visualmente una solicitud manual de 100 L: el empleado registró 60 L, conservando 40 L pendientes y el mismo progreso visible para el administrador. La navegación Reparto y los filtros de tarjetas se comprobaron en el navegador. En viewport de 390 × 844, el inicio del empleado no tuvo desbordamiento horizontal y mostró cinco accesos operativos, sin Estadísticas. Esta es una comprobación de navegador, no una prueba en dispositivo físico.

Resultados automatizados finales:

- Backend completo: **147 pruebas aprobadas, 0 fallidas**, mediante `node --test --test-reporter=tap`. Registro: `phase3-regression-tests.txt`.
- Suite específica de fase 3: **10 aprobadas, 0 fallidas**. Registro: `phase3-production-tests.txt`.
- Frontend: **23 aprobadas, 0 fallidas**. Registro: `phase3-frontend-tests.txt`.
- Compilación Vite correcta con `VITE_API_URL=http://localhost:3102/api`, URL del entorno aislado de comprobación. Registro: `phase3-frontend-build.txt`. La configuración exige proporcionar la URL real al compilar para publicación. Permanece la advertencia de tamaño de bundle superior a 500 kB; no impide compilar.
- `git diff --check`: correcto. Servidor temporal de comprobación cerrado.

En dos ejecuciones anteriores hubo fallos intermitentes de cierre de procesos de pruebas: uno en limpieza de gastos del Local y otro en integración de pedidos, después de informar sus casos individuales como aprobados y sin fallo de aserción. Ambos archivos pasaron por separado, y la repetición completa final pasó sin cambiar código para ocultar el problema. Se registra como incidencia intermitente del entorno de pruebas, sin atribuir una causa nativa no demostrada.

## Alcance y pendientes

No se inventaron existencias, costos ni precios. Las conciliaciones y datos pendientes de la fase 2 siguen documentados en `JPCFIX-FASE2-GALPON.md`; esta fase no los convierte en datos confirmados. La prueba visual usó una base temporal con datos de demostración, separada de la base real.

La implementación y la migración están preparadas y ensayadas localmente. Falta aplicar la actualización al entorno productivo mediante el proceso de publicación elegido por el responsable. No se realizó push, despliegue ni modificación de la base productiva.
