"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { backendGet, backendPut, BackendRequestError } from "@/services/backend-client";

type Readiness = {
  productStatus: string; eligibleListings: number; unknownStockListings: number;
  activeImages: number; indexedImages: number; pendingImages: number; failedImages: number; observedAt: string;
};

export function VendorProductReadiness({ vendorId, productId, canPublish, onStatusChange }: {
  vendorId: string; productId: string; canPublish: boolean; onStatusChange: (status: string) => void;
}) {
  const router = useRouter();
  const path = `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products/${encodeURIComponent(productId)}`;
  const [state, setState] = useState<Readiness | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<"pause" | "restore" | "archive" | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setState(null); setError("");
    backendGet<Readiness>(`${path}/readiness`).then(value => { if (active) setState(value); })
      .catch(reason => { if (active) setError(reason instanceof BackendRequestError ? reason.message : "Readiness is unavailable."); });
    return () => { active = false; };
  }, [path, revision]);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  async function transition() {
    if (!action || busy) return;
    setBusy(true); setError("");
    try {
      await backendPut(`${path}/lifecycle`, { action });
      if (action === "archive") router.push("/vendor/catalog");
      else { onStatusChange(action === "pause" ? "paused" : "draft"); refresh(); }
      setAction(null);
    } catch (reason) { setError(reason instanceof BackendRequestError ? reason.message : "Product could not be changed."); }
    finally { setBusy(false); }
  }
  return <section className="vendor-readiness" aria-label="Product readiness">
    <div><h2>Store and search readiness</h2><button type="button" onClick={refresh} disabled={busy}>Refresh status</button></div>
    {error && <p className="error-state" role="alert">{error}</p>}
    {!state && !error && <p role="status">Checking product readiness...</p>}
    {state && <>
      <dl>
        <div><dt>Publication</dt><dd>{state.productStatus}</dd></div>
        <div><dt>In-stock eligible listings</dt><dd>{state.eligibleListings}</dd></div>
        <div><dt>Listings with unknown stock</dt><dd>{state.unknownStockListings}</dd></div>
        <div><dt>Active images</dt><dd>{state.activeImages}</dd></div>
        <div><dt>Images indexed</dt><dd>{state.indexedImages}</dd></div>
        <div><dt>Images awaiting indexing</dt><dd>{state.pendingImages}</dd></div>
        <div><dt>Images with indexing failures</dt><dd>{state.failedImages}</dd></div>
      </dl>
      {!state.eligibleListings && <p>Check publication, price, availability and actual available stock before expecting customer search results.</p>}
      {state.failedImages > 0 && <p>Some images could not be indexed. Check the uploaded image and ask support to review the indexing failure.</p>}
      <small>Indexed counts reflect stored image status. Search also requires the current embedding version and a ready model service. Updated {new Date(state.observedAt).toLocaleString()}.</small>
      {canPublish && <div className="vendor-lifecycle-actions">
        {state.productStatus === "published" && <button type="button" onClick={() => setAction("pause")} disabled={busy}>Pause product</button>}
        {state.productStatus === "paused" && <button type="button" onClick={() => setAction("restore")} disabled={busy}>Return to draft</button>}
        <button type="button" onClick={() => setAction("archive")} disabled={busy}>Archive product</button>
      </div>}
      {action && <div role="group" aria-label="Confirm product change">
        <p>{action === "archive" ? "Archive this product? It will leave the catalog; existing order records are preserved." : action === "pause" ? "Pause new purchases for this product?" : "Return this product to draft? Publication requirements will be checked before publishing again."}</p>
        <button type="button" disabled={busy} onClick={() => void transition()}>{busy ? "Saving..." : "Confirm change"}</button>
        <button type="button" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
      </div>}
    </>}
  </section>;
}
