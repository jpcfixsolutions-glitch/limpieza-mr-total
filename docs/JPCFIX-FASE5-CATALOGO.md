# JPCFIX — Fase 5: depuración del catálogo del Galpón

Fecha: 6 de diciembre de 2026, Argentina. La reorganización solicitada se **aplicó en la base configurada**, operación de catálogo **#1**, a las **15:10:25**. No se realizó push ni despliegue.

El usuario confirmó expresamente que las fuentes son las mismas dos fotografías de la fase 2. Se reutilizó su transcripción conservada en el repositorio: **34 filas en la primera fotografía y 20 en la segunda, 54 presentaciones en total**. No se introdujeron productos de demostración ni presentaciones adicionales.

## Resultado aplicado

- **54 presentaciones comerciales activas**, relacionadas con **34 productos base**.
- **Una categoría comercial activa: Envasados**, con **21 familias visuales** en el orden del catálogo.
- **1.178 asociaciones tradicionales anteriores respaldadas y retiradas del catálogo habitual del Galpón**. De ellas, 1.131 estaban activas y 47 ya estaban inactivas.
- **63 productos líquidos anteriores respaldados y archivados**, conservando sus envases y cantidades.
- **0 identificadores modernos reutilizados y 54 presentaciones nuevas** en esta base: antes de aplicar había cero productos base y cero presentaciones en el modelo comercial nuevo. Los identificadores y relaciones de los modelos históricos permanecieron intactos; no se convirtió un producto tradicional en una presentación distinta.
- Las **63 categorías anteriores del Galpón** se desactivaron. Los tipos de envase siguen disponibles y las categorías del Local permanecieron sin cambios.
- **54 costos sin configurar y 54 saldos iniciales pendientes de carga real**. No se transfirieron existencias o costos ambiguos entre modelos.

Los recuentos de aplicación están en `JPCFIX-FASE5-APLICACION.json`; la verificación posterior, en `JPCFIX-FASE5-VERIFICACION-APLICACION.json`. La repetición real del procedimiento quedó registrada en `JPCFIX-FASE5-REINTENTO.json`, sin duplicar productos.

## Respaldo verificado

Se generaron respaldos antes de la sustitución. El respaldo final y su exportación quedaron verificados el **6/12/2026 a las 14:52:38 de Argentina**, dentro de la carpeta privada y excluida de Git:

```text
C:\Users\juanjo\Desktop\Nueva carpeta\limpieza-mr-total\backend\.backups\
  pre-fase5-final-20261206.db
  pre-fase5-final-20261206-catalogo.json
  pre-fase5-final-20261206-catalogo.json.manifest.json
  fase5-aplicacion-20261206.json
```

El archivo DB conserva **61 tablas completas**. El JSON contiene los 1.178 productos tradicionales vinculados al Galpón, 63 líquidos y 44 registros de distribución/envases; también categorías, opciones, relaciones, códigos, costos, precios, niveles, insumos y tareas existentes. La exportación conservó todas las columnas, incluidas identidades y relaciones. Los modelos nuevos estaban vacíos antes de esta fase.

Se comprobaron integridad SQLite, claves foráneas, recuentos y SHA-256 del DB y del JSON. El manifiesto documenta cantidades y huellas. `git check-ignore` confirmó que los respaldos, exportaciones, informes privados y datos de ensayo quedan excluidos de Git. La base de origen no fue modificada para generar los respaldos.

## Archivado e independencia del Local

No se eliminaron productos ni se reiniciaron saldos o información financiera.

Los saldos tradicionales del Galpón también pueden abastecer ventas directas del Local. Para conservar esa función, su archivado comercial se registra en el historial de reorganización y se aplica únicamente a las consultas y altas del Galpón. **No se desactivó su disponibilidad física como abastecimiento del Local**, ni se modificaron filas de `products`, categorías del Local, precios, existencias o modos de venta del Local.

`warehouseCatalogArchive.js` resuelve las pertenencias archivadas a partir de las operaciones de reorganización que no fueron recuperadas. Las consultas del Galpón, búsquedas tradicionales y nuevas altas las excluyen. Los líquidos utilizan su indicador de archivado existente. Las presentaciones nuevas conservan la arquitectura de productos base y presentaciones.

