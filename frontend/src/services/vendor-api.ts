import type { VendorOfferRules } from "@/types/marketplace";
import { backendGet, backendPost, backendPut, BackendRequestError } from "@/services/backend-client";
import type { OfferRecord, OrderRecord } from "@/types/marketplace";
import type { StorefrontDetails } from "@/services/marketplace-api";

export type VendorCommerceSummary = {
  pendingOffers: number;
  openOrders: number;
  lowStockListings: number;
  unknownStockListings: number;
};

export type VendorAnalytics = {
  periodDays: number;
  ordersPlaced: number;
  ordersCompleted: number;
  revenue: { currency: string; amount: number }[];
  averageOrderValue: { currency: string; amount: number }[];
  offersReceived: number;
  offersAccepted: number;
  offersConverted: number;
  topProducts: {
    productId: string;
    name: string;
    currency: string;
    quantity: number;
    revenue: number;
  }[];
};

export type VendorStoreProfile = {
  vendorId: string;
  displayName: string;
  slug: string;
  description: string | null;
  allowCustomerOffers: boolean;
  details?: StorefrontDetails | null;
};

export async function vendorSummary(vendorId: string): Promise<VendorCommerceSummary> {
  return backendGet(`/api/v1/vendors/${vendorId}/commerce/summary`);
}

export async function vendorAnalytics(vendorId: string, periodDays = 30): Promise<VendorAnalytics> {
  return backendGet(`/api/v1/vendors/${vendorId}/commerce/analytics?periodDays=${periodDays}`);
}

export async function vendorOffers(vendorId: string, status?: string, before?: string): Promise<OfferRecord[]> {
  const q = new URLSearchParams({limit:"20"});
  if(status) q.set("status",status);
  if(before) q.set("before",before);
  return backendGet(`/api/v1/vendors/${vendorId}/commerce/offers?${q}`);
}

export async function vendorDecideOffer(
  vendorId: string,
  offerId: string,
  action: "accept" | "counter" | "reject",
  counterPrice?: number,
  expectedUpdatedAt?: string,
): Promise<void> {
  await backendPut(`/api/v1/vendors/${vendorId}/commerce/offers/${offerId}/decision`, {
    action,
    counterPrice: counterPrice ?? null,
    expectedUpdatedAt,
  });
}

export async function vendorOrders(vendorId: string, status?: string): Promise<OrderRecord[]> {
  const q = status ? `?status=${encodeURIComponent(status)}` : "";
  return backendGet(`/api/v1/vendors/${vendorId}/commerce/orders${q}`);
}

export const vendorSaveShipment = (vendorId: string, order: OrderRecord, courier: string, trackingNumber: string) =>
  backendPut<void>(`/api/v1/vendors/${vendorId}/commerce/orders/${order.orderId}/shipment`, { courier, trackingNumber, expectedUpdatedAt: order.shipment?.updatedAt ?? null });
export const vendorCollectCod = (vendorId: string, orderId: string, idempotencyKey: string) =>
  backendPost<void>(`/api/v1/vendors/${vendorId}/commerce/orders/${orderId}/cod-collection`, { idempotencyKey });

export async function vendorTransitionOrder(
  vendorId: string,
  orderId: string,
  status: string,
): Promise<void> {
  await backendPut(`/api/v1/vendors/${vendorId}/commerce/orders/${orderId}/status`, { status });
}

export async function vendorSettings(vendorId: string): Promise<VendorStoreProfile> {
  return backendGet(`/api/v1/vendors/${vendorId}/settings`);
}

export async function updateVendorSettings(
  vendorId: string,
  body: { displayName: string; description?: string | null; allowCustomerOffers: boolean; details?: StorefrontDetails },
): Promise<void> {
  await backendPut(`/api/v1/vendors/${vendorId}/settings`, body);
}

export function vendorError(error: unknown): string {
  return error instanceof BackendRequestError ? error.message : "Request failed.";
}

export type VendorStoreSetup = {
  hasProfile: boolean; products: number; publishedProducts: number; eligibleListings: number;
  indexedImages: number; failedImages: number; observedAt: string;
};
export async function vendorStoreSetup(vendorId: string): Promise<VendorStoreSetup> {
  return backendGet(`/api/v1/vendors/${vendorId}/setup`);
}

export function vendorOfferRules(vendorId: string): Promise<VendorOfferRules> {
  return backendGet(`/api/v1/vendors/${vendorId}/commerce/offer-rules`);
}
export async function saveVendorOfferRules(vendorId: string, expectedVersion: number, floorPrice: number | null, autoAcceptPrice: number | null): Promise<void> {
  await backendPut(`/api/v1/vendors/${vendorId}/commerce/offer-rules`, {expectedVersion,floorPrice,autoAcceptPrice});
}
