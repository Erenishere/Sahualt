// Built-artifact SPA verification: browser routes serve files directly, with explicit API fixtures.
// No HTTP server, application restart, live accounts or database writes are used.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const web = 'http://127.0.0.1:3002';
const api = 'http://127.0.0.1:5273';
const checkoutQa = process.env.CHECKOUT_QA === '1';
const build = path.resolve(__dirname, checkoutQa ? '../.next-checkout-preview' : '../.next-cart-preview');
const publicDir = path.resolve(__dirname, '../public');
const output = path.resolve(__dirname, checkoutQa ? '../../docs/uat/phase-two-checkout/fixtures' : '../../docs/uat/phase-two-cart');
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const customer = { userId: id(100), roles: ['customer'], vendors: [] };
const results = [];
let browser;
function group(n, blocked = false) {
  return { vendorId: id(n), vendorName: `Fixture store ${n}`, vendorSlug: `fixture-${n}`, currency: 'PKR', acceptedOfferId: null, promotionCode: null,
    lines: [{ listingId: id(n + 20), productId: id(n + 40), vendorId: id(n), productName: `Fixture kurta ${n}`, vendorName: `Fixture store ${n}`, vendorSlug: `fixture-${n}`, variantLabel: 'Blue · M', imageId: null,
      quantity: 2, unitPrice: blocked ? null : 1000, lineTotal: blocked ? null : 2000, availableStock: blocked ? 0 : 10, blockedReason: blocked ? 'This product is no longer available.' : null, acceptedOfferId: null }],
    pricing: blocked ? null : { subtotal: 2000, discountTotal: 0, deliveryTotal: 150, total: 2150, baseDeliveryFee: 150, freeDeliveryThreshold: 2500, promotionCode: null, fingerprint: String(n).repeat(64) },
    pricingError: blocked ? 'Resolve unavailable items before checking out this store.' : null };
}
function reprice(group) {
  if (group.lines.some(line => line.blockedReason)) { group.pricing = null; return; }
  const subtotal = group.lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const discountTotal = group.promotionCode ? subtotal / 10 : 0;
  const deliveryTotal = subtotal - discountTotal >= 2500 ? 0 : 150;
  group.lines.forEach(line => line.lineTotal = line.unitPrice * line.quantity);
  group.pricing = { subtotal, discountTotal, deliveryTotal, total: subtotal - discountTotal + deliveryTotal, baseDeliveryFee: 150, freeDeliveryThreshold: 2500, promotionCode: group.promotionCode, fingerprint: 'a'.repeat(64) };
}
async function capture(page, name) {
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}
async function check(name, options, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const state = { session: customer, cart: { revision: 1, groups: [group(1), group(2)], savedItems: [] }, requests: [], orders: new Map(), ...options };
  if (options.guest) await context.addInitScript(items => { if (!localStorage.getItem('fixture-initialized')) { localStorage.setItem('sahulat-guest-cart-v1', JSON.stringify(items)); localStorage.setItem('fixture-initialized', '1'); } }, options.guest);
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === api) {
      const headers = { 'access-control-allow-origin': web, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS' };
      const reply = (body, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const body = request.postData() ? request.postDataJSON() : null;
      state.requests.push({ path: url.pathname, method: request.method(), body });
      if (url.pathname.endsWith('/auth/me')) return reply(state.session || {}, state.session ? 200 : 401);
      if (url.pathname.endsWith('/account/profile')) {
        if (state.profileGate) await state.profileGate;
        if (state.profileFailure) return reply({ title: 'Profile service unavailable' }, 503);
        return reply(state.profile || { displayName: 'Fixture buyer', phone: '03001234567', addresses: [] });
      }
      if (url.pathname === '/api/v1/cart') {
        if (state.unavailable) return reply({ title: 'Cart is not enabled on this server yet.' }, 503);
        return reply(state.cart);
      }
      if (url.pathname === '/api/v1/cart/preview') {
        const groups = body.items.map((item, index) => { const row = group(index + 1); row.lines[0].listingId = item.listingId; row.lines[0].quantity = item.quantity; reprice(row); return row; });
        return reply({ revision: 0, groups, savedItems: [] });
      }
      if (url.pathname === '/api/v1/cart/merge') {
        if (state.mergeFailure) return reply({ title: 'Cart temporarily unavailable.' }, 503);
        for (const item of body.items) {
          const row = state.cart.groups.find(group => group.lines.some(line => line.listingId === item.listingId));
          if (row) { const line = row.lines.find(line => line.listingId === item.listingId); line.quantity = Math.max(line.quantity, item.quantity); reprice(row); }
        }
        state.cart.revision++;
        return route.fulfill({ status: 204, headers });
      }
      if (url.pathname === '/api/v1/cart/checkout') {
        if (state.checkoutFailure) return reply({ title: 'Valid delivery details are required.' }, state.checkoutFailure);
        if (!state.orders.has(body.idempotencyKey)) {
          const row = state.cart.groups.find(row => row.vendorId === body.vendorId);
          const order = { orderId: id(200 + state.orders.size), orderNumber: `FIXTURE-${state.orders.size + 1}`, total: row.pricing.total, currency: 'PKR' };
          state.orders.set(body.idempotencyKey, order);
          state.cart.groups = state.cart.groups.filter(row => row.vendorId !== body.vendorId); state.cart.revision++;
          if (state.loseFirstResponse) { state.loseFirstResponse = false; return route.abort('connectionreset'); }
        }
        return reply(state.orders.get(body.idempotencyKey));
      }
      const item = url.pathname.match(/\/cart\/items\/([^/]+)(\/save)?$/);
      if (item) {
        if (state.conflictOnce) { state.conflictOnce = false; return reply({ title: 'Your cart changed. Refresh and try again.' }, 409); }
        const row = state.cart.groups.find(row => row.lines.some(line => line.listingId === item[1]));
        const line = row.lines.find(line => line.listingId === item[1]);
        if (request.method() === 'DELETE' || item[2]) {
          if (item[2]) state.cart.savedItems.push({ productId: line.productId, productName: line.productName, vendorId: row.vendorId, vendorName: row.vendorName, vendorSlug: row.vendorSlug, imageId: null, startingPrice: line.unitPrice, available: true });
          row.lines = row.lines.filter(line => line.listingId !== item[1]);
          state.cart.groups = state.cart.groups.filter(row => row.lines.length);
        } else { line.quantity = body.item.quantity; reprice(row); }
        state.cart.revision++; return route.fulfill({ status: 204, headers });
      }
      if (url.pathname.includes('/promotion')) {
        if (body.code && body.code.toUpperCase() !== 'FIXTURE10') return reply({ title: 'This promo code is invalid or expired.' }, 400);
        const row = state.cart.groups.find(row => url.pathname.includes(row.vendorId)); row.promotionCode = body.code ? body.code.toUpperCase() : null;
        reprice(row); state.cart.revision++; return route.fulfill({ status: 204, headers });
      }
      if (url.pathname.includes('/cart/saved/')) { state.cart.savedItems = []; return route.fulfill({ status: 204, headers }); }
      if (url.pathname.includes('/catalog/products/')) return reply({}, 404);
      return reply([]);
    }
    if (url.origin !== web) return route.fulfill({ status: 204, body: '' });
    const staticPrefix = '/_next/static/';
    const root = url.pathname.startsWith(staticPrefix) ? path.join(build, 'static') : publicDir;
    const relative = decodeURIComponent(url.pathname.startsWith(staticPrefix) ? url.pathname.slice(staticPrefix.length) : url.pathname.slice(1));
    const file = path.resolve(root, relative);
    if ((file.startsWith(root + path.sep)) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      const extension = path.extname(file);
      const mime = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp' }[extension] || 'application/octet-stream';
      return route.fulfill({ contentType: mime, body: fs.readFileSync(file) });
    }
    if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(build, 'server/app/index.html'), 'utf8') });
    return route.fulfill({ status: 404, body: '' });
  });
  const page = await context.newPage();
  if (options.init) await context.addInitScript(options.init);
  const errors = []; page.on('pageerror', error => { errors.push(error.message); console.log(`RUNTIME ${error.message}`); });
  try { await run({ page, context, state }); assert.deepEqual(errors, []); results.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, status: 'FAIL', error: error.message }); console.log(`FAIL ${name}: ${error.message}`); await capture(page, `failure-${name}`); }
  finally { await context.close(); }
}
async function openCart(page) { await page.goto(`${web}/cart`); await page.getByRole('heading', { name: 'Your cart', exact: true }).waitFor(); }
async function address(page) {
  await page.getByLabel('Full name', { exact: true }).fill('Fixture buyer'); await page.getByLabel('Phone', { exact: true }).fill('03001234567');
  await page.getByLabel('Address', { exact: true }).fill('Isolated fixture address'); await page.getByLabel('City', { exact: true }).fill('Lahore');
  await page.getByRole('button', { name: 'Continue to payment' }).click(); await page.getByRole('button', { name: 'Review order' }).click();
}
(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--window-position=20,20', '--window-size=1480,1080'] });
  try {
    await check('vendor-groups-quantities-and-responsive-layout', {}, async ({ page, state }) => {
      await openCart(page); await page.locator('.cart-store').nth(1).waitFor();
      assert.equal(await page.locator('.cart-store').count(), 2);
      await page.getByRole('button', { name: 'Increase quantity for Fixture kurta 1' }).click();
      await page.getByRole('button', { name: 'View cart, 5 items' }).waitFor();
      assert.equal(state.cart.groups[0].pricing.deliveryTotal, 0);
      for (const width of [1440, 768, 390, 320]) { await page.setViewportSize({ width, height: 1000 }); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow at ${width}`); await capture(page, `fixture-cart-${width}`); }
      await page.getByRole('button', { name: 'Open navigation' }).click(); await page.getByRole('button', { name: 'My Cart (5)', exact: true }).waitFor();
    });
    await check('server-promo-field-errors-and-removal', {}, async ({ page, state }) => {
      await openCart(page); const store = page.locator('.cart-store').first(); await store.getByLabel('Promo code').fill('bad'); await store.getByRole('button', { name: 'Apply', exact: true }).click();
      await store.getByRole('alert').filter({ hasText: 'invalid' }).waitFor(); assert.equal(state.cart.groups[0].pricing.total, 2150);
      await store.getByLabel('Promo code').fill('FIXTURE10'); await store.getByRole('button', { name: 'Apply', exact: true }).click();
      await store.getByRole('button', { name: 'Remove code', exact: true }).waitFor(); assert.equal(state.cart.groups[0].pricing.total, 1950);
      await capture(page, 'fixture-promo'); await store.getByRole('button', { name: 'Remove code', exact: true }).click();
      await store.getByRole('button', { name: 'Remove code', exact: true }).waitFor({ state: 'hidden' }); assert.equal(state.cart.groups[0].pricing.total, 2150);
    });
    await check('blocked-lines-retained-and-checkout-disabled', { cart: { revision: 1, groups: [group(1, true)], savedItems: [] } }, async ({ page }) => {
      await openCart(page); await page.getByText('This product is no longer available.', { exact: true }).waitFor(); assert(await page.getByRole('button', { name: 'Checkout this store' }).isDisabled()); await capture(page, 'fixture-blocked');
      await page.getByRole('button', { name: 'Remove', exact: true }).click(); await page.getByRole('heading', { name: 'Your cart is empty' }).waitFor();
    });
    await check('saved-items-persist-and-have-variant-selection', {}, async ({ page }) => {
      await openCart(page); await page.locator('.cart-store').first().getByRole('button', { name: 'Save for later', exact: true }).click();
      await page.locator('.cart-saved').getByRole('heading', { name: 'Fixture kurta 1' }).waitFor(); await page.reload();
      await page.locator('.cart-saved').getByRole('button', { name: 'Choose options' }).waitFor();
      await page.locator('.cart-saved').getByRole('button', { name: 'Remove saved item' }).click(); await page.locator('.cart-saved').waitFor({ state: 'hidden' });
    });
    await check('stale-edit-refreshes-without-losing-other-store', { conflictOnce: true }, async ({ page }) => {
      await openCart(page); await page.getByRole('button', { name: 'Increase quantity for Fixture kurta 1' }).click();
      await page.getByRole('alert').filter({ hasText: 'Your cart changed' }).waitFor(); assert.equal(await page.locator('.cart-store').count(), 2);
      await page.getByRole('button', { name: 'Increase quantity for Fixture kurta 1' }).click(); await page.getByRole('button', { name: 'View cart, 5 items' }).waitFor();
    });
    await check('guest-merge-uses-maximum-and-clears-only-after-ack', { session: null, guest: [{ listingId: id(21), quantity: 3 }] }, async ({ page, state }) => {
      await openCart(page); await page.getByRole('button', { name: 'Sign in to checkout' }).waitFor();
      assert.equal(state.requests.some(row => row.path.endsWith('/merge')), false);
      state.session = customer; state.mergeFailure = true; await page.reload(); await page.getByRole('alert').filter({ hasText: 'temporarily unavailable' }).waitFor();
      assert(await page.evaluate(() => localStorage.getItem('sahulat-guest-cart-v1')));
      state.mergeFailure = false; await page.getByRole('button', { name: 'Try again', exact: true }).click(); await page.locator('.cart-store').nth(1).waitFor();
      assert.equal(state.cart.groups[0].lines[0].quantity, 3); assert.equal(await page.evaluate(() => localStorage.getItem('sahulat-guest-cart-v1')), null);
    });
    await check('lost-order-response-recovers-identical-key-after-reload', { loseFirstResponse: true }, async ({ page, state }) => {
      await page.goto(`${web}/checkout?vendor=${id(1)}`); await page.getByRole('heading', { name: 'Complete your order' }).waitFor(); await address(page);
      await page.getByRole('button', { name: 'Place order', exact: true }).click(); await page.getByRole('button', { name: 'Retry this checkout' }).waitFor();
      assert.equal(state.orders.size, 1); await page.reload(); await page.getByRole('heading', { name: 'Checkout awaiting confirmation' }).waitFor();
      await page.getByRole('button', { name: 'Retry this checkout' }).click(); await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
      const sent = state.requests.filter(row => row.path.endsWith('/checkout')); assert.equal(sent.length, 2); assert.deepEqual(sent[0].body, sent[1].body); assert.equal(state.orders.size, 1);
      await capture(page, 'fixture-order-recovered'); await page.getByRole('button', { name: 'Continue with your cart' }).click(); await page.locator('.cart-store').waitFor(); assert.equal(await page.locator('.cart-store').count(), 1);
      await page.getByRole('button', { name: 'Checkout this store' }).click(); await page.getByRole('heading', { name: 'Complete your order' }).waitFor(); await address(page); await page.getByRole('button', { name: 'Place order', exact: true }).click(); await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor(); assert.equal(state.orders.size, 2);
    });
    await check('disabled-cart-api-is-an-error-never-an-empty-cart', { unavailable: true }, async ({ page }) => {
      await openCart(page); await page.getByRole('alert').filter({ hasText: 'not enabled' }).waitFor(); assert.equal(await page.getByRole('heading', { name: 'Your cart is empty' }).count(), 0); await capture(page, 'fixture-unavailable');
    });
    if (checkoutQa) {
      await check('inline-delivery-errors-step-focus-and-normalized-order', {}, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await page.getByLabel('Full name', { exact: true }).fill(' ');
        await page.getByLabel('Phone', { exact: true }).fill('123'); await page.getByRole('button', { name: 'Continue to payment' }).click();
        await page.getByText('Full name is required.', { exact: true }).waitFor();
        assert.equal(await page.getByLabel('Phone', { exact: true }).getAttribute('aria-invalid'), 'true');
        assert(await page.getByLabel('Full name', { exact: true }).evaluate(element => element === document.activeElement));
        assert.equal(state.requests.filter(row => row.path.endsWith('/checkout')).length, 0);
        await page.getByLabel('Full name', { exact: true }).fill('  Fixture buyer  '); await page.getByLabel('Phone', { exact: true }).fill('03001234567');
        await page.getByLabel('Address', { exact: true }).fill('  Fixture street  '); await page.getByLabel('City', { exact: true }).fill('Lahore');
        await page.getByRole('button', { name: 'Continue to payment' }).click();
        assert(await page.getByRole('main').getByRole('heading', { name: 'Payment', exact: true }).evaluate(element => element === document.activeElement));
        await page.getByRole('button', { name: 'Review order' }).click(); await capture(page, 'checkout-review-desktop');
        assert(await page.getByRole('heading', { name: 'Review your order', exact: true }).evaluate(element => element === document.activeElement));
        await page.getByRole('button', { name: 'Place order', exact: true }).click(); await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
        const body = state.requests.find(row => row.path.endsWith('/checkout')).body;
        assert.equal(body.delivery.name, 'Fixture buyer'); assert.equal(body.delivery.addressLine1, 'Fixture street'); assert.equal(body.delivery.addressLine2, null);
      });
      const saved = { addressId: id(600), label: 'Home', recipientName: 'Saved recipient', phone: '03001234567', addressLine1: 'Saved street', addressLine2: null, city: 'Karachi', province: 'Sindh', postalCode: null, isDefault: true };
      await check('profile-failure-visible-manual-entry-and-retry-preserve-edits', { profileFailure: true, profile: { displayName: 'Fixture buyer', phone: '', addresses: [saved] } }, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await page.getByRole('alert').filter({ hasText: 'Saved addresses could not be loaded' }).waitFor();
        await page.getByLabel('Full name', { exact: true }).fill('Manual recipient'); await page.getByLabel('City', { exact: true }).fill('Lahore');
        state.profileFailure = false; await page.getByRole('button', { name: 'Retry saved addresses' }).click();
        await page.getByRole('button', { name: 'Home · Karachi', exact: true }).waitFor();
        assert.equal(await page.getByLabel('Full name', { exact: true }).inputValue(), 'Manual recipient'); assert.equal(await page.getByLabel('City', { exact: true }).inputValue(), 'Lahore');
        await capture(page, 'checkout-profile-retry');
      });
      let releaseProfile; const profileGate = new Promise(resolve => { releaseProfile = resolve; });
      await check('late-profile-response-does-not-overwrite-a-typed-address', { profileGate, profile: { displayName: 'Fixture buyer', phone: '', addresses: [saved] } }, async ({ page }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await page.getByLabel('Full name', { exact: true }).fill('Typed recipient');
        releaseProfile(); await page.getByRole('button', { name: 'Home · Karachi', exact: true }).waitFor();
        assert.equal(await page.getByLabel('Full name', { exact: true }).inputValue(), 'Typed recipient');
      });
      releaseProfile();
      await check('saved-default-address-selection-and-back-navigation', { profile: { displayName: 'Fixture buyer', phone: '', addresses: [saved, { ...saved, addressId: id(601), label: 'Work', city: 'Lahore', isDefault: false }] } }, async ({ page }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await page.getByRole('button', { name: 'Work · Lahore', exact: true }).waitFor();
        assert.equal(await page.getByLabel('City', { exact: true }).inputValue(), 'Karachi');
        await page.getByRole('button', { name: 'Work · Lahore', exact: true }).click(); await page.getByRole('button', { name: 'Continue to payment' }).click();
        await page.getByRole('button', { name: 'Review order' }).click(); await page.getByRole('button', { name: 'Back', exact: true }).click(); await page.getByRole('button', { name: 'Back', exact: true }).click();
        assert.equal(await page.getByLabel('City', { exact: true }).inputValue(), 'Lahore');
      });
      await check('corrupt-recovery-blocks-new-orders', { init: () => sessionStorage.setItem('sahulat-cart-checkout-v1:00000000-0000-0000-0000-000000000100:00000000-0000-0000-0000-000000000001', 'broken') }, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await page.getByRole('heading', { name: 'Check your checkout', exact: true }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Place order', exact: true }).count(), 0); assert.equal(state.orders.size, 0); await capture(page, 'checkout-corrupt-recovery');
      });
      await check('storage-unavailable-blocks-before-any-order-post', { init: () => { const original = Storage.prototype.setItem; Storage.prototype.setItem = function(key, value) { if (key.startsWith('sahulat-cart-checkout-v1:')) throw new DOMException('Storage unavailable', 'QuotaExceededError'); return original.call(this, key, value); }; } }, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await address(page); await page.getByRole('button', { name: 'Place order', exact: true }).click();
        await page.getByRole('alert').filter({ hasText: 'Enable browser storage' }).waitFor(); assert.equal(state.orders.size, 0);
      });
      await check('confirmed-order-survives-recovery-cleanup-error', { init: () => { const original = Storage.prototype.removeItem; Storage.prototype.removeItem = function(key) { if (key.startsWith('sahulat-cart-checkout-v1:')) throw new DOMException('Storage unavailable', 'SecurityError'); return original.call(this, key); }; } }, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await address(page); await page.getByRole('button', { name: 'Place order', exact: true }).click();
        await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor(); await page.getByRole('alert').filter({ hasText: 'Your order is confirmed' }).waitFor(); assert.equal(state.orders.size, 1);
      });
      await check('definite-validation-rejection-restores-address-editing', { checkoutFailure: 400 }, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await address(page); await page.getByRole('button', { name: 'Place order', exact: true }).click();
        await page.getByRole('button', { name: 'Continue to payment' }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Retry this checkout' }).count(), 0); assert.equal(state.orders.size, 0);
      });
      await check('checkout-review-responsive-and-submit-not-doubled', {}, async ({ page, state }) => {
        await page.goto(`${web}/checkout?vendor=${id(1)}`); await address(page);
        for (const width of [768, 390, 320]) { await page.setViewportSize({ width, height: 1000 }); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); assert(await page.locator('.checkout-steps li').evaluateAll(items => items.every(item => item.getBoundingClientRect().right <= innerWidth)), 'Every checkout step must remain visible'); await capture(page, `checkout-review-${width}`); }
        await page.getByRole('button', { name: 'Place order', exact: true }).evaluate(button => { button.click(); button.click(); });
        await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor(); assert.equal(state.requests.filter(row => row.path.endsWith('/checkout')).length, 1);
      });
    }
  } finally {
    await browser?.close();
    const report = { mode: 'built-artifact-spa-fixtures', visibleBrowser: true, httpServerStarted: false, liveApiVerified: false, liveDatabaseWrites: false, passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, 'results-artifact.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2)); if (report.failed) process.exitCode = 1;
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