Los pedidos anteriores, incluidos borradores, mantienen sus identificadores y snapshots. Un producto archivado puede continuar dentro de las líneas que ya lo referenciaban; no se puede agregar como producto nuevo a otro pedido. Sus tareas activas permiten registrar avances sin reactivar el producto en el catálogo.

Se agregó un ajuste físico dentro del detalle del pedido para los productos archivados. La API comprueba unidad, pedido, producto, estado, cantidades asignadas y versión. Los ajustes de líquidos, unidades tradicionales y presentaciones permanecen auditados y requieren motivo. Las acciones quedan limitadas a su operación pendiente, sin habilitar campos económicos al empleado.

## Categoría y familias

La estructura principal es **Galpón → Stock → Envasados**. Las familias son datos de agrupación visual en la referencia de cada presentación y no categorías comerciales independientes.

Se conservan las 21 agrupaciones: Lavandinas; Detergentes x 5 litros; Desodorantes desinfectantes para pisos; Desodorantes x 5 litros; Jabón líquido para ropa Ariel; Jabón líquido para ropa Skip; Suavizantes; Suavizantes x 5 litros; Líquido para lampazos siliconado; Insecticidas K-Otrina; Insecticidas K-Otrina base; Flit; Creolina; Gel capilar; Silicona al solvente Premium; Banda negra; Shampoo para auto siliconado; Cloro; Precipitante; Alguicida; Regulador de pH.

El modelo de categorías sigue permitiendo altas futuras. El estado inicial de esta reorganización tiene sólo Envasados activa.

## Listado y costos

El administrador ve un listado compacto con descripción, código, cantidad por pack, costo, venta unitaria, precio por pack y litros a granel, más las acciones Editar y Detalle. Las unidades envasadas se muestran dentro de la descripción; reservas, disponibles, faltantes, rentabilidad y otras configuraciones permanecen en el detalle.

El costo abre la modal existente con materia prima, envase, etiqueta, envoltorio y mano de obra. Se conserva el cálculo centralizado, los envases vinculados, la rentabilidad y los precios por cantidades. Los costos desconocidos muestran **Sin configurar**. Los precios de las fotografías se cargaron como precios comerciales de venta, nunca como costos.

El empleado ve las mismas 54 presentaciones y familias, con códigos, packs y cantidades físicas. Las columnas y campos económicos se excluyen del backend, además de no renderizarse en su interfaz. Se conservan los accesos operativos a ingresos, ajustes, mermas, elaboración, envasado y tareas; no se habilitan Estadísticas ni configuración financiera.

## Granel compartido y configuración pendiente

Las presentaciones equivalentes comparten un único producto base; por ejemplo, las tres lavandinas apuntan a la misma base. El total suma cada base una vez. Editar su saldo actualiza todas las filas relacionadas y registra una sola operación física.

Las fotografías no acreditan las cantidades reales ni el proceso de fabricación o abastecimiento. Las bases nuevas quedan pendientes de confirmar su relación con granel; la interfaz muestra **Sin configurar**. Debe configurarse esa relación y, cuando corresponda, la capacidad antes de registrar sus operaciones iniciales. La conversión inicial se permite sólo sobre referencias nuevas pendientes, sin stock ni operaciones anteriores; no se reinterpreta una unidad con historial.

Las dos filas K-Otrina base no se cargaron como 0,5 L: el encabezado no permite confirmar esa capacidad. Se representan como unidades comerciales contables, con su pack conocido y **capacidad desconocida**, sin inventar litros ni rendimiento de dilución. Si se confirma su uso en litros, la capacidad debe ingresarse explícitamente antes del envasado. Las funciones de elaboración y envasado existentes siguen disponibles para bases configuradas.

## Incidencias de las fotografías

El detalle completo, con nombres y valores originales, está en `JPCFIX-FASE5-ENSAYO-FINAL.json`, apartado `issues`:

