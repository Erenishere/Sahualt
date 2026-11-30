// Visual contract checks against the actual built routes. All API data is an isolated browser fixture.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const stage = process.env.UI_STAGE || 'baseline';
const web = 'http://127.0.0.1:3010';
const api = 'http://localhost:5272';
const output = path.resolve(root, '../docs/uat/premium-ui', stage);
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const photo = fs.readFileSync(path.join(root, 'public/home/hero-editorial.webp'));
const now = '2026-11-14T10:00:00Z';
const products = ['Embroidered cotton kurta', 'Everyday lawn co-ord', 'Handcrafted ceramic vase', 'Textured cotton throw', 'Everyday crossbody bag', 'Classic festive kurta'].map((name, n) => ({
  productId: id(n + 1), name: `UI fixture ${name}`, vendorId: id(20), vendorName: 'Local Atelier (visual preview)', vendorSlug: 'local-atelier',
  category: n === 2 ? 'Home' : 'Kurtas', startingPrice: 2490 + n * 550, currency: 'PKR', availability: 'in_stock', availableStock: 12,
  allowsOffers: true, primaryImageId: id(40 + n), matchedListingId: id(60 + n), matchedVariantId: id(80 + n), matchedSize: 'M', matchedColor: 'Green',
}));
const categories = [{ categoryId: id(90), name: 'Kurtas', slug: 'kurta', parentId: null }, { categoryId: id(91), name: 'Home & living', slug: 'home', parentId: null }, { categoryId: id(92), name: 'Bags & accessories', slug: 'bags', parentId: null }];
const detail = { ...products[0], description: 'Isolated visual fixture. Cotton with tonal embroidery, designed for everyday wear.\nPublished details remain visible alongside price, variants and stock.',
  vendorDescription: 'Isolated visual fixture for a local store.', images: [40, 41, 42].map(n => ({ imageId: id(n) })),
  listings: ['S', 'M', 'L'].map((size, n) => ({ listingId: id(60 + n), variantId: id(80 + n), variantCode: `cotton-${size}`, sku: `UI-${size}`, color: 'Green', size, price: 2490, currency: 'PKR', availability: 'in_stock', availableStock: 12, allowsOffers: true })),
  specifications: [{ key: 'fabric', name: 'Fabric', value: 'Cotton', variantId: null }, { key: 'occasion', name: 'Occasion', value: 'Everyday', variantId: null }],
};
const profile = { userId: id(100), email: 'visual-fixture@example.invalid', displayName: 'UI fixture shopper', phone: '03001234567', emailVerifiedAt: now,
  addresses: [{ addressId: id(101), label: 'Home', recipientName: 'UI fixture shopper', phone: '03001234567', addressLine1: 'Isolated fixture address', addressLine2: null, city: 'Lahore', province: 'Punjab', postalCode: '54000', isDefault: true, updatedAt: now }] };
const cart = { revision: 1, savedItems: [{ productId: id(1), productName: products[0].name, vendorName: products[0].vendorName, vendorId: id(20), vendorSlug: products[0].vendorSlug, imageId: id(40), available: true, startingPrice: 2490 }], groups: [0, 1].map(n => ({ vendorId: id(20 + n), vendorName: n ? 'UI fixture studio' : 'UI fixture local store', vendorSlug: 'fashion-uat', currency: 'PKR', acceptedOfferId: null, promotionCode: null, pricingError: null,
  lines: [{ listingId: id(60 + n), productId: id(1 + n), vendorId: id(20 + n), productName: products[n].name, vendorName: products[n].vendorName, vendorSlug: 'fashion-uat', variantLabel: 'Green / M', imageId: id(40 + n), quantity: 1, unitPrice: products[n].startingPrice, lineTotal: products[n].startingPrice, availableStock: 12, blockedReason: null, acceptedOfferId: null }],
  pricing: { subtotal: products[n].startingPrice, discountTotal: 0, deliveryTotal: 0, total: products[n].startingPrice, baseDeliveryFee: 0, freeDeliveryThreshold: 2500, promotionCode: null, fingerprint: 'a'.repeat(64) },
})) };
const order = { orderId: id(110), orderNumber: 'UI-FIXTURE-ORDER', customerUserId: id(100), vendorId: id(20), vendorName: 'UI fixture local store', status: 'completed', paymentMethod: 'cash_on_delivery', paymentStatus: 'cod_due', currency: 'PKR', subtotal: 2490, discountTotal: 0, deliveryTotal: 0, total: 2490, delivery: { name: profile.displayName, phone: profile.phone, addressLine1: 'Isolated fixture address', addressLine2: null, city: 'Lahore', province: 'Punjab', postalCode: '54000' }, placedAt: now, updatedAt: now,
  items: [{ orderItemId: id(111), listingId: id(60), productId: id(1), variantId: id(80), itemName: products[0].name, variantCode: 'cotton-M', sku: 'UI-M', unitPrice: 2490, currency: 'PKR', quantity: 1, discountTotal: 0, lineTotal: 2490 }],
  events: ['placed', 'confirmed', 'processing', 'shipped', 'completed'].map((status, n) => ({ eventId: id(120 + n), status, occurredAt: now, source: 'live' })),
  shipment: { courier: 'UI fixture courier', trackingNumber: 'UI-TRACKING', updatedAt: now }, reviews: [], codCollectedAt: null };
