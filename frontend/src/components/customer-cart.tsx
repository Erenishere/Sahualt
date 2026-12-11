"use client";

/* eslint-disable @next/next/no-img-element */
import { Icon } from "./icon";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useCart } from "@/context/cart-context";
import { useSession } from "@/context/session-context";
import { useFormNotifications } from "@/context/notification-context";
import type { CartCheckout, CartGroup, CartPricing } from "@/types/cart";
import type { CustomerAddress, DeliveryDetails, OrderRecord } from "@/types/marketplace";
import { catalogImageUrl, formatMoney, getProfile } from "@/services/marketplace-api";
import { checkoutCart } from "@/services/cart-api";
import { BackendRequestError } from "@/services/backend-client";
import { loginUrlFor } from "@/lib/route-policy";
import { deliveryFields, normalizeDelivery, parseCheckoutAttempt, validateDelivery, type DeliveryErrors } from "@/lib/checkout-state";

type Props = { header: ReactNode; navigate: (path: string) => void };
const message = (error: unknown) => error instanceof Error ? error.message : "The request failed. Try again.";

function Totals({ pricing, currency }: { pricing: CartPricing; currency: string }) {
  return <dl className="cart-totals">
    <div><dt>Subtotal</dt><dd>{formatMoney(pricing.subtotal, currency)}</dd></div>
    <div><dt>Discount{pricing.promotionCode ? ` (${pricing.promotionCode})` : ""}</dt><dd>−{formatMoney(pricing.discountTotal, currency)}</dd></div>
    <div><dt>Delivery</dt><dd>{pricing.deliveryTotal === 0 ? "Free" : formatMoney(pricing.deliveryTotal, currency)}</dd></div>
    <div className="order-total"><dt>Total</dt><dd>{formatMoney(pricing.total, currency)}</dd></div>
  </dl>;
}

