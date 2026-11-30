"use client";
import { VendorOfferManager } from "@/components/vendor-offer-manager";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { VendorHeader } from "@/components/vendor-header";
import { VendorOrderControls } from "@/components/vendor-order-controls";
import { useVendorGate } from "@/hooks/use-vendor-gate";
import { useSession } from "@/context/session-context";
import { StorefrontAbout, StorefrontHeader } from "@/components/storefront-profile";
import { formatMoney, formatOrderStatus, type StorefrontDetails } from "@/services/marketplace-api";
import {
  vendorAnalytics,
  vendorError,
  vendorOffers,
  vendorOrders,
  vendorSettings,
  vendorSummary,
  vendorStoreSetup,
  vendorTransitionOrder,
  updateVendorSettings,
} from "@/services/vendor-api";
import styles from "./vendor-workspace.module.css";

function VendorShell({ children }: { children: React.ReactNode }) {
  const gate = useVendorGate();
  if (gate.kind === "loading") {
    return (
      <div className={styles.shell}>
        <VendorHeader />
        <main className={styles.main}>
          <p className={styles.card} role="status">Loading vendor workspace…</p>
        </main>
      </div>
    );
  }
  if (gate.kind === "no-vendor") {
    return (
      <div className={styles.shell}>
        <VendorHeader />
        <main className={styles.main}>
          <section className={styles.card}>
            <p className={styles.eyebrow}>Vendor onboarding</p>
            <h1>No vendor store connected</h1>
            <p>Register a store or ask a store owner to add your account as a member.</p>
            <div className={styles.quickLinks}>
              <Link href="/vendor/register">Register as vendor <span aria-hidden="true">→</span></Link>
              <Link href="/">Return to customer shop <span aria-hidden="true">→</span></Link>
            </div>
          </section>
        </main>
      </div>
    );
  }
  if (gate.kind !== "ready") return null;
  return <div className={styles.shell}>{children}</div>;
}

