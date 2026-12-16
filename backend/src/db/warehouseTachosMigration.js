export const warehouseTachosMigration = {
  id: '20261212_001_warehouse_tachos',
  statements: [
    `CREATE TABLE IF NOT EXISTS warehouse_tachos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      base_id INTEGER NOT NULL REFERENCES warehouse_bases(id),
      name TEXT NOT NULL,
      capacity_ml INTEGER NOT NULL CHECK(typeof(capacity_ml)='integer' AND capacity_ml>0),
      stock_ml INTEGER NOT NULL DEFAULT 0 CHECK(typeof(stock_ml)='integer' AND stock_ml BETWEEN 0 AND capacity_ml),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      version INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS warehouse_tachos_base ON warehouse_tachos(base_id,active)',
    'ALTER TABLE warehouse_presentations ADD COLUMN tacho_id INTEGER REFERENCES warehouse_tachos(id)',
    'CREATE INDEX IF NOT EXISTS warehouse_presentations_tacho ON warehouse_presentations(tacho_id,active)',
    'ALTER TABLE warehouse_production_tasks ADD COLUMN tacho_id INTEGER REFERENCES warehouse_tachos(id)',
    'ALTER TABLE warehouse_catalog_operations ADD COLUMN result_json TEXT',
    `CREATE TABLE IF NOT EXISTS warehouse_tacho_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tacho_id INTEGER NOT NULL REFERENCES warehouse_tachos(id),
      base_id INTEGER NOT NULL REFERENCES warehouse_bases(id),
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      occurred_at TEXT NOT NULL,
      kind TEXT NOT NULL,
      reason TEXT NOT NULL,
      quantity_ml INTEGER NOT NULL,
      before_ml INTEGER NOT NULL,
      after_ml INTEGER NOT NULL,
      details_json TEXT NOT NULL DEFAULT '[]'
    )`,
    'CREATE INDEX IF NOT EXISTS warehouse_tacho_movements_history ON warehouse_tacho_movements(tacho_id,occurred_at DESC,id DESC)',
    `CREATE TABLE IF NOT EXISTS warehouse_stock_requests (
      key TEXT PRIMARY KEY,
      request_json TEXT NOT NULL,
      result_json TEXT NOT NULL
    )`,
  ],
  async prepare(client) {
    const statements = [];
    for (const statement of this.statements) {
      const column = /^ALTER TABLE (\w+) ADD COLUMN (\w+)/.exec(statement);
      if (column) {
        const [,table,name] = column;
        const {rows} = await client.execute(`PRAGMA table_info(${table})`);
        if (!rows.length) throw new Error(`Falta la tabla ${table} para migrar Tachos.`);
        if (rows.some(row=>row.name===name)) continue;
      }
      statements.push(statement);
    }
    return statements;
  },
};
