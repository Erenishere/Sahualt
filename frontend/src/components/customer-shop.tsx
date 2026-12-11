"use client";
import { useFormNotifications } from "@/context/notification-context";
/* eslint-disable @next/next/no-img-element */
import Image from "next/image";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { VoiceSearchDialog, type VoiceLanguage } from "@/components/voice-search-dialog";
import { LanguageSwitcher, useLocale } from "@/context/locale-context";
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
import { notFound, usePathname } from "next/navigation";
import { useSession } from "@/context/session-context";
import { canAccessRoute, defaultWorkspacePath, isCustomerOnlyRoute, loginUrlFor, postLoginPath } from "@/lib/route-policy";
import { isHomepageProductEligible } from "@/lib/homepage-catalog";
import { listingAvailability } from "@/lib/product-presentation";
import { containDialogTab } from "@/lib/dialog-focus";
import { catalogSearchParams, priceFilterError, readCatalogSearchState, writeCatalogSearchState, type CatalogSearchState } from "@/lib/catalog-search-state";
import { readAttachmentResults, saveAttachmentResults } from "@/lib/attachment-search-results";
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
  continueFashionClipCatalogSearch,
  searchFashionClipCatalogText,
  searchFashionClipCatalogMultimodal,
  type CatalogSearchPage,
} from "@/services/marketplace-api";

const fashionClipPilotEnabled = process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_FASHIONCLIP_PILOT === "1";
const fashionClipCatalogEnabled = process.env.NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED === "1";
const legacyImageSearchEnabled = process.env.NEXT_PUBLIC_LEGACY_IMAGE_SEARCH_ENABLED === "1";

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

const Status = ({ label }: { label: string }) => (
  <span className={`status ${label.toLowerCase().replaceAll(" ", "-")}`}>{label}</span>
);


function Logo() {
  return <SahulatBrand className="logo" onClick={() => go("/")} />;
}

function MarketplaceFooter() {
  const { t } = useLocale();
  return <footer className="marketplace-footer">
    <div className="footer-content">
      <div className="footer-intro"><Logo /><p>{t("homeIntro")}</p></div>
      <div><h2>{t("shop")}</h2><Link href="/search">{t("browseProducts")}</Link><Link href="/orders">{t("myOrders")}</Link><Link href="/account/offers">{t("myOffers")}</Link></div>
      <div><h2>{t("account")}</h2><Link href="/account">{t("account")}</Link><Link href="/account/saved">{t("savedItems")}</Link><Link href="/cart">{t("myCart")}</Link></div>
      <div><h2>{t("forVendors")}</h2><Link href="/vendor">{t("vendorWorkspace")}</Link><Link href="/vendor/register">{t("startSelling")}</Link></div>
    </div>
    <div className="footer-base"><small>© {new Date().getFullYear()} Sahulat AI</small><span><Icon name="payment" size={18} />{t("cashOnDelivery")}</span></div>
  </footer>;
}

function NavSearch() {
  const { t } = useLocale();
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
      <Icon name="search" />
      <label className="sr-only" htmlFor="nav-catalog-search">{t("search")}</label>
      <input
        id="nav-catalog-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={pilot ? "Search styles in the FashionCLIP test gallery" : t("searchProducts")}
      />
    </form>
  );
}

