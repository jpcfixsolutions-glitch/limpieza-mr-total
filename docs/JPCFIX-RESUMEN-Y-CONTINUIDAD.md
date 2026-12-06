# Cambios acumulados y continuidad del trabajo

Fecha de verificación: 06/12/2026. Rama: `codex/galpon-stock-pedidos-y-local`. Base compartida antes de estos cambios: `a70a144`.

Este documento describe el estado final. Los informes de fases anteriores conservan decisiones y diseños intermedios que después fueron simplificados.

## 1. Local y componentes compartidos

- Alta rápida de cuentas corrientes con nombre obligatorio; teléfono, documento y deuda inicial opcionales. El documento vacío no impide registrar varios clientes, y los documentos informados conservan unicidad por unidad.
- Edición del mismo cliente por ID, sin crear otra cuenta ni perder deuda, pagos e historial. Búsqueda y selección de clientes mejoradas.
- Apartado privado de gastos de Mario dentro de Estadísticas del Local: efectivo/virtual, fechas, períodos, edición y eliminación lógica. Acceso por ID autorizado en backend; no altera caja, inventario, cuentas ni resultados comerciales.
- Controles numéricos compartidos sin flechas nativas, limpieza del cero inicial sin completar, conservación de ceros guardados y validación de decimales.
- Guardado por Enter con protección contra doble envío y sin confirmar ventas al buscar o seleccionar clientes/productos.
- Modales con foco inicial, navegación Tab/Shift+Tab, restauración del foco, Escape y protección durante el guardado. Los borradores se conservan ante errores.
- Integración de estos controles en caja, cobros, clientes, cuentas corrientes, inventario, promociones, configuración, gastos, extracción de productos, usuarios y demás formularios modificados.
- Encabezado y estilos A4 reutilizados por Local y Galpón, con documentos extensos verificados.

Son mejoras intencionales del Local y de la experiencia compartida; no se afirma que el código del Local no haya cambiado. La regresión no detectó fallos en la cobertura indicada al final.

## 2. Catálogo y stock del Galpón

- Catálogo de las dos fotografías: **54 presentaciones, 34 productos base y 21 familias**, bajo Envasados.
- Conservación del orden original, códigos comerciales y de barras, incluidos códigos repetidos y referencias que requieren revisión.
- Archivado auditable de asociaciones tradicionales y líquidos anteriores del Galpón, conservando historiales, cantidades y vínculos. Los productos compartidos con el Local no se eliminaron ni deshabilitaron globalmente.
- Separación entre granel y unidades envasadas, con granel compartido por producto base, reservas, disponibles, faltantes, ajustes y movimientos.
- Pantalla principal reducida a buscador universal, categorías y catálogo. Búsqueda por nombre, código, variedad y presentación, con equivalencias L/ml, lectores y Enter.
- Detalle con cantidades, modificaciones autorizadas y movimientos físicos; costos e información comercial sólo para el administrador.
- Dos capacidades K-Otrina permanecen sin confirmar; no se inventaron litros. Costos, precios pendientes y stock inicial se distinguen de datos confirmados.

## 3. Costos, envases y precios

- Composición de costo en materia prima, envase, etiqueta, envoltorio y mano de obra; contempla tapas separadas y costos por unidad o pack según corresponda.
- Costos centralizados de insumos, vista previa obligatoria de impacto y recálculo de productos asociados.
- Precios por unidad y bulto, mínimos por cantidad, precios sugeridos con aplicación explícita y rentabilidad con el criterio de recargo sobre costo existente.
- Conservación de snapshots de costos/precios en pedidos y remitos; los cambios actuales no reescriben las operaciones históricas.
- Bloqueo de ventas gratuitas por precios pendientes; los costos desconocidos permanecen pendientes.
- **9 envases únicos por capacidad**: 250, 470, 500, 800 y 900 ml; 1, 2, 5 y 10 L. Se vincularon a **52 presentaciones** sin duplicar modelos. Las dos capacidades desconocidas siguen pendientes.
- Envases cargados con costo pendiente y stock inicial cero para completar cantidades físicas reales. Sus ajustes de stock se auditan y no modifican costos ni precios.

