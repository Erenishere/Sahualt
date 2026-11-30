"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { VendorHeader } from "@/components/vendor-header";
import { useVendorGate } from "@/hooks/use-vendor-gate";
import { backendGet, BackendRequestError } from "@/services/backend-client";
import styles from "./vendor-inventory.module.css";

type Product = { productId: string; productName: string; productStatus: string };
type ProductPage = { items: Product[]; nextAfter: string | null };
type Listing = { listingId: string; variantCode: string | null; color: string | null; size: string | null; availability: string; onHandQuantity: number | null; reservedQuantity: number };
type ProductDetails = { listings: Listing[]; hasMoreListings: boolean };
const errorMessage = (error: unknown) => error instanceof BackendRequestError ? error.message : "Inventory could not be loaded. Try again.";

function InventoryProduct({ vendorId, product }: { vendorId: string; product: Product }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<ProductDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open || details) return;
    let active = true;
    setLoading(true); setError("");
    backendGet<ProductDetails>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(product.productId)}`)
      .then(value => { if (active) setDetails(value); })
      .catch(reason => { if (active) setError(errorMessage(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, details, vendorId, product.productId, retry]);
  async function loadMoreListings() {
    const after = details?.listings.at(-1)?.listingId;
    if (!after || loadingMore) return;
    setLoadingMore(true); setMoreError("");
    try {
      const page = await backendGet<ProductDetails>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(product.productId)}?listingsAfter=${encodeURIComponent(after)}`);
      const existingIds = new Set(details.listings.map(item => item.listingId));
      if (page.listings.some(item => existingIds.has(item.listingId)) || (page.hasMoreListings && !page.listings.length)) {
        throw new Error("Additional variants could not be loaded. Please try again.");
      }
      setDetails(current => current ? { ...current, listings: [...current.listings, ...page.listings], hasMoreListings: page.hasMoreListings } : current);
    } catch (reason) { setMoreError(reason instanceof Error ? reason.message : errorMessage(reason)); }
    finally { setLoadingMore(false); }
  }
  const editor = `/vendor/${encodeURIComponent(vendorId)}/products/${encodeURIComponent(product.productId)}`;
  return <article className={styles.product}>
    <div className={styles.productHeader}><div><h2>{product.productName}</h2><p>{product.productStatus}</p></div>
      <button type="button" aria-expanded={open} aria-controls={`inventory-${product.productId}`} onClick={() => setOpen(value => !value)}>{open ? "Hide stock" : "View stock"}</button></div>
    <div id={`inventory-${product.productId}`} hidden={!open}>
      {loading && <p role="status">Loading stock…</p>}
      {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry stock</button></div>}
      {details && (details.listings.length ? <div className={styles.tableWrap}><table><caption className={styles.srOnly}>Stock for {product.productName}</caption><thead><tr><th scope="col">Variant</th><th scope="col">Availability</th><th scope="col">On hand</th><th scope="col">Reserved</th></tr></thead><tbody>{details.listings.map(listing => <tr key={listing.listingId}><th scope="row">{[listing.color, listing.size, listing.variantCode].filter(Boolean).join(" · ") || "Unnamed variant"}</th><td>{listing.availability.replaceAll("_", " ")}</td><td>{listing.onHandQuantity ?? "Unknown"}</td><td>{listing.reservedQuantity}</td></tr>)}</tbody></table></div> : <p>No listings have been added to this product.</p>)}
      {moreError && <p role="alert">{moreError}</p>}
      {details?.hasMoreListings && <button type="button" disabled={loadingMore} onClick={() => void loadMoreListings()}>{loadingMore ? "Loading…" : moreError ? "Retry more variants" : "Load more variants"}</button>}
      <Link href={editor}>Open product and manage stock →</Link>
    </div>
  </article>;
}

function Inventory({ vendorId }: { vendorId: string }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError(""); setProducts([]); setNext(null);
    backendGet<ProductPage>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products`)
      .then(page => { if (active) { setProducts(page.items); setNext(page.nextAfter); } })
      .catch(reason => { if (active) setError(errorMessage(reason)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vendorId, retry]);
  async function loadMore() {
    if (!next || loadingMore) return;
    setLoadingMore(true); setError("");
    try {
      const page = await backendGet<ProductPage>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products?after=${encodeURIComponent(next)}`);
      setProducts(current => [...current, ...page.items.filter(item => !current.some(existing => existing.productId === item.productId))]);
      setNext(page.nextAfter === next || !page.items.length ? null : page.nextAfter);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setLoadingMore(false); }
  }
  return <>
    {loading && <p role="status">Loading inventory…</p>}
    {error && <div className={styles.notice} role="alert"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Reload inventory</button></div>}
    {!loading && !error && !products.length && <div className={styles.notice}><h2>No products yet</h2><p>Create a draft product and add a listing to start tracking stock.</p><Link href="/vendor/products/new">Add a product</Link></div>}
    <div className={styles.list}>{products.map(product => <InventoryProduct key={product.productId} product={product} vendorId={vendorId} />)}</div>
    {next && <button className={styles.loadMore} type="button" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading…" : "Load more products"}</button>}
  </>;
}

export default function VendorInventoryPage() {
  const gate = useVendorGate();
  return <div className={styles.shell}><VendorHeader /><main className={styles.main}>
    <p className={styles.eyebrow}>ATELIER WORKSPACE</p><h1>Inventory</h1>
    <p className={styles.intro}>Review listing availability, stock on hand and reservations. Select a product to see its recorded variants.</p>
    {gate.kind === "ready" ? <Inventory key={gate.vendorId} vendorId={gate.vendorId} /> : gate.kind === "no-vendor" ? <div className={styles.notice}><h2>No store connected</h2><p>Register a store or ask its owner for access.</p><Link href="/vendor/register">Register a store</Link></div> : <p role="status">Loading vendor workspace…</p>}
  </main></div>;
}
