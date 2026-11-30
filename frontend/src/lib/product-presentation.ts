import type { PublicListing, PublicProductDetails, PublicProductSpecification } from "@/types/marketplace";

// Matches the existing order API's maximum quantity per line.
export const MAX_ORDER_LINE_QUANTITY = 100;

export function listingAvailability(listing: PublicListing): { buyable: boolean; maximum: number; label: string; tone: "in" | "out" | "unknown" } {
  const stock = listing.availableStock;
  if (listing.availability !== "in_stock") return { buyable: false, maximum: 0, label: "Currently unavailable for purchase", tone: "out" };
  if (stock === null || !Number.isSafeInteger(stock)) return { buyable: false, maximum: 0, label: "Stock not confirmed — unavailable for checkout", tone: "unknown" };
  if (stock <= 0) return { buyable: false, maximum: 0, label: "Out of stock", tone: "out" };
  if (!Number.isFinite(listing.price) || listing.price <= 0) return { buyable: false, maximum: 0, label: "Price unavailable — please try again later", tone: "unknown" };
  return { buyable: true, maximum: Math.min(stock, MAX_ORDER_LINE_QUANTITY),
    label: stock <= 5 ? `Limited availability (${stock} left)` : `Confirmed in stock (${stock} available)`, tone: "in" };
}

export function productImageIds(product: Pick<PublicProductDetails, "images" | "primaryImageId">): string[] {
  // An authoritative empty gallery must not resurrect an archived primary image from an older snapshot.
  const ids = product.images?.map(image => image.imageId) ?? (product.primaryImageId ? [product.primaryImageId] : []);
  return [...new Set(ids.filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))];
}

export function selectedSpecifications(specifications: PublicProductSpecification[], variantId?: string): { key: string; name: string; value: string }[] {
  const keys = [...new Set(specifications.map(item => item.key))];
  return keys.flatMap(key => {
    const values = specifications.filter(item => item.key === key);
    const overrides = values.filter(item => item.variantId === variantId);
    const selected = overrides.length ? overrides : values.filter(item => item.variantId === null);
    return selected.length ? [{ key, name: selected[0].name, value: [...new Set(selected.map(item => item.value))].join(", ") }] : [];
  });
}
