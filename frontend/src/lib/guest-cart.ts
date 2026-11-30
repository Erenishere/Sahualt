import type { CartItemInput } from "../types/cart";

export const GUEST_CART_KEY = "sahulat-guest-cart-v1";
export const CART_CHANGED_EVENT = "sahulat-cart-changed";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Browser data is untrusted; only listing identifiers and bounded quantities cross the API boundary.
export function parseGuestCart(raw: string | null): CartItemInput[] {
  try {
    const value: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(value)) return [];
    const items = new Map<string, CartItemInput>();
    for (const row of value) {
      if (!row || typeof row.listingId !== "string" || !uuid.test(row.listingId) ||
          !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 100) continue;
      const listingId = row.listingId.toLowerCase();
      if (items.size >= 20 && !items.has(listingId)) continue;
      items.set(listingId, { listingId, quantity: Math.max(items.get(listingId)?.quantity ?? 0, row.quantity) });
    }
    return [...items.values()];
  } catch { return []; }
}

export function setGuestItem(items: CartItemInput[], item: CartItemInput): CartItemInput[] {
  if (!uuid.test(item.listingId) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100)
    throw new Error("Choose a quantity between 1 and 100.");
  const listingId = item.listingId.toLowerCase();
  if (items.length >= 20 && !items.some(row => row.listingId === listingId)) throw new Error("Your cart supports up to 20 different variants.");
  return [...items.filter(row => row.listingId !== listingId), { listingId, quantity: item.quantity }];
}
