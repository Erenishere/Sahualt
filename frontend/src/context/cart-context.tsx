"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useSession } from "./session-context";
import type { CartItemInput, CustomerCart } from "@/types/cart";
import * as api from "@/services/cart-api";
import { clearCheckoutDraft, readCheckoutDraft } from "@/services/marketplace-api";
import { CART_CHANGED_EVENT, GUEST_CART_KEY, parseGuestCart, setGuestItem } from "@/lib/guest-cart";

type CartContextValue = {
  cart: CustomerCart | null; loading: boolean; busy: boolean; error: string;
  refresh: () => Promise<void>; discardGuest: () => Promise<void>; setItem: (item: CartItemInput) => Promise<void>;
  remove: (listingId: string) => Promise<void>; save: (listingId: string) => Promise<void>;
  removeSaved: (productId: string) => Promise<void>; promotion: (vendorId: string, code: string | null) => Promise<void>;
  merge: (items: CartItemInput[]) => Promise<void>;
};
const CartContext = createContext<CartContextValue | null>(null);
const message = (error: unknown) => error instanceof Error ? error.message : "Your cart could not be loaded. Try again.";

export function CartProvider({ children }: { children: ReactNode }) {
  const { session, loading: sessionLoading } = useSession();
  const owner = sessionLoading ? "loading" : session?.roles.includes("customer") ? session.userId : session ? "restricted" : "guest";
  const activeOwner = useRef(owner);
  activeOwner.current = owner;
  const [snapshot, setSnapshot] = useState<{ owner: string; cart: CustomerCart } | null>(null);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const version = useRef(0);
  const cart = snapshot?.owner === owner ? snapshot.cart : null;

  const refresh = useCallback(async () => {
    if (activeOwner.current !== owner) return;
    const current = ++version.current;
    if (owner === "loading" || owner === "restricted") { setPending(false); return; }
    setPending(true); setError("");
    try {
      const guest = parseGuestCart(localStorage.getItem(GUEST_CART_KEY));
      const legacy = readCheckoutDraft();
      let next: CustomerCart;
      if (owner === "guest") {
        const items = legacy && !legacy.acceptedOfferId ? setGuestItem(guest, legacy) : guest;
        if (legacy && !legacy.acceptedOfferId) {
          localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items)); clearCheckoutDraft();
        }
        next = await api.previewCart(items);
      } else {
        const items = legacy ? [...guest.filter(row => row.listingId !== legacy.listingId), {
          listingId: legacy.listingId, quantity: Math.max(legacy.quantity, guest.find(row => row.listingId === legacy.listingId)?.quantity ?? 1),
          acceptedOfferId: legacy.acceptedOfferId,
        }] : guest;
        if (items.length) {
          await api.mergeCart(items);
          if (current !== version.current || activeOwner.current !== owner) return;
          // Clear only the exact acknowledged snapshot; another tab may have added a guest item meanwhile.
          if (JSON.stringify(parseGuestCart(localStorage.getItem(GUEST_CART_KEY))) === JSON.stringify(guest)) localStorage.removeItem(GUEST_CART_KEY);
          if (legacy && readCheckoutDraft()?.listingId === legacy.listingId) clearCheckoutDraft();
        }
        next = await api.getCart();
      }
      if (current === version.current && activeOwner.current === owner) setSnapshot({ owner, cart: next });
    } catch (reason) { if (current === version.current) setError(message(reason)); }
    finally { if (current === version.current) setPending(false); }
  }, [owner]);

  useEffect(() => {
    void refresh();
    const cancel = () => { version.current++; };
    const changed = () => { void refresh(); };
    const storage = (event: StorageEvent) => { if (event.key === GUEST_CART_KEY) changed(); };
    window.addEventListener(CART_CHANGED_EVENT, changed);
    window.addEventListener("storage", storage);
    return () => { cancel(); window.removeEventListener(CART_CHANGED_EVENT, changed); window.removeEventListener("storage", storage); };
  }, [refresh]);

  async function mutate(action: () => Promise<void>) {
    if (writing.current || pending || owner === "loading") throw new Error("Your cart is updating. Try again in a moment.");
    if (owner === "restricted") throw new Error("A customer account is required to use the cart.");
    writing.current = true; setBusy(true);
    try { await action(); await refresh(); }
    catch (reason) { await refresh(); throw reason; }
    finally { writing.current = false; setBusy(false); }
  }
  function revision() {
    if (!cart) throw new Error(error || "Refresh your cart before making changes.");
    return cart.revision;
  }
  const value: CartContextValue = {
    cart, loading: sessionLoading || pending || (!cart && !error && owner !== "restricted"), busy, error, refresh,
    merge: items => mutate(async () => {
      if (owner === "guest") throw new Error("Sign in before adding order items to your cart.");
      await api.mergeCart(items);
    }),
    discardGuest: async () => { localStorage.removeItem(GUEST_CART_KEY); clearCheckoutDraft(); await refresh(); },
    setItem: item => mutate(async () => {
      if (owner !== "guest") { await api.setCartItem(revision(), item); return; }
      const items = setGuestItem(parseGuestCart(localStorage.getItem(GUEST_CART_KEY)), item);
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(items));
    }),
    remove: listingId => mutate(async () => {
      if (owner !== "guest") { await api.removeCartItem(revision(), listingId); return; }
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(parseGuestCart(localStorage.getItem(GUEST_CART_KEY)).filter(row => row.listingId !== listingId)));
    }),
    save: listingId => mutate(async () => {
      if (owner === "guest") throw new Error("Sign in to save items to your account.");
      await api.saveCartItem(revision(), listingId);
    }),
    removeSaved: productId => mutate(() => api.removeSavedItem(revision(), productId)),
    promotion: (vendorId, code) => mutate(() => api.setCartPromotion(revision(), vendorId, code)),
  };
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used within CartProvider");
  return value;
}
