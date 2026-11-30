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
ALTER TABLE commerce.product_reviews
  DROP CONSTRAINT product_reviews_body_check,
  ADD CONSTRAINT product_reviews_body_check CHECK (length(btrim(body)) <= 2000);

ALTER TABLE catalog.vendors
  ADD COLUMN city text CHECK (length(btrim(city)) BETWEEN 1 AND 100),
  ADD COLUMN logo_url text CHECK (length(logo_url) <= 2048 AND logo_url LIKE 'https://%'),
  ADD COLUMN banner_url text CHECK (length(banner_url) <= 2048 AND banner_url LIKE 'https://%'),
  ADD COLUMN policies text CHECK (length(btrim(policies)) BETWEEN 1 AND 2000);

-- Public projections keep order, customer and bookmark identities behind their existing grants.
CREATE VIEW catalog.public_product_reviews WITH (security_barrier=true) AS
SELECT r.id, r.product_id, p.vendor_id, p.name AS product_name, r.rating, r.body, r.created_at
FROM commerce.product_reviews r
JOIN commerce.orders o ON o.id=r.order_id AND o.status='completed'
JOIN catalog.products p ON p.id=r.product_id AND p.status='published' AND p.archived_at IS NULL
JOIN catalog.vendors v ON v.id=p.vendor_id AND v.status='active';

CREATE VIEW catalog.public_store_follow_counts WITH (security_barrier=true) AS
SELECT f.vendor_id, count(*) AS follower_count
FROM commerce.followed_stores f
JOIN catalog.vendors v ON v.id=f.vendor_id AND v.status='active'
GROUP BY f.vendor_id;

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sahulat_assistant_reader') THEN
  GRANT SELECT (city,logo_url,banner_url,policies) ON catalog.vendors TO sahulat_assistant_reader;
  GRANT SELECT ON catalog.public_product_reviews,catalog.public_store_follow_counts TO sahulat_assistant_reader;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sahulat_catalog_writer') THEN
  GRANT SELECT (city,logo_url,banner_url,policies), UPDATE (city,logo_url,banner_url,policies)
    ON catalog.vendors TO sahulat_catalog_writer;
 END IF;
END $$;

INSERT INTO integration.schema_migrations(migration_id,checksum,postgres_version)
VALUES (:'migration_id',:'migration_checksum',current_setting('server_version'));
\endif
COMMIT;
