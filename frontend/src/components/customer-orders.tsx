"use client";

import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import type { OrderRecord, OrderItemRecord } from "@/types/marketplace";
import { useSession } from "@/context/session-context";
import { useCart } from "@/context/cart-context";
import { cancelOrder, formatMoney, formatOrderStatus, getOrder, listOrders, submitOrderReview } from "@/services/marketplace-api";
import { invoiceHtml, orderPaymentLabel } from "@/lib/order-presentation";
import { loginUrlFor } from "@/lib/route-policy";
import { useFormNotifications } from "@/context/notification-context";

type Props = { header: ReactNode; navigate: (path: string) => void; orderId?: string; invoice?: boolean };
const message = (error: unknown) => error instanceof Error ? error.message : "Orders could not be loaded. Try again.";
const date = (value: string) => new Date(value).toLocaleString("en-PK");
const statuses = ["", "placed", "confirmed", "processing", "shipped", "completed", "cancelled"];

function ReviewForm({ order, item, saved }: { order: OrderRecord; item: OrderItemRecord; saved: () => void }) {
  const { showErrors, dismissErrors } = useFormNotifications();
  const [rating, setRating] = useState(""); const [body, setBody] = useState("");
  const [errors, setErrors] = useState<{ rating?: string; body?: string; request?: string }>({});
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (submitting.current) return;
    const invalid = { rating: rating ? undefined : "Choose a rating.", body: body.trim().length > 2000 ? "Use 2,000 characters or fewer." : undefined };
    setErrors(invalid); if (invalid.rating || invalid.body) { showErrors(invalid, event.currentTarget); return; }
    dismissErrors();
    submitting.current = true; setBusy(true);
    try { await submitOrderReview(order.orderId, item.orderItemId, Number(rating), body.trim()); saved(); }
    catch (reason) { setErrors({ request: message(reason) }); showErrors(message(reason)); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <form onSubmit={submit} noValidate className="order-review-form">
    <h3>Review {item.itemName}</h3><p>For this delivered purchase.</p>
    <label className="field"><span>Rating for {item.itemName}</span><select aria-label={`Rating for ${item.itemName}`} value={rating} disabled={busy} onChange={event => setRating(event.target.value)} aria-invalid={!!errors.rating} aria-describedby={errors.rating ? `rating-${item.productId}` : undefined}><option value="">Choose rating</option>{[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value} out of 5</option>)}</select></label>
    {errors.rating && <p id={`rating-${item.productId}`} className="sr-only">{errors.rating}</p>}
    <label className="field"><span>Your review of {item.itemName} (optional)</span><textarea aria-label={`Your review of ${item.itemName}`} maxLength={2000} value={body} disabled={busy} onChange={event => setBody(event.target.value)} aria-invalid={!!errors.body} aria-describedby={errors.body ? `review-${item.productId}` : undefined} /></label>
    {errors.body && <p id={`review-${item.productId}`} className="sr-only">{errors.body}</p>}
    {errors.request && <span className="sr-only">{errors.request}</span>}
    <button type="submit" className="primary" disabled={busy}>{busy ? "Submitting review…" : "Submit review"}</button>
  </form>;
}

function Invoice({ order }: { order: OrderRecord }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const html = invoiceHtml(order);
  function download() {
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `invoice-${order.orderNumber.replace(/[^a-z0-9_-]/gi, "_")}.html`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="order-invoice">
    <div className="order-actions"><button type="button" className="primary" disabled={!ready} onClick={() => frame.current?.contentWindow?.print()}>Print / Save PDF</button><button type="button" onClick={download}>Download invoice (HTML)</button></div>
    <iframe ref={frame} title={`Invoice ${order.orderNumber}`} srcDoc={html} sandbox="allow-same-origin allow-modals" onLoad={() => setReady(true)} />
  </section>;
}

function CancelDialog({ order, busy, close, confirm }: { order: OrderRecord; busy: boolean; close: () => void; confirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; element?.showModal(); return () => element?.close(); }, []);
  return <dialog ref={dialog} aria-labelledby="cancel-order-title" className="order-cancel-dialog" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <h2 id="cancel-order-title">Cancel this order?</h2><p>{order.orderNumber} · {formatMoney(order.total, order.currency)}</p><p>Reserved stock will be released if cancellation succeeds.</p>
    <div className="order-actions"><button type="button" disabled={busy} onClick={close}>Keep order</button><button type="button" className="primary" disabled={busy} onClick={confirm}>{busy ? "Cancelling…" : "Confirm cancellation"}</button></div>
  </dialog>;
}

