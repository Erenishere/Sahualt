const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { withRateLimit } = require("./support/live-rate-limit.cjs");

const web = "http://127.0.0.1:3023";
const api = "http://127.0.0.1:5283";
const preview = path.resolve(__dirname, "../../backend/obj/sahulat-completion-preview");
const run = randomUUID().slice(0, 8);
const output = path.join(preview, "evidence", `authoring-${run}`);
const steps = [];
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGPgtDIgCTGMahjVMHw1AAD+UXMBOQUtSAAAAABJRU5ErkJggg==", "base64");

async function request(context, method, endpoint, data, expected = 200) {
  const response = await withRateLimit(() => context.request.fetch(api + endpoint, {
    method, data, headers: { Origin: web },
  }));
  assert.equal(response.status(), expected, `${method} ${endpoint}`);
  const body = await response.text();
  return body ? JSON.parse(body) : undefined;
}

async function stage(name, work) {
  try {
    await work();
    steps.push({ name, status: "PASS" });
    console.log(`PASS ${name}`);
  } catch (error) {
    steps.push({ name, status: "FAIL", error: error.message.split("Call log:")[0] });
    throw error;
  }
}

async function main() {
  const config = JSON.parse(fs.readFileSync(path.join(preview, "scratch.private.json"), "utf8"));
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 55437);
  assert.equal(config.database, "sahulat_completion_preview");
  const operator = JSON.parse(fs.readFileSync(path.join(preview, "admin.private.json"), "utf8"));
  assert.equal(operator.email, "completion-preview-admin@example.invalid");
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome" });
  let page;
  try {
    const admin = await browser.newContext();
    const vendor = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const guest = await browser.newContext();
    await request(admin, "POST", "/api/v1/auth/login", { email: operator.email, password: operator.password });
    const account = { email: `authoring-${run}@example.invalid`, password: randomUUID() };
    const vendorName = `Authoring Preview ${run}`;
    await request(vendor, "POST", "/api/v1/auth/vendor-registrations", { ...account, contactName: "Preview Owner", vendorName }, 202);
    const pending = await request(admin, "GET", "/api/v1/admin/vendors?status=pending");
    const store = pending.find(row => row.displayName === vendorName);
    assert(store, "The isolated vendor is in the approval queue");
    await request(admin, "PUT", `/api/v1/admin/vendors/${store.vendorId}/status`, { status: "active" }, 204);
    await request(vendor, "POST", "/api/v1/auth/login", account);
    const catalog = `/api/v1/vendors/${store.vendorId}/catalog/products`;
    const categories = await request(vendor, "GET", "/api/v1/catalog/categories");
    const category = categories.find(row => row.slug === "kurta");
    assert(category, "The isolated preview has the canonical kurta category");
    page = await vendor.newPage();
    page.setDefaultTimeout(20_000);
    let product;
    let publishedImageOrder;
    const name = `Guided cotton kurta ${run}`;
    const initialDescription = "Draft copy to finish later.";
    const description = "A cotton kurta with a classic fit and restrained embroidery for an isolated authoring acceptance check. This product is reserved for preview testing.";

    async function currentStep(label) {
      await page.getByRole("navigation", { name: "Product authoring steps" }).locator('[aria-current="step"]').filter({ hasText: label }).waitFor();
    }

    await stage("draft autosaves in this tab and a lost response can safely be retried", async () => {
      await page.goto(web + "/vendor/products/new");
      await currentStep("Basics");
      await page.getByLabel("Product name").fill(name);
      await page.getByLabel("Description", { exact: true }).fill(initialDescription);
      await page.getByLabel("Product category").selectOption(category.categoryId);
      await page.reload();
      await page.getByLabel("Product category").locator(`option[value="${category.categoryId}"]`).waitFor({ state: "attached" });
      assert.equal(await page.getByLabel("Product name").inputValue(), name);
      assert.equal(await page.getByLabel("Product category").inputValue(), category.categoryId);
      let interceptedStatus;
      await page.route(api + catalog, async route => {
        const committed = await route.fetch();
        interceptedStatus = committed.status();
        if (interceptedStatus !== 201) {
          await route.fulfill({ response: committed });
          return;
        }
        const draft = await committed.json();
        product = draft.productId;
        await route.abort("failed");
      }, { times: 1 });
      await page.getByRole("button", { name: "Save draft and continue", exact: true }).click();
      const alert = page.getByRole("alert").filter({ hasText: /unavailable|try again|failed/i });
      await alert.waitFor();
      assert.equal(interceptedStatus, 201, await alert.innerText());
      await page.getByRole("button", { name: "Save draft and continue", exact: true }).click();
      await page.waitForURL(url => url.pathname.endsWith(`/${product}`) && url.searchParams.get("step") === "price-stock");
      await currentStep("Price and stock");
      const drafts = await request(vendor, "GET", catalog + "?status=draft");
      assert.deepEqual(drafts.items.filter(item => item.productName === name).map(item => item.productId), [product]);
      await request(guest, "GET", `/api/v1/catalog/products/${product}`, undefined, 404);
      const untouched = await request(vendor, "GET", `${catalog}/${product}`);
      assert.equal(untouched.categoryId, category.categoryId);
      assert.equal(untouched.description, initialDescription);
    });

    const productApi = `${catalog}/${product}`;
    await stage("review links back to missing fields and listing edits preserve stock", async () => {
      await page.getByRole("link", { name: "Review and publish", exact: true }).click();
      await currentStep("Review and publish");
      const checklist = page.getByRole("region", { name: "Publication requirements" });
      await checklist.getByRole("link", { name: "Write a description of 120–500 characters", exact: true }).click();
      await currentStep("Basics");
      await page.getByLabel("Description", { exact: true }).fill(description);
      await page.getByRole("button", { name: "Save basics and continue", exact: true }).click();
      await currentStep("Price and stock");
      await page.getByRole("link", { name: "Review and publish", exact: true }).click();
      await currentStep("Review and publish");
      await checklist.getByRole("link", { name: "Add a variant", exact: true }).click();
      await currentStep("Price and stock");
      await page.getByLabel("Variant code", { exact: true }).fill("black-medium");
      await page.getByLabel("SKU (optional)").fill(`SKU-${run}`);
      await page.getByRole("combobox", { name: "Color", exact: true }).selectOption("black");
      await page.getByRole("combobox", { name: "Size", exact: true }).selectOption("m");
      await page.getByLabel("Price", { exact: true }).fill("1300");
      await page.getByLabel("On-hand stock (leave blank if unknown)", { exact: true }).fill("6");
      await page.getByRole("button", { name: "Add draft listing", exact: true }).click();
      await page.getByText(`SKU SKU-${run}`, { exact: true }).waitFor();
      await page.getByText("Manage black-medium", { exact: true }).click();
      await page.getByLabel("Listing price", { exact: true }).fill("1450");
      await page.getByRole("button", { name: "Save listing price", exact: true }).click();
      await page.getByRole("cell", { name: "PKR 1,450", exact: true }).waitFor();
      const draft = await request(vendor, "GET", productApi);
      assert.equal(draft.listings[0].price, 1450);
      assert.equal(draft.listings[0].onHandQuantity, 6);
      assert.equal(draft.listings[0].availability, "in_stock");
      await page.reload();
      await currentStep("Price and stock");
      await page.getByRole("cell", { name: "PKR 1,450", exact: true }).waitFor();
    });

    await stage("concurrent uploads cap the gallery, and ordering and removal persist", async () => {
      await page.getByRole("link", { name: "Continue to images", exact: true }).click();
      await currentStep("Images");
      await page.getByLabel("Choose image").setInputFiles({ name: "preview-kurta.png", mimeType: "image/png", buffer: png });
      await page.getByRole("img", { name: "Selected product image", exact: true }).waitFor();
      await page.getByRole("button", { name: "Upload image", exact: true }).click();
      await page.getByRole("img", { name: `${name} 1`, exact: true }).waitFor();
      const uploads = await Promise.all(Array.from({ length: 5 }, () => withRateLimit(() => vendor.request.post(api + productApi + "/images", {
        headers: { Origin: web }, multipart: { image: { name: "preview-kurta.png", mimeType: "image/png", buffer: png } },
      }))));
      assert.deepEqual(uploads.map(response => response.status()).sort(), [201, 201, 201, 201, 409]);
      const before = (await request(vendor, "GET", productApi)).images.map(image => image.imageId);
      await request(vendor, "PUT", productApi + "/images/order", { imageIds: [...before.slice(0, 4), randomUUID()] }, 409);
      assert.deepEqual((await request(vendor, "GET", productApi)).images.map(image => image.imageId), before);
      await page.reload();
      await page.getByRole("button", { name: "Remove image 1", exact: true }).click();
      const removal = page.waitForResponse(response => response.request().method() === "DELETE" && response.url() === api + productApi + `/images/${before[0]}`);
      await page.getByRole("button", { name: "Confirm removal", exact: true }).click();
      assert.equal((await removal).status(), 204);
      await page.getByRole("button", { name: "Remove image 5", exact: true }).waitFor({ state: "hidden" });
      const remaining = (await request(vendor, "GET", productApi)).images;
      assert.deepEqual(remaining.map(image => image.imageId), before.slice(1));
      assert.deepEqual(remaining.filter(image => image.isPrimary).map(image => image.imageId), [before[1]]);

      const order = page.waitForResponse(response => response.request().method() === "PUT" && response.url() === api + productApi + "/images/order");
      await page.getByRole("button", { name: "Move image 2 earlier", exact: true }).click();
      assert.equal((await order).status(), 204);
      const gallery = page.getByRole("region", { name: "Product images" });
      await page.reload();
      const cover = gallery.getByRole("img").first();
      await cover.waitFor();
      assert((await cover.getAttribute("src")).endsWith(`/${before[2]}`));
      await page.waitForFunction(() => Array.from(document.querySelectorAll('[aria-label="Product images"] img')).every(image => image.complete && image.naturalWidth > 0));
      const images = (await request(vendor, "GET", productApi)).images;
      publishedImageOrder = [before[2], before[1], ...before.slice(3)];
      assert.deepEqual(images.map(image => image.imageId), publishedImageOrder);
      assert.deepEqual(images.filter(image => image.isPrimary).map(image => image.imageId), [before[2]]);
    });

    await stage("controlled attributes and owner publication reach live catalog search", async () => {
      await page.getByRole("link", { name: "Continue to category attributes", exact: true }).click();
      await currentStep("Category attributes");
      const values = await request(vendor, "GET", productApi + "/attributes");
      const variant = values.variantValues[0];
      assert(variant.values.some(value => value.attributeKey === "color" && value.optionKey === "black"));
      assert(variant.values.some(value => value.attributeKey === "size" && value.optionKey === "m"));
      for (const [key, value] of Object.entries({ fabric: "cotton", embroidery: "thread", fit: "regular", occasion: "casual" })) {
        const definition = values.definitions.find(row => row.key === key);
        assert(definition);
        await page.getByRole("combobox", { name: `${definition.displayName}${definition.requiredForPublication ? " *" : ""}`, exact: true }).selectOption(value);
      }
      const savedAttributes = page.waitForResponse(response => response.request().method() === "PUT" && response.url() === api + productApi + "/attributes");
      await page.getByRole("button", { name: "Save attributes and continue", exact: true }).click();
      assert.equal((await savedAttributes).status(), 204);
      await currentStep("Review and publish");
      await page.getByRole("button", { name: "Publish product", exact: true }).click();
      await page.getByText("published", { exact: true }).first().waitFor();
      const readiness = page.getByRole("region", { name: "Product readiness" });
      await readiness.getByText("published", { exact: true }).waitFor();
      const eligible = readiness.getByText("In-stock eligible listings", { exact: true }).locator("..").locator("dd");
      assert.equal(await eligible.innerText(), "1");
      const catalogPage = await request(guest, "GET", `/api/v1/catalog/products?query=${encodeURIComponent(name)}&inStock=true`);
      assert(catalogPage.items.some(item => item.productId === product && item.startingPrice === 1450 &&
        item.availableStock === 6 && item.primaryImageId === publishedImageOrder[0]));
      const publicDetails = await request(guest, "GET", `/api/v1/catalog/products/${product}`);
      assert.equal(publicDetails.name, name);
      assert.equal(publicDetails.description, description);
      assert.equal(publicDetails.listings[0].sku, `SKU-${run}`);
      assert.equal(publicDetails.primaryImageId, publishedImageOrder[0]);
      assert.deepEqual(publicDetails.images.map(image => image.imageId), publishedImageOrder);
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => window.scrollTo(0, 0));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert(overflow <= 1);
        await page.screenshot({ path: path.join(output, `published-${width}.png`) });
      }
    });
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(output, "failure.png"), fullPage: true, timeout: 5000 }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(steps, null, 2) + "\n");
    console.log(`Evidence: ${path.relative(process.cwd(), output)}`);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