function Nav() {
  const { locale, t } = useLocale();
  const pathname = usePathname();
  const { cart } = useCart();
  const cartCount = cart?.groups.reduce((sum, group) => sum + group.lines.reduce((count, line) => count + line.quantity, 0), 0) ?? 0;
  const cartLabel = locale === "en" ? `View cart${cartCount ? `, ${cartCount} ${cartCount === 1 ? "item" : "items"}` : ""}`
    : `${t("myCart")}${cartCount ? ` (${cartCount})` : ""}`;
  const { session, loading } = useSession();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLElement>(null);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const isAdmin = session?.roles?.includes("admin") ?? false;
  const shopActive = pathname === "/" || pathname === "/search" || pathname === "/ai-search" || /^\/(product|products|shop)\//.test(pathname);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      if (menu.current?.contains(document.activeElement)) menuToggle.current?.focus({ preventScroll: true });
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  return (
    <header className={`nav marketplace-nav${pathname === "/" || pathname === "/search" || pathname === "/ai-search" ? " marketplace-nav-discovery" : ""}`}>
      <div className="marketplace-nav-inner">
        <Logo />
        <nav ref={menu} id="marketplace-menu" className={open ? "open" : ""} aria-label={t("marketplaceNavigation")}>
          <button type="button" aria-current={shopActive ? "page" : undefined} onClick={() => { go("/search"); setOpen(false); }}>{t("shop")}</button>
          <button type="button" aria-current={pathname.startsWith("/account/offers") ? "page" : undefined} onClick={() => { go("/account/offers"); setOpen(false); }}>{t("myOffers")}</button>
          <button type="button" aria-current={pathname.startsWith("/orders") ? "page" : undefined} onClick={() => { go("/orders"); setOpen(false); }}>{t("myOrders")}</button>
          <button type="button" onClick={() => { go("/vendor"); setOpen(false); }}>{t("forVendors")}</button>
          {isAdmin && (
            <button type="button" onClick={() => { go("/admin"); setOpen(false); }}>{t("admin")}</button>
          )}
          {!loading && !session && (
            <button className="nav-menu-sign-in" type="button" onClick={() => { go("/login"); setOpen(false); }}>{t("signIn")}</button>
          )}
          {session && (
            <button className="nav-menu-account" type="button" onClick={() => { go("/account"); setOpen(false); }}>{t("account")}</button>
          )}
        </nav>
        <NavSearch />
        <div className="marketplace-nav-actions">
          <LanguageSwitcher />
          <button className="nav-icon nav-cart" type="button" onClick={() => go("/cart")} aria-label={cartLabel} aria-current={pathname === "/cart" ? "page" : undefined}>
            <Icon name="bag" />
            {cartCount > 0 && <span className="cart-badge">{cartCount > 99 ? "99+" : cartCount}</span>}
          </button>
          {!loading && !session ? (
            <button className="nav-sign-in" type="button" onClick={() => go("/login")}>{t("signIn")}</button>
          ) : session ? (
            <button className="nav-user" type="button" onClick={() => go("/account")} aria-label={t("account")}><Icon name="account" /></button>
          ) : null}
          <button ref={menuToggle} className="mobile-menu" type="button" onClick={() => setOpen(value => !value)} aria-label={t(open ? "closeNavigation" : "openNavigation")} aria-controls="marketplace-menu" aria-expanded={open}>
            <Icon name={open ? "close" : "menu"} />
          </button>
        </div>
      </div>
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
  onImage?: (query: string) => void;
  onVoice?: (query: string) => void;
  initialQuery?: string;
}) {
  const { t } = useLocale();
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
        <Icon name="search" />
        <label className="sr-only" htmlFor="catalog-search">{t("searchProductsLabel")}</label>
        <input
          id="catalog-search"
          maxLength={onSearch ? 200 : undefined}
          value={query}
          onChange={(e) => { if (onQueryChange) onQueryChange(e.target.value); else setQuery(e.target.value); }}
          placeholder={pilot ? "Describe a style, color, or garment" : t("searchExample")}
          dir="auto"
          disabled={busy}
        />
        {query && <button className="search-clear" type="button" aria-label={t("clearSearch")} disabled={busy} onClick={() => { if (onQueryChange) onQueryChange(""); else setQuery(""); }}><Icon name="close" size={16} /></button>}
      </div>
      {onVoice && !pilot && <button className="search-mode" type="button" onClick={() => onVoice(query)} disabled={busy} aria-label={t("searchByVoice")} title={t("searchByVoice")}>
        <Icon name="voice" />
        <span>{t("voice")}</span>
      </button>}
      {onImage && <button className="search-mode" type="button" onClick={() => onImage(query)} disabled={busy} aria-label={t("searchByImage")} title={t("searchByImage")}>
        <Icon name="image" />
        <span>{t("image")}</span>
      </button>}
      <button className="primary" type="submit" disabled={busy || (!query.trim() && !allowEmpty)}>{t(busy ? "searching" : "search")}</button>
    </form>
  );
}

