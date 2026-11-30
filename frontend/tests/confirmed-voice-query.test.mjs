import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const asModule = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const compile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
} }).outputText;
const backendModule = asModule(compile(await readFile(new URL("../src/services/backend-client.ts", import.meta.url), "utf8")));
const serviceSource = compile(await readFile(new URL("../src/services/marketplace-api.ts", import.meta.url), "utf8"))
  .replace('"@/services/backend-client"', JSON.stringify(backendModule));
const { searchFashionClipCatalogMultimodal, searchCatalog } = await import(asModule(serviceSource));

test("catalog requests preserve server sort, cursor and filters on every page", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async url => {
    requests.push(new URL(url));
    return Response.json({ items: [], nextAfter: null, totalCount: 37, appliedSort: "price_asc" });
  });
  for (const after of [undefined, "00000000-0000-0000-0000-000000000001"]) {
    const page = await searchCatalog({ query: "cotton", mode: "text", sort: "price_asc", category: "fashion",
      vendor: "store", minPrice: 500, maxPrice: 5000, inStock: true,
      attributes: [{ key: "fabric", value: "cotton" }], after });
    assert.equal(page.totalCount, 37);
  }
  for (const url of requests) {
    assert.equal(url.pathname, "/api/v1/catalog/products");
    for (const [key, value] of Object.entries({ sort: "price_asc", query: "cotton", vendor: "store", category: "fashion",
      minPrice: "500", maxPrice: "5000", inStock: "true", attribute: "fabric:cotton" })) assert.equal(url.searchParams.get(key), value);
  }
  assert.equal(requests[1].searchParams.get("after"), "00000000-0000-0000-0000-000000000001");
});

test("old APIs cannot silently pretend they sorted the complete catalogue", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ items: [], nextAfter: null }));
  await assert.rejects(searchCatalog({ sort: "price_desc" }), /Sorting is temporarily unavailable/);
  await assert.rejects(searchCatalog({ mode: "semantic", sort: "price_asc" }), /Sorting is unavailable for this search mode/);
});

test("availability alone does not replace semantic retrieval with keyword search", async t => {
  let request;
  t.mock.method(globalThis, "fetch", async url => { request = new URL(url); return Response.json({ items: [], nextAfter: null }); });
  await searchCatalog({ mode: "semantic", query: "blue kurta", inStock: true, sort: "relevance" });
  assert.equal(request.pathname, "/api/v1/catalog/search");
  assert.equal(request.searchParams.get("mode"), "semantic");
});

test("reviewed query is sent once; raw recording remains separate provenance", async t => {
  let request;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    request = { url, ...init };
    return Response.json({ query: "cotton blue kurta", results: [], modalities: ["text", "voice"] });
  });
  const result = await searchFashionClipCatalogMultimodal({
    query: "cotton blue kurta", language: "ur",
    recordingProvenance: new File(["wrong raw red dress"], "recording.wav", { type: "audio/wav" }),
  });
  assert.ok(request.url.endsWith("/experimental/fashionclip/multimodal"));
  assert.equal(request.credentials, "include");
  assert.deepEqual(request.body.getAll("query"), ["cotton blue kurta"]);
  assert.equal(request.body.has("transcript"), false);
  assert.equal(await request.body.get("audio").text(), "wrong raw red dress");
  assert.equal(result.query, "cotton blue kurta");
});

test("an unavailable search rejects instead of substituting fixture results", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ title: "Search unavailable" }, { status: 503 }));
  await assert.rejects(searchFashionClipCatalogMultimodal({ query: "kurta", language: "en" }), /Search unavailable/);
});
