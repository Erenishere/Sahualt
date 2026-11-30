BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sahulat_commerce_runtime' AND NOT rolcanlogin AND NOT rolsuper
  AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Safe existing commerce capability role is required';
 END IF;
END $$;
GRANT SELECT ON commerce.offer_policy TO sahulat_commerce_runtime;
GRANT SELECT,INSERT ON commerce.offer_rules,commerce.offer_events TO sahulat_commerce_runtime;
GRANT INSERT(idempotency_key,idempotency_fingerprint),UPDATE(offered_price) ON commerce.offers TO sahulat_commerce_runtime;
COMMIT;
