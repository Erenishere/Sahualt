import type {
  AccountProfile,
  CatalogCategory,
  CatalogSort,
  AuthSession,
  CheckoutDraft,
  CustomerAddress,
  OfferRecord,
  OrderRecord,
  PublicProductDetails,
  PublicProductPage,
  PublicProductSummary,
  FashionClipCatalogPage,
} from "@/types/marketplace";
import {
  backendAssetUrl,
  backendGet,
  backendPost,
  backendPostForm,
  backendPut,
  BackendRequestError,
} from "@/services/backend-client";

export function catalogImageUrl(productId: string, imageId: string): string {
  return backendAssetUrl(`/api/v1/catalog/products/${productId}/images/${imageId}`);
}

export function productImageUrl(product: { productId: string; primaryImageId: string | null }): string {
  return product.primaryImageId
    ? catalogImageUrl(product.productId, product.primaryImageId)
    : "/products/midnight-kurta.webp";
}

export type CatalogSearchPage = {
  searchId?: string | null;
  totalCount?: number | null;
  appliedSort?: CatalogSort | null;
  transcript?: string | null;
  modalities?: string[];
  language?: string;
  mode: string;
  query: string | null;
  items: PublicProductSummary[];
  nextAfter: string | null;
};

export function recordSearchClick(searchId: string, productId: string): void {
  void fetch(backendAssetUrl("/api/v1/catalog/search/click"), {
    method: "POST", credentials: "include", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ searchId, productId }),
  }).catch(() => {});
}

export async function getCatalogCategories(): Promise<CatalogCategory[]> {
  return backendGet<CatalogCategory[]>("/api/v1/catalog/categories");
}

export async function searchCatalog(params: {
  query?: string;
  category?: string;
  vendor?: string;
  after?: string;
  limit?: number;
  mode?: string;
  sort?: CatalogSort;
  minPrice?: number;
  maxPrice?: number;
  currency?: string;
  inStock?: boolean;
  voice?: boolean;
  attributes?: { key: string; value: string }[];
}): Promise<PublicProductPage | CatalogSearchPage> {
  const mode = params.mode ?? "text";
  if (params.sort && params.sort !== "relevance" && mode !== "text" && mode !== "keyword") {
    throw new BackendRequestError(400, "Sorting is unavailable for this search mode.");
  }
  const hasStructuredFilters = params.minPrice !== undefined || params.maxPrice !== undefined ||
    (params.attributes?.length ?? 0) > 0;
  if (mode !== "text" && mode !== "keyword" && !hasStructuredFilters) {
    const search = new URLSearchParams();
    if (params.query) search.set("q", params.query);
    search.set("mode", mode);
    if (params.category) search.set("category", params.category);
    if (params.vendor) search.set("vendor", params.vendor);
    if (params.after) search.set("after", params.after);
    if (params.voice) search.set("voice", "true");
    search.set("limit", String(params.limit ?? 24));
    return backendGet<CatalogSearchPage>(`/api/v1/catalog/search?${search}`);
  }
  const search = new URLSearchParams();
  if (params.query) search.set("query", params.query);
  if (params.category) search.set("category", params.category);
  if (params.vendor) search.set("vendor", params.vendor);
  if (params.after) search.set("after", params.after);
  if (params.minPrice !== undefined) search.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) search.set("maxPrice", String(params.maxPrice));
  if (params.currency) search.set("currency", params.currency);
  if (params.inStock) search.set("inStock", "true");
  if (params.voice) search.set("voice", "true");
  if (params.sort) search.set("sort", params.sort);
  for (const attribute of params.attributes ?? []) {
    search.append("attribute", attribute.key + ":" + attribute.value);
  }
  search.set("limit", String(params.limit ?? 24));
  const page = await backendGet<PublicProductPage>(`/api/v1/catalog/products?${search}`);
  if (params.sort && params.sort !== "relevance" && page.appliedSort !== params.sort) {
    throw new BackendRequestError(503, "Sorting is temporarily unavailable. Choose catalog order or retry.");
  }
  return page;
}