## 4. Producción y envasado

- Necesidades automáticas de elaborar y envasar a partir de pedidos y stock disponible.
- Asignación FIFO y reservas de unidades y granel, incluyendo producción manual compatible y prevención de asignaciones dobles.
- Solicitudes manuales y automáticas, asignables a pedidos o destinadas a stock adicional, con inicio, avances parciales, finalización y cancelación del saldo pendiente.
- Registrar una solicitud no aumenta stock: sólo los avances físicos registrados lo hacen.
- Envasado con consumo de granel e insumos configurados, validaciones, auditoría y prevención de movimientos duplicados.
- Continuidad de tareas y pedidos entre semanas; control de versiones, concurrencia, excesos confirmados y rollback ante fallos.

## 5. Pedidos y remitos

- Estados por producto y estado general coherente: cargado, elaborado, en reparto y entregado. Acciones conjuntas e individuales.
- Alta y edición del formulario existente: clientes, productos, unidades, packs, precios autorizados, observaciones y faltantes.
- Modificación autorizada de productos y cantidades activos. Los cambios de cantidades despachadas ajustan diferencias físicas, sin volver a descontar todo el pedido.
- Productos entregados protegidos; corrección administrativa explícita y auditada para pedidos entregados.
- Cabeceras con dirección de entrega propia, contacto y datos históricos del pedido.
- Tarjetas horizontales contraídas, con detalle desplegable, códigos, cantidades, bultos y unidades sueltas. Acciones dentro del detalle.
- Administrador: Nuevo pedido, calendario de cualquier fecha convertido a semana lunes–domingo, rango visible y buscador por cliente/número.
- Semana actual: pedidos del período, activos anteriores y entregados durante la semana efectiva, sin duplicados. Históricos consultables por calendario.
- Empleado: pedidos activos de todas las fechas, sin calendario histórico, altas ni información económica. Los entregados salen del listado operativo.
- Se retiraron de Pedidos pestañas redundantes, botones anterior/siguiente, selector global de estados, actualización superior y el bloque de producción.
- Remito A4 con datos históricos, códigos, unidades, packs, sueltas y dirección; administrador con precios opcionales y empleado sin precios. Imprimir no genera ventas, cobros ni movimientos físicos.

## 6. Inicio, Configuración y estadísticas del Galpón

- Inicio operativo compartido entre administrador y empleado, con contadores de pedidos y accesos asociados.
- Producción pendiente en Inicio con únicamente litros por elaborar y unidades por envasar, manteniendo el listado de tareas. Se retiraron las tarjetas de bases/presentaciones y tareas/estados agregados.
- Configuración final con sólo tres bloques/listas: Métodos de pago, Gastos fijos y Envases. Icono, botón +, filas compactas y acciones.
- Métodos con recargos, edición, desactivación y reactivación. Gastos con importe, frecuencia y estado, conservando vencimientos y obligaciones históricas.
- Modal de envases limitada a costo y stock en edición. Si se guarda el costo y falla el stock, informa el resultado parcial y permite reintentar sólo lo pendiente.
- Otras herramientas de catálogo/configuración se retiraron de esa interfaz, sin borrar sus servicios ni datos.
- Estadísticas semanales con zona argentina, fechas operativas y ventas por entrega efectiva; cobros por fecha de cobro y gastos por pago efectivo.
- Separación entre deuda y efectivo; entregar a cuenta corriente no simula un cobro. Conservación de pagos parciales, combinados, devoluciones y cargos históricos sin duplicación.
- Rentabilidad por costos históricos e historial comercial y físico, con permisos administrativos.

## 7. Permisos, rendimiento y mantenimiento

