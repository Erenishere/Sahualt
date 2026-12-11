const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const api = "http://127.0.0.1:5283";
const web = "http://127.0.0.1:3023";
const endpoint = api + "/api/v1/catalog/search/experimental/fashionclip";
const evidence = path.resolve(__dirname, "../../backend/obj/sahulat-completion-preview/evidence/fashionclip-live.json");

async function request(url, init, status = 200) {
  const response = await fetch(url, {
    ...init,
    headers: { Origin: web, ...init?.headers },
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(response.status, status, url);
  return response;
}

async function baseline() {
  await request(api + "/health/ready");
  await request(endpoint + "/text", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: "cotton kurta" }),
  }, 404);
  await request(endpoint + "/page", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cursor: "baseline" }),
  }, 404);
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const imageRequests = [];
    page.on("request", request => {
      if (request.method() === "POST" && /\/search\/(image|experimental\/fashionclip\/)/.test(new URL(request.url()).pathname)) {
        imageRequests.push(request.url());
      }
    });
    await page.goto(web);
    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Search by voice", exact: true }).waitFor();
    const imageButton = main.getByRole("button", { name: "Search by image", exact: true });
    await imageButton.click();
    const dialog = page.getByRole("dialog", { name: "Search by Image" });
    await dialog.getByText(/Image search is unavailable/).waitFor();
    assert.equal(await dialog.locator('input[type="file"]').count(), 0);
    await page.keyboard.press("Escape");
    assert(await imageButton.evaluate(button => button === document.activeElement));
    await main.getByRole("textbox", { name: "Search products", exact: true }).fill("kurta");
    const search = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.origin === api && url.pathname === "/api/v1/catalog/products" && url.searchParams.get("query") === "kurta";
    });
    await main.getByRole("button", { name: "Search", exact: true }).click();
    const response = await search;
    assert.equal(response.status(), 200);
    const products = (await response.json()).items;
    assert(products.length > 0 && products.every(product => product.availableStock > 0));
    await imageButton.waitFor();
    assert.deepEqual(imageRequests, []);
    await main.getByRole("heading", { name: products[0].name, exact: true }).waitFor();
    const proof = path.join(path.dirname(evidence), "discovery-baseline.json");
    fs.writeFileSync(proof, JSON.stringify({ status: "PASS", checks: ["Experimental API gated", "Image control visible with an unavailable state", "Keyword returns live stocked catalog results"] }, null, 2) + "\n");
    console.log(`PASS default discovery with the visual experiment off. Evidence: ${path.relative(process.cwd(), proof)}`);
  } finally { await browser.close(); }
}

