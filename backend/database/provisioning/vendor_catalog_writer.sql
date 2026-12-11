-- Apply after catalog-core migration 001 as the schema owner. Grant this
-- NOLOGIN capability role to a dedicated non-superuser LOGIN outside this file.
BEGIN;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahulat_catalog_writer') THEN
        CREATE ROLE sahulat_catalog_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;

    IF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'sahulat_catalog_writer'
          AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
    ) THEN
        RAISE EXCEPTION 'sahulat_catalog_writer has unsafe role attributes';
    END IF;

    EXECUTE format('GRANT CONNECT ON DATABASE %I TO sahulat_catalog_writer', current_database());
END $$;

GRANT USAGE ON SCHEMA iam, catalog, inventory, search TO sahulat_catalog_writer;
GRANT SELECT (id, status) ON iam.users TO sahulat_catalog_writer;
GRANT SELECT (vendor_id, user_id, status, role) ON iam.vendor_memberships TO sahulat_catalog_writer;
GRANT SELECT (id, status) ON catalog.vendors TO sahulat_catalog_writer;
GRANT INSERT (id, vendor_id, name, description, category_id, status, created_by_user_id, updated_by_user_id),
      UPDATE (name, description, category_id, status, published_at, archived_at, updated_by_user_id, updated_at),
      SELECT (id, vendor_id, category_id, name, description, status, archived_at, created_by_user_id) ON catalog.products TO sahulat_catalog_writer;
GRANT SELECT (id, status) ON catalog.categories TO sahulat_catalog_writer;
GRANT INSERT (product_id, variant_code, sku, color, size, status, is_default),
      UPDATE (variant_code, sku, color, size, updated_at),
      SELECT (id, product_id, status, is_default, archived_at) ON catalog.product_variants TO sahulat_catalog_writer;
GRANT INSERT (variant_id, price, currency, availability, allow_customer_offers, status),
      UPDATE (status, price, currency, availability, allow_customer_offers, updated_at),
      SELECT (id, variant_id, price, currency, availability, allow_customer_offers, status, archived_at) ON catalog.listings TO sahulat_catalog_writer;
GRANT INSERT (product_id, storage_key, mime_type, width, height, sha256, status, is_primary, sort_order),
      UPDATE (status, archived_at, updated_at, is_primary, sort_order),
      SELECT (id, product_id, variant_id, storage_key, status, is_primary, sort_order, archived_at)
      ON catalog.product_images TO sahulat_catalog_writer;
GRANT INSERT (listing_id, on_hand_quantity),
      UPDATE (on_hand_quantity, updated_at),
      SELECT (listing_id, on_hand_quantity, reserved_quantity)
      ON inventory.inventory_balances TO sahulat_catalog_writer;
GRANT SELECT (id, attribute_key, display_name, value_type, is_controlled, status)
      ON catalog.attribute_definitions TO sahulat_catalog_writer;
GRANT SELECT (category_id, attribute_id, value_scope, required_for_publication, filterable, sort_order)
      ON catalog.category_attributes TO sahulat_catalog_writer;
GRANT SELECT (id, attribute_id, option_key, display_value, sort_order, status)
      ON catalog.attribute_options TO sahulat_catalog_writer;
GRANT SELECT, INSERT, UPDATE, DELETE ON catalog.product_attribute_values TO sahulat_catalog_writer;
GRANT SELECT, INSERT, UPDATE, DELETE ON catalog.variant_attribute_values TO sahulat_catalog_writer;
GRANT SELECT, INSERT, UPDATE ON search.experimental_fashionclip_image_index_v1
    TO sahulat_catalog_writer;
DO $$ BEGIN
 IF to_regprocedure('search.record_search_v1(uuid,text,boolean,boolean,boolean,uuid[])') IS NOT NULL THEN
  GRANT EXECUTE ON FUNCTION search.record_search_v1(uuid,text,boolean,boolean,boolean,uuid[]),
      search.record_search_click_v1(uuid,uuid) TO sahulat_catalog_writer;
 END IF;
 IF to_regprocedure('search.purge_search_telemetry_v1(integer,integer)') IS NOT NULL THEN
  GRANT EXECUTE ON FUNCTION search.purge_search_telemetry_v1(integer,integer) TO sahulat_catalog_writer;
 END IF;
END $$;
GRANT SELECT (id, product_id, storage_key, mime_type, sha256, status, archived_at)
    ON catalog.product_images TO sahulat_catalog_writer;
GRANT EXECUTE ON FUNCTION catalog.product_has_required_attributes(uuid) TO sahulat_catalog_writer;

GRANT UPDATE (display_name, description, allow_customer_offers, updated_at)
    ON catalog.vendors TO sahulat_catalog_writer;
GRANT USAGE ON SCHEMA audit TO sahulat_catalog_writer;
GRANT INSERT (actor_user_id, vendor_id, entity_type, entity_id, action, after_data)
    ON audit.audit_log TO sahulat_catalog_writer;

GRANT SELECT (id, display_name, email_normalized) ON iam.users TO sahulat_catalog_writer;
GRANT SELECT (updated_at), INSERT (vendor_id, user_id, role, status), UPDATE (role, status, updated_at)
    ON iam.vendor_memberships TO sahulat_catalog_writer;
GRANT SELECT (display_name) ON catalog.vendors TO sahulat_catalog_writer;
DO $$ BEGIN
    IF to_regclass('catalog.public_product_reviews') IS NOT NULL THEN
        GRANT SELECT (city, logo_url, banner_url, policies) ON catalog.vendors TO sahulat_catalog_writer;
        GRANT UPDATE (city, logo_url, banner_url, policies) ON catalog.vendors TO sahulat_catalog_writer;
    END IF;
END $$;
COMMIT;
