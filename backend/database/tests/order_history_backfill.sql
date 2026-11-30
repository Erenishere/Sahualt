\set ON_ERROR_STOP on
BEGIN;
\if :seed
SELECT to_regclass('commerce.order_events') IS NULL AS needs_backfill \gset
\if :needs_backfill
INSERT INTO iam.users(id,email,email_normalized,password_hash,display_name,status)
VALUES('00000000-0000-0000-0000-000000009001','history-backfill@example.invalid','history-backfill@example.invalid','$argon2id$fixture-only','History backfill fixture','active');
INSERT INTO catalog.vendors(id,display_name,slug,status,created_by_user_id)
VALUES('00000000-0000-0000-0000-000000009002','History backfill fixture','history-backfill-fixture','active','00000000-0000-0000-0000-000000009001');
INSERT INTO commerce.orders(id,customer_user_id,vendor_id,idempotency_key,idempotency_fingerprint,status,payment_method,payment_status,currency,subtotal,total,delivery_name,delivery_phone,delivery_address_line1,delivery_city,placed_at,updated_at,cancelled_at)
SELECT id,'00000000-0000-0000-0000-000000009001','00000000-0000-0000-0000-000000009002',id,repeat('f',64),status,'cash_on_delivery','cod_due','PKR',1000,1000,'Fixture','03001234567','Isolated address','Lahore','2026-01-01T00:00:00Z',updated_at,CASE WHEN status='cancelled' THEN updated_at ELSE NULL END
FROM (VALUES('00000000-0000-0000-0000-000000009003'::uuid,'processing','2026-01-03T00:00:00Z'::timestamptz),('00000000-0000-0000-0000-000000009004'::uuid,'cancelled','2026-01-04T00:00:00Z'::timestamptz)) rows(id,status,updated_at);
INSERT INTO audit.audit_log(entity_type,entity_id,action,created_at)
SELECT 'order','00000000-0000-0000-0000-000000009003',action,created_at
FROM (VALUES('order.placed','2026-01-01T00:00:00Z'::timestamptz),('order.confirmed','2026-01-02T00:00:00Z'::timestamptz),('order.processing','2026-01-03T00:00:00Z'::timestamptz)) events(action,created_at);
\endif
\else
SELECT EXISTS(SELECT 1 FROM iam.users WHERE id='00000000-0000-0000-0000-000000009001') AS has_fixture \gset
\if :has_fixture
DO $$ BEGIN
  IF (SELECT count(*) FROM commerce.order_events WHERE order_id='00000000-0000-0000-0000-000000009003' AND source='audit')<>3
    OR NOT EXISTS(SELECT 1 FROM commerce.order_events WHERE order_id='00000000-0000-0000-0000-000000009003' AND status='confirmed' AND occurred_at='2026-01-02T00:00:00Z')
    OR (SELECT count(*) FROM commerce.order_events WHERE order_id='00000000-0000-0000-0000-000000009004' AND source='snapshot')<>2 THEN
      RAISE EXCEPTION 'Historical timestamps or explicit legacy coverage failed';
  END IF;
END $$;
UPDATE commerce.orders SET status='shipped' WHERE id='00000000-0000-0000-0000-000000009003';
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM commerce.order_events WHERE order_id='00000000-0000-0000-0000-000000009003' AND status='shipped' AND source='live') THEN
    RAISE EXCEPTION 'Status event trigger failed';
  END IF;
END $$;
DELETE FROM audit.audit_log WHERE entity_type='order' AND entity_id IN ('00000000-0000-0000-0000-000000009003','00000000-0000-0000-0000-000000009004');
DELETE FROM commerce.orders WHERE id IN ('00000000-0000-0000-0000-000000009003','00000000-0000-0000-0000-000000009004');
DELETE FROM catalog.vendors WHERE id='00000000-0000-0000-0000-000000009002';
DELETE FROM iam.users WHERE id='00000000-0000-0000-0000-000000009001';
\echo 'Order history backfill, snapshot coverage and live trigger verified.'
\endif
\endif
COMMIT;
