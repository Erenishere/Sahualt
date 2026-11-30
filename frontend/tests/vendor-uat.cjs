// Real local UAT; no successful API/model responses are mocked.
// Uses private demo credentials. Creates a private draft and a test recipient,
// then archives the draft and revokes the membership. Never publishes fixtures.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'docs/uat');
fs.mkdirSync(output, { recursive: true });
const results = [];
const sensitive = [];
const clean = value => sensitive.reduce((text, secret) => secret ? text.split(secret).join('[REDACTED]') : text, String(value));
async function test(id, story, expected, work) {
  const started = Date.now();
  try {
    const actual = await work();
    results.push({ id, story, expected, status: 'PASS', actual: actual || 'Expected behavior observed', durationMs: Date.now() - started });
  } catch (error) {
    results.push({ id, story, expected, status: 'FAIL', actual: clean(error.message).slice(0, 900), durationMs: Date.now() - started });
  }
  console.log(`${results.at(-1).status} ${id} ${story}`);
}
function blocked(id, story, reason) { results.push({ id, story, expected: 'Complete the successful end-to-end user journey', status: 'BLOCKED', actual: reason }); }
async function api(context, method, route, body) {
  const options = { method, headers: { Origin: 'http://localhost:3000' }, timeout: 100000 };
  if (body !== undefined) options.data = body;
  let response = await context.request.fetch('http://localhost:5272' + route, options);
  if (response.status() === 429) {
    console.log('Waiting for the configured rate-limit window; limits remain enabled.');
    await new Promise(resolve => setTimeout(resolve, 61000));
    response = await context.request.fetch('http://localhost:5272' + route, options);
  }
  const raw = await response.text();
  let value = null;
  try { value = raw ? JSON.parse(raw) : null; } catch { /* Status checks handle non-JSON errors. */ }
  return { status: response.status(), value };
}
function status(response, expected) { assert.equal(response.status, expected, `HTTP ${response.status}; expected ${expected}`); return response.value; }

