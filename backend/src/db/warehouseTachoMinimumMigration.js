export const warehouseTachoMinimumMigration = {
  id: '20261212_002_warehouse_tacho_minimum',
  statements: [
    `ALTER TABLE warehouse_tachos ADD COLUMN min_stock_ml INTEGER NOT NULL DEFAULT 0
      CHECK(typeof(min_stock_ml)='integer' AND min_stock_ml BETWEEN 0 AND capacity_ml)`,
  ],
  async prepare(client) {
    const {rows} = await client.execute('PRAGMA table_info(warehouse_tachos)');
    if (!rows.length) throw new Error('Falta la tabla warehouse_tachos para configurar el stock mínimo.');
    return rows.some(row => row.name === 'min_stock_ml') ? [] : this.statements;
  },
};