function LiveSearchComposer({ initialQuery = "", big = false, category = "", vendor = "", searchState = defaultSearchState,
  routeSearch = "", resultError = "", retryResults }: {
  initialQuery?: string; big?: boolean; category?: string; vendor?: string;
  searchState?: CatalogSearchState; routeSearch?: string; resultError?: string; retryResults?: () => void;
}) {
  const { locale } = useLocale();
  const [modal, setModal] = useState<"image" | "voice" | null>(() =>
    new URLSearchParams(routeSearch).get("attach") === "image" ? "image" : null,
  );
  const [image, setImage] = useState<File>();
  const [typedQuery, setTypedQuery] = useState(initialQuery);
  const [transcript, setTranscript] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>(locale === "ps" && process.env.NEXT_PUBLIC_EXPERIMENTAL_PASHTO !== "1" ? "en" : locale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setBusy(false);
    setError("");
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [routeSearch]);
  useEffect(() => setTypedQuery(initialQuery), [initialQuery]);
  useEffect(() => {
    if (!transcript) setLanguage(locale === "ps" && process.env.NEXT_PUBLIC_EXPERIMENTAL_PASHTO !== "1" ? "en" : locale);
  }, [locale, transcript]);
  async function submit(query: string) {
    if (activeRequest.current) return;
    const combinedQuery = [query.trim(), transcript.trim()].filter(Boolean).join(" ");
    if (combinedQuery.length > 200) { setError("The combined text and transcript must be 200 characters or fewer."); return; }
    if (!image && !transcript) {
      const params = catalogSearchParams("fashionclip-live", combinedQuery, category, vendor, searchState);
      go(`/search?${params}`);
      return;
    }
    const request = new AbortController();
    activeRequest.current = request;
    const startUrl = location.href;
    setBusy(true); setError("");
    try {
      const result = await searchFashionClipCatalogMultimodal({
        category: category || undefined, vendor: vendor || undefined,
        minPrice: searchState.minimumPrice ? Number(searchState.minimumPrice) : undefined,
        maxPrice: searchState.maximumPrice ? Number(searchState.maximumPrice) : undefined,
        attributes: Object.entries(searchState.attributes).flatMap(([key, values]) => values.map(value => ({ key, value }))),
        query: combinedQuery, image, reviewedVoice: Boolean(transcript.trim()), language, limit: 24,
      }, request.signal);
      if (request.signal.aborted || location.href !== startUrl) return;
      const params = catalogSearchParams("fashionclip-live-multimodal", "", category, vendor, searchState);
      const path = saveAttachmentResults(params, { mode: "fashionclip-live-multimodal", query: result.query, searchId: result.searchId,
        transcript, modalities: [
          ...(query.trim() ? ["text"] : []), ...(transcript.trim() ? ["voice"] : []), ...(image ? ["image"] : []),
        ], language,
        items: result.results.map(match => match.product), nextAfter: result.nextCursor ?? null,
        totalCount: result.totalCount ?? null });
      setImage(undefined);
      setTranscript("");
      go(path);
    } catch (reason) { if (!request.signal.aborted && location.href === startUrl) setError(errorMessage(reason)); }
    finally {
      if (activeRequest.current === request) { activeRequest.current = null; setBusy(false); }
    }
  }
  const fallbackQuery = [typedQuery.trim(), transcript.trim()].filter(Boolean).join(" ");
  return <>
    <SearchBar big={big} initialQuery={typedQuery} onQueryChange={setTypedQuery} mode="fashionclip-live" busy={busy} allowEmpty={Boolean(image || transcript)}
      onSearch={query => void submit(query)} onImage={() => setModal("image")} onVoice={() => setModal("voice")} />
    <div className="search-attachments" aria-live="polite">
      {image && <p className="attachment-pill"><span>Image: {image.name}</span> <button type="button" disabled={busy} onClick={() => setImage(undefined)}>Remove image</button></p>}
      {transcript && <p className="attachment-pill"><span>Voice ({language === "en" ? "English" : language === "ur" ? "Urdu" : language === "sd" ? "Sindhi" : "Pashto (experimental)"}): {transcript}</span> <button type="button" disabled={busy} onClick={() => setTranscript("")}>Remove voice</button></p>}
    </div>
    {(error || resultError) && <div className="error-state" role="alert"><p>{error || resultError}</p>
      {error ? <button type="button" disabled={busy} onClick={() => void submit(typedQuery)}>Try search again</button>
        : retryResults && <button type="button" disabled={busy} onClick={retryResults}>Try again</button>}
      {fallbackQuery.length <= 200 && (fallbackQuery || resultError) && <button type="button" disabled={busy} onClick={() => {
        const params = catalogSearchParams("text", fallbackQuery, category, vendor, searchState);
        if (transcript.trim()) { params.set("source", "voice"); params.set("language", language); params.set("typed", typedQuery.trim() ? "1" : "0"); }
        go(`/search?${params}`);
      }}>Search by text instead</button>}
    </div>}
    {modal && <DiscoveryModal type={modal} close={() => setModal(null)} onAttach={setImage} voiceContext={typedQuery}
      onTranscript={(text, code) => { setTranscript(text); setLanguage(code); }} />}
  </>;
}

function availabilityLabel(product: PublicProductSummary): string {
  if (product.availableStock === null) return "Stock unknown";
  if (product.availableStock === 0) return "Out of stock";
  if (product.availableStock <= 5) return "Low stock";
  return "Available";
}

