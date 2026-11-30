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
 IF NOT EXISTS(SELECT 1 FROM integration.schema_migrations WHERE migration_id='20261113_009_order_experience_v1') THEN RAISE EXCEPTION 'Migration 009 is required'; END IF;
END $$;
LOCK TABLE commerce.offers IN SHARE ROW EXCLUSIVE MODE;
-- One authoritative policy value; each offer snapshots it. Changing the limit is an explicit policy migration.
CREATE TABLE commerce.offer_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), max_rounds integer NOT NULL CHECK(max_rounds BETWEEN 2 AND 10));
INSERT INTO commerce.offer_policy(singleton,max_rounds) VALUES(true,3);
CREATE TABLE commerce.offer_rules(
 id uuid PRIMARY KEY DEFAULT uuidv7(), vendor_id uuid NOT NULL REFERENCES catalog.vendors(id) ON DELETE CASCADE,
 version integer NOT NULL CHECK(version>0), floor_price numeric(12,2), auto_accept_price numeric(12,2),
 currency varchar(3) NOT NULL DEFAULT 'PKR' CHECK(currency='PKR'), valid_from timestamptz NOT NULL DEFAULT now(),
 created_by_user_id uuid NOT NULL REFERENCES iam.users(id),
 CHECK(floor_price IS NULL OR floor_price>0), CHECK(auto_accept_price IS NULL OR auto_accept_price>0),
 CHECK(floor_price IS NULL OR auto_accept_price IS NULL OR auto_accept_price>=floor_price),
 UNIQUE(vendor_id,version), UNIQUE(id,version)
);
ALTER TABLE commerce.offers ADD COLUMN product_id uuid REFERENCES catalog.products(id),
 ADD COLUMN round_no integer NOT NULL DEFAULT 1, ADD COLUMN max_rounds integer,
 ADD COLUMN rule_id uuid, ADD COLUMN rule_version integer,
 ADD COLUMN idempotency_key uuid, ADD COLUMN idempotency_fingerprint text;
UPDATE commerce.offers o SET product_id=pv.product_id,max_rounds=(SELECT max_rounds FROM commerce.offer_policy)
 FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id WHERE l.id=o.listing_id;
ALTER TABLE commerce.offers ALTER COLUMN product_id SET NOT NULL, ALTER COLUMN max_rounds SET NOT NULL,
 ADD CONSTRAINT ck_offer_rounds CHECK(round_no BETWEEN 1 AND max_rounds),
 ADD CONSTRAINT ck_offer_rule_pair CHECK((rule_id IS NULL)=(rule_version IS NULL)),
 ADD CONSTRAINT fk_offer_rule_version FOREIGN KEY(rule_id,rule_version) REFERENCES commerce.offer_rules(id,version),
 ADD CONSTRAINT ck_offer_idempotency CHECK((idempotency_key IS NULL)=(idempotency_fingerprint IS NULL)),
 ADD CONSTRAINT uq_offer_idempotency UNIQUE(customer_user_id,idempotency_key);
CREATE TABLE commerce.offer_events(
 id uuid PRIMARY KEY DEFAULT uuidv7(), offer_id uuid NOT NULL REFERENCES commerce.offers(id) ON DELETE CASCADE,
 actor_user_id uuid, actor text NOT NULL CHECK(actor IN ('buyer','vendor','system')),
 action text NOT NULL, previous_status text, status text NOT NULL, amount numeric(12,2) NOT NULL,
 round_no integer NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 source text NOT NULL CHECK(source IN ('live','snapshot'))
);
CREATE INDEX ix_offer_events_history ON commerce.offer_events(offer_id,occurred_at,id);
INSERT INTO commerce.offer_events(offer_id,actor,action,status,amount,round_no,occurred_at,source)
 SELECT id,'system','snapshot',status,COALESCE(counter_price,offered_price),round_no,updated_at,'snapshot' FROM commerce.offers;
