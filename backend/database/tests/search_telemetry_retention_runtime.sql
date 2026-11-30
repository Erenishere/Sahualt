\set ON_ERROR_STOP on
BEGIN;
SELECT EXISTS(SELECT 1 FROM catalog.products) AS has_product \gset
\if :has_product
SELECT uuidv7() AS old_id, uuidv7() AS fresh_id, (SELECT id FROM catalog.products LIMIT 1) AS product_id \gset
INSERT INTO search.query_log(id,search_mode,has_query,has_image,has_voice,created_at)
VALUES (:'old_id','catalog',true,false,false,now()-interval '1000 years'),
       (:'fresh_id','catalog',true,false,false,now());
INSERT INTO search.search_results(query_id,product_id,position) VALUES (:'old_id',:'product_id',1);
INSERT INTO search.search_clicks(query_id,product_id) VALUES (:'old_id',:'product_id');
SET LOCAL ROLE sahulat_catalog_writer;
SELECT search.purge_search_telemetry_v1(30, 1);
RESET ROLE;
SELECT set_config('test.old_id', :'old_id', true), set_config('test.fresh_id', :'fresh_id', true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM search.query_log WHERE id=current_setting('test.old_id')::uuid)
    OR EXISTS(SELECT 1 FROM search.search_results WHERE query_id=current_setting('test.old_id')::uuid)
    OR EXISTS(SELECT 1 FROM search.search_clicks WHERE query_id=current_setting('test.old_id')::uuid)
    OR NOT EXISTS(SELECT 1 FROM search.query_log WHERE id=current_setting('test.fresh_id')::uuid)
 THEN RAISE EXCEPTION 'Search telemetry retention failed'; END IF;
 BEGIN
  PERFORM search.purge_search_telemetry_v1(0, 1);
  RAISE EXCEPTION 'Invalid retention interval was accepted';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Invalid search telemetry retention parameters' THEN RAISE; END IF;
 END;
END $$;
\else
\echo 'Search telemetry retention event smoke skipped: catalog contains no products.'
\endif
ROLLBACK;
