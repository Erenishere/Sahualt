const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { reviewStoreCheckout } = require("./support/checkout-journey.cjs");
const { withRateLimit } = require("./support/live-rate-limit.cjs");

// The test creates accounts, inventory and orders. These ports belong to the
// disposable completion preview and must never point at the development data.
const web = "http://127.0.0.1:3023";
const api = "http://127.0.0.1:5283";
const root = path.resolve(__dirname, "../..");
const preview = path.join(root, "backend/obj/sahulat-completion-preview");
const run = randomUUID().slice(0, 8);
const output = path.join(preview, "evidence", run);
const registration = JSON.parse(fs.readFileSync(path.join(preview, "scratch.private.json"), "utf8"));
assert.equal(registration.host, "127.0.0.1");
assert.equal(registration.port, 55437);
assert.equal(registration.database, "sahulat_completion_preview");
const { email: adminEmail, password: adminPassword } = JSON.parse(
  fs.readFileSync(path.join(preview, "admin.private.json"), "utf8"),
);
assert.equal(adminEmail, "completion-preview-admin@example.invalid");
assert(adminPassword);
fs.mkdirSync(output, { recursive: true });

const delivery = {
  name: "Preview Shopper",
  phone: "03001234567",
  addressLine1: "Synthetic preview delivery address",
  city: "Lahore",
};
const results = [];
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGPgtDIgCTGMahjVMHw1AAD+UXMBOQUtSAAAAABJRU5ErkJggg==",
  "base64",
);

async function request(context, method, endpoint, data, expected = 200) {
  const response = await withRateLimit(() =>
    context.request.fetch(api + endpoint, {
      method,
      headers: { Origin: web },
      ...(data === undefined ? {} : { data }),
    }),
  );
  assert.equal(response.status(), expected, `${method} ${endpoint.split("?")[0]}`);
  const body = await response.text();
  return body ? JSON.parse(body) : undefined;
}

async function check(name, work) {
  try {
    await work();
    results.push({ name, status: "PASS" });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, status: "FAIL", error: error.message });
    throw error;
  }
}

function account(name) {
  return { email: `completion-${run}-${name}@example.invalid`, password: randomUUID() };
}

async function login(context, credentials) {
  await request(context, "POST", "/api/v1/auth/login", credentials);
  return request(context, "GET", "/api/v1/auth/me");
}

async function openVendor(admin, vendor, storeName, credentials) {
  await request(vendor, "POST", "/api/v1/auth/vendor-registrations", {
    ...credentials,
    contactName: "Preview Vendor",
    vendorName: storeName,
  }, 202);
  const pending = await request(admin, "GET", "/api/v1/admin/vendors?status=pending");
  const match = pending.find(store => store.displayName === storeName);
  assert(match, "Registered store is missing from the admin approval queue");
  await request(admin, "PUT", `/api/v1/admin/vendors/${match.vendorId}/status`, { status: "active" }, 204);
  const session = await login(vendor, credentials);
  assert(session.vendors.some(store => store.vendorId === match.vendorId && store.role === "owner"));
  await request(vendor, "PUT", `/api/v1/vendors/${match.vendorId}/settings`, {
    displayName: storeName,
    details: { city: "Lahore", policies: "Preview delivery policy" },
    allowCustomerOffers: true,
  }, 204);
  return match.vendorId;
}

async function publish(vendor, vendorId, name, price, quantity) {
  const categories = await request(vendor, "GET", "/api/v1/catalog/categories");
  const category = categories.find(row => row.slug === "kurta");
  assert(category, "The preview requires the canonical apparel category seed");
  const catalog = `/api/v1/vendors/${vendorId}/catalog/products`;
  const { productId } = await request(vendor, "POST", catalog, {
    name,
    description: "A cotton kurta with a classic fit and restrained embroidery for a disposable browser acceptance fixture. This test product is published in an isolated catalog.",
  }, 201);
  const product = `${catalog}/${productId}`;
  await request(vendor, "PUT", `${product}/category`, { categoryId: category.categoryId }, 204);
  const image = await vendor.request.post(api + product + "/images", {
    headers: { Origin: web },
    multipart: { image: { name: "preview-kurta.png", mimeType: "image/png", buffer: png } },
  });
  assert.equal(image.status(), 201, "The vendor can upload the product image");
  const variant = await request(vendor, "POST", `${product}/variants`, {
    variantCode: "black-medium",
    price,
    currency: "PKR",
    availability: "in_stock",
    color: "Black",
    size: "m",
    onHandQuantity: quantity,
  }, 201);
  await request(vendor, "PUT", `${product}/attributes`, {
    productValues: [
      { attributeKey: "fabric", optionKey: "cotton" },
      { attributeKey: "embroidery", optionKey: "thread" },
      { attributeKey: "fit", optionKey: "regular" },
      { attributeKey: "occasion", optionKey: "casual" },
    ],
    variantValues: [{
      variantId: variant.variantId,
      values: [{ attributeKey: "color", optionKey: "black" }, { attributeKey: "size", optionKey: "m" }],
    }],
  }, 204);
  await request(vendor, "PUT", `${product}/listings/${variant.listingId}/commercial`, {
    price, currency: "PKR", availability: "in_stock", allowCustomerOffers: true,
  }, 204);
  await request(vendor, "POST", `${product}/publish`, undefined, 204);
  return { productId, vendorId, listingId: variant.listingId, name, price, product };
}

