\set ON_ERROR_STOP on
BEGIN;
\if :seed
SELECT to_regclass('commerce.offer_events') IS NULL AS needs_backfill \gset
\if :needs_backfill
INSERT INTO iam.users(id,email,email_normalized,password_hash,display_name,status)
VALUES('00000000-0000-0000-0000-000000010001','offer-history-fixture@example.invalid','offer-history-fixture@example.invalid','$argon2id$fixture-only','Offer history fixture','active');
INSERT INTO catalog.vendors(id,display_name,slug,status,created_by_user_id)
VALUES('00000000-0000-0000-0000-000000010002','Offer history fixture','offer-history-fixture','active','00000000-0000-0000-0000-000000010001');
INSERT INTO catalog.products(id,vendor_id,name,description,status,published_at)
VALUES('00000000-0000-0000-0000-000000010003','00000000-0000-0000-0000-000000010002','Offer history fixture','Isolated backfill fixture','published',now());
INSERT INTO catalog.product_variants(id,product_id,variant_code,status,is_default)
VALUES('00000000-0000-0000-0000-000000010004','00000000-0000-0000-0000-000000010003','fixture','active',true);
INSERT INTO catalog.listings(id,variant_id,price,currency,status,availability)
VALUES('00000000-0000-0000-0000-000000010005','00000000-0000-0000-0000-000000010004',1000,'PKR','active','in_stock');
INSERT INTO commerce.offers(id,customer_user_id,vendor_id,listing_id,currency,listed_price,offered_price,counter_price,status,created_at,updated_at,expires_at)
VALUES('00000000-0000-0000-0000-000000010006','00000000-0000-0000-0000-000000010001','00000000-0000-0000-0000-000000010002','00000000-0000-0000-0000-000000010005','PKR',1000,800,900,'countered',now()-interval '1 hour',now()-interval '30 minutes',now()-interval '1 hour'+interval '7 days');
\endif
\else
SELECT EXISTS(SELECT 1 FROM commerce.offers WHERE id='00000000-0000-0000-0000-000000010006') AS has_fixture \gset
\if :has_fixture
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM commerce.offers o JOIN commerce.offer_events e ON e.offer_id=o.id
  WHERE o.id='00000000-0000-0000-0000-000000010006' AND o.product_id='00000000-0000-0000-0000-000000010003'
   AND o.expires_at-o.created_at=interval '7 days' AND e.source='snapshot' AND e.occurred_at=o.updated_at AND e.status='countered' AND e.amount=900) THEN
  RAISE EXCEPTION 'Legacy offer terms/history snapshot changed'; END IF;
 IF (SELECT count(*) FROM commerce.offer_events WHERE offer_id='00000000-0000-0000-0000-000000010006')<>1 THEN
  RAISE EXCEPTION 'Invented legacy negotiation events'; END IF;
END $$;
UPDATE catalog.products SET status='paused' WHERE id='00000000-0000-0000-0000-000000010003';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM commerce.offers WHERE id='00000000-0000-0000-0000-000000010006' AND status='expired') THEN
  RAISE EXCEPTION 'Legacy active offer did not expire on deactivation'; END IF;
END $$;
DELETE FROM integration.outbox_events WHERE aggregate_id='00000000-0000-0000-0000-000000010006';
DELETE FROM commerce.offers WHERE id='00000000-0000-0000-0000-000000010006';
DELETE FROM catalog.listings WHERE id='00000000-0000-0000-0000-000000010005';
DELETE FROM catalog.product_variants WHERE id='00000000-0000-0000-0000-000000010004';
DELETE FROM catalog.products WHERE id='00000000-0000-0000-0000-000000010003';
DELETE FROM catalog.vendors WHERE id='00000000-0000-0000-0000-000000010002';
DELETE FROM iam.users WHERE id='00000000-0000-0000-0000-000000010001';
\endif
\endif
COMMIT;
