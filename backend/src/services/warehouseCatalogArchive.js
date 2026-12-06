import {sql} from 'drizzle-orm';

// Traditional balances also supply Local direct sales. Archiving their Galpón
// catalog membership must preserve the supplier balance and its availability.
export async function archivedWarehouseProducts(executor,unitId){
 try{
  const rows=await executor.all(sql`SELECT DISTINCT CAST(j.value AS INTEGER) product_id FROM warehouse_catalog_audit r,json_each(r.after_json,'$.legacyArchivedProductIds') j WHERE r.entity='reorganization' AND json_extract(r.after_json,'$.unitId')=${unitId} AND NOT EXISTS(SELECT 1 FROM warehouse_catalog_audit s WHERE s.entity='catalog_restore' AND s.entity_id=r.id)`);
  return new Set(rows.map(r=>Number(r.product_id)));
 }catch(error){if(/no such table: (main\.)?warehouse_catalog_audit/.test([error.message,error.cause?.message].join(' ')))return new Set();throw error;}
}
