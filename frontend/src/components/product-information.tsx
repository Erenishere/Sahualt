"use client";
import { useRef, useState } from "react";
import { selectedSpecifications } from "@/lib/product-presentation";
import { PublicReviews } from "@/components/public-reviews";
import type { PublicListing, PublicProductDetails } from "@/types/marketplace";

const tabs = ["Description", "Specifications", "Vendor Details", "Reviews"];

export function ProductInformation({ product, listing, chosen, navigate }: {
  product: PublicProductDetails; listing: PublicListing; chosen: boolean; navigate: (path: string) => void;
}) {
  const [selected, setSelected] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const specifications = selectedSpecifications(product.specifications ?? [], chosen ? listing.variantId : undefined);
  return <section className="product-information" aria-label="About this product">
    <div className="product-information-tabs" role="tablist" aria-label="Product information">
      {tabs.map((label, index) => <button key={label} type="button" role="tab" id={`product-tab-${index}`}
        ref={element => { buttons.current[index] = element; }} aria-selected={selected === index}
        aria-controls={`product-panel-${index}`} tabIndex={selected === index ? 0 : -1}
        onClick={() => setSelected(index)} onKeyDown={event => {
          const next = event.key === "ArrowRight" ? (index + 1) % tabs.length
            : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length
              : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
          if (next < 0) return;
          event.preventDefault(); setSelected(next); buttons.current[next]?.focus();
        }}>{label}</button>)}
    </div>
    {tabs.map((label, index) => <div key={label} role="tabpanel" id={`product-panel-${index}`}
      aria-labelledby={`product-tab-${index}`} hidden={selected !== index} tabIndex={0}>
      {index === 0 && <><h2>Description</h2><p className="product-description">{product.description || "The vendor has not provided a description."}</p></>}
      {index === 1 && <>
        <h2>Specifications</h2>
        <table className="product-specifications"><tbody>
          <tr><th scope="row">Product ID</th><td>{product.productId}</td></tr>
          {product.category && <tr><th scope="row">Category</th><td>{product.category}</td></tr>}
          {chosen && listing.sku && <tr><th scope="row">SKU</th><td>{listing.sku}</td></tr>}
          {specifications.map(item => <tr key={item.key}><th scope="row">{item.name}</th><td>{item.value}</td></tr>)}
          {chosen && listing.color && !specifications.some(item => item.key === "color") && <tr><th scope="row">Colour</th><td>{listing.color}</td></tr>}
          {chosen && listing.size && !specifications.some(item => item.key === "size") && <tr><th scope="row">Size</th><td>{listing.size}</td></tr>}
        </tbody></table>
        {!chosen && product.listings.length > 0 && <p className="variant-hint">Select a variant to see its specifications.</p>}
        {!specifications.length && <p className="muted">Additional product specifications have not been provided.</p>}
      </>}
      {index === 2 && <>
        <h2>{product.vendorName}</h2>
        <p className="product-description">{product.vendorDescription || "This store has not provided an introduction."}</p>
        <button className="checkout-back" type="button" onClick={() => navigate(`/shop/${encodeURIComponent(product.vendorSlug)}`)}>Visit store</button>
      </>}
      {index === 3 && <>
        <h2>Customer reviews</h2>
        {selected === index && <PublicReviews scope={{ productId: product.productId }} />}
        <a className="checkout-back" href={`/products/${product.productId}/reviews`}>View all reviews</a>
      </>}
    </div>)}
  </section>;
}
