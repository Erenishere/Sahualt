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
    \echo 'Migration already applied with matching checksum:' :migration_id
  \else
    ROLLBACK;
    \quit 3
  \endif
\else
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM integration.schema_migrations WHERE migration_id='20261113_008_persisted_cart_v1') THEN
    RAISE EXCEPTION 'Migration 008 is required';
  END IF;
END $$;
LOCK TABLE commerce.orders IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE commerce.order_events (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id uuid NOT NULL REFERENCES commerce.orders(id) ON DELETE CASCADE,
  status text NOT NULL CHECK(status IN ('placed','confirmed','processing','shipped','completed','cancelled')),
  occurred_at timestamptz NOT NULL,
  source text NOT NULL CHECK(source IN ('live','audit','snapshot')),
  source_event_id uuid UNIQUE
);
CREATE INDEX ix_order_events_history ON commerce.order_events(order_id,occurred_at,id);
-- Preserve actual audit timestamps. Missing legacy history is explicitly labelled as a snapshot.
INSERT INTO commerce.order_events(order_id,status,occurred_at,source,source_event_id)
SELECT o.id,substring(a.action from 7),a.created_at,'audit',a.id
FROM commerce.orders o JOIN audit.audit_log a ON a.entity_type='order' AND a.entity_id=o.id
WHERE a.action IN ('order.placed','order.confirmed','order.processing','order.shipped','order.completed','order.cancelled');
INSERT INTO commerce.order_events(order_id,status,occurred_at,source)
SELECT o.id,'placed',o.placed_at,'snapshot' FROM commerce.orders o
WHERE NOT EXISTS(SELECT 1 FROM commerce.order_events e WHERE e.order_id=o.id AND e.status='placed');
INSERT INTO commerce.order_events(order_id,status,occurred_at,source)
SELECT o.id,o.status,o.updated_at,'snapshot' FROM commerce.orders o
WHERE o.status <> 'placed' AND NOT EXISTS(SELECT 1 FROM commerce.order_events e WHERE e.order_id=o.id AND e.status=o.status);
CREATE FUNCTION commerce.capture_order_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO commerce.order_events(order_id,status,occurred_at,source)
    VALUES(NEW.id,NEW.status,clock_timestamp(),'live');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_order_status_history AFTER INSERT OR UPDATE OF status ON commerce.orders
FOR EACH ROW EXECUTE FUNCTION commerce.capture_order_status();
CREATE TABLE commerce.shipments (
  order_id uuid PRIMARY KEY REFERENCES commerce.orders(id) ON DELETE CASCADE,
  courier text NOT NULL CHECK(length(btrim(courier)) BETWEEN 1 AND 100),
  tracking_number text NOT NULL CHECK(length(btrim(tracking_number)) BETWEEN 1 AND 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce.product_reviews (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  order_id uuid NOT NULL REFERENCES commerce.orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES catalog.products(id) ON DELETE RESTRICT,
  customer_user_id uuid NOT NULL REFERENCES iam.users(id) ON DELETE RESTRICT,
  rating integer NOT NULL CHECK(rating BETWEEN 1 AND 5),
  body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(product_id,order_id,customer_user_id)
);
CREATE INDEX ix_product_reviews_product ON commerce.product_reviews(product_id,created_at,id);
CREATE INDEX ix_product_reviews_order ON commerce.product_reviews(order_id,created_at,id);
CREATE FUNCTION commerce.enforce_review_purchase() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM commerce.orders o JOIN commerce.order_items i ON i.order_id=o.id
    WHERE o.id=NEW.order_id AND o.customer_user_id=NEW.customer_user_id AND o.status='completed' AND i.product_id=NEW.product_id) THEN
    RAISE EXCEPTION 'review requires this customer delivered purchase' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_review_purchase BEFORE INSERT OR UPDATE OF order_id,product_id,customer_user_id ON commerce.product_reviews
FOR EACH ROW EXECUTE FUNCTION commerce.enforce_review_purchase();
-- No historical payment state or order money snapshot is rewritten.
INSERT INTO integration.schema_migrations(migration_id,checksum,postgres_version)
VALUES(:'migration_id',:'migration_checksum',current_setting('server_version'));
\endif
COMMIT;
