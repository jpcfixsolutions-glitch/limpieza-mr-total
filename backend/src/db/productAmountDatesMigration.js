export const productAmountDatesMigration = {
  id: "20261216_001_product_amount_dates",
  statements: [
    "ALTER TABLE business_unit_products ADD COLUMN cost_updated_at TEXT",
    "ALTER TABLE business_unit_products ADD COLUMN price_updated_at TEXT",
    `CREATE TRIGGER IF NOT EXISTS business_unit_products_amount_dates
      AFTER UPDATE OF cost, sale_price ON business_unit_products
      WHEN OLD.cost IS NOT NEW.cost OR OLD.sale_price IS NOT NEW.sale_price
      BEGIN
        UPDATE business_unit_products
        SET cost_updated_at = CASE WHEN OLD.cost IS NOT NEW.cost
          THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NEW.cost_updated_at END,
            price_updated_at = CASE WHEN OLD.sale_price IS NOT NEW.sale_price
          THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') ELSE NEW.price_updated_at END
        WHERE id = NEW.id;
      END`,
  ],
};
