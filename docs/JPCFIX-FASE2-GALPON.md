# JPCFIX — Fase 2 del Galpón

Actualizado el 05/12/2026. Continuación de `JPCFIX-ACTUALIZACION-LOCAL-GALPON.md` sobre la rama de desarrollo existente. Implementación y validación local; sin push ni despliegue. La base configurada se consultó exclusivamente en lectura y no recibió migraciones ni importaciones.

## Resultado implementado

- Catálogo exclusivo del Galpón, con productos base, variedades y presentaciones relacionadas. Códigos repetidos y vacíos admitidos; identidad por ID interno.
- Pestañas de productos envasados, granel, insumos y movimientos. Búsqueda, filtros, categorías desplegables, paginación, mínimos, equivalencias y auditoría.
- Elaboración, ingresos, envasado de varias presentaciones, merma y ajustes con versiones e idempotencia. Control opcional de unidades de insumos.
- Envases e insumos centralizados, composición de costos, recargo sobre costo, precios por unidades y bultos y aplicación explícita de precios sugeridos.
- Integración con pedidos, faltantes agrupados, estados individuales, ajustes de stock por diferencia y snapshots comerciales históricos.
- Remitos A4 con encabezado compartido con el Local, vista previa e impresión, bultos y unidades sueltas y versiones persistidas.
- Estadísticas de rentabilidad, finanzas e historial exclusivamente del Galpón; conserva gestión semanal y aislamiento de Mario.
- Referencia de 54 presentaciones transcritas de las fotografías, accesible al administrador desde “Conciliar / importar catálogo”. Vista previa con coincidencias, advertencias y resolución por fila.

## Fotografías y conciliación

Fuente estable: `jpcfix-fotos-envasados-20261204`. Las filas tienen claves por página y posición; el código de barras no se usa como identidad. Los cinco componentes económicos de la imagen ilustrativa no se copiaron como costos reales.

Se identificaron **54 presentaciones en 19 categorías**: 34 en la primera fotografía y 20 en la segunda. Las variedades se conservan aunque compartan precios o códigos. Los nombres de detergentes y jabones incorporan el contexto del encabezado de la foto para distinguirlos.

La consulta de lectura del 05/12/2026 encontró 1.178 productos tradicionales del Galpón y 63 líquidos históricos. El nuevo catálogo aún no estaba creado en esa base. La conciliación identifica 33 filas nuevas, 19 filas con posibles coincidencias y dos filas adicionales que exigen revisar capacidad. **38 filas tienen alguna coincidencia o advertencia**; las categorías se superponen y no deben sumarse.

El informe completo, con cada referencia y sus coincidencias, está en `JPCFIX-FASE2-CONCILIACION-FOTOS.json`. El archivo anterior `JPCFIX-FASE2-CONCILIACION.json` conserva la auditoría previa a recibir las imágenes.

### Referencias que requieren revisión

- **11 códigos faltantes:** cinco suavizantes de 1 L, dos bases K-Otrina y cuatro geles. Se conservan vacíos.
- **Tres precios en cero:** Creolina 500 ml, Gel Total 470 ml y Gel Total 250 ml. La referencia conserva cero; el precio operativo queda pendiente y no permite venta gratuita.
- **7797410001200 repetido:** desodorante Flores de Algodón y Brisa de Mar de 900 ml.
- **7797999000502 repetido:** las cinco variedades de suavizante de 5 L.
- **7797391105195 repetido:** cloro de 5 y 10 L.
- **Gel Master 250 ml:** 30 unidades por pack, precio unitario $1.472,80 y pack $35.347,20. El cálculo unitario da $44.184,00. Se conservan ambos importes y se muestra advertencia.
- **Bases K-Otrina:** el encabezado dice “BASE 1/2 EN 5 LTS.”. La transcripción propone 0,5 L y exige resolución explícita antes de importarlas. No configura dilución ni rendimiento. Se pueden omitir y cargar posteriormente cuando se confirme la capacidad.
- **Conflictos con el histórico:** el código de K-Otrina Cucaracha 900 ml coincide con un registro llamado Mata Alacrán Total; el de cloro 5 L coincide con un registro histórico de 10 L. Son candidatos por código, no equivalencias confirmadas. No se fusionan ni sobrescriben.

