\set ON_ERROR_STOP on
BEGIN;
SELECT EXISTS(SELECT 1 FROM catalog.products) AS has_product \gset
\if :has_product
SELECT uuidv7() AS search_id, (SELECT id FROM catalog.products LIMIT 1) AS product_id \gset
SET LOCAL ROLE sahulat_catalog_writer;
SELECT search.record_search_v1(:'search_id'::uuid, 'catalog', true, false, false, ARRAY[:'product_id'::uuid]);
SELECT search.record_search_click_v1(:'search_id'::uuid, :'product_id'::uuid);
SELECT search.record_search_click_v1(:'search_id'::uuid, '00000000-0000-0000-0000-000000000001'::uuid);
RESET ROLE;
SELECT set_config('test.search_id', :'search_id', true);
DO $$ BEGIN
 IF (SELECT count(*) FROM search.query_log WHERE id=current_setting('test.search_id')::uuid) <> 1
    OR (SELECT count(*) FROM search.search_results WHERE query_id=current_setting('test.search_id')::uuid) <> 1
    OR (SELECT count(*) FROM search.search_clicks WHERE query_id=current_setting('test.search_id')::uuid) <> 1
 THEN RAISE EXCEPTION 'Search result and click telemetry failed'; END IF;
 IF has_table_privilege('sahulat_catalog_writer', 'search.query_log', 'SELECT')
    OR has_table_privilege('sahulat_catalog_writer', 'search.search_results', 'SELECT')
    OR has_table_privilege('sahulat_catalog_writer', 'search.search_clicks', 'SELECT')
 THEN RAISE EXCEPTION 'Telemetry tables must not be readable by the catalog writer'; END IF;
END $$;
\else
\echo 'Search telemetry event smoke skipped: catalog contains no products.'
\endif
ROLLBACK;