CREATE FUNCTION commerce.prepare_offer_policy() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE product uuid; rule commerce.offer_rules%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN
  SELECT pv.product_id INTO product FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id WHERE l.id=NEW.listing_id;
  PERFORM pg_advisory_xact_lock(hashtextextended('offer-product:'||product::text,0));
  IF NOT EXISTS(SELECT 1 FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id
   JOIN catalog.products p ON p.id=pv.product_id JOIN catalog.vendors v ON v.id=p.vendor_id
   WHERE l.id=NEW.listing_id AND l.status='active' AND l.availability='in_stock' AND pv.status='active' AND p.status='published' AND v.status='active') THEN RETURN NULL; END IF;
  NEW.product_id=product;
  NEW.max_rounds=(SELECT max_rounds FROM commerce.offer_policy WHERE singleton);
  NEW.round_no=1; NEW.expires_at=NEW.created_at+interval '24 hours';
  SELECT * INTO rule FROM commerce.offer_rules WHERE vendor_id=NEW.vendor_id ORDER BY version DESC LIMIT 1;
  NEW.rule_id=rule.id; NEW.rule_version=rule.version;
  IF NEW.status='pending' AND rule.currency=NEW.currency THEN
   IF rule.floor_price IS NOT NULL AND NEW.offered_price<rule.floor_price THEN NEW.status='rejected';
   ELSIF rule.auto_accept_price IS NOT NULL AND NEW.offered_price>=rule.auto_accept_price THEN NEW.status='accepted'; NEW.accepted_at=now(); END IF;
  END IF;
 ELSIF NEW.offered_price IS DISTINCT FROM OLD.offered_price OR NEW.counter_price IS DISTINCT FROM OLD.counter_price THEN
  NEW.round_no=OLD.round_no+1; NEW.expires_at=clock_timestamp()+interval '24 hours';
  IF NEW.round_no>OLD.max_rounds THEN RAISE EXCEPTION 'offer round limit reached' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER trg_offers_policy BEFORE INSERT OR UPDATE ON commerce.offers FOR EACH ROW EXECUTE FUNCTION commerce.prepare_offer_policy();
CREATE FUNCTION commerce.capture_offer_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor_id uuid; actor_name text; event_action text; event_id uuid; prior text; event_status text; step integer; steps integer;
BEGIN
 IF TG_OP='UPDATE' AND NEW.status=OLD.status AND NEW.round_no=OLD.round_no THEN RETURN NEW; END IF;
 actor_id=NULLIF(current_setting('sahulat.actor_id',true),'')::uuid;
 IF NEW.status='converted' AND actor_id IS NULL THEN actor_id=NEW.customer_user_id; END IF;
 actor_name=CASE WHEN actor_id=NEW.customer_user_id THEN 'buyer' WHEN actor_id IS NOT NULL THEN 'vendor' ELSE 'system' END;
 steps=CASE WHEN TG_OP='INSERT' AND NEW.status IN ('accepted','rejected') THEN 2 ELSE 1 END;
 FOR step IN 1..steps LOOP
  event_status=NEW.status;
  IF TG_OP='INSERT' AND step=1 THEN event_action='created'; prior=NULL;
   IF steps=2 THEN event_status='pending'; END IF;
  ELSIF TG_OP='INSERT' THEN event_action=NEW.status; prior='pending'; actor_id=NULL; actor_name='system';
  ELSE prior=OLD.status; event_action=CASE WHEN NEW.round_no>OLD.round_no THEN 'countered' ELSE NEW.status END; END IF;
  INSERT INTO commerce.offer_events(offer_id,actor_user_id,actor,action,previous_status,status,amount,round_no,source)
  VALUES(NEW.id,actor_id,actor_name,event_action,prior,event_status,COALESCE(NEW.counter_price,NEW.offered_price),NEW.round_no,'live') RETURNING id INTO event_id;
  INSERT INTO integration.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  SELECT 'offer_'||event_action,'offer',NEW.id,jsonb_build_object('eventId',event_id,'offerId',NEW.id,'vendorId',NEW.vendor_id,
   'customerUserId',NEW.customer_user_id,'status',event_status,'recipients',COALESCE((SELECT jsonb_agg(DISTINCT x.user_id) FROM (
    SELECT NEW.customer_user_id AS user_id UNION ALL SELECT m.user_id FROM iam.vendor_memberships m
    WHERE m.vendor_id=NEW.vendor_id AND m.status='active' AND m.role IN ('owner','manager','staff')) x),'[]'::jsonb));
 END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER trg_offer_events AFTER INSERT OR UPDATE ON commerce.offers FOR EACH ROW EXECUTE FUNCTION commerce.capture_offer_event();