**Importación en la base en uso: 0 productos.** Se validó importar las 54 referencias en una base temporal, con aceptación simulada de las filas que requieren revisión, y repetir sin duplicación. En navegador se importaron 52 en otra base temporal, omitiendo las dos bases ambiguas.

Como la foto sólo acredita comercialización envasada, las referencias empiezan en modo adquirido envasado. No se deduce una fórmula de fabricación, un envase ni una distribución física. El administrador puede configurar elaboración a granel en el producto base cuando corresponda. Todos los saldos nuevos comienzan en cero y los costos permanecen pendientes hasta registrar datos reales; el stock histórico no se redistribuye.

## Arquitectura y migración

La migración `20261204_002_warehouse_catalog`, registrada en `databaseLifecycle.js`, agrega:

- `warehouse_bases`: identidad, variedad, unidad, modo, granel, mínimos, costo de materia prima y versión.
- `warehouse_presentations`: capacidad, bulto, unidades envasadas, composición, precios, referencia original y versión.
- `warehouse_supplies`: modelos de envases, tapas, etiquetas, envoltorios y otros insumos, con costo y stock opcional.
- `warehouse_catalog_operations` y `warehouse_catalog_audit`: movimientos y cambios de configuración con responsable y snapshots.
- `warehouse_catalog_imports`: claves estables de origen para importación idempotente.
- `warehouse_remits`: snapshot único por pedido y versión.
- Campos adicionales en `warehouse_order_items` para presentación, código, capacidad, bulto, categoría, costo pendiente y regla de precio históricos, e índices de consulta.

La migración es aditiva: no reconstruye ni elimina tablas históricas. Identifica costos históricos ausentes mediante el campo nuevo `cost_pending`. Se conserva la migración de la primera fase y el ejecutor transaccional existente. Las tablas comerciales nuevas están dedicadas al Galpón; las rutas exigen la unidad WAREHOUSE y las consultas de pedidos, cuentas, ingresos y gastos mantienen su filtro de unidad.

## Inventario, envasado y pedidos

Los líquidos se almacenan en mililitros enteros; las presentaciones e insumos físicos, en unidades enteras. El stock físico informativo es granel más unidades envasadas multiplicadas por capacidad. Para vender una presentación sólo cuenta su stock envasado.

El envasado descuenta granel e incrementa las presentaciones seleccionadas en la misma transacción. Si se controla stock de un insumo, también descuenta sus unidades. Un faltante o versión vencida revierte toda la operación. No genera venta, cobro ni gasto ficticio. Se pueden registrar mermas justificadas.

Los pedidos convierten bultos y unidades en cantidad total y conservan el tamaño de bulto histórico. Los faltantes se calculan con asignación FIFO de disponibilidad entre pedidos; no hay una reserva física adicional materializada. Los requerimientos de envasado y elaboración se agrupan sin reutilizar stock. Marcar elaborado no vuelve a envasar.

El descuento comercial sigue ocurriendo al pasar a reparto. Los cambios posteriores calculan la diferencia respecto del consumo anterior. La entrega completa registra la venta y, si corresponde, el cargo a cuenta. Los cobros siguen siendo operaciones financieras separadas. Se conservan la protección de pedidos entregados y la reapertura administrativa auditada de la primera fase.

## Costos y precios

La composición incluye materia prima, envase, etiqueta, envoltorio y mano de obra; admite tapa separada cuando corresponde. Los costos desconocidos permanecen nulos. El costo de materia prima puede calcularse por volumen o establecerse específicamente; un costo de lote se divide por su rendimiento real. El envoltorio puede distribuirse por las unidades del pack.

Una asociación centralizada usa el costo vigente del insumo. Cambiar ese costo actualiza el costo calculado de las presentaciones vinculadas; exige una vista previa de impacto. No modifica stock, pedidos ya guardados ni precios de venta automáticamente.

