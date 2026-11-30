// Actual isolated production frontend; all backend responses below are browser-local fixtures.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const output = path.resolve(root, '../docs/uat/form-notifications');
const web = 'http://127.0.0.1:3010';
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const stamp = '2026-11-15T10:00:00Z';
const photo = fs.readFileSync(path.join(root, 'public/home/hero-editorial.webp'));
const profile = { userId: id(100), displayName: 'Notification fixture buyer', email: 'fixture@example.invalid', phone: '03001234567', addresses: [], emailVerifiedAt: stamp };
const product = { productId: id(1), name: 'Notification fixture kurta', vendorId: id(20), vendorName: 'Notification fixture store', vendorSlug: 'fixture-store', description: 'Browser-only fixture.', category: 'Kurtas', primaryImageId: null, images: [], specifications: [],
  listings: [{ listingId: id(60), variantId: id(80), variantCode: 'cotton-M', color: 'Green', size: 'M', price: 2490, currency: 'PKR', availability: 'in_stock', availableStock: 12, allowsOffers: true }] };
const order = { orderId: id(110), orderNumber: 'NOTIFICATION-FIXTURE', vendorId: id(20), vendorName: product.vendorName, status: 'completed', paymentMethod: 'cash_on_delivery', paymentStatus: 'cod_due', currency: 'PKR', subtotal: 2490, discountTotal: 0, deliveryTotal: 0, total: 2490, placedAt: stamp, updatedAt: stamp,
  delivery: { name: profile.displayName, phone: profile.phone, addressLine1: 'Browser fixture address', city: 'Lahore' },
  items: [{ orderItemId: id(111), productId: id(1), listingId: id(60), variantId: id(80), itemName: product.name, variantCode: 'cotton-M', quantity: 1, unitPrice: 2490, lineTotal: 2490, discountTotal: 0, currency: 'PKR' }], events: [], reviews: [], shipment: null };
const offer = { offerId: id(130), offerNumber: 'NOTIFICATION-OFFER', productId: id(1), productName: product.name, vendorId: id(20), vendorName: product.vendorName, listingId: id(60), listedPrice: 2490, offeredPrice: 2100, counterPrice: 2300, currency: 'PKR', status: 'countered', roundNo: 1, maxRounds: 3, expiresAt: '2099-11-15T10:00:00Z', createdAt: stamp, updatedAt: stamp, events: [] };
const cart = { revision: 1, savedItems: [], groups: [{ vendorId: id(20), vendorName: product.vendorName, vendorSlug: 'fixture-store', currency: 'PKR', promotionCode: null,
  lines: [{ listingId: id(60), productId: id(1), productName: product.name, quantity: 1, unitPrice: 2490, lineTotal: 2490, availableStock: 12, blockedReason: null, variantLabel: 'Green / M' }],
  pricing: { subtotal: 2490, discountTotal: 0, deliveryTotal: 0, total: 2490, baseDeliveryFee: 0, freeDeliveryThreshold: 2500, promotionCode: null, fingerprint: 'a'.repeat(64) } }] };
