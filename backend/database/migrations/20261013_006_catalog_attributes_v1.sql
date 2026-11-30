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
        WHERE migration_id = '20261011_005_commerce_foundation_v1'
    ) THEN
        RAISE EXCEPTION 'commerce foundation migration 005 is required';
    END IF;
END $$;

CREATE TABLE catalog.attribute_definitions (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    attribute_key text NOT NULL,
    display_name text NOT NULL,
    value_type text NOT NULL,
    is_controlled boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_attribute_definitions_key UNIQUE (attribute_key),
    CONSTRAINT uq_attribute_definitions_id_key UNIQUE (id, attribute_key),
    CONSTRAINT ck_attribute_definitions_key
        CHECK (attribute_key ~ '^[a-z][a-z0-9_]{0,63}$'),
    CONSTRAINT ck_attribute_definitions_display_name
        CHECK (btrim(display_name) <> ''),
    CONSTRAINT ck_attribute_definitions_value_type
        CHECK (value_type IN ('text', 'number', 'boolean')),
    CONSTRAINT ck_attribute_definitions_status
        CHECK (status IN ('active', 'inactive', 'archived'))
);

CREATE TABLE catalog.category_attributes (
    category_id uuid NOT NULL,
    attribute_id uuid NOT NULL,
    value_scope text NOT NULL,
    required_for_publication boolean NOT NULL DEFAULT false,
    filterable boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0,
    PRIMARY KEY (category_id, attribute_id),
    CONSTRAINT fk_category_attributes_category
        FOREIGN KEY (category_id) REFERENCES catalog.categories (id) ON DELETE RESTRICT,
    CONSTRAINT fk_category_attributes_attribute
        FOREIGN KEY (attribute_id) REFERENCES catalog.attribute_definitions (id) ON DELETE RESTRICT,
    CONSTRAINT ck_category_attributes_scope
        CHECK (value_scope IN ('product', 'variant', 'either')),
    CONSTRAINT ck_category_attributes_sort_order
        CHECK (sort_order >= 0)
);

