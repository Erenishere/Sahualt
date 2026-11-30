-- Review/apply after migration 008, with the schema owner. No LOGIN/password is created.
BEGIN;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sahulat_commerce_runtime' AND NOT rolcanlogin
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
        RAISE EXCEPTION 'Safe existing sahulat_commerce_runtime capability role is required';
    END IF;
END $$;
GRANT SELECT, INSERT, UPDATE ON commerce.customer_carts, commerce.cart_items, commerce.cart_promotions,
    commerce.saved_products, commerce.cart_checkout_attempts TO sahulat_commerce_runtime;
GRANT DELETE ON commerce.cart_items, commerce.cart_promotions, commerce.saved_products TO sahulat_commerce_runtime;
GRANT SELECT ON commerce.vendor_delivery_policies, commerce.promotion_codes TO sahulat_commerce_runtime;
COMMIT;