export function CustomerOrders({ header, navigate, orderId, invoice = false }: Props) {
  const { session, loading: sessionLoading } = useSession();
  const cart = useCart();
  const [orders, setOrders] = useState<OrderRecord[]>([]); const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const [status, setStatus] = useState(""); const [retry, setRetry] = useState(0);
  const [more, setMore] = useState(false); const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState(false); const [cancel, setCancel] = useState<OrderRecord | null>(null);
  const live = useRef(true); const request = useRef(0); const acting = useRef(false);
  useEffect(() => { live.current = true; const stop = () => { live.current = false; request.current++; }; return () => stop(); }, []);
  useEffect(() => {
    if (sessionLoading || !session) return;
    const version = ++request.current;
    setLoading(true); setLoadingMore(false); setError(""); setOrder(null); setOrders([]); setMore(false);
    (orderId ? getOrder(orderId).then(value => { if (version === request.current) setOrder(value); })
      : listOrders(status || undefined).then(value => { if (version === request.current) { setOrders(value); setMore(value.length === 20); } }))
      .catch(reason => { if (version === request.current) setError(message(reason)); })
      .finally(() => { if (version === request.current) setLoading(false); });
    const stop = () => { request.current++; }; return () => stop();
  }, [sessionLoading, session, orderId, status, retry]);

  async function loadMore() {
    if (loadingMore || !orders.length) return;
    const version = request.current; setLoadingMore(true); setError("");
    try {
      const next = await listOrders(status || undefined, orders.at(-1)!.orderId);
      if (version === request.current) {
        const unseen = next.filter(row => !orders.some(item => item.orderId === row.orderId));
        setOrders(current => [...current, ...unseen]); setMore(next.length === 20 && unseen.length > 0);
        if (next.length && !unseen.length) setError("Older orders could not be loaded. Try again.");
      }
    } catch (reason) { if (version === request.current) setError(message(reason)); }
    finally { if (version === request.current) setLoadingMore(false); }
  }
  async function act(work: () => Promise<void>) {
    if (acting.current) return;
    acting.current = true; setBusy(true); setError("");
    try { await work(); }
    catch (reason) { if (live.current) setError(message(reason)); }
    finally { acting.current = false; if (live.current) { setBusy(false); setCancel(null); } }
  }
  function buyAgain(target: OrderRecord) {
    void act(async () => {
      await cart.merge(target.items.map(item => ({ listingId: item.listingId, quantity: item.quantity })));
      if (live.current) navigate("/cart");
    });
  }
  function confirmCancel() {
    if (!cancel) return;
    void act(async () => { await cancelOrder(cancel.orderId); if (live.current) setRetry(value => value + 1); });
  }
  if (sessionLoading) return <>{header}<main className="page"><p role="status">Loading your account…</p></main></>;
  if (!session) return <>{header}<main className="page"><section className="panel"><h1>Sign in to view orders</h1><p>Your orders belong to your customer account.</p><button type="button" className="primary" onClick={() => navigate(loginUrlFor(orderId ? `/orders/${orderId}${invoice ? "/invoice" : ""}` : "/orders"))}>Sign in</button></section></main></>;

  const alerts = error && <div className="error-state" role="alert"><p>{error}</p><button type="button" disabled={loading} onClick={() => setRetry(value => value + 1)}>Try again</button></div>;
  if (orderId) return <>{header}<main className="page customer-orders">
    <button type="button" className="text-action" onClick={() => navigate(invoice ? `/orders/${orderId}` : "/orders")}>{invoice ? "Back to order" : "Back to My Orders"}</button>
    {loading ? <p role="status">Loading order…</p> : !order ? <section className="panel"><h1>{error ? "Order unavailable" : "Order not found"}</h1>{alerts || <p>This order could not be found in your account.</p>}</section> : <>
      <div className="title-row"><div><p className="eyebrow">YOUR ORDER</p><h1>{invoice ? "Invoice" : order.orderNumber}</h1><p>{order.vendorName} · Placed {date(order.placedAt)}</p></div><span className="status">{formatOrderStatus(order.status)}</span></div>
      {alerts}
      {invoice ? <Invoice order={order} /> : <>
        <div className="order-actions"><button type="button" className="primary" onClick={() => navigate(`/orders/${order.orderId}/invoice`)}>View invoice</button>{["completed", "cancelled"].includes(order.status) && <button type="button" disabled={busy || cart.loading || cart.busy} onClick={() => buyAgain(order)}>Buy again</button>}{order.status === "placed" && <button type="button" disabled={busy} onClick={() => setCancel(order)}>Cancel order</button>}</div>
        <section className="panel order-history"><h2>Order history</h2>{order.events?.length ? <>
          {order.events.some(event => event.source === "snapshot") && <p>Some earlier events were not recorded. Entries marked “snapshot” show the stored order record.</p>}
          <ol>{order.events.map(event => <li key={event.eventId}><strong>{formatOrderStatus(event.status)}</strong><time dateTime={event.occurredAt}>{date(event.occurredAt)}</time>{event.source === "snapshot" && <small>Order record snapshot</small>}</li>)}</ol>
        </> : <p>Historical tracking is unavailable on this server.</p>}</section>
        <div className="split"><section className="panel"><h2>Delivery</h2><p>{order.delivery.name}<br />{order.delivery.phone}<br />{order.delivery.addressLine1} {order.delivery.addressLine2}<br />{[order.delivery.city, order.delivery.province, order.delivery.postalCode].filter(Boolean).join(", ")}</p>
          <h3>Courier tracking</h3>{order.shipment ? <p>Courier: {order.shipment.courier}<br />Tracking number: <strong>{order.shipment.trackingNumber}</strong><br /><small>Updated {date(order.shipment.updatedAt)}</small></p> : <p>No courier tracking has been provided yet.</p>}</section>
          <section className="panel"><h2>Payment summary</h2><p>{orderPaymentLabel(order)}</p>{order.codCollectedAt && <p>Collection recorded {date(order.codCollectedAt)}</p>}
            <dl className="cart-totals"><div><dt>Subtotal</dt><dd>{formatMoney(order.subtotal, order.currency)}</dd></div><div><dt>Discount</dt><dd>−{formatMoney(order.discountTotal, order.currency)}</dd></div><div><dt>Delivery</dt><dd>{formatMoney(order.deliveryTotal, order.currency)}</dd></div><div className="order-total"><dt>Total</dt><dd>{formatMoney(order.total, order.currency)}</dd></div></dl>
          </section></div>
        <section className="panel"><h2>Order items</h2><div className="table"><table><thead><tr><th>Product / variant</th><th>Qty</th><th>Unit price</th><th>Discount</th><th>Total</th></tr></thead><tbody>{order.items.map(item => <tr key={item.orderItemId}><td>{item.itemName}<small className="order-variant">{item.variantCode}{item.sku ? ` · ${item.sku}` : ""}</small></td><td>{item.quantity}</td><td>{formatMoney(item.unitPrice, item.currency)}</td><td>{formatMoney(item.discountTotal, item.currency)}</td><td>{formatMoney(item.lineTotal, item.currency)}</td></tr>)}</tbody></table></div></section>
        {order.status === "completed" && <section className="panel" id="review-purchase"><h2>Review your purchase</h2>{order.reviews ? [...new Map(order.items.map(item => [item.productId, item])).values()].map(item => {
          const review = order.reviews!.find(value => value.productId === item.productId);
          return review ? <article key={item.productId}><h3>{item.itemName}</h3><p>Your rating: {review.rating} out of 5 · {date(review.createdAt)}</p><p>{review.body}</p></article> : <ReviewForm key={item.productId} order={order} item={item} saved={() => setRetry(value => value + 1)} />;
        }) : <p>Review submission is unavailable on this server.</p>}</section>}
      </>}
    </>}
    {cancel && <CancelDialog order={cancel} busy={busy} close={() => setCancel(null)} confirm={confirmCancel} />}
  </main></>;

  return <>{header}<main className="page customer-orders"><div className="title-row"><div><p className="eyebrow">ORDER HISTORY & TRACKING</p><h1>My orders</h1><p>Your purchases, delivery updates and invoices.</p></div><button type="button" className="primary" onClick={() => navigate("/search")}>Continue shopping</button></div>
    <div className="tabs order-filters" role="tablist" aria-label="Filter orders">{statuses.map(value => <button key={value} type="button" role="tab" aria-selected={status === value} className={status === value ? "on" : ""} onClick={() => setStatus(value)}>{value ? formatOrderStatus(value) : "All"}</button>)}</div>
    {alerts}{loading ? <p role="status">Loading orders…</p> : !error && !orders.length ? <section className="panel empty-state"><h2>No orders found</h2><p>{status ? `No ${formatOrderStatus(status).toLowerCase()} orders.` : "Your purchases will appear here."}</p><button type="button" onClick={() => status ? setStatus("") : navigate("/search")}>{status ? "Show all orders" : "Browse products"}</button></section> : <div className="order-cards">{orders.map(row => <article key={row.orderId}>
      <div className="order-item-count" aria-label={`${row.items.length} order ${row.items.length === 1 ? "item" : "items"}`}>{row.items.length}<small>{row.items.length === 1 ? "item" : "items"}</small></div><div><small>{row.orderNumber} · {date(row.placedAt)}</small><h2>{row.items[0]?.itemName ?? "Order"}{row.items.length > 1 ? ` +${row.items.length - 1} more` : ""}</h2><p>{row.vendorName} · {row.delivery.city}</p></div><strong>{formatMoney(row.total, row.currency)}</strong><span className="status">{formatOrderStatus(row.status)}</span><button type="button" onClick={() => navigate(`/orders/${row.orderId}`)}>View order</button>
    </article>)}</div>}
    {more && <button type="button" className="primary" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading more…" : "Load more orders"}</button>}
  </main></>;
}