export type PublicStoreProfile = {
  vendorId: string; displayName: string; slug: string; description: string | null; allowCustomerOffers: boolean;
  details?: StorefrontDetails | null;
  averageRating?: number | null;
  reviewCount?: number;
  followerCount?: number;
};

export type StorefrontDetails = {
  city?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  policies?: string | null;
};

export type ReviewSort = "newest" | "highest" | "lowest";
export type ReviewScope = { productId: string } | { storeSlug: string };
export type PublicReviewPage = {
  averageRating: number | null;
  reviewCount: number;
  items: { reviewId: string; productId: string; productName: string; rating: number; body: string; createdAt: string }[];
  nextAfter: string | null;
};

export function getPublicReviews(scope: ReviewScope, options: {
  rating?: string; sort?: ReviewSort; after?: string; limit?: number;
} = {}): Promise<PublicReviewPage> {
  const collection = "productId" in scope
    ? `catalog/products/${encodeURIComponent(scope.productId)}`
    : `stores/${encodeURIComponent(scope.storeSlug)}`;
  const params = new URLSearchParams();
  if (options.rating) params.set("rating", options.rating);
  if (options.sort) params.set("sort", options.sort);
  if (options.after) params.set("after", options.after);
  if (options.limit) params.set("limit", String(options.limit));
  return backendGet<PublicReviewPage>(`/api/v1/${collection}/reviews${params.size ? `?${params}` : ""}`);
}

export function getReviewEligibility(productId: string): Promise<{ orderId: string | null }> {
  return backendGet(`/api/v1/catalog/products/${encodeURIComponent(productId)}/review-eligibility`);
}

