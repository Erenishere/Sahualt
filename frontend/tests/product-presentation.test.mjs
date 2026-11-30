import assert from "node:assert/strict";
import test from "node:test";
import { listingAvailability, productImageIds, selectedSpecifications } from "../src/lib/product-presentation.ts";

test("stock status cannot describe unavailable, unconfirmed or invalid listings as buyable", () => {
  const listing = { availability: "in_stock", availableStock: 4, price: 1000 };
  assert.equal(listingAvailability(listing).maximum, 4);
  assert.equal(listingAvailability({ ...listing, availableStock: 150 }).maximum, 100);
  for (const unavailable of [
    { availability: "preorder" }, { availability: "unavailable" }, { availableStock: null },
    { availableStock: 0 }, { availableStock: -1 }, { availableStock: 1.5 }, { price: NaN }, { price: 0 },
  ]) assert.equal(listingAvailability({ ...listing, ...unavailable }).buyable, false);
});

test("gallery respects authoritative order/emptiness, deduplicates, and supports a legacy primary image", () => {
  const first = "00000000-0000-0000-0000-000000000001", second = "00000000-0000-0000-0000-000000000002";
  assert.deepEqual(productImageIds({ primaryImageId: first, images: [{ imageId: second }, { imageId: first }, { imageId: second }] }), [second, first]);
  assert.deepEqual(productImageIds({ primaryImageId: first, images: [] }), []);
  assert.deepEqual(productImageIds({ primaryImageId: first }), [first]);
  assert.deepEqual(productImageIds({ primaryImageId: null, images: [{ imageId: "invalid" }] }), []);
});

test("selected variant specs override product defaults without leaking another variant's values", () => {
  const specs = [
    { key: "fabric", name: "Fabric", value: "Cotton", variantId: null },
    { key: "fabric", name: "Fabric", value: "Linen", variantId: "selected" },
    { key: "size", name: "Size", value: "M", variantId: "selected" },
    { key: "size", name: "Size", value: "XL", variantId: "another" },
  ];
  assert.deepEqual(selectedSpecifications(specs, "selected"), [
    { key: "fabric", name: "Fabric", value: "Linen" }, { key: "size", name: "Size", value: "M" },
  ]);
  assert.deepEqual(selectedSpecifications(specs), [{ key: "fabric", name: "Fabric", value: "Cotton" }]);
});