async function main() {
  await request(api + "/health/ready");
  const catalog = await (await request(api + "/api/v1/catalog/products?query=kurta&inStock=true&limit=50")).json();
  const fixture = catalog.items.find(product => product.name.startsWith("Copper kurta ") && product.primaryImageId);
  assert(fixture, "Run the isolated commerce fixture before testing FashionCLIP");
  const imageResponse = await request(`${api}/api/v1/catalog/products/${fixture.productId}/images/${fixture.primaryImageId}`);
  const image = await imageResponse.blob();
  const imageBuffer = Buffer.from(await image.arrayBuffer());
  const filters = { vendor: fixture.vendorSlug, category: "kurta", minimumPrice: fixture.startingPrice, maximumPrice: fixture.startingPrice };
  const checks = [];

  function checkResult(mode, page) {
    assert.equal(page.model, "fashionclip");
    assert(page.embeddingVersion.startsWith("fashionclip-vit-b32"));
    assert.equal(page.results.length, 1);
    const product = page.results[0].product;
    assert.equal(product.productId, fixture.productId);
    assert.equal(product.vendorSlug, fixture.vendorSlug);
    assert(product.availableStock > 0);
    assert.equal(product.startingPrice, fixture.startingPrice);
    assert(Number.isFinite(page.results[0].similarity));
    assert(page.searchId);
    checks.push({ mode, status: "PASS", searchId: page.searchId });
  }

  const text = await (await request(endpoint + "/text", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...filters, query: "cotton kurta", attributes: ["fabric:cotton"] }),
  })).json();
  checkResult("text", text);

  function imageBody() {
    const body = new FormData();
    body.set("image", image, "catalog-fixture.png");
    for (const [key, value] of Object.entries(filters)) body.set(key, String(value));
    body.set("attribute", "fabric:cotton");
    return body;
  }

  const visual = await (await request(endpoint + "/image", { method: "POST", body: imageBody() })).json();
  checkResult("image", visual);

  const body = imageBody();
  body.set("query", "cotton kurta");
  body.set("reviewedVoice", "true");
  body.set("language", "ur");
  const combined = await (await request(endpoint + "/multimodal", { method: "POST", body })).json();
  checkResult("image and reviewed text", combined);
  assert(combined.modalities.includes("voice"));
  assert.equal(combined.language, "ur");
  assert.equal(combined.transcript, null);

  body.delete("query");
  await request(endpoint + "/multimodal", { method: "POST", body }, 400);
  checks.push({ check: "Reviewed voice flag without text is rejected", status: "PASS" });

  const legacy = imageBody();
  legacy.set("query", "cotton kurta");
  legacy.set("language", "en");
  const audio = Buffer.alloc(46);
  audio.write("RIFF", 0);
  audio.write("WAVE", 8);
  legacy.set("audio", new Blob([audio], { type: "audio/wav" }), "legacy-provenance-fixture.wav");
  const compatibility = await (await request(endpoint + "/multimodal", { method: "POST", body: legacy })).json();
  checkResult("legacy audio accepted as provenance", compatibility);
  assert(compatibility.modalities.includes("voice"));

  const acrossStores = imageBody();
  acrossStores.delete("vendor");
  acrossStores.set("limit", "1");
  const firstRanked = await (await request(endpoint + "/image", { method: "POST", body: acrossStores })).json();
  assert(firstRanked.totalCount >= 2 && firstRanked.nextCursor, "Use enough indexed commerce fixtures to span two pages");
  const pageRequest = cursor => ({
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cursor }),
  });
  const continued = await (await request(endpoint + "/page", pageRequest(firstRanked.nextCursor))).json();
  const repeated = await (await request(endpoint + "/page", pageRequest(firstRanked.nextCursor))).json();
  assert.equal(continued.totalCount, firstRanked.totalCount);
  assert.equal(continued.results.length, 1);
  assert.notEqual(continued.results[0].product.productId, firstRanked.results[0].product.productId);
  assert.deepEqual(repeated.results, continued.results);
  assert(continued.searchId && continued.searchId !== firstRanked.searchId);
  assert.equal(continued.results[0].product.startingPrice, filters.minimumPrice);
  assert(continued.results[0].product.availableStock > 0);
  await request(endpoint + "/page", pageRequest("tampered-" + firstRanked.nextCursor), 409);
  checks.push({ check: "Scoped ranked continuation, replay and tamper rejection", status: "PASS", searchId: continued.searchId });

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const query = new URLSearchParams({
      mode: "text", q: "kurta", vendor: filters.vendor, category: filters.category,
      minPrice: String(filters.minimumPrice), maxPrice: String(filters.maximumPrice), attribute: "fabric:cotton",
    });
    await page.goto(`${web}/search?${query}`);
    const product = page.getByRole("heading", { name: fixture.name, exact: true });
    await product.waitFor();
    await page.getByRole("main").getByRole("textbox", { name: "Search products", exact: true }).fill("cotton kurta");
    await page.getByRole("button", { name: "Search by image", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await page.waitForURL(url => url.searchParams.get("mode") === "fashionclip-live" && url.searchParams.get("attach") === "image");
    assert.equal(new URL(page.url()).searchParams.get("q"), "cotton kurta");
    await dialog.locator('input[type="file"]').setInputFiles({ name: "catalog-fixture.png", mimeType: image.type, buffer: imageBuffer });
    await dialog.getByRole("button", { name: "Attach image", exact: true }).click();
    const [response] = await Promise.all([
      page.waitForResponse(response => response.url() === endpoint + "/multimodal"),
      page.getByRole("main").getByRole("button", { name: "Search", exact: true }).click(),
    ]);
    assert.equal(response.status(), 200);
    const responsePage = await response.json();
    assert(responsePage.modalities.includes("image"));
    checkResult("Chrome image and text search", responsePage);
    await page.waitForURL(url => url.searchParams.get("mode") === "fashionclip-live-multimodal" && url.searchParams.has("result"));
    const resultUrl = page.url();
    await page.reload();
    await product.waitFor();
    assert.equal(page.url(), resultUrl);
    await page.getByText("Inputs used: text, image", { exact: false }).waitFor();
    await page.screenshot({ path: path.join(path.dirname(evidence), "fashionclip-live-390.png") });
  } finally { await browser.close(); }

  fs.writeFileSync(evidence, JSON.stringify({ checks, embeddingVersion: combined.embeddingVersion, fixtureKind: "synthetic local catalog" }, null, 2) + "\n");
  for (const check of checks) console.log(`PASS ${check.mode ?? check.check}`);
  console.log(`Evidence: ${path.relative(process.cwd(), evidence)}`);
}

(process.argv.includes("--baseline") ? baseline() : main()).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
