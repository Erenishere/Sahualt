// Browser fixtures only: authenticated session and catalog API are mocked.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = process.env.BROWSER_TEST_URL || 'http://localhost:3004';
const api = 'http://localhost:5272';
const vendorId = '00000000-0000-0000-0000-000000000010';
const ids = [1, 2, 3].map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
const products = ids.map((productId, i) => ({ productId, productName: `Fixture product ${i + 1}`,
  productStatus: 'draft', hasCategory: true, hasActiveImage: true, hasActiveDefaultVariant: true, hasCompleteListing: true }));
const listings = Array.from({ length: 53 }, (_, i) => ({ listingId: `10000000-0000-0000-0000-${String(i + 1).padStart(12, '0')}`,
  variantCode: `fixture-${i + 1}`, color: null, size: null, availability: 'unknown', onHandQuantity: null, reservedQuantity: 0 }));

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  const context = await browser.newContext();
  const state = { stale: false, variantFailure: false };
  await context.grantPermissions(['local-network-access'], { origin });
  await context.route(`${api}/**`, async route => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/api/v1/auth/me') return route.fulfill({ headers, json: {
      userId: ids[0], displayName: 'Fixture owner', roles: ['vendor'], vendors: [{ vendorId, displayName: 'Fixture store', role: 'owner' }] } });
    if (url.pathname === `/api/v1/vendors/${vendorId}/catalog/products`) {
      const after = url.searchParams.get('after');
      return route.fulfill({ headers, json: { items: after ? (state.stale ? [products[0]] : [products[2]]) : products.slice(0, 2),
        nextAfter: after ? null : ids[1] } });
    }
    if (url.pathname === `/api/v1/vendors/${vendorId}/catalog/products/${ids[0]}`) {
      const after = url.searchParams.get('listingsAfter');
      if (after && state.variantFailure) return route.fulfill({ status: 503, headers, json: { title: 'Fixture unavailable' } });
      return route.fulfill({ headers, json: { listings: after ? listings.slice(50) : listings.slice(0, 50), hasMoreListings: !after } });
    }
    return route.fulfill({ headers, json: [] });
  });
  const page = await context.newPage();
  const results = [];
  try {
    await page.goto(`${origin}/vendor/catalog`);
    await page.getByText('Fixture product 1', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Load more products' }).click();
    await page.getByText('Fixture product 3', { exact: true }).waitFor();
    results.push({ name: 'catalog-cursor-loads-next-page', status: 'PASS' });
    state.stale = true;
    await page.reload();
    await page.getByText('Fixture product 1', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Load more products' }).click();
    await page.getByRole('alert').getByText(/Catalog changed/).waitFor();
    assert.equal(await page.getByText('Fixture product 1', { exact: true }).count(), 1);
    state.stale = false;
    await page.getByRole('button', { name: 'Refresh catalog' }).click();
    await page.getByRole('button', { name: 'Load more products' }).click();
    await page.getByText('Fixture product 3', { exact: true }).waitFor();
    results.push({ name: 'catalog-stale-page-refreshes-without-duplicates', status: 'PASS' });

    await page.goto(`${origin}/vendor/inventory`);
    const product = page.locator('article').filter({ hasText: 'Fixture product 1' });
    await product.getByRole('button', { name: 'View stock' }).click();
    await product.getByText('fixture-1', { exact: true }).waitFor();
    assert.equal(await product.locator('tbody tr').count(), 50);
    assert.equal(await product.getByText('Unknown', { exact: true }).count(), 50);
    state.variantFailure = true;
    await product.getByRole('button', { name: 'Load more variants' }).click();
    await product.getByRole('alert').waitFor();
    assert.equal(await product.locator('tbody tr').count(), 50);
    state.variantFailure = false;
    await product.getByRole('button', { name: 'Retry more variants' }).click();
    await product.getByText('fixture-53', { exact: true }).waitFor();
    assert.equal(await product.locator('tbody tr').count(), 53);
    results.push({ name: 'inventory-variant-pagination-preserves-unknown-and-retries', status: 'PASS' });
  } catch (error) {
    results.push({ name: 'browser-fixture', status: 'FAIL', error: error.message });
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(path.resolve(__dirname, '../../docs/uat/phase-two-search/vendor-pagination-fixture.json'),
      JSON.stringify({ fixture: true, origin, results }, null, 2) + '\n');
    await browser.close();
    console.log(JSON.stringify(results));
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