export async function getStore(slug: string): Promise<PublicStoreProfile | null> {
  try { return await backendGet<PublicStoreProfile>(`/api/v1/stores/${encodeURIComponent(slug)}`); }
  catch (error) {
    if (error instanceof BackendRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function searchCatalogImage(file: File, limit = 24): Promise<CatalogSearchPage> {
  const form = new FormData();
  form.append("image", file);
  return backendPostForm<CatalogSearchPage>(`/api/v1/catalog/search/image?limit=${limit}`, form);
}

export async function searchFashionClipCatalogText(params: {
  query: string;
  category?: string;
  vendor?: string;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  attributes?: { key: string; value: string }[];
  limit?: number;
}): Promise<FashionClipCatalogPage> {
  return backendPost<FashionClipCatalogPage>(
    "/api/v1/catalog/search/experimental/fashionclip/text",
    {
      query: params.query,
      category: params.category ?? null,
      vendor: params.vendor ?? null,
      limit: params.limit ?? 24,
      minimumPrice: params.minPrice ?? null,
      maximumPrice: params.maxPrice ?? null,
      currency: "PKR",
      attributes: (params.attributes ?? []).map((item) => `${item.key}:${item.value}`),
    },
  );
}

export async function searchFashionClipCatalogImage(file: File, params: {
  category?: string;
  vendor?: string;
  minPrice?: number;
  maxPrice?: number;
  attributes?: { key: string; value: string }[];
  limit?: number;
} = {}): Promise<FashionClipCatalogPage> {
  const form = new FormData();
  form.append("image", file);
  if (params.category) form.append("category", params.category);
  if (params.vendor) form.append("vendor", params.vendor);
  if (params.minPrice !== undefined) form.append("minimumPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) form.append("maximumPrice", String(params.maxPrice));
  form.append("currency", "PKR");
  form.append("limit", String(params.limit ?? 24));
  for (const attribute of params.attributes ?? []) {
    form.append("attribute", `${attribute.key}:${attribute.value}`);
  }
  return backendPostForm<FashionClipCatalogPage>(
    "/api/v1/catalog/search/experimental/fashionclip/image", form,
  );
}

export type MultimodalSearchOptions = {
  category?: string;
  vendor?: string;
  minPrice?: number;
  maxPrice?: number;
  attributes?: { key: string; value: string }[];
  limit?: number;
};

export async function searchFashionClipCatalogMultimodal(params: MultimodalSearchOptions & {
  query?: string;
  image?: File;
  recordingProvenance?: File;
  language: "en" | "ur" | "sd" | "ps";
}): Promise<FashionClipCatalogPage> {
  const form = new FormData();
  if (params.query) form.append("query", params.query);
  if (params.image) form.append("image", params.image);
  // The API keeps the legacy audio field for provenance; query is already reviewed text.
  if (params.recordingProvenance) form.append("audio", params.recordingProvenance);
  form.append("language", params.language);
  if (params.category) form.append("category", params.category);
  if (params.vendor) form.append("vendor", params.vendor);
  if (params.minPrice !== undefined) form.append("minimumPrice", String(params.minPrice));
  if (params.maxPrice !== undefined) form.append("maximumPrice", String(params.maxPrice));
  form.append("currency", "PKR");
  form.append("limit", String(params.limit ?? 24));
  for (const attribute of params.attributes ?? []) form.append("attribute", `${attribute.key}:${attribute.value}`);
  return backendPostForm<FashionClipCatalogPage>(
    "/api/v1/catalog/search/experimental/fashionclip/multimodal", form,
  );
}

export class VoiceEndpointUnavailableError extends Error {}

export async function transcribeRecording(file: File, language: "en" | "ur" | "sd" | "ps"): Promise<{ text: string; language: string }> {
  const form = new FormData();
  form.append("audio", file);
  form.append("language", language);
  try {
    return await backendPostForm("/api/v1/catalog/search/transcribe", form);
  } catch (error) {
    if (error instanceof BackendRequestError && error.status === 404) {
      throw new VoiceEndpointUnavailableError("Voice transcription is unavailable because the running API is out of date. Update the API and try again, or type your search.");
    }
    throw error;
  }
}

export async function getProduct(productId: string, listingId?: string): Promise<PublicProductDetails | null> {
  try {
    const query = listingId ? `?listingId=${encodeURIComponent(listingId)}` : "";
    return await backendGet<PublicProductDetails>(`/api/v1/catalog/products/${productId}${query}`);
  } catch (error) {
    if (error instanceof BackendRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function fetchSession(): Promise<AuthSession | null> {
  try {
    return await backendGet<AuthSession>("/api/v1/auth/me");
  } catch (error) {
    if (error instanceof BackendRequestError && error.status === 401) return null;
    throw error;
  }
}

export async function login(email: string, password: string): Promise<void> {
  await backendPost("/api/v1/auth/login", { email, password });
}

export async function logout(): Promise<void> {
  await backendPost("/api/v1/auth/logout");
}

export async function registerCustomer(body: {
  email: string;
  password: string;
  displayName: string;
  phone?: string;
}): Promise<void> {
  await backendPost("/api/v1/auth/customer-registrations", body);
}

export async function getProfile(): Promise<AccountProfile> {
  return backendGet<AccountProfile>("/api/v1/account/profile");
}

export async function updateProfile(displayName: string, phone: string | null): Promise<void> {
  await backendPut("/api/v1/account/profile", { displayName, phone });
}

export async function saveCustomerAddress(body: {
  addressId?: string | null;
  label: string;
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  province?: string | null;
  postalCode?: string | null;
  isDefault: boolean;
  expectedUpdatedAt?: string | null;
}): Promise<CustomerAddress> {
  const payload = {
    label: body.label.trim(),
    recipientName: body.recipientName.trim(),
    phone: body.phone.trim(),
    addressLine1: body.addressLine1.trim(),
    addressLine2: body.addressLine2?.trim() || null,
    city: body.city.trim(),
    province: body.province?.trim() || null,
    postalCode: body.postalCode?.trim() || null,
    isDefault: body.isDefault,
    expectedUpdatedAt: body.expectedUpdatedAt,
  };
  if (body.addressId) {
    return backendPut<CustomerAddress>(`/api/v1/account/addresses/${body.addressId}`, payload);
  }
  return backendPost<CustomerAddress>("/api/v1/account/addresses", payload);
}

export async function listOffers(status?: string, before?: string): Promise<OfferRecord[]> {
  const query = new URLSearchParams({ limit: "20" });
  if (status) query.set("status",status);
  if (before) query.set("before",before);
  return backendGet<OfferRecord[]>(`/api/v1/offers?${query}`);
}

export async function getOffer(offerId: string): Promise<OfferRecord | null> {
  try {
    return await backendGet<OfferRecord>(`/api/v1/offers/${offerId}`);
  } catch (error) {
    if (error instanceof BackendRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function createOffer(listingId: string, offeredPrice: number, message?: string, idempotencyKey?: string): Promise<OfferRecord> {
  return backendPost<OfferRecord>("/api/v1/offers", {
    listingId,
    offeredPrice,
    idempotencyKey,
    message: message?.trim() || undefined,
  });
}

export async function counterOffer(offer: OfferRecord, amount: number): Promise<void> {
  await backendPost(`/api/v1/offers/${offer.offerId}/counter`, { amount, expectedUpdatedAt: offer.updatedAt });
}

export async function withdrawOffer(offerId: string): Promise<void> {
  await backendPost(`/api/v1/offers/${offerId}/withdraw`);
}

export async function acceptCounterOffer(offerId: string, expectedUpdatedAt?: string): Promise<void> {
  await backendPost(`/api/v1/offers/${offerId}/accept-counter`, { expectedUpdatedAt });
}

export async function listOrders(status?: string, before?: string): Promise<OrderRecord[]> {
  const query = new URLSearchParams({ limit: "20" });
  if (status) query.set("status", status);
  if (before) query.set("before", before);
  return backendGet<OrderRecord[]>(`/api/v1/orders?${query}`);
}

export const submitOrderReview = (orderId: string, itemId: string, rating: number, body: string) =>
  backendPost<void>(`/api/v1/orders/${orderId}/items/${itemId}/review`, { rating, body });

export async function getOrder(orderId: string): Promise<OrderRecord | null> {
  try {
    return await backendGet<OrderRecord>(`/api/v1/orders/${orderId}`);
  } catch (error) {
    if (error instanceof BackendRequestError && error.status === 404) return null;
    throw error;
  }
}

export async function cancelOrder(orderId: string): Promise<void> {
  await backendPost(`/api/v1/orders/${orderId}/cancel`);
}

export async function placeOrder(
  draft: CheckoutDraft,
  delivery: {
    name: string;
    phone: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    province?: string;
    postalCode?: string;
  },
  idempotencyKey: string,
): Promise<OrderRecord> {
  return backendPost<OrderRecord>("/api/v1/orders", {
    idempotencyKey,
    items: [{ listingId: draft.listingId, quantity: draft.quantity }],
    acceptedOfferId: draft.acceptedOfferId ?? null,
    paymentMethod: "cash_on_delivery",
    delivery: {
      name: delivery.name,
      phone: delivery.phone,
      addressLine1: delivery.addressLine1,
      addressLine2: delivery.addressLine2 ?? null,
      city: delivery.city,
      province: delivery.province ?? null,
      postalCode: delivery.postalCode ?? null,
    },
  });
}

export const CHECKOUT_STORAGE_KEY = "sahulat-checkout-draft";
export const CHECKOUT_IDEMPOTENCY_KEY = "sahulat-checkout-idempotency";

export function readCheckoutDraft(): CheckoutDraft | null {
  try {
    return JSON.parse(sessionStorage.getItem(CHECKOUT_STORAGE_KEY) || "null") as CheckoutDraft | null;
  } catch {
    return null;
  }
}

export function saveCheckoutDraft(draft: CheckoutDraft): void {
  sessionStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(draft));
  window.dispatchEvent(new Event("sahulat-cart-changed"));
}

export function clearCheckoutDraft(): void {
  sessionStorage.removeItem(CHECKOUT_STORAGE_KEY);
  sessionStorage.removeItem(CHECKOUT_IDEMPOTENCY_KEY);
}

export function formatMoney(amount: number, currency = "PKR"): string {
  return `${currency} ${amount.toLocaleString("en-PK")}`;
}

export function formatOfferStatus(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function formatOrderStatus(status: string): string {
  const map: Record<string, string> = {
    placed: "Placed",
    confirmed: "Confirmed",
    processing: "Processing",
    shipped: "Shipped",
    completed: "Delivered",
    cancelled: "Cancelled",
  };
  return map[status] ?? status;
}
