\set ON_ERROR_STOP on

\if :{?migration_id}
\else
  \echo 'migration_id is required'
  \quit 2
\endif

\if :{?migration_checksum}
\else
  \echo 'migration_checksum is required'
  \quit 2
\endif

BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sahulat_ai.schema_migrations', 0));

SELECT EXISTS (
    SELECT 1 FROM integration.schema_migrations WHERE migration_id = :'migration_id'
) AS migration_applied \gset

\if :migration_applied
  SELECT checksum = :'migration_checksum' AS migration_checksum_matches
  FROM integration.schema_migrations WHERE migration_id = :'migration_id' \gset
  \if :migration_checksum_matches
    \echo 'Migration already applied with matching checksum:' :migration_id
  \else
    \echo 'Migration checksum mismatch:' :migration_id
    ROLLBACK;
    \quit 3
  \endif
\else

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM integration.schema_migrations
        WHERE migration_id = '20261013_006_catalog_attributes_v1'
    ) THEN
        RAISE EXCEPTION 'catalog attributes migration 006 is required';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        RAISE EXCEPTION 'pgvector extension must be installed before FashionCLIP catalog indexing';
    END IF;
END $$;

CREATE TABLE search.experimental_fashionclip_image_index_v1 (
    image_id uuid PRIMARY KEY,
    embedding public.vector(512),
    embedding_version text,
    image_sha256 varchar(64),
    status text NOT NULL DEFAULT 'pending',
    attempt_count integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    locked_at timestamptz,
    last_error_code text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_fashionclip_image_index_image FOREIGN KEY (image_id)
        REFERENCES catalog.product_images (id) ON DELETE CASCADE,
    CONSTRAINT ck_fashionclip_image_index_status
        CHECK (status IN ('pending', 'processing', 'ready', 'failed', 'inactive')),
    CONSTRAINT ck_fashionclip_image_index_attempt_count CHECK (attempt_count >= 0),
    CONSTRAINT ck_fashionclip_image_index_sha256
        CHECK (image_sha256 IS NULL OR image_sha256 ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_fashionclip_image_index_ready
        CHECK (status <> 'ready' OR (embedding IS NOT NULL AND embedding_version IS NOT NULL)),
    CONSTRAINT ck_fashionclip_image_index_version
        CHECK (embedding_version IS NULL OR btrim(embedding_version) <> '')
);

CREATE INDEX ix_fashionclip_image_index_work_v1
    ON search.experimental_fashionclip_image_index_v1 (next_attempt_at, updated_at)
    WHERE status IN ('pending', 'failed', 'processing');
CREATE INDEX ix_fashionclip_image_index_vector_v1
    ON search.experimental_fashionclip_image_index_v1
    USING hnsw (embedding public.vector_cosine_ops)
    WHERE status = 'ready';

CREATE FUNCTION search.queue_fashionclip_image_index_v1()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    IF NEW.status = 'active' AND NEW.archived_at IS NULL THEN
        INSERT INTO search.experimental_fashionclip_image_index_v1 (
            image_id, status, image_sha256, attempt_count, next_attempt_at,
            locked_at, last_error_code, updated_at
        ) VALUES (
            NEW.id, 'pending', NEW.sha256, 0, now(), NULL, NULL, now()
        )
        ON CONFLICT (image_id) DO UPDATE SET
            status = 'pending', embedding = NULL, embedding_version = NULL,
            image_sha256 = EXCLUDED.image_sha256, attempt_count = 0,
            next_attempt_at = now(), locked_at = NULL, last_error_code = NULL,
            updated_at = now();
    ELSE
        UPDATE search.experimental_fashionclip_image_index_v1
        SET status = 'inactive', embedding = NULL, embedding_version = NULL,
            locked_at = NULL, last_error_code = NULL, updated_at = now()
        WHERE image_id = NEW.id;
    END IF;
    RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION search.queue_fashionclip_image_index_v1() FROM PUBLIC;
CREATE TRIGGER tr_product_images_fashionclip_index_v1
AFTER INSERT OR UPDATE OF storage_key, sha256, status, archived_at
ON catalog.product_images
FOR EACH ROW
EXECUTE FUNCTION search.queue_fashionclip_image_index_v1();

INSERT INTO search.experimental_fashionclip_image_index_v1 (image_id, image_sha256)
SELECT id, sha256 FROM catalog.product_images
WHERE status = 'active' AND archived_at IS NULL
ON CONFLICT (image_id) DO NOTHING;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahulat_catalog_writer') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA search TO sahulat_catalog_writer';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE ON search.experimental_fashionclip_image_index_v1 TO sahulat_catalog_writer';
        EXECUTE 'GRANT SELECT (id, product_id, storage_key, mime_type, sha256, status, archived_at) ON catalog.product_images TO sahulat_catalog_writer';
        EXECUTE 'GRANT UPDATE (status, archived_at, updated_at) ON catalog.product_images TO sahulat_catalog_writer';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahulat_assistant_reader') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA search TO sahulat_assistant_reader';
        EXECUTE 'GRANT SELECT ON search.experimental_fashionclip_image_index_v1 TO sahulat_assistant_reader';
    END IF;
END $$;

INSERT INTO integration.schema_migrations (
    migration_id, checksum, postgres_version
) VALUES (
    :'migration_id', :'migration_checksum', current_setting('server_version')
);

\endif
COMMIT;
