\set ON_ERROR_STOP on

-- Rollback-only catalog attribute, publication, and listing eligibility smoke.
-- Run against an isolated development database after migrations 001-006.
BEGIN;

DO $$
<<fixture>>
DECLARE
    kurta_category_id uuid;
    user_id uuid;
    vendor_id uuid;
    product_id uuid;
    good_product_id uuid;
    fabric_attribute_id uuid;
    embroidery_attribute_id uuid;
    color_attribute_id uuid;
    size_attribute_id uuid;
    cotton_option_id uuid;
    black_option_id uuid;
    size_s_option_id uuid;
    size_m_option_id uuid;
    size_xl_option_id uuid;
    size_xxl_option_id uuid;
    variant_id uuid;
    listing_id uuid;
    bad_scope_rejected boolean := false;
    uncontrolled_value_rejected boolean := false;
    eligible_listing_id uuid;
    expected_listing_id uuid;
BEGIN
    SELECT id INTO kurta_category_id FROM catalog.categories
    WHERE slug = 'kurta' AND status = 'active';
    SELECT id INTO fabric_attribute_id FROM catalog.attribute_definitions WHERE attribute_key = 'fabric';
    SELECT id INTO embroidery_attribute_id FROM catalog.attribute_definitions WHERE attribute_key = 'embroidery';
    SELECT id INTO color_attribute_id FROM catalog.attribute_definitions WHERE attribute_key = 'color';
    SELECT id INTO size_attribute_id FROM catalog.attribute_definitions WHERE attribute_key = 'size';
    SELECT id INTO cotton_option_id FROM catalog.attribute_options
    WHERE attribute_id = fabric_attribute_id AND option_key = 'cotton' AND status = 'active';
    SELECT id INTO black_option_id FROM catalog.attribute_options
    WHERE attribute_id = color_attribute_id AND option_key = 'black' AND status = 'active';
    SELECT id INTO size_s_option_id FROM catalog.attribute_options
    WHERE attribute_id = size_attribute_id AND option_key = 's' AND status = 'active';
    SELECT id INTO size_m_option_id FROM catalog.attribute_options
    WHERE attribute_id = size_attribute_id AND option_key = 'm' AND status = 'active';
    SELECT id INTO size_xl_option_id FROM catalog.attribute_options
    WHERE attribute_id = size_attribute_id AND option_key = 'xl' AND status = 'active';
    SELECT id INTO size_xxl_option_id FROM catalog.attribute_options
    WHERE attribute_id = size_attribute_id AND option_key = 'xxl' AND status = 'active';

    IF kurta_category_id IS NULL OR fabric_attribute_id IS NULL OR color_attribute_id IS NULL
       OR size_attribute_id IS NULL OR cotton_option_id IS NULL OR black_option_id IS NULL
       OR size_s_option_id IS NULL OR size_m_option_id IS NULL
       OR size_xl_option_id IS NULL OR size_xxl_option_id IS NULL THEN
        RAISE EXCEPTION 'Kurta category attribute seed is incomplete';
    END IF;

    INSERT INTO iam.users (
        email, email_normalized, password_hash, display_name, status
    ) VALUES (
        'catalog-attributes-smoke@example.test', 'catalog-attributes-smoke@example.test',
        '$argon2id$smoke-test-only', 'Catalog Attribute Smoke', 'active'
    ) RETURNING id INTO user_id;
    INSERT INTO catalog.vendors (display_name, slug, status, created_by_user_id)
    VALUES ('Attribute Smoke Vendor', 'attribute-smoke-vendor', 'active', user_id)
    RETURNING id INTO vendor_id;
    INSERT INTO iam.vendor_memberships (vendor_id, user_id, role, status)
    VALUES (vendor_id, user_id, 'owner', 'active');

    INSERT INTO catalog.products (vendor_id, category_id, name, description, status)
    VALUES (vendor_id, kurta_category_id, 'Filter correctness smoke', 'Synthetic rollback-only fixture', 'draft')
    RETURNING id INTO product_id;
    IF catalog.product_has_required_attributes(product_id) THEN
        RAISE EXCEPTION 'Incomplete product unexpectedly satisfies publication attributes';
    END IF;
    INSERT INTO catalog.product_attribute_values (
        product_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES (product_id, fabric_attribute_id, cotton_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.product_attribute_values (
        product_id, attribute_id, raw_value, provenance
    ) VALUES (product_id, embroidery_attribute_id, 'hand-finished beadwork', 'vendor_entered');
    IF NOT EXISTS (
        SELECT 1 FROM catalog.product_attribute_values value
        WHERE value.product_id = fixture.product_id AND value.attribute_id = embroidery_attribute_id
          AND raw_value = 'hand-finished beadwork' AND provenance = 'vendor_entered'
          AND verified_by_user_id IS NULL
    ) THEN
        RAISE EXCEPTION 'Unknown attribute value was not preserved with unverified provenance';
    END IF;

    -- Fabric is product-level and must be rejected on a variant.
    INSERT INTO catalog.product_variants (product_id, variant_code, color, size, status, is_default)
    VALUES (product_id, 'black-small-smoke', 'black', 'S', 'active', true)
    RETURNING id INTO variant_id;
    BEGIN
        INSERT INTO catalog.variant_attribute_values (
            variant_id, attribute_id, text_value, provenance
        ) VALUES (variant_id, color_attribute_id, 'black', 'vendor_entered');
    EXCEPTION WHEN check_violation THEN
        uncontrolled_value_rejected := true;
    END;
    IF NOT uncontrolled_value_rejected THEN
        RAISE EXCEPTION 'A controlled attribute accepted a free-form typed value';
    END IF;
    BEGIN
        INSERT INTO catalog.variant_attribute_values (
            variant_id, attribute_id, option_id, provenance, verified_by_user_id
        ) VALUES (variant_id, fabric_attribute_id, cotton_option_id, 'vendor_confirmed', user_id);
    EXCEPTION WHEN check_violation THEN
        bad_scope_rejected := true;
    END;
    IF NOT bad_scope_rejected THEN
        RAISE EXCEPTION 'Product-only attribute was accepted on a variant';
    END IF;

    INSERT INTO catalog.variant_attribute_values (
        variant_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES
        (variant_id, color_attribute_id, black_option_id, 'vendor_confirmed', user_id),
        (variant_id, size_attribute_id, size_s_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.listings (variant_id, price, currency, availability, status)
    VALUES (variant_id, 3999, 'PKR', 'in_stock', 'active')
    RETURNING id INTO listing_id;
    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
    VALUES (listing_id, 10);

    INSERT INTO catalog.product_variants (product_id, variant_code, color, size, status)
    VALUES (product_id, 'black-medium-smoke', 'black', 'M', 'active')
    RETURNING id INTO variant_id;
    INSERT INTO catalog.variant_attribute_values (
        variant_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES
        (variant_id, color_attribute_id, black_option_id, 'vendor_confirmed', user_id),
        (variant_id, size_attribute_id, size_m_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.listings (variant_id, price, currency, availability, status)
    VALUES (variant_id, 6000, 'PKR', 'in_stock', 'active')
    RETURNING id INTO listing_id;
    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
    VALUES (listing_id, 6);

    INSERT INTO catalog.product_variants (product_id, variant_code, color, size, status)
    VALUES (product_id, 'black-xl-smoke', 'black', 'XL', 'active')
    RETURNING id INTO variant_id;
    INSERT INTO catalog.variant_attribute_values (
        variant_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES
        (variant_id, color_attribute_id, black_option_id, 'vendor_confirmed', user_id),
        (variant_id, size_attribute_id, size_xl_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.listings (variant_id, price, currency, availability, status)
    VALUES (variant_id, 4500, 'PKR', 'in_stock', 'active')
    RETURNING id INTO listing_id;
    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
    VALUES (listing_id, NULL);

    INSERT INTO catalog.product_variants (product_id, variant_code, color, size, status)
    VALUES (product_id, 'black-xxl-smoke', 'black', 'XXL', 'active')
    RETURNING id INTO variant_id;
    INSERT INTO catalog.variant_attribute_values (
        variant_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES
        (variant_id, color_attribute_id, black_option_id, 'vendor_confirmed', user_id),
        (variant_id, size_attribute_id, size_xxl_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.listings (variant_id, price, currency, availability, status)
    VALUES (variant_id, 4500, 'PKR', 'out_of_stock', 'active')
    RETURNING id INTO listing_id;
    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
    VALUES (listing_id, 0);

    IF NOT catalog.product_has_required_attributes(product_id) THEN
        RAISE EXCEPTION 'Complete controlled product and variant values did not satisfy publication';
    END IF;

    -- A medium variant at PKR 6,000 cannot qualify because its small sibling is cheaper.
    SELECT l.id INTO eligible_listing_id
    FROM catalog.product_variants pv
    JOIN catalog.listings l ON l.variant_id = pv.id
    JOIN catalog.variant_attribute_values size_value
      ON size_value.variant_id = pv.id AND size_value.attribute_id = size_attribute_id
    WHERE pv.product_id = fixture.product_id AND size_value.option_id = size_m_option_id
      AND l.currency = 'PKR' AND l.price <= 5000 AND l.status = 'active'
    LIMIT 1;
    IF eligible_listing_id IS NOT NULL THEN
        RAISE EXCEPTION 'A different, cheaper variant incorrectly satisfied the medium price filter';
    END IF;

    -- Unknown and zero stock do not satisfy confirmed in-stock eligibility.
    SELECT l.id INTO eligible_listing_id
    FROM catalog.product_variants pv
    JOIN catalog.listings l ON l.variant_id = pv.id
    JOIN inventory.inventory_balances i ON i.listing_id = l.id
    JOIN catalog.variant_attribute_values size_value
      ON size_value.variant_id = pv.id AND size_value.attribute_id = size_attribute_id
    WHERE pv.product_id = fixture.product_id AND size_value.option_id IN (size_xl_option_id, size_xxl_option_id)
      AND l.availability = 'in_stock' AND i.on_hand_quantity IS NOT NULL
      AND i.on_hand_quantity - i.reserved_quantity > 0;
    IF eligible_listing_id IS NOT NULL THEN
        RAISE EXCEPTION 'Unknown or zero inventory incorrectly qualified as confirmed in stock';
    END IF;

    INSERT INTO catalog.products (vendor_id, category_id, name, description, status)
    VALUES (vendor_id, kurta_category_id, 'Matching medium smoke', 'Synthetic rollback-only fixture', 'draft')
    RETURNING id INTO good_product_id;
    INSERT INTO catalog.product_attribute_values (
        product_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES (good_product_id, fabric_attribute_id, cotton_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.product_variants (product_id, variant_code, color, size, status, is_default)
    VALUES (good_product_id, 'black-medium-good-smoke', 'black', 'M', 'active', true)
    RETURNING id INTO variant_id;
    INSERT INTO catalog.variant_attribute_values (
        variant_id, attribute_id, option_id, provenance, verified_by_user_id
    ) VALUES
        (variant_id, color_attribute_id, black_option_id, 'vendor_confirmed', user_id),
        (variant_id, size_attribute_id, size_m_option_id, 'vendor_confirmed', user_id);
    INSERT INTO catalog.listings (variant_id, price, currency, availability, status)
    VALUES (variant_id, 4499, 'PKR', 'in_stock', 'active')
    RETURNING id INTO expected_listing_id;
    INSERT INTO inventory.inventory_balances (listing_id, on_hand_quantity)
    VALUES (expected_listing_id, 6);

    SELECT l.id INTO eligible_listing_id
    FROM catalog.product_variants pv
    JOIN catalog.listings l ON l.variant_id = pv.id
    JOIN inventory.inventory_balances i ON i.listing_id = l.id
    JOIN catalog.variant_attribute_values color_value
      ON color_value.variant_id = pv.id AND color_value.attribute_id = color_attribute_id
    JOIN catalog.variant_attribute_values size_value
      ON size_value.variant_id = pv.id AND size_value.attribute_id = size_attribute_id
    WHERE pv.product_id IN (fixture.product_id, good_product_id)
      AND color_value.option_id = black_option_id AND size_value.option_id = size_m_option_id
      AND l.currency = 'PKR' AND l.price <= 5000 AND l.availability = 'in_stock'
      AND i.on_hand_quantity IS NOT NULL AND i.on_hand_quantity - i.reserved_quantity > 0
    ORDER BY l.price, l.id
    LIMIT 1;
    IF eligible_listing_id IS DISTINCT FROM expected_listing_id THEN
        RAISE EXCEPTION 'Search did not return the matching eligible listing and variant';
    END IF;
END $$;

ROLLBACK;
