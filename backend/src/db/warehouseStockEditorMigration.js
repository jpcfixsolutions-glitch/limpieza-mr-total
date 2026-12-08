export const warehouseStockEditorMigration = {
  id: '20261208_001_warehouse_stock_editor',
  statements: [
    `CREATE TABLE warehouse_catalog_pack_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      business_unit_id INTEGER NOT NULL REFERENCES business_units(id),
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      version INTEGER NOT NULL DEFAULT 0,
      UNIQUE(business_unit_id,name_key)
    )`,
    'ALTER TABLE warehouse_presentations ADD COLUMN pack_type_id INTEGER REFERENCES warehouse_catalog_pack_types(id)',
    'ALTER TABLE warehouse_presentations ADD COLUMN category_override TEXT',
    "ALTER TABLE warehouse_presentations ADD COLUMN barcode_aliases TEXT NOT NULL DEFAULT '[]'",
    'ALTER TABLE warehouse_presentations ADD COLUMN create_key TEXT',
    'CREATE UNIQUE INDEX warehouse_presentation_create_key ON warehouse_presentations(create_key) WHERE create_key IS NOT NULL',
  ],
};
