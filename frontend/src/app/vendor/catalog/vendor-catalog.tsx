"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { VendorHeader } from "@/components/vendor-header";
import { VendorProductSteps } from "@/components/vendor-product-steps";
import { useLocale } from "@/context/locale-context";
import { backendGet, backendPost, BackendRequestError } from "@/services/backend-client";
import { loginUrlFor } from "@/lib/route-policy";
import styles from "./vendor-catalog.module.css";

type Vendor = { vendorId: string; displayName: string; role: string };
type Session = { userId: string; vendors: Vendor[] };
type Product = {
  productId: string;
  productName: string;
  productStatus: string;
  hasCategory: boolean;
  hasRequiredAttributes?: boolean;
  hasValidDescription?: boolean;
  hasActiveImage: boolean;
  hasActiveDefaultVariant: boolean;
  hasCompleteListing: boolean;
};
type CatalogPage = { items: Product[]; nextAfter: string | null };
type CreatedDraft = { productId: string; productName: string; productStatus: string };
type DraftFields = { name: string; description: string; categoryId: string; draftId?: string };
type Category = { categoryId: string; name: string; parentId: string | null };
const emptyDraft: DraftFields = { name: "", description: "", categoryId: "" };
const publicationStatuses = ["draft", "published", "paused", "archived"] as const;

function catalogEndpoint(vendorId: string, status: string, after?: string): string {
  const query = new URLSearchParams();
  if (status) query.set("status", status);
  if (after) query.set("after", after);
  return `/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products${query.size ? `?${query}` : ""}`;
}

function missingRequirements(product: Product): string[] {
  const missing: string[] = [];
  if (!product.hasCategory) missing.push("active category");
  if (product.hasRequiredAttributes === false) missing.push("required category attributes");
  if (product.hasValidDescription === false) missing.push("120–500 character description");
  if (!product.hasActiveImage) missing.push("active image");
  if (!product.hasActiveDefaultVariant) missing.push("active default variant");
  if (!product.hasCompleteListing) missing.push("listing with price, currency, and confirmed stock");
  return missing;
}

function errorMessage(error: unknown): string {
  if (error instanceof BackendRequestError) return error.message;
  return "Catalog is unavailable. Please try again.";
}

