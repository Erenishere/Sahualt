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
SELECT EXISTS (SELECT 1 FROM integration.schema_migrations WHERE migration_id = :'migration_id') AS migration_applied \gset
\if :migration_applied
  SELECT checksum = :'migration_checksum' AS migration_checksum_matches
  FROM integration.schema_migrations WHERE migration_id = :'migration_id' \gset
  \if :migration_checksum_matches
    \echo 'Migration already applied with matching checksum:' :migration_id
  \else
    ROLLBACK;
    \echo 'Migration checksum mismatch:' :migration_id
    \quit 3
  \endif
\else
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM integration.schema_migrations WHERE migration_id = '20261017_007_fashionclip_live_catalog_v1') THEN
        RAISE EXCEPTION 'Migration 007 is required';
    END IF;
END $$;

CREATE TABLE commerce.customer_carts (
    user_id uuid PRIMARY KEY REFERENCES iam.users(id) ON DELETE RESTRICT,
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce.cart_items (
    id uuid NOT NULL DEFAULT uuidv7() UNIQUE,
    user_id uuid NOT NULL REFERENCES commerce.customer_carts(user_id) ON DELETE CASCADE,
    listing_id uuid NOT NULL REFERENCES catalog.listings(id) ON DELETE RESTRICT,
    product_id uuid NOT NULL REFERENCES catalog.products(id) ON DELETE RESTRICT,
    vendor_id uuid NOT NULL REFERENCES catalog.vendors(id) ON DELETE RESTRICT,
    product_name text NOT NULL CHECK (btrim(product_name) <> ''),
    vendor_name text NOT NULL CHECK (btrim(vendor_name) <> ''),
    vendor_slug text NOT NULL,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
    accepted_offer_id uuid REFERENCES commerce.offers(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, listing_id)
);
CREATE UNIQUE INDEX uq_cart_one_offer_per_vendor ON commerce.cart_items(user_id, vendor_id)
    WHERE accepted_offer_id IS NOT NULL;
CREATE TABLE commerce.cart_promotions (
    user_id uuid NOT NULL REFERENCES commerce.customer_carts(user_id) ON DELETE CASCADE,
    vendor_id uuid NOT NULL REFERENCES catalog.vendors(id) ON DELETE RESTRICT,
    code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
    PRIMARY KEY (user_id, vendor_id)
);
CREATE TABLE commerce.saved_products (
    user_id uuid NOT NULL REFERENCES commerce.customer_carts(user_id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES catalog.products(id) ON DELETE RESTRICT,
    product_name text NOT NULL CHECK (btrim(product_name) <> ''),
    vendor_id uuid NOT NULL REFERENCES catalog.vendors(id) ON DELETE RESTRICT,
    vendor_name text NOT NULL CHECK (btrim(vendor_name) <> ''),
    vendor_slug text NOT NULL CHECK (btrim(vendor_slug) <> ''),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, product_id)
);
CREATE TABLE commerce.vendor_delivery_policies (
    vendor_id uuid PRIMARY KEY REFERENCES catalog.vendors(id) ON DELETE RESTRICT,
    currency text NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
    delivery_fee numeric(12,2) NOT NULL CHECK (delivery_fee >= 0),
    free_delivery_threshold numeric(12,2) CHECK (free_delivery_threshold >= 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE commerce.promotion_codes (
    code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{2,31}$'),
    vendor_id uuid REFERENCES catalog.vendors(id) ON DELETE RESTRICT,
    currency text NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
    discount_kind text NOT NULL CHECK (discount_kind IN ('percent', 'fixed')),
    discount_value numeric(12,2) NOT NULL CHECK (discount_value > 0),
    minimum_subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (minimum_subtotal >= 0),
    maximum_discount numeric(12,2) CHECK (maximum_discount >= 0),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    CHECK (discount_kind <> 'percent' OR discount_value <= 100)
);
CREATE TABLE commerce.cart_checkout_attempts (
    user_id uuid NOT NULL REFERENCES commerce.customer_carts(user_id) ON DELETE RESTRICT,
    idempotency_key uuid NOT NULL,
    vendor_id uuid NOT NULL REFERENCES catalog.vendors(id) ON DELETE RESTRICT,
    input_fingerprint varchar(64) NOT NULL CHECK (input_fingerprint ~ '^[0-9a-f]{64}$'),
    expected_quote varchar(64) NOT NULL CHECK (expected_quote ~ '^[0-9a-f]{64}$'),
    items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array'),
    line_instances jsonb NOT NULL CHECK (jsonb_typeof(line_instances) = 'array'),
    accepted_offer_id uuid REFERENCES commerce.offers(id) ON DELETE RESTRICT,
    promotion_code text,
    order_id uuid REFERENCES commerce.orders(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, idempotency_key)
);
-- No fees or promotional offers are invented or seeded. Existing zero delivery remains the default.
INSERT INTO integration.schema_migrations(migration_id, checksum, postgres_version)
VALUES (:'migration_id', :'migration_checksum', current_setting('server_version'));
\endif
COMMIT;
