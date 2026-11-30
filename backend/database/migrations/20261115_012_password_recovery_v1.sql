\set ON_ERROR_STOP on
\if :{?migration_id}
\else
  \quit 2
\endif
\if :{?migration_checksum}
\else
  \quit 2
\endif
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sahulat_ai.schema_migrations', 0));
SELECT EXISTS(SELECT 1 FROM integration.schema_migrations WHERE migration_id=:'migration_id') AS migration_applied \gset
\if :migration_applied
  SELECT checksum=:'migration_checksum' AS migration_checksum_matches FROM integration.schema_migrations WHERE migration_id=:'migration_id' \gset
  \if :migration_checksum_matches
    \echo 'Migration already applied with matching checksum:' :migration_id
  \else
    ROLLBACK;
    \quit 3
  \endif
\else


DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM integration.schema_migrations WHERE migration_id='20261114_011_account_notifications_v1') THEN RAISE EXCEPTION 'Migration 011 is required'; END IF;
END $$;
CREATE TABLE iam.password_resets (
 user_id uuid PRIMARY KEY REFERENCES iam.users(id) ON DELETE CASCADE,
 token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL CHECK(expires_at>requested_at)
);
CREATE FUNCTION iam.issue_password_reset(address text, digest bytea) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid; recipient text;
BEGIN
 IF address IS NULL OR length(address)>254 OR digest IS NULL OR octet_length(digest)<>32 THEN RETURN NULL; END IF;
 SELECT id,email INTO target,recipient FROM iam.users WHERE email_normalized=address AND status='active' AND email_verified_at IS NOT NULL FOR UPDATE;
 IF target IS NULL THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM iam.password_resets WHERE user_id=target AND requested_at>clock_timestamp()-interval '60 seconds') THEN RETURN NULL; END IF;
 INSERT INTO iam.password_resets(user_id,token_hash,expires_at) VALUES(target,digest,clock_timestamp()+interval '30 minutes')
 ON CONFLICT(user_id) DO UPDATE SET token_hash=EXCLUDED.token_hash,requested_at=clock_timestamp(),expires_at=EXCLUDED.expires_at;
 RETURN recipient;
END $$;
CREATE FUNCTION iam.complete_password_reset(digest bytea, new_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid;
BEGIN
 IF digest IS NULL OR octet_length(digest)<>32 OR new_hash IS NULL OR new_hash NOT LIKE '$argon2id$%' OR length(new_hash)>1024 THEN RETURN false; END IF;
 SELECT u.id INTO target FROM iam.users u JOIN iam.password_resets r ON r.user_id=u.id
 WHERE r.token_hash=digest AND u.status='active' AND u.email_verified_at IS NOT NULL FOR UPDATE OF u;
 IF target IS NULL THEN RETURN false; END IF;
 -- Recheck after acquiring the user lock: a concurrent reset may have consumed this link.
 PERFORM 1 FROM iam.password_resets WHERE user_id=target AND token_hash=digest AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE iam.users SET password_hash=new_hash,updated_at=clock_timestamp() WHERE id=target;
 DELETE FROM iam.password_resets WHERE user_id=target;
 RETURN true;
END $$;
CREATE FUNCTION iam.revoke_password_reset(digest bytea) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM iam.password_resets WHERE token_hash=digest
$$;
CREATE FUNCTION iam.invalidate_password_reset() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM iam.password_resets WHERE user_id=NEW.id;
 RETURN NEW;
END $$;
CREATE TRIGGER trg_password_reset_invalidation AFTER UPDATE OF password_hash ON iam.users
 FOR EACH ROW WHEN(OLD.password_hash IS DISTINCT FROM NEW.password_hash) EXECUTE FUNCTION iam.invalidate_password_reset();
REVOKE ALL ON FUNCTION iam.issue_password_reset(text,bytea),iam.complete_password_reset(bytea,text),iam.revoke_password_reset(bytea),iam.invalidate_password_reset() FROM PUBLIC;
INSERT INTO integration.schema_migrations(migration_id,checksum,postgres_version)
VALUES(:'migration_id',:'migration_checksum',current_setting('server_version'));
\endif
COMMIT;
