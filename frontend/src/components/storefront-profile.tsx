"use client";

import { useState, type ReactNode } from "react";
import { ReviewRating } from "@/components/public-reviews";
import type { PublicStoreProfile } from "@/services/marketplace-api";

function StoreImage({ src, className }: { src: string; className: string }) {
  const [failed, setFailed] = useState(false);
  // Store owners supply public HTTPS URLs. Load them in the browser without proxying through the server.
  // eslint-disable-next-line @next/next/no-img-element
  return failed ? null : <img className={className} src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

function publicImageUrl(value?: string | null) {
  const url = value?.trim();
  if (!url?.startsWith("https://") || /[\s\\]/.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password || !parsed.hostname.includes(".") ? null : url;
  } catch { return null; }
}

export function StorefrontHeader({ store, children, preview = false }: {
  store: Pick<PublicStoreProfile, "displayName" | "description" | "allowCustomerOffers" | "details" | "averageRating" | "reviewCount">;
  children?: ReactNode; preview?: boolean;
}) {
  const Heading = preview ? "h2" : "h1";
  const banner = publicImageUrl(store.details?.bannerUrl);
  const logo = publicImageUrl(store.details?.logoUrl);
  return <>
    {banner && <StoreImage key={banner} src={banner} className="storefront-banner" />}
    <section className="store">
      <div className="store-monogram" aria-hidden="true">
        {store.displayName.slice(0, 1).toUpperCase()}
        {logo && <StoreImage key={logo} src={logo} className="storefront-logo" />}
      </div>
      <div>
        <Heading>{store.displayName}</Heading>
        {store.details?.city && <p>{store.details.city}</p>}
        {store.description && <p>{store.description}</p>}
        {store.reviewCount !== undefined && <p><ReviewRating average={store.averageRating ?? null} count={store.reviewCount} /></p>}
        <p>{store.allowCustomerOffers ? "Customer offers accepted on eligible listings." : "Shop at the listed prices."}</p>
        {children}
      </div>
    </section>
  </>;
}

export function StorefrontAbout({ store }: { store: Pick<PublicStoreProfile, "description" | "details"> }) {
  return <section className="panel storefront-about" aria-label="About this store">
    <h2>About this store</h2>
    <p>{store.description || "This store has not provided an introduction."}</p>
    {store.details?.policies && <><h3>Store policies</h3><p>{store.details.policies}</p></>}
  </section>;
}