Se conserva el criterio del Local: `rentabilidad = (venta - costo) / costo × 100`, es decir recargo sobre costo. El sugerido parte de `costo × (1 + recargo/100)` y redondea hacia arriba a decenas de pesos, como el Local. Los importes se calculan en centavos. La aplicación de sugeridos requiere una acción explícita y control de versión. Cada nivel expresa mínimo y precio por unidades o bultos; los mínimos duplicados se rechazan.

Los pedidos guardan costo, precio, presentación y regla aplicada. Cambiar los costos actuales no recalcula ventas anteriores. Si falta algún costo histórico, rentabilidad informa pendiente en lugar de asumir costo cero.

## Remitos y estadísticas

`A4BusinessHeader`, `A4PageStyle` y las reglas A4 de `index.css` comparten encabezado, márgenes, tipografía y estilos entre Local, Galpón y vista previa. El Galpón mantiene su propio snapshot de remito, código, cantidades, bultos, sueltas y domicilio del pedido. Reimprimir reutiliza el documento de esa versión y no descuenta stock ni genera cobros. El empleado recibe una proyección sin precios; el administrador puede elegir impresión con o sin precios. Se utiliza la impresión del navegador, incluida su opción de guardar como PDF.

Rentabilidad usa entregas completas y costos históricos; muestra productos, categorías, unidades, litros, ventas y ganancia. Finanzas usa cobros efectivos y gastos pagados, y muestra los pendientes separadamente. El historial comercial filtra por fecha, tipo y usuario; los movimientos de inventario tienen su propio historial. Los períodos usan Córdoba y semana de lunes a lunes con final exclusivo. Mario permanece sólo en el Local.

## Permisos

El administrador configura catálogo, costos, precios, importaciones, ajustes, estadísticas y pedidos. El empleado consulta stock, registra elaboración y envasado, opera pedidos existentes e imprime remitos sin información económica. No crea pedidos nuevos ni configura costos, precios, importaciones o ajustes administrativos.

El backend aplica lista cerrada de rutas, rol vigente y proyecciones explícitas para empleado. Las referencias fotográficas, costos, precios, advertencias comerciales y rentabilidad no se envían en su catálogo operativo. La interfaz oculta las mismas acciones.

## Verificación real

- `backend/npm test`: **137 pruebas aprobadas, 0 fallidas**, sobre bases temporales. Incluye regresiones, aislamiento del Local, migración aditiva e idempotente, conservación de 168 L físicos al envasar, envasado múltiple, merma, insumos, rollback, versiones, costos históricos, permisos, remitos de 100 líneas, importación de las 54 referencias y reintento sin duplicación.
- `frontend/npm test`: **23 pruebas aprobadas, 0 fallidas**.
- `frontend/npm run build`: correcto con `VITE_API_URL` temporal apuntando a localhost, sin editar `.env`. Advierte un chunk JS de unos 768 kB sin comprimir.
- `git diff --check`: sin errores de espacios.
- Respaldo: prueba automática de copia consistente, referencias, índices y secuencia AUTOINCREMENT, sin modificar el origen ni sobrescribir un respaldo existente.
- Navegador de esta continuación: servidor aislado en 127.0.0.1:3102; administrador, referencia precargada, 54 filas, duplicados, precios pendientes, advertencia de pack y omisión de las dos bases K-Otrina. Se importaron 52 referencias, se verificó la lista y la representación monetaria. El servidor temporal fue detenido.
- En la sesión anterior se verificaron también envasado, impacto de costo de envase, pedido de presentación y vista previa A4, según el registro de esa sesión. Se completó posteriormente la verificación de PDFs multipágina y la regresión del formato del Local, descritas en el cierre siguiente. No se ejecutó impresión física ni se probó un teléfono real.

Los logs actuales están en `phase2-all-tests.txt` y `phase2-frontend-tests.txt`. `phase2-test-results.txt` y `backend-test-results.txt` son registros históricos de ejecuciones anteriores.

## Puesta en servicio y recuperación

No arrancar esta versión contra producción antes de revisar y respaldar el destino: el backend aplica `initializeDatabase()` al iniciar. El requerimiento original exige revisión previa de migraciones sobre producción. No se ejecutó esa puesta en servicio.