function ProductCards({ items, searchIds = {} }: { items: PublicProductSummary[]; searchIds?: Record<string, string> }) {
  return (
    <div className="cards">
      {items.map((product) => (
        <a className="card" key={product.productId}
          href={product.matchedListingId
            ? `/product/${product.productId}?listingId=${encodeURIComponent(product.matchedListingId)}`
            : `/product/${product.productId}`}
          onClick={event => {
            const searchId = searchIds[product.productId];
            if (searchId) recordSearchClick(searchId, product.productId);
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            go(event.currentTarget.getAttribute("href")!);
          }}>
          <div>
            {product.primaryImageId ? <img src={productImageUrl(product)} alt="" loading="lazy" decoding="async" />
              : <span className="catalog-image-unavailable"><Icon name="image" /><span>Image unavailable</span></span>}
          </div>
          <small>{product.vendorName}</small>
          <h3>{product.name}</h3>
          {(product.matchedColor || product.matchedSize) && <small>
            {[product.matchedColor, product.matchedSize].filter(Boolean).join(" · ")}
          </small>}
          <b>{formatMoney(product.startingPrice, product.currency)}</b>
          {product.availableStock === null || product.availableStock <= 5 ? <span>{availabilityLabel(product)}</span> : null}
        </a>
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
        {action && <Link className="section-action" href={action.path}>{action.label} <Icon name="arrow" size={18} /></Link>}
      </div>
      {children}
    </section>
  );
}

function DiscoveryModal({ type, close, onAttach, onTranscript, voiceContext = "" }: {
  type: "image" | "voice";
  close: () => void;
  onAttach?: (file: File, language: VoiceLanguage) => void;
  onTranscript?: (text: string, language: VoiceLanguage, recording: File | null) => void;
  voiceContext?: string;
}) {
  const { t } = useLocale();
  const imageSearchAvailable = Boolean(onAttach) || legacyImageSearchEnabled;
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
      const result = await searchCatalogImage(imageFile);
      if (attempt !== attempts.value) return;
      go(saveAttachmentResults(new URLSearchParams({ mode: "image" }), result));
      close();
    } catch (reason) { if (attempt === attempts.value) setError(errorMessage(reason)); }
    finally { if (attempt === attempts.value) setBusy(false); }
  }
  function dismissImage() { imageAttempt.current.value++; close(); }
  return createPortal(<div className="backdrop" onMouseDown={dismissImage}>
    <div ref={imageDialog} className="modal" role="dialog" aria-modal="true" aria-labelledby="image-dialog-title"
      aria-describedby={imageSearchAvailable ? undefined : "image-search-unavailable"}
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
      <h2 id="image-dialog-title">{t("imageSearchTitle")}</h2>
      {imageSearchAvailable ? <>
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
      </> : <p id="image-search-unavailable">{t("imageSearchUnavailable")}</p>}
    </div>
  </div>, document.body);
}

const categoryImagePaths: Readonly<Record<string, string>> = {
  "kurtas-and-suits": "categories/kurtas-and-suits.webp",
  "dupattas-and-scarves": "categories/dupattas-and-scarves.webp",
  "bags-and-accessories": "categories/bags-and-accessories.webp",
  footwear: "categories/footwear.webp",
  jewellery: "categories/jewellery.webp",
  "unstitched-fabric": "products/printed-lawn-suit.webp",
};

function HomePage() {
  const { t, locale } = useLocale();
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

  const examples = ["Embroidered kurta", "Lawn suit", "Cotton kurta"];

  return (
    <>
      <Nav />
      <main className="customer-home">
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <h1 id="home-title">{locale === "en" ? <>Shop <span>Pakistani style.</span></> : t("homeTitle")}</h1>
            <p className="home-lede">{t("homeIntro")}</p>
            {fashionClipCatalogEnabled ? <LiveSearchComposer big /> : <SearchBar
              big onImage={() => setModal("image")} onVoice={query => { setVoiceContext(query); setModal("voice"); }} />}
            {fashionClipPilotEnabled && (
              <button className="pilot-entry" type="button" onClick={() => go("/search?mode=fashionclip")}>
                Explore the visual search pilot <span aria-hidden="true">→</span>
              </button>
            )}
            <div className="chips" aria-label={t("suggestions")}>
              {examples.map((example) => (
              <button key={example} type="button" dir="auto" onClick={() => go(`/search?q=${encodeURIComponent(example)}&mode=${fashionClipPilotEnabled ? "fashionclip" : fashionClipCatalogEnabled ? "fashionclip-live" : "text"}`)}>{example}</button>
              ))}
            </div>
            <Link className="home-browse" href="/search">{t("browseProducts")} <Icon name="arrow" size={18} /></Link>
          </div>
          <div className="home-hero-visual">
            <div className="hero-photo">
              <Image
                src="/home/hero-editorial.webp"
                alt="Editorial image of a woman wearing a black embroidered Pakistani outfit"
                fill
                priority
                sizes="(min-width: 1320px) 600px, (min-width: 769px) 45vw, 100vw"
              />
            </div>
          </div>
        </section>
        <aside className="home-trust-bar" aria-label="Shopping safety">
          <span><Icon name="payment" />{t("cashOnDelivery")}</span>
          <span><Icon name="lock" size={17} />{t("paymentSafety")}</span>
        </aside>

        <section className="home-category-section" aria-labelledby="home-category-title">
          <header>
            <h2 id="home-category-title">{t("shopByCategory")}</h2>
            <Link className="section-action" href="/search?filters=1">{t("viewCategories")} <Icon name="arrow" size={18} /></Link>
          </header>
          {categoriesLoading ? (
            <div className="category-skeletons" role="status"><span className="sr-only">Loading categories…</span><i /><i /><i /><i /><i /><i /></div>
          ) : categoriesError ? (
            <div className="home-section-state" role="alert"><p>Categories are unavailable. {categoriesError}</p><button type="button" onClick={() => setCategoryRequestVersion((version) => version + 1)}>Retry categories</button></div>
          ) : categories.length ? (
            <div className="home-categories">
              {categories.slice(0, 6).map(category => {
                const product = featured.find(item => item.category?.trim().toLowerCase() === category.name.trim().toLowerCase());
                const categoryImage = categoryImagePaths[category.slug];
                const image = categoryImage
                  ? `/demo/stores/noor-fashion/${categoryImage}`
                  : product?.primaryImageId ? productImageUrl(product) : null;
                return (
                  <Link className="home-category" key={category.categoryId} href={`/search?category=${encodeURIComponent(category.slug)}&mode=text`}>
                    <span className="category-thumb">{image ? <img src={image} alt="" decoding="async" /> : <Icon name="catalog" size={30} />}</span>
                    <span className="category-label"><span>{category.name}</span><Icon name="arrow" size={16} /></span>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="home-section-state"><p>No categories are available yet.</p><button type="button" onClick={() => go("/search")}>Browse the catalog</button></div>
          )}
        </section>

        <Section title={t("featuredProducts")} action={{ label: t("browseProducts"), path: "/search" }}>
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

        {vendors.length > 0 && <Section title={t("localStores")}>
            <div className="vendors">
              {vendors.map((vendor) => (
                <article key={vendor.vendorSlug}>
                  <img src={productImageUrl(vendor)} alt="" loading="lazy" decoding="async" />
                  <div>
                    <h3>{vendor.vendorName}</h3>
                    <Link className="section-action" href={`/shop/${vendor.vendorSlug}`}>View store <Icon name="arrow" size={18} /></Link>
                  </div>
                </article>
              ))}
            </div>
        </Section>}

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

function MultimodalSearchDetails({ page }: { page: CatalogSearchPage | null }) {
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

function SearchPage({ query, mode, routeSearch, initialCategory = "", vendor = "", voiceLanguage, hasTypedInput = false, initialState = defaultSearchState }: {
  query: string; mode: string; initialCategory?: string; vendor?: string;
  voiceLanguage?: VoiceLanguage; hasTypedInput?: boolean; initialState?: CatalogSearchState; routeSearch: string;
}) {
  const [voiceContext, setVoiceContext] = useState("");
  const [retryVersion, setRetryVersion] = useState(0);
  const [attachment, setAttachment] = useState<{ search: string; page: CatalogSearchPage } | null>(null);
  const attachmentPage = attachment?.search === routeSearch ? attachment.page : null;
  const [modal, setModal] = useState<"image" | "voice" | null>(null);
  const openCategoryFilters = new URLSearchParams(routeSearch).get("filters") === "1";
  const [filtersOpen, setFiltersOpen] = useState(openCategoryFilters);
  useEffect(() => {
    if (openCategoryFilters) setFiltersOpen(true);
  }, [openCategoryFilters]);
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
  const attachmentMode = ["image", "voice", "fashionclip-live-image", "fashionclip-live-multimodal"].includes(mode);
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
    const expectedCacheMode = mode === "fashionclip-live-image" ? "FashionCLIP experimental image" : mode;
    const cached = attachmentMode ? readAttachmentResults(routeSearch, expectedCacheMode) : null;
    setAttachment(cached ? { search: routeSearch, page: cached } : null);
    if (cached) {
      setItems(cached.items.filter(searchableProduct));
      if (cached.searchId) setSearchIds(Object.fromEntries(cached.items.map(item => [item.productId, cached.searchId!])));
      setNextAfter(cached.nextAfter);
      setTotalCount(cached.totalCount ?? null);
      setSearchMode(cached.mode);
      setError("");
      setLoading(false);
      return;
    }
    if (attachmentMode) {
      setItems([]);
      setSearchMode(mode.startsWith("fashionclip") ? "FashionCLIP experimental" : mode);
      setError("Search results expired. Add your inputs again or search by text.");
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
          inStock: true, attributes: filters, limit: 24,
        }).then((page) => ({
          items: page.results.map((match) => match.product),
          nextAfter: page.nextCursor ?? null,
          totalCount: page.totalCount ?? null,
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
  }, [query, category, mode, minimumPrice, maximumPrice, sortBy, serializedAttributes, routeSearch, attachmentMode, vendor, retryVersion, voiceLanguage]);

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
      const page = mode.startsWith("fashionclip-live")
        ? await continueFashionClipCatalogSearch(nextAfter).then(result => ({
            items: result.results.map(match => match.product), nextAfter: result.nextCursor ?? null,
            totalCount: result.totalCount, searchId: result.searchId,
          }))
        : await searchCatalog({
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
      if (version !== requestVersion.current) return;
      if (reason instanceof BackendRequestError && reason.status === 409) {
        setNextAfter(null);
        setTotalCount(null);
      }
      setPaginationError(errorMessage(reason));
    } finally {
      if (version === requestVersion.current) setLoadingMore(false);
    }
  }

  const showFilters = !attachmentMode;
  const usesLiveComposer = fashionClipCatalogEnabled && mode.startsWith("fashionclip-live");
  const keywordPath = `/search?${catalogSearchParams("text", query || attachmentPage?.query || "", category, vendor, initialState)}`;
  function openImageSearch(imageQuery: string) {
    if (fashionClipCatalogEnabled && !legacyImageSearchEnabled) {
      const params = catalogSearchParams("fashionclip-live", imageQuery.trim(), category, vendor, { ...initialState, sort: "relevance" });
      params.set("attach", "image");
      go(`/search?${params}`);
    } else setModal("image");
  }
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
        <header className="search-heading"><h1>{query ? `Results for “${query}”` : "Explore the collection"}</h1></header>
        {usesLiveComposer ? <LiveSearchComposer
          initialQuery={query || attachmentPage?.query || ""} category={category} vendor={vendor} searchState={initialState}
          routeSearch={routeSearch} resultError={error} retryResults={attachmentMode ? undefined : () => setRetryVersion(value => value + 1)} /> : (
        <SearchBar
          initialQuery={query}
          onSearch={text => go(`/search?${catalogSearchParams(attachmentMode ? "text" : mode, text, category, vendor, initialState)}`)}
          onImage={openImageSearch}
          onVoice={mode === "fashionclip-live" || (mode === "fashionclip-live-image" || mode === "fashionclip-live-multimodal")
            ? undefined : text => { setVoiceContext(text); setModal("voice"); }}
        />
        )}
        {mode === "fashionclip-live-multimodal" && <MultimodalSearchDetails page={attachmentPage} />}
        {voiceLanguage && <p className="demo-note">Inputs used: {hasTypedInput ? "text, " : ""}voice ({voiceLanguage}). Search uses your reviewed query.</p>}
        {mode.startsWith("fashionclip-live") && <p className="demo-note">
          Experimental FashionCLIP search ranks products with confirmed positive stock by similarity.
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

            {!["text", "keyword"].includes(searchMode) && <Status label={`${searchMode.replace("-", " + ")} search`} />}
            <p role="status" aria-live="polite">{loading ? "Searching…" : error ? "Search unavailable" : totalCount === null
              ? `${items.length} products loaded · Total count unavailable`
              : `${totalCount} results${query ? ` for “${query}”` : ""} · ${items.length} loaded`}</p>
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
        {error && !usesLiveComposer && <div className="error-state" role="alert"><p>{error}</p>
          {!attachmentMode && <button type="button" onClick={() => setRetryVersion(value => value + 1)}>Try again</button>}
          {(attachmentMode || mode.startsWith("fashionclip-live")) && <button type="button" onClick={() => go(keywordPath)}>Search by text instead</button>}
        </div>}
        {showFilters && (category || minimumPrice || maximumPrice || Object.keys(attributeFilters).length > 0) && <div className="active-filters" aria-label="Active filters">
          <span>Active filters:</span>
          {category && <button type="button" onClick={() => applyFilters({ ...initialState, attributes: {} }, "")}>Category: {selectedCategoryId?.name ?? category} <span aria-hidden="true">×</span></button>}
          {minimumPrice && <button type="button" onClick={() => applyFilters({ ...initialState, minimumPrice: "" })}>Minimum: Rs. {minimumPrice} <span aria-hidden="true">×</span></button>}
          {maximumPrice && <button type="button" onClick={() => applyFilters({ ...initialState, maximumPrice: "" })}>Maximum: Rs. {maximumPrice} <span aria-hidden="true">×</span></button>}
          {Object.entries(attributeFilters).flatMap(([key, values]) => values.map(value => <button key={`${key}:${value}`} type="button" onClick={() => setAttributeFilter(key, value, false)}>{attributeDefinitions.find(item => item.key === key)?.displayName ?? key}: {attributeDefinitions.find(item => item.key === key)?.options.find(item => item.key === value)?.label ?? value} <span aria-hidden="true">×</span></button>))}
        </div>}
        {showFilters && <button className="mobile-filter" type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} aria-controls="search-filters"><Icon name="filters" /> {filtersOpen ? "Hide filters" : "Filter results"}{activeFilterCount > 0 && <span className="filter-count">{activeFilterCount}</span>} <span aria-hidden="true">{filtersOpen ? "−" : "+"}</span></button>}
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
            <div className="search-price-fields">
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
            </div>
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
            {loading && <div className="product-skeletons" role="status"><span className="sr-only">Loading matching products…</span><i /><i /><i /></div>}
            {!loading && !error && items.length ? (
              <>
                <ProductCards items={items} searchIds={searchIds} />
                {paginationError && <div className="error-state" role="alert"><p>{paginationError}</p>
                  {nextAfter ? null : attachmentMode && usesLiveComposer ? <button type="button" onClick={() => {
                    const params = catalogSearchParams("fashionclip-live", "", category, vendor, initialState);
                    go(`/search?${params}`);
                  }}>Start a new search</button> : <button type="button" onClick={() => setRetryVersion(value => value + 1)}>Refresh results</button>}
                </div>}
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
        onTranscript={(text, language) => {
          const params = catalogSearchParams("text", [voiceContext.trim(), text.trim()].filter(Boolean).join(" "), category, vendor, initialState);
          params.set("source", "voice"); params.set("language", language); params.set("typed", voiceContext.trim() ? "1" : "0");
          go(`/search?${params}`);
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
      {fashionClipCatalogEnabled && <LiveSearchComposer vendor={store.slug} category={category} />}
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
  const { t } = useLocale();
  const [product, setProduct] = useState<PublicProductDetails | null>(null);
  const [listingIndex, setListingIndex] = useState(0);
  const [variantChosen, setVariantChosen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [offerOpen, setOfferOpen] = useState(false);
  const [error, setError] = useState("");
  const [archived, setArchived] = useState(false);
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
    setArchived(false);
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
      .catch((reason: unknown) => {
        if (version !== requestVersion.current) return;
        if (reason instanceof BackendRequestError && reason.status === 410) setArchived(true);
        else setError(errorMessage(reason));
      })
      .finally(() => { if (version === requestVersion.current) setLoading(false); });
    return () => { requestVersion.current += 1; };
  }, [productId, matchedListingId, retry]);

  if (loading) return <><Nav /><main className="page"><p role="status">Loading product…</p></main></>;
  if (archived) return <CustomerNotice title={t("productUnavailable")} description={t("archivedProductNotice")} actionLabel={t("browseProducts")} actionPath="/search" />;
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
      <section className="auth-panel">
        <SahulatBrand className="auth-wordmark" href="/" />
        <button className="auth-back" type="button" onClick={() => go("/")}><span aria-hidden="true">←</span> Back to shop</button>
        <form className="auth-card" noValidate onSubmit={submit}>
          <div className="auth-card-heading">
            <h1>{forgot ? "Forgot password?" : reset ? "Set a new password" : register ? "Create your account" : "Sign in"}</h1>
            {forgot && <p>Enter your email to request a reset link.</p>}
            {reset && <p>Choose a new password. This link works once and expires after 30 minutes.</p>}
          </div>

          {register && (
            <div className="auth-field">
              <label htmlFor="auth-name">Full name</label>
              <div className="auth-input-shell"><Icon name="account" /><input id="auth-name" aria-invalid={!!validation.name} aria-describedby={validation.name?"auth-name-error":undefined} disabled={busy} maxLength={200} autoComplete="name" required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Your full name" /></div>{validation.name && <p id="auth-name-error" className="sr-only">{validation.name}</p>}
            </div>
          )}
          {!reset && <div className="auth-field">
            <label htmlFor="auth-email">Email</label>
            <div className="auth-input-shell"><Icon name="mail" /><input id="auth-email" type="email" autoComplete="email" aria-invalid={!!validation.email} aria-describedby={validation.email?"auth-email-error":undefined} disabled={busy} maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>{validation.email && <p id="auth-email-error" className="sr-only">{validation.email}</p>}
          </div>}
          {!forgot && <div className="auth-field">
            <label htmlFor="auth-password">Password</label>
            <div className="auth-input-shell"><Icon name="lock" /><input id="auth-password" type={showPassword ? "text" : "password"} autoComplete={register||reset ? "new-password" : "current-password"} aria-invalid={!!validation.password} aria-describedby={validation.password?"auth-password-error":undefined} disabled={busy} required minLength={register||reset?12:1} maxLength={register||reset?128:1024} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /><button className="auth-password-toggle" type="button" onClick={() => setShowPassword((visible) => !visible)} aria-pressed={showPassword} aria-label={showPassword ? "Hide password" : "Show password"}><Icon name={showPassword ? "eyeOff" : "eye"} /></button></div>{validation.password && <p id="auth-password-error" className="sr-only">{validation.password}</p>}
          </div>}

          {(register||reset) && (
            <div className="auth-field">
              <label htmlFor="auth-confirm-password">Confirm password</label>
              <div className="auth-input-shell"><Icon name="lock" /><input id="auth-confirm-password" type={showPassword ? "text" : "password"} autoComplete="new-password" aria-invalid={!!validation.confirmation} aria-describedby={validation.confirmation?"auth-confirm-error":undefined} disabled={busy} required minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Confirm your password" /></div>{validation.confirmation && <p id="auth-confirm-error" className="sr-only">{validation.confirmation}</p>}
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
          <button className="auth-submit" type="submit" disabled={busy || (forgot && available!==true) || (reset && !resetToken)}>{busy ? "Please wait…" : forgot ? "Send reset link" : reset ? "Update password" : register ? "Create account" : "Sign in"}<Icon name="arrow" /></button>

          {!(forgot||reset) && <div className="auth-divider"><span /> <b>OR</b> <span /></div>}
          <div className="auth-alt-actions">
            {mode==="login" && <button type="button" onClick={() => go(authPath("/signup"))}><Icon name="account" />Create account</button>}
            {!(forgot||reset) && <button type="button" onClick={() => location.assign("/vendor/register")}><Icon name="shop" />Register a store</button>}
            {(forgot||reset) && <button type="button" onClick={()=>go(authPath("/login"))}>Back to sign in</button>}
            {reset && <button type="button" onClick={()=>go(authPath("/forgot-password"))}>Request a new link</button>}
          </div>
          <p className="auth-legal">{forgot||reset ? "Reset links are private. Never share them with anyone." : register ? <>Already have an account? <button type="button" onClick={() => go(authPath("/login"))}>Sign in</button></> : null}</p>
        </form>
      </section>
      {!forgot && !reset && <div className="auth-photo" aria-hidden="true">
        <Image src="/home/hero-editorial.webp" alt="" fill sizes="(min-width: 960px) 48vw, 1px" />
      </div>}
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
  const { t } = useLocale();
  const items = [
    { href: "/", label: t("explore"), active: path === "/", icon: "shop" },
    { href: "/search", label: t("search"), active: path === "/search" || path === "/ai-search", icon: "search" },
    { href: "/account/offers", label: t("offers"), active: path.startsWith("/account/offers"), icon: "offers" },
    { href: "/orders", label: t("orders"), active: path.startsWith("/orders"), icon: "orders" },
    { href: "/account", label: t("account"), active: path.startsWith("/account") && !path.startsWith("/account/offers"), icon: "account" },
  ] as const;
  return <nav className="mobile-marketplace-nav" aria-label="Mobile marketplace navigation">
    {items.map(item => <button key={item.href} type="button" aria-current={item.active ? "page" : undefined}
      onClick={() => go(item.href)}><Icon name={item.icon} /><span>{item.label}</span></button>)}
  </nav>;
}

function AccountNavigation({ path }: { path: string }) {
  const { t } = useLocale();
  const links = [
    ["/account", t("account")],
    ["/account/saved", t("savedItems")],
    ["/account/offers", t("myOffers")],
    ["/account/notifications", t("notifications")],
  ];
  return <nav className="account-nav" aria-label={t("account")}><div>
    {links.map(([href, label]) => <Link key={href} href={href}
      aria-current={path === href || (href !== "/account" && path.startsWith(`${href}/`)) ? "page" : undefined}>{label}</Link>)}
  </div></nav>;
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
    const routeSearch = current.split("?")[1] || "";
    const params = new URLSearchParams(routeSearch);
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
      return <SearchPage query={params.get("q") || ""} mode={mode} routeSearch={routeSearch} initialCategory={params.get("category") || ""} vendor={params.get("vendor") || ""} initialState={searchState} />;
    }
    if (mode === "fashionclip" || (fashionClipPilotEnabled && mode === "text")) {
      if (!fashionClipPilotEnabled) notFound();
      return <FashionClipPilotPage query={params.get("q") || ""} />;
    }
    const language = params.get("language");
    const voiceLanguage = params.get("source") === "voice" && ["en", "ur", "sd", "ps"].includes(language || "")
      ? language as VoiceLanguage : undefined;
    return <SearchPage query={params.get("q") || ""} mode={mode} routeSearch={routeSearch} initialCategory={params.get("category") || ""} vendor={params.get("vendor") || ""}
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
  const accountHeader = <><Nav />{session && <AccountNavigation path={pathOnly} />}</>;
  if (pathOnly === "/account/offers") return <CustomerOffers key={`${session?.userId ?? "guest"}:offers`} header={accountHeader} navigate={go} />;
  if (pathOnly.startsWith("/account/offers/")) {
    const id = pathOnly.split("/")[3];
    if (UUID_RE.test(id)) return <CustomerOffers key={`${session?.userId ?? "guest"}:${id}`} header={accountHeader} navigate={go} offerId={id} />;
  }
  if (pathOnly === "/cart" || pathOnly === "/account/saved") return <CustomerCart header={pathOnly === "/cart" ? <Nav /> : accountHeader} navigate={go} savedOnly={pathOnly === "/account/saved"} />;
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
  if (pathOnly === "/account" || pathOnly === "/profile") return <CustomerAccount key={session?.userId ?? "guest"} header={accountHeader} navigate={go} />;
  if (pathOnly === "/account/notifications") return <CustomerNotifications key={session?.userId ?? "guest"} header={accountHeader} navigate={go} />;
  notFound();
}

export { go as customerGo };