function StoreCart({ group, navigate }: { group: CartGroup; navigate: Props["navigate"] }) {
  const { showErrors, dismissErrors } = useFormNotifications();
  const { session } = useSession();
  const cart = useCart();
  const [error, setError] = useState("");
  const [promoError, setPromoError] = useState("");
  const [code, setCode] = useState(group.promotionCode ?? "");
  const disabled = cart.busy || cart.loading;
  useEffect(() => setCode(group.promotionCode ?? ""), [group.promotionCode]);
  async function run(operation: () => Promise<void>) {
    setError(""); dismissErrors();
    try { await operation(); } catch (reason) { setError(message(reason)); showErrors(message(reason)); }
  }
  async function promotion(event: FormEvent) {
    event.preventDefault(); setPromoError(""); dismissErrors();
    try { await cart.promotion(group.vendorId, code.trim() || null); }
    catch (reason) { setPromoError(message(reason)); showErrors(message(reason)); }
  }
  return <section className="panel cart-store" aria-label={`Cart from ${group.vendorName}`}>
    <div className="title-row"><div><p className="cart-store-label">STORE ORDER</p><h2>{group.vendorName}</h2></div>{group.vendorSlug && <button type="button" className="text-action" onClick={() => navigate(`/shop/${encodeURIComponent(group.vendorSlug)}`)}>Visit store →</button>}</div>
    <ul className="cart-lines">{group.lines.map(line => <li key={line.listingId}>
      <div className="cart-image">{line.imageId ? <img src={catalogImageUrl(line.productId, line.imageId)} alt="" /> : <span>No image</span>}</div>
      <div className="cart-line-copy">
        <h3><button type="button" className="cart-product-link" onClick={() => navigate(`/product/${line.productId}?listingId=${encodeURIComponent(line.listingId)}`)}>{line.productName}</button></h3><p>{line.variantLabel}</p>
        {line.unitPrice !== null && <p>{formatMoney(line.unitPrice, group.currency)} each</p>}
        {line.acceptedOfferId && <span className="status accepted">Agreed offer</span>}
        {line.blockedReason && <p className="error-state">{line.blockedReason}</p>}
        <div className="cart-line-actions">
          <div className="choices cart-quantity" aria-label={`Quantity for ${line.productName}`}>
            <button type="button" aria-label={`Decrease quantity for ${line.productName}`} disabled={disabled || line.quantity <= 1} onClick={() => void run(() => cart.setItem({ listingId: line.listingId, quantity: Math.min(line.quantity - 1, Math.max(1, line.availableStock ?? line.quantity - 1)) }))}>−</button>
            <output aria-live="polite">{line.quantity}</output>
            <button type="button" aria-label={`Increase quantity for ${line.productName}`} disabled={disabled || !!line.blockedReason || line.quantity >= Math.min(100, line.availableStock ?? 0)} onClick={() => void run(() => cart.setItem({ listingId: line.listingId, quantity: line.quantity + 1 }))}>+</button>
          </div>
          <button type="button" className="text-action" disabled={disabled} onClick={() => void run(() => cart.remove(line.listingId))}>Remove</button>
          {session && line.vendorSlug && <button type="button" className="text-action" disabled={disabled} onClick={() => void run(() => cart.save(line.listingId))}>Save for later</button>}
          {line.acceptedOfferId && <button type="button" className="text-action" disabled={disabled} onClick={() => void run(() => cart.setItem({ listingId: line.listingId, quantity: line.quantity, useListedPrice: true }))}>Use listed price</button>}
        </div>
      </div>
      <strong className="cart-line-total">{line.lineTotal === null ? "Unavailable" : formatMoney(line.lineTotal, group.currency)}</strong>
    </li>)}</ul>
    {error && <span className="sr-only">{error}</span>}
    <div className="cart-store-footer">
      <div>{session ? <form onSubmit={promotion} className="cart-promo">
        <label className="field"><span>Promo code</span><input maxLength={32} value={code} onChange={e => setCode(e.target.value)} aria-invalid={!!promoError} aria-describedby={promoError ? `promo-${group.vendorId}` : undefined} /></label>
        <button type="submit" disabled={disabled || !code.trim()}>Apply</button>
        {group.promotionCode && <button type="button" disabled={disabled} onClick={() => { setPromoError(""); void cart.promotion(group.vendorId, null).catch(reason => { setPromoError(message(reason)); showErrors(message(reason)); }); }}>Remove code</button>}
        {promoError && <p id={`promo-${group.vendorId}`} className="sr-only">{promoError}</p>}
      </form> : <p>Sign in to apply a promo code and save your cart to your account.</p>}
      {group.pricing?.baseDeliveryFee ? <p className="muted">{group.pricing.freeDeliveryThreshold !== null ? `Free delivery from ${formatMoney(group.pricing.freeDeliveryThreshold, group.currency)} after discounts.` : "Delivery is calculated for this store."}</p> : null}
      <p className="muted">Each store has its own order and delivery.</p></div>
      <div className="cart-group-summary">
        {group.pricing ? <Totals pricing={group.pricing} currency={group.currency} /> : <p role="status" className="error-state">{group.pricingError}</p>}
        <button type="button" className="primary wide" disabled={disabled || !group.pricing} onClick={() => navigate(session ? `/checkout?vendor=${group.vendorId}` : loginUrlFor(`/checkout?vendor=${group.vendorId}`))}>{session ? "Checkout this store" : "Sign in to checkout"} →</button>
      </div>
    </div>
  </section>;
}

export function CustomerCart({ header, navigate, savedOnly = false }: Props & { savedOnly?: boolean }) {
  const { session, loading: sessionLoading } = useSession();
  const { cart, loading, error, refresh, discardGuest, busy, removeSaved } = useCart();
  const [actionError, setActionError] = useState("");
  const itemCount = cart?.groups.reduce((total, group) => total + group.lines.reduce((sum, line) => sum + line.quantity, 0), 0) ?? 0;
  if (savedOnly && !sessionLoading && !session) return <>{header}<main className="page"><section className="panel"><h1>Sign in to see saved items</h1><p>Saved items stay with your customer account.</p><button type="button" className="primary" onClick={() => navigate(loginUrlFor("/account/saved"))}>Sign in</button></section></main></>;
  return <>{header}<main className="page cart-page">
    <div className="title-row"><div><h1>{savedOnly ? "Saved for later" : "Your cart"}</h1>{!savedOnly && !loading && !error && itemCount > 0 && <p className="cart-item-count">{itemCount} {itemCount === 1 ? "item" : "items"} in your cart</p>}</div><button type="button" className="text-action" onClick={() => navigate("/search")}>Continue shopping <Icon name="arrow" size={16} /></button></div>
    {loading && <p role="status">Loading your cart…</p>}
    {error && <section className="panel error-state" role="alert"><p>{error}</p><button type="button" disabled={loading} onClick={() => void refresh()}>Try again</button><p>Your saved items have not been removed.</p><button type="button" className="text-action" disabled={loading} onClick={() => { setActionError(""); void discardGuest().catch(reason => setActionError(message(reason))); }}>Discard this browser’s guest cart and reload saved cart</button></section>}
    {actionError && <p role="alert" className="error-state">{actionError}</p>}
    {!error && cart && <>
      {!savedOnly && (cart.groups.length ? cart.groups.map(group => <StoreCart key={group.vendorId} group={group} navigate={navigate} />) : <section className="panel empty-state cart-empty"><span className="cart-empty-icon"><Icon name="bag" size={28} /></span><h2>Your cart is empty</h2><p>Discover something from a local store.</p><button className="primary" type="button" onClick={() => navigate("/search")}>Browse products</button></section>)}
      {(savedOnly || cart.savedItems.length > 0) && <section className="panel cart-saved"><h2>Saved for later</h2>{!cart.savedItems.length && <p>No saved items yet. Save an item from your cart to find it here.</p>}
        <ul className="cart-lines">{cart.savedItems.map(item => <li key={item.productId}>
          <div className="cart-image">{item.imageId ? <img src={catalogImageUrl(item.productId, item.imageId)} alt="" /> : <span>No image</span>}</div>
          <div className="cart-line-copy"><h3>{item.productName}</h3><p>{item.vendorName}</p><p>{item.available && item.startingPrice !== null ? `From ${formatMoney(item.startingPrice)}` : "Currently unavailable"}</p>
            <div className="cart-line-actions"><button type="button" className="text-action" disabled={!item.available || busy} onClick={() => navigate(`/product/${item.productId}`)}>Choose options</button><button type="button" className="text-action" disabled={busy} onClick={() => { setActionError(""); void removeSaved(item.productId).catch(reason => setActionError(message(reason))); }}>Remove saved item</button></div>
          </div></li>)}</ul>
      </section>}
    </>}
  </main></>;
}