const results = [], runtimeErrors = [], requests = [];
let browser, server;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(route, audience) {
  const request = route.request(), url = new URL(request.url()), p = url.pathname;
  if (!p.startsWith('/api/v1/')) return route.continue();
  const headers = { 'access-control-allow-origin': web, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS' };
  const reply = (body, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  requests.push({ path: p, method: request.method() });
  if (p === '/api/v1/auth/me') return reply({ userId: id(100), roles: ['customer'], vendors: audience === 'vendor' ? [{ vendorId: id(20), displayName: product.vendorName, role: 'owner' }] : [] }, audience === 'guest' ? 401 : 200);
  if (p === '/api/v1/auth/recovery-options') return reply({ passwordRecoveryAvailable: false });
  if (p === '/api/v1/auth/login') { await pause(400); return reply({ title: 'Invalid credentials.' }, 401); }
  if (p === '/api/v1/cart') return reply(cart);
  if (p === '/api/v1/account/profile') return reply(profile);
  if (p === '/api/v1/account/followed-stores') return reply([]);
  if (p === '/api/v1/account/notifications') return reply({ items: [{ notificationId: id(150), type: 'order_shipped', title: 'Fixture order update', body: 'Existing inbox card should keep its layout.', targetPath: '/orders', occurredAt: stamp, readAt: null }], nextCursor: null, unreadCount: 1 });
  if (p.endsWith('/notifications/preferences')) return reply({ preferences: [], channels: ['in_app'] });
  if (p === '/api/v1/catalog/categories') return reply([]);
  if (p === '/api/v1/catalog/products') return reply({ items: [], nextAfter: null, totalCount: 0, appliedSort: 'relevance' });
  if (p === `/api/v1/catalog/products/${id(1)}`) return reply(product);
  if (p === `/api/v1/orders/${id(110)}`) return reply(order);
  if (p === `/api/v1/offers/${id(130)}`) return reply(offer);
  if (/\/commerce\/orders$/.test(p)) return reply([{ ...order, status: 'processing' }]);
  if (/\/commerce\/offers$/.test(p)) return reply([{ ...offer, status: 'pending' }]);
  if (/\/commerce\/offer-rules$/.test(p)) return reply({ version: 1, floorPrice: 1900, autoAcceptPrice: 2400, currency: 'PKR', maxRounds: 3 });
  if (/\/vendors\/[^/]+\/catalog\/categories$/.test(p)) return reply([{ categoryId: id(90), name: 'Kurtas', parentId: null }]);
  if (p.endsWith('/readiness')) return reply({ productStatus: 'draft', eligibleListings: 1, unknownStockListings: 0, activeImages: 0, indexedImages: 0, pendingImages: 0, failedImages: 0, observedAt: stamp });
  if (p.endsWith('/publication')) return reply({ hasCategory: true, hasActiveImage: true, hasActiveDefaultVariant: true, hasCompleteListing: true, hasRequiredAttributes: true });
  if (/\/catalog\/categories\/[^/]+\/attributes$/.test(p)) return reply([]);
  if (p.endsWith('/attributes')) return reply({ categoryId: id(90), definitions: [], productValues: [], variantValues: [] });
  if (/\/vendors\/[^/]+\/catalog\/products\/[^/]+$/.test(p)) return reply({ productId: id(1), productName: product.name, description: product.description, productStatus: 'draft', categoryId: id(90), images: [], hasMoreListings: false, listings: product.listings.map(row => ({ ...row, listingStatus: 'active', onHandQuantity: 12, reservedQuantity: 0 })) });
  if (request.method() !== 'GET') return reply({ title: 'Browser fixture rejected mutation.' }, 409);
  return reply({ title: `Missing browser fixture: ${p}` }, 503);
}
async function check(name, audience, run) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  await context.grantPermissions(['local-network-access'], { origin: web });
  await context.route('**/*', route => fixture(route, audience));
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => runtimeErrors.push({ name, message: error.message }));
  page.on('console', event => {
    if (event.type() !== 'error' || /401 \(Unauthorized\)/.test(event.text())) return;
    if (['promotion-rejection', 'vendor-registration-rejection'].includes(name) && /409 \(Conflict\)/.test(event.text())) return;
    runtimeErrors.push({ name, message: event.text() });
  });
  const before = requests.length;
  const open = async route => { await page.goto(web + route, { waitUntil: 'networkidle' }); };
  const toast = () => page.locator('.form-feedback-toast [role="alert"]');
  const inspect = async label => {
    await toast().waitFor();
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      await pause(200);
      const geometry = await page.locator('.form-feedback-toast').first().evaluate(node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, viewport: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth }; });
      assert(geometry.left >= -1 && geometry.right <= geometry.viewport + 1 && geometry.top >= -1 && geometry.bottom <= geometry.height + 1 && geometry.overflow <= geometry.viewport + 1, JSON.stringify(geometry));
      assert.equal(await page.locator('.form-feedback-toast').first().evaluate(node => getComputedStyle(node).animationName), 'none');
      await page.screenshot({ path: path.join(output, `${name}-${label}-${width}.png`), fullPage: true });
    }
  };
  try {
    await run({ page, open, toast, inspect });
    if (!['server-login-error', 'late-login-error-after-navigation', 'promotion-rejection', 'vendor-registration-rejection'].includes(name)) assert(!requests.slice(before).some(request => !['GET', 'OPTIONS'].includes(request.method)), 'Invalid submission must not reach a business mutation');
    results.push({ name, status: 'PASS' }); console.log('PASS ' + name);
  } catch (error) { results.push({ name, status: 'FAIL', error: error.message }); console.log('FAIL ' + name + ': ' + error.message); }
  finally { await context.close(); }
}
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const log = fs.openSync(path.join(output, 'preview-server.log'), 'w');
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3010'], { cwd: root, env: { ...process.env, SAHULAT_UI_PREVIEW: '1' }, stdio: ['ignore', log, log], windowsHide: true });
  let ready = false;
  for (let n = 0; n < 60; n++) { if (server.exitCode !== null) throw new Error('Isolated server exited.'); try { if ((await fetch(web)).status === 200) { ready = true; break; } } catch {} await pause(500); }
  assert(ready, 'Isolated frontend must be ready');
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  await check('login-validation-repeat-dismiss', 'guest', async ({ page, open, toast, inspect }) => {
    await open('/login'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await toast().getByText('Enter a valid email address.', { exact: true }).waitFor();
    assert(await page.locator('#auth-email-error').evaluate(node => getComputedStyle(node).position === 'absolute' && getComputedStyle(node).width === '1px'));
    assert.equal(await page.getByLabel('Email', { exact: true }).getAttribute('aria-invalid'), 'true');
    await inspect('invalid');
    await page.getByRole('button', { name: 'Dismiss notification' }).focus(); await page.keyboard.press('Enter'); assert.equal(await toast().count(), 0);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await toast().waitFor();
    assert.equal(await page.locator('.form-feedback-toast').count(), 1);
  });
  await check('signup-error-summary-and-navigation', 'guest', async ({ page, open, toast, inspect }) => {
    await open('/signup'); await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await toast().waitFor(); assert.equal(await toast().locator('li').count(), 4); await inspect('summary');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await page.waitForURL(web + '/login'); assert.equal(await toast().count(), 0);
  });
  await check('server-login-error', 'guest', async ({ page, open, toast, inspect }) => {
    await open('/login'); await page.getByLabel('Email', { exact: true }).fill(profile.email); await page.getByLabel('Password', { exact: true }).fill('fixture-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await toast().getByText('Invalid credentials.', { exact: true }).waitFor(); await inspect('rejected');
    assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), profile.email);
  });
  await check('account-profile-and-address', 'customer', async ({ page, open, toast, inspect }) => {
    await open('/account'); await page.getByText('Display name', { exact: true }).locator('..').locator('input').fill('');
    await page.getByRole('button', { name: 'Save profile', exact: true }).click(); await toast().waitFor(); await inspect('profile');
    await page.getByRole('button', { name: 'Save address', exact: true }).click(); await toast().waitFor(); await inspect('address');
    assert(await page.getByLabel('Address line 1', { exact: true }).evaluate(node => node === document.activeElement));
  });
  await check('late-login-error-after-navigation', 'guest', async ({ page, open, toast }) => {
    await open('/login'); await page.getByLabel('Email', { exact: true }).fill(profile.email); await page.getByLabel('Password', { exact: true }).fill('fixture-password');
    const pending = page.waitForRequest(request => request.url().endsWith('/api/v1/auth/login'));
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await pending;
    await page.getByRole('button', { name: /Back to shop/ }).click(); await page.waitForURL(web + '/'); await pause(600);
    assert.equal(await toast().count(), 0, 'An old form request must not notify on another page');
  });
  await check('checkout-address', 'customer', async ({ page, open, toast, inspect }) => {
    await open(`/checkout?vendor=${id(20)}`); await page.getByRole('button', { name: /Continue to payment/ }).click(); await toast().waitFor(); await inspect('address');
    assert.equal(await page.locator('.checkout-steps [aria-current="step"]').innerText(), '1\nAddress');
  });
  await check('purchase-review', 'customer', async ({ page, open, toast, inspect }) => {
    await open(`/orders/${id(110)}`); await page.getByRole('button', { name: 'Submit review', exact: true }).click(); await toast().waitFor(); assert.equal(await toast().locator('li').count(), 2); await inspect('review');
  });
  await check('buyer-counter', 'customer', async ({ page, open, toast, inspect }) => {
    await open(`/account/offers/${id(130)}`); await page.getByRole('button', { name: 'Send counter', exact: true }).click(); await toast().waitFor(); await inspect('counter');
  });
  await check('search-price-validation', 'customer', async ({ page, open, toast, inspect }) => {
    await open('/search?q=kurta'); await page.getByLabel('Minimum price (PKR)', { exact: true }).fill('3000'); await page.getByLabel('Maximum price (PKR)', { exact: true }).fill('1000');
    await page.getByRole('heading', { name: 'kurta', exact: true }).click(); await toast().waitFor(); await inspect('price-range');
    assert(await page.locator('#search-filters button').filter({ hasText: 'Apply price range' }).isDisabled());
  });
  await check('promotion-rejection', 'customer', async ({ page, open, toast, inspect }) => {
    await open('/cart'); await page.getByLabel('Promo code', { exact: true }).fill('FIXTURE'); await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await toast().getByText('Browser fixture rejected mutation.', { exact: true }).waitFor(); await inspect('promotion');
  });
  await check('vendor-tracking', 'vendor', async ({ page, open, toast, inspect }) => {
    await open('/vendor/orders'); await page.getByRole('button', { name: 'Save tracking', exact: true }).click(); await toast().waitFor(); assert.equal(await toast().locator('li').count(), 2); await inspect('tracking');
  });
  await check('vendor-counter-and-rules', 'vendor', async ({ page, open, toast, inspect }) => {
    await open('/vendor/offers'); await page.getByRole('button', { name: 'Send counter', exact: true }).click(); await toast().waitFor(); await inspect('counter');
    await page.getByLabel('Private floor price (PKR)', { exact: true }).fill('9999'); await page.getByRole('button', { name: 'Save new rules version', exact: true }).click(); await toast().waitFor(); await inspect('rules');
  });
  await check('native-registration', 'guest', async ({ page, open, toast, inspect }) => {
    await open('/vendor/register'); await page.getByRole('button', { name: 'Submit application', exact: true }).click(); await toast().waitFor(); assert.equal(await toast().locator('li').count(), 4); await inspect('required');
  });
  await check('native-offer-dialog-top-layer', 'customer', async ({ page, open, toast, inspect }) => {
    await open(`/product/${id(1)}`); await page.locator('.product-variant-picker button').first().click(); await page.getByRole('button', { name: 'Make an Offer', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Make an Offer', exact: true }); await dialog.getByRole('button', { name: 'Review offer', exact: true }).click(); await toast().waitFor();
    assert.equal(await dialog.locator('.form-feedback-toast').count(), 1); await inspect('required'); await page.keyboard.press('Escape'); assert(await dialog.isHidden());
  });
  await check('notification-inbox-layout-preserved', 'customer', async ({ page, open, toast }) => {
    await open('/account/notifications');
    const card = page.locator('.notification-list .notification-card'); await card.waitFor();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 }); await pause(200);
      assert.equal(await card.evaluate(node => getComputedStyle(node).display), 'block');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    assert.equal(await toast().count(), 0);
  });
  await check('vendor-stock-and-image-validation', 'vendor', async ({ page, open, toast, inspect }) => {
    await open(`/vendor/${id(20)}/products/${id(1)}`);
    const stock = page.getByRole('region', { name: 'Update listing stock', exact: true });
    await stock.getByLabel('On-hand quantity', { exact: true }).fill('0'); await stock.getByRole('button', { name: 'Save stock', exact: true }).click();
    await toast().getByText('Zero stock cannot be marked in stock.', { exact: true }).waitFor(); await inspect('zero-stock');
    await page.getByRole('button', { name: 'Dismiss notification', exact: true }).click();
    await page.getByLabel('Choose image', { exact: true }).setInputFiles({ name: 'oversized-vendor-image.webp', mimeType: 'image/webp', buffer: Buffer.concat([photo, Buffer.alloc(5 * 1024 * 1024)]) });
    await page.getByRole('button', { name: 'Upload image', exact: true }).click(); await toast().getByText('Choose a JPEG or PNG image no larger than 5 MB.', { exact: true }).waitFor(); await inspect('invalid-image');
  });
  await check('vendor-registration-rejection', 'guest', async ({ page, open, toast, inspect }) => {
    await open('/vendor/register'); await page.getByLabel('Contact name', { exact: true }).fill('Fixture contact'); await page.getByLabel('Atelier / store name', { exact: true }).fill('Fixture store');
    await page.getByLabel('Email', { exact: true }).fill(profile.email); await page.getByLabel('Password', { exact: true }).fill('fixture-password');
    await page.getByRole('button', { name: 'Submit application', exact: true }).click(); await toast().getByText('Browser fixture rejected mutation.', { exact: true }).waitFor(); await inspect('rejected');
  });
})().catch(error => results.push({ name: 'harness', status: 'FAIL', error: error.stack })).finally(async () => {
  await browser?.close();
  if (server && server.exitCode === null) { server.kill(); await Promise.race([new Promise(resolve => server.once('exit', resolve)), pause(4000)]); }
  const report = { method: 'Actual isolated production frontend and installed Chrome; browser-only fixtures, no live database writes or OS push permissions.', passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, runtimeErrors, results };
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, runtimeErrors: runtimeErrors.length }));
  process.exitCode = report.failed || runtimeErrors.length ? 1 : 0;
});
