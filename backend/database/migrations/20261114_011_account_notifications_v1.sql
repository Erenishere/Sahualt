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
 IF NOT EXISTS(SELECT 1 FROM integration.schema_migrations WHERE migration_id='20261114_010_controlled_offers_v1') THEN RAISE EXCEPTION 'Migration 010 is required'; END IF;
END $$;
CREATE TABLE commerce.followed_stores(
 user_id uuid NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
 vendor_id uuid NOT NULL REFERENCES catalog.vendors(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,vendor_id)
);
CREATE TABLE integration.notification_types(type text PRIMARY KEY);
INSERT INTO integration.notification_types(type) VALUES
 ('offer_created'),('offer_countered'),('offer_accepted'),('offer_rejected'),('offer_expired'),
 ('order_confirmed'),('order_shipped'),('order_delivered'),('order_cancelled'),('low_stock');
CREATE TABLE integration.notification_preferences(
 user_id uuid NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
 event_type text NOT NULL REFERENCES integration.notification_types(type),
 channel text NOT NULL DEFAULT 'in_app' CHECK(channel='in_app'),
 enabled boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,event_type,channel)
);
CREATE TABLE integration.notification_receipts(
 source_event_id uuid PRIMARY KEY REFERENCES integration.outbox_events(id) ON DELETE CASCADE,
 processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE integration.notifications(
 id uuid PRIMARY KEY DEFAULT uuidv7(), user_id uuid NOT NULL REFERENCES iam.users(id) ON DELETE CASCADE,
 source_event_id uuid NOT NULL REFERENCES integration.outbox_events(id) ON DELETE CASCADE,
 type text NOT NULL REFERENCES integration.notification_types(type),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 150),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 500),
 target_path text NOT NULL CHECK(target_path LIKE '/%' AND target_path NOT LIKE '//%' AND length(target_path)<=250),
 occurred_at timestamptz NOT NULL, delivered_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 UNIQUE(source_event_id,user_id)
);
CREATE INDEX ix_notifications_inbox ON integration.notifications(user_id,(read_at IS NOT NULL),occurred_at DESC,id DESC);
CREATE INDEX ix_offers_due_notification_expiry ON commerce.offers(expires_at,id) WHERE status IN ('pending','countered','accepted');
CREATE INDEX ix_notification_sources ON integration.outbox_events(occurred_at,id)
 WHERE event_type IN ('offer_created','offer_countered','offer_accepted','offer_rejected','offer_expired',
 'order.confirmed','order.shipped','order.completed','order.cancelled','order_confirmed','order_shipped','order_delivered','order_cancelled','low_stock');

-- A separate receipt lets the notification consumer coexist with other outbox consumers.
CREATE FUNCTION integration.dispatch_notifications(batch_limit integer DEFAULT 25) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE event_row record; recipient record; notification_type text; recipients uuid[]; customer uuid; vendor uuid;
 product_name text; route text; title_text text; body_text text; processed integer=0;
