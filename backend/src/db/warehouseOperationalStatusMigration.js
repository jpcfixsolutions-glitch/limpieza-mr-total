// Versiones tempranas de la fase 1 registraban el mismo id sin esta columna.
// Se repara mediante un id nuevo, sin volver a ejecutar la migración anterior.
export const warehouseOperationalStatusMigration = {
  id:'20261205_001_warehouse_operational_status',
  statements:[
    "ALTER TABLE warehouse_order_items ADD COLUMN operational_status TEXT NOT NULL DEFAULT 'preparing' CHECK(operational_status IN ('preparing','ready','dispatched','delivered'))",
    "UPDATE warehouse_order_items SET operational_status=CASE WHEN (SELECT delivered_at FROM warehouse_orders WHERE id=order_id) IS NOT NULL THEN 'delivered' WHEN (SELECT status FROM warehouse_orders WHERE id=order_id)='dispatched' THEN 'dispatched' WHEN preparation_status='ready' THEN 'ready' ELSE 'preparing' END",
  ],
  async prepare(client) {
    const columns=(await client.execute('PRAGMA table_info(warehouse_order_items)')).rows;
    if(!columns.length)throw Error('Falta warehouse_order_items: revisar la migración previa.');
    return columns.some(c=>c.name==='operational_status')?[]:this.statements;
  },
};
