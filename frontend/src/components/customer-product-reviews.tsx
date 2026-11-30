"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSession } from "@/context/session-context";
import { loginUrlFor } from "@/lib/route-policy";
import { getReviewEligibility, listOrders } from "@/services/marketplace-api";
import { PublicReviews } from "@/components/public-reviews";
import type { OrderRecord } from "@/types/marketplace";

export function CustomerProductReviews({ productId, header, navigate, publicGallery = false }: {
  productId: string; header: ReactNode; navigate: (path: string) => void; publicGallery?: boolean;
}) {
  const { session, loading: sessionLoading } = useSession();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const active = useRef(true);

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (publicGallery || sessionLoading || !session) return;
    let current = true;
    setLoading(true); setError(""); setOrders([]); setNext(null);
    listOrders("completed").then(page => {
      if (!current) return;
      setOrders(page.filter(order => order.items.some(item => item.productId === productId)));
      setNext(page.length === 20 ? page[page.length - 1].orderId : null);
    }).catch(reason => { if (current) setError(reason instanceof Error ? reason.message : "Delivered orders could not be loaded."); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [session, sessionLoading, productId, retry, publicGallery]);

  async function loadMore() {
    if (!next || loadingMore) return;
    setLoadingMore(true); setError("");
    try {
      const page = await listOrders("completed", next);
      if (!active.current) return;
      setOrders(current => [...current, ...page.filter(order => order.items.some(item => item.productId === productId) && !current.some(existing => existing.orderId === order.orderId))]);
      const cursor = page.length === 20 ? page[page.length - 1].orderId : null;
      setNext(cursor === next ? null : cursor);
    } catch (reason) { if (active.current) setError(reason instanceof Error ? reason.message : "Delivered orders could not be loaded."); }
    finally { if (active.current) setLoadingMore(false); }
  }

  if (publicGallery) return <>{header}<main className="page product-review-page">
    <a className="text-action" href={`/product/${productId}`}>← Back to product</a>
    <h1>Customer reviews</h1>
    <ReviewPurchaseAction productId={productId} />
    <PublicReviews scope={{ productId }} />
  </main></>;

  return <>{header}<main className="page customer-orders product-review-page">
    <button type="button" className="text-action" onClick={() => navigate(`/product/${productId}`)}>← Back to product</button>
    <div className="title-row"><div><p className="eyebrow">YOUR PURCHASES</p><h1>Review this product</h1><p>Choose a delivered order to view or submit your review.</p></div></div>
    {sessionLoading ? <p role="status">Loading your account…</p> : !session ? <section className="panel"><h2>Sign in to continue</h2><p>Your reviews are linked to your delivered purchases.</p><button type="button" className="primary" onClick={() => navigate(loginUrlFor(`/reviews/${productId}`))}>Sign in</button></section> : <>
      {loading && <p role="status">Loading delivered orders…</p>}
      {error && <div className="error-state" role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Reload orders</button></div>}
      {!loading && !error && !orders.length && <section className="panel empty-state"><h2>No matching orders in this page</h2><p>{next ? "Load more delivered orders to continue looking." : "This product was not found among your delivered orders."}</p></section>}
      {!loading && orders.length > 0 && <div className="review-purchase-list">{orders.map(order => <article className="panel" key={order.orderId}><div><h2>{order.items.find(item => item.productId === productId)?.itemName ?? "Product"}</h2><p>{order.vendorName} · {order.orderNumber}</p><p>Placed {new Date(order.placedAt).toLocaleDateString("en-PK")}</p></div><button type="button" onClick={() => navigate(`/orders/${order.orderId}`)}>View order and review</button></article>)}</div>}
      {next && <button type="button" className="checkout-back" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading…" : "Load more delivered orders"}</button>}
    </>}
  </main></>;
}

function ReviewPurchaseAction({ productId }: { productId: string }) {
  const { session, loading } = useSession();
  const customer = session?.roles.includes("customer") ?? false;
  const userId = session?.userId;
  const [eligible, setEligible] = useState<{ orderId: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!customer || loading) return;
    let active = true;
    setEligible(null); setFailed(false);
    getReviewEligibility(productId)
      .then(result => { if (active) setEligible(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [customer, loading, userId, productId, retry]);

  if (loading) return <p role="status">Checking account…</p>;
  if (!session) return <p><a href={loginUrlFor(`/products/${productId}/reviews`)}>Sign in</a> to check whether you can review this product.</p>;
  if (!customer) return <p>Reviews can be written by customers after delivery.</p>;
  if (failed) return <p role="alert">Could not check your purchases. <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>;
  if (!eligible) return <p role="status">Checking delivered purchases…</p>;
  if (!eligible.orderId) return <p>You can review this product once per delivered order.</p>;
  return <p><a className="checkout-back" href={`/orders/${eligible.orderId}#review-purchase`}>Write a review</a></p>;
}