BEGIN
 IF batch_limit IS NULL OR batch_limit<1 OR batch_limit>100 THEN RAISE EXCEPTION 'Batch size must be 1 through 100'; END IF;
 -- Expiry has server authority even when neither party opens their list.
 UPDATE commerce.offers o SET status='expired',updated_at=clock_timestamp()
 WHERE o.id IN(SELECT x.id FROM commerce.offers x WHERE x.status IN ('pending','countered','accepted') AND x.expires_at<=clock_timestamp()
  ORDER BY x.expires_at,x.id LIMIT batch_limit FOR UPDATE OF x SKIP LOCKED);
 FOR event_row IN
  SELECT e.* FROM integration.outbox_events e
  WHERE e.event_type IN ('offer_created','offer_countered','offer_accepted','offer_rejected','offer_expired',
   'order.confirmed','order.shipped','order.completed','order.cancelled','order_confirmed','order_shipped','order_delivered','order_cancelled','low_stock')
   AND NOT EXISTS(SELECT 1 FROM integration.notification_receipts r WHERE r.source_event_id=e.id)
  ORDER BY e.occurred_at,e.id LIMIT batch_limit FOR UPDATE OF e SKIP LOCKED
 LOOP
  notification_type=CASE event_row.event_type WHEN 'order.completed' THEN 'order_delivered' ELSE replace(event_row.event_type,'.','_') END;
  customer=NULL; vendor=NULL; product_name=NULL; recipients=ARRAY[]::uuid[];
  IF notification_type LIKE 'offer_%' THEN
   SELECT o.customer_user_id,o.vendor_id,p.name INTO customer,vendor,product_name
   FROM commerce.offers o JOIN catalog.products p ON p.id=o.product_id WHERE o.id=event_row.aggregate_id;
  ELSIF notification_type LIKE 'order_%' THEN
   SELECT customer_user_id,vendor_id INTO customer,vendor FROM commerce.orders WHERE id=event_row.aggregate_id;
  ELSE
   SELECT p.vendor_id,p.name INTO vendor,product_name FROM catalog.listings l
   JOIN catalog.product_variants pv ON pv.id=l.variant_id JOIN catalog.products p ON p.id=pv.product_id WHERE l.id=event_row.aggregate_id;
  END IF;
  -- Re-check current membership; a revoked former staff member never gets tenant data.
  SELECT array_agg(DISTINCT targets.user_id ORDER BY targets.user_id) INTO recipients FROM (
   SELECT customer AS user_id WHERE customer IS NOT NULL
   UNION ALL SELECT m.user_id FROM iam.vendor_memberships m WHERE m.vendor_id=vendor AND m.status='active' AND m.role IN ('owner','manager','staff')
  ) targets;
  title_text=CASE notification_type
   WHEN 'offer_created' THEN 'Offer submitted' WHEN 'offer_countered' THEN 'New counter-offer'
   WHEN 'offer_accepted' THEN 'Offer accepted' WHEN 'offer_rejected' THEN 'Offer declined'
   WHEN 'offer_expired' THEN 'Offer expired' WHEN 'order_confirmed' THEN 'Order confirmed'
   WHEN 'order_shipped' THEN 'Order shipped' WHEN 'order_delivered' THEN 'Order delivered'
   WHEN 'order_cancelled' THEN 'Order cancelled' ELSE 'Low stock recorded' END;
  body_text=CASE WHEN notification_type LIKE 'offer_%' THEN COALESCE(product_name,'Product')||': '||lower(title_text)||'.'
   WHEN notification_type='low_stock' THEN COALESCE(product_name,'Product')||' reached the low-stock threshold.'
   ELSE 'An order in your account has an update.' END;
  FOR recipient IN SELECT id FROM iam.users WHERE id=ANY(COALESCE(recipients,ARRAY[]::uuid[])) AND status='active' ORDER BY id FOR SHARE LOOP
   -- Preference writes lock this user first; delivery and preference changes serialize.
   IF NOT COALESCE((SELECT enabled FROM integration.notification_preferences WHERE user_id=recipient.id AND event_type=notification_type AND channel='in_app'),true) THEN CONTINUE; END IF;
   IF notification_type LIKE 'offer_%' THEN route=CASE WHEN recipient.id=customer THEN '/account/offers/'||event_row.aggregate_id ELSE '/vendor/offers' END;
   ELSIF notification_type LIKE 'order_%' THEN route=CASE WHEN recipient.id=customer THEN '/orders/'||event_row.aggregate_id ELSE '/vendor/orders' END;
   ELSE route='/vendor/inventory'; END IF;
   INSERT INTO integration.notifications(user_id,source_event_id,type,title,body,target_path,occurred_at)
   VALUES(recipient.id,event_row.id,notification_type,title_text,left(body_text,500),route,event_row.occurred_at)
   ON CONFLICT(source_event_id,user_id) DO NOTHING;
  END LOOP;
  INSERT INTO integration.notification_receipts(source_event_id) VALUES(event_row.id) ON CONFLICT DO NOTHING;
  processed=processed+1;
 END LOOP;
 RETURN processed;
END $$;
REVOKE ALL ON FUNCTION integration.dispatch_notifications(integer) FROM PUBLIC;

CREATE FUNCTION integration.capture_low_stock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE vendor uuid; product uuid; available integer; was_available integer;
BEGIN
 IF NEW.on_hand_quantity IS NULL THEN RETURN NEW; END IF;
 available=NEW.on_hand_quantity-NEW.reserved_quantity;
 IF TG_OP='UPDATE' AND OLD.on_hand_quantity IS NOT NULL THEN was_available=OLD.on_hand_quantity-OLD.reserved_quantity; END IF;
 -- Same threshold as the existing vendor low-stock reporting contract.
 IF available>5 OR (was_available IS NOT NULL AND was_available<=5) THEN RETURN NEW; END IF;
 SELECT p.vendor_id,p.id INTO vendor,product FROM catalog.listings l JOIN catalog.product_variants pv ON pv.id=l.variant_id
 JOIN catalog.products p ON p.id=pv.product_id WHERE l.id=NEW.listing_id AND l.status='active';
 IF vendor IS NOT NULL THEN
  INSERT INTO integration.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  VALUES('low_stock','listing',NEW.listing_id,jsonb_build_object('vendorId',vendor,'productId',product,'available',available));
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION integration.capture_low_stock() FROM PUBLIC;
CREATE TRIGGER trg_notification_low_stock AFTER INSERT OR UPDATE OF on_hand_quantity,reserved_quantity ON inventory.inventory_balances
 FOR EACH ROW EXECUTE FUNCTION integration.capture_low_stock();
INSERT INTO integration.schema_migrations(migration_id,checksum,postgres_version)
VALUES(:'migration_id',:'migration_checksum',current_setting('server_version'));
\endif
COMMIT;