1. Desde `backend`, con las variables del destino revisado, ejecutar `node scripts/backup-database.mjs --out .backups/pre-fase2.db`. El archivo no debe existir previamente. Custodiar el respaldo fuera del repositorio.
2. Verificar la copia y ensayar sobre ella con `TURSO_DATABASE_URL` apuntando al archivo local y sin token remoto. Ejecutar `npm run db:migrate` y `npm run db:check`, y comprobar que las migraciones repetidas no duplican datos.
3. Para repetir la conciliación de sólo lectura: `node scripts/warehouse-catalog-preflight.mjs --out ../docs/conciliacion-revisada.json`, usando una ruta de salida nueva.
4. Tras revisar la migración y elegir el destino, ejecutar la migración mediante el mecanismo existente. No usar reset ni seed para actualizar datos históricos.
5. En Galpón → Stock e insumos → Conciliar / importar catálogo, generar vista previa. Revisar candidatos por código, omitir o crear registros independientes según la revisión. Confirmar capacidad de las bases K-Otrina o dejarlas omitidas. El importador no fusiona ni transfiere stock histórico.
6. Configurar modelo de envase, composición, modalidad de elaboración, precios pendientes y saldos iniciales mediante movimientos auditados con cantidades reales.
7. Verificar acceso de empleado, pedido con bultos, envasado, entrega, cobro y remito con una cuenta de prueba en el entorno de ensayo.

Recuperación: detener las escrituras y conservar la base fallida para diagnóstico. Abrir el respaldo como otra base y comprobar `PRAGMA integrity_check` y `PRAGMA foreign_key_check`; para un destino remoto, restaurar en una instancia nueva mediante las herramientas oficiales del proveedor y cambiar el destino sólo después de validar conteos y relaciones. No importar una copia por encima de una base activa ni borrar la base vigente como parte automática de este procedimiento. No se probó una restauración remota de Turso; la prueba disponible verifica restauración local.

## Pendientes de datos y límites

La integración está implementada y validada localmente. Quedan por resolver los datos reales: coincidencias de catálogo, dos capacidades ambiguas, códigos ausentes/repetidos, precio inconsistente, costos, envases y distribución inicial de stock. La revisión de esos datos no se sustituye con inferencias del nombre. No se migró ni importó producción, ni se hizo commit o push.


## Cierre de pendientes funcionales y verificación adicional (05/12/2026)

- Se unificó el panel de faltantes para Inicio y Pedidos, incluido el inicio del empleado. El acceso ya existía en Pedidos; se amplió a Inicio y se eliminaron sus implementaciones duplicadas.
- El panel ofrece envasar, elaborar el faltante de granel o registrar ingreso de productos adquiridos, respetando el rol. Precarga la cantidad requerida y utiliza los mismos servicios transaccionales del catálogo.
- La asignación informativa del granel entre presentaciones respeta el pedido más antiguo. Si se necesitan 35 L en bidones y 20 L en botellas, con 40 L físicos asigna 35 y 5, e informa 15 L por elaborar. No muestra 40 L como asignados a cada presentación.
- Cada nivel de precio tiene un control activo/inactivo. Desactivarlo conserva su configuración y lo excluye de la cotización. Se verificó guardar y volver a abrir el formulario con el estado inactivo.
- Aplicar precios sugeridos consulta las presentaciones seleccionadas y devuelve sus vistas actualizadas; el frontend reemplaza esas filas sin descargar de nuevo todo el catálogo.
- La navegación de rentabilidad avanza un día, una semana o un mes según el período seleccionado; en Todo los botones de desplazamiento quedan deshabilitados.
- Se comprobó el envasado desde Inicio con una base temporal: 150 L iniciales, diez bidones de 5 L, 100 L finales a granel y 50 L envasados. El faltante desaparece y el total físico permanece en 150 L.

### Compatibilidad detectada con la base existente

El ensayo del respaldo detectó que la base configurada ya tenía registrada la primera fase, pero su versión temprana no había creado `operational_status`. La migración nueva `20261205_001_warehouse_operational_status` completa esa columna sólo cuando falta, inicializa los estados desde preparación/despacho/entrega y no reejecuta la primera migración. Si la columna ya existe, conserva sus estados actuales. La prueba específica verifica ambos casos y la conservación de cantidades y precios.