CREATE TABLE catalog.attribute_options (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    attribute_id uuid NOT NULL,
    option_key text NOT NULL,
    display_value text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'active',
    CONSTRAINT uq_attribute_options_key UNIQUE (attribute_id, option_key),
    CONSTRAINT uq_attribute_options_id_attribute UNIQUE (id, attribute_id),
    CONSTRAINT fk_attribute_options_attribute
        FOREIGN KEY (attribute_id) REFERENCES catalog.attribute_definitions (id) ON DELETE RESTRICT,
    CONSTRAINT ck_attribute_options_key
        CHECK (option_key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
    CONSTRAINT ck_attribute_options_display_value
        CHECK (btrim(display_value) <> ''),
    CONSTRAINT ck_attribute_options_sort_order CHECK (sort_order >= 0),
    CONSTRAINT ck_attribute_options_status CHECK (status IN ('active', 'inactive', 'archived'))
);

CREATE TABLE catalog.product_attribute_values (
    product_id uuid NOT NULL,
    attribute_id uuid NOT NULL,
    option_id uuid,
    text_value text,
    number_value numeric(18, 4),
    boolean_value boolean,
    raw_value text,
    provenance text NOT NULL,
    verified_by_user_id uuid,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, attribute_id),
    CONSTRAINT fk_product_attribute_values_product
        FOREIGN KEY (product_id) REFERENCES catalog.products (id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_attribute_values_attribute
        FOREIGN KEY (attribute_id) REFERENCES catalog.attribute_definitions (id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_attribute_values_option
        FOREIGN KEY (option_id, attribute_id)
        REFERENCES catalog.attribute_options (id, attribute_id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_attribute_values_verified_user
        FOREIGN KEY (verified_by_user_id) REFERENCES iam.users (id) ON DELETE SET NULL,
    CONSTRAINT ck_product_attribute_values_single_value
        CHECK (num_nonnulls(option_id, text_value, number_value, boolean_value, raw_value) = 1),
    CONSTRAINT ck_product_attribute_values_nonblank
        CHECK (text_value IS NULL OR btrim(text_value) <> ''),
    CONSTRAINT ck_product_attribute_values_raw_nonblank
        CHECK (raw_value IS NULL OR btrim(raw_value) <> ''),
    CONSTRAINT ck_product_attribute_values_provenance
        CHECK (provenance IN ('vendor_entered', 'vendor_confirmed', 'ai_suggested', 'imported', 'admin_verified'))
);

CREATE TABLE catalog.variant_attribute_values (
    variant_id uuid NOT NULL,
    attribute_id uuid NOT NULL,
    option_id uuid,
    text_value text,
    number_value numeric(18, 4),
    boolean_value boolean,
    raw_value text,
    provenance text NOT NULL,
    verified_by_user_id uuid,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (variant_id, attribute_id),
    CONSTRAINT fk_variant_attribute_values_variant
        FOREIGN KEY (variant_id) REFERENCES catalog.product_variants (id) ON DELETE RESTRICT,
    CONSTRAINT fk_variant_attribute_values_attribute
        FOREIGN KEY (attribute_id) REFERENCES catalog.attribute_definitions (id) ON DELETE RESTRICT,
    CONSTRAINT fk_variant_attribute_values_option
        FOREIGN KEY (option_id, attribute_id)
        REFERENCES catalog.attribute_options (id, attribute_id) ON DELETE RESTRICT,
    CONSTRAINT fk_variant_attribute_values_verified_user
        FOREIGN KEY (verified_by_user_id) REFERENCES iam.users (id) ON DELETE SET NULL,
    CONSTRAINT ck_variant_attribute_values_single_value
        CHECK (num_nonnulls(option_id, text_value, number_value, boolean_value, raw_value) = 1),
    CONSTRAINT ck_variant_attribute_values_nonblank
        CHECK (text_value IS NULL OR btrim(text_value) <> ''),
    CONSTRAINT ck_variant_attribute_values_raw_nonblank
        CHECK (raw_value IS NULL OR btrim(raw_value) <> ''),
    CONSTRAINT ck_variant_attribute_values_provenance
        CHECK (provenance IN ('vendor_entered', 'vendor_confirmed', 'ai_suggested', 'imported', 'admin_verified'))
);

CREATE FUNCTION catalog.enforce_product_attribute_value_scope() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, catalog
AS $$
DECLARE
    product_category_id uuid;
    mapped_scope text;
    expected_type text;
    controlled boolean;
BEGIN
    SELECT p.category_id, ca.value_scope, ad.value_type, ad.is_controlled
      INTO product_category_id, mapped_scope, expected_type, controlled
    FROM catalog.products p
    JOIN catalog.category_attributes ca ON ca.category_id = p.category_id
    JOIN catalog.attribute_definitions ad ON ad.id = ca.attribute_id
    WHERE p.id = NEW.product_id AND ca.attribute_id = NEW.attribute_id
      AND ad.status = 'active';

    IF NOT FOUND OR mapped_scope NOT IN ('product', 'either') THEN
        RAISE EXCEPTION 'attribute is not applicable to this product category'
            USING ERRCODE = '23514';
    END IF;

    IF (NEW.text_value IS NOT NULL AND expected_type <> 'text')
       OR (NEW.number_value IS NOT NULL AND expected_type <> 'number')
       OR (NEW.boolean_value IS NOT NULL AND expected_type <> 'boolean')
       OR (NEW.option_id IS NOT NULL AND expected_type <> 'text')
       OR (controlled AND NEW.option_id IS NULL AND NEW.raw_value IS NULL) THEN
        RAISE EXCEPTION 'attribute value has the wrong type' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION catalog.enforce_variant_attribute_value_scope() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, catalog
AS $$
DECLARE
    product_category_id uuid;
    mapped_scope text;
    expected_type text;
    controlled boolean;
BEGIN
    SELECT p.category_id, ca.value_scope, ad.value_type, ad.is_controlled
      INTO product_category_id, mapped_scope, expected_type, controlled
    FROM catalog.product_variants pv
    JOIN catalog.products p ON p.id = pv.product_id
    JOIN catalog.category_attributes ca ON ca.category_id = p.category_id
    JOIN catalog.attribute_definitions ad ON ad.id = ca.attribute_id
    WHERE pv.id = NEW.variant_id AND ca.attribute_id = NEW.attribute_id
      AND ad.status = 'active';

    IF NOT FOUND OR mapped_scope NOT IN ('variant', 'either') THEN
        RAISE EXCEPTION 'attribute is not applicable to this variant category'
            USING ERRCODE = '23514';
    END IF;

    IF (NEW.text_value IS NOT NULL AND expected_type <> 'text')
       OR (NEW.number_value IS NOT NULL AND expected_type <> 'number')
       OR (NEW.boolean_value IS NOT NULL AND expected_type <> 'boolean')
       OR (NEW.option_id IS NOT NULL AND expected_type <> 'text')
       OR (controlled AND NEW.option_id IS NULL AND NEW.raw_value IS NULL) THEN
        RAISE EXCEPTION 'attribute value has the wrong type' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER trg_product_attribute_value_scope
    BEFORE INSERT OR UPDATE ON catalog.product_attribute_values
    FOR EACH ROW EXECUTE FUNCTION catalog.enforce_product_attribute_value_scope();
CREATE TRIGGER trg_variant_attribute_value_scope
    BEFORE INSERT OR UPDATE ON catalog.variant_attribute_values
    FOR EACH ROW EXECUTE FUNCTION catalog.enforce_variant_attribute_value_scope();

CREATE FUNCTION catalog.product_has_required_attributes(candidate_product_id uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, catalog
AS $$
    SELECT EXISTS (
        SELECT 1 FROM catalog.products p WHERE p.id = candidate_product_id
    ) AND NOT EXISTS (
        SELECT 1
        FROM catalog.products p
        JOIN catalog.category_attributes ca ON ca.category_id = p.category_id
        JOIN catalog.attribute_definitions ad ON ad.id = ca.attribute_id
        WHERE p.id = candidate_product_id
          AND ca.required_for_publication
          AND ad.status = 'active'
          AND (
              (ca.value_scope = 'product' AND NOT EXISTS (
                  SELECT 1 FROM catalog.product_attribute_values value
                  WHERE value.product_id = p.id AND value.attribute_id = ad.id
                    AND value.option_id IS NOT NULL
                    AND EXISTS (
                        SELECT 1 FROM catalog.attribute_options option
                        WHERE option.id = value.option_id AND option.attribute_id = ad.id
                          AND option.status = 'active'
                    )
                    AND value.provenance IN ('vendor_confirmed', 'admin_verified')
              ))
              OR (ca.value_scope = 'variant' AND EXISTS (
                  SELECT 1 FROM catalog.product_variants variant
                  WHERE variant.product_id = p.id AND variant.status = 'active'
                    AND variant.archived_at IS NULL
                    AND NOT EXISTS (
                        SELECT 1 FROM catalog.variant_attribute_values value
                        WHERE value.variant_id = variant.id AND value.attribute_id = ad.id
                          AND value.option_id IS NOT NULL
                          AND EXISTS (
                              SELECT 1 FROM catalog.attribute_options option
                              WHERE option.id = value.option_id AND option.attribute_id = ad.id
                                AND option.status = 'active'
                          )
                          AND value.provenance IN ('vendor_confirmed', 'admin_verified')
                    )
              ))
              OR (ca.value_scope = 'either'
                  AND NOT EXISTS (
                      SELECT 1 FROM catalog.product_attribute_values value
                      WHERE value.product_id = p.id AND value.attribute_id = ad.id
                        AND value.option_id IS NOT NULL
                        AND EXISTS (
                            SELECT 1 FROM catalog.attribute_options option
                            WHERE option.id = value.option_id AND option.attribute_id = ad.id
                              AND option.status = 'active'
                        )
                        AND value.provenance IN ('vendor_confirmed', 'admin_verified')
                  )
                  AND EXISTS (
                      SELECT 1 FROM catalog.product_variants variant
                      WHERE variant.product_id = p.id AND variant.status = 'active'
                        AND variant.archived_at IS NULL
                        AND NOT EXISTS (
                            SELECT 1 FROM catalog.variant_attribute_values value
                            WHERE value.variant_id = variant.id AND value.attribute_id = ad.id
                              AND value.option_id IS NOT NULL
                              AND EXISTS (
                                  SELECT 1 FROM catalog.attribute_options option
                                  WHERE option.id = value.option_id AND option.attribute_id = ad.id
                                    AND option.status = 'active'
                              )
                              AND value.provenance IN ('vendor_confirmed', 'admin_verified')
                        )
                  ))
          )
    )
$$;

REVOKE ALL ON FUNCTION catalog.product_has_required_attributes(uuid) FROM PUBLIC;

CREATE INDEX ix_category_attributes_attribute
    ON catalog.category_attributes (attribute_id, category_id);
CREATE INDEX ix_attribute_options_active
    ON catalog.attribute_options (attribute_id, sort_order, option_key)
    WHERE status = 'active';
CREATE INDEX ix_product_attribute_values_attribute_option
    ON catalog.product_attribute_values (attribute_id, option_id, product_id);
CREATE INDEX ix_variant_attribute_values_attribute_option
    ON catalog.variant_attribute_values (attribute_id, option_id, variant_id);

INSERT INTO catalog.categories (name, slug, sort_order)
VALUES ('Women''s Clothing', 'womens-clothing', 10)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO catalog.categories (parent_id, name, slug, sort_order)
SELECT parent.id, 'Ready-to-Wear', 'ready-to-wear', 30
FROM catalog.categories parent
WHERE parent.slug = 'womens-clothing'
ON CONFLICT (slug) DO NOTHING;

INSERT INTO catalog.categories (parent_id, name, slug, sort_order)
SELECT parent.id, 'Kurta', 'kurta', 10
FROM catalog.categories parent
WHERE parent.slug = 'ready-to-wear'
ON CONFLICT (slug) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM catalog.categories kurta
        JOIN catalog.categories ready ON ready.id = kurta.parent_id
        JOIN catalog.categories womens ON womens.id = ready.parent_id
        WHERE kurta.slug = 'kurta' AND kurta.name = 'Kurta' AND kurta.status = 'active'
          AND ready.slug = 'ready-to-wear' AND ready.status = 'active'
          AND womens.slug = 'womens-clothing' AND womens.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Kurta apparel category conflicts with the existing taxonomy';
    END IF;
END $$;

INSERT INTO catalog.attribute_definitions (attribute_key, display_name, value_type, is_controlled)
VALUES
    ('color', 'Color', 'text', true),
    ('size', 'Size', 'text', true),
    ('fabric', 'Fabric', 'text', true),
    ('embroidery', 'Embroidery', 'text', true),
    ('fit', 'Fit', 'text', true),
    ('occasion', 'Occasion', 'text', true)
ON CONFLICT (attribute_key) DO NOTHING;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM catalog.attribute_definitions
        JOIN (VALUES
            ('color', 'Color'), ('size', 'Size'), ('fabric', 'Fabric'),
            ('embroidery', 'Embroidery'), ('fit', 'Fit'), ('occasion', 'Occasion')
        ) AS expected(attribute_key, display_name)
          USING (attribute_key)
        WHERE value_type <> 'text' OR NOT is_controlled OR status <> 'active'
           OR catalog.attribute_definitions.display_name <> expected.display_name
    ) OR (SELECT count(*) FROM catalog.attribute_definitions
          WHERE attribute_key IN ('color', 'size', 'fabric', 'embroidery', 'fit', 'occasion')) <> 6 THEN
        RAISE EXCEPTION 'Kurta attribute definitions conflict with existing rows';
    END IF;
END $$;

INSERT INTO catalog.category_attributes (
    category_id, attribute_id, value_scope, required_for_publication, filterable, sort_order
)
SELECT c.id, a.id, mapping.value_scope, mapping.required_for_publication, true, mapping.sort_order
FROM catalog.categories c
CROSS JOIN (VALUES
    ('color', 'variant', true, 10),
    ('size', 'variant', true, 20),
    ('fabric', 'product', true, 30),
    ('embroidery', 'product', false, 40),
    ('fit', 'product', false, 50),
    ('occasion', 'product', false, 60)
) AS mapping(attribute_key, value_scope, required_for_publication, sort_order)
JOIN catalog.attribute_definitions a ON a.attribute_key = mapping.attribute_key
WHERE c.slug = 'kurta'
ON CONFLICT (category_id, attribute_id) DO NOTHING;

DO $$
BEGIN
    IF (SELECT count(*) FROM catalog.category_attributes ca
        JOIN catalog.categories c ON c.id = ca.category_id
        WHERE c.slug = 'kurta') <> 6
       OR EXISTS (
            SELECT 1
            FROM catalog.categories c
            CROSS JOIN (VALUES
                ('color', 'variant', true, 10),
                ('size', 'variant', true, 20),
                ('fabric', 'product', true, 30),
                ('embroidery', 'product', false, 40),
                ('fit', 'product', false, 50),
                ('occasion', 'product', false, 60)
            ) AS expected(attribute_key, value_scope, required_for_publication, sort_order)
            JOIN catalog.attribute_definitions ad ON ad.attribute_key = expected.attribute_key
            LEFT JOIN catalog.category_attributes ca
              ON ca.category_id = c.id AND ca.attribute_id = ad.id
            WHERE c.slug = 'kurta'
              AND (ca.attribute_id IS NULL OR ca.value_scope <> expected.value_scope
                   OR ca.required_for_publication <> expected.required_for_publication
                   OR NOT ca.filterable OR ca.sort_order <> expected.sort_order)
       ) THEN
        RAISE EXCEPTION 'Kurta category attribute mappings conflict with existing rows';
    END IF;
END $$;

INSERT INTO catalog.attribute_options (attribute_id, option_key, display_value, sort_order)
SELECT a.id, option.option_key, option.display_value, option.sort_order
FROM catalog.attribute_definitions a
JOIN (VALUES
    ('color', 'black', 'Black', 10), ('color', 'white', 'White', 20),
    ('color', 'blue', 'Blue', 30), ('color', 'navy', 'Navy', 40),
    ('color', 'red', 'Red', 50), ('color', 'green', 'Green', 60),
    ('color', 'pink', 'Pink', 70), ('color', 'beige', 'Beige', 80),
    ('color', 'brown', 'Brown', 90), ('color', 'grey', 'Grey', 100),
    ('color', 'multicolor', 'Multicolor', 110),
    ('size', 'xs', 'XS', 10), ('size', 's', 'S', 20),
    ('size', 'm', 'M', 30), ('size', 'l', 'L', 40),
    ('size', 'xl', 'XL', 50), ('size', 'xxl', 'XXL', 60),
    ('size', 'free-size', 'Free size', 70),
    ('fabric', 'cotton', 'Cotton', 10), ('fabric', 'lawn', 'Lawn', 20),
    ('fabric', 'linen', 'Linen', 30), ('fabric', 'chiffon', 'Chiffon', 40),
    ('fabric', 'silk', 'Silk', 50), ('fabric', 'khaddar', 'Khaddar', 60),
    ('fabric', 'georgette', 'Georgette', 70), ('fabric', 'velvet', 'Velvet', 80),
    ('embroidery', 'none', 'None', 10), ('embroidery', 'thread', 'Thread embroidery', 20),
    ('embroidery', 'mirror', 'Mirror work', 30), ('embroidery', 'zari', 'Zari', 40),
    ('embroidery', 'machine', 'Machine embroidery', 50),
    ('embroidery', 'chikankari', 'Chikankari', 60),
    ('fit', 'regular', 'Regular', 10), ('fit', 'loose', 'Loose', 20),
    ('fit', 'slim', 'Slim', 30), ('fit', 'straight', 'Straight', 40),
    ('occasion', 'casual', 'Casual', 10), ('occasion', 'formal', 'Formal', 20),
    ('occasion', 'festive', 'Festive', 30), ('occasion', 'bridal', 'Bridal', 40)
) AS option(attribute_key, option_key, display_value, sort_order)
    ON option.attribute_key = a.attribute_key
ON CONFLICT (attribute_id, option_key) DO NOTHING;

INSERT INTO integration.schema_migrations (
    migration_id, checksum, postgres_version
) VALUES (
    :'migration_id', :'migration_checksum', current_setting('server_version')
);

\endif
COMMIT;
