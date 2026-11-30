import type { PublicProductSummary } from "@/types/marketplace";

const fixtureStore = /\b(?:test|staging|fixture|uat|demo|integration)\b/i;

export function isHomepageProductEligible(product: PublicProductSummary): boolean {
  // UAT stores remain accessible in their explicit fixture context, not in live promotions.
  return Boolean(
    product.primaryImageId && product.name.trim() && product.vendorName.trim() &&
    product.vendorSlug.trim() && product.currency === "PKR" &&
    Number.isFinite(product.startingPrice) && product.startingPrice > 0 &&
    product.availability === "in_stock" && product.availableStock !== null && product.availableStock > 0 &&
    !fixtureStore.test(`${product.vendorName} ${product.vendorSlug}`)
  );
}
