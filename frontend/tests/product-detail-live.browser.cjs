// Read-only catalog acceptance. This script never sends an order or offer.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const web = process.env.BROWSER_TEST_URL || 'http://localhost:3000';
const frontendPreview = process.env.SAHULAT_PREVIEW_URL;
const configuredApi = 'http://localhost:5272';
const api = process.env.SAHULAT_API_PREVIEW || configuredApi;
const stage = frontendPreview || api !== configuredApi ? 'preview' : 'main';
const output = path.resolve(__dirname, `../../docs/uat/phase-two-product/live-${stage}`);
const results = [];
let browser, context, page, product, listing;
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, status: 'FAIL', error: error.message.slice(0, 2000) }); console.log(`FAIL ${name}: ${error.message.slice(0, 2000)}`); }
}
async function capture(name) {
  await page.evaluate(() => { scrollTo(0, 0); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}
(async () => {
  fs.mkdirSync(output, { recursive: true }); browser = await chromium.launch({ channel: 'chrome', headless: false });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.grantPermissions(['local-network-access'], { origin: web });
  if (frontendPreview) await context.route(`${web}/**`, async route => {
    const url = new URL(route.request().url()); url.host = new URL(frontendPreview).host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  if (api !== configuredApi) await context.route(`${configuredApi}/**`, async route => {
    const url = new URL(route.request().url()); url.host = new URL(api).host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  page = await context.newPage(); page.setDefaultTimeout(20000); await page.bringToFront();
  const errors = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.method() === 'POST') writes.push(new URL(request.url()).pathname); });
  try {
    await check('public-gallery-and-specification-contract-for-existing-catalog', async () => {
      const response = await context.request.get(`${api}/api/v1/catalog/products?limit=24&inStock=true`); assert.equal(response.status(), 200);
      const catalog = await response.json(); assert(catalog.items.length > 0);
      for (const item of catalog.items) {
        const response = await context.request.get(`${api}/api/v1/catalog/products/${item.productId}`); assert.equal(response.status(), 200);
        const details = await response.json(); assert(Array.isArray(details.images)); assert(Array.isArray(details.specifications));
        const variants = new Set(details.listings.map(item => item.variantId));
        assert(details.specifications.every(item => item.variantId === null || variants.has(item.variantId)));
        for (const spec of details.specifications) assert.deepEqual(Object.keys(spec).sort(), ['key', 'name', 'value', 'variantId']);
        for (const image of details.images) assert.deepEqual(Object.keys(image), ['imageId']);
        if (!product || /kurta/i.test(details.name)) product = details;
      }
      listing = product.listings.find(item => item.availability === 'in_stock' && item.availableStock > 0);
      assert(listing);
    });
    await check('real-product-images-and-selected-listing-render', async () => {
      await page.goto(`${web}/product/${product.productId}?listingId=${listing.listingId}`);
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      assert(await page.getByRole('button', { name: 'Add to cart', exact: true }).isEnabled());
      assert.equal(await page.locator('.product-copy .big-price').textContent(), `${listing.currency} ${listing.price.toLocaleString('en-PK')}`);
      for (const image of product.images) {
        const response = await context.request.get(`${api}/api/v1/catalog/products/${product.productId}/images/${image.imageId}`);
        assert.equal(response.status(), 200); assert(response.headers()['content-type'].startsWith('image/'));
      }
      await page.locator('.product-photo-open img').evaluate(image => image.complete && image.naturalWidth > 0 ? true : new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; }));
      assert((await page.locator('.product-photo-open img').boundingBox()).height > 200);
    });
    await check('real-gallery-zoom-and-information-tabs', async () => {
      await page.getByRole('button', { name: 'Enlarge product photo 1', exact: true }).click();
      await page.getByRole('dialog', { name: `Photos of ${product.name}`, exact: true }).waitFor(); await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: 'Specifications', exact: true }).click(); await page.getByRole('cell', { name: product.productId, exact: true }).waitFor();
      if (listing.sku) await page.getByRole('cell', { name: listing.sku, exact: true }).waitFor();
      await page.getByRole('tab', { name: 'Vendor Details', exact: true }).click(); await page.getByRole('heading', { name: product.vendorName, exact: true }).waitFor();
    });
    await check('real-product-responsive-layout', async () => {
      await page.getByRole('tab', { name: 'Specifications', exact: true }).click();
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 1000 }); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow at ${width}px`);
        await capture(`real-product-${width}`);
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    });
    await check('guest-buy-now-keeps-exact-variant-and-sign-in-intent-without-purchase', async () => {
      await page.getByRole('button', { name: 'Buy now', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/login' && url.searchParams.get('next') === `/checkout?vendor=${product.vendorId}`);
      const items = await page.evaluate(() => JSON.parse(localStorage.getItem('sahulat-guest-cart-v1') || '[]'));
      assert.equal(items[0].listingId, listing.listingId); assert.equal(items[0].quantity, 1); assert.equal('unitPrice' in items[0], false);
      assert.deepEqual(writes.filter(route => !route.startsWith('/api/v1/cart/preview')), []); assert.deepEqual(errors, []);
    });
  } finally {
    await context.unrouteAll({ behavior: 'ignoreErrors' }); await browser.close();
    const report = { frontend: web, frontendPreview: frontendPreview || null, api, syntheticResponses: false, ordersPlaced: false, offersSubmitted: false,
      dataset: 'Existing local development catalog, not production-data certification', productId: product?.productId || null,
      imagesOnSelectedProduct: product?.images?.length ?? null, specificationsOnSelectedProduct: product?.specifications?.length ?? null,
      passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed })); if (report.failed) process.exitCode = 1;
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
