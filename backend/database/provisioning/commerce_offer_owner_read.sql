-- Enables the existing own-listing offer guard; no write privilege is added.
BEGIN;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sahulat_commerce_runtime'
        AND NOT rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls) THEN
        RAISE EXCEPTION 'Safe existing commerce capability role is required';
    END IF;
END $$;
GRANT SELECT (created_by_user_id) ON catalog.vendors TO sahulat_commerce_runtime;
COMMIT;
