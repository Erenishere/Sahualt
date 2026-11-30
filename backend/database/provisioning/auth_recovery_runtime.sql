BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sahulat_identity_reader' AND NOT rolcanlogin AND NOT rolsuper
  AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls) THEN
  RAISE EXCEPTION 'Safe existing identity capability role is required'; END IF;
END $$;
GRANT EXECUTE ON FUNCTION iam.issue_password_reset(text,bytea),iam.complete_password_reset(bytea,text),iam.revoke_password_reset(bytea) TO sahulat_identity_reader;
-- No reset-table access or general password UPDATE is granted to the login role.
COMMIT;