function CreateDraftForm({ userId, vendorId, onSaving }: {
  userId: string; vendorId: string; onSaving: (saving: boolean) => void;
}) {
  const router = useRouter();
  const key = `sahulat-new-product:${userId}:${vendorId}`;
  const [fields, setFields] = useState<DraftFields>(emptyDraft);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoryError, setCategoryError] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const selectedCategory = categories?.some(category => category.categoryId === fields.categoryId) ?? false;
  const canSave = Boolean(fields.name.trim() && fields.description.trim() && (selectedCategory || fields.draftId));

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as DraftFields | null;
      if (saved && typeof saved.name === "string" && typeof saved.description === "string" && typeof saved.categoryId === "string") setFields(saved);
    } catch { /* The form remains usable if browser storage is unavailable. */ }
  }, [key]);

  useEffect(() => {
    let active = true;
    backendGet<Category[]>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/categories`)
      .then(result => { if (active) setCategories(result); })
      .catch(reason => { if (active) setCategoryError(errorMessage(reason)); });
    return () => { active = false; };
  }, [vendorId]);

  function update(next: DraftFields) {
    setFields(next);
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the active form in memory. */ }
  }

  async function createDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = fields.name.trim();
    const description = fields.description.trim();
    if (busy.current || !canSave) return;
    busy.current = true;
    setSaving(true);
    onSaving(true);
    setError("");
    try {
      const attempt = { ...fields, draftId: fields.draftId ?? crypto.randomUUID() };
      update(attempt);
      const product = await backendPost<CreatedDraft>(`/api/v1/vendors/${encodeURIComponent(vendorId)}/catalog/products`, {
        ...attempt, name, description,
      });
      try { sessionStorage.removeItem(key); } catch { /* The saved draft is already on the server. */ }
      const step = product.productName === name ? "price-stock" : "basics";
      router.push(`/vendor/${encodeURIComponent(vendorId)}/products/${encodeURIComponent(product.productId)}?step=${step}`);
    } catch (reason) {
      setError(errorMessage(reason));
      if (reason instanceof BackendRequestError && (reason.status === 400 || reason.status === 409)) {
        update({ ...fields, draftId: undefined });
      }
      if (reason instanceof BackendRequestError && reason.status === 401) {
        router.replace(loginUrlFor(window.location.pathname + window.location.search));
      }
    } finally {
      busy.current = false;
      setSaving(false);
      onSaving(false);
    }
  }

  return <form className={styles.createForm} onSubmit={createDraft}>
    <h2>Basics</h2>
    <label>Product name
      <input value={fields.name} onChange={event => update({ ...fields, name: event.target.value })} maxLength={200} required disabled={saving || !!fields.draftId} />
    </label>
    <label>Description
      <textarea value={fields.description} onChange={event => update({ ...fields, description: event.target.value })}
        aria-describedby="draft-description-hint" maxLength={5000} rows={3} required disabled={saving || !!fields.draftId} />
    </label>
    <p id="draft-description-hint">Publication requires a description of 120–500 characters.</p>
    <label>Product category
      <select value={fields.categoryId} onChange={event => update({ ...fields, categoryId: event.target.value })} required disabled={saving || !!fields.draftId || !categories}>
        <option value="">Select a category</option>
        {categories?.map(category => <option key={category.categoryId} value={category.categoryId}>
          {category.parentId ? "↳ " : ""}{category.name}
        </option>)}
      </select>
    </label>
    {categoryError && <p role="alert">{categoryError}</p>}
    {error && <p role="alert">{error}</p>}
    {error && fields.draftId && <p>Retry to recover your draft before making more edits.</p>}
    <button type="submit" disabled={saving || !canSave}>
      {saving ? "Saving draft…" : "Save draft and continue"}
    </button>
  </form>;
}

export function VendorCatalog({ createOnly = false }: { createOnly?: boolean }) {
  const router = useRouter();
  const { t } = useLocale();
  const [checkingSession, setCheckingSession] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [vendorId, setVendorId] = useState("");
  const [productStatus, setProductStatus] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const requestEpoch = useRef(0);

  useEffect(() => {
    let active = true;
    backendGet<Session>("/api/v1/auth/me")
      .then((current) => {
        if (!active) return;
        setSession(current);
        const stored = typeof window !== "undefined" ? window.localStorage.getItem("sahulat-active-vendor-id") : null;
        const chosen = current.vendors.find((v) => v.vendorId === stored) ?? current.vendors[0];
        setVendorId(chosen?.vendorId ?? "");
      })
      .catch((reason: unknown) => {
        if (!active) return;
        if (reason instanceof BackendRequestError && reason.status === 401) {
          router.replace(loginUrlFor(window.location.pathname + window.location.search));
          return;
        }
        setError(errorMessage(reason));
      })
      .finally(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    function handleSwitch(event: Event) {
      const nextId = (event as CustomEvent<string>).detail;
      if (nextId) setVendorId(nextId);
    }
    window.addEventListener("sahulat-active-vendor-changed", handleSwitch);
    return () => window.removeEventListener("sahulat-active-vendor-changed", handleSwitch);
  }, []);

  useEffect(() => {
    const epoch = ++requestEpoch.current;
    setProducts([]);
    setNextAfter(null);
    setLoadingMore(false);
    setError("");
    if (!vendorId || createOnly) return;
    setLoading(true);
    backendGet<CatalogPage>(catalogEndpoint(vendorId, productStatus))
      .then((page) => {
        if (requestEpoch.current !== epoch) return;
        setProducts(page.items);
        setNextAfter(page.nextAfter);
      })
      .catch((reason: unknown) => {
        if (requestEpoch.current !== epoch) return;
        if (reason instanceof BackendRequestError && reason.status === 401) {
          setSession(null);
          setVendorId("");
          router.replace(loginUrlFor(window.location.pathname + window.location.search));
        }
        setError(errorMessage(reason));
      })
      .finally(() => { if (requestEpoch.current === epoch) setLoading(false); });
  }, [vendorId, productStatus, router, createOnly, refreshVersion]);

  async function loadMore() {
    if (!vendorId || !nextAfter || loadingMore) return;
    const epoch = requestEpoch.current;
    setLoadingMore(true);
    setError("");
    try {
      const page = await backendGet<CatalogPage>(catalogEndpoint(vendorId, productStatus, nextAfter));
      if (requestEpoch.current !== epoch) return;
      const existingIds = new Set(products.map(product => product.productId));
      if (page.items.some(product => existingIds.has(product.productId)) || page.nextAfter === nextAfter ||
          (!page.items.length && page.nextAfter)) {
        setNextAfter(null);
        setError("Catalog changed while you were browsing. Refresh the list to continue.");
        return;
      }
      setProducts((current) => [...current, ...page.items]);
      setNextAfter(page.nextAfter);
    } catch (reason) {
      if (requestEpoch.current !== epoch) return;
      if (reason instanceof BackendRequestError && reason.status === 401) {
        setSession(null);
        setVendorId("");
        router.replace(loginUrlFor(window.location.pathname + window.location.search));
      }
      setError(errorMessage(reason));
    } finally {
      if (requestEpoch.current === epoch) setLoadingMore(false);
    }
  }

  const canEdit = session?.vendors.find((vendor) => vendor.vendorId === vendorId)?.role;
  const showCreateForm = canEdit === "owner" || canEdit === "manager" || canEdit === "staff";

  return <main className={styles.page}>
    <VendorHeader switchingDisabled={creating} />
    <section className={styles.panel} aria-labelledby="catalog-title">
      <h1 id="catalog-title">{createOnly ? "Add a product" : "Your catalog"}</h1>
      <p className={styles.intro}>{createOnly ? "Save your draft as you add the information needed for publication." : "Review products and the records needed for publication."}</p>
      {createOnly && <><Link className={styles.link} href="/vendor/catalog">Back to catalog</Link><VendorProductSteps current="basics" /></>}

      {checkingSession ? <p role="status">Checking your session…</p> : !session ? (
        <div className={styles.card}>
          <h2>Sign in to view your catalog</h2>
          <p>Your products are available only to active members of your vendor account.</p>
          <Link className={styles.link} href={loginUrlFor("/vendor/catalog")}>Sign in to your vendor account</Link>
        </div>
      ) : session.vendors.length === 0 ? (
        <div className={styles.card}>Your account has no active vendor membership.</div>
      ) : <>
        {!createOnly && <label className={styles.vendorSelect}>{t("publicationStatus")}
          <select aria-label={t("publicationStatus")} value={productStatus} onChange={(event) => setProductStatus(event.target.value)}>
            <option value="">{t("currentCatalog")}</option>
            {publicationStatuses.map(status => <option key={status} value={status}>{t(status)}</option>)}
          </select>
        </label>}
        {!createOnly && showCreateForm && <Link className={styles.link} href="/vendor/products/new">Add a product</Link>}
        {createOnly && showCreateForm && <CreateDraftForm key={`${session.userId}:${vendorId}`}
          userId={session.userId} vendorId={vendorId} onSaving={setCreating} />}
        {createOnly && !showCreateForm && <p className={styles.card}>Your current role cannot create products. Contact the store owner or manager.</p>}
        {!createOnly && (loading ? <p role="status">Loading products…</p> : products.length === 0 && !error ? (
          <div className={styles.card}>
            <h2>{productStatus ? t("emptyPublicationStatus") : "No products yet"}</h2>
            <p>{productStatus ? t("choosePublicationStatus") : "Draft products created by your team will appear here."}</p>
          </div>
        ) : <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Vendor product catalog</caption>
            <thead><tr><th scope="col">Product</th><th scope="col">Publication</th><th scope="col">Readiness</th><th scope="col">Action</th></tr></thead>
            <tbody>{products.map((product) => {
              const missing = missingRequirements(product);
              const status = publicationStatuses.find(value => value === product.productStatus);
              return <tr key={product.productId}>
                <th scope="row"><span className={styles.productName}>{product.productName}</span><small>{product.productId}</small></th>
                <td><span className={styles.status}>{status ? t(status) : product.productStatus}</span></td>
                <td>{status === "archived" ? "—" :
                  missing.length === 0 ? <span className={styles.ready}>Ready for publication review</span> : <span className={styles.missing}>Needs: {missing.join(", ")}</span>}</td>
                <td>{status === "archived" ? t("readOnly") :
                  <Link className={styles.link} href={`/vendor/${encodeURIComponent(vendorId)}/products/${encodeURIComponent(product.productId)}`}>Open product</Link>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>)}
        {!createOnly && nextAfter && <button className={styles.loadMore} type="button" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? "Loading…" : "Load more products"}
        </button>}
      </>}
      {error && <div className={styles.error} role="alert"><p>{error}</p>{!createOnly && vendorId && <button type="button" onClick={() => setRefreshVersion(value => value + 1)}>Refresh catalog</button>}</div>}
    </section>
  </main>;
}

