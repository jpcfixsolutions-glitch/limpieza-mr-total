# Pedidos del Galpón: interfaz simplificada

## Resultado

El administrador ve Pedidos, Nuevo pedido, un calendario semanal con rango de lunes a domingo, un buscador y tarjetas horizontales desplegables. Se retiraron las pestañas de alcance, navegación anterior/siguiente, selector global de estados, actualización superior y todo el bloque de producción de esta pantalla.

La semana actual incluye pedidos creados durante el período, activos de semanas anteriores y entregas efectivas de la semana, sin duplicar pedidos. Los anteriores activos conservan su fecha original y una indicación discreta. Las semanas históricas incluyen pedidos creados o entregados durante el período. Las fechas se interpretan en Argentina; el 02/12/2026 corresponde al 30/11–06/12.

El empleado ve exclusivamente pedidos activos de cualquier fecha, ordenados desde el más antiguo, con buscador y detalle operativo. No tiene calendario histórico, alta de pedidos ni información económica. Los entregados salen de su listado activo. Los accesos de pendientes, elaborados y reparto desde Inicio conservan el contexto, que puede limpiarse con Ver todos. El acceso de entregas no habilita historial al empleado.

## Funciones conservadas

- Formulario original de altas y edición, selección de clientes/productos, unidades, packs, precios autorizados, observaciones y previsualización de faltantes.
- Edición de productos y cantidades dentro del detalle, con los permisos anteriores y protección de productos entregados.
- Cambios de estado individuales y conjuntos, actualización del estado general, validación física, reservas, producción automática, versiones, auditoría e idempotencia del backend.
- Datos de contacto, dirección de entrega, códigos, cantidades, bultos y unidades sueltas en el detalle. Los packs utilizan primero la configuración histórica del pedido.
- Información económica exclusiva del administrador y corrección administrativa auditada de pedidos entregados.
- Remito A4 operativo del empleado y versión del administrador, sin movimientos comerciales ni físicos por imprimir.

## Componentes y archivos

- `frontend/src/app/components/WarehouseOrdersView.jsx`: tarjetas expandibles, detalle integrado y controles simplificados; conserva `NewOrderModal`, acciones y remito.
- `frontend/src/utils/warehouseOrderList.js`: nuevo cálculo semanal, fechas argentinas, búsqueda, continuidad de activos y desglose de packs.
- `frontend/src/utils/warehouseOrderList.test.js`: pruebas de semanas, año nuevo, huso horario, continuidad, entregas, búsqueda y packs históricos.
- `frontend/src/app/hooks/useWarehouseOperations.js`: consulta reducida para Pedidos y agrupación de eventos de foco/visibilidad para evitar actualizaciones duplicadas. Sin polling.
- `backend/src/controllers/warehouse.controller.js` y `backend/src/services/warehouse.service.js`: opción de lectura `view=orders` que omite los paneles de producción y la consulta a su listado de tareas.
- `backend/src/services/warehouseCatalog.service.js`: opción para omitir balances de planificación cuando la instantánea de Pedidos no los utiliza. Las asignaciones físicas de pedidos siguen calculándose con sus reglas existentes.
- `backend/src/services/warehouseEmployee.js`: conserva la proyección sin economía también en la respuesta reducida.
- `backend/src/services/warehouseOrders.integration.test.js` y `warehouseEmployee.integration.test.js`: verifican la nueva lectura, igualdad de pedidos/productos/clientes/contadores, ausencia de paneles de producción y permisos.
- `frontend/scripts/verify-warehouse-orders.mjs`: escenarios de navegador con datos ficticios y API simulada.

## Resultados de verificación

- Frontend: **34 pruebas aprobadas**.
- Integración de pedidos, empleado, catálogo y tareas de producción: **46 pruebas aprobadas**. Incluyen producción automática, reservas, cambios parciales, versiones simultáneas, cantidades autorizadas, protección de entregados, entregas efectivas y aislamiento del Local.
- Navegador de Pedidos: **8 escenarios aprobados**, cubriendo semana actual e histórica, activos anteriores, búsqueda sin consultas adicionales, expansión, estados individuales y generales, edición, alta, remito, empleado, enlaces desde contadores y móvil.
- Teclado/formularios existentes: **23 verificaciones aprobadas**.
- Impresión: **6 casos aprobados** de 1 y 100 líneas para Local y Galpón, con y sin precios según corresponda.
- Compilación de producción aprobada; permanece la advertencia previa por tamaño del paquete JavaScript.
- Revisión visual en escritorio y móvil de 390 px, sin desbordamiento horizontal. Capturas de datos ficticios: `frontend/tmp/orders-simple/`. Regresión de documentos: `frontend/tmp/orders-remits-regression/`.

## Alcance y límites

Se reutiliza la instantánea compartida de pedidos, productos y clientes, con consultas agrupadas; abrir detalles, buscar o cambiar la semana no dispara solicitudes individuales por pedido. Tras cambios se actualiza la instantánea para conservar las asignaciones y disponibilidad de otros pedidos. No se incorporó paginación del servidor en esta etapa.

Las verificaciones utilizaron datos en memoria y bases temporales. No se modificaron datos productivos, esquema, migraciones, lógica financiera, cálculos de producción/stock, permisos ni Configuración del Local. No se hizo push ni despliegue. No quedaron funciones solicitadas pendientes de implementación.