Se creó un respaldo consistente en `backend/.backups/pre-fase2-20261205-cierre.db`, directorio privado excluido de Git. Se ensayó sobre otra copia: `backend/.backups/ensayo-fase2-20261205-compatible.db`. El primer intento fallido permanece como copia de diagnóstico; no se modificó el origen para corregirlo.

El ensayo final conserva todos los valores de las 52 tablas previas (salvo altas permitidas de configuración y registro de migraciones, preservando sus filas originales), valida 57 tablas de esquema, pasa integridad y claves foráneas y permite ejecutar nuevamente la inicialización sin repetir migraciones. Evidencia: `JPCFIX-FASE2-ENSAYO-MIGRACION.json`. Se puede repetir en una nueva ruta con:

    cd backend
    node scripts/rehearse-warehouse-update.mjs --source .backups/pre-fase2-20261205-cierre.db --copy .backups/ensayo-nuevo.db --report ../docs/ensayo-nuevo.json

Sobre la copia compatible se importaron 33 referencias clasificadas como nuevas y se omitieron las 19 con coincidencias y las dos bases ambiguas. El reintento importó cero y permanecieron intactas 55 tablas ajenas a la importación. Evidencia: `JPCFIX-FASE2-ENSAYO-CATALOGO.json`. La base en uso no recibió migraciones ni importaciones.

### PDFs y regresión de impresión

El verificador `frontend/scripts/verify-warehouse-print.mjs` renderiza los componentes reales sin base ni credenciales. Pasaron seis escenarios: Local y Galpón, 1 y 100 líneas, y Galpón con/sin precios. Se compararon ancho de encabezado, altura, tipografía y ancho de documento; no hubo desbordamientos horizontales. La vista previa comparte las mismas dimensiones y fuente.

Los PDFs del Galpón de 100 líneas tienen cinco páginas. Se extrajo su contenido y se verificó cada marcador de línea exactamente una vez, A4 en todas las páginas, encabezados de tabla repetidos y ausencia de importes en la versión operativa. Se renderizaron e inspeccionaron visualmente las páginas primera y última: códigos, cantidades, importes, total y firma completos. La salida del Local de 100 líneas tiene cuatro páginas. Las diferencias de longitud se deben a las columnas y contenido propios de cada documento.

También pasó el verificador previo `frontend/scripts/verify-print.mjs`: nueve escenarios de ticket térmico y A4 del Local, con dos copias por escenario. No se alteró el driver ni se envió papel a una impresora.

Los PDFs, PNGs y resultados JSON de control se encuentran en la carpeta de artefactos local de este chat, subcarpetas `verificacion-galpon` y `verificacion-local`. El frontend compila correctamente. El resultado final de regresiones es 137 pruebas backend y 23 frontend aprobadas, sin fallos.

### Datos que requieren decisión administrativa

La programación y las verificaciones anteriores no confirman cantidades físicas ni costos reales. Siguen pendientes las 19 coincidencias del catálogo y la capacidad de las dos bases K-Otrina, además de los costos, modelos de envase y existencias que no están documentados en las fotos. Se conservan los códigos faltantes/repetidos y las referencias de precio inconsistentes con advertencias. El mecanismo permite omitir esas filas o crear registros independientes tras revisión, sin inventar una distribución histórica de stock. Las fotos tampoco acreditan el modo de elaboración de cada base; queda configurado explícitamente por administración.

No se hizo push, despliegue ni migración sobre producción. El respaldo y los ensayos privados hacen revisable la actualización antes de la puesta en servicio solicitada en el prompt.

## Archivos de esta actualización acumulada

Incluye ambas fases presentes en el árbol de trabajo.

### Modificados

