# Stock del Galpón: interfaz simplificada

La pantalla principal muestra el buscador universal, los botones de categorías y el catálogo. Se conservan las 54 presentaciones, sus 21 familias y el orden de las fotografías. Actualmente la categoría es Envasados; la navegación admite categorías nuevas.

El buscador acepta nombres, variedades, códigos comerciales, códigos de barras y equivalencias de presentación en litros y mililitros. Los códigos duplicados muestran todas las coincidencias. Enter permite seguir utilizando el lector sin abrir formularios ni elegir una coincidencia arbitraria.

## Acceso a las funciones

- **Configuración → Envases e insumos:** altas, costos, modelos, ingresos, ajustes e historial de insumos.
- **Configuración → Administración del catálogo e inventario:** productos base, granel, movimientos, inventario histórico, conciliación/importación y revisión de precios sugeridos.
- **Stock → Agregar producto**, debajo del listado: elegir una fórmula existente o crear una nueva y continuar con su presentación.
- **Producto → Editar / Detalle:** edición, cantidades, costos según permisos, movimientos físicos, elaboración y envasado cuando corresponda. El resumen del granel compartido está plegado dentro del detalle.
- **Producción:** conserva su flujo existente.

El empleado utiliza la misma pantalla compacta y conserva las acciones físicas autorizadas, sin precios, costos ni rentabilidad. Las restricciones del backend permanecen vigentes.

No se modificaron endpoints, permisos, datos productivos ni migraciones para esta simplificación. No se realizó ningún despliegue.

## Verificación

- Backend: 154 pruebas aprobadas, ejecutadas con concurrencia de archivos igual a uno tras un cierre nativo del proceso de libSQL en la ejecución paralela.
- Frontend: 30 pruebas aprobadas y compilación de producción correcta.
- Catálogo: 15 comprobaciones en navegador con datos aislados, incluidos permisos visuales, códigos duplicados, categorías futuras, creación, granel compartido y móvil de 390 px.
- Teclado: 23 comprobaciones en navegador aprobadas.
- Capturas y resultado del catálogo: `frontend/tmp/stock-simple/`.

La compilación conserva la advertencia existente sobre el tamaño del paquete JavaScript.