- API operativa del empleado con campos permitidos explícitos y sin precios, costos o rentabilidad; creación de pedidos y configuración reservadas al administrador.
- Validación del rol y estado vigente del usuario, revocación de permisos y separación Local/Galpón en backend.
- Instantánea reducida de Pedidos, sin descargar paneles de producción ni consultar su listado de tareas; conserva las asignaciones físicas necesarias.
- Búsquedas y cambio de semana locales, sin consultas por cada pedido. Detalle reutiliza datos ya cargados; actualización tras operaciones y al recuperar foco, sin polling periódico.
- Migraciones versionadas para catálogo, estados operativos, auditoría y producción; compatibilidad ensayada con el esquema anterior.
- Scripts explícitos de respaldo, exportación, conciliación, ensayo en copias, reorganización, recuperación selectiva y carga idempotente de envases.
- Informes de cada fase, comprobaciones de integridad y claves foráneas, auditorías y pruebas de preservación del Local.
- Verificadores de navegador portables: el catálogo incluye un fixture transcrito con stock cero y costos pendientes, sin depender de respaldos privados.
- Git excluye credenciales, bases, respaldos locales, informes de conciliación con inventario real, capturas, PDFs temporales y registros de ejecución.

## Verificación anterior al push

Todas las pruebas se ejecutaron sobre bases temporales o datos simulados, sin escribir datos productivos:

- **155 pruebas de backend** aprobadas, suite completa con concurrencia de archivos igual a uno.
- **34 pruebas de frontend** aprobadas.
- **23 comprobaciones de teclado y formularios** aprobadas, incluidas caja, cobro, clientes, autocompletado, decimales y fallos de guardado del Local.
- **6 casos de impresión** aprobados: Local y Galpón, 1 y 100 líneas, con/sin precios según perfil.
- **15 comprobaciones de catálogo**, **8 escenarios de Configuración** y **8 de Pedidos** aprobados en navegador.
- Compilación de producción aprobada. Persiste la advertencia previa de Vite sobre el tamaño del paquete JavaScript.

La cobertura del backend incluye caja y cierres, gastos y pagos parciales del Local, cuentas corrientes, productos, extracciones, promociones, precios, migraciones y aislamiento entre unidades. No se detectaron regresiones dentro de esta cobertura; esto no sustituye todas las combinaciones posibles de uso manual en un equipo real.

## Cómo continuar en otro equipo

Obtener la rama compartida:

```powershell
git fetch origin
git switch --track origin/codex/galpon-stock-pedidos-y-local
```

Backend y frontend conservan sus dependencias y archivos de bloqueo. Instalar en cada carpeta con `pnpm install --frozen-lockfile`, conservando las versiones del proyecto. No se agregaron dependencias de ejecución.

Configurar los `.env` locales siguiendo los `.env.example`, sin sobrescribir una configuración existente. El backend necesita `TURSO_DATABASE_URL`, el token correspondiente y `JWT_SECRET`; el frontend puede utilizar `VITE_API_URL=/api` en desarrollo con el proxy existente al puerto 3001. Las credenciales no viajan en Git. Ejecutar `pnpm dev` desde cada carpeta.

Los datos ya cargados en la base actual —catálogo, archivado y envases— no se transfieren con un push. Si el compañero usa la misma base configurada, encontrará esos datos. Una base distinta requiere su propio procedimiento de preparación, ensayado primero en copia; los scripts de mantenimiento no se ejecutan automáticamente al obtener esta rama. No es necesario reiniciar, restaurar ni sembrar la base compartida para continuar trabajando sobre ella.

Para verificar sin tocar datos productivos: `node --test --test-concurrency=1` en backend y `pnpm test` en frontend. Los scripts de navegador necesitan Playwright disponible y un Chromium/Edge; aceptan `PLAYWRIGHT_MODULE`, `KEYBOARD_BROWSER` y, para impresión, `PRINT_BROWSER`.

Persisten pendientes de datos reales: costos, cantidades iniciales, relaciones de elaboración que corresponda confirmar, tres precios originales pendientes y las dos capacidades K-Otrina. No se inventaron esos valores. No se realizó despliegue ni push a `main`.