- **11 productos sin código**: cinco suavizantes de 1 L, dos K-Otrina base y cuatro geles capilares. No se inventaron códigos.
- **Tres códigos repetidos**: `7797410001200` en Flores de algodón/Brisa de mar de 900 ml; `7797999000502` en los cinco suavizantes de 5 L; `7797391105195` en cloro de 5/10 L. Se conservaron por fila, con identificadores internos distintos.
- **Tres precios unitarios originales en cero**: Creolina 500 ml y Gel Total 470/250 ml. El precio operativo queda pendiente y las cotizaciones evitan una venta gratuita accidental.
- **Un precio por pack independiente**: Gel Master 250 ml conserva venta unitaria de $1.472,80, pack de 30 y precio por pack de $35.347,20, sin corregirlo arbitrariamente.
- **Dos capacidades pendientes**: K-Otrina base Cucaracha y Alacrán.
- **54 composiciones de costo pendientes y 54 existencias iniciales pendientes**.

## Importación e idempotencia

El procedimiento compara la vista previa con el estado vigente, verifica las huellas del respaldo y exportación, y aplica todo dentro de una transacción. Un cambio del catálogo desde la previsualización obliga a generar otro plan; no se sobrescribe un respaldo ni se permite usarlo como destino de ensayo.

La fuente, filas y referencias de importación tienen claves estables. La misma ejecución repetida devuelve la operación existente sin crear bases, presentaciones ni auditorías adicionales. Si una presentación existente coincide de forma inequívoca, el procedimiento reutiliza su ID y conserva stock y costos; las coincidencias múltiples requieren revisión. Se mantienen las reglas de precios adicionales que no sean el precio explícito del pack de la fotografía.

La referencia de importación de la interfaz también utiliza la organización nueva. El catálogo histórico original de las fotografías sigue conservado en `warehouseCatalogReference.js` para trazabilidad.

## Recuperación selectiva

La recuperación utiliza el respaldo verificado y las imágenes de metadata guardadas en la auditoría de la operación. Revierte únicamente los campos de catálogo afectados y el archivado; conserva cantidades actuales, pedidos, ventas, cobros, movimientos y operaciones posteriores. Las presentaciones nuevas quedan archivadas, con sus registros e historias intactos.

Si un campo que se pretende recuperar fue cambiado después, la operación detecta el conflicto y revierte toda la recuperación. No reemplaza ese cambio administrativo. Los campos posteriores que no fueron afectados por la reorganización permanecen intactos.

**Sólo si se decide recuperar el catálogo anterior**, desde `backend`:

```powershell
node scripts/reorganize-warehouse-catalog.mjs --production --restore 1 --backup-manifest .backups/pre-fase5-final-20261206-catalogo.json.manifest.json
```

Los modelos tradicionales recuperados vuelven a estar disponibles en Inventario histórico y sus operaciones originales. No se usa una restauración completa del DB para recuperar sólo el catálogo. Los respaldos completos y el JSON íntegro se mantienen como recursos adicionales de recuperación; no se deben reemplazar con archivos de ensayo.

## Ensayo de importación y recuperación

`rehearse-warehouse-catalog.mjs` trabajó sobre una copia independiente del respaldo final. Verificó importación de 54 filas, repetición idempotente, recuperación selectiva, repetición de recuperación y nueva activación reutilizando los 54 IDs.

Se comprobaron las filas originales de las **61 tablas** después de recuperar y la integridad del archivo de origen. El informe `JPCFIX-FASE5-ENSAYO-FINAL.json` identifica la copia y confirma que este ensayo no modificó producción. Las simulaciones de cantidades usadas en pruebas de navegador o integración permanecieron en memoria o bases temporales y nunca se aplicaron como stock real.

## Pruebas de backend

**154 pruebas aprobadas, 0 fallidas**, con `node --test --test-reporter=tap`. Registro: `phase5-backend-tests.txt`.

La nueva integración comprueba 54 filas/21 familias, reutilización segura, códigos duplicados, precios independientes, precios pendientes, capacidad desconocida, stock sin inventar, pedidos y borradores archivados, tareas parciales, ajustes con contexto válido, entrega, proyección del empleado, conservación de operaciones posteriores y conflicto de recuperación. También ejecutó una venta directa del Local después del archivado, en una base aislada, sin modificar su catálogo.

## Pruebas de frontend

