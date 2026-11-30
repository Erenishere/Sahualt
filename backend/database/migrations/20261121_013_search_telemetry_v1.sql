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
 IF NOT EXISTS (SELECT 1 FROM integration.schema_migrations WHERE migration_id='20261115_012_password_recovery_v1') THEN
  RAISE EXCEPTION 'Migration 012 is required';
 END IF;
END $$;

CREATE TABLE search.query_log (
 id uuid PRIMARY KEY,
 search_mode text NOT NULL CHECK (search_mode IN ('catalog','keyword','semantic','hybrid','image','fashionclip_text','fashionclip_image','fashionclip_multimodal')),
 has_query boolean NOT NULL,
 has_image boolean NOT NULL,
 has_voice boolean NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE search.search_results (
 query_id uuid NOT NULL REFERENCES search.query_log(id) ON DELETE CASCADE,
 product_id uuid NOT NULL REFERENCES catalog.products(id) ON DELETE CASCADE,
 position integer NOT NULL CHECK (position BETWEEN 1 AND 50),
 PRIMARY KEY (query_id, product_id),
 UNIQUE (query_id, position)
);
CREATE TABLE search.search_clicks (
 id uuid PRIMARY KEY DEFAULT uuidv7(),
 query_id uuid NOT NULL,
 product_id uuid NOT NULL,
 clicked_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (query_id, product_id) REFERENCES search.search_results(query_id, product_id) ON DELETE CASCADE
);
CREATE INDEX ix_search_query_log_created_at ON search.query_log(created_at);
CREATE INDEX ix_search_clicks_result ON search.search_clicks(query_id, product_id);

CREATE FUNCTION search.record_search_v1(search_id uuid, mode text, text_present boolean,
 image_present boolean, voice_present boolean, product_ids uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF search_id IS NULL OR mode NOT IN ('catalog','keyword','semantic','hybrid','image','fashionclip_text','fashionclip_image','fashionclip_multimodal')
    OR text_present IS NULL OR image_present IS NULL OR voice_present IS NULL
    OR product_ids IS NULL OR cardinality(product_ids) > 50
    OR cardinality(product_ids) <> (SELECT count(DISTINCT x) FROM unnest(product_ids) x)
 THEN RAISE EXCEPTION 'Invalid search telemetry'; END IF;
 INSERT INTO search.query_log(id, search_mode, has_query, has_image, has_voice)
 VALUES(search_id, mode, text_present, image_present, voice_present);
 INSERT INTO search.search_results(query_id, product_id, position)
 SELECT search_id, x.product_id, x.ordinality::int
 FROM unnest(product_ids) WITH ORDINALITY AS x(product_id, ordinality);
END $$;
CREATE FUNCTION search.record_search_click_v1(search_id uuid, product uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO search.search_clicks(query_id, product_id)
 SELECT query_id, product_id FROM search.search_results
 WHERE query_id=search_id AND product_id=product
$$;
REVOKE ALL ON search.query_log, search.search_results, search.search_clicks FROM PUBLIC;
REVOKE ALL ON FUNCTION search.record_search_v1(uuid,text,boolean,boolean,boolean,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION search.record_search_click_v1(uuid,uuid) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sahulat_catalog_writer') THEN
  GRANT EXECUTE ON FUNCTION search.record_search_v1(uuid,text,boolean,boolean,boolean,uuid[]) TO sahulat_catalog_writer;
  GRANT EXECUTE ON FUNCTION search.record_search_click_v1(uuid,uuid) TO sahulat_catalog_writer;
 END IF;
END $$;
INSERT INTO integration.schema_migrations(migration_id, checksum, postgres_version)
VALUES (:'migration_id', :'migration_checksum', current_setting('server_version'));
\endif
COMMIT;
