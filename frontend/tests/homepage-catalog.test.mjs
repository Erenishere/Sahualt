import assert from "node:assert/strict";
import test from "node:test";
import { isHomepageProductEligible } from "../src/lib/homepage-catalog.ts";

const available = {
  productId: "product", name: "Cotton kurta", vendorId: "vendor",
  vendorName: "Local crafts", vendorSlug: "local-crafts", category: "Clothing",
  startingPrice: 2500, currency: "PKR", availability: "in_stock", availableStock: 3,
  allowsOffers: true, primaryImageId: "image",
};

test("homepage features available listings with usable catalog data", () => {
  assert.equal(isHomepageProductEligible(available), true);
  for (const overrides of [
    { availableStock: null }, { availableStock: 0 }, { availability: "preorder" },
    { startingPrice: NaN }, { startingPrice: 0 }, { primaryImageId: null },
  ]) assert.equal(isHomepageProductEligible({ ...available, ...overrides }), false);
});

test("UAT and demo stores never become ordinary homepage promotions", () => {
  for (const [vendorName, vendorSlug] of [
    ["Sahulat Fashion UAT", "fashion-uat"], ["Demo store", "example"],
    ["Example", "integration-store"], ["Fixture store", "example"],
  ]) assert.equal(isHomepageProductEligible({ ...available, vendorName, vendorSlug }), false);
});

test("legitimate seed products are not mistaken for fixture data", () => {
  assert.equal(isHomepageProductEligible({ ...available, name: "Sunflower seed mix" }), true);
});
