import type { DeliveryDetails } from "./marketplace";

export type CartItemInput = { listingId: string; quantity: number; acceptedOfferId?: string; useListedPrice?: boolean };
export type CartLine = {
  listingId: string; productId: string; vendorId: string; productName: string; vendorName: string; vendorSlug: string;
  variantLabel: string | null; imageId: string | null; quantity: number; unitPrice: number | null;
  lineTotal: number | null; availableStock: number | null; blockedReason: string | null; acceptedOfferId: string | null;
};
export type CartPricing = {
  subtotal: number; discountTotal: number; deliveryTotal: number; total: number; baseDeliveryFee: number;
  freeDeliveryThreshold: number | null; promotionCode: string | null; fingerprint: string;
};
export type CartGroup = {
  vendorId: string; vendorName: string; vendorSlug: string; currency: string; lines: CartLine[];
  pricing: CartPricing | null; pricingError: string | null; acceptedOfferId: string | null; promotionCode: string | null;
};
export type SavedCartProduct = {
  productId: string; productName: string; vendorId: string; vendorName: string; vendorSlug: string;
  imageId: string | null; startingPrice: number | null; available: boolean;
};
export type CustomerCart = { revision: number; groups: CartGroup[]; savedItems: SavedCartProduct[] };
export type CartCheckout = { vendorId: string; idempotencyKey: string; expectedQuote: string; delivery: DeliveryDetails };