const emptyDelivery: DeliveryDetails = { name: "", phone: "", addressLine1: "", addressLine2: null, city: "", province: null, postalCode: null };
const attemptKey = (owner: string, vendor: string) => `sahulat-cart-checkout-v1:${owner}:${vendor}`;

export function CustomerCartCheckout({ header, navigate, vendorId }: Props & { vendorId: string | null }) {
  const { showErrors, dismissErrors } = useFormNotifications();
  const { session, loading: sessionLoading } = useSession();
  const { cart, loading, error: cartError, refresh } = useCart();
  const [delivery, setDelivery] = useState<DeliveryDetails>(emptyDelivery);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [step, setStep] = useState(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<CartCheckout | null>(null);
  const [attemptLoaded, setAttemptLoaded] = useState(false);
  const [placed, setPlaced] = useState<OrderRecord | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [profileRetry, setProfileRetry] = useState(0);
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryRetry, setRecoveryRetry] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<DeliveryErrors>({});
  const submitting = useRef(false);
  const deliveryEdited = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const group = cart?.groups.find(row => row.vendorId === vendorId);
  const showCurrentQuote = !attempt || group?.pricing?.fingerprint === attempt.expectedQuote;

  function applyAddress(address: CustomerAddress, edited = true) {
    deliveryEdited.current = edited;
    setFieldErrors({});
    setDelivery({ name: address.recipientName, phone: address.phone, addressLine1: address.addressLine1, addressLine2: address.addressLine2, city: address.city, province: address.province, postalCode: address.postalCode });
  }
  useEffect(() => {
    if (!session || !vendorId) return;
    setAttemptLoaded(false);
    try {
      setRecoveryError("");
      const stored = parseCheckoutAttempt(sessionStorage.getItem(attemptKey(session.userId, vendorId)), vendorId);
      if (stored) { setAttempt(stored); setDelivery(stored.delivery); setStep(3); }
      else setAttempt(null);
    } catch (reason) { setRecoveryError(message(reason)); }
    setAttemptLoaded(true);
  }, [session, vendorId, recoveryRetry]);

  useEffect(() => {
    if (!session || !vendorId) return;
    let alive = true;
    setProfileLoading(true); setProfileError("");
    getProfile().then(profile => {
      if (!alive) return;
      setAddresses(profile.addresses);
      // A recovered attempt must retry the same address and quote.
      if (!deliveryEdited.current && !sessionStorage.getItem(attemptKey(session.userId, vendorId))) {
        const address = profile.addresses.find(row => row.isDefault) ?? profile.addresses[0];
        if (address) applyAddress(address, false);
        else setDelivery(value => ({ ...value, name: profile.displayName, phone: profile.phone ?? "" }));
      }
    }).catch(() => { if (alive) setProfileError("Saved addresses could not be loaded. Try again or enter your delivery details below."); })
      .finally(() => { if (alive) setProfileLoading(false); });
    return () => { alive = false; };
  }, [session, vendorId, profileRetry]);

  useEffect(() => { stepHeading.current?.focus(); }, [step]);

  function checkAddress() {
    const errors = validateDelivery(delivery);
    setFieldErrors(errors);
    const first = deliveryFields.find(field => errors[field.key]);
    if (first) {
      showErrors(errors);
      setStep(1);
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>(`[name="${first.key}"]`)?.focus());
      return false;
    }
    dismissErrors();
    return true;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || recoveryError || !session || !vendorId || step !== 3 || (!attempt && (!group?.pricing || cartError))) return;
    if (!attempt && !checkAddress()) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      const request = attempt ?? { vendorId, idempotencyKey: crypto.randomUUID(), expectedQuote: group!.pricing!.fingerprint,
        delivery: normalizeDelivery(delivery) };
      // Persist before sending so a lost response can be retried without creating a second order.
      try { sessionStorage.setItem(attemptKey(session.userId, vendorId), JSON.stringify(request)); }
      catch { throw new Error("Checkout could not be saved for safe retry. Enable browser storage and try again."); }
      setAttempt(request);
      const order = await checkoutCart(request);
      setPlaced(order); setAttempt(null);
      try { sessionStorage.removeItem(attemptKey(session.userId, vendorId)); }
      catch { setError("Your order is confirmed, but this browser could not clear its recovery copy. Check your orders before buying again."); }
      await refresh();
    } catch (reason) {
      setError(message(reason));
      showErrors(message(reason));
      if (reason instanceof BackendRequestError && (reason.status === 400 || reason.status === 409 && (reason.message.startsWith("Prices or delivery changed") || reason.message.startsWith("Stock or offer availability changed. No order was created.")))) {
        try {
          sessionStorage.removeItem(attemptKey(session.userId, vendorId)); setAttempt(null);
          if (reason.status === 400) setStep(1);
        } catch { setRecoveryError("This checkout was rejected, but its recovery copy could not be cleared. Check your orders before trying again."); }
        await refresh();
      }
    } finally { submitting.current = false; setBusy(false); }
  }

  if (sessionLoading || loading || (session && vendorId && !attemptLoaded)) return <>{header}<main className="page"><p role="status">Loading checkout…</p></main></>;
  if (!session) return <>{header}<main className="page panel"><h1>Sign in to checkout</h1><button type="button" className="primary" onClick={() => navigate(loginUrlFor(vendorId ? `/checkout?vendor=${vendorId}` : "/cart"))}>Sign in</button></main></>;
  if (recoveryError && !placed) return <>{header}<main className="page"><section className="panel"><h1>Check your checkout</h1><p role="alert" className="error-state">{recoveryError}</p><button type="button" className="primary" onClick={() => navigate("/orders")}>Check my orders</button><button type="button" onClick={() => setRecoveryRetry(value => value + 1)}>Try loading checkout again</button></section></main></>;
  if (placed) return <>{header}<main className="page narrow"><section className="panel checkout-success"><h1>Order placed</h1><p>Order {placed.orderNumber} · {formatMoney(placed.total, placed.currency)} · Cash on delivery</p><p>Other stores’ items stay in your cart until you check out with them.</p>{error && <p role="alert" className="error-state">{error}</p>}<button type="button" className="primary" onClick={() => navigate("/cart")}>Continue with your cart</button><button type="button" className="text-action" onClick={() => navigate(`/orders/${placed.orderId}`)}>View order receipt</button></section></main></>;
  if (!group?.pricing && !attempt) return <>{header}<main className="page"><section className="panel"><h1>Review your cart</h1><p role="alert">{cartError || group?.pricingError || "Choose a store from your cart before checking out."}</p><button type="button" className="primary" onClick={() => navigate("/cart")}>Back to cart</button><button type="button" onClick={() => void refresh()}>Refresh</button></section></main></>;

  return <>{header}<main className="page checkout-shell">
    <div className="title-row"><div><p className="eyebrow">CASH ON DELIVERY</p><h1>Complete your order</h1><p>Order from {group?.vendorName ?? "your store"}</p></div><button type="button" className="text-action" disabled={busy} onClick={() => navigate("/cart")}>Back to cart</button></div>
    <ol className="checkout-steps" aria-label="Checkout progress">{["Address", "Payment", "Review"].map((label, index) => <li key={label} className={step >= index + 1 ? "active" : ""} aria-current={step === index + 1 ? "step" : undefined}><span><Icon name={step > index + 1 ? "check" : (["pin", "payment", "details"] as const)[index]} size={17} /></span>{label}</li>)}</ol>
    <form className="checkout-page" ref={form} onSubmit={submit} noValidate>
      <div>
        {attempt && <section className="panel" role="status"><h2>Checkout awaiting confirmation</h2><p>Retry the same checkout to recover its result. Your original delivery details and prices will be used.</p><button type="button" className="text-action" onClick={() => navigate("/orders")}>Check my orders</button></section>}
        <section className="panel" hidden={step !== 1}><h2 tabIndex={-1} ref={step === 1 ? stepHeading : undefined}>Delivery address</h2><p className="checkout-stage-description">Enter the details for this store&apos;s delivery.</p>
          {profileLoading && <p role="status">Loading saved addresses… You can also enter your address below.</p>}
          {profileError && <div role="alert"><p className="error-state">{profileError}</p><button type="button" onClick={() => setProfileRetry(value => value + 1)}>Retry saved addresses</button></div>}
          {addresses.length > 0 && <div className="choices">{addresses.map(address => <button type="button" key={address.addressId} onClick={() => applyAddress(address)}>{address.label} · {address.city}</button>)}</div>}
          <div className="form-grid">{deliveryFields.map(({ key, label, required, minimum, maximum, autoComplete }) => <label className="field" key={key}><span id={`checkout-${key}-label`}>{label}</span><input name={key} required={required} minLength={minimum || undefined} maxLength={maximum} autoComplete={autoComplete} type={key === "phone" ? "tel" : "text"} value={delivery[key] ?? ""} aria-labelledby={`checkout-${key}-label`} aria-invalid={!!fieldErrors[key]} aria-describedby={fieldErrors[key] ? `checkout-${key}-error` : undefined} onChange={event => {
            deliveryEdited.current = true; setDelivery(value => ({ ...value, [key]: event.target.value })); setFieldErrors(value => ({ ...value, [key]: undefined }));
          }} />{fieldErrors[key] && <small id={`checkout-${key}-error`} className="sr-only">{fieldErrors[key]}</small>}</label>)}</div>
        </section>
        <section className="panel" hidden={step !== 2}><h2 tabIndex={-1} ref={step === 2 ? stepHeading : undefined}>Payment</h2><p className="checkout-stage-description">Your available payment method for this order.</p><div className="payment-options"><label className="on"><input type="radio" checked readOnly name="payment" /><b>Cash on delivery</b><span>Pay in cash when your order arrives.</span></label></div></section>
        {step === 3 && <section className="panel checkout-review"><h2 tabIndex={-1} ref={stepHeading}>Review your order</h2><h3>Delivery address</h3><p>{delivery.name}<br />{delivery.addressLine1} {delivery.addressLine2}<br />{delivery.city} {delivery.province} {delivery.postalCode}<br />{delivery.phone}</p><h3>Payment</h3><p>Cash on delivery</p></section>}
        {!attempt && <div className="checkout-navigation">{step > 1 && <button type="button" className="checkout-back" disabled={busy} onClick={() => setStep(value => value - 1)}>Back</button>}{step < 3 && <button type="button" className="primary" onClick={() => { if (step === 1 && !checkAddress()) return; setStep(value => value + 1); }}>{step === 1 ? "Continue to payment" : "Review order"} →</button>}</div>}
      </div>
      <aside className="panel order-summary"><p className="checkout-summary-label">YOUR STORE ORDER</p><h2>Order summary</h2>{showCurrentQuote && group?.lines.map(line => <p className="line" key={line.listingId}><span>{line.productName}<small>{line.variantLabel} · Qty {line.quantity}</small></span><span>{line.lineTotal !== null ? formatMoney(line.lineTotal, group.currency) : "Unavailable"}</span></p>)}
        {group?.acceptedOfferId && <p className="status accepted">Agreed offer applied</p>}
        {showCurrentQuote && group?.pricing && <Totals pricing={group.pricing} currency={group.currency} />}
        {attempt && <p>Retry uses the original server quote. The confirmed total appears on your receipt.</p>}
        {cartError && <div role="alert"><p className="error-state">{cartError}</p><button type="button" onClick={() => void refresh()}>Refresh order summary</button></div>}
        {error && <span className="sr-only">{error}</span>}
        {step === 3 && <button type="submit" className="primary wide" disabled={busy || (!attempt && !!cartError)}>{busy ? "Confirming order…" : attempt ? "Retry this checkout" : "Place order"}</button>}
      </aside>
    </form>
  </main></>;
}
