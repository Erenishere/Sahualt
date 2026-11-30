"use client";
import { useFormNotifications } from "@/context/notification-context";
/* eslint-disable @next/next/no-img-element */
import Image from "next/image";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { VoiceSearchDialog, type VoiceLanguage } from "@/components/voice-search-dialog";
import { SahulatBrand } from "@/components/sahulat-brand";
import { ProductGallery } from "@/components/product-gallery";
import { ProductInformation } from "@/components/product-information";
import { CustomerCart, CustomerCartCheckout } from "@/components/customer-cart";
import { CustomerAccount } from "@/components/customer-account";
import { CustomerNotifications } from "@/components/customer-notifications";
import { FollowStoreButton } from "@/components/follow-store-button";
import { ProductReviewRating, PublicReviews } from "@/components/public-reviews";
import { StorefrontAbout, StorefrontHeader } from "@/components/storefront-profile";
import { CustomerOffers } from "@/components/customer-offers";
import { CustomerOrders } from "@/components/customer-orders";
import { CustomerProductReviews } from "@/components/customer-product-reviews";
import { useCart } from "@/context/cart-context";
import type { CatalogCategory, PublicProductDetails, PublicProductSummary } from "@/types/marketplace";
import { notFound } from "next/navigation";
import { useSession } from "@/context/session-context";
import { canAccessRoute, defaultWorkspacePath, isCustomerOnlyRoute, loginUrlFor, postLoginPath } from "@/lib/route-policy";
import { isHomepageProductEligible } from "@/lib/homepage-catalog";
import { listingAvailability } from "@/lib/product-presentation";
import { containDialogTab } from "@/lib/dialog-focus";
import { priceFilterError, readCatalogSearchState, writeCatalogSearchState, type CatalogSearchState } from "@/lib/catalog-search-state";
import { authErrors, type AuthMode } from "@/lib/auth-validation";
import { recoveryOptions, requestRecovery, resetPassword } from "@/services/auth-recovery-api";
import { BackendRequestError, backendGet } from "@/services/backend-client";
import { searchFashionClipImage, searchFashionClipText, type FashionClipPilotPage } from "@/services/fashionclip-pilot";
import {
  catalogImageUrl,
  createOffer,
  formatMoney,
  getCatalogCategories,
  getProduct,
  getStore,
  type PublicStoreProfile,
  productImageUrl,
  recordSearchClick,
  registerCustomer,
  searchCatalog,
  searchCatalogImage,
  searchFashionClipCatalogImage,
  searchFashionClipCatalogText,
  searchFashionClipCatalogMultimodal,
  type MultimodalSearchOptions,
  type CatalogSearchPage,
} from "@/services/marketplace-api";

const fashionClipPilotEnabled = process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_FASHIONCLIP_PILOT === "1";
const fashionClipCatalogEnabled = process.env.NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED === "1";

