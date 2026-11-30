"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { OrderRecord } from "@/types/marketplace";
import { vendorCollectCod, vendorError, vendorSaveShipment } from "@/services/vendor-api";
import { formatMoney } from "@/services/marketplace-api";
import { orderPaymentLabel } from "@/lib/order-presentation";
import { useFormNotifications } from "@/context/notification-context";

export function VendorOrderControls({ vendorId, order, disabled, changed }: { vendorId: string; order: OrderRecord; disabled: boolean; changed: () => Promise<void> }) {
  const { showErrors, dismissErrors } = useFormNotifications();
  const [courier, setCourier] = useState(order.shipment?.courier ?? "");
  const [tracking, setTracking] = useState(order.shipment?.trackingNumber ?? "");
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<{ courier?: string; tracking?: string }>({});
  const writing = useRef(false); const collectionKey = useRef<string | null>(null);
  useEffect(() => { setCourier(order.shipment?.courier ?? ""); setTracking(order.shipment?.trackingNumber ?? ""); }, [order.shipment?.courier, order.shipment?.trackingNumber]);
  async function run(action: () => Promise<void>) {
    if (writing.current) return;
    writing.current = true; setBusy(true); setError(""); dismissErrors();
    try { await action(); await changed(); }
    catch (reason) { setError(vendorError(reason)); showErrors(vendorError(reason)); await changed().catch(() => {}); }
    finally { writing.current = false; setBusy(false); }
  }
  function save(event: FormEvent) {
    event.preventDefault();
    const invalid = { courier: !courier.trim() ? "Enter the courier name." : courier.trim().length > 100 ? "Use 100 characters or fewer." : undefined,
      tracking: !tracking.trim() ? "Enter the tracking number." : tracking.trim().length > 100 ? "Use 100 characters or fewer." : undefined };
    setFields(invalid); if (invalid.courier || invalid.tracking) { showErrors(invalid, event.currentTarget); return; }
    void run(() => vendorSaveShipment(vendorId, order, courier.trim(), tracking.trim()));
  }
  return <section className="vendor-order-controls">
    <h3>Payment</h3><p>{orderPaymentLabel(order)}</p>
    {order.events === undefined ? <p>Tracking and COD tools are unavailable on this server.</p> : <>
      {["confirmed", "processing", "shipped"].includes(order.status) && <form onSubmit={save} noValidate>
        <h3>Courier tracking</h3><fieldset disabled={disabled || busy}>
          <label className="field"><span>Courier for {order.orderNumber}</span><input value={courier} maxLength={100} onChange={event => setCourier(event.target.value)} aria-invalid={!!fields.courier} aria-describedby={fields.courier ? `courier-${order.orderId}` : undefined} /></label>{fields.courier && <p id={`courier-${order.orderId}`} className="sr-only">{fields.courier}</p>}
          <label className="field"><span>Tracking number for {order.orderNumber}</span><input value={tracking} maxLength={100} onChange={event => setTracking(event.target.value)} aria-invalid={!!fields.tracking} aria-describedby={fields.tracking ? `tracking-${order.orderId}` : undefined} /></label>{fields.tracking && <p id={`tracking-${order.orderId}`} className="sr-only">{fields.tracking}</p>}
          <button type="submit">{busy ? "Saving…" : "Save tracking"}</button>
        </fieldset>
      </form>}
      {order.status === "completed" && order.paymentStatus === "cod_due" && <div>
        <p>Delivery does not confirm cash collection. Record this only after receiving {formatMoney(order.total, order.currency)}.</p>
        <label><input type="checkbox" checked={acknowledged} disabled={disabled || busy} onChange={event => setAcknowledged(event.target.checked)} /> I confirm the full COD amount was received.</label>
        <button type="button" disabled={disabled || busy || !acknowledged} onClick={() => {
          collectionKey.current ??= crypto.randomUUID(); void run(() => vendorCollectCod(vendorId, order.orderId, collectionKey.current!));
        }}>{busy ? "Recording…" : "Record COD collection"}</button>
      </div>}
    </>}
    {error && <span className="sr-only">{error}</span>}
  </section>;
}
