import assert from "node:assert/strict";
import test from "node:test";
import { readCatalogSearchState, writeCatalogSearchState, priceFilterError } from "../src/lib/catalog-search-state.ts";

test("search links restore server sort, price and repeated attribute filters", () => {
  const state = readCatalogSearchState(new URLSearchParams("sort=price_desc&minPrice=500&maxPrice=5000&attribute=color:blue&attribute=size:m&attribute=color:blue"));
  assert.equal(state.sort, "price_desc");
  assert.equal(state.minimumPrice, "500");
  assert.deepEqual(state.attributes.color, ["blue"]);
  assert.deepEqual(state.attributes.size, ["m"]);
});

test("changing sort retains Urdu query, vendor and voice provenance while resetting pagination", () => {
  const current = new URLSearchParams({ q: "نیلا کرتا", vendor: "local-store", source: "voice", language: "ur", mode: "text", after: "stale" });
  const next = writeCatalogSearchState(current, { sort: "newest", minimumPrice: "500", maximumPrice: "", attributes: { color: ["blue"] } }, "clothing");
  assert.equal(next.get("q"), "نیلا کرتا");
  assert.equal(next.get("vendor"), "local-store");
  assert.equal(next.get("source"), "voice");
  assert.equal(next.get("language"), "ur");
  assert.equal(next.get("after"), null);
  assert.equal(next.get("attribute"), "color:blue");
  assert.equal(readCatalogSearchState(next).sort, "newest");
});

test("invalid sort, price ranges and malformed attributes fail before a search", () => {
  for (const query of ["sort=rating", "minPrice=-1", "minPrice=5000&maxPrice=500", "attribute=color:blue:extra", "attribute=__proto__:polluted"]) {
    assert.throws(() => readCatalogSearchState(new URLSearchParams(query)));
  }
  assert.equal(priceFilterError("", ""), null);
  assert.equal(Object.prototype.polluted, undefined);
});