function go(path: string) {
  if (path === "/profile") path = "/account";
  if (path === "/offers" || path.startsWith("/offers/")) path = `/account${path}`;
  if (path.startsWith("/vendor") || path.startsWith("/admin")) {
    location.assign(path);
    return;
  }
  history.pushState({}, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

function usePath(initialPath: string) {
  const [path, setPath] = useState(initialPath);
  useEffect(() => {
    const sync = () => { if(location.pathname === "/profile") history.replaceState({}, "", `/account${location.search}`); setPath(location.pathname + location.search); };
    sync();
    addEventListener("popstate", sync);
    return () => removeEventListener("popstate", sync);
  }, []);
  return path;
}

function errorMessage(error: unknown): string {
  return error instanceof BackendRequestError ? error.message : "Something went wrong. Please try again.";
}

const SEARCH_CACHE_KEY = "sahulat-search-cache";

function readSearchCache(): CatalogSearchPage | null {
  try {
    return JSON.parse(sessionStorage.getItem(SEARCH_CACHE_KEY) || "null") as CatalogSearchPage | null;
  } catch {
    return null;
  }
}

function writeSearchCache(page: CatalogSearchPage) {
  sessionStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(page));
  dispatchEvent(new Event("sahulat-search-updated"));
}

const Status = ({ label }: { label: string }) => (
  <span className={`status ${label.toLowerCase().replaceAll(" ", "-")}`}>{label}</span>
);


function Logo() {
  return <SahulatBrand className="logo" onClick={() => go("/")} />;
}

function MarketplaceFooter() {
  return <footer className="marketplace-footer">
    <div className="footer-intro"><Logo /><p>Support local. Discover something wonderful.</p><small>© {new Date().getFullYear()} Sahulat AI</small></div>
    <div><h2>Shop</h2><button type="button" onClick={() => go("/search")}>Explore products</button><button type="button" onClick={() => go("/orders")}>My orders</button><button type="button" onClick={() => go("/account/offers")}>My offers</button></div>
    <div><h2>Vendors</h2><button type="button" onClick={() => go("/vendor")}>Vendor workspace</button><button type="button" onClick={() => go("/vendor/register")}>Start selling</button></div>
    <div><h2>Account</h2><button type="button" onClick={() => go("/account")}>My account</button><button type="button" onClick={() => go("/cart")}>My cart</button></div>
    <div><h2>Payment</h2><p>Cash on delivery</p><small>Available at checkout</small></div>
  </footer>;
}

function NavSearch() {
  const [query, setQuery] = useState("");
  const pilot = fashionClipPilotEnabled;

  return (
    <form
      className="nav-search"
      aria-label={pilot ? "Search the FashionCLIP pilot gallery" : "Search the marketplace"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!query.trim()) return;
        go(`/search?q=${encodeURIComponent(query.trim())}&mode=${pilot ? "fashionclip" : "text"}`);
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4 4" />
      </svg>
      <label className="sr-only" htmlFor="nav-catalog-search">Search products</label>
      <input
        id="nav-catalog-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={pilot ? "Search styles in the FashionCLIP test gallery" : "Search products and categories"}
      />
    </form>
  );
}

function Nav() {
  const { cart } = useCart();
  const cartCount = cart?.groups.reduce((sum, group) => sum + group.lines.reduce((count, line) => count + line.quantity, 0), 0) ?? 0;
  const { session, loading } = useSession();
  const [open, setOpen] = useState(false);
  const vendorHref = session?.vendors[0]
    ? `/vendor`
    : "/vendor";
  const isAdmin = session?.roles?.includes("admin") ?? false;

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <header className="nav marketplace-nav">
      <Logo />
      <nav id="marketplace-menu" className={open ? "open" : ""} aria-label="Marketplace navigation">
        <button type="button" onClick={() => { go("/"); setOpen(false); }}>Shop</button>
        <button type="button" onClick={() => { go("/account/offers"); setOpen(false); }}>My Offers</button>
        <button type="button" onClick={() => { go("/orders"); setOpen(false); }}>My Orders</button>
        <button className="nav-menu-cart" type="button" onClick={() => { go("/cart"); setOpen(false); }}>My Cart{cartCount ? ` (${cartCount})` : ""}</button>
        <button type="button" onClick={() => { go(vendorHref); setOpen(false); }}>For Vendors</button>
        {isAdmin && (
          <button type="button" onClick={() => { go("/admin"); setOpen(false); }}>Admin</button>
        )}
        {!loading && !session && (
          <button className="nav-menu-sign-in" type="button" onClick={() => { go("/login"); setOpen(false); }}>Sign In</button>
        )}
      </nav>
      <NavSearch />
      <button className="nav-icon nav-cart" type="button" onClick={() => go("/cart")} aria-label={`View cart${cartCount ? `, ${cartCount} items` : ""}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M3.5 4.5h2l1.7 10.2h10.9l1.7-7.4H7" />
          <circle cx="9" cy="19" r="1.25" />
          <circle cx="17" cy="19" r="1.25" />
        </svg>
        {cartCount > 0 && <span className="cart-badge">{cartCount > 99 ? "99+" : cartCount}</span>}
      </button>
      <button className="nav-icon nav-account" type="button" onClick={() => go(session ? "/account" : "/login")} aria-label="Account">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
        </svg>
      </button>
      {!loading && !session ? (
        <button className="nav-sign-in" type="button" onClick={() => go("/login")}>Sign In</button>
      ) : session ? (
        <button className="nav-user" type="button" onClick={() => go("/account")} aria-label="Open profile">AU</button>
      ) : null}
      <button className="mobile-menu" type="button" onClick={() => setOpen(!open)} aria-label={open ? "Close navigation" : "Open navigation"} aria-controls="marketplace-menu" aria-expanded={open}>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          {open ? <path d="m6 6 12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
    </header>
  );
}

function CustomerNotice({ title, description, actionLabel, actionPath }: {
  title: string;
  description: string;
  actionLabel?: string;
  actionPath?: string;
}) {
  return <>
    <Nav />
    <main className="customer-notice-page">
      <section className="customer-notice">
        <p className="customer-notice-eyebrow">Sahulat AI marketplace</p>
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="customer-notice-actions">
          {actionLabel && actionPath && <button type="button" className="primary" onClick={() => {
            const target = actionPath === "/login" && typeof window !== "undefined"
              ? loginUrlFor(window.location.pathname + window.location.search)
              : actionPath;
            go(target);
          }}>{actionLabel}</button>}
          <button type="button" onClick={() => go("/")}>Back to shop</button>
        </div>
      </section>
    </main>
  </>;
}

function SearchBar({
  big = false,
  pilot = false,
  mode = "text",
  onImage,
  onVoice,
  initialQuery = "",
  onSearch,
  onQueryChange,
  busy = false,
  allowEmpty = false,
}: {
  onSearch?: (query: string) => void;
  onQueryChange?: (query: string) => void;
  busy?: boolean;
  allowEmpty?: boolean;
  big?: boolean;
  pilot?: boolean;
  mode?: string;
  onImage?: () => void;
  onVoice?: (query: string) => void;
  initialQuery?: string;
}) {
  const [localQuery, setQuery] = useState(initialQuery);
  const query = onQueryChange ? initialQuery : localQuery;
  useEffect(() => setQuery(initialQuery), [initialQuery]);
  return (
    <form
      className={`search ${big ? "big" : ""}`}
      aria-label={pilot ? "Search the FashionCLIP pilot gallery" : "Search the product catalog"}
      onSubmit={(e) => {
        e.preventDefault();
        if (!query.trim() && !allowEmpty) return;
        if (onSearch) onSearch(query.trim());
        else go(`/search?q=${encodeURIComponent(query.trim())}&mode=${pilot ? "fashionclip" : mode}`);
      }}
    >
      <div className="search-field">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="6.5" />
          <path d="m16 16 4 4" />
        </svg>
        <label className="sr-only" htmlFor="catalog-search">Search products</label>
        <input
          id="catalog-search"
          maxLength={onSearch ? 200 : undefined}
          value={query}
          onChange={(e) => { if (onQueryChange) onQueryChange(e.target.value); else setQuery(e.target.value); }}
          placeholder={pilot ? "Describe a style, color, or garment" : "Try ‘black embroidered kurta’"}
          aria-label="Search products"
          dir="auto"
        />
        {query && <button className="search-clear" type="button" onClick={() => { if (onQueryChange) onQueryChange(""); else setQuery(""); }}>Clear</button>}
      </div>
      {!pilot && <button className="search-mode" type="button" onClick={() => onVoice?.(query)} disabled={!onVoice} aria-label="Search by voice" title="Search by voice">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v4m-3 0h6" />
        </svg>
        <span>Voice</span>
      </button>}
      <button className="search-mode" type="button" onClick={onImage} disabled={!onImage} aria-label="Search by image" title="Search by image">
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="9" cy="10" r="2" />
          <path d="m5 17 4-4 3 3 2-2 5 3" />
        </svg>
        <span>Image</span>
      </button>
      <button className="primary" type="submit" disabled={busy || (!query.trim() && !allowEmpty)}>{busy ? "Searching..." : "Search"}</button>
    </form>
  );
}

function LiveSearchComposer({ initialQuery = "", big = false, options = {} }: {
  initialQuery?: string; big?: boolean; options?: MultimodalSearchOptions;
}) {
  const [modal, setModal] = useState<"image" | "voice" | null>(null);
  const [image, setImage] = useState<File>();
  const [audio, setAudio] = useState<File>();
  const [typedQuery, setTypedQuery] = useState(initialQuery);
  const [transcript, setTranscript] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>("en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setTypedQuery(initialQuery), [initialQuery]);
  async function submit(query: string) {
    const combinedQuery = [query.trim(), transcript.trim()].filter(Boolean).join(" ");
    if (combinedQuery.length > 200) { setError("The combined text and transcript must be 200 characters or fewer."); return; }
    if (!image && !transcript) {
      const params = new URLSearchParams({ q: combinedQuery, mode: "fashionclip-live" });
      if (options.vendor) params.set("vendor", options.vendor);
      if (options.category) params.set("category", options.category);
      go(`/search?${params}`);
      return;
    }
    setBusy(true); setError("");
    try {
      const result = await searchFashionClipCatalogMultimodal({ ...options, query: combinedQuery, image, recordingProvenance: audio, language });
      writeSearchCache({ mode: "fashionclip-live-multimodal", query: result.query, searchId: result.searchId,
        transcript, modalities: [
          ...(query.trim() ? ["text"] : []), ...(transcript.trim() ? ["voice"] : []), ...(image ? ["image"] : []),
        ], language,
        items: result.results.map(match => match.product), nextAfter: null });
      const params = new URLSearchParams({ mode: "fashionclip-live-multimodal" });
      if (options.vendor) params.set("vendor", options.vendor);
      go(`/search?${params}`);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <>
    <SearchBar big={big} initialQuery={typedQuery} onQueryChange={setTypedQuery} mode="fashionclip-live" busy={busy} allowEmpty={Boolean(image || audio || transcript)}
      onSearch={query => void submit(query)} onImage={() => setModal("image")} onVoice={() => setModal("voice")} />
    <div className="search-attachments" aria-live="polite">
      {image && <p className="attachment-pill"><span>Image: {image.name}</span> <button type="button" onClick={() => setImage(undefined)}>Remove image</button></p>}
      {transcript && <p className="attachment-pill"><span>Voice ({language === "en" ? "English" : language === "ur" ? "Urdu" : language === "sd" ? "Sindhi" : "Pashto (experimental)"}): {transcript}</span> <button type="button" onClick={() => { setTranscript(""); setAudio(undefined); }}>Remove voice</button></p>}
    </div>
    {error && <div className="error-state" role="alert"><p>{error}</p>
      <button type="button" disabled={busy} onClick={() => void submit(typedQuery)}>Try search again</button>
    </div>}
    {modal && <DiscoveryModal type={modal} close={() => setModal(null)} onAttach={setImage} voiceContext={typedQuery}
      onTranscript={(text, code, recording) => { setTranscript(text); setAudio(recording ?? undefined); setLanguage(code); }} />}
  </>;
}

function availabilityLabel(product: PublicProductSummary): string {
  if (product.availableStock === null) return "Stock unknown";
  if (product.availableStock === 0) return "Out of stock";
  if (product.availableStock <= 5) return "Low stock";
  return "Available";
}

function ProductCards({ items, searchIds = {} }: { items: PublicProductSummary[]; searchIds?: Record<string, string> }) {
  function openProduct(product: PublicProductSummary) {
    const searchId = searchIds[product.productId];
    if (searchId) recordSearchClick(searchId, product.productId);
    go(product.matchedListingId
      ? `/product/${product.productId}?listingId=${encodeURIComponent(product.matchedListingId)}`
      : `/product/${product.productId}`);
  }
  return (
    <div className="cards">
      {items.map((product) => (
        <article
          className="card"
          key={product.productId}
          role="link"
          tabIndex={0}
          onClick={() => openProduct(product)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openProduct(product);
            }
          }}
        >
          <div>
            {product.primaryImageId ? <img src={productImageUrl(product)} alt={product.name} />
              : <span className="catalog-image-unavailable" role="img" aria-label="Product image unavailable">Image unavailable</span>}
          </div>
          <small>{product.vendorName}</small>
          <h3>{product.name}</h3>
          {(product.matchedColor || product.matchedSize) && <small>
            {[product.matchedColor, product.matchedSize].filter(Boolean).join(" · ")}
          </small>}
          <b>{formatMoney(product.startingPrice, product.currency)}</b>
          <span>{availabilityLabel(product)}</span>
          <em>View Product →</em>
        </article>
      ))}
    </div>
  );
}

function Section({ title, sub, children, action }: {
  title: string; sub?: string; children: ReactNode; action?: { label: string; path: string };
}) {
  return (
    <section className="section">
      <div className="section-title"><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
        {action && <button type="button" className="section-action" onClick={() => go(action.path)}>{action.label} <span aria-hidden="true">→</span></button>}
      </div>
      {children}
    </section>
  );
}

function DiscoveryModal({ type, close, fashionClipLive = false, searchOptions, onAttach, onTranscript, voiceContext = "" }: {
  type: "image" | "voice";
  close: () => void;
  fashionClipLive?: boolean;
  searchOptions?: MultimodalSearchOptions;
  onAttach?: (file: File, language: VoiceLanguage) => void;
  onTranscript?: (text: string, language: VoiceLanguage, recording: File | null) => void;
  voiceContext?: string;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const imageDialog = useRef<HTMLDivElement>(null);
  const imageAttempt = useRef({ value: 0 });
  const closeImage = useRef(close);
  useEffect(() => { closeImage.current = close; }, [close]);
  useEffect(() => {
    if (type !== "image") return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const attempts = imageAttempt.current;
    document.body.style.overflow = "hidden";
    imageDialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") { attempts.value++; closeImage.current(); }
    };
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
      attempts.value++;
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [type]);
  useEffect(() => {
    if (!imageFile) { setPreview(null); return; }
    const url = URL.createObjectURL(imageFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);
  if (type === "voice") return <VoiceSearchDialog contextQuery={voiceContext} onClose={close} onUseTranscript={(text, language, recording) => {
    if (onTranscript) onTranscript(text, language, recording);
    else {
      const params = new URLSearchParams({
        q: [voiceContext.trim(), text.trim()].filter(Boolean).join(" "),
        mode: "text", source: "voice", typed: voiceContext.trim() ? "1" : "0", language,
      });
      go(`/search?${params}`);
    }
    close();
  }} />;

  function loadImage(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setImageFile(null); setPreview(null);
      setError("Choose a JPEG, PNG, or WebP image up to 5 MB.");
      return;
    }
    setImageFile(file);
    setError("");
  }
  async function runImageSearch() {
    if (!imageFile) { setError("Upload an image first."); return; }
    if (onAttach) { onAttach(imageFile, "en"); close(); return; }
    const attempts = imageAttempt.current;
    const attempt = ++attempts.value;
    setBusy(true); setError("");
    try {
      if (fashionClipLive) {
        const result = await searchFashionClipCatalogImage(imageFile, searchOptions);
        if (attempt !== attempts.value) return;
        writeSearchCache({ mode: "FashionCLIP experimental image", query: null, searchId: result.searchId,
          items: result.results.map(match => match.product), nextAfter: null });
        go("/search?mode=fashionclip-live-image");
      } else {
        const result = await searchCatalogImage(imageFile);
        if (attempt !== attempts.value) return;
        writeSearchCache(result);
        go("/search?mode=image");
      }
      close();
    } catch (reason) { if (attempt === attempts.value) setError(errorMessage(reason)); }
    finally { if (attempt === attempts.value) setBusy(false); }
  }
  function dismissImage() { imageAttempt.current.value++; close(); }
  return createPortal(<div className="backdrop" onMouseDown={dismissImage}>
    <div ref={imageDialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="image-dialog-title"
      onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); dismissImage(); }
        if (event.key === "Tab") {
          const controls = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }} onMouseDown={event => event.stopPropagation()}>
      <button className="x" type="button" onClick={dismissImage} aria-label="Close image search">×</button>
      <p className="eyebrow">VISUAL DISCOVERY</p><h2 id="image-dialog-title">Search by Image</h2>
      <div className="drop" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!busy) loadImage(event.dataTransfer.files[0]); }}>
        {preview ? <img className="upload-image" src={preview} alt="Uploaded preview" onError={() => {
          setImageFile(null); setError("This image could not be displayed. Choose a different file.");
        }} /> : <b>Drop an image here</b>}
        {imageFile && <span>{imageFile.name}</span>}
        <button type="button" disabled={busy} onClick={() => fileInput.current?.click()}>{imageFile ? "Replace image" : "Browse image"}</button>
        {imageFile && <button type="button" disabled={busy} onClick={() => { setImageFile(null); setPreview(null); setError(""); if (fileInput.current) fileInput.current.value = ""; }}>Remove image</button>}
        <small>JPEG, PNG, or WebP, up to 5 MB</small>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={event => { loadImage(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
      <button className="primary wide" type="button" disabled={busy || !imageFile} onClick={() => void runImageSearch()}>
        {busy ? "Searching…" : onAttach ? "Attach image" : "Find similar products"}
      </button>
      {error && <p className="error-state" role="alert">{error}</p>}
    </div>
  </div>, document.body);
}

type HomeCategoryArt = "women" | "men" | "textile" | "bag" | "footwear" | "jewellery" | "beauty" | "home" | "electronics";

function categoryArtFor(label: string): HomeCategoryArt {
  const normalized = label.toLowerCase();
  if (/dupatta|scarf|fabric|unstitched/.test(normalized)) return "textile";
  if (/women|ladies|lawn|dress|fashion/.test(normalized)) return "women";
  if (/men|kurta|menswear/.test(normalized)) return "men";
  if (/shoe|footwear/.test(normalized)) return "footwear";
  if (/jewel/.test(normalized)) return "jewellery";
  if (/bag|accessor/.test(normalized)) return "bag";
  if (/beauty|care|cosmetic/.test(normalized)) return "beauty";
  if (/home|living|decor|plant|ceramic/.test(normalized)) return "home";
  if (/electronic|gadget|phone|audio/.test(normalized)) return "electronics";
  return "home";
}

function FeatureIcon({ name }: { name: "spark" | "store" | "shield" | "delivery" }) {
  if (name === "spark") {
    return <svg aria-hidden="true" viewBox="0 0 32 32"><path d="M16 3l2.6 7.4L26 13l-7.4 2.6L16 23l-2.6-7.4L6 13l7.4-2.6L16 3Z" /><path d="m25 20 1.2 3.3 3.3 1.2-3.3 1.2L25 29l-1.2-3.3-3.3-1.2 3.3-1.2L25 20Z" /></svg>;
  }
  if (name === "store") {
    return <svg aria-hidden="true" viewBox="0 0 32 32"><path d="M6 13h20v14H6zM4 10l3-6h18l3 6-2 4H6l-2-4Z" /><path d="M12 27v-8h8v8M10 10v4m6-4v4m6-4v4" /></svg>;
  }
  if (name === "shield") {
    return <svg aria-hidden="true" viewBox="0 0 32 32"><path d="M16 3 26 7v8c0 6.5-4.2 11.2-10 14-5.8-2.8-10-7.5-10-14V7l10-4Z" /><path d="m11 16 3.2 3.2L21 12.5" /></svg>;
  }
  return <svg aria-hidden="true" viewBox="0 0 32 32"><path d="M4 7h15v15H4zM19 12h5l4 5v5h-9z" /><circle cx="10" cy="24" r="3" /><circle cx="24" cy="24" r="3" /></svg>;
}

function CategoryArtwork({ art, product }: { art: HomeCategoryArt; product?: PublicProductSummary }) {
  if (product?.primaryImageId) return <img src={productImageUrl(product)} alt="" />;
  if (art === "women" || art === "men") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="m55 15-28 19 12 24 15-10-5 50h53l-5-50 15 10 12-24-28-19M64 15c0 15 23 15 23 0M76 29v24" /></svg>;
  }
  if (art === "textile") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="M43 16h61v78H43zM54 16v78M65 29h28M65 42h28M65 55h28M43 94v6m12-6v6m12-6v6m12-6v6m12-6v6m13-6v6" /></svg>;
  }
  if (art === "bag") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="M39 38h72l7 60H32l7-60ZM57 38V26a18 18 0 0 1 36 0v12M52 49v8m46-8v8M65 72h21" /></svg>;
  }
  if (art === "footwear") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="M16 80c18-3 29-13 40-34 3-6 10-8 16-4l24 17c8 6 19 9 31 10 7 1 11 5 11 11H16Z" /><path d="M91 36h33v38M96 36v-9c0-8 6-14 14-14s14 6 14 14v9" /><path d="M26 73c16-2 25-11 34-29" /></svg>;
  }
  if (art === "jewellery") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="M48 12v19m54-19v19" /><circle cx="48" cy="39" r="10" /><circle cx="102" cy="39" r="10" /><path d="M38 47 24 83l24 15 24-15-14-36M92 47 78 83l24 15 24-15-14-36" /><path d="m24 83 24-5 24 5m6 0 24-5 24 5" /></svg>;
  }
  if (art === "beauty") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="M18 39h31l-4 57H22l-4-57Z" /><path d="M26 29h15v10M65 21h27v75H65zM72 13h13v8M106 48h26v48h-26zM112 36h14v12" /><path d="M23 65c10 5 17 5 23 0" /></svg>;
  }
  if (art === "home") {
    return <svg aria-hidden="true" viewBox="0 0 150 110"><path d="M34 78h86v7H34zM43 85v13m68-13v13" /><path d="M55 51h34l-4 27H59l-4-27Z" /><path d="M72 52c-1-17-12-26-24-30 1 13 8 25 24 30Zm2-1c6-17 18-24 31-23-5 15-15 24-31 23Zm0 1c-11-10-12-23-7-34 10 9 14 20 7 34Z" /></svg>;
  }
  return <svg aria-hidden="true" viewBox="0 0 150 110"><rect x="25" y="42" width="35" height="56" rx="5" /><path d="M32 50h21M39 90h7" /><path d="M82 78V49c0-18 12-32 28-32s28 14 28 32v29" /><rect x="76" y="67" width="15" height="28" rx="7" /><rect x="129" y="67" width="15" height="28" rx="7" /></svg>;
}

function HomePage() {
  const [modal, setModal] = useState<"image" | "voice" | null>(null);
  const [voiceContext, setVoiceContext] = useState("");
  const [featured, setFeatured] = useState<PublicProductSummary[]>([]);
  const [featuredSearchIds, setFeaturedSearchIds] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [categoryRequestVersion, setCategoryRequestVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setFeatured([]);
    setFeaturedSearchIds({});
    searchCatalog({ limit: 24, inStock: true, currency: "PKR" })
      .then((page) => {
        if (active) {
          setFeatured(page.items.filter(isHomepageProductEligible).slice(0, 8));
          if (page.searchId) setFeaturedSearchIds(Object.fromEntries(page.items.map(item => [item.productId, page.searchId!])));
        }
      })
      .catch((reason) => {
        if (active) {
          setFeatured([]);
          setError(navigator.onLine ? errorMessage(reason) : "You’re offline. Reconnect, then try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [requestVersion]);

  useEffect(() => {
    let active = true;
    setCategoriesLoading(true);
    setCategoriesError("");
    getCatalogCategories()
      .then(items => {
        if (!active) return;
        const named = items.filter(item => item.name.trim() && item.slug.trim());
        const roots = named.filter(item => item.parentId === null);
        setCategories((roots.length ? roots : named).slice(0, 6));
      })
      .catch(reason => {
        if (active) {
          setCategories([]);
          setCategoriesError(navigator.onLine ? errorMessage(reason) : "You’re offline. Reconnect, then try again.");
        }
      })
      .finally(() => { if (active) setCategoriesLoading(false); });
    return () => { active = false; };
  }, [categoryRequestVersion]);

  const vendors = [...new Map(featured.map((product) => [product.vendorSlug, product])).values()].slice(0, 3);
  const heroProduct = featured[0];
  const examples = ["Embroidered kurta", "Lawn suit", "Cotton kurta"];

  return (
    <>
      <Nav />
      <main className="customer-home">
        <aside className="home-trust-bar" aria-label="Shopping safety">
          <span>Sahulat never asks for advance payment on WhatsApp.</span>
          <span>Cash on delivery at checkout</span>
        </aside>
        <section className="home-hero">
          <div className="home-hero-copy">
            <p className="eyebrow">DISCOVER PAKISTANI STYLE</p>
            <h1><span>Find something</span><br /><i>beautifully yours.</i></h1>
            <p className="home-lede">Explore pieces from local stores, and discover your next favorite with text, image or voice search.</p>
            {fashionClipCatalogEnabled ? <LiveSearchComposer big /> : <SearchBar
              big onImage={() => setModal("image")} onVoice={query => { setVoiceContext(query); setModal("voice"); }} />}
            {fashionClipPilotEnabled && (
              <button className="pilot-entry" type="button" onClick={() => go("/search?mode=fashionclip")}>
                Explore the visual search pilot <span aria-hidden="true">→</span>
              </button>
            )}
            <div className="chips" aria-label="Example searches">
              <span>TRY</span>
              {examples.map((example) => (
              <button key={example} type="button" dir="auto" onClick={() => go(`/search?q=${encodeURIComponent(example)}&mode=${fashionClipPilotEnabled ? "fashionclip" : fashionClipCatalogEnabled ? "fashionclip-live" : "text"}`)}>{example}</button>
              ))}
            </div>
            <div className="home-features" aria-label="Marketplace benefits">
              <article><span><FeatureIcon name="spark" /></span><div><b>Multimodal Search</b><small>Text, image or voice</small></div></article>
              <article><span><FeatureIcon name="store" /></span><div><b>Local Vendors</b><small>Published marketplace catalog</small></div></article>
              <article><span><FeatureIcon name="shield" /></span><div><b>Clear Details</b><small>Prices and stock information</small></div></article>
              <article><span><FeatureIcon name="delivery" /></span><div><b>Offer Ready</b><small>Where vendors enable offers</small></div></article>
            </div>
          </div>
          <div className="home-hero-visual">
            <div className="hero-photo">
              <Image
                src="/home/hero-editorial.webp"
                alt="Editorial image of a woman wearing a black embroidered Pakistani outfit"
                fill
                priority
                sizes="(min-width: 1280px) 42vw, (min-width: 769px) 45vw, 100vw"
              />
            </div>
            <div className="hero-accent" aria-hidden="true">
              <svg viewBox="0 0 76 76">
                <circle cx="31" cy="31" r="18" />
                <path d="m44 44 13 13M9 31h7M31 9v7" />
                <path d="m61 14 1.8 5.2L68 21l-5.2 1.8L61 28l-1.8-5.2L54 21l5.2-1.8L61 14Z" />
              </svg>
            </div>
            {featured.length > 1 && (
              <div className="hero-thumbnails" aria-label="Featured products">
                {featured.slice(0, 3).map((product, index) => (
                  <button className={index === 0 ? "active" : undefined} key={product.productId} type="button" onClick={() => go(`/product/${product.productId}`)} aria-label={`View ${product.name}`}>
                    <img src={productImageUrl(product)} alt="" />
                  </button>
                ))}
              </div>
            )}
            {heroProduct && (
              <button className="hero-product-card" type="button" onClick={() => go(`/product/${heroProduct.productId}`)} aria-label={`View ${heroProduct.name} from ${heroProduct.vendorName}`}>
                <img src={productImageUrl(heroProduct)} alt={heroProduct.name} />
                <span className="hero-product-copy">
                  <small>{heroProduct.vendorName}</small>
                  <strong>{heroProduct.name}</strong>
                  <b>{formatMoney(heroProduct.startingPrice, heroProduct.currency)}</b>
                  <em>{availabilityLabel(heroProduct)}</em>
                </span>
                <span className="hero-product-arrow" aria-hidden="true">→</span>
              </button>
            )}
          </div>
        </section>

        <section className="home-category-section" aria-labelledby="home-category-title">
          <header>
            <h2 id="home-category-title">Shop by Category</h2>
            <button type="button" onClick={() => go("/search")}>View All Categories <span aria-hidden="true">→</span></button>
          </header>
          {categoriesLoading ? (
            <div className="category-skeletons" role="status"><span className="sr-only">Loading categories…</span><i /><i /><i /><i /></div>
          ) : categoriesError ? (
            <div className="home-section-state" role="alert"><p>Categories are unavailable. {categoriesError}</p><button type="button" onClick={() => setCategoryRequestVersion((version) => version + 1)}>Retry categories</button></div>
          ) : categories.length ? (
            <div className="home-categories">
              {categories.map(category => {
                const art = categoryArtFor(category.name);
                const product = featured.find(item => item.category?.trim().toLowerCase() === category.name.trim().toLowerCase());
                return (
                  <button key={category.categoryId} type="button" onClick={() => go(`/search?category=${encodeURIComponent(category.slug)}&mode=text`)}>
                    <span className="category-label">{category.name}</span>
                    <span className={`category-art category-art-${art}`}><CategoryArtwork art={art} product={product} /></span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="home-section-state"><p>No categories are available yet.</p><button type="button" onClick={() => go("/search")}>Browse the catalog</button></div>
          )}
        </section>

        <Section title="Featured Products" sub="Available products, priced in PKR." action={{ label: "Browse all products", path: "/search" }}>
          {loading ? (
            <div className="product-skeletons" role="status"><span className="sr-only">Loading products…</span><i /><i /><i /><i /></div>
          ) : error ? (
            <div className="catalog-state" role="alert">
              <h3>We couldn’t load the catalog.</h3>
              <p>{error}</p>
              <button type="button" onClick={() => setRequestVersion((version) => version + 1)}>Try again</button>
            </div>
          ) : featured.length ? (
            <ProductCards items={featured} searchIds={featuredSearchIds} />
          ) : (
            <div className="catalog-state">
              <h3>No available products to feature yet.</h3>
              <p>Products appear here when stores publish listings with confirmed stock.</p>
            </div>
          )}
        </Section>

          <Section title="Explore Local Stores" sub="Discover the stores behind available products.">
            {loading ? <div className="product-skeletons store-skeletons" role="status"><span className="sr-only">Loading stores…</span><i /><i /><i /></div>
              : error ? <div className="home-section-state" role="alert"><p>Stores could not be loaded with the catalog.</p><button type="button" onClick={() => setRequestVersion(version => version + 1)}>Retry stores</button></div>
              : vendors.length ? (
            <div className="vendors">
              {vendors.map((vendor) => (
                <article key={vendor.vendorSlug}>
                  <img src={productImageUrl(vendor)} alt="" />
                  <div>
                    <small>FEATURED STORE</small>
                    <h3>{vendor.vendorName}</h3>
                    <p>{vendor.category ?? "Published marketplace products"}</p>
                    <button type="button" onClick={() => go(`/shop/${vendor.vendorSlug}`)}>View Store →</button>
                  </div>
                </article>
              ))}
            </div>
            ) : <div className="home-section-state"><p>Stores will appear here when they have available products.</p></div>}
          </Section>

        <section className="vendor-onboarding" aria-labelledby="vendor-onboarding-title">
          <div>
            <p className="eyebrow">FOR LOCAL VENDORS</p>
            <h2 id="vendor-onboarding-title">Bring your catalog to Sahulat.</h2>
            <p>Manage products, listings, availability and stock from the vendor workspace.</p>
          </div>
          <button type="button" onClick={() => go("/vendor")}>Explore Vendor Tools <span aria-hidden="true">→</span></button>
        </section>

        <section className="how-it-works" aria-labelledby="how-it-works-title">
          <div>
            <p className="eyebrow">A SIMPLE WAY TO SHOP</p>
            <h2 id="how-it-works-title">From an idea to the right product.</h2>
            <p>Search the catalog, compare the details, then decide whether to buy or start an offer yourself.</p>
          </div>
          <ol>
            <li><span>01</span><div><b>Describe it</b><p>Type your request, upload a reference image, or add a voice recording.</p></div></li>
            <li><span>02</span><div><b>Explore matches</b><p>Review catalog products, prices, variants, and available stock information.</p></div></li>
            <li><span>03</span><div><b>Make your offer</b><p>Open a product and submit an offer manually when that vendor allows it.</p></div></li>
          </ol>
        </section>
      </main>
      {modal && <DiscoveryModal type={modal} close={() => setModal(null)} voiceContext={voiceContext} />}
    </>
  );
}

function FashionClipPilotPage({ query }: { query: string }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const requestVersion = useRef(0);
  const [result, setResult] = useState<FashionClipPilotPage | null>(null);
  const [imageName, setImageName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const version = ++requestVersion.current;
    let active = true;
    setResult(null);
    setImageName("");
    setError("");
    if (!query.trim()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    searchFashionClipText(query)
      .then((page) => { if (active && requestVersion.current === version) setResult(page); })
      .catch((reason) => { if (active && requestVersion.current === version) setError(reason instanceof Error ? reason.message : "Text search failed."); })
      .finally(() => { if (active && requestVersion.current === version) setLoading(false); });
    return () => { active = false; };
  }, [query]);

  async function searchImage(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 20 * 1024 * 1024) {
      setError("Choose a JPEG, PNG, or WebP image up to 20 MB.");
      return;
    }
    const version = ++requestVersion.current;
    setImageName(file.name);
    setResult(null);
    setError("");
    setLoading(true);
    try {
      const page = await searchFashionClipImage(file);
      if (requestVersion.current === version) setResult(page);
    } catch (reason) {
      if (requestVersion.current === version) setError(reason instanceof Error ? reason.message : "Image search failed.");
    } finally {
      if (requestVersion.current === version) setLoading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  return <>
    <Nav />
    <main className="page fashionclip-pilot">
      <div className="fashionclip-pilot-heading">
        <div>
          <p className="eyebrow">LOCAL RETRIEVAL PILOT</p>
          <h1>Explore with FashionCLIP</h1>
          <p>Search the verified Khaadi image fixture with a description or your own image.</p>
        </div>
        <button type="button" onClick={() => go("/search")}>Back to catalog search</button>
      </div>
      <SearchBar pilot initialQuery={query} onImage={() => fileInput.current?.click()} />
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose an image for FashionCLIP search" onChange={(event) => void searchImage(event.target.files?.[0])} />
      <div className="fashionclip-pilot-note">
        <strong>Test gallery · 400 Khaadi products</strong>
        <span>Exploratory similarity results only. These fixture items are not live shop listings; prices and availability are not shown. Voice will be connected later.</span>
      </div>
      {loading && <p className="fashionclip-pilot-state" role="status">Searching the FashionCLIP gallery…</p>}
      {error && <p className="error-state" role="alert">{error}</p>}
      {!loading && !error && !result && <div className="fashionclip-pilot-state">Type a fashion description above, or choose an image to find visually similar products.</div>}
      {!loading && result && <section className="fashionclip-pilot-results" aria-live="polite">
        <div className="fashionclip-pilot-result-heading">
          <div><p className="eyebrow">FASHIONCLIP MATCHES</p><h2>{result.queryType === "image" ? `Similar to ${imageName}` : `Results for “${result.query}”`}</h2></div>
          <span>{result.results.length} distinct products · {Math.round(result.latencyMs)} ms</span>
        </div>
        {result.results.length === 0 ? <p className="fashionclip-pilot-state">No matching fixture products were returned.</p> :
          <div className="fashionclip-pilot-grid">{result.results.map((item) => <article key={item.productId}>
            <img src={item.imageUrl} alt={`Khaadi ${item.productName}`} loading="lazy" />
            <div><small>Match {item.rank} · {item.productId}</small><h3>{item.productName}</h3><p>Cosine similarity {item.similarity.toFixed(3)}</p></div>
          </article>)}</div>}
      </section>}
    </main>
  </>;
}

function MultimodalSearchDetails() {
  const [page, setPage] = useState<CatalogSearchPage | null>(null);
  useEffect(() => {
    const sync = () => setPage(readSearchCache());
    sync(); addEventListener("sahulat-search-updated", sync);
    return () => removeEventListener("sahulat-search-updated", sync);
  }, []);
  if (page?.mode !== "fashionclip-live-multimodal") return null;
  return <div className="demo-note">
    <p dir="auto">Resolved query: {page.query || "Image only"}</p>
    {page.transcript && <p dir="auto">Transcript: {page.transcript}</p>}
    <p>Language: {page.language === "ur" ? "Urdu" : page.language === "sd" ? "Sindhi" : page.language === "ps" ? "Pashto (experimental)" : "English"}. Inputs used: {page.modalities?.join(", ")}</p>
  </div>;
}

const defaultSearchState = readCatalogSearchState(new URLSearchParams());
const searchableProduct = (item: PublicProductSummary) => item.availability === "in_stock" &&
  item.availableStock !== null && item.availableStock > 0;

function SearchPage({ query, mode, initialCategory = "", vendor = "", voiceLanguage, hasTypedInput = false, initialState = defaultSearchState }: {
  query: string; mode: string; initialCategory?: string; vendor?: string;
  voiceLanguage?: VoiceLanguage; hasTypedInput?: boolean; initialState?: CatalogSearchState;
}) {
  const [voiceContext, setVoiceContext] = useState("");
  const [cacheVersion, setCacheVersion] = useState(0);
  const [retryVersion, setRetryVersion] = useState(0);
  useEffect(() => {
    const sync = () => setCacheVersion(value => value + 1);
    addEventListener("sahulat-search-updated", sync);
    return () => removeEventListener("sahulat-search-updated", sync);
  }, []);
  const [modal, setModal] = useState<"image" | "voice" | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const category = initialCategory;
  const { minimumPrice, maximumPrice, attributes: attributeFilters, sort: sortBy } = initialState;
  const activeFilterCount = Number(!!category) + Number(!!minimumPrice || !!maximumPrice) +
    Object.values(attributeFilters).reduce((count, values) => count + values.length, 0);
  const [draftMinimum, setDraftMinimum] = useState(minimumPrice);
  const [draftMaximum, setDraftMaximum] = useState(maximumPrice);
  const { showErrors: showPriceErrors } = useFormNotifications();
  const priceError = priceFilterError(draftMinimum, draftMaximum);
  const [allCategories, setAllCategories] = useState<CatalogCategory[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(true);
  const [categoryError, setCategoryError] = useState("");
  const [facetError, setFacetError] = useState("");
  const [facetLoading, setFacetLoading] = useState(false);
  const [facetRetry, setFacetRetry] = useState(0);
  const [attributeDefinitions, setAttributeDefinitions] = useState<{
    key: string; displayName: string; filterable: boolean; options: { key: string; label: string }[];
  }[]>([]);
  const [items, setItems] = useState<PublicProductSummary[]>([]);
  const [searchIds, setSearchIds] = useState<Record<string, string>>({});
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [serverSorting, setServerSorting] = useState(false);
  const [paginationError, setPaginationError] = useState("");
  const requestVersion = useRef(0);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchMode, setSearchMode] = useState(mode);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const selectedCategoryId = allCategories.find((item) =>
    item.slug === category || item.name.toLowerCase() === category.toLowerCase());
  const selectedCategoryIdValue = selectedCategoryId?.categoryId;
  const serializedAttributes = Object.entries(attributeFilters)
    .flatMap(([key, values]) => values.map((value) => key + ":" + value))
    .sort()
    .join("|");

  function applyFilters(state: CatalogSearchState, nextCategory = category) {
    const params = writeCatalogSearchState(new URLSearchParams(location.search), state, nextCategory);
    history.pushState({}, "", `/search${params.size ? `?${params}` : ""}`);
    dispatchEvent(new PopStateEvent("popstate"));
  }
  const clearFilters = () => applyFilters({ ...defaultSearchState, sort: sortBy }, "");

  useEffect(() => { setDraftMinimum(minimumPrice); setDraftMaximum(maximumPrice); }, [minimumPrice, maximumPrice]);

  useEffect(() => {
    let active = true;
    setCategoryLoading(true);
    setCategoryError("");
    getCatalogCategories()
      .then((result) => { if (active) setAllCategories(result); })
      .catch((reason) => { if (active) setCategoryError(errorMessage(reason)); })
      .finally(() => { if (active) setCategoryLoading(false); });
    return () => { active = false; };
  }, [facetRetry]);

  useEffect(() => {
    setAttributeDefinitions([]);
    setFacetError("");
    setFacetLoading(false);
    if (!selectedCategoryIdValue) return;
    let active = true;
    setFacetLoading(true);
    backendGet<typeof attributeDefinitions>(
      "/api/v1/catalog/categories/" + encodeURIComponent(selectedCategoryIdValue) + "/attributes",
    )
      .then((result) => { if (active) setAttributeDefinitions(result); })
      .catch((reason) => { if (active) setFacetError(errorMessage(reason)); })
      .finally(() => { if (active) setFacetLoading(false); });
    return () => { active = false; };
  }, [selectedCategoryIdValue, facetRetry]);

  useEffect(() => {
    requestVersion.current += 1;
    setLoading(true);
    setError("");
    setLoadingMore(false);
    setPaginationError("");
    setNextAfter(null);
    setTotalCount(null);
    setServerSorting(false);
    setSearchIds({});
    const usesCache = ["image", "voice", "fashionclip-live-image", "fashionclip-live-multimodal"].includes(mode);
    const cached = usesCache ? readSearchCache() : null;
    const expectedCacheMode = mode === "fashionclip-live-image" ? "FashionCLIP experimental image" : mode;
    if (cached && cached.mode === expectedCacheMode && Array.isArray(cached.items)) {
      setItems(cached.items.filter(searchableProduct));
      if (cached.searchId) setSearchIds(Object.fromEntries(cached.items.map(item => [item.productId, cached.searchId!])));
      setNextAfter(null);
      setSearchMode(cached.mode);
      setError("");
      setLoading(false);
      return;
    }
    if (usesCache) {
      setItems([]);
      setSearchMode(mode.startsWith("fashionclip") ? "FashionCLIP experimental" : mode);
      setError("Search results expired. Run the search again with your inputs.");
      setLoading(false);
      return;
    }
    if (mode === "fashionclip-live" && !query.trim()) {
      setItems([]);
      setSearchMode("FashionCLIP experimental");
      setError("");
      setLoading(false);
      return;
    }
    let active = true;
    const apiMode = mode;
    const filters = serializedAttributes
      ? serializedAttributes.split("|").map((item) => {
          const separator = item.indexOf(":");
          return { key: item.slice(0, separator), value: item.slice(separator + 1) };
        })
      : [];
    const request = mode === "fashionclip-live"
      ? searchFashionClipCatalogText({
          query: query.trim(), category: category || undefined, vendor: vendor || undefined,
          minPrice: minimumPrice ? Number(minimumPrice) : undefined,
          maxPrice: maximumPrice ? Number(maximumPrice) : undefined,
          inStock: true, attributes: filters, limit: 50,
        }).then((page) => ({
          items: page.results.map((match) => match.product),
          nextAfter: null as string | null,
          totalCount: null,
          appliedSort: null,
          mode: "FashionCLIP experimental",
          searchId: page.searchId,
        }))
      : searchCatalog({
          query: query || undefined,
          vendor: vendor || undefined,
          category: category || undefined,
          minPrice: minimumPrice ? Number(minimumPrice) : undefined,
          maxPrice: maximumPrice ? Number(maximumPrice) : undefined,
          inStock: true,
          voice: Boolean(voiceLanguage),
          sort: sortBy,
          attributes: filters,
          limit: 24,
          mode: apiMode,
        }).then((page) => ({
          items: page.items,
          nextAfter: page.nextAfter,
          totalCount: page.totalCount ?? null,
          appliedSort: page.appliedSort ?? null,
          mode: filters.length || minimumPrice || maximumPrice
            ? "text + filters"
            : "mode" in page ? page.mode : apiMode,
          searchId: page.searchId,
        }));
    request
      .then((page) => {
        if (!active) return;
        const eligible = page.items.filter(searchableProduct);
        setItems(eligible);
        if (page.searchId) setSearchIds(Object.fromEntries(eligible.map(item => [item.productId, page.searchId!])));
        // Older APIs do not supply a full-set sort or an exact eligible count.
        setTotalCount(eligible.length === page.items.length ? page.totalCount : null);
        setServerSorting(page.appliedSort === sortBy && ["text", "keyword"].includes(mode));
        setNextAfter(page.nextAfter);
        setSearchMode(page.mode);
        setError("");
      })
      .catch((reason) => { if (active) { setItems([]); setNextAfter(null); setError(errorMessage(reason)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; requestVersion.current += 1; };
  }, [query, category, mode, minimumPrice, maximumPrice, sortBy, serializedAttributes, cacheVersion, vendor, retryVersion, voiceLanguage]);

  async function loadMoreSearchResults() {
    if (!nextAfter || loadingMore || loading) return;
    const version = requestVersion.current;
    setLoadingMore(true);
    setPaginationError("");
    const filters = serializedAttributes
      ? serializedAttributes.split("|").map((item) => {
          const separator = item.indexOf(":");
          return { key: item.slice(0, separator), value: item.slice(separator + 1) };
        })
      : [];
    try {
      const page = await searchCatalog({
        query: query || undefined,
        category: category || undefined,
        vendor: vendor || undefined,
        after: nextAfter,
        minPrice: minimumPrice ? Number(minimumPrice) : undefined,
        maxPrice: maximumPrice ? Number(maximumPrice) : undefined,
        inStock: true,
        voice: Boolean(voiceLanguage),
        sort: sortBy,
        attributes: filters,
        limit: 24,
        mode,
      });
      if (version !== requestVersion.current) return;
      const eligible = page.items.filter(searchableProduct);
      const ids = new Set(items.map(item => item.productId));
      if (eligible.some(item => ids.has(item.productId)) || page.nextAfter === nextAfter ||
          (totalCount !== null && page.totalCount !== totalCount) ||
          (!page.items.length && page.totalCount != null && page.totalCount > items.length)) {
        setTotalCount(null);
        setNextAfter(null);
        setPaginationError("Results changed while you were browsing. Refresh results to see the current catalogue.");
        return;
      }
      if (eligible.length !== page.items.length) setTotalCount(null);
      setItems(previous => [...previous, ...eligible.filter(item => !ids.has(item.productId))]);
      if (page.searchId) setSearchIds(previous => ({ ...previous, ...Object.fromEntries(eligible.map(item => [item.productId, page.searchId!])) }));
      setNextAfter(page.nextAfter);
    } catch (reason) {
      if (version === requestVersion.current) setPaginationError(errorMessage(reason));
    } finally {
      if (version === requestVersion.current) setLoadingMore(false);
    }
  }

  const showFilters = mode !== "fashionclip-live-multimodal" && mode !== "image" && mode !== "voice" && mode !== "fashionclip-live-image";
  function setAttributeFilter(key: string, optionKey: string, checked: boolean) {
    const values = new Set(attributeFilters[key] ?? []);
    if (checked) values.add(optionKey);
    else values.delete(optionKey);
    const next = { ...attributeFilters };
    if (values.size) next[key] = [...values];
    else delete next[key];
    applyFilters({ ...initialState, attributes: next });
  }

  return (
    <>
      <Nav />
      <main className="page search-page">
        {fashionClipCatalogEnabled && mode.startsWith("fashionclip-live") ? <LiveSearchComposer
          initialQuery={query} options={{ category: category || undefined, vendor: vendor || undefined,
            minPrice: minimumPrice ? Number(minimumPrice) : undefined,
            maxPrice: maximumPrice ? Number(maximumPrice) : undefined,
            attributes: serializedAttributes ? serializedAttributes.split("|").map(entry => {
              const [key, value] = entry.split(":"); return { key, value };
            }) : [], limit: 50 }} /> : (
        <SearchBar
          initialQuery={query}
          mode={(mode === "fashionclip-live-image" || mode === "fashionclip-live-multimodal") ? "fashionclip-live" : mode}
          onImage={() => setModal("image")}
          onVoice={mode === "fashionclip-live" || (mode === "fashionclip-live-image" || mode === "fashionclip-live-multimodal")
            ? undefined : text => { setVoiceContext(text); setModal("voice"); }}
        />
        )}
        {mode === "fashionclip-live-multimodal" && <MultimodalSearchDetails />}
        {voiceLanguage && <p className="demo-note">Inputs used: {hasTypedInput ? "text, " : ""}voice ({voiceLanguage}). Search uses your reviewed query.</p>}
        {mode === "fashionclip-live" && <p className="demo-note">
          Experimental FashionCLIP search over live listings. Results require confirmed positive stock and show the eligible listing variant.
        </p>}
        {fashionClipCatalogEnabled && !mode.startsWith("fashionclip-live") && (
          <button className="pilot-entry search-pilot-entry" type="button" onClick={() => go(`/search?mode=fashionclip-live${query ? `&q=${encodeURIComponent(query)}` : ""}`)}>
            Try experimental FashionCLIP on live listings <span aria-hidden="true">→</span>
          </button>
        )}
        {fashionClipPilotEnabled && (
          <button className="pilot-entry search-pilot-entry" type="button" onClick={() => go(`/search?mode=fashionclip${query ? `&q=${encodeURIComponent(query)}` : ""}`)}>
            Explore the visual search pilot <span aria-hidden="true">→</span>
          </button>
        )}
        <div className="title-row">
          <div>
            <p className="search-kicker">THE SAHULAT COLLECTION</p>
            <h1>{query ? `Results for “${query}”` : "Explore the collection"}</h1>
            <Status label={`${searchMode.replace("-", " + ")} search`} />
            <p role="status" aria-live="polite">{loading ? "Searching…" : error ? "Search unavailable" : totalCount === null
              ? `${items.length} products loaded · Total count unavailable`
              : `${totalCount} results${query ? ` for “${query}”` : ""} · ${items.length} loaded`}</p>
            <small>Only listings with confirmed available stock. Availability is checked again at checkout.</small>
          </div>
          <label className="field" style={{ margin: 0, minWidth: "200px" }}>
            <span>Sort results</span>
            <select
              value={sortBy}
              onChange={(e) => applyFilters({ ...initialState, sort: e.target.value as CatalogSearchState["sort"] })}
              aria-label="Sort results"
            >
              <option value="relevance">{["text", "keyword"].includes(mode) ? "Catalog order" : "Retrieval order"}</option>
              <option value="price_asc" disabled={!serverSorting}>Price: Low to High</option>
              <option value="price_desc" disabled={!serverSorting}>Price: High to Low</option>
              <option value="newest" disabled={!serverSorting}>Newest</option>
            </select>
            {!loading && !serverSorting && <small>Additional sorting is unavailable for this search.</small>}
          </label>
        </div>
        {error && <div className="error-state" role="alert"><p>{error}</p>{!mode.includes("image") && mode !== "voice" && mode !== "fashionclip-live-multimodal" && <button type="button" onClick={() => setRetryVersion(value => value + 1)}>Try again</button>}</div>}
        {showFilters && (category || minimumPrice || maximumPrice || Object.keys(attributeFilters).length > 0) && <div className="active-filters" aria-label="Active filters">
          <span>Active filters:</span>
          {category && <button type="button" onClick={() => applyFilters({ ...initialState, attributes: {} }, "")}>Category: {selectedCategoryId?.name ?? category} <span aria-hidden="true">×</span></button>}
          {minimumPrice && <button type="button" onClick={() => applyFilters({ ...initialState, minimumPrice: "" })}>Minimum: Rs. {minimumPrice} <span aria-hidden="true">×</span></button>}
          {maximumPrice && <button type="button" onClick={() => applyFilters({ ...initialState, maximumPrice: "" })}>Maximum: Rs. {maximumPrice} <span aria-hidden="true">×</span></button>}
          {Object.entries(attributeFilters).flatMap(([key, values]) => values.map(value => <button key={`${key}:${value}`} type="button" onClick={() => setAttributeFilter(key, value, false)}>{attributeDefinitions.find(item => item.key === key)?.displayName ?? key}: {attributeDefinitions.find(item => item.key === key)?.options.find(item => item.key === value)?.label ?? value} <span aria-hidden="true">×</span></button>))}
        </div>}
        {showFilters && <button className="mobile-filter" type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} aria-controls="search-filters">{filtersOpen ? "Hide filters" : "Filter results"}{activeFilterCount > 0 && <span className="filter-count">{activeFilterCount}</span>} <span aria-hidden="true">{filtersOpen ? "−" : "+"}</span></button>}
        {(mode === "image" || mode === "voice") && <p className="demo-note">Structured filters are available in text search.</p>}
        <div className="results">
          {showFilters && <aside id="search-filters" className={filtersOpen ? "filters-open" : undefined}>
            <div className="line"><h3>Filters</h3><button type="button" onClick={clearFilters}>Clear all</button></div>
            {categoryLoading && <p role="status">Loading categories…</p>}
            {!categoryLoading && !categoryError && !allCategories.length && <p>No categories are available.</p>}
            {categoryError && <div role="alert"><p>{categoryError}</p><button type="button" onClick={() => setFacetRetry(value => value + 1)}>Retry categories</button></div>}
            <label className="field">
              <span>Category</span>
              <select value={category} disabled={categoryLoading || !!categoryError} onChange={(e) => applyFilters({ ...initialState, attributes: {} }, e.target.value)}>
                <option value="">All categories</option>
                {category && !allCategories.some(item => item.slug === category) && <option value={category}>{category}</option>}
                {allCategories.map((item) => <option key={item.categoryId} value={item.slug}>
                  {item.parentId ? "↳ " : ""}{item.name}
                </option>)}
              </select>
            </label>
            <fieldset className="search-price-shortcuts">
              <legend>Price range shortcuts (PKR)</legend>
              <small>Rs. 500–15,000 · use inputs for other prices</small>
              <label className="field"><span>Minimum price shortcut</span>
                <input type="range" min="500" max="15000" step="100"
                  value={Math.min(15000, Math.max(500, Number(draftMinimum) || 500))}
                  onChange={event => setDraftMinimum(event.target.value)} /></label>
              <label className="field"><span>Maximum price shortcut</span>
                <input type="range" min="500" max="15000" step="100"
                  value={Math.min(15000, Math.max(500, Number(draftMaximum) || 15000))}
                  onChange={event => setDraftMaximum(event.target.value)} /></label>
            </fieldset>
            <label className="field">
              <span>Minimum price (PKR)</span>
              <input type="number" min="0.01" max="9999999999.99" step="0.01" value={draftMinimum}
                aria-invalid={!!priceError} aria-describedby={priceError ? "search-price-error" : undefined}
                onBlur={() => { if (priceError) showPriceErrors(priceError); }}
                onChange={(event) => setDraftMinimum(event.target.value)} />
            </label>
            <label className="field">
              <span>Maximum price (PKR)</span>
              <input type="number" min="0.01" max="9999999999.99" step="0.01" value={draftMaximum}
                aria-invalid={!!priceError} aria-describedby={priceError ? "search-price-error" : undefined}
                onBlur={() => { if (priceError) showPriceErrors(priceError); }}
                onChange={(event) => setDraftMaximum(event.target.value)} />
            </label>
            {priceError && <p id="search-price-error" className="sr-only">{priceError}</p>}
            <button type="button" disabled={!!priceError || (draftMinimum === minimumPrice && draftMaximum === maximumPrice)}
              onClick={() => applyFilters({ ...initialState, minimumPrice: draftMinimum, maximumPrice: draftMaximum })}>Apply price range</button>
            <p className="muted">Confirmed available stock only</p>
            {facetLoading && <p role="status">Loading product filters…</p>}
            {facetError && <div role="alert"><p>{facetError}</p><button type="button" onClick={() => setFacetRetry(value => value + 1)}>Retry product filters</button></div>}
            {attributeDefinitions.filter((definition) => definition.filterable).map((definition) =>
              <details key={definition.key} open>
                <summary>{definition.displayName}</summary>
                {definition.options.map((option) => <label className="field filter-check" key={option.key}>
                  <input type="checkbox"
                    checked={attributeFilters[definition.key]?.includes(option.key) ?? false}
                    onChange={(event) => setAttributeFilter(definition.key, option.key, event.target.checked)} />
                  <span>{option.label}</span>
                </label>)}
              </details>)}
          </aside>}
          <div>
            {loading && <div className="catalog-state" role="status" aria-live="polite">Loading matching products…</div>}
            {!loading && !error && items.length ? (
              <>
                <ProductCards items={items} searchIds={searchIds} />
                {paginationError && <div className="error-state" role="alert"><p>{paginationError}</p><button type="button" onClick={() => setRetryVersion(value => value + 1)}>Refresh results</button></div>}
                {nextAfter && (
                  <div className="pages">
                    <button type="button" disabled={loadingMore} onClick={() => void loadMoreSearchResults()}>
                      {loadingMore ? "Loading more…" : "Load more products"}
                    </button>
                  </div>
                )}
              </>
            ) : !loading && !error && (
              <div className="empty-state">
                <h2>No matching products</h2>
                <p>No published listings matched your current query and filters. Try broadening your search or clearing active filters.</p>
                <div style={{ display: "flex", justifyContent: "center", gap: "10px", flexWrap: "wrap" }}>
                  {(category || minimumPrice || maximumPrice || Object.keys(attributeFilters).length > 0) && (
                    <button
                      type="button"
                      onClick={clearFilters}
                    >
                      Clear active filters
                    </button>
                  )}
                  {query && (
                    <button type="button" onClick={() => go("/search")}>
                      Browse all products
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
      {modal && <DiscoveryModal
        type={modal}
        close={() => setModal(null)}
        voiceContext={voiceContext}
        fashionClipLive={fashionClipCatalogEnabled &&
          (mode === "fashionclip-live" || (mode === "fashionclip-live-image" || mode === "fashionclip-live-multimodal"))}
        searchOptions={{
          category: category || undefined,
          minPrice: minimumPrice ? Number(minimumPrice) : undefined,
          maxPrice: maximumPrice ? Number(maximumPrice) : undefined,
          attributes: serializedAttributes ? serializedAttributes.split("|").map((item) => {
            const separator = item.indexOf(":");
            return { key: item.slice(0, separator), value: item.slice(separator + 1) };
          }) : [],
        }}
      />}
    </>
  );
}

function StorePage({ slug }: { slug: string }) {
  const { session } = useSession();
  const [store, setStore] = useState<PublicStoreProfile | null>(null);
  const [tab, setTab] = useState<"Products" | "Reviews" | "About">("Products");
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [items, setItems] = useState<PublicProductSummary[]>([]);
  const [searchIds, setSearchIds] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<{ categoryId: string; name: string; slug: string }[]>([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const requestVersion = useRef(0);
  const publicSlug = store?.slug;

  useEffect(() => {
    let active = true;
    setStore(null); setProfileLoading(true); setProfileError("");
    getStore(slug).then(value => { if (active) setStore(value); })
      .catch(reason => { if (active) setProfileError(errorMessage(reason)); })
      .finally(() => { if (active) setProfileLoading(false); });
    return () => { active = false; };
  }, [slug]);
  useEffect(() => {
    const timeout = setTimeout(() => setSearchQuery(query.trim()), 250);
    return () => clearTimeout(timeout);
  }, [query]);
  useEffect(() => {
    let active = true;
    backendGet<typeof categories>("/api/v1/catalog/categories")
      .then(value => { if (active) setCategories(value); })
      .catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const version = ++requestVersion.current;
    if (!publicSlug || publicSlug !== slug) return;
    setLoading(true); setLoadingMore(false); setItems([]); setSearchIds({}); setNextAfter(null); setError("");
    searchCatalog({ vendor: publicSlug, query: searchQuery || undefined,
      category: category || undefined, inStock: inStockOnly, limit: 24 })
      .then(page => { if (requestVersion.current === version) {
        setItems(page.items); setNextAfter(page.nextAfter);
        if (page.searchId) setSearchIds(Object.fromEntries(page.items.map(item => [item.productId, page.searchId!])));
      } })
      .catch(reason => { if (requestVersion.current === version) setError(errorMessage(reason)); })
      .finally(() => { if (requestVersion.current === version) setLoading(false); });
    return () => { if (requestVersion.current === version) requestVersion.current = version + 1; };
  }, [publicSlug, slug, searchQuery, category, inStockOnly, refreshVersion]);

  async function loadMore() {
    if (!nextAfter || !store || loadingMore) return;
    const version = requestVersion.current;
    setLoadingMore(true); setError("");
    try {
      const page = await searchCatalog({ vendor: store.slug, query: searchQuery || undefined,
        category: category || undefined, inStock: inStockOnly, after: nextAfter, limit: 24 });
      if (requestVersion.current === version) {
        const existing = new Set(items.map(item => item.productId));
        if (page.items.some(item => existing.has(item.productId)) || page.nextAfter === nextAfter ||
            (!page.items.length && page.totalCount != null && page.totalCount > items.length)) {
          setNextAfter(null);
          setError("Store products changed while you were browsing. Refresh the list to continue.");
          return;
        }
        setItems(current => [...current, ...page.items]); setNextAfter(page.nextAfter);
        if (page.searchId) setSearchIds(previous => ({ ...previous, ...Object.fromEntries(page.items.map(item => [item.productId, page.searchId!])) }));
      }
    } catch (reason) { if (requestVersion.current === version) setError(errorMessage(reason)); }
    finally { if (requestVersion.current === version) setLoadingMore(false); }
  }
  if (profileLoading) return <><Nav /><main className="page"><p role="status">Loading store...</p></main></>;
  if (profileError) return <CustomerNotice title="Store unavailable" description={profileError} actionLabel="Browse catalog" actionPath="/search" />;
  if (!store) return <CustomerNotice title="Store not found" description="This store does not exist or is currently unavailable." actionLabel="Browse catalog" actionPath="/search" />;
  return <>
    <Nav />
    <StorefrontHeader store={store}>
      {store.followerCount !== undefined && <p>{store.followerCount} {store.followerCount === 1 ? "follower" : "followers"}</p>}
      <FollowStoreButton vendorId={store.vendorId} onChanged={() => {
        void getStore(slug).then(profile => {
          if (profile) setStore(current => current?.slug === slug ? { ...current, followerCount: profile.followerCount } : current);
        }).catch(() => { /* Keep the last observed count if refresh is unavailable. */ });
      }} />
      {session?.vendors.some(vendor => vendor.vendorId === store.vendorId && ["owner", "manager"].includes(vendor.role)) &&
        <a className="storefront-edit" href={`/vendor/shop?vendor=${store.vendorId}`}>Edit store</a>}
    </StorefrontHeader>
    <main className="page">
      <div className="crumbs"><button type="button" className="seller-link" onClick={() => go("/search")}>All catalog</button> / {store.displayName}</div>
      <div className="storefront-sections" role="group" aria-label="Store sections">
        {(["Products", "Reviews", "About"] as const).map(name => <button type="button" key={name}
          aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
      </div>
      {tab === "About" && <StorefrontAbout store={store} />}
      {tab === "Reviews" && <PublicReviews key={store.slug} scope={{ storeSlug: store.slug }} />}
      {tab === "Products" && <>
      {fashionClipCatalogEnabled && <LiveSearchComposer options={{ vendor: store.slug }} />}
      <div className="toolbar">
        <input value={query} maxLength={200} onChange={event => setQuery(event.target.value)} placeholder={`Search within ${store.displayName}`} aria-label="Search store" />
        <select value={category} onChange={event => setCategory(event.target.value)} aria-label="Store category">
          <option value="">All categories</option>
          {categories.map(value => <option key={value.categoryId} value={value.slug}>{value.name}</option>)}
        </select>
        <label className="auth-check"><input type="checkbox" checked={inStockOnly} onChange={event => setInStockOnly(event.target.checked)} />In stock only</label>
      </div>
      {error && <div className="error-state" role="alert"><p>{error}</p><button type="button" onClick={() => setRefreshVersion(value => value + 1)}>Refresh products</button></div>}
      {loading ? <p role="status">Loading store products...</p> : items.length ? <ProductCards items={items} searchIds={searchIds} /> : !error && <div className="empty-state">
        <h2>{searchQuery || category || inStockOnly ? "No products match" : "This store is getting ready"}</h2>
        <p>{searchQuery || category || inStockOnly ? "Try changing your filters." : "No published listings are available yet. Please check back."}</p>
        {(query || category || inStockOnly) && <button type="button" onClick={() => { setQuery(""); setCategory(""); setInStockOnly(false); }}>Reset filters</button>}
      </div>}
      {!loading && nextAfter && <div className="pages"><button type="button" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading..." : "Load more products"}</button></div>}
      </>}
    </main>
  </>;
}

function OfferModal({
  product,
  listing,
  close,
  returnFocus,
}: {
  product: PublicProductDetails;
  listing: PublicProductDetails["listings"][number];
  close: () => void;
  returnFocus?: HTMLElement | null;
}) {
  const { session } = useSession();
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const { showErrors, dismissErrors } = useFormNotifications();
  const [error, setErrorState] = useState("");
  function setError(message: string) { setErrorState(message); if (message) showErrors(message); else dismissErrors(); }
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const submission = useRef<{ payload: string; key: string } | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    const element = dialog.current;
    element?.showModal();
    return () => { active.current = false; element?.close(); if (returnFocus?.isConnected) returnFocus.focus(); };
  }, [returnFocus]);

  function validateAmount() {
    const value = Number(amount);
    if (!/^(?:\d+|\d*\.\d{1,2})$/.test(amount) || !Number.isFinite(value) || value <= 0 || value >= listing.price || value > 10_000_000) {
      setError("Enter a positive offer below the listed price, with at most two decimal places.");
      return null;
    }
    if (message.trim().length > 500 || [...message].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
      setError("Use a single-line note of at most 500 characters.");
      return null;
    }
    setError("");
    return value;
  }

  async function submit() {
    if (pending.current) return;
    if (!session) {
      go(loginUrlFor(window.location.pathname + window.location.search));
      return;
    }
    if (!canAccessRoute(session, "/offers")) {
      go(defaultWorkspacePath(session));
      return;
    }
    if (session.vendors.some(vendor => vendor.vendorId === product.vendorId)) {
      setError("You cannot make an offer on your own store's listings.");
      return;
    }
    const value = validateAmount();
    if (value === null) return;
    pending.current = true;
    setBusy(true);
    try {
      const payload = JSON.stringify([listing.listingId, value, message.trim()]);
      if (submission.current && submission.current.payload !== payload) throw new Error("The submitted offer changed. Check My Offers before sending a different amount.");
      submission.current ??= { payload, key: crypto.randomUUID() };
      const offer = await createOffer(listing.listingId, value, message.trim() || undefined, submission.current.key);
      if (!active.current) return;
      close();
      go(`/account/offers/${offer.offerId}`);
    } catch (reason) {
      if (active.current) setError(errorMessage(reason));
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="product-offer-dialog" aria-labelledby="product-offer-title"
      onCancel={event => { if (pending.current) event.preventDefault(); else close(); }} onKeyDown={containDialogTab}>
      <button className="x" type="button" onClick={close} aria-label="Close offer" disabled={busy}>×</button>
      <h2 id="product-offer-title">{reviewing ? "Review your offer" : "Make an Offer"}</h2>
        <div className="mini-product">
          {product.primaryImageId && <img src={catalogImageUrl(product.productId, product.primaryImageId)} alt={product.name} />}
          <b>{product.name}<small>{product.vendorName}</small></b>
        </div>
        <p className="line">Listed Price <b>{formatMoney(listing.price, listing.currency)}</b></p>
        <p className="variant-hint">Variant: {[listing.color, listing.size, listing.variantCode].filter(Boolean).join(" · ")}</p>
        <form onSubmit={event => {
          event.preventDefault();
          if (reviewing) void submit();
          else if (validateAmount() !== null) setReviewing(true);
        }}>
        {reviewing ? <>
          <p className="line">Your offer <b>{formatMoney(Number(amount), listing.currency)}</b></p>
          {message.trim() && <p className="product-description">Note: {message.trim()}</p>}
          <p>Send this offer to {product.vendorName}? The vendor will decide how to respond.</p>
        </> : <>
          <label className="field"><span>Your Offer</span><input type="number" inputMode="decimal" required step="0.01" min="0.01"
            max={((listing.price * 100 - 1) / 100).toFixed(2)} value={amount} onChange={event => setAmount(event.target.value)} /></label>
          <label className="field"><span>Note with your offer — optional</span><input type="text" maxLength={500} value={message} onChange={event => setMessage(event.target.value)} /></label>
        </>}
        {error && <span className="sr-only">{error}</span>}
        {reviewing && <button className="checkout-back" type="button" disabled={busy} onClick={() => setReviewing(false)}>Edit offer</button>}
        <button className="primary wide" type="submit" disabled={busy}>{busy ? "Submitting…" : reviewing ? "Confirm and send offer" : "Review offer"}</button>
        </form>
    </dialog>
  );
}

function ProductPage({ productId, matchedListingId }: { productId: string; matchedListingId?: string }) {
  const { setItem, loading: cartLoading } = useCart();
  const { session, loading: sessionLoading } = useSession();
  const [product, setProduct] = useState<PublicProductDetails | null>(null);
  const [listingIndex, setListingIndex] = useState(0);
  const [variantChosen, setVariantChosen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [offerOpen, setOfferOpen] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [purchaseError, setPurchaseError] = useState("");
  const requestVersion = useRef(0);
  const actionOpener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const version = ++requestVersion.current;
    setLoading(true);
    setProduct(null);
    setError("");
    setPurchaseError("");
    setOfferOpen(false);
    setQuantity(1);
    setBusy(false);
    getProduct(productId, matchedListingId)
      .then((details) => {
        if (version !== requestVersion.current) return;
        setProduct(details);
        const selected = matchedListingId
          ? details?.listings.findIndex((listing) => listing.listingId === matchedListingId) ?? -1
          : -1;
        const firstAvailable = details?.listings.findIndex(row => listingAvailability(row).buyable) ?? -1;
        setListingIndex(selected >= 0 ? selected : Math.max(firstAvailable, 0));
        setVariantChosen(selected >= 0 || (!matchedListingId && details?.listings.length === 1 && !details.listings[0].size));
        if (details && matchedListingId && selected < 0) setPurchaseError("The requested variant is no longer available. Select another variant.");
      })
      .catch((reason) => { if (version === requestVersion.current) setError(errorMessage(reason)); })
      .finally(() => { if (version === requestVersion.current) setLoading(false); });
    return () => { requestVersion.current += 1; };
  }, [productId, matchedListingId, retry]);

  if (loading) return <><Nav /><main className="page"><p role="status">Loading product…</p></main></>;
  if (!product) return <><Nav /><main className="page"><section className="empty-state" role={error ? "alert" : undefined}><h1>{error ? "Product unavailable" : "Product not found"}</h1><p>{error || "This published product could not be found."}</p>{error && <button type="button" onClick={() => setRetry(value => value + 1)}>Try again</button>}<button type="button" onClick={() => go("/search")}>Back to catalog</button></section></main></>;

  const listing = product.listings[listingIndex] ?? product.listings[0];
  if (!listing) {
    return <CustomerNotice title="No active variants" description="This product is currently unavailable for purchase." actionLabel="Browse products" actionPath="/search" />;
  }

  const availability = listingAvailability(listing);
  const maxQty = availability.maximum;
  const hasConfirmedStock = availability.buyable;
  const selectedVariantLabel = [listing.color, listing.size, listing.variantCode].filter(Boolean).join(" · ");
  const availablePrices = product.listings.filter(row => listingAvailability(row).buyable && row.currency === listing.currency).map(row => row.price);
  const displayPrice = !variantChosen && availablePrices.length ? Math.min(...availablePrices) : listing.price;

  async function actOnSelection(destination: "/cart" | "/checkout" | "offer") {
    if (busy || sessionLoading || (destination !== "offer" && cartLoading) || !product || !hasConfirmedStock || !variantChosen) return;
    if (session && !canAccessRoute(session, destination === "offer" ? "/offers" : "/checkout")) {
      go(defaultWorkspacePath(session));
      return;
    }
    if (destination === "offer" && !session) { go(loginUrlFor(location.pathname + location.search)); return; }
    actionOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setBusy(true);
    setPurchaseError("");
    const version = requestVersion.current;
    try {
      const fresh = await getProduct(productId, listing.listingId);
      if (version !== requestVersion.current) return;
      const nextIndex = fresh?.listings.findIndex(row => row.listingId === listing.listingId) ?? -1;
      if (!fresh || nextIndex < 0) { setPurchaseError("This variant is no longer available. Refresh the product before continuing."); return; }
      const next = fresh.listings[nextIndex];
      setProduct(fresh);
      setListingIndex(nextIndex);
      const state = listingAvailability(next);
      if (!state.buyable) { setPurchaseError(state.label); return; }
      if (next.price !== listing.price || next.currency !== listing.currency) { setPurchaseError("The price changed. Review the updated price and try again."); return; }
      if (quantity > state.maximum) { setQuantity(state.maximum); setPurchaseError("Available quantity changed. Review the updated quantity and try again."); return; }
      if (destination === "offer") { setOfferOpen(true); return; }
      await setItem({ listingId: next.listingId, quantity });
      if (version !== requestVersion.current) return;
      const target = destination === "/checkout" ? `/checkout?vendor=${fresh.vendorId}` : "/cart";
      go(!session && destination === "/checkout" ? loginUrlFor(target) : target);
    } catch (reason) { if (version === requestVersion.current) setPurchaseError(errorMessage(reason)); }
    finally { if (version === requestVersion.current) setBusy(false); }
  }

  return (
    <>
      <Nav />
      <main className="page product-detail-page">
        <nav className="product-breadcrumbs" aria-label="Breadcrumb">
          <button type="button" onClick={() => go("/")}>Home</button><span aria-hidden="true">/</span>
          <button type="button" onClick={() => go("/search")}>Shop</button><span aria-hidden="true">/</span>
          <span aria-current="page">{product.name}</span>
        </nav>
        <section className="product">
          <ProductGallery key={product.productId} product={product} />
          <div className="product-copy">
            <span className="product-vendor-pill">Local Vendor</span>
            <button className="seller-link" type="button" onClick={() => go(`/shop/${encodeURIComponent(product.vendorSlug)}`)}>By {product.vendorName} →</button>
            {product.category && <p className="product-category">{product.category}</p>}
            <h1>{product.name}</h1>
            <ProductReviewRating key={product.productId} productId={product.productId} />
            <b className="big-price">{!variantChosen && availablePrices.length > 1 ? "From " : ""}{formatMoney(displayPrice, listing.currency)}</b>
            <p>{product.description.length > 220 ? `${product.description.slice(0, 220)}…` : product.description}</p>
            <p className={`product-availability ${variantChosen ? availability.tone : "unknown"}`} aria-live="polite">
              <span aria-hidden="true" />
              {variantChosen ? availability.label : "Choose a variant to see its availability"}
            </p>
            {(product.listings.length > 1 || product.listings.some((row) => Boolean(row.size)) || !variantChosen) && (
              <fieldset className="product-variant-picker" disabled={busy}>
                <legend>{product.listings.some(row => Boolean(row.size)) ? "Choose size / colour" : "Choose a variant"}</legend>
                <div className="choices">
                  {product.listings.map((row, index) => (
                    <button
                      key={row.listingId}
                      type="button"
                      className={variantChosen && index === listingIndex ? "on" : ""}
                      aria-pressed={variantChosen && index === listingIndex}
                      disabled={!listingAvailability(row).buyable}
                      onClick={() => {
                        setListingIndex(index);
                        setVariantChosen(true);
                        const nextMax = Math.max(1, listingAvailability(row).maximum);
                        setQuantity((q) => Math.min(q, nextMax));
                        setPurchaseError("");
                        const url = new URL(location.href);
                        url.searchParams.set("listingId", row.listingId);
                        history.replaceState({}, "", url.pathname + url.search);
                      }}
                    >
                      <span>{[row.color, row.size, row.variantCode].filter(Boolean).join(" · ")}</span>
                      {!listingAvailability(row).buyable && <small>{listingAvailability(row).label}</small>}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {variantChosen && selectedVariantLabel && <p className="variant-hint">Selected: {selectedVariantLabel}</p>}
            <div className="product-quantity">
              <span id="product-quantity-label">Quantity</span>
              <div className="choices">
                <button type="button" aria-label="Decrease quantity" disabled={busy || !variantChosen || !hasConfirmedStock || quantity <= 1} onClick={() => setQuantity(Math.max(1, quantity - 1))}>−</button>
                <output aria-label="Quantity">{quantity}</output>
                <button type="button" aria-label="Increase quantity" disabled={busy || !variantChosen || !hasConfirmedStock || quantity >= maxQty} onClick={() => setQuantity(Math.min(maxQty, quantity + 1))}>+</button>
              </div>
            </div>
            {!variantChosen && <p className="variant-hint" id="product-selection-hint">{product.listings.some(row => Boolean(row.size)) ? "Select a size first." : "Select a variant before adding to cart."}</p>}
            {purchaseError && <div className="error-state" role="alert"><p>{purchaseError}</p>
              <button type="button" onClick={() => setRetry(value => value + 1)} disabled={busy}>Refresh product</button>
              <button type="button" onClick={() => go("/cart")}>Open cart</button></div>}
            <div className="product-purchase-actions">
            <button className="primary" type="button" aria-describedby={!variantChosen ? "product-selection-hint" : undefined}
              disabled={busy || sessionLoading || cartLoading || !hasConfirmedStock || !variantChosen} onClick={() => void actOnSelection("/cart")}>
              {busy ? "Checking availability…" : !hasConfirmedStock
                ? listing.availableStock === null
                  ? "Unavailable (unconfirmed stock)"
                  : "Currently unavailable"
                : "Add to cart"}
            </button>
            <button className="checkout-back" type="button" disabled={busy || sessionLoading || cartLoading || !hasConfirmedStock || !variantChosen}
              onClick={() => void actOnSelection("/checkout")}>Buy now</button>
            </div>
            {listing.allowsOffers && !sessionLoading && !session?.vendors.some(vendor => vendor.vendorId === product.vendorId) && (
              <button
                className="offer"
                type="button"
                disabled={busy || !hasConfirmedStock || !variantChosen}
                onClick={() => void actOnSelection("offer")}
              >
                Make an Offer
              </button>
            )}
            <ul className="product-purchase-notes"><li>Cash on delivery at checkout</li><li>Price and stock checked again before ordering</li></ul>
          </div>
        </section>
        <ProductInformation key={product.productId} product={product} listing={listing} chosen={variantChosen} navigate={go} />
        {error && <p className="error-state" role="alert">{error}</p>}
      </main>
      {offerOpen && <OfferModal product={product} listing={listing} close={() => setOfferOpen(false)} returnFocus={actionOpener.current} />}
    </>
  );
}

function AuthIcon({ name }: { name: "mail" | "lock" | "eye" | "eye-off" | "user" | "store" | "arrow" }) {
  if (name === "mail") {
    return <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></svg>;
  }
  if (name === "lock") {
    return <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></svg>;
  }
  if (name === "eye") {
    return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2.5 12s3.3-5 9.5-5 9.5 5 9.5 5-3.3 5-9.5 5-9.5-5-9.5-5Z" /><circle cx="12" cy="12" r="2.2" /></svg>;
  }
  if (name === "eye-off") {
    return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m3 3 18 18M10.6 6.9A10.8 10.8 0 0 1 12 6.8c6.2 0 9.5 5.2 9.5 5.2a17 17 0 0 1-3.1 3.4M6.2 6.7C3.8 8.1 2.5 12 2.5 12s3.3 5.2 9.5 5.2c.9 0 1.7-.1 2.4-.3" /></svg>;
  }
  if (name === "user") {
    return <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20c.7-3.4 3.1-5.2 7.5-5.2s6.8 1.8 7.5 5.2" /></svg>;
  }
  if (name === "store") {
    return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 10h16v10H4zM3 10l2-5h14l2 5-2 2H5l-2-2Z" /><path d="M9 20v-6h6v6M8 10v2m4-2v2m4-2v2" /></svg>;
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6" /></svg>;
}

function AuthPage({ mode = "login" }: { mode?: AuthMode }) {
  const { showErrors, dismissErrors } = useFormNotifications();
  const register=mode==="signup", forgot=mode==="forgot", reset=mode==="reset";
  const { login, session, refresh, loading: sessionLoading } = useSession();
  const loginSubmitted = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [consent, setConsent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(false);
  const [validation,setValidation]=useState<Record<string,string>>({});
  const [notice,setNotice]=useState("");
  const [resetToken,setResetToken]=useState("");
  const [available,setAvailable]=useState<boolean|null>(null);
  const [optionsError,setOptionsError]=useState("");
  const [retryOptions,setRetryOptions]=useState(0);
  const submitting=useRef(false);
  const resetCaptured=useRef(false);
  function authPath(path:string){const next=new URLSearchParams(location.search).get("next");return next?`${path}?next=${encodeURIComponent(next)}`:path;}
  useEffect(()=>{if(!reset || resetCaptured.current)return;resetCaptured.current=true;const token=new URLSearchParams(location.hash.slice(1)).get("token") || "";setResetToken(/^[A-Za-z0-9_-]{43}$/.test(token)?token:"");history.replaceState(history.state,"",location.pathname+location.search);},[reset]);
  useEffect(()=>{if(!forgot)return;let active=true;setAvailable(null);setOptionsError("");recoveryOptions().then(value=>{if(active)setAvailable(value.passwordRecoveryAvailable);}).catch(()=>{if(active)setOptionsError("Recovery availability could not be checked. Try again.");});return()=>{active=false;};},[forgot,retryOptions]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode!=="login") return;
    try {
    const savedEmail = window.localStorage.getItem("sahulat-login-email");
    if (savedEmail) {
      setEmail(savedEmail);
      setRememberEmail(true);
    }
    } catch { /* Remembering email is optional when browser storage is unavailable. */ }
  }, [mode]);

  useEffect(() => {
    if (forgot || reset || sessionLoading || !session || loginSubmitted.current) return;
    const requestedPath = new URLSearchParams(window.location.search).get("next");
    go(postLoginPath(session, requestedPath));
  }, [sessionLoading, session, forgot, reset]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if(submitting.current)return;
    setError("");setNotice("");
    const invalid=authErrors(mode,email,password,confirmPassword,displayName,consent);
    setValidation(invalid);
    if(Object.keys(invalid).length){showErrors(invalid,event.currentTarget);return;}
    dismissErrors();
    if(forgot && !available)return;
    if(reset && !resetToken){const message="This reset link is invalid. Request a new link.";setError(message);showErrors(message);return;}
    submitting.current=true;setBusy(true);loginSubmitted.current=true;
    try {
      if(forgot){setNotice((await requestRecovery(email)).message);return;}
      if(reset){setNotice((await resetPassword(resetToken,password)).message);setPassword("");setConfirmPassword("");setResetToken("");await refresh().catch(()=>null);return;}
      try {if(rememberEmail)window.localStorage.setItem("sahulat-login-email",email.trim());else window.localStorage.removeItem("sahulat-login-email");} catch { /* Optional preference must not block sign-in. */ }
      if(register)await registerCustomer({email:email.trim(),password,displayName:displayName.trim()});
      const currentSession=await login(email.trim(),password);
      go(postLoginPath(currentSession,new URLSearchParams(location.search).get("next")));
    } catch(reason){const message=errorMessage(reason);setError(message);showErrors(message);}
    finally{submitting.current=false;setBusy(false);loginSubmitted.current=false;}
  }

  return (
    <main className="auth-page">
      <section className="auth-story" aria-label="About Sahulat AI">
        <div className="auth-story-glow" aria-hidden="true" />
        <SahulatBrand className="auth-story-brand" inverse onClick={() => go("/")} />
        <div className="auth-story-copy">
          <p className="auth-story-kicker">DISCOVER LOCAL STYLE</p>
          <h1>{register ? <>Create your<br />account with <em>Sahulat</em></> : <>Welcome back<br />to <em>Sahulat</em></>}</h1>
          <p className="auth-story-lede">Discover something beautifully yours.</p>
          <p className="auth-story-description">Explore published products from local stores, compare details and keep your orders in one place.</p>
        </div>
        <div className="auth-story-art" aria-hidden="true">
          <div className="auth-story-image"><img src="/home/hero-editorial.webp" alt="" /></div>
          <div className="auth-story-cart"><span><AuthIcon name="store" /></span></div>
        </div>
        <ul className="auth-story-features">
          <li><span><FeatureIcon name="spark" /></span><div><b>Search your way</b><small>Explore using text, image or voice.</small></div></li>
          <li><span><FeatureIcon name="store" /></span><div><b>Local stores</b><small>Discover products from marketplace vendors.</small></div></li>
          <li><span><FeatureIcon name="delivery" /></span><div><b>Order updates</b><small>Review your orders in your account.</small></div></li>
        </ul>
        <div className="auth-story-signature" aria-hidden="true"><span>Support Local</span><small>A BRIGHTER TOMORROW</small></div>
      </section>

      <section className="auth-panel">
        <button className="auth-back" type="button" onClick={() => go("/")}><span aria-hidden="true">←</span> Back to shop</button>
        <form className="auth-card" noValidate onSubmit={submit}>
          <div className="auth-card-heading">
            <p className="auth-card-kicker">{forgot||reset ? "ACCOUNT RECOVERY" : register ? "JOIN SAHULAT" : "WELCOME BACK"}</p>
            <h2>{forgot ? "Forgot password?" : reset ? "Set a new password" : register ? "Create your account" : "Sign in"}</h2>
            <p>{forgot ? "Enter your account email to request a password reset link." : reset ? "Choose a new password. Reset links expire after 30 minutes and work once." : register ? "Create an account to discover local products your way." : "Welcome back! Sign in to continue your shopping journey with Sahulat."}</p>
          </div>

          {register && (
            <div className="auth-field">
              <label htmlFor="auth-name">Full name</label>
              <div className="auth-input-shell"><AuthIcon name="user" /><input id="auth-name" aria-invalid={!!validation.name} aria-describedby={validation.name?"auth-name-error":undefined} disabled={busy} maxLength={200} autoComplete="name" required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Your full name" /></div>{validation.name && <p id="auth-name-error" className="sr-only">{validation.name}</p>}
            </div>
          )}
          {!reset && <div className="auth-field">
            <label htmlFor="auth-email">Email</label>
            <div className="auth-input-shell"><AuthIcon name="mail" /><input id="auth-email" type="email" autoComplete="email" aria-invalid={!!validation.email} aria-describedby={validation.email?"auth-email-error":undefined} disabled={busy} maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>{validation.email && <p id="auth-email-error" className="sr-only">{validation.email}</p>}
          </div>}
          {!forgot && <div className="auth-field">
            <label htmlFor="auth-password">Password</label>
            <div className="auth-input-shell"><AuthIcon name="lock" /><input id="auth-password" type={showPassword ? "text" : "password"} autoComplete={register||reset ? "new-password" : "current-password"} aria-invalid={!!validation.password} aria-describedby={validation.password?"auth-password-error":undefined} disabled={busy} required minLength={register||reset?12:1} maxLength={register||reset?128:1024} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /><button className="auth-password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-pressed={showPassword} aria-label={showPassword ? "Hide password" : "Show password"}><AuthIcon name={showPassword ? "eye-off" : "eye"} /></button></div>{validation.password && <p id="auth-password-error" className="sr-only">{validation.password}</p>}
          </div>}

          {(register||reset) && (
            <div className="auth-field">
              <label htmlFor="auth-confirm-password">Confirm password</label>
              <div className="auth-input-shell"><AuthIcon name="lock" /><input id="auth-confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" aria-invalid={!!validation.confirmation} aria-describedby={validation.confirmation?"auth-confirm-error":undefined} disabled={busy} required minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Confirm your password" /></div>{validation.confirmation && <p id="auth-confirm-error" className="sr-only">{validation.confirmation}</p>}
            </div>
          )}

          {mode==="login" && (
            <div className="auth-options">
              <label className="auth-check"><input type="checkbox" checked={rememberEmail} onChange={(event) => setRememberEmail(event.target.checked)} /><span>Remember email</span></label><button type="button" onClick={()=>go(authPath("/forgot-password"))}>Forgot password?</button>
            </div>
          )}
          {register && (
            <label className="auth-consent"><input type="checkbox" checked={consent} aria-invalid={!!validation.consent} disabled={busy} onChange={(event) => setConsent(event.target.checked)} required /><span>I agree to the Terms of Service and Privacy Policy.</span></label>
          )}
          {validation.consent && <p className="sr-only">{validation.consent}</p>}
          {forgot && (optionsError?<div role="alert" className="auth-error">{optionsError}<button type="button" onClick={()=>setRetryOptions(v=>v+1)}>Retry recovery availability</button></div>:available===null?<p role="status">Checking recovery availability...</p>:!available?<p role="alert" className="auth-error">Password recovery is currently unavailable. Please try again later.</p>:null)}
          {reset && !resetToken && !notice && <p role="alert" className="auth-error">This reset link is missing or invalid. Request a new link.</p>}
          {notice && <p className="auth-success" role="status">{notice}</p>}
          {error && <span className="sr-only">{error}</span>}
          <button className="auth-submit" type="submit" disabled={busy || (forgot && available!==true) || (reset && !resetToken)}>{busy ? "Please wait…" : forgot ? "Send reset link" : reset ? "Update password" : register ? "Create account" : "Sign in"}<AuthIcon name="arrow" /></button>

          {!(forgot||reset) && <div className="auth-divider"><span /> <b>OR</b> <span /></div>}
          <div className="auth-alt-actions">
            {mode==="login" && <button type="button" onClick={() => go(authPath("/signup"))}><AuthIcon name="user" />Create account</button>}
            {!(forgot||reset) && <button type="button" onClick={() => location.assign("/vendor/register")}><AuthIcon name="store" />Continue as Vendor</button>}
            {(forgot||reset) && <button type="button" onClick={()=>go(authPath("/login"))}>Back to sign in</button>}
            {reset && <button type="button" onClick={()=>go(authPath("/forgot-password"))}>Request a new link</button>}
          </div>
          <p className="auth-legal">{forgot||reset ? "Reset links are private. Never share them with anyone." : register ? <>Already have an account? <button type="button" onClick={() => go(authPath("/login"))}>Sign in</button></> : "Your account stays in control of every purchase and offer."}</p>
        </form>
      </section>
    </main>
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isCustomerMarketplacePath(path: string): boolean {
  if (path.startsWith("/admin") || path.startsWith("/vendor")) return false;
  return (
    path === "/" ||
    path === "/search" ||
    path === "/ai-search" ||
    path === "/cart" ||
    path === "/account" || path === "/account/notifications" || path === "/account/saved" ||
    path === "/account/offers" || path.startsWith("/account/offers/") ||
    path === "/offers" ||
    path === "/checkout" ||
    path === "/orders" ||
    path === "/login" || path === "/forgot-password" || path === "/reset-password" ||
    path === "/signup" ||
    path === "/register" ||
    path === "/profile" ||
    path.startsWith("/product/") ||
    path.startsWith("/products/") ||
    path.startsWith("/offers/") ||
    path.startsWith("/orders/") ||
    path.startsWith("/reviews/") ||
    path.startsWith("/shop/")
  );
}

function MobileMarketplaceNavigation({ path }: { path: string }) {
  const items = [
    { href: "/", label: "Explore", active: path === "/", icon: <path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z" /> },
    { href: "/search", label: "Search", active: path === "/search" || path === "/ai-search", icon: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4.5 4.5" /></> },
    { href: "/account/offers", label: "Offers", active: path.startsWith("/account/offers"), icon: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9h8M8 12h5" /></> },
    { href: "/orders", label: "Orders", active: path.startsWith("/orders"), icon: <><path d="M4 7h16v13H4zM4 7l2-4h12l2 4M9 11h6" /></> },
    { href: "/account", label: "Account", active: path.startsWith("/account") && !path.startsWith("/account/offers"), icon: <><circle cx="12" cy="8" r="3.5" /><path d="M5 21a7 7 0 0 1 14 0" /></> },
  ];
  return <nav className="mobile-marketplace-nav" aria-label="Mobile marketplace navigation">
    {items.map(item => <button key={item.href} type="button" aria-current={item.active ? "page" : undefined}
      onClick={() => go(item.href)}><svg viewBox="0 0 24 24" aria-hidden="true">{item.icon}</svg><span>{item.label}</span></button>)}
  </nav>;
}

export function CustomerShop({ initialPath = "/" }: { initialPath?: string }) {
  const current = usePath(initialPath);
  const pathOnly = current.split("?")[0];
  const isAuth = ["/login", "/signup", "/register", "/forgot-password", "/reset-password"].includes(pathOnly);
  const showMobileNavigation = !isAuth && pathOnly !== "/checkout" && !pathOnly.endsWith("/invoice");
  return <><CustomerRoute current={current} pathOnly={pathOnly} />{!isAuth && <MarketplaceFooter />}
    {showMobileNavigation && <MobileMarketplaceNavigation path={pathOnly} />}</>;
}

function CustomerRoute({ current, pathOnly }: { current: string; pathOnly: string }) {
  const { session, loading: sessionLoading } = useSession();
  const requiresCustomerRole = isCustomerOnlyRoute(pathOnly);

  useEffect(() => {
    if (sessionLoading || !session || !requiresCustomerRole || canAccessRoute(session, pathOnly)) return;
    go(defaultWorkspacePath(session));
  }, [sessionLoading, session, requiresCustomerRole, pathOnly]);

  if (!sessionLoading && session && requiresCustomerRole && !canAccessRoute(session, pathOnly)) {
    return <main className="page"><p role="status">Opening your workspace…</p></main>;
  }

  if (pathOnly === "/") return <HomePage />;
  if (pathOnly === "/search" || pathOnly === "/ai-search") {
    const params = new URLSearchParams(current.split("?")[1] || "");
    const mode = params.get("mode") || "text";
    let searchState: CatalogSearchState;
    try {
      searchState = readCatalogSearchState(params);
      if (searchState.sort !== "relevance" && !["text", "keyword"].includes(mode)) {
        throw new Error("This search supports retrieval order only. Clear sorting to continue.");
      }
    } catch (reason) {
      const cleared = writeCatalogSearchState(params, defaultSearchState, params.get("category") || "");
      return <CustomerNotice title="Check your search filters" description={reason instanceof Error ? reason.message : "Invalid search filters."}
        actionLabel="Clear filters" actionPath={`/search?${cleared}`} />;
    }
    if (mode === "fashionclip-live" || (mode === "fashionclip-live-image" || mode === "fashionclip-live-multimodal")) {
      if (!fashionClipCatalogEnabled) notFound();
      return <SearchPage query={params.get("q") || ""} mode={mode} initialCategory={params.get("category") || ""} vendor={params.get("vendor") || ""} initialState={searchState} />;
    }
    if (mode === "fashionclip" || (fashionClipPilotEnabled && mode === "text")) {
      if (!fashionClipPilotEnabled) notFound();
      return <FashionClipPilotPage query={params.get("q") || ""} />;
    }
    const language = params.get("language");
    const voiceLanguage = params.get("source") === "voice" && ["en", "ur", "sd", "ps"].includes(language || "")
      ? language as VoiceLanguage : undefined;
    return <SearchPage query={params.get("q") || ""} mode={mode} initialCategory={params.get("category") || ""} vendor={params.get("vendor") || ""}
      voiceLanguage={voiceLanguage} hasTypedInput={params.get("typed") === "1"} initialState={searchState} />;
  }
  if (pathOnly.startsWith("/product/")) {
    const id = pathOnly.split("/")[2];
    const params = new URLSearchParams(current.split("?")[1] || "");
    if (params.has("listingId") && !UUID_RE.test(params.get("listingId") || "")) {
      return <CustomerNotice title="Check your selected variant" description="This variant link is invalid. Open the product to select an available variant."
        actionLabel="Open product" actionPath={pathOnly} />;
    }
    if (UUID_RE.test(id)) return <ProductPage productId={id} matchedListingId={params.get("listingId") || undefined} />;
  }
  if (pathOnly.startsWith("/products/")) {
    const id = pathOnly.split("/")[2];
    if (UUID_RE.test(id) && pathOnly.endsWith("/reviews"))
      return <CustomerProductReviews key={`public:${session?.userId ?? "guest"}:${id}`} productId={id} header={<Nav />} navigate={go} publicGallery />;
    const params = new URLSearchParams(current.split("?")[1] || "");
    if (params.has("listingId") && !UUID_RE.test(params.get("listingId") || "")) {
      return <CustomerNotice title="Check your selected variant" description="This variant link is invalid. Open the product to select an available variant."
        actionLabel="Open product" actionPath={pathOnly} />;
    }
    if (UUID_RE.test(id)) return <ProductPage productId={id} matchedListingId={params.get("listingId") || undefined} />;
  }
  if (pathOnly.startsWith("/shop/")) {
    return <StorePage key={pathOnly} slug={pathOnly.split("/")[2]} />;
  }
  if (pathOnly === "/account/offers") return <CustomerOffers key={`${session?.userId ?? "guest"}:offers`} header={<Nav />} navigate={go} />;
  if (pathOnly.startsWith("/account/offers/")) {
    const id = pathOnly.split("/")[3];
    if (UUID_RE.test(id)) return <CustomerOffers key={`${session?.userId ?? "guest"}:${id}`} header={<Nav />} navigate={go} offerId={id} />;
  }
  if (pathOnly === "/cart" || pathOnly === "/account/saved") return <CustomerCart header={<Nav />} navigate={go} savedOnly={pathOnly === "/account/saved"} />;
  if (pathOnly === "/checkout") return <CustomerCartCheckout key={`${session?.userId ?? "guest"}:${new URLSearchParams(current.split("?")[1]).get("vendor") ?? "none"}`} header={<Nav />} navigate={go} vendorId={new URLSearchParams(current.split("?")[1]).get("vendor")} />;
  if (pathOnly === "/orders") return <CustomerOrders key={`${session?.userId ?? "guest"}:orders`} header={<Nav />} navigate={go} />;
  if (pathOnly.startsWith("/reviews/")) {
    const id = pathOnly.split("/")[2];
    if (UUID_RE.test(id)) return <CustomerProductReviews key={`${session?.userId ?? "guest"}:${id}`} productId={id} header={<Nav />} navigate={go} />;
  }
  if (pathOnly.startsWith("/orders/")) {
    const id = pathOnly.split("/")[2];
    if (UUID_RE.test(id)) return <CustomerOrders key={`${session?.userId ?? "guest"}:${id}`} header={<Nav />} navigate={go} orderId={id} invoice={pathOnly.endsWith("/invoice")} />;
  }
  if (pathOnly === "/forgot-password") return <AuthPage key="forgot" mode="forgot" />;
  if (pathOnly === "/reset-password") return <AuthPage key="reset" mode="reset" />;
  if (pathOnly === "/login") return <AuthPage key="login" />;
  if (pathOnly === "/signup") return <AuthPage key="signup" mode="signup" />;
  if (pathOnly === "/register") return <AuthPage key="signup" mode="signup" />;
  if (pathOnly === "/account" || pathOnly === "/profile") return <CustomerAccount key={session?.userId ?? "guest"} header={<Nav />} navigate={go} />;
  if (pathOnly === "/account/notifications") return <CustomerNotifications key={session?.userId ?? "guest"} header={<Nav />} navigate={go} />;
  notFound();
}

export { go as customerGo };