**26 pruebas aprobadas, 0 fallidas**. Registro: `phase5-frontend-tests.txt`. La regresión de teclado de la fase 4 pasó con **23 comprobaciones de navegador**, registrada en `phase5-keyboard-tests.txt`.

## Compilación

La compilación Vite final fue correcta, con la URL API del entorno local de comprobación. Registro: `phase5-build.txt`. Se conserva la advertencia previa por el tamaño del bundle; no impide compilar. Al publicar debe utilizarse la URL correspondiente al entorno de destino. No se efectuó publicación automática.

## Comprobación visual

Se verificaron los componentes reales en Edge/Chromium, con las respuestas de administrador y empleado generadas desde la copia ensayada. **Nueve comprobaciones aprobadas**, sin errores JavaScript: 54 filas y 21 encabezados, orden fotográfico, columnas por perfil, buscador por descripción/código, modal con cinco componentes de costos, capacidades pendientes, edición de costos sin inventar capacidad, ajustes por Enter y granel compartido sin duplicación.

Se revisaron capturas de ambos perfiles y una vista de 390 × 844 px. La tabla usa desplazamiento interno en móvil, sin desbordamiento global. Los archivos están en `frontend/tmp/phase5-catalog/`; el escenario de 150 L compartidos se ejecutó sólo en memoria del navegador, sin modificar datos reales. No se afirma una prueba en dispositivo físico ni en Firefox/Safari.

## Verificación posterior a la aplicación

`verify-warehouse-reorganization.mjs` comprobó la base configurada después de aplicar: 54 filas activas, 34 bases, Envasados como única categoría, 21 familias, códigos/packs/precios/orden iguales a la referencia y proyección operativa sin información económica.

También comprobó las filas originales de las 61 tablas frente al respaldo, permitiendo únicamente los indicadores de archivado/versión esperados en líquidos y categorías del Galpón. Los productos compartidos, saldos tradicionales, datos del Local, pedidos, envases, movimientos financieros y demás registros anteriores se conservaron. Integridad y claves foráneas: correctas. Resultado: `JPCFIX-FASE5-VERIFICACION-APLICACION.json`.

## Archivos y procedimientos

Nuevos archivos principales:

- Backend: `src/services/warehouseCatalogReorganization.js`, `warehouseCatalogArchive.js`, `warehouseCatalogReorganization.integration.test.js`.
- Scripts de backend: `export-warehouse-catalog.mjs`, `reorganize-warehouse-catalog.mjs`, `rehearse-warehouse-catalog.mjs`, `verify-warehouse-reorganization.mjs`.
- Frontend: `src/app/components/WarehouseCommercialCatalog.jsx`, `ArchivedOrderStockModal.jsx` y `scripts/verify-warehouse-catalog.mjs`.
- Este informe y los JSON de plan, ensayo, aplicación, repetición y verificación.

Integraciones modificadas: servicios `warehouseCatalog`, `warehouseCatalogImport`, `warehouseProductionTasks`, `warehouse`, `warehouseOrderLifecycle`, `warehouseLiquids`, `warehouseEmployee`; únicamente la rama Galpón de `product.service.js`; rutas `warehouseCatalog`; componentes `WarehouseCatalogView`, `WarehouseCatalogForms`, `WarehouseEmployeeStockView`, `WarehouseLiquidStockView` y `WarehouseOrdersView`.

Se reutilizó el script de respaldo completo existente. **No fue necesaria una migración de esquema**, ni se reconstruyeron módulos del sistema.

Para repetir un ensayo se deben indicar otro destino de copia que no exista y un informe nuevo:

```powershell
node scripts/rehearse-warehouse-catalog.mjs --source .backups/pre-fase5-final-20261206.db --copy .backups/otro-ensayo-fase5.db --report ../docs/otro-ensayo-fase5.json
```

## Pendientes de datos

Mario debe confirmar las cantidades físicas, composiciones de costo, relaciones de fabricación/granel y las dos capacidades ambiguas. Los tres precios originales en cero siguen pendientes, y los códigos e inconsistencias conservan sus valores originales para revisión. Estos datos no se pueden deducir de las fotografías y no se inventaron. El catálogo aplicado y los mecanismos operativos están preparados para su carga mediante las pantallas existentes.