- `backend/src/controllers/customer.controller.js`
- `backend/src/controllers/warehouse.controller.js`
- `backend/src/db/businessUnits.migration.test.js`
- `backend/src/db/databaseLifecycle.js`
- `backend/src/db/schema.js`
- `backend/src/db/timeUtils.js`
- `backend/src/index.js`
- `backend/src/middleware/auth.middleware.js`
- `backend/src/routes/customer.routes.js`
- `backend/src/routes/warehouse.routes.js`
- `backend/src/services/businessUnits.integration.test.js`
- `backend/src/services/customer.service.js`
- `backend/src/services/warehouse.service.js`
- `backend/src/services/warehouseActivity.integration.test.js`
- `backend/src/services/warehouseActivity.service.js`
- `backend/src/services/warehouseEmployee.integration.test.js`
- `backend/src/services/warehouseEmployee.js`
- `backend/src/services/warehouseLiquids.service.js`
- `backend/src/services/warehouseOrders.integration.test.js`
- `backend/src/services/warehouseProduction.js`
- `backend/src/services/warehouseProduction.test.js`
- `frontend/src/app/App.jsx`
- `frontend/src/app/components/A4SaleDocument.jsx`
- `frontend/src/app/components/CuentasCorrientesView.jsx`
- `frontend/src/app/components/CustomerPickerModal.jsx`
- `frontend/src/app/components/EstadisticasView.jsx`
- `frontend/src/app/components/WarehouseActivityView.jsx`
- `frontend/src/app/components/WarehouseOrdersView.jsx`
- `frontend/src/app/components/WarehouseSettingsView.jsx`
- `frontend/src/app/components/WarehouseViews.jsx`
- `frontend/src/app/hooks/useWarehouseOperations.js`
- `frontend/src/styles/index.css`
- `frontend/src/utils/warehouseOrderInput.js`

### Nuevos

- `backend-test-results.txt`
- `backend/scripts/backup-database.mjs`
- `backend/scripts/backup-database.test.mjs`
- `backend/scripts/rehearse-warehouse-update.mjs`
- `backend/scripts/warehouse-catalog-preflight.mjs`
- `backend/src/db/functionalUpdateMigration.js`
- `backend/src/db/warehouseCatalogMigration.js`
- `backend/src/db/warehouseOperationalStatus.migration.test.js`
- `backend/src/db/warehouseOperationalStatusMigration.js`
- `backend/src/routes/mario.routes.js`
- `backend/src/routes/warehouseCatalog.routes.js`
- `backend/src/services/accountingPeriod.js`
- `backend/src/services/catalog-ui-preview.mjs`
- `backend/src/services/functionalUpdate.integration.test.js`
- `backend/src/services/mario.service.js`
- `backend/src/services/warehouseCatalog.integration.test.js`
- `backend/src/services/warehouseCatalog.service.js`
- `backend/src/services/warehouseCatalogImport.service.js`
- `backend/src/services/warehouseCatalogReference.js`
- `backend/src/services/warehouseCatalogRules.js`
- `backend/src/services/warehouseCatalogRules.test.js`
- `backend/src/services/warehouseOrderLifecycle.js`
- `backend/src/services/warehouseReporting.service.js`
- `docs/JPCFIX-ACTUALIZACION-LOCAL-GALPON.md`
- `docs/JPCFIX-FASE2-CONCILIACION-FOTOS.json`
- `docs/JPCFIX-FASE2-CONCILIACION.json`
- `docs/JPCFIX-FASE2-ENSAYO-CATALOGO.json`
- `docs/JPCFIX-FASE2-ENSAYO-MIGRACION.json`
- `docs/JPCFIX-FASE2-GALPON.md`
- `frontend/scripts/verify-warehouse-print.mjs`
- `frontend/src/app/components/A4BusinessHeader.jsx`
- `frontend/src/app/components/CustomerEditModal.jsx`
- `frontend/src/app/components/MarioExpensesPanel.jsx`
- `frontend/src/app/components/WarehouseCatalogForms.jsx`
- `frontend/src/app/components/WarehouseCatalogView.jsx`
- `frontend/src/app/components/WarehousePackagingPanel.jsx`
- `frontend/src/app/components/WarehouseRemit.jsx`
- `frontend/src/app/components/WarehouseStatisticsView.jsx`
- `phase2-all-tests.txt`
- `phase2-frontend-tests.txt`
- `phase2-test-results.txt`