(async () => {
  const accounts = JSON.parse(fs.readFileSync(path.join(root, 'backend/.local-demo-vendor-secrets.json'), 'utf8')).vendors;
  accounts.forEach(account => sensitive.push(account.password));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const guest = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  const owner = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  const recipient = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const ownerPage = await owner.newPage();
  const guestPage = await guest.newPage();
  const recipientPage = await recipient.newPage();
  const email = `uat-${crypto.randomUUID()}@example.invalid`;
  const password = crypto.randomBytes(32).toString('hex');
  sensitive.push(password);
  let scope, productPath, draftId, memberId, ownerId, storeSlug, otherVendorId, variant, catalogImage;
  let revoked = false;
  try {
    await test('UAT-01', 'Open marketplace', 'Homepage renders without a server error', async () => {
      const response = await guestPage.goto('http://localhost:3000'); assert.equal(response.status(), 200);
      await guestPage.getByRole('button', { name: 'Search', exact: true }).waitFor();
      await guestPage.screenshot({ path: path.join(output, 'uat-home-desktop.png'), fullPage: true });
    });
    await test('UAT-02', 'Anonymous access protection', 'Private endpoints return 401', async () => {
      status(await api(guest, 'GET', '/api/v1/auth/me'), 401);
      status(await api(guest, 'GET', '/api/v1/vendor-invitations'), 401);
    });
    await test('UAT-03', 'Vendor signs in through UI', 'Authenticated owner opens vendor overview', async () => {
      await ownerPage.goto('http://localhost:3000/login');
      await ownerPage.getByLabel('Email', { exact: true }).fill(accounts[0].email);
      await ownerPage.getByLabel('Password', { exact: true }).fill(accounts[0].password);
      await ownerPage.getByRole('button', { name: 'Sign in', exact: true }).click();
      await ownerPage.waitForURL('**/vendor');
      const session = status(await api(owner, 'GET', '/api/v1/auth/me'), 200);
      const store = session.vendors.find(item => item.role === 'owner'); assert(store);
      scope = `/api/v1/vendors/${store.vendorId}`; ownerId = session.userId;
      const profile = status(await api(owner, 'GET', scope + '/settings'), 200); storeSlug = profile.slug;
      const other = status(await api(guest, 'GET', '/api/v1/stores/' + accounts[1].slug), 200); otherVendorId = other.vendorId;
    });
    assert(scope, 'Owner authentication is required for the remaining UAT');
    await test('UAT-04', 'Overview and setup checklist', 'Counts and setup states load without unavailable errors', async () => {
      await ownerPage.getByRole('region', { name: 'Store setup checklist' }).waitFor();
      const setup = status(await api(owner, 'GET', scope + '/setup'), 200);
      assert(setup.products >= 0 && setup.eligibleListings >= 0);
      return `Products ${setup.products}; eligible listings ${setup.eligibleListings}; indexed images ${setup.indexedImages}; failed images ${setup.failedImages}`;
    });
    await test('UAT-05', 'Public storefront', 'Authoritative name and description; no unsupported verification badge', async () => {
      const profile = status(await api(guest, 'GET', '/api/v1/stores/' + storeSlug), 200);
      assert.deepEqual(Object.keys(profile).sort(), ['vendorId', 'displayName', 'slug', 'description', 'allowCustomerOffers'].sort());
      await guestPage.goto('http://localhost:3000/shop/' + storeSlug);
      await guestPage.getByRole('heading', { name: profile.displayName, exact: true }).waitFor();
      assert.equal(await guestPage.getByText('VERIFIED VENDOR STOREFRONT', { exact: true }).count(), 0);
    });
    await test('UAT-06', 'Unknown storefront', 'Unknown store URL and public API return 404', async () => {
      status(await api(guest, 'GET', '/api/v1/stores/uat-unknown-store'), 404);
      assert.equal((await guestPage.goto('http://localhost:3000/shop/uat-unknown-store')).status(), 404);
    });
    await test('UAT-07', 'Store filters and empty results', 'Server filtering returns an empty list while preserving store identity', async () => {
      await guestPage.goto('http://localhost:3000/shop/' + storeSlug);
      const filtered = guestPage.waitForResponse(r => r.url().includes('query=uat-no-matching-products'));
      await guestPage.getByLabel('Search store', { exact: true }).fill('uat-no-matching-products');
      assert.equal((await filtered).status(), 200);
      await guestPage.getByRole('heading', { name: 'No products match', exact: true }).waitFor();
      const stocks = status(await api(guest, 'GET', '/api/v1/catalog/products?inStock=true&limit=24'), 200);
      assert(stocks.items.every(item => item.availableStock > 0));
      return `Confirmed in-stock results: ${stocks.items.length}`;
    });
    await test('UAT-08', 'Save store settings', 'Owner saves current profile through UI', async () => {
      await ownerPage.goto('http://localhost:3000/vendor/settings');
      await ownerPage.getByLabel('Store name', { exact: true }).waitFor();
      await ownerPage.getByRole('button', { name: 'Save settings', exact: true }).click();
      await ownerPage.getByText('Store settings saved.', { exact: true }).waitFor();
    });
    await test('UAT-09', 'Cross-vendor isolation', 'Owner cannot read another store settings, setup or team', async () => {
      for (const suffix of ['settings', 'setup', 'team']) status(await api(owner, 'GET', `/api/v1/vendors/${otherVendorId}/${suffix}`), 404);
    });
    await test('UAT-10', 'Create private draft', 'A new UAT product remains a draft', async () => {
      const draft = status(await api(owner, 'POST', scope + '/catalog/products', { name: 'UAT private draft', description: 'Private acceptance-test record; never published.' }), 201);
      draftId = draft.productId; productPath = scope + '/catalog/products/' + draftId;
      assert.equal(draft.productStatus, 'draft');
      const catalog = status(await api(guest, 'GET', '/api/v1/catalog/products?query=UAT%20private%20draft'), 200);
      assert(!catalog.items.some(item => item.productId === draftId));
    });
    await test('UAT-11', 'Publication validation', 'Incomplete product cannot be published', async () => {
      status(await api(owner, 'POST', productPath + '/publish'), 409);
    });
    await test('UAT-12', 'Variant and draft inventory', 'Valid variant created; negative stock and zero in-stock are rejected', async () => {
      variant = status(await api(owner, 'POST', productPath + '/variants', { variantCode: 'uat-only', price: 1500, currency: 'PKR', availability: 'in_stock', onHandQuantity: 3, allowCustomerOffers: true }), 201);
      status(await api(owner, 'PUT', productPath + `/listings/${variant.listingId}/stock`, { onHandQuantity: -1, availability: 'in_stock' }), 400);
      status(await api(owner, 'PUT', productPath + `/listings/${variant.listingId}/stock`, { onHandQuantity: 0, availability: 'in_stock' }), 400);
    });
    await test('UAT-13', 'Valid product image upload', 'Existing catalog image can be uploaded to the private draft', async () => {
      const first = status(await api(guest, 'GET', '/api/v1/catalog/products?limit=1'), 200).items[0];
      catalogImage = await guest.request.get(`http://localhost:5272/api/v1/catalog/products/${first.productId}/images/${first.primaryImageId}`);
      assert.equal(catalogImage.status(), 200);
      const upload = await owner.request.post('http://localhost:5272' + productPath + '/images', { headers: { Origin: 'http://localhost:3000' }, multipart: { image: { name: 'uat.jpg', mimeType: catalogImage.headers()['content-type'], buffer: await catalogImage.body() } } });
      assert.equal(upload.status(), 201);
    });
    await test('UAT-14', 'Readiness is distinct from publication', 'Draft with stock and an image still has zero purchasable listings', async () => {
      const state = status(await api(owner, 'GET', productPath + '/readiness'), 200);
      assert.equal(state.productStatus, 'draft'); assert.equal(state.eligibleListings, 0); assert.equal(state.activeImages, 1);
    });
    await test('UAT-15', 'Invalid lifecycle action', 'Pausing an unpublished draft is rejected', async () => { status(await api(owner, 'PUT', productPath + '/lifecycle', { action: 'pause' }), 409); });
    await test('UAT-16', 'Customer account and empty orders', 'New customer can sign in, view profile and see no orders', async () => {
      const registration = await api(recipient, 'POST', '/api/v1/auth/customer-registrations', { email, password, displayName: 'UAT recipient', phone: null });
      assert([200, 201, 202].includes(registration.status));
      status(await api(recipient, 'POST', '/api/v1/auth/login', { email, password }), 200);
      memberId = status(await api(recipient, 'GET', '/api/v1/auth/me'), 200).userId;
      status(await api(recipient, 'GET', '/api/v1/account/profile'), 200);
      assert.equal(status(await api(recipient, 'GET', '/api/v1/orders'), 200).length, 0);
      status(await api(recipient, 'GET', productPath + '/readiness'), 404);
    });
    await test('UAT-17', 'Private draft cannot be ordered', 'Checkout and offers against the unpublished variant are rejected', async () => {
      status(await api(recipient, 'POST', '/api/v1/orders', { idempotencyKey: crypto.randomUUID(), items: [{ listingId: variant.listingId, quantity: 1 }], paymentMethod: 'cash_on_delivery', delivery: { name: 'UAT customer', phone: '03000000000', addressLine1: 'UAT address', city: 'Karachi' } }), 409);
      status(await api(recipient, 'POST', '/api/v1/offers', { listingId: variant.listingId, offeredPrice: 1200, message: 'UAT only' }), 409);
    });
    await test('UAT-18', 'Invite through owner UI', 'Owner invites an existing account as staff', async () => {
      await ownerPage.goto('http://localhost:3000/vendor/team');
      await ownerPage.getByLabel('Account email', { exact: true }).fill(email);
      await ownerPage.getByRole('button', { name: 'Invite member', exact: true }).click();
      await ownerPage.getByRole('status').filter({ hasText: 'No email has been sent' }).waitFor();
    });
    await test('UAT-19', 'Accept invitation through recipient UI', 'Authenticated recipient accepts and gains staff access', async () => {
      await recipientPage.goto('http://localhost:3000/vendor/invitations');
      await recipientPage.getByRole('button', { name: 'Accept invitation', exact: true }).click();
      await recipientPage.waitForURL('**/vendor');
      status(await api(recipient, 'GET', productPath + '/readiness'), 200);
    });
    await test('UAT-20', 'Staff restrictions', 'Staff cannot change store settings, publish/archive products or invite managers', async () => {
      const profile = status(await api(owner, 'GET', scope + '/settings'), 200);
      status(await api(recipient, 'PUT', scope + '/settings', { displayName: profile.displayName, description: profile.description, allowCustomerOffers: profile.allowCustomerOffers }), 403);
      status(await api(recipient, 'POST', productPath + '/publish'), 403);
      status(await api(recipient, 'PUT', productPath + '/lifecycle', { action: 'archive' }), 403);
      status(await api(recipient, 'POST', scope + '/team/invitations', { email, role: 'manager' }), 404);
    });
    await test('UAT-21', 'Owner protection and role validation', 'Existing owner cannot be demoted/revoked; owner invitation role is invalid', async () => {
      status(await api(owner, 'PUT', scope + '/team/' + ownerId, { role: 'viewer', revoke: true }), 404);
      status(await api(owner, 'POST', scope + '/team/invitations', { email, role: 'owner' }), 400);
    });
    await test('UAT-22', 'Viewer navigation and permissions', 'Viewer has read-only catalog access and no financial navigation', async () => {
      status(await api(owner, 'PUT', scope + '/team/' + memberId, { role: 'viewer', revoke: false }), 204);
      await recipientPage.reload();
      await recipientPage.getByRole('region', { name: 'Store setup checklist' }).waitFor();
      assert.equal(await recipientPage.getByRole('link', { name: 'Analytics', exact: true }).count(), 0);
      assert.equal(await recipientPage.getByRole('link', { name: 'Team', exact: true }).count(), 0);
      status(await api(recipient, 'GET', scope + '/commerce/analytics'), 404);
      status(await api(recipient, 'POST', scope + '/catalog/products', { name: 'Forbidden', description: 'Should not be created' }), 403);
    });
    await test('UAT-23', 'Mobile vendor layout', '390px viewport has no document-wide horizontal overflow', async () => {
      const dimensions = await recipientPage.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
      await recipientPage.screenshot({ path: path.join(output, 'uat-vendor-mobile.png'), fullPage: true });
      assert(dimensions.scroll <= dimensions.width + 1, `viewport ${dimensions.width}, document ${dimensions.scroll}`);
    });
    await test('UAT-24', 'Immediate revocation', 'Revoked member loses access with their current cookie', async () => {
      status(await api(owner, 'PUT', scope + '/team/' + memberId, { role: 'viewer', revoke: true }), 204); revoked = true;
      status(await api(recipient, 'GET', productPath + '/readiness'), 404);
      status(await api(recipient, 'GET', scope + '/settings'), 404);
    });
    await test('UAT-25', 'Live FashionCLIP text plus image', 'Real model request returns one response and input metadata', async () => {
      const response = await guest.request.post('http://localhost:5272/api/v1/catalog/search/experimental/fashionclip/multimodal', { headers: { Origin: 'http://localhost:3000' }, timeout: 100000, multipart: { query: 'blue kurta', language: 'en', image: { name: 'uat.jpg', mimeType: catalogImage.headers()['content-type'], buffer: await catalogImage.body() } } });
      assert.equal(response.status(), 200); const value = await response.json(); assert.deepEqual(value.modalities, ['text', 'image']);
      return `HTTP 200, model ${value.model}, ${value.results.length} eligible products`;
    });
    await test('UAT-26', 'Empty multimodal input validation', 'Request with no text/image/audio returns 400', async () => {
      assert.equal((await guest.request.post('http://localhost:5272/api/v1/catalog/search/experimental/fashionclip/multimodal', { headers: { Origin: 'http://localhost:3000' }, multipart: { language: 'en' } })).status(), 400);
    });
    blocked('UAT-27', 'Live microphone and transcription recovery', 'Voice no longer accepts uploaded WAV files. Use recorded-search.browser.cjs for recording/error contracts and fashion-search-visible.cjs for real API UAT.');
    await test('UAT-28', 'Missing multimodal cache', 'Fresh browser results URL asks the user to repeat search', async () => {
      await guestPage.evaluate(() => sessionStorage.clear());
      await guestPage.goto('http://localhost:3000/search?mode=fashionclip-live-multimodal');
      await guestPage.getByText('Search results expired.', { exact: false }).waitFor();
    });
    for (const resource of ['offers', 'orders', 'analytics']) await test('UAT-29-' + resource, 'Vendor ' + resource + ' screen', 'Screen renders actual backend state without an error', async () => {
      await ownerPage.goto('http://localhost:3000/vendor/' + resource);
      await ownerPage.getByRole('heading', { name: resource === 'analytics' ? 'Sales analytics' : resource[0].toUpperCase() + resource.slice(1), exact: true }).waitFor();
      assert.equal((await api(owner, 'GET', scope + '/commerce/' + resource)).status, 200);
      assert.equal(await ownerPage.getByRole('alert').count(), 0);
    });
    await test('UAT-30', 'Logout', 'Owner signs out and private API returns 401', async () => {
      status(await api(owner, 'POST', '/api/v1/auth/logout'), 204);
      status(await api(owner, 'GET', scope + '/settings'), 401);
    });
    blocked('UAT-B01', 'Successful offer-to-COD-order fulfillment and last-unit concurrency', 'Shared live catalog has zero eligible in-stock listings. Test fixtures were kept private; real stock/publication was not modified.');
    blocked('UAT-B02', 'English/Urdu/Sindhi real voice transcription', 'This runner does not establish human microphone or shopping-speech quality. See the separate recording and real voice-service checks.');
    blocked('UAT-B03', 'Branding, shipping/returns, payouts and recovery acceptance', 'These are documented later-phase capabilities, not implemented release features.');
  } finally {
    // Login rate limits remain enabled; cleanup reuses the owner session when possible.
    if (productPath) {
      if ((await api(owner, 'GET', '/api/v1/auth/me')).status !== 200)
        await api(owner, 'POST', '/api/v1/auth/login', { email: accounts[0].email, password: accounts[0].password });
      await test('UAT-C01', 'Archive private UAT draft', 'UAT draft leaves the operational catalog', async () => { status(await api(owner, 'PUT', productPath + '/lifecycle', { action: 'archive' }), 204); });
      if (memberId && !revoked) await test('UAT-C02', 'Revoke test membership', 'No UAT membership retains access', async () => { status(await api(owner, 'PUT', scope + '/team/' + memberId, { role: 'viewer', revoke: true }), 204); });
    }
    await browser.close();
    const counts = results.reduce((value, item) => { value[item.status] = (value[item.status] || 0) + 1; return value; }, {});
    fs.writeFileSync(path.join(output, 'vendor-platform-uat.json'), JSON.stringify({ runAt: new Date().toISOString(), environment: 'Local development localhost:3000 / :5272 / FashionCLIP :8766', method: 'Agent-executed real browser/API UAT; no business-owner signoff claimed', counts, results }, null, 2) + '\n');
    console.log('UAT totals', JSON.stringify(counts));
    if (counts.FAIL) process.exitCode = 1;
  }
})().catch(error => { console.error(clean(error.message)); process.exitCode = 1; });
