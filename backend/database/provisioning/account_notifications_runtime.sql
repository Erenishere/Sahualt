BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sahulat_commerce_runtime' AND NOT rolcanlogin AND NOT rolsuper
  AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Safe existing commerce capability role is required'; END IF;
END $$;
GRANT SELECT(email_verified_at) ON iam.users TO sahulat_commerce_runtime;
GRANT SELECT(updated_at),UPDATE(archived_at) ON iam.customer_addresses TO sahulat_commerce_runtime;
GRANT SELECT,INSERT,DELETE ON commerce.followed_stores TO sahulat_commerce_runtime;
GRANT SELECT ON integration.notification_types,integration.notifications,integration.notification_preferences TO sahulat_commerce_runtime;
GRANT UPDATE(read_at) ON integration.notifications TO sahulat_commerce_runtime;
GRANT INSERT,UPDATE(enabled,updated_at) ON integration.notification_preferences TO sahulat_commerce_runtime;
GRANT EXECUTE ON FUNCTION integration.dispatch_notifications(integer) TO sahulat_commerce_runtime;
COMMIT;