const offer = { offerId: id(130), offerNumber: 'UI-FIXTURE-OFFER', listingId: id(60), productId: id(1), productName: products[0].name, vendorId: id(20), vendorName: products[0].vendorName, listedPrice: 2490, offeredPrice: 2100, counterPrice: 2300, currency: 'PKR', status: 'countered', customerMessage: 'Isolated visual fixture.', expiresAt: '2099-11-15T10:00:00Z', createdAt: now, updatedAt: now, roundNo: 1, maxRounds: 3, events: [] };
const catalogItem = { productId: id(1), productName: products[0].name, productStatus: 'draft', hasCategory: true, hasRequiredAttributes: true, hasActiveImage: true, hasActiveDefaultVariant: true, hasCompleteListing: true };
const store = { vendorId: id(20), displayName: products[0].vendorName, slug: 'fashion-uat', description: detail.vendorDescription, allowCustomerOffers: true };
const screens = {
  home: [['home', '/', 'customer']],
  search: [['search', '/search?q=kurta', 'customer'], ['store', '/shop/fashion-uat', 'customer']],
  product: [['product', `/product/${id(1)}`, 'customer']],
  cart: [['cart', '/cart', 'customer'], ['saved', '/account/saved', 'customer']],
  checkout: [['checkout', `/checkout?vendor=${id(20)}`, 'customer']],
  orders: [['orders', '/orders', 'customer'], ['order-detail', `/orders/${id(110)}`, 'customer'], ['offers', '/account/offers', 'customer'], ['offer-detail', `/account/offers/${id(130)}`, 'customer'], ['account', '/account', 'customer'], ['notifications', '/account/notifications', 'customer'], ['login', '/login', 'guest'], ['signup', '/signup', 'guest']],
  vendor: [['vendor-overview', '/vendor', 'vendor'], ['vendor-catalog', '/vendor/catalog', 'vendor'], ['vendor-editor', `/vendor/${id(20)}/products/${id(1)}`, 'vendor'], ['vendor-orders', '/vendor/orders', 'vendor'], ['vendor-offers', '/vendor/offers', 'vendor'], ['vendor-analytics', '/vendor/analytics', 'vendor'], ['vendor-settings', '/vendor/settings', 'vendor'], ['vendor-assistant', '/vendor/assistant', 'vendor'], ['vendor-team', '/vendor/team', 'vendor'], ['vendor-invitations', '/vendor/invitations', 'vendor'], ['vendor-register', '/vendor/register', 'guest']],
  admin: [['admin-overview', '/admin', 'admin'], ['admin-users', '/admin/users', 'admin'], ['admin-vendors', '/admin/vendors', 'admin']],
};
const results = [], interactions = [], runtimeErrors = [], expectedNetworkErrors = [], unknownApi = [];
let browser, server;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(route, audience, state) {
  const request = route.request(), url = new URL(request.url()), p = url.pathname;
  const headers = { 'access-control-allow-origin': web, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS' };
  const reply = (body, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
  if (state === 'error' && ['/api/v1/catalog/products', '/api/v1/cart'].includes(p)) return reply({ title: 'Isolated visual fixture: service unavailable. Retry remains available.' }, 503);
  if (p.includes('/images/')) return route.fulfill({ status: 200, headers, contentType: 'image/webp', body: photo });
  if (p === '/api/v1/auth/me') return reply({ userId: id(100), roles: audience === 'admin' ? ['admin'] : ['customer'], vendors: audience === 'vendor' ? [{ vendorId: id(20), displayName: store.displayName, role: 'owner' }] : [] }, audience === 'guest' ? 401 : 200);
  if (p === '/api/v1/auth/logout') return route.fulfill({ status: 204, headers });
  if (p === '/api/v1/catalog/categories' || /\/vendors\/[^/]+\/catalog\/categories$/.test(p)) return reply(categories);
  if (/\/categories\/[^/]+\/attributes$/.test(p)) return reply([]);
  if (p === '/api/v1/catalog/products') return reply({ items: state === 'empty' ? [] : products, nextAfter: null, totalCount: state === 'empty' ? 0 : products.length, appliedSort: url.searchParams.get('sort') || 'relevance' });
  if (p === `/api/v1/catalog/products/${id(1)}`) return reply(detail);
  if (p.startsWith('/api/v1/stores/')) return reply(store);
  if (p === '/api/v1/cart' || p === '/api/v1/cart/preview') return reply(state === 'empty' ? { revision: 1, groups: [], savedItems: [] } : cart);
  if (p === '/api/v1/account/profile') return reply(profile);
  if (p === '/api/v1/account/followed-stores') return reply([{ ...store, available: true, followedAt: now }]);
  if (p.endsWith('/notifications/preferences')) return reply({ preferences: [{ eventType: 'order_status_changed', channel: 'in_app', enabled: true }], channels: ['in_app'] });
  if (p === '/api/v1/account/notifications') return reply({ items: [{ notificationId: id(140), type: 'order_status_changed', title: 'UI fixture order update', body: 'An isolated notification used to verify the notification layout.', targetPath: `/orders/${id(110)}`, occurredAt: now, readAt: null }], nextCursor: null, unreadCount: 1 });
  if (p === '/api/v1/orders') return reply(state === 'empty' ? [] : [order]);
  if (p === `/api/v1/orders/${id(110)}`) return reply(order);
  if (p === '/api/v1/offers') return reply(state === 'empty' ? [] : [offer]);
  if (p === `/api/v1/offers/${id(130)}`) return reply(offer);
  if (/\/vendors\/[^/]+\/commerce\/summary$/.test(p)) return reply({ pendingOffers: 4, openOrders: 12, lowStockListings: 3, unknownStockListings: 2 });
  if (/\/vendors\/[^/]+\/commerce\/orders$/.test(p)) return reply([order]);
  if (/\/vendors\/[^/]+\/commerce\/offers$/.test(p)) return reply([offer]);
  if (p.endsWith('/commerce/offer-rules')) return reply({ ruleId: id(150), version: 1, floorPrice: 1900, autoAcceptPrice: 2400, currency: 'PKR', validFrom: now, maxRounds: 3 });
  if (p.endsWith('/commerce/analytics')) return reply({ periodDays: 30, ordersPlaced: 24, ordersCompleted: 18, revenue: [{ currency: 'PKR', amount: 44820 }], averageOrderValue: [{ currency: 'PKR', amount: 2490 }], offersReceived: 12, offersAccepted: 8, offersConverted: 6, topProducts: [{ productId: id(1), name: products[0].name, currency: 'PKR', quantity: 18, revenue: 44820 }] });
  if (/\/vendors\/[^/]+\/settings$/.test(p)) return reply(store);
  if (p.endsWith('/setup')) return reply({ hasProfile: true, products: 24, publishedProducts: 18, eligibleListings: 18, indexedImages: 18, failedImages: 0, observedAt: now });
  if (p.endsWith('/team')) return reply([]);
  if (p === '/api/v1/vendor-invitations') return reply([]);
  if (/\/vendors\/[^/]+\/catalog\/products$/.test(p)) return reply({ items: [catalogItem], nextAfter: null });
  if (p.endsWith('/readiness')) return reply({ productStatus: 'draft', eligibleListings: 1, unknownStockListings: 0, activeImages: 3, indexedImages: 3, pendingImages: 0, failedImages: 0, observedAt: now });
  if (p.endsWith('/publication')) return reply(catalogItem);
  if (p.endsWith('/attributes')) return reply({ productValues: [], variants: [], variantValues: [], definitions: [] });
  if (/\/vendors\/[^/]+\/catalog\/products\/[^/]+$/.test(p)) return reply({ ...catalogItem, description: detail.description, categoryId: id(90), listings: detail.listings.map(row => ({ ...row, listingStatus: 'active', onHandQuantity: 12, reservedQuantity: 0 })), hasMoreListings: false, images: detail.images.map(row => ({ ...row, mimeType: 'image/webp', width: 800, height: 1000, isPrimary: row.imageId === id(40) })) });
  if (p === '/api/v1/admin/summary') return reply({ registeredVendors: 24, activeListings: 186, registeredUsers: 420, pendingVendors: 2, recentActivity: [{ activityId: id(170), entityType: 'vendor', entityId: id(20), action: 'UI fixture vendor approved', vendorId: id(20), createdAt: now }] });
  if (p === '/api/v1/admin/users') return reply([{ userId: id(100), email: profile.email, displayName: profile.displayName, status: 'active', createdAt: now, roles: ['customer'] }]);
  if (p === '/api/v1/admin/vendors') return reply([{ ...store, status: 'active', createdAt: now, activeMembers: 2, productCount: 24 }]);
  unknownApi.push(`${request.method()} ${p}`);
  return reply({ title: 'Unspecified isolated UI fixture route.' }, 503);
}
(async () => {
  fs.mkdirSync(output, { recursive: true });
  const stdout = fs.openSync(path.join(output, 'preview-server.log'), 'w');
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3010'], { cwd: root, env: { ...process.env, SAHULAT_UI_PREVIEW: '1' }, stdio: ['ignore', stdout, stdout], windowsHide: true });
  let ready = false;
  for (let n = 0; n < 60; n++) { if (server.exitCode !== null) throw new Error('Isolated UI server exited.'); try { if ((await fetch(web)).status === 200) { ready = true; break; } } catch {} await pause(500); }
  assert(ready, 'Isolated UI server must be ready');
  browser = await chromium.launch({ channel: 'chrome', headless: process.env.UI_HEADLESS === '1' });
  const selected = stage === 'baseline' || stage === 'all' ? Object.values(screens).flat() : screens[stage];
  assert(selected, `Unknown screen stage ${stage}`);
  for (const [name, pathname, audience] of selected) {
    let viewState = 'ready', loadingGate, releaseLoading = () => {};
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.grantPermissions(['local-network-access'], { origin: web });
    await context.route(`${api}/**`, async route => {
      const requestedState = viewState;
      if (requestedState === 'loading' && ['/api/v1/catalog/products', '/api/v1/cart'].includes(new URL(route.request().url()).pathname)) await loadingGate;
      return fixture(route, audience, requestedState === 'loading' ? 'ready' : requestedState);
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => runtimeErrors.push({ screen: name, message: error.message }));
    page.on('console', event => {
      if (event.type() !== 'error' || /401 \(Unauthorized\)/.test(event.text())) return;
      const target = viewState === 'error' && /503 \(Service Unavailable\)/.test(event.text()) ? expectedNetworkErrors : runtimeErrors;
      target.push({ screen: name, message: event.text() });
    });
    try {
      const response = await page.goto(web + pathname, { waitUntil: 'networkidle' });
      assert.equal(response.status(), 200, `${name} must render its existing route`);
      await page.locator('main').first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const width of stage === 'baseline' ? [1440, 390] : [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: width > 1000 ? 1000 : 900 });
        await page.evaluate(() => scrollTo(0, 0));
        await pause(150);
        const metrics = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, bodyFont: getComputedStyle(document.body).fontFamily, headingFont: document.querySelector('h1') ? getComputedStyle(document.querySelector('h1')).fontFamily : null, headings: [...document.querySelectorAll('h1,h2')].map(node => node.textContent.trim()), overflow: [...document.querySelectorAll('main *,header *')].filter(node => { const r = node.getBoundingClientRect(); return r.width > 0 && (r.left < -1 || r.right > innerWidth + 1) && !['absolute', 'fixed'].includes(getComputedStyle(node).position); }).slice(0, 8).map(node => `${node.tagName}.${String(node.className).slice(0, 120)}`) }));
        await page.screenshot({ path: path.join(output, `${name}-${width}.png`), fullPage: true });
        assert(metrics.document <= metrics.viewport + 1, `${name} overflow at ${width}: ${JSON.stringify(metrics.overflow)}`);
        if (stage !== 'baseline') assert(/Manrope/i.test(metrics.bodyFont), `Expected Manrope body: ${metrics.bodyFont}`);
        if (stage !== 'baseline' && metrics.headingFont) assert(/Archivo/i.test(metrics.headingFont), `Expected Archivo heading: ${metrics.headingFont}`);
        if (stage !== 'baseline') {
          const invisibleActions = await page.locator('main .primary').evaluateAll(nodes => nodes.filter(node => node.getBoundingClientRect().width && getComputedStyle(node).color === getComputedStyle(node).backgroundColor).map(node => node.textContent.trim()));
          assert.deepEqual(invisibleActions, [], 'Primary action text must remain visible');
        }
        results.push({ screen: name, width, status: 'PASS', ...metrics });
      }
      if (stage !== 'baseline') {
        const verifyInteractiveLayout = async label => {
          await page.evaluate(() => scrollTo(0, 0));
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: ${label} must fit the viewport`);
          await page.screenshot({ path: path.join(output, `${name}-${label}-${page.viewportSize().width}.png`), fullPage: true });
          interactions.push({ screen: name, check: label, width: page.viewportSize().width, status: 'PASS' });
        };
        if (name === 'home') {
          await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
          assert(await page.getByRole('navigation', { name: 'Marketplace navigation' }).isVisible());
          await verifyInteractiveLayout('mobile-menu');
          await page.keyboard.press('Escape');
          assert.equal(await page.getByRole('button', { name: 'Open navigation', exact: true }).getAttribute('aria-expanded'), 'false');
          await page.getByRole('button', { name: 'Search by image', exact: true }).click();
          const imageDialog = page.getByRole('dialog', { name: 'Search by Image', exact: true });
          assert(await imageDialog.isVisible());
          const imageAction = imageDialog.getByRole('button', { name: 'Find similar products', exact: true });
          assert(await imageAction.isDisabled());
          await verifyInteractiveLayout('image-dialog-empty');
          await imageDialog.locator('input[type="file"]').setInputFiles({ name: 'isolated-visual-preview.webp', mimeType: 'image/webp', buffer: photo });
          await imageDialog.getByAltText('Uploaded preview').waitFor();
          assert(await imageAction.isEnabled());
          await verifyInteractiveLayout('image-dialog-selected');
          await imageDialog.getByRole('button', { name: 'Remove image', exact: true }).click();
          assert(await imageAction.isDisabled());
          await imageDialog.locator('input[type="file"]').setInputFiles({ name: 'invalid-visual-preview.txt', mimeType: 'text/plain', buffer: Buffer.from('Invalid image fixture') });
          assert(await imageDialog.getByRole('alert').isVisible());
          assert(await imageAction.isDisabled());
          await verifyInteractiveLayout('image-dialog-invalid-file');
          await page.keyboard.press('Escape');
          assert(await imageDialog.isHidden());
        }
        if (name === 'search') {
          assert.equal(await page.locator('.cards .card').count(), 6);
          await page.getByRole('button', { name: /^Filters/ }).click();
          assert(await page.locator('#search-filters').isVisible());
          await verifyInteractiveLayout('expanded-filters');
        }
        if (name === 'product') {
          assert(await page.getByRole('button', { name: 'Add to cart', exact: true }).isDisabled());
          await page.locator('.product-variant-picker button').first().click();
          assert(await page.getByRole('button', { name: 'Add to cart', exact: true }).isEnabled());
          await page.getByRole('tab', { name: 'Specifications', exact: true }).click();
          assert(await page.locator('#product-panel-1').isVisible());
          assert(await page.locator('#product-panel-0').isHidden());
          await verifyInteractiveLayout('selected-variant-specifications');
          await page.getByRole('button', { name: 'Enlarge product photo 1', exact: true }).click();
          assert(await page.locator('.product-zoom-dialog').isVisible());
          await verifyInteractiveLayout('photo-zoom');
          await page.keyboard.press('Escape');
          assert(await page.locator('.product-zoom-dialog').isHidden());
        }
        if (name === 'checkout') {
          await page.getByRole('button', { name: /Home.*Lahore/ }).click();
          await page.getByRole('button', { name: /Continue to payment/ }).click();
          assert(await page.locator('.checkout-page').getByRole('heading', { name: 'Payment', exact: true }).isVisible());
          assert(await page.locator('.checkout-page').getByRole('heading', { name: 'Delivery address', exact: true, includeHidden: true }).isHidden());
          await verifyInteractiveLayout('payment-step');
          await page.getByRole('button', { name: /Review order/ }).click();
          assert(await page.getByRole('button', { name: 'Place order', exact: true }).isEnabled());
          await verifyInteractiveLayout('review-step');
          await page.setViewportSize({ width: 1440, height: 1000 });
          await verifyInteractiveLayout('review-step');
        }
        if (name === 'vendor-overview' || name === 'admin-overview') {
          const audienceLabel = name === 'vendor-overview' ? 'Vendor navigation' : 'Admin navigation';
          const toggle = page.getByRole('button', { name: `Open ${audienceLabel.toLowerCase()}`, exact: true });
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          await toggle.click();
          const menu = page.getByRole('navigation', { name: audienceLabel, exact: true });
          assert(await menu.isVisible());
          await verifyInteractiveLayout('mobile-menu');
          await menu.getByRole('link').first().focus();
          await page.keyboard.press('Escape');
          assert(await menu.isHidden());
          assert(await toggle.evaluate(node => node === document.activeElement), 'Escape returns focus to menu toggle');
        }
        if (stage === 'all' && ['home', 'search', 'cart'].includes(name)) {
          for (const state of ['empty', 'error']) {
            viewState = state;
            await page.reload({ waitUntil: 'networkidle' });
            if (state === 'empty') {
              assert.equal(await page.locator('.cards .card, .cart-store').count(), 0);
              assert(await page.getByRole('heading', { name: name === 'home' ? 'No available products to feature yet.' : name === 'search' ? 'No matching products' : 'Your cart is empty', exact: true }).isVisible());
            } else assert(await page.locator('main [role="alert"]').first().isVisible());
            for (const width of [1440, 390]) {
              await page.setViewportSize({ width, height: 1000 });
              await verifyInteractiveLayout(state);
            }
          }
          viewState = 'loading';
          loadingGate = new Promise(resolve => { releaseLoading = resolve; });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.locator('main [role="status"]').first().waitFor({ state: 'visible' });
          await verifyInteractiveLayout('loading');
          viewState = 'ready'; releaseLoading();
          await page.waitForLoadState('networkidle');
        }
      }
      console.log(`PASS ${name}: responsive routes and screenshots`);
    } catch (error) {
      results.push({ screen: name, status: 'FAIL', message: error.message });
      console.log(`FAIL ${name}: ${error.message}`);
    } finally { releaseLoading(); await context.close(); }
  }
})().catch(error => results.push({ screen: 'harness', status: 'FAIL', message: error.stack })).finally(async () => {
  await browser?.close();
  if (server && server.exitCode === null) { server.kill(); await Promise.race([new Promise(resolve => server.once('exit', resolve)), pause(4000)]); }
  const report = { stage, testedAt: new Date().toISOString(), method: 'Actual isolated production frontend, installed Chrome, labelled browser-only API fixtures; no database writes or existing service changes.', passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, runtimeErrors, expectedNetworkErrors, unknownApi: [...new Set(unknownApi)], interactions, results };
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, runtimeErrors: runtimeErrors.length, unknownApi: report.unknownApi }));
  process.exitCode = report.failed || runtimeErrors.length || unknownApi.length ? 1 : 0;
});
