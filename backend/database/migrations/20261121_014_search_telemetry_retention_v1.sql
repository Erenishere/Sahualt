\set ON_ERROR_STOP on
\if :{?migration_id}
\else
  \quit 2
\endif
\if :{?migration_checksum}
\else
  \quit 2
\endif
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sahulat_ai.schema_migrations', 0));
SELECT EXISTS(SELECT 1 FROM integration.schema_migrations WHERE migration_id=:'migration_id') AS migration_applied \gset
\if :migration_applied
  SELECT checksum=:'migration_checksum' AS migration_checksum_matches FROM integration.schema_migrations WHERE migration_id=:'migration_id' \gset
  \if :migration_checksum_matches
  \else
    ROLLBACK;
    \quit 3
  \endif
\else
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM integration.schema_migrations WHERE migration_id='20261121_013_search_telemetry_v1') THEN
  RAISE EXCEPTION 'Migration 013 is required';
 END IF;
END $$;
CREATE FUNCTION search.purge_search_telemetry_v1(retention_days integer, batch_size integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE removed integer;
BEGIN
 IF retention_days IS NULL OR retention_days NOT BETWEEN 1 AND 365
    OR batch_size IS NULL OR batch_size NOT BETWEEN 1 AND 5000 THEN
  RAISE EXCEPTION 'Invalid search telemetry retention parameters';
 END IF;
 WITH expired AS (
  SELECT id FROM search.query_log
  WHERE created_at < now() - make_interval(days => retention_days)
  ORDER BY created_at, id LIMIT batch_size FOR UPDATE SKIP LOCKED
 )
 DELETE FROM search.query_log q USING expired e WHERE q.id=e.id;
 GET DIAGNOSTICS removed = ROW_COUNT;
 RETURN removed;
END $$;
REVOKE ALL ON FUNCTION search.purge_search_telemetry_v1(integer,integer) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sahulat_catalog_writer') THEN
  GRANT EXECUTE ON FUNCTION search.purge_search_telemetry_v1(integer,integer) TO sahulat_catalog_writer;
 END IF;
END $$;
INSERT INTO integration.schema_migrations(migration_id, checksum, postgres_version)
VALUES (:'migration_id', :'migration_checksum', current_setting('server_version'));
\endif
COMMIT;
