\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
    active_images bigint;
    queued_images bigint;
    public_select_grant boolean;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector')
       OR to_regclass('search.experimental_fashionclip_image_index_v1') IS NULL THEN
        RAISE EXCEPTION 'FashionCLIP image index or pgvector extension is missing';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'search' AND indexname = 'ix_fashionclip_image_index_vector_v1'
          AND indexdef ILIKE '%USING hnsw%vector_cosine_ops%'
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'tr_product_images_fashionclip_index_v1' AND tgenabled <> 'D'
    ) THEN
        RAISE EXCEPTION 'FashionCLIP vector index or image lifecycle trigger is missing';
    END IF;
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'search.experimental_fashionclip_image_index_v1'::regclass
          AND NOT convalidated
    ) THEN
        RAISE EXCEPTION 'FashionCLIP index contains an unvalidated constraint';
    END IF;
    SELECT count(*) INTO active_images FROM catalog.product_images
    WHERE status = 'active' AND archived_at IS NULL;
    SELECT count(*) INTO queued_images FROM search.experimental_fashionclip_image_index_v1 e
    JOIN catalog.product_images im ON im.id = e.image_id
    WHERE im.status = 'active' AND im.archived_at IS NULL;
    IF active_images <> queued_images THEN
        RAISE EXCEPTION 'Active product images are missing FashionCLIP queue rows';
    END IF;
    SELECT EXISTS (
        SELECT 1 FROM pg_class relation
        JOIN pg_namespace schema ON schema.oid = relation.relnamespace
        CROSS JOIN LATERAL aclexplode(COALESCE(relation.relacl, acldefault('r', relation.relowner))) acl
        WHERE schema.nspname = 'search'
          AND relation.relname = 'experimental_fashionclip_image_index_v1'
          AND acl.grantee = 0 AND acl.privilege_type = 'SELECT'
    ) INTO public_select_grant;
    IF public_select_grant THEN
        RAISE EXCEPTION 'FashionCLIP index must not grant customer-independent access to PUBLIC';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahulat_catalog_writer')
       AND (NOT has_schema_privilege('sahulat_catalog_writer', 'search', 'USAGE')
            OR NOT has_table_privilege('sahulat_catalog_writer',
                'search.experimental_fashionclip_image_index_v1', 'SELECT,INSERT,UPDATE')) THEN
        RAISE EXCEPTION 'Catalog writer privileges for FashionCLIP indexing are incomplete';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahulat_assistant_reader')
       AND (NOT has_schema_privilege('sahulat_assistant_reader', 'search', 'USAGE')
            OR NOT has_table_privilege('sahulat_assistant_reader',
                'search.experimental_fashionclip_image_index_v1', 'SELECT')) THEN
        RAISE EXCEPTION 'Assistant reader privileges for FashionCLIP search are incomplete';
    END IF;
END $$;

ROLLBACK;