export function VendorDashboard() {
  const gate = useVendorGate();
  const vendorId = gate.kind === "ready" ? gate.vendorId : null;
  const canFulfill = gate.kind === "ready" && gate.role !== "viewer";
  const canReport = gate.kind === "ready" && (gate.role === "owner" || gate.role === "manager");
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof vendorSummary>> | null>(null);
  const [recentOrders, setRecentOrders] = useState<Awaited<ReturnType<typeof vendorOrders>>>([]);
  const [pendingOffersList, setPendingOffersList] = useState<Awaited<ReturnType<typeof vendorOffers>>>([]);
  const [storeProfile, setStoreProfile] = useState<Awaited<ReturnType<typeof vendorSettings>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof vendorStoreSetup>> | null>(null);
  const [sectionErrors, setSectionErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!vendorId) return;
    let active = true;
    setLoading(true);
    setSummary(null);
    setSectionErrors({});
    setRecentOrders([]); setPendingOffersList([]); setStoreProfile(null); setSetup(null);
    Promise.allSettled([
      vendorSummary(vendorId), vendorOrders(vendorId), vendorOffers(vendorId, "pending"), vendorSettings(vendorId), vendorStoreSetup(vendorId),
    ]).then(([sum, ords, offs, prof, setupResult]) => {
      if (!active) return;
      const failures: Record<string, string> = {};
      if (sum.status === "fulfilled") setSummary(sum.value); else failures.summary = vendorError(sum.reason);
      if (ords.status === "fulfilled") setRecentOrders(ords.value.slice(0, 5)); else failures.orders = vendorError(ords.reason);
      if (offs.status === "fulfilled") setPendingOffersList(offs.value.slice(0, 5)); else failures.offers = vendorError(offs.reason);
      if (prof.status === "fulfilled") setStoreProfile(prof.value); else failures.profile = vendorError(prof.reason);
      if (setupResult.status === "fulfilled") setSetup(setupResult.value); else failures.setup = vendorError(setupResult.reason);
      setSectionErrors(failures);
    })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId]);

  return (
    <VendorShell>
      <VendorHeader />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Vendor workspace</p>
            <h1>{storeProfile?.displayName || "Vendor overview"}</h1>
            <p className={styles.lead}>Monitor incoming price negotiations, cash-on-delivery orders, and catalog stock readiness in one place.</p>
          </div>
          {storeProfile?.slug && (
            <Link className={styles.storefrontLink} href={`/shop/${storeProfile.slug}`}>
              View live storefront (/shop/{storeProfile.slug}) →
            </Link>
          )}
        </div>

        {loading && <p className={styles.card} role="status">Loading overview…</p>}

        {sectionErrors.summary && <p className={styles.error} role="alert">Overview unavailable: {sectionErrors.summary}</p>}
        {sectionErrors.profile && <p className={styles.error} role="alert">Store details unavailable: {sectionErrors.profile}</p>}
        {summary && !loading && (
          <div className={styles.metrics}>
            {canFulfill && <article className={styles.metric}>
              <small>Pending offers</small>
              <b>{summary.pendingOffers}</b>
              <Link href="/vendor/offers">Review negotiations →</Link>
            </article>}
            {canFulfill && <article className={styles.metric}>
              <small>Open orders</small>
              <b>{summary.openOrders}</b>
              <Link href="/vendor/orders">Manage fulfillment →</Link>
            </article>}
            <article className={styles.metric}>
              <small>Low stock</small>
              <b>{summary.lowStockListings}</b>
              <Link href="/vendor/catalog">Check inventory →</Link>
            </article>
            <article className={styles.metric}>
              <small>Unknown stock</small>
              <b>{summary.unknownStockListings}</b>
              <Link href="/vendor/assistant">Ask assistant →</Link>
            </article>
          </div>
        )}

        {sectionErrors.setup && <p className={styles.error} role="alert">Store readiness unavailable: {sectionErrors.setup}</p>}
        {setup && <section className={styles.card} aria-label="Store setup checklist">
          <h2>Your store checklist</h2>
          <p>Complete each step with real store information and actual inventory.</p>
          <ul className={styles.checklist}>
            <li className={setup.hasProfile ? styles.checkDone : styles.checkTodo}>
              <span className={styles.checkBadge}>{setup.hasProfile ? "Complete" : "Needed"}:</span>
              <span><Link href="/vendor/settings">Store name and description</Link></span>
            </li>
            <li className={setup.products > 0 ? styles.checkDone : styles.checkTodo}>
              <span className={styles.checkBadge}>{setup.products > 0 ? "Complete" : "Needed"}:</span>
              <span><Link href="/vendor/catalog">Create your first product</Link> ({setup.products} products)</span>
            </li>
            <li className={setup.publishedProducts > 0 ? styles.checkDone : styles.checkTodo}>
              <span className={styles.checkBadge}>{setup.publishedProducts > 0 ? "Complete" : "Needed"}:</span>
              <span><Link href="/vendor/catalog">Publish a complete product</Link> ({setup.publishedProducts} published)</span>
            </li>
            <li className={setup.eligibleListings > 0 ? styles.checkDone : styles.checkTodo}>
              <span className={styles.checkBadge}>{setup.eligibleListings > 0 ? "Complete" : "Needed"}:</span>
              <span><Link href="/vendor/catalog">Confirm availability and positive stock</Link> ({setup.eligibleListings} eligible listings)</span>
            </li>
            <li className={setup.indexedImages > 0 ? styles.checkDone : styles.checkTodo}>
              <span className={styles.checkBadge}>{setup.indexedImages > 0 ? "Indexed images available" : "Needed"}:</span>
              <span><Link href="/vendor/catalog">Review product image indexing</Link> ({setup.indexedImages} indexed; {setup.failedImages} failed)</span>
            </li>
          </ul>
          <small className={styles.checklistNote}>Index counts show stored status. Visual search also requires eligible stock, the current embedding version and an available model service.</small>
        </section>}

        {canFulfill && <div className={styles.splitGrid}>
          <section className={styles.card}>
            <div className={styles.sectionHeader}>
              <h2>Pending customer offers</h2>
              <Link href="/vendor/offers">View all</Link>
            </div>
            {loading ? <p role="status">Loading offers...</p> : sectionErrors.offers ? <p className={styles.error} role="alert">Offers unavailable: {sectionErrors.offers}</p> : pendingOffersList.length === 0 ? (
              <p>No pending offers awaiting your response.</p>
            ) : (
              <div className={styles.compactList}>
                {pendingOffersList.map((offer) => (
                  <div key={offer.offerId} className={styles.compactItem}>
                    <div>
                      <strong>{offer.productName}</strong>
                      <small>{offer.offerNumber} · Listed {formatMoney(offer.listedPrice, offer.currency)}</small>
                    </div>
                    <div className={styles.compactRight}>
                      <b>{formatMoney(offer.offeredPrice, offer.currency)}</b>
                      <Link href="/vendor/offers">Respond</Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className={styles.card}>
            <div className={styles.sectionHeader}>
              <h2>Recent orders</h2>
              <Link href="/vendor/orders">View all</Link>
            </div>
            {loading ? <p role="status">Loading orders...</p> : sectionErrors.orders ? <p className={styles.error} role="alert">Orders unavailable: {sectionErrors.orders}</p> : recentOrders.length === 0 ? (
              <p>No customer orders recorded yet.</p>
            ) : (
              <div className={styles.compactList}>
                {recentOrders.map((order) => (
                  <div key={order.orderId} className={styles.compactItem}>
                    <div>
                      <strong>{order.orderNumber}</strong>
                      <small>{order.delivery.name} · {order.delivery.city}</small>
                    </div>
                    <div className={styles.compactRight}>
                      <b>{formatMoney(order.total, order.currency)}</b>
                      <span className={styles.badge}>{formatOrderStatus(order.status)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>}

        <section className={styles.card}>
          <h2>Workspace tools</h2>
          <div className={styles.quickLinks}>
            <Link href="/vendor/catalog">Manage catalog & stock <span aria-hidden="true">→</span></Link>
            {canFulfill && <Link href="/vendor/offers">Customer offers <span aria-hidden="true">→</span></Link>}
            {canFulfill && <Link href="/vendor/orders">Order fulfillment <span aria-hidden="true">→</span></Link>}
            {canReport && <Link href="/vendor/analytics">Sales analytics <span aria-hidden="true">→</span></Link>}
            <Link href="/vendor/assistant">Business assistant <span aria-hidden="true">→</span></Link>
            <Link href="/vendor/settings">Store settings <span aria-hidden="true">→</span></Link>
          </div>
        </section>
      </main>
    </VendorShell>
  );
}

export function VendorOffersPage() {
  const gate=useVendorGate();
  if(gate.kind!=="ready") return <VendorShell><VendorHeader /></VendorShell>;
  return <VendorShell><VendorHeader /><main className={styles.main}><VendorOfferManager key={gate.vendorId} vendorId={gate.vendorId} role={gate.role} /></main></VendorShell>;
}

const NEXT_ORDER_TRANSITIONS: Record<string, {status: string; label: string; secondary?: boolean}[]> = {
  placed: [{status:"confirmed",label:"Accept order"},{status:"cancelled",label:"Cancel order",secondary:true}],
  confirmed: [{status:"processing",label:"Start processing"},{status:"shipped",label:"Mark shipped",secondary:true},{status:"cancelled",label:"Cancel order",secondary:true}],
  processing: [{status:"shipped",label:"Mark shipped"},{status:"cancelled",label:"Cancel order",secondary:true}],
  shipped: [{status:"completed",label:"Mark delivered"}],
};

function VendorDeliveryContact({ order }: { order: Awaited<ReturnType<typeof vendorOrders>>[number] }) {
  const hidden = !["confirmed", "processing", "shipped", "completed"].includes(order.status);
  const phoneAvailable = !!order.delivery.phone && !/^\*+$/.test(order.delivery.phone);
  return <div className={styles.contactCard}>
    <small className={styles.colLabel}>Delivery recipient</small>
    <p><strong>{order.delivery.name}</strong></p>
    {hidden ? <><p className={styles.contactMasked}>Contact details hidden</p><p>{order.status === "placed" ? "Phone and address are available after you accept the order." : "Phone and address are unavailable for this order."}</p></> : <>
      <p>{phoneAvailable ? order.delivery.phone : "Phone number unavailable"}</p>
      {order.delivery.addressLine1 ? <p>{order.delivery.addressLine1}{order.delivery.addressLine2 ? `, ${order.delivery.addressLine2}` : ""}</p> : <p>Delivery address unavailable.</p>}
    </>}
    <p>{[order.delivery.city, ...(!hidden ? [order.delivery.province, order.delivery.postalCode] : [])].filter(Boolean).join(", ")}</p>
  </div>;
}

export function VendorOrdersPage() {
  const gate = useVendorGate();
  const vendorId = gate.kind === "ready" ? gate.vendorId : null;
  const [orders, setOrders] = useState<Awaited<ReturnType<typeof vendorOrders>>>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const currentScope = useRef("");
  currentScope.current = `${vendorId ?? ""}:${statusFilter}`;

  useEffect(() => {
    if (!vendorId) return;
    let active = true;
    setLoading(true);
    setOrders([]);
    setError("");
    vendorOrders(vendorId, statusFilter || undefined)
      .then((result) => {
        if (active) setOrders(result);
      })
      .catch((reason) => {
        if (active) setError(vendorError(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId, statusFilter]);

  async function transition(orderId: string, nextStatus: string) {
    if (!vendorId || busyOrderId) return;
    const scope = currentScope.current;
    setBusyOrderId(orderId);
    setError("");
    try {
      await vendorTransitionOrder(vendorId, orderId, nextStatus);
      const updated = await vendorOrders(vendorId, statusFilter || undefined);
      if (scope === currentScope.current) setOrders(updated);
    } catch (reason) {
      if (scope === currentScope.current) setError(vendorError(reason));
    } finally {
      setBusyOrderId(null);
    }
  }

  const statuses = [
    ["", "All"],
    ["placed", "Placed"],
    ["confirmed", "Confirmed"],
    ["processing", "Processing"],
    ["shipped", "Shipped"],
    ["completed", "Delivered"],
    ["cancelled", "Cancelled"],
  ] as const;

  return (
    <VendorShell>
      <VendorHeader />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Vendor workspace</p>
            <h1>Orders</h1>
            <p className={styles.lead}>Track customer orders, inspect delivery recipients, and advance cash-on-delivery fulfillment.</p>
          </div>
          <div className={styles.filterPills} role="group" aria-label="Filter orders by status">
            {statuses.map(([val, label]) => (
              <button
                key={val || "all"}
                type="button"
                aria-pressed={statusFilter === val}
                className={statusFilter === val ? styles.pillActive : styles.pill}
                onClick={() => setStatusFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading && <p className={styles.card} role="status">Loading orders…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!loading && !error && orders.length === 0 && (
          <p className={styles.empty}>No orders yet. New orders will appear here.</p>
        )}
        {!loading && orders.length > 0 && (
          <div className={styles.list}>
            {orders.map((order) => {
              const actions = NEXT_ORDER_TRANSITIONS[order.status] ?? [];
              const orderScope = currentScope.current;
              return (
                <article className={styles.item} key={order.orderId}>
                  <div className={styles.itemTop}>
                    <div>
                      <h2>{order.orderNumber}</h2>
                      <p>
                        Placed {new Date(order.placedAt).toLocaleString("en-PK")} · Total: <strong>{formatMoney(order.total, order.currency)}</strong> · Cash on delivery
                      </p>
                    </div>
                    <span className={styles.badge}>{formatOrderStatus(order.status)}</span>
                  </div>

                  <div className={styles.orderColumns}>
                    <div>
                      <small className={styles.colLabel}>Items ({order.items.length})</small>
                      {order.items.map((item) => (
                        <p key={item.orderItemId}>
                          <strong>{item.itemName}</strong> ({item.variantCode}) × {item.quantity} — {formatMoney(item.lineTotal, item.currency)}
                        </p>
                      ))}
                    </div>
                    <VendorDeliveryContact order={order} />
                  </div>

                  <VendorOrderControls vendorId={vendorId!} order={order} disabled={busyOrderId !== null}
                    changed={async () => { if (orderScope !== currentScope.current) return; const updated = await vendorOrders(vendorId!, statusFilter || undefined); if (orderScope === currentScope.current) setOrders(updated); }} />
                  {actions.length > 0 && (
                    <div className={styles.actions}>
                      {actions.map((act) => (
                        <button
                          key={act.status}
                          type="button"
                          className={act.secondary ? styles.secondary : undefined}
                          disabled={busyOrderId !== null}
                          onClick={() => void transition(order.orderId, act.status)}
                        >
                          {busyOrderId === order.orderId ? "Updating…" : act.label}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </VendorShell>
  );
}

export function VendorAnalyticsPage() {
  const gate = useVendorGate();
  const vendorId = gate.kind === "ready" ? gate.vendorId : null;
  const [periodDays, setPeriodDays] = useState<7 | 30 | 90>(30);
  const [data, setData] = useState<Awaited<ReturnType<typeof vendorAnalytics>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!vendorId) return;
    let active = true;
    setLoading(true);
    setData(null);
    setError("");
    vendorAnalytics(vendorId, periodDays)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((reason) => {
        if (active) setError(vendorError(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId, periodDays]);

  return (
    <VendorShell>
      <VendorHeader />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Vendor workspace</p>
            <h1>Analytics</h1>
            <p className={styles.lead}>Recorded order, revenue, and offer activity over the last {periodDays} days.</p>
          </div>
          <div className={styles.filterPills} role="group" aria-label="Analytics time period">
            {([7, 30, 90] as const).map((days) => (
              <button
                key={days}
                type="button"
                className={periodDays === days ? styles.pillActive : styles.pill}
                onClick={() => setPeriodDays(days)}
              >
                {days} days
              </button>
            ))}
          </div>
        </div>

        {loading && <p className={styles.card} role="status">Loading analytics…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {data && !loading && (
          <>
            <div className={styles.metrics}>
              <article className={styles.metric}><small>Orders placed</small><b>{data.ordersPlaced}</b></article>
              <article className={styles.metric}><small>Orders completed</small><b>{data.ordersCompleted}</b></article>
              <article className={styles.metric}><small>Offers received</small><b>{data.offersReceived}</b></article>
              <article className={styles.metric}><small>Offers accepted</small><b>{data.offersAccepted}</b></article>
            </div>

            <div className={styles.splitGrid}>
              <section className={styles.card}>
                <h2>Revenue & conversion</h2>
                <div className={styles.compactList}>
                  <div className={styles.compactItem}>
                    <span>Recorded revenue</span>
                    <strong>
                      {data.revenue.length > 0
                        ? data.revenue.map((r) => formatMoney(r.amount, r.currency)).join(" · ")
                        : "PKR 0"}
                    </strong>
                  </div>
                  <div className={styles.compactItem}>
                    <span>Average order value</span>
                    <strong>
                      {data.averageOrderValue.length > 0
                        ? data.averageOrderValue.map((r) => formatMoney(r.amount, r.currency)).join(" · ")
                        : "PKR 0"}
                    </strong>
                  </div>
                  <div className={styles.compactItem}>
                    <span>Offers converted to orders</span>
                    <strong>{data.offersConverted}</strong>
                  </div>
                </div>
              </section>

              <section className={styles.card}>
                <h2>Top products ({periodDays}d)</h2>
                {data.topProducts.length === 0 ? (
                  <p>No completed product sales in this window yet.</p>
                ) : (
                  <div className={styles.compactList}>
                    {data.topProducts.map((prod) => (
                      <div key={prod.productId} className={styles.compactItem}>
                        <div>
                          <strong>{prod.name}</strong>
                          <small>{prod.quantity} units sold</small>
                        </div>
                        <b>{formatMoney(prod.revenue, prod.currency)}</b>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </VendorShell>
  );
}

export function VendorSettingsPage({ targetVendorId }: { targetVendorId?: string } = {}) {
  const gate = useVendorGate();
  const { session } = useSession();
  const target = targetVendorId ? session?.vendors.find(vendor => vendor.vendorId === targetVendorId) : null;
  const vendorId = gate.kind === "ready" ? targetVendorId ? target?.vendorId ?? null : gate.vendorId : null;
  const role = targetVendorId ? target?.role : gate.kind === "ready" ? gate.role : null;
  const canManage = role === "owner" || role === "manager";
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [allowOffers, setAllowOffers] = useState(true);
  const [details, setDetails] = useState<StorefrontDetails>({});
  const [showPreview, setShowPreview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!vendorId) return;
    let active = true;
    setLoading(true);
    setLoaded(false);
    setError("");
    setShowPreview(false);
    setNotice("");
    vendorSettings(vendorId)
      .then((settings) => {
        if (!active) return;
        setName(settings.displayName);
        setSlug(settings.slug);
        setDescription(settings.description ?? "");
        setAllowOffers(settings.allowCustomerOffers);
        setDetails(settings.details ?? {});
        setLoaded(true);
      })
      .catch((reason) => {
        if (active) setError(vendorError(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!vendorId || !canManage || saving) return;
    setSaving(true);
    setNotice("");
    setError("");
    try {
      await updateVendorSettings(vendorId, {
        displayName: name.trim(),
        description: description.trim() || null,
        allowCustomerOffers: allowOffers,
        details,
      });
      setNotice("Store settings saved.");
    } catch (reason) {
      setError(vendorError(reason));
    } finally {
      setSaving(false);
    }
  }

  const draft = { displayName: name.trim(), description, allowCustomerOffers: allowOffers, details };
  const unavailable = gate.kind === "ready" && !vendorId;
  return (
    <VendorShell>
      <VendorHeader />
      <main className={styles.main}>
        <div className={styles.headerRow}>
          <div>
            <p className={styles.eyebrow}>Vendor workspace</p>
            <h1>Store settings</h1>
            <p className={styles.lead}>Update the details customers see on your storefront.</p>
          </div>
          {loaded && slug && (
            <Link className={styles.storefrontLink} href={`/shop/${slug}`}>
              View published storefront →
            </Link>
          )}
        </div>
        {unavailable && <p className={styles.error} role="alert">This store is unavailable to your account.</p>}
        {!unavailable && loading && <p className={styles.card} role="status">Loading settings…</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {!unavailable && !loading && loaded && (
          <form className={styles.form} onSubmit={save}>
            {!canManage && <p className={styles.notice}>Only the store owner or a manager can change these settings.</p>}
            <fieldset disabled={!canManage || saving} style={{ border: 0, padding: 0, minWidth: 0 }}>
            <label className={styles.field}>
              Store name
              <input value={name} onChange={(event) => setName(event.target.value)} required />
            </label>
            {slug && (
              <label className={styles.field}>
                Storefront URL slug
                <input value={`/shop/${slug}`} readOnly />
              </label>
            )}
            <label className={styles.field}>
              Description
              <textarea value={description} maxLength={2000} onChange={(event) => setDescription(event.target.value)} rows={5} />
            </label>
            <label className={styles.field}>City
              <input value={details.city ?? ""} maxLength={100} onChange={event => setDetails({ ...details, city: event.target.value })} />
            </label>
            <label className={styles.field}>Logo URL (HTTPS)
              <input type="url" value={details.logoUrl ?? ""} maxLength={2048} onChange={event => setDetails({ ...details, logoUrl: event.target.value })} />
            </label>
            <label className={styles.field}>Banner URL (HTTPS)
              <input type="url" value={details.bannerUrl ?? ""} maxLength={2048} onChange={event => setDetails({ ...details, bannerUrl: event.target.value })} />
            </label>
            <label className={styles.field}>Store policies
              <textarea aria-label="Store policies" value={details.policies ?? ""} maxLength={2000} rows={4} onChange={event => setDetails({ ...details, policies: event.target.value })} />
            </label>
            <label className={styles.checkbox}>
              <input type="checkbox" checked={allowOffers} onChange={(event) => setAllowOffers(event.target.checked)} />
              Allow customer offers
            </label>
            {notice && <p className={styles.notice} role="status">{notice}</p>}
            <button type="submit" disabled={!canManage || saving || !name.trim()}>
              {saving ? "Saving…" : "Save settings"}
            </button>
            <button type="button" aria-expanded={showPreview} onClick={() => setShowPreview(value => !value)}>
              {showPreview ? "Hide preview" : "Preview unsaved changes"}
            </button>
            </fieldset>
            {showPreview && <section className="storefront-preview" aria-label="Unsaved storefront preview">
              <p>Unsaved storefront preview</p>
              <StorefrontHeader store={draft} preview />
              <StorefrontAbout store={draft} />
            </section>}
          </form>
        )}
      </main>
    </VendorShell>
  );
}