async function openProduct(page, item) {
  await page.goto(`${web}/products/${item.productId}?listingId=${item.listingId}`);
  await page.getByRole("heading", { name: item.name, exact: true }).waitFor();
}

async function addLine(buyer, item) {
  const cart = await request(buyer, "GET", "/api/v1/cart");
  return request(buyer, "PUT", `/api/v1/cart/items/${item.listingId}`, {
    expectedRevision: cart.revision,
    item: { listingId: item.listingId, quantity: 1 },
  }, 204);
}

async function checkout(page, loseFirstResponse = false) {
  await reviewStoreCheckout(page, delivery);
  const endpoint = api + "/api/v1/cart/checkout";
  if (loseFirstResponse) {
    await page.route(endpoint, async route => {
      const committed = await route.fetch();
      if (committed.ok()) await route.abort("connectionreset");
      else await route.fulfill({ response: committed });
    }, { times: 1 });
  }
  const sent = page.waitForRequest(row => row.url() === endpoint && row.method() === "POST");
  await page.getByRole("button", { name: "Place order", exact: true }).click();
  const attempt = (await sent).postDataJSON();
  if (loseFirstResponse) {
    await page.getByRole("button", { name: "Retry this checkout", exact: true }).click();
  }
  await page.getByRole("heading", { name: "Order placed", exact: true }).waitFor();
  return attempt;
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const admin = await browser.newContext();
    const seller = await browser.newContext();
    const otherSeller = await browser.newContext();
    const buyer = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await buyer.newPage();
    page.setDefaultTimeout(20_000);
    const secondOwner = account("second");

    let first, second, standard;
    await check("admin approval and two real vendor publications", async () => {
      assert((await login(admin, { email: adminEmail, password: adminPassword })).roles.includes("admin"));
      const firstId = await openVendor(admin, seller, `Preview First Store ${run}`, account("first"));
      const secondId = await openVendor(admin, otherSeller, `Preview Second Store ${run}`, secondOwner);
      first = await publish(seller, firstId, `Copper kurta ${run}`, 1300, 6);
      second = await publish(otherSeller, secondId, `Indigo kurta ${run}`, 1700, 3);
      const shopper = account("shopper");
      await request(buyer, "POST", "/api/v1/auth/customer-registrations", {
        ...shopper, displayName: "Preview Shopper",
      }, 202);
      assert((await login(buyer, shopper)).roles.includes("customer"));
      await request(buyer, "GET", "/api/v1/admin/vendors", undefined, 403);
    });

    await check("standard COD purchase and retry after lost response", async () => {
      const search = await request(buyer, "GET", `/api/v1/catalog/search?q=${encodeURIComponent(first.name)}`);
      assert(search.items.some(item => item.productId === first.productId), "Published product must be searchable");
      await openProduct(page, first);
      await page.getByRole("button", { name: "Add to cart", exact: true }).click();
      await page.waitForURL(web + "/cart");
      const attempt = await checkout(page, true);
      const orders = await request(buyer, "GET", "/api/v1/orders");
      assert.equal(orders.length, 1);
      [standard] = orders;
      assert.equal(standard.total, first.price);
      assert.equal((await request(buyer, "POST", "/api/v1/cart/checkout", attempt)).orderId, standard.orderId);
      await page.screenshot({ path: path.join(output, "standard-checkout.png") });
    });

    await check("contact masking, independent COD collection and verified review", async () => {
      const queue = `/api/v1/vendors/${first.vendorId}/commerce/orders`;
      const order = `${queue}/${standard.orderId}`;
      await request(otherSeller, "GET", queue, undefined, 404);
      const placed = (await request(seller, "GET", queue)).find(row => row.orderId === standard.orderId);
      assert(placed, "The vendor can see the placed order");
      assert.notEqual(placed.delivery.phone, delivery.phone);
      assert(!JSON.stringify(placed).includes(delivery.addressLine1));
      const bought = await request(buyer, "GET", `/api/v1/orders/${standard.orderId}`);
      const review = `/api/v1/orders/${standard.orderId}/items/${bought.items[0].orderItemId}/review`;
      await request(buyer, "POST", review, { rating: 5 }, 409);
      await request(seller, "PUT", order + "/status", { status: "confirmed" }, 204);
      const confirmed = (await request(seller, "GET", queue)).find(row => row.orderId === standard.orderId);
      assert.equal(confirmed.delivery.phone, delivery.phone);
      await request(seller, "PUT", order + "/shipment", { courier: "Preview Courier", trackingNumber: `TRACK-${run}` }, 204);
      for (const status of ["processing", "shipped", "completed"]) {
        await request(seller, "PUT", order + "/status", { status }, 204);
      }
      const detail = `/api/v1/orders/${standard.orderId}`;
      assert.equal((await request(buyer, "GET", detail)).paymentStatus, "cod_due");
      const collection = { idempotencyKey: randomUUID() };
      await request(seller, "POST", order + "/cod-collection", collection, 204);
      await request(seller, "POST", order + "/cod-collection", collection, 204);
      assert.equal((await request(buyer, "GET", detail)).paymentStatus, "paid");

      await page.goto(web + "/orders/" + standard.orderId);
      const item = bought.items[0];
      await page.getByLabel(`Rating for ${item.itemName}`, { exact: true }).selectOption("5");
      await page.getByLabel(`Your review of ${item.itemName}`, { exact: true }).fill("The order was delivered as described.");
      await page.getByRole("button", { name: "Submit review", exact: true }).click();
      await page.getByText("Your rating: 5 out of 5", { exact: false }).waitFor();
      const publicReviews = await request(buyer, "GET", `/api/v1/catalog/products/${first.productId}/reviews`);
      assert.equal(publicReviews.reviewCount, 1);
      assert.equal(publicReviews.averageRating, 5);
      await request(buyer, "POST", review, { rating: 4 }, 409);
      await page.screenshot({ path: path.join(output, "delivered-reviewed.png") });
    });

    await check("negotiated COD purchase and single-use offer redemption", async () => {
      await openProduct(page, first);
      await page.getByRole("button", { name: "Make an Offer", exact: true }).click();
      await page.getByLabel("Your Offer", { exact: true }).fill("1050");
      await page.getByRole("button", { name: "Review offer", exact: true }).click();
      await page.getByRole("button", { name: "Confirm and send offer", exact: true }).click();
      await page.waitForURL(/\/account\/offers\/[0-9a-f-]+$/);
      const [offer] = await request(buyer, "GET", "/api/v1/offers");
      const offerPath = `/api/v1/offers/${offer.offerId}`;
      const decision = `/api/v1/vendors/${first.vendorId}/commerce/offers/${offer.offerId}/decision`;
      await request(seller, "PUT", decision, { action: "counter", counterPrice: 1100, expectedUpdatedAt: offer.updatedAt }, 204);
      await page.reload();
      await page.getByText("Round 2 of 3", { exact: false }).waitFor();
      const countered = await request(buyer, "GET", offerPath);
      await request(buyer, "POST", offerPath + "/accept-counter", { expectedUpdatedAt: countered.updatedAt }, 204);
      await page.reload();
      await page.getByRole("button", { name: "Use accepted offer in cart", exact: true }).click();
      await page.waitForURL(web + "/cart");
      const attempt = await checkout(page);
      const agreed = (await request(buyer, "GET", "/api/v1/orders")).find(row => row.orderId !== standard.orderId);
      assert.equal(agreed.total, 1100);
      assert.equal((await request(buyer, "GET", offerPath)).status, "converted");
      assert.equal((await request(buyer, "POST", "/api/v1/cart/checkout", attempt)).orderId, agreed.orderId);
      await page.screenshot({ path: path.join(output, "negotiated-checkout.png") });
    });

    await check("one vendor's changed quote preserves the other vendor's order", async () => {
      await addLine(buyer, first);
      await addLine(buyer, second);
      const checkoutPath = "/api/v1/cart/checkout";
      const cart = await request(buyer, "GET", "/api/v1/cart");
      const attempts = [first, second].map(item => ({
        vendorId: item.vendorId,
        idempotencyKey: randomUUID(),
        expectedQuote: cart.groups.find(group => group.vendorId === item.vendorId).pricing.fingerprint,
        delivery,
      }));
      await request(otherSeller, "PUT", `${second.product}/listings/${second.listingId}/commercial`, {
        price: 1900, currency: "PKR", availability: "in_stock", allowCustomerOffers: true,
      }, 204);
      const success = await request(buyer, "POST", checkoutPath, attempts[0]);
      await request(buyer, "POST", checkoutPath, attempts[1], 409);
      const remaining = await request(buyer, "GET", "/api/v1/cart");
      assert.deepEqual(remaining.groups.map(group => group.vendorId), [second.vendorId]);
      assert.equal((await request(buyer, "POST", checkoutPath, attempts[0])).orderId, success.orderId);
      const secondOrder = await request(buyer, "POST", checkoutPath, {
        ...attempts[1],
        idempotencyKey: randomUUID(),
        expectedQuote: remaining.groups[0].pricing.fingerprint,
      });
      assert.equal(secondOrder.total, 1900);
      assert.equal((await request(buyer, "GET", "/api/v1/orders")).length, 4);
      assert.equal((await request(buyer, "GET", "/api/v1/cart")).groups.length, 0);
    });

    await check("admin approvals outage and retry (simulated network failure)", async () => {
      const adminPage = await admin.newPage();
      await adminPage.route(`${api}/api/v1/admin/vendors?*`, async route => {
        await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
      }, { times: 1 });
      await adminPage.goto(web + "/admin");
      await adminPage.getByRole("alert").filter({ hasText: "Pending vendor approvals unavailable" }).waitFor();
      await adminPage.getByText("Active listings", { exact: true }).waitFor();
      assert.equal(await adminPage.getByText("No vendor applications are waiting for approval.").count(), 0);
      await adminPage.getByRole("button", { name: "Retry approvals" }).click();
      await adminPage.getByRole("heading", { name: /Pending vendor approvals \(\d+\)/ }).waitFor();
    });

    await check("vendor invitations grant and revoke the selected store role", async () => {
      const team = `/api/v1/vendors/${first.vendorId}/team`;
      const catalog = `/api/v1/vendors/${first.vendorId}/catalog/products`;
      const invitation = `/api/v1/vendor-invitations/${first.vendorId}/response`;
      await request(seller, "POST", team + "/invitations", { email: secondOwner.email, role: "viewer" }, 202);
      const invitations = await request(otherSeller, "GET", "/api/v1/vendor-invitations");
      assert(invitations.some(row => row.vendorId === first.vendorId && row.role === "viewer"));
      await request(buyer, "POST", invitation, { accept: true }, 404);
      await request(otherSeller, "GET", catalog, undefined, 404);
      await request(otherSeller, "POST", invitation, { accept: true }, 204);
      const session = await request(otherSeller, "GET", "/api/v1/auth/me");
      assert(session.vendors.some(row => row.vendorId === first.vendorId && row.role === "viewer"));
      assert(session.vendors.some(row => row.vendorId === second.vendorId && row.role === "owner"));
      const invited = (await request(seller, "GET", team)).find(row => row.role === "viewer" && row.status === "active");
      assert(invited, "The owner sees the accepted invitation in the team list");
      const membership = `${team}/${invited.userId}`;
      const lifecycle = first.product + "/lifecycle";
      await request(otherSeller, "GET", catalog);
      await request(otherSeller, "PUT", lifecycle, { action: "pause" }, 403);
      await request(seller, "PUT", membership, { role: "staff", revoke: false }, 204);
      await request(otherSeller, "PUT", lifecycle, { action: "pause" }, 403);
      await request(seller, "PUT", membership, { role: "manager", revoke: false }, 204);
      await request(otherSeller, "PUT", lifecycle, { action: "pause" }, 204);
      await request(seller, "PUT", membership, { role: "manager", revoke: true }, 204);
      await request(otherSeller, "GET", catalog, undefined, 404);
      await request(otherSeller, "PUT", lifecycle, { action: "restore" }, 404);
      await request(seller, "PUT", lifecycle, { action: "restore" }, 204);
      await request(seller, "POST", first.product + "/publish", undefined, 204);
    });

    let openOffer;
    const cartBuyer = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await check("store follow persists and a buyer can save an item for later", async () => {
      await addLine(buyer, second);
      const cart = await request(buyer, "GET", "/api/v1/cart");
      const slug = cart.groups.find(group => group.vendorId === second.vendorId).vendorSlug;
      const other = account("cart-shopper");
      await request(cartBuyer, "POST", "/api/v1/auth/customer-registrations", { ...other, displayName: "Preview Cart Shopper" }, 202);
      await login(cartBuyer, other);
      const storePage = await cartBuyer.newPage();
      storePage.setDefaultTimeout(20_000);
      const followUrl = `${api}/api/v1/account/followed-stores/${second.vendorId}`;
      await storePage.goto(`${web}/shop/${slug}`);
      await storePage.getByText("0 followers", { exact: true }).waitFor();
      const followed = storePage.waitForResponse(response => response.url() === followUrl && response.request().method() === "PUT");
      await storePage.getByRole("button", { name: "Follow store", exact: true }).click();
      assert.equal((await followed).status(), 204);
      await storePage.getByText("1 follower", { exact: true }).waitFor();
      await storePage.reload();
      const unfollowed = storePage.waitForResponse(response => response.url() === followUrl && response.request().method() === "DELETE");
      await storePage.getByRole("button", { name: "Unfollow store", exact: true, pressed: true }).click();
      assert.equal((await unfollowed).status(), 204);
      await storePage.getByText("0 followers", { exact: true }).waitFor();
      await storePage.close();

      await page.goto(web + "/cart");
      await page.getByRole("button", { name: "Save for later", exact: true }).click();
      await page.getByRole("heading", { name: second.name, exact: true }).waitFor();
      const saved = await request(buyer, "GET", "/api/v1/cart");
      assert.equal(saved.groups.length, 0);
      assert(saved.savedItems.some(item => item.productId === second.productId && item.available));
      openOffer = await request(buyer, "POST", "/api/v1/offers", {
        listingId: second.listingId, idempotencyKey: randomUUID(), offeredPrice: 1500,
      }, 201);

      await addLine(cartBuyer, second);
    });

    await check("pause, return to draft and archive control catalog visibility", async () => {
      const catalog = `/api/v1/vendors/${second.vendorId}/catalog/products`;
      const lifecycle = second.product + "/lifecycle";
      const search = `/api/v1/catalog/search?q=${encodeURIComponent(second.name)}`;
      async function searchable(expected) {
        const result = await request(buyer, "GET", search);
        assert.equal(result.items.some(item => item.productId === second.productId), expected);
      }

      await searchable(true);
      await request(otherSeller, "PUT", lifecycle, { action: "pause" }, 204);
      await searchable(false);
      assert.equal((await request(buyer, "GET", `/api/v1/offers/${openOffer.offerId}`)).status, "expired");
      const paused = await request(otherSeller, "GET", catalog + "?status=paused");
      assert(paused.items.some(item => item.productId === second.productId));
      await request(otherSeller, "PUT", lifecycle, { action: "restore" }, 204);
      await searchable(false);
      const draft = await request(otherSeller, "GET", catalog + "?status=draft");
      assert(draft.items.some(item => item.productId === second.productId));
      await request(otherSeller, "POST", second.product + "/publish", undefined, 204);
      await searchable(true);
      await request(otherSeller, "PUT", lifecycle, { action: "archive" }, 204);
      await searchable(false);
      const detailsPath = `/api/v1/catalog/products/${second.productId}`;
      await request(buyer, "GET", detailsPath, undefined, 410);
      await request(buyer, "GET", `/api/v1/catalog/products/${randomUUID()}`, undefined, 404);
      await request(otherSeller, "PUT", lifecycle, { action: "restore" }, 409);
      await page.goto(`${web}/products/${second.productId}`);
      await page.getByRole("heading", { name: "Product unavailable", exact: true }).waitFor();
      await page.getByRole("button", { name: "Browse products", exact: true }).waitFor();
      assert.equal(await page.getByRole("button", { name: "Add to cart", exact: true }).count(), 0);
      const current = await request(otherSeller, "GET", catalog);
      assert(!current.items.some(item => item.productId === second.productId));
      const archived = await request(otherSeller, "GET", catalog + "?status=archived");
      assert(archived.items.some(item => item.productId === second.productId && item.productStatus === "archived"));
      await request(seller, "GET", catalog + "?status=archived", undefined, 404);
      const neverPublished = await request(otherSeller, "POST", catalog, {
        name: "Private preview draft", description: "This draft was never public.",
      }, 201);
      await request(otherSeller, "PUT", `${catalog}/${neverPublished.productId}/lifecycle`, { action: "archive" }, 204);
      await request(buyer, "GET", `/api/v1/catalog/products/${neverPublished.productId}`, undefined, 404);

      const catalogPage = await otherSeller.newPage();
      await catalogPage.goto(web + "/vendor/catalog");
      await catalogPage.getByLabel("Publication status").selectOption("archived");
      const row = catalogPage.getByRole("row").filter({ hasText: second.name });
      await row.getByText("Read-only", { exact: true }).waitFor();
      assert.equal(await row.getByRole("link", { name: "Open product" }).count(), 0);

      await catalogPage.getByLabel("Language", { exact: true }).selectOption("ur");
      await catalogPage.locator('html[lang="ur"][dir="rtl"]').waitFor();
      await catalogPage.reload();
      const localeControls = [
        { language: "ur", languageLabel: "زبان", filterLabel: "اشاعت کی حالت", readOnly: "صرف دیکھنے کے لیے" },
        { language: "sd", languageLabel: "ٻولي", filterLabel: "ڇپائي جي حالت", readOnly: "رڳو ڏسڻ لاءِ" },
        { language: "ps", languageLabel: "ژبه", filterLabel: "د خپرېدو حالت", readOnly: "یوازې د کتلو لپاره" },
      ];
      for (const [index, locale] of localeControls.entries()) {
        if (index > 0) {
          await catalogPage.getByLabel(localeControls[index - 1].languageLabel, { exact: true }).selectOption(locale.language);
        }
        await catalogPage.locator(`html[lang="${locale.language}"][dir="rtl"]`).waitFor();
        await catalogPage.getByLabel(locale.filterLabel, { exact: true }).selectOption("archived");
        await row.getByText(locale.readOnly, { exact: true }).waitFor();
      }
    });

    await check("deactivated items stay visible as unavailable and offer expiry reaches both parties", async () => {
      const shopperCart = await cartBuyer.newPage();
      await shopperCart.goto(web + "/cart");
      await shopperCart.getByText("This product is no longer available. Remove it or try again later.", { exact: true }).waitFor();
      assert(await shopperCart.getByRole("button", { name: /Checkout this store/ }).isDisabled());
      await page.goto(web + "/account/saved");
      await page.getByRole("heading", { name: second.name, exact: true }).waitFor();
      await page.getByText("Currently unavailable", { exact: true }).waitFor();
      assert(await page.getByRole("button", { name: "Choose options", exact: true }).isDisabled());
      assert(await page.getByRole("button", { name: "Remove saved item", exact: true }).isEnabled());

      const inbox = "/api/v1/account/notifications";
      const expired = items => items.filter(item => item.type === "offer_expired" && item.body.startsWith(`${second.name}:`));
      const deadline = Date.now() + 12_000;
      let buyerItems = [], vendorItems = [];
      do {
        buyerItems = expired((await request(buyer, "GET", inbox)).items);
        vendorItems = expired((await request(otherSeller, "GET", inbox)).items);
        if (buyerItems.length && vendorItems.length) break;
        await new Promise(resolve => setTimeout(resolve, 500));
      } while (Date.now() < deadline);
      assert.equal(buyerItems.length, 1);
      assert.equal(vendorItems.length, 1);
      assert.equal(buyerItems[0].targetPath, `/account/offers/${openOffer.offerId}`);
      assert.equal(vendorItems[0].targetPath, "/vendor/offers");
      assert.equal(expired((await request(cartBuyer, "GET", inbox)).items).length, 0);
      const mark = `${inbox}/${buyerItems[0].notificationId}/read`;
      await request(cartBuyer, "PUT", mark, { read: true }, 404);
      await request(buyer, "PUT", mark, { read: true }, 204);
      assert.equal(expired((await request(buyer, "GET", inbox + "?unreadOnly=true")).items).length, 0);
    });
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, "results.json"), JSON.stringify(results, null, 2) + "\n");
    console.log(`Evidence: ${path.relative(root, output)}`);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
