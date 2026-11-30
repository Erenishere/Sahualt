"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { catalogImageUrl } from "@/services/marketplace-api";
import { productImageIds } from "@/lib/product-presentation";
import { containDialogTab } from "@/lib/dialog-focus";
import type { PublicProductDetails } from "@/types/marketplace";

export function ProductGallery({ product }: { product: PublicProductDetails }) {
  const images = productImageIds(product);
  const [selected, setSelected] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const thumbnails = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.min(selected, Math.max(0, images.length - 1));
  const imageId = images[current];
  const broken = !imageId || failed.includes(imageId);
  const photoLabel = `${product.name}, photo ${current + 1} of ${images.length}`;

  useEffect(() => {
    const element = dialog.current;
    if (zoom && element && !element.open) element.showModal();
    if (!zoom && element?.open) element.close();
  }, [zoom]);
  useEffect(() => {
    const element = dialog.current;
    return () => { if (element?.open) element.close(); };
  }, []);

  function move(delta: number) {
    setSelected(index => (index + delta + images.length) % images.length);
  }
  function handleArrow(event: KeyboardEvent, focusThumbnail: boolean) {
    let next: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (current + 1) % images.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (current - 1 + images.length) % images.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = images.length - 1;
    else return;
    event.preventDefault();
    setSelected(next);
    if (focusThumbnail) thumbnails.current[next]?.focus();
  }
  const unavailable = <span className="catalog-image-unavailable" role="img" aria-label="Product image unavailable">Image unavailable</span>;

  return <section className="gallery product-photo-gallery" aria-label="Product photos">
    <div className="product-photo-stage">
      <button className="product-photo-open" type="button" disabled={broken}
        aria-label={`Enlarge product photo ${current + 1}`} onClick={() => setZoom(true)}>
        {broken ? unavailable : <img src={catalogImageUrl(product.productId, imageId)} alt={photoLabel}
          onError={() => setFailed(previous => [...new Set([...previous, imageId])])} />}
        {!broken && <span className="product-photo-zoom-hint" aria-hidden="true">Zoom ↗</span>}
      </button>
      {images.length > 0 && <p className="product-photo-count" aria-live="polite">Photo {current + 1} of {images.length}</p>}
    </div>
    {images.length > 1 && <div className="product-photo-thumbnails" aria-label="Choose a product photo">
      {images.map((id, index) => <button key={id} type="button" ref={element => { thumbnails.current[index] = element; }}
        aria-label={`View photo ${index + 1} of ${images.length}`} aria-pressed={index === current}
        onClick={() => setSelected(index)} onKeyDown={event => handleArrow(event, true)}>
        <img src={catalogImageUrl(product.productId, id)} alt="" loading="lazy" />
      </button>)}
    </div>}
    <dialog ref={dialog} className="product-zoom-dialog" aria-label={`Photos of ${product.name}`}
      onCancel={() => setZoom(false)} onClose={() => setZoom(false)} onKeyDown={event => { containDialogTab(event); handleArrow(event, false); }}>
      <div className="product-zoom-toolbar">
        <span aria-live="polite">Photo {current + 1} of {images.length}</span>
        <button type="button" autoFocus onClick={() => setZoom(false)} aria-label="Close enlarged photo">Close ×</button>
      </div>
      <div className="product-zoom-image">
        {broken ? unavailable : <img src={catalogImageUrl(product.productId, imageId)} alt={`Enlarged ${photoLabel}`}
          onError={() => setFailed(previous => [...new Set([...previous, imageId])])} />}
      </div>
      {images.length > 1 && <div className="product-zoom-navigation">
        <button type="button" onClick={() => move(-1)}>Previous photo</button>
        <button type="button" onClick={() => move(1)}>Next photo</button>
      </div>}
    </dialog>
  </section>;
}
