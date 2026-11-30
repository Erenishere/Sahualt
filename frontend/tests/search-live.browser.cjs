// Read-only acceptance against the actual API and catalog. No synthetic products or responses.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const web = 'http://localhost:3000';
const configuredApi = 'http://localhost:5272';
const targetApi = process.env.SAHULAT_API_PREVIEW || configuredApi;
const stage = targetApi === configuredApi ? 'main' : 'preview';
const output = path.resolve(__dirname, `../../docs/uat/phase-two-backend/${stage}`);
const results = [];
const compareId = (left, right) => left < right ? -1 : left > right ? 1 : 0;
let browser, context, page;
async function check(id, run) {
  try { await run(); results.push({ id, status: 'PASS' }); console.log(`PASS ${id}`); }
  catch (error) {
    results.push({ id, status: 'FAIL', error: error.message.slice(0, 2000) }); console.log(`FAIL ${id}: ${error.message.slice(0, 2000)}`);
    await page?.screenshot({ path: path.join(output, `${id}-failure.png`), fullPage: true }).catch(() => {});
  }
}
async function catalog(params = {}) {
  const response = await context.request.get(`${targetApi}/api/v1/catalog/products?${new URLSearchParams(params)}`);
  assert.equal(response.status(), 200, 'Real catalog request'); return response.json();
}
async function screenshot(name) {
  await page.evaluate(() => { scrollTo(0, 0); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}
const ready = () => page.locator('main').getByRole('status').filter({ hasText: /\d+ results.*loaded/ }).waitFor();
const productResponse = predicate => page.waitForResponse(response => response.request().method() === 'GET' &&
  new URL(response.url()).pathname === '/api/v1/catalog/products' && predicate(new URL(response.url()).searchParams));
(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(['local-network-access'], { origin: web });
  if (stage === 'preview') await context.route(`${configuredApi}/**`, async route => {
    const url = new URL(route.request().url()); url.host = new URL(targetApi).host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  page = await context.newPage(); page.setDefaultTimeout(20000); await page.bringToFront();
  let snapshot;
  try {
    await check('liveness-readiness-and-guest-auth', async () => {
      for (const endpoint of ['live', 'ready']) assert.equal((await context.request.get(`${targetApi}/health/${endpoint}`)).status(), 200);
      assert.equal((await context.request.get(`${targetApi}/api/v1/auth/me`)).status(), 401);
    });
    await check('full-catalog-count-and-four-sorts-across-pages', async () => {
      snapshot = await catalog({ limit: '50', sort: 'relevance', inStock: 'true' });
      assert.equal(typeof snapshot.totalCount, 'number'); assert.equal(snapshot.appliedSort, 'relevance');
      assert(snapshot.totalCount > 0 && snapshot.totalCount <= 50, 'This local read-only acceptance expects 1–50 real catalog products');
      assert.equal(snapshot.items.length, snapshot.totalCount);
      for (const sort of ['relevance', 'price_asc', 'price_desc', 'newest']) {
        const reference = await catalog({ sort, limit: '50' });
        const loaded = []; let after;
        do {
          const result = await catalog({ sort, limit: '2', ...(after ? { after } : {}) });
          assert.equal(result.totalCount, snapshot.totalCount); assert.equal(result.appliedSort, sort);
          assert(result.items.length > 0, 'A real continuation must not be silently empty');
          loaded.push(...result.items); after = result.nextAfter;
          assert(loaded.length <= snapshot.totalCount);
        } while (after);
        assert.equal(loaded.length, snapshot.totalCount);
        assert.equal(new Set(loaded.map(item => item.productId)).size, loaded.length);
        assert.deepEqual(loaded.map(item => item.productId), reference.items.map(item => item.productId));
        assert(loaded.every(item => item.availability === 'in_stock' && item.availableStock > 0 && item.currency === 'PKR'));
        if (sort === 'price_asc' || sort === 'price_desc') {
          const ordered = [...loaded].sort((a, b) => (sort === 'price_asc' ? a.startingPrice - b.startingPrice : b.startingPrice - a.startingPrice) || compareId(a.productId, b.productId));
          assert.deepEqual(loaded.map(item => item.productId), ordered.map(item => item.productId));
        }
      }
    });
    await check('browser-real-count-sort-and-url-restore', async () => {
      await page.goto(`${web}/search?mode=text`); await ready();
      await page.getByText(`${snapshot.totalCount} results · ${Math.min(24, snapshot.totalCount)} loaded`, { exact: true }).waitFor();
      for (const sort of ['price_asc', 'price_desc', 'newest']) {
        await Promise.all([productResponse(params => params.get('sort') === sort),
          page.getByLabel('Sort results', { exact: true }).selectOption(sort)]); await ready();
        const reference = await catalog({ sort, limit: '24' });
        assert.deepEqual(await page.locator('.results .card h3').allTextContents(), reference.items.map(item => item.name));
        assert.equal(new URL(page.url()).searchParams.get('sort'), sort);
      }
      await page.reload(); await ready(); assert.equal(await page.getByLabel('Sort results', { exact: true }).inputValue(), 'newest');
      await screenshot('real-sorted-catalog');
    });
    await check('price-filter-count-uses-real-matching-products', async () => {
      const prices = snapshot.items.map(item => item.startingPrice).sort((a, b) => a - b);
      const minimum = String(prices[Math.floor(prices.length / 2)]), maximum = String(prices.at(-1));
      await page.getByLabel('Minimum price (PKR)', { exact: true }).fill(minimum);
      await page.getByLabel('Maximum price (PKR)', { exact: true }).fill(maximum);
      await Promise.all([productResponse(params => params.get('minPrice') === minimum && params.get('maxPrice') === maximum),
        page.getByRole('button', { name: 'Apply price range', exact: true }).click()]); await ready();
      const reference = await catalog({ minPrice: minimum, maxPrice: maximum, sort: 'newest', limit: '24' });
      assert(reference.totalCount > 0);
      await page.getByText(`${reference.totalCount} results · ${reference.items.length} loaded`, { exact: true }).waitFor();
      assert.deepEqual(await page.locator('.results .card h3').allTextContents(), reference.items.map(item => item.name));
      await page.reload(); await ready(); assert.equal(await page.getByLabel('Minimum price (PKR)', { exact: true }).inputValue(), minimum);
    });
    await check('stored-image-is-readable-from-mounted-media', async () => {
      const product = snapshot.items.find(item => item.primaryImageId);
      assert(product, 'Actual image-backed product required');
      const image = await context.request.get(`${targetApi}/api/v1/catalog/products/${product.productId}/images/${product.primaryImageId}`);
      assert.equal(image.status(), 200); assert(image.headers()['content-type'].startsWith('image/')); assert((await image.body()).length > 0);
    });
    await check('empty-results-and-invalid-sort-are-explicit', async () => {
      const empty = await catalog({ query: 'phase2-live-unmatched-7d93bb', sort: 'price_asc' });
      assert.equal(empty.totalCount, 0); assert.deepEqual(empty.items, []);
      await page.goto(`${web}/search?q=phase2-live-unmatched-7d93bb&sort=price_asc`);
      await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();
      assert.equal((await context.request.get(`${targetApi}/api/v1/catalog/products?sort=rating`)).status(), 400);
    });
    await check('write-origin-and-fresh-transcription-boundary', async () => {
      const rejected = await context.request.post(`${targetApi}/api/v1/auth/login`, { headers: { Origin: 'http://untrusted.example' }, data: {} });
      assert.equal(rejected.status(), 403);
      const transcription = await context.request.post(`${targetApi}/api/v1/catalog/search/transcribe`, { headers: { Origin: web }, multipart: { language: 'ur' } });
      assert.equal(transcription.status(), 400, 'Fresh route must validate missing audio without invoking a model');
    });
    await check('real-search-responsive-layout', async () => {
      await page.goto(`${web}/search?mode=text&sort=price_asc`); await ready();
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow at ${width}px`);
        await screenshot(`real-search-${width}`);
      }
    });
  } finally {
    await context.unrouteAll({ behavior: 'ignoreErrors' }); await browser.close();
    const report = { stage, web, api: targetApi, syntheticResponses: false, dataset: 'Existing local development catalog; no production-data certification',
      totalCount: snapshot?.totalCount ?? null, passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed })); if (report.failed) process.exitCode = 1;
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
