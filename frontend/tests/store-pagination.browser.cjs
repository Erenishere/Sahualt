// Browser fixture: API responses below are mocked; this is not live acceptance.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const origin = process.env.BROWSER_TEST_URL || 'http://localhost:3004';
const api = 'http://localhost:5272';
const ids = [1, 2, 3].map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
const products = ids.map((productId, i) => ({ productId, name: `Fixture product ${i + 1}`,
  vendorId: '00000000-0000-0000-0000-000000000010', vendorName: 'Fixture store',
  vendorSlug: 'fixture-store', category: null, startingPrice: 1000, currency: 'PKR',
  availability: 'in_stock', availableStock: 2, allowsOffers: false, primaryImageId: null }));

(async () => {
  // The server-rendered store route validates a real local slug before the mocked
  // browser requests run. All product data asserted below remains fixture data.
  const catalog = await fetch(`${api}/api/v1/catalog/products?limit=1`).then(response => response.json());
  const slug = catalog.items[0]?.vendorSlug;
  if (!slug) throw new Error('A local published store is needed to render the route.');
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  const context = await browser.newContext();
  const state = { stale: false, pageRequests: 0 };
  await context.grantPermissions(['local-network-access'], { origin });
  await context.route(`${api}/**`, async route => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname === `/api/v1/stores/${slug}`) return route.fulfill({ headers, json: {
      vendorId: products[0].vendorId, displayName: 'Fixture store', slug, description: null, allowCustomerOffers: false } });
    if (url.pathname === '/api/v1/catalog/products') {
      state.pageRequests++;
      const after = url.searchParams.get('after');
      const items = after ? (state.stale ? [products[0]] : [products[2]]) : products.slice(0, 2);
      return route.fulfill({ headers, json: { items, nextAfter: after ? null : ids[1], totalCount: 3, appliedSort: 'relevance' } });
    }
    if (url.pathname === '/api/v1/auth/me') return route.fulfill({ status: 401, headers, json: {} });
    return route.fulfill({ headers, json: [] });
  });
  const page = await context.newPage();
  const results = [];
  try {
    await page.goto(`${origin}/shop/${slug}`);
    await page.getByRole('heading', { name: 'Fixture product 1' }).waitFor();
    await page.getByRole('button', { name: 'Load more products' }).click();
    await page.getByRole('heading', { name: 'Fixture product 3' }).waitFor();
    assert.equal(await page.locator('main .card h3').count(), 3);
    results.push({ name: 'cursor-appends-next-page', status: 'PASS' });

    state.stale = true;
    await page.reload();
    await page.getByRole('heading', { name: 'Fixture product 1' }).waitFor();
    await page.getByRole('button', { name: 'Load more products' }).click();
    await page.getByRole('alert').getByText(/Store products changed/).waitFor();
    assert.equal(await page.locator('main .card h3').count(), 2);
    state.stale = false;
    await page.getByRole('button', { name: 'Refresh products' }).click();
    await page.getByRole('button', { name: 'Load more products' }).click();
    await page.getByRole('heading', { name: 'Fixture product 3' }).waitFor();
    results.push({ name: 'stale-page-shows-refresh-without-duplicates', status: 'PASS' });
  } catch (error) {
    results.push({ name: 'browser-fixture', status: 'FAIL', error: error.message });
    process.exitCode = 1;
  } finally {
    const output = path.resolve(__dirname, '../../docs/uat/phase-two-search/store-pagination-fixture.json');
    fs.writeFileSync(output, JSON.stringify({ fixture: true, origin, results }, null, 2) + '\n');
    await browser.close();
    console.log(JSON.stringify(results));
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