UPDATE commerce.offers SET status='expired',updated_at=clock_timestamp() WHERE status IN ('pending','countered','accepted') AND expires_at<=now();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM commerce.offers WHERE status IN ('pending','countered','accepted') GROUP BY customer_user_id,product_id HAVING count(*)>1) THEN
  RAISE EXCEPTION 'Resolve existing duplicate active offers per buyer/product before migration; no offer will be silently discarded'; END IF;
END $$;
DROP INDEX commerce.uq_offers_customer_listing_open;
CREATE UNIQUE INDEX uq_offers_customer_product_open ON commerce.offers(customer_user_id,product_id) WHERE status IN ('pending','countered','accepted');
-- Catalog writers cannot update commerce directly. This owner function has only the fixed trigger behavior and no public EXECUTE.
CREATE FUNCTION commerce.expire_unavailable_offers() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target_product uuid;
BEGIN
 IF TG_TABLE_NAME='products' AND NEW.status='published' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='product_variants' AND NEW.status='active' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='vendors' AND NEW.status='active' THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='listings' THEN IF NEW.status='active' AND NEW.availability='in_stock' THEN RETURN NEW; END IF; END IF;
 IF TG_TABLE_NAME='products' THEN target_product=NEW.id;
 ELSIF TG_TABLE_NAME='product_variants' THEN target_product=NEW.product_id;
 ELSIF TG_TABLE_NAME='listings' THEN SELECT product_id INTO target_product FROM catalog.product_variants WHERE id=NEW.variant_id;
 ELSE
  FOR target_product IN SELECT id FROM catalog.products WHERE vendor_id=NEW.id ORDER BY id LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('offer-product:'||target_product::text,0));
  END LOOP;
  target_product=NULL;
 END IF;
 IF target_product IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('offer-product:'||target_product::text,0)); END IF;
 UPDATE commerce.offers o SET status='expired',updated_at=clock_timestamp()
 WHERE o.status IN ('pending','countered','accepted') AND
  ((TG_TABLE_NAME='products' AND o.product_id=NEW.id) OR (TG_TABLE_NAME='vendors' AND o.vendor_id=NEW.id)
   OR (TG_TABLE_NAME='listings' AND o.listing_id=NEW.id) OR (TG_TABLE_NAME='product_variants' AND o.listing_id IN (SELECT id FROM catalog.listings WHERE variant_id=NEW.id)));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION commerce.expire_unavailable_offers() FROM PUBLIC;
CREATE TRIGGER trg_product_offer_expiry AFTER UPDATE OF status ON catalog.products FOR EACH ROW EXECUTE FUNCTION commerce.expire_unavailable_offers();
CREATE TRIGGER trg_variant_offer_expiry AFTER UPDATE OF status ON catalog.product_variants FOR EACH ROW EXECUTE FUNCTION commerce.expire_unavailable_offers();
CREATE TRIGGER trg_vendor_offer_expiry AFTER UPDATE OF status ON catalog.vendors FOR EACH ROW EXECUTE FUNCTION commerce.expire_unavailable_offers();
CREATE TRIGGER trg_listing_offer_expiry AFTER UPDATE OF status,availability ON catalog.listings FOR EACH ROW EXECUTE FUNCTION commerce.expire_unavailable_offers();
INSERT INTO integration.schema_migrations(migration_id,checksum,postgres_version)
VALUES(:'migration_id',:'migration_checksum',current_setting('server_version'));
\endif
COMMIT;
