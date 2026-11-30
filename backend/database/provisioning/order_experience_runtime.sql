BEGIN;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sahulat_commerce_runtime' AND NOT rolcanlogin
    AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
    RAISE EXCEPTION 'Safe existing commerce capability role is required';
  END IF;
END $$;
GRANT SELECT,INSERT ON commerce.order_events,commerce.product_reviews,commerce.payment_events TO sahulat_commerce_runtime;
GRANT SELECT,INSERT,UPDATE ON commerce.shipments TO sahulat_commerce_runtime;
COMMIT;
