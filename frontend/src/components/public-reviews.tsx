"use client";

import { useEffect, useState } from "react";
import { getPublicReviews, type PublicReviewPage, type ReviewScope, type ReviewSort } from "@/services/marketplace-api";

export function ReviewRating({ average, count }: { average: number | null; count: number }) {
  return <span>{average === null ? "No reviews yet" : `${average.toFixed(1)} out of 5 · ${count} ${count === 1 ? "review" : "reviews"}`}</span>;
}

export function ProductReviewRating({ productId }: { productId: string }) {
  const [rating, setRating] = useState<Pick<PublicReviewPage, "averageRating" | "reviewCount"> | null>(null);
  useEffect(() => {
    let active = true;
    getPublicReviews({ productId }, { limit: 1 })
      .then(page => { if (active && page.reviewCount > 0) setRating(page); })
      .catch(() => { /* Product details remain usable while review data is unavailable. */ });
    return () => { active = false; };
  }, [productId]);
  return rating && <p><a href={`/products/${productId}/reviews`}>
    <ReviewRating average={rating.averageRating} count={rating.reviewCount} />
  </a></p>;
}

export function PublicReviews({ scope }: { scope: ReviewScope }) {
  const productId = "productId" in scope ? scope.productId : null;
  const storeSlug = "storeSlug" in scope ? scope.storeSlug : null;
  const [rating, setRating] = useState("");
  const [sort, setSort] = useState<ReviewSort>("newest");
  const [after, setAfter] = useState<string | null>(null);
  const [page, setPage] = useState<PublicReviewPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const subject = productId ? { productId } : { storeSlug: storeSlug! };
    setLoading(true);
    setError("");
    getPublicReviews(subject, { rating, sort, after: after ?? undefined })
      .then(result => {
        if (active) setPage(previous => after && previous ? {
          ...result, items: [...previous.items, ...result.items],
        } : result);
      })
      .catch(() => { if (active) setError("Reviews could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [productId, storeSlug, rating, sort, after, retry]);

  function changeFilters() {
    setAfter(null);
    setPage(null);
    setLoading(true);
    setError("");
  }

  return <section aria-label="Public reviews" className="public-reviews">
    {page && <p><ReviewRating average={page.averageRating} count={page.reviewCount} /></p>}
    <div className="public-review-filters">
      <label className="field">Rating<select aria-label="Rating" value={rating} onChange={event => { changeFilters(); setRating(event.target.value); }}>
        <option value="">All ratings</option>
        {[5, 4, 3, 2, 1].map(value => <option key={value} value={value}>{value} {value === 1 ? "star" : "stars"}</option>)}
      </select></label>
      <label className="field">Sort reviews<select aria-label="Sort reviews" value={sort} onChange={event => { changeFilters(); setSort(event.target.value as ReviewSort); }}>
        <option value="newest">Newest</option><option value="highest">Highest rated</option><option value="lowest">Lowest rated</option>
      </select></label>
    </div>
    {loading && <p role="status">Loading reviews…</p>}
    {error && <div role="alert" className="error-state"><p>{error}</p><button type="button" onClick={() => setRetry(value => value + 1)}>Retry reviews</button></div>}
    {page?.items.length === 0 && !loading && !error && page.reviewCount > 0 && <p>No reviews match this rating.</p>}
    {page && page.items.length > 0 && <ul className="public-review-list">
      {page.items.map(review => <li key={review.reviewId}>
        {"storeSlug" in scope && <a href={`/product/${review.productId}`}>{review.productName}</a>}
        <p><strong>{review.rating} out of 5</strong> · Verified purchase</p>
        <time dateTime={review.createdAt}>{new Intl.DateTimeFormat("en-PK", { dateStyle: "medium" }).format(new Date(review.createdAt))}</time>
        {review.body && <p className="public-review-body">{review.body}</p>}
      </li>)}
    </ul>}
    {page?.nextAfter && !error && <button type="button" className="checkout-back" disabled={loading} onClick={() => setAfter(page.nextAfter)}>Load more reviews</button>}
  </section>;
}
