// Visible, isolated browser fixtures for PDP behavior. No product/order/offer rows are written.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const web = process.env.BROWSER_TEST_URL || 'http://localhost:3000';
const preview = process.env.SAHULAT_PREVIEW_URL;
const api = process.env.BROWSER_API_URL || 'http://localhost:5272';
const stage = process.env.BROWSER_TEST_STAGE || (preview ? 'preview' : 'main');
const artifact = process.env.SAHULAT_CART_ARTIFACT === '1';
const output = path.resolve(__dirname, artifact ? '../../docs/uat/phase-two-cart/product-regression' : '../../docs/uat/phase-two-product');
const photo = fs.readFileSync(path.resolve(__dirname, '../public/home/hero-editorial.webp'));
const id = number => `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`;
const product = {
  productId: id(1), name: 'Browser fixture cotton kurta', description: 'Published browser-only fixture description.\nCotton clothing for isolated interaction checks.',
  vendorId: id(2), vendorName: 'Browser fixture store', vendorSlug: 'browser-fixture-store', vendorDescription: 'Fixture store introduction.',
  category: 'Kurtas', primaryImageId: id(11), images: [11, 12, 13].map(number => ({ imageId: id(number) })),
  listings: [
    { listingId: id(21), variantId: id(31), variantCode: 'small', sku: 'QA-S', color: 'Blue', size: 'S', price: 2500, currency: 'PKR', availability: 'in_stock', availableStock: 3, allowsOffers: true },
    { listingId: id(22), variantId: id(32), variantCode: 'medium', sku: 'QA-M', color: 'Blue', size: 'M', price: 3000, currency: 'PKR', availability: 'in_stock', availableStock: 2, allowsOffers: true },
    { listingId: id(23), variantId: id(33), variantCode: 'large', sku: 'QA-L', color: 'Blue', size: 'L', price: 3200, currency: 'PKR', availability: 'in_stock', availableStock: null, allowsOffers: true },
    { listingId: id(24), variantId: id(34), variantCode: 'extra-large', sku: 'QA-XL', color: 'Blue', size: 'XL', price: 3500, currency: 'PKR', availability: 'unavailable', availableStock: 10, allowsOffers: true },
  ],
  specifications: [
    { key: 'fabric', name: 'Fabric', value: 'Cotton', variantId: null },
    { key: 'fabric', name: 'Fabric', value: 'Linen', variantId: id(32) },
    { key: 'size', name: 'Size', value: 'M', variantId: id(32) },
    { key: 'size', name: 'Size', value: 'L', variantId: id(33) },
  ],
};
const session = { userId: id(100), roles: ['customer'], vendors: [] };
const results = [];
let browser;
const gate = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return { promise, release }; };
async function capture(page, name) {
  await page.evaluate(() => { scrollTo(0, 0); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}
async function check(name, options, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.grantPermissions(['local-network-access'], { origin: web });
  const state = { requests: [], cartItems: [], detailReads: 0, session, ...options };
  await context.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.title = 'BROWSER FIXTURE | Sahulat PDP QA'; }); });
  if (artifact) {
    await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
    await context.route('https://fonts.gstatic.com/**', route => route.fulfill({ status: 204 }));
  }
  if (artifact) await context.route(`${web}/**`, async route => {
    const url = new URL(route.request().url());
    const root = path.resolve(__dirname, url.pathname.startsWith('/_next/static/') ? '../.next-cart-preview/static' : '../public');
    const file = path.resolve(root, decodeURIComponent(url.pathname.startsWith('/_next/static/') ? url.pathname.slice('/_next/static/'.length) : url.pathname.slice(1)));
    if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      const mime = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' }[path.extname(file)] || 'application/octet-stream';
      return route.fulfill({ contentType: mime, body: fs.readFileSync(file) });
    }
    if (route.request().isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.resolve(__dirname, '../.next-cart-preview/server/app/index.html')) });
    return route.fulfill({ status: 404 });
  });
  else if (preview) await context.route(`${web}/**`, async route => {
    const url = new URL(route.request().url()); url.host = new URL(preview).host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  await context.route(`${api}/**`, async route => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': web, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    state.requests.push({ url, method: route.request().method(), body: route.request().postDataJSON() });
    let status = 200, body = [];
    if (url.pathname.endsWith('/auth/me')) { status = state.session ? 200 : 401; body = state.session || {}; }
    else if (url.pathname.startsWith('/api/v1/cart')) {
      const input = route.request().postDataJSON();
      if (url.pathname.endsWith('/merge')) state.cartItems.push(...input.items);
      else if (url.pathname.includes('/items/')) {
        state.cartItems = state.cartItems.filter(item => item.listingId !== input.item.listingId); state.cartItems.push(input.item);
      }
      body = { revision: state.cartItems.length, groups: [], savedItems: [] };
    } else if (url.pathname.includes('/images/')) {
      if (state.imageFailure && url.pathname.endsWith(id(11))) return route.fulfill({ status: 404, headers });
      return route.fulfill({ headers, contentType: 'image/webp', body: photo });
    } else if (url.pathname === `/api/v1/catalog/products/${id(1)}`) {
      state.detailReads++;
      if ((state.detailReads > 1 && state.recheckGate) || (state.detailReads === 1 && state.initialGate)) await (state.detailReads > 1 ? state.recheckGate.promise : state.initialGate.promise);
      if (state.networkFailure) return route.abort('internetdisconnected');
      status = state.failure ? 503 : state.missing ? 404 : 200;
      body = status === 503 ? { title: 'Product service unavailable' } : status === 404 ? {} : structuredClone(state.product || product);
      if (status === 200 && state.detailReads > 1) {
        if (state.newPrice) body.listings.forEach(item => { item.price += 500; });
        if (state.newStock !== undefined) body.listings.forEach(item => { item.availableStock = state.newStock; });
      }
    } else if (url.pathname === `/api/v1/catalog/products/${id(99)}`) body = { ...product, productId: id(99), name: 'Second browser fixture product' };
    else if (url.pathname === '/api/v1/account/profile') body = { userId: id(100), email: 'browser-fixture@example.test', displayName: 'Browser fixture customer', phone: null, addresses: [] };
    else if (url.pathname === '/api/v1/offers' && route.request().method() === 'POST') {
      status = state.offerFailure ? 503 : 201;
      body = state.offerFailure ? { title: 'Offer service unavailable' } : { offerId: id(70) };
    } else if (url.pathname === `/api/v1/offers/${id(70)}`) body = {
      offerId: id(70), offerNumber: 'BROWSER-FIXTURE', listingId: id(22), productId: id(1), productName: product.name,
      vendorId: id(2), vendorName: product.vendorName, listedPrice: 3000, offeredPrice: 2400, counterPrice: null,
      currency: 'PKR', status: 'pending', customerMessage: null,
      expiresAt: new Date(Date.now() + 3600000).toISOString(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    else if (url.pathname === '/api/v1/catalog/products') body = { items: [], nextAfter: null, totalCount: 0, appliedSort: 'relevance' };
    await route.fulfill({ status, headers, json: body });
  });
  const page = await context.newPage(); page.setDefaultTimeout(15000);
  const runtimeErrors = [];
  page.on('pageerror', error => { runtimeErrors.push(error.message); console.log(`RUNTIME ${error.message}`); });
  try {
    await page.bringToFront(); await run({ page, context, state });
    assert.deepEqual(runtimeErrors, [], 'No unhandled browser runtime errors');
    results.push({ name, status: 'PASS' }); console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, status: 'FAIL', error: error.message.slice(0, 2500) }); console.log(`FAIL ${name}: ${error.message.slice(0, 2500)}`);
    await capture(page, `${name}-failure`).catch(() => {});
  } finally {
    state.recheckGate?.release(); state.initialGate?.release();
    await context.unrouteAll({ behavior: 'ignoreErrors' }); await context.close();
  }
}
async function open(page, suffix = '') {
  await page.goto(`${web}/product/${id(1)}${suffix}`);
  await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
}
const chooseMedium = page => page.locator('.product-variant-picker').getByRole('button', { name: 'Blue · M · medium', exact: true }).click();
const cartWrites = state => state.requests.filter(item => item.method === 'PUT' && item.url.pathname.includes('/api/v1/cart/items/'));
const offers = state => state.requests.filter(item => item.url.pathname === '/api/v1/offers' && item.method === 'POST');
(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  try {
    await check('gallery-thumbnail-keyboard-zoom-and-focus', {}, async ({ page }) => {
      await open(page);
      assert((await page.locator('.product-photo-open > img').boundingBox()).height > 200, 'The main photo must not inherit thumbnail sizing');
      assert.equal(await page.locator('.product-photo-thumbnails button').count(), 3);
      const thumbnail = page.getByRole('button', { name: 'View photo 1 of 3', exact: true });
      await thumbnail.focus(); await page.keyboard.press('ArrowRight');
      assert.equal(await page.getByRole('button', { name: 'View photo 2 of 3', exact: true }).getAttribute('aria-pressed'), 'true');
      const opener = page.getByRole('button', { name: 'Enlarge product photo 2', exact: true });
      await opener.click(); const dialog = page.getByRole('dialog', { name: `Photos of ${product.name}`, exact: true }); await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Next photo', exact: true }).click();
      await dialog.getByText('Photo 3 of 3', { exact: true }).waitFor();
      for (let count = 0; count < 5; count++) { await page.keyboard.press('Tab'); assert(await dialog.evaluate(element => element.contains(document.activeElement)), 'Zoom focus stays inside the modal'); }
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
      assert(await page.getByRole('button', { name: 'Enlarge product photo 3', exact: true }).evaluate(element => element === document.activeElement));
    });
    await check('size-gates-actions-and-quantity-is-stock-bounded', {}, async ({ page }) => {
      await open(page); assert(await page.getByRole('button', { name: 'Add to cart', exact: true }).isDisabled());
      await page.getByText('Select a size first.', { exact: true }).waitFor(); await chooseMedium(page);
      assert(await page.getByRole('button', { name: 'Add to cart', exact: true }).isEnabled());
      await page.getByRole('button', { name: 'Increase quantity', exact: true }).click();
      assert.equal(await page.getByLabel('Quantity', { exact: true }).textContent(), '2');
      assert(await page.getByRole('button', { name: 'Increase quantity', exact: true }).isDisabled());
      await page.getByRole('button', { name: 'Decrease quantity', exact: true }).click();
      assert.equal(await page.getByLabel('Quantity', { exact: true }).textContent(), '1');
    });
    await check('variant-identity-survives-url-reload-and-plural-route', {}, async ({ page }) => {
      await open(page); await chooseMedium(page); assert.equal(new URL(page.url()).searchParams.get('listingId'), id(22));
      await page.reload(); await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      assert.equal(await page.locator('.product-variant-picker button[aria-pressed="true"]').textContent(), 'Blue · M · medium');
      await page.goto(`${web}/products/${id(1)}?listingId=${id(22)}`);
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      assert(await page.getByRole('button', { name: 'Add to cart', exact: true }).isEnabled());
    });
    await check('unavailable-positive-stock-and-unknown-stock-never-buyable', {}, async ({ page }) => {
      await open(page, `?listingId=${id(24)}`);
      await page.getByText('Currently unavailable for purchase', { exact: true }).first().waitFor();
      assert(await page.getByRole('button', { name: 'Currently unavailable', exact: true }).isDisabled());
      assert(await page.getByRole('button', { name: 'Buy now', exact: true }).isDisabled());
      assert(await page.locator('.product-variant-picker').getByRole('button', { name: /Blue · L · large/ }).isDisabled());
    });
    await check('real-variant-specs-and-keyboard-tabs-without-invented-claims', {}, async ({ page }) => {
      await open(page); await chooseMedium(page);
      const description = page.getByRole('tab', { name: 'Description', exact: true }); await description.focus(); await page.keyboard.press('ArrowRight');
      assert.equal(await page.getByRole('tab', { name: 'Specifications', exact: true }).getAttribute('aria-selected'), 'true');
      await page.getByRole('row', { name: 'Fabric Linen', exact: true }).waitFor(); await page.getByRole('row', { name: 'SKU QA-M', exact: true }).waitFor();
      await page.getByRole('tab', { name: 'Vendor Details', exact: true }).click(); await page.getByText(product.vendorDescription, { exact: true }).waitFor();
      assert.equal(await page.getByText(/7.day.*return|Ships in|0 reviews|4\.6|sold today/i).count(), 0);
    });
    await check('buy-now-revalidates-and-preserves-exact-listing-without-ordering', {}, async ({ page, state }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Increase quantity', exact: true }).click();
      await page.getByRole('button', { name: 'Buy now', exact: true }).click(); await page.waitForURL(`${web}/checkout?vendor=${id(2)}`);
      const item = cartWrites(state)[0].body.item; assert.equal(item.listingId, id(22)); assert.equal(item.quantity, 2); assert.equal("unitPrice" in item, false);
      assert(state.detailReads >= 2); assert.equal(state.requests.filter(item => item.method === 'POST' && item.url.pathname === '/api/v1/orders').length, 0);
    });
    await check('guest-cart-intent-survives-sign-in-redirect', { session: null }, async ({ page }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Buy now', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === `/checkout?vendor=${id(2)}`);
      assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem('sahulat-guest-cart-v1'))))[0].listingId, id(22));
    });
    await check('changed-price-requires-review-before-cart-write', { newPrice: true }, async ({ page, state }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Add to cart', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'The price changed' }).waitFor(); assert.equal(cartWrites(state).length, 0);
      await page.getByRole('button', { name: 'Add to cart', exact: true }).click(); await page.waitForURL(`${web}/cart`);
      assert.equal(cartWrites(state).length, 1); assert.equal("unitPrice" in cartWrites(state)[0].body.item, false);
    });
    await check('stock-loss-blocks-cart-and-quantity-change-requires-review', { newStock: 1 }, async ({ page, state }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Increase quantity', exact: true }).click();
      await page.getByRole('button', { name: 'Add to cart', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Available quantity changed' }).waitFor(); assert.equal(cartWrites(state).length, 0);
      assert.equal(await page.getByLabel('Quantity', { exact: true }).textContent(), '1');
    });
    await check('zero-stock-on-recheck-is-unavailable', { newStock: 0 }, async ({ page, state }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Buy now', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Out of stock' }).waitFor(); assert.equal(cartWrites(state).length, 0);
      assert(await page.getByRole('button', { name: 'Buy now', exact: true }).isDisabled());
    });
    await check('late-recheck-cannot-write-cart-or-navigate-after-leaving', { recheckGate: gate() }, async ({ page, state }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Add to cart', exact: true }).click();
      await page.getByRole('button', { name: 'Checking availability…', exact: true }).waitFor();
      await page.evaluate(() => { history.pushState({}, '', '/search?q=unmatched'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor(); state.recheckGate.release();
      await page.waitForTimeout(150); assert.equal(new URL(page.url()).pathname, '/search'); assert.equal(cartWrites(state).length, 0);
    });
    await check('late-first-product-response-cannot-overwrite-next-product', { initialGate: gate() }, async ({ page, state }) => {
      await page.goto(`${web}/product/${id(1)}`); await page.getByText('Loading product…', { exact: true }).waitFor();
      await page.evaluate(next => { history.pushState({}, '', `/product/${next}`); dispatchEvent(new PopStateEvent('popstate')); }, id(99));
      await page.getByRole('heading', { name: 'Second browser fixture product', exact: true }).waitFor(); state.initialGate.release();
      await page.waitForTimeout(150); assert.equal(await page.getByRole('heading', { name: product.name, exact: true }).count(), 0);
    });
    await check('api-failure-and-offline-retry-are-not-not-found', { failure: true }, async ({ page, state }) => {
      await page.goto(`${web}/product/${id(1)}`); await page.getByRole('heading', { name: 'Product unavailable', exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Product not found', exact: true }).count(), 0); state.failure = false;
      await page.getByRole('button', { name: 'Try again', exact: true }).click(); await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
    });
    await check('not-found-is-an-explicit-browse-state', { missing: true }, async ({ page }) => {
      await page.goto(`${web}/product/${id(1)}`); await page.getByRole('heading', { name: 'Product not found', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Back to catalog', exact: true }).waitFor();
    });
    await check('offline-response-retries-without-an-empty-success', { networkFailure: true }, async ({ page, state }) => {
      await page.goto(`${web}/product/${id(1)}`); await page.getByRole('heading', { name: 'Product unavailable', exact: true }).waitFor();
      state.networkFailure = false; await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
    });
    await check('empty-listings-offer-a-browse-recovery', { product: { ...product, listings: [] } }, async ({ page }) => {
      await page.goto(`${web}/product/${id(1)}`); await page.getByRole('heading', { name: 'No active variants', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Browse products', exact: true }).waitFor();
    });
    await check('invalid-variant-link-does-not-request-product', {}, async ({ page, state }) => {
      await page.goto(`${web}/product/${id(1)}?listingId=invalid`); await page.getByRole('heading', { name: 'Check your selected variant', exact: true }).waitFor(); assert.equal(state.detailReads, 0);
    });
    await check('empty-gallery-does-not-substitute-another-product', { product: { ...product, images: [] } }, async ({ page }) => {
      await open(page); await page.getByRole('img', { name: 'Product image unavailable', exact: true }).waitFor(); assert.equal(await page.locator('.product-photo-stage img').count(), 0);
    });
    await check('broken-photo-shows-placeholder-and-other-photos-remain-usable', { imageFailure: true }, async ({ page }) => {
      await open(page); await page.getByRole('img', { name: 'Product image unavailable', exact: true }).waitFor();
      await page.getByRole('button', { name: 'View photo 2 of 3', exact: true }).click(); assert(await page.getByRole('button', { name: 'Enlarge product photo 2', exact: true }).isEnabled());
    });
    await check('own-listing-hides-offer-action', { session: { ...session, roles: ['customer', 'vendor'], vendors: [{ vendorId: id(2), role: 'owner' }] } }, async ({ page }) => {
      await open(page); await chooseMedium(page); assert.equal(await page.getByRole('button', { name: 'Make an Offer', exact: true }).count(), 0);
    });
    await check('manual-offer-review-confirm-failure-retry-preserves-listing', { offerFailure: true }, async ({ page, state }) => {
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Make an Offer', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Make an Offer', exact: true }); await dialog.waitFor();
      await dialog.getByLabel('Your Offer', { exact: true }).fill('2500'); await dialog.getByRole('button', { name: 'Review offer', exact: true }).click();
      assert.equal(offers(state).length, 0); await page.getByRole('button', { name: 'Confirm and send offer', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Offer service unavailable' }).waitFor(); assert.equal(offers(state)[0].body.listingId, id(22));
      state.offerFailure = false; await page.getByRole('button', { name: 'Edit offer', exact: true }).click();
      await page.getByLabel('Your Offer', { exact: true }).fill('2400'); await page.getByRole('button', { name: 'Review offer', exact: true }).click();
      await page.getByRole('button', { name: 'Confirm and send offer', exact: true }).click(); await page.waitForURL(`${web}/offers/${id(70)}`);
      assert.equal(offers(state).length, 2); assert.equal(offers(state)[1].body.offeredPrice, 2400);
    });
    await check('offer-escape-restores-focus-without-submission', {}, async ({ page, state }) => {
      await open(page); await chooseMedium(page); const opener = page.getByRole('button', { name: 'Make an Offer', exact: true }); await opener.click();
      await page.getByRole('dialog', { name: 'Make an Offer', exact: true }).waitFor(); await page.keyboard.press('Escape');
      assert.equal(offers(state).length, 0); assert(await opener.evaluate(element => element === document.activeElement));
    });
    await check('existing-cart-and-negotiated-item-survive-another-add', {}, async ({ context, page, state }) => {
      const existing = { listingId: id(200), productId: id(201), productName: 'Earlier fixture item', unitPrice: 1000, quantity: 1, acceptedOfferId: id(202) };
      await context.addInitScript(draft => sessionStorage.setItem('sahulat-checkout-draft', JSON.stringify(draft)), existing);
      await open(page); await chooseMedium(page); await page.getByRole('button', { name: 'Add to cart', exact: true }).click();
      await page.waitForURL(`${web}/cart`); assert.equal(state.cartItems.length, 2); assert.equal(state.cartItems.find(item => item.listingId === existing.listingId).acceptedOfferId, existing.acceptedOfferId); assert.equal(state.cartItems.find(item => item.listingId === id(22)).quantity, 1);
    });
    await check('responsive-gallery-buy-box-specs-and-dialogs', {}, async ({ page }) => {
      await open(page); await chooseMedium(page);
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 }); await page.getByRole('tab', { name: 'Specifications', exact: true }).click();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `PDP overflow at ${width}px`);
        await capture(page, `fixture-product-${width}`);
      }
      await page.getByRole('button', { name: 'Enlarge product photo 1', exact: true }).click();
      const bounds = await page.getByRole('dialog').boundingBox(); assert(bounds.width <= 320); await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Make an Offer', exact: true }).click(); await page.getByRole('dialog', { name: 'Make an Offer', exact: true }).waitFor();
      assert((await page.getByRole('dialog').boundingBox()).width <= 320); await capture(page, 'fixture-mobile-offer');
    });
  } finally {
    await browser?.close();
    const report = { frontend: web, preview: preview || null, fixtureResponsesOnly: true, builtArtifact: artifact, ordersPlaced: false,
      passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, `results-${stage}.json`), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed })); if (report.failed) process.exitCode = 1;
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
