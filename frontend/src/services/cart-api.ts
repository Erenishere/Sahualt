import { backendDelete, backendGet, backendPost, backendPut } from "./backend-client";
import type { CartCheckout, CartItemInput, CustomerCart } from "@/types/cart";
import type { OrderRecord } from "@/types/marketplace";

const root = "/api/v1/cart";
export const getCart = () => backendGet<CustomerCart>(root);
export const previewCart = (items: CartItemInput[]) => items.length
  ? backendPost<CustomerCart>(`${root}/preview`, { items })
  : Promise.resolve<CustomerCart>({ revision: 0, groups: [], savedItems: [] });
export const mergeCart = (items: CartItemInput[]) => backendPost<void>(`${root}/merge`, { items });
export const setCartItem = (expectedRevision: number, item: CartItemInput) => backendPut<void>(`${root}/items/${item.listingId}`, { expectedRevision, item });
export const removeCartItem = (revision: number, listingId: string) => backendDelete(`${root}/items/${listingId}?revision=${revision}`);
export const saveCartItem = (revision: number, listingId: string) => backendPost<void>(`${root}/items/${listingId}/save?revision=${revision}`);
export const removeSavedItem = (revision: number, productId: string) => backendDelete(`${root}/saved/${productId}?revision=${revision}`);
export const setCartPromotion = (expectedRevision: number, vendorId: string, code: string | null) => backendPut<void>(`${root}/vendors/${vendorId}/promotion`, { expectedRevision, code });
export const checkoutCart = (request: CartCheckout) => backendPost<OrderRecord>(`${root}/checkout`, request);
