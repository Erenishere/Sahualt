// Visible Chrome acceptance. Intercepted catalogue data exists only in labelled contexts.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const origin = process.env.BROWSER_TEST_URL || 'http://localhost:3000';
const preview = process.env.SAHULAT_PREVIEW_URL;
const api = 'http://localhost:5272';
const output = path.resolve(__dirname, '../../docs/uat/phase-two-search');
const image = fs.readFileSync(path.resolve(__dirname, '../public/home/hero-editorial.webp'));
const results = [];
const category = { categoryId: '00000000-0000-0000-0000-000000000010', parentId: null, name: 'QA clothing', slug: 'qa-clothing' };
const products = [3000, 500, 2000, 1500, 2500].map((price, index) => ({
  productId: `00000000-0000-0000-0000-00000000002${index}`, name: `Browser fixture kurta ${index + 1}`,
  vendorId: '00000000-0000-0000-0000-000000000030', vendorName: 'Browser fixture store', vendorSlug: 'browser-fixture',
  category: category.name, startingPrice: price, currency: 'PKR', availability: 'in_stock', availableStock: 3,
  allowsOffers: true, primaryImageId: '00000000-0000-0000-0000-000000000040',
}));
let browser;
let liveSortContract = false;
const gate = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return { promise, release }; };
async function capture(page, name) {
  await page.evaluate(() => { scrollTo(0, 0); return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}
async function contextForPreview(fixture) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(['local-network-access'], { origin });
  if (preview) await context.route(`${origin}/**`, async route => {
    const url = new URL(route.request().url()); url.host = new URL(preview).host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  if (fixture) await context.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { document.title = 'BROWSER FIXTURE | Sahulat search QA'; }); });
  return context;
}
async function check(id, fixture, run) {
  const context = await contextForPreview(fixture);
  const state = { requests: [], categoryFailure: false, facetFailure: false, searchFailure: false, ...fixture };
  if (fixture) await context.route(`${api}/**`, async route => {
    const url = new URL(route.request().url()), params = url.searchParams;
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    state.requests.push(url);
    let status = 200, body = [];
    if (url.pathname.endsWith('/auth/me')) { status = 401; body = {}; }
    else if (url.pathname.endsWith('/categories')) { status = state.categoryFailure ? 503 : 200; body = state.categoryFailure ? { title: 'Categories unavailable' } : [category]; }
    else if (url.pathname.endsWith('/attributes')) { status = state.facetFailure ? 503 : 200; body = state.facetFailure ? { title: 'Product filters unavailable' } : [{ key: 'fabric', displayName: 'Fabric', filterable: true, options: [{ key: 'cotton', label: 'Cotton' }] }]; }
    else if (url.pathname.includes('/images/')) return route.fulfill({ headers, contentType: 'image/webp', body: image });
    else if (url.pathname === '/api/v1/catalog/search') {
      const after = params.get('after');
      const offset = after ? products.findIndex(item => item.productId === after) + 1 : 0;
      const items = products.slice(offset, offset + 2);
      body = { mode: 'keyword-fallback', query: params.get('q'), items,
        nextAfter: offset + 2 < products.length ? items.at(-1).productId : null };
    }
    else if (url.pathname === '/api/v1/catalog/products') {
      if (params.has('after') && state.moreGate) await state.moreGate.promise;
      if (!params.has('after') && state.firstGate) await state.firstGate.promise;
      status = state.searchFailure || (params.has('after') && state.moreFailure) ? 503 : 200;
      let sorted = [...products];
      if (params.get('sort') === 'price_asc') sorted.sort((a, b) => a.startingPrice - b.startingPrice);
      if (params.get('sort') === 'price_desc') sorted.sort((a, b) => b.startingPrice - a.startingPrice);
      if (params.get('sort') === 'newest') sorted.reverse();
      if (state.empty || params.get('query') === 'no-match') sorted = [];
      const after = params.get('after');
      const offset = after ? sorted.findIndex(item => item.productId === after) + 1 : 0;
      let items = sorted.slice(offset, offset + 2);
      if (state.unknownStock) items = [{ ...products[0], availableStock: null }];
      if (state.missingImage) items = [{ ...products[0], primaryImageId: null }];
      if (params.has('after') && state.staleCursor) items = [];
      if (params.has('after') && state.duplicatePage) items = [sorted[0], sorted[2]];
      body = status !== 200 ? { title: 'Search temporarily unavailable' } : {
        items, nextAfter: offset + 2 < sorted.length && items.length ? items.at(-1).productId : null,
        ...(state.oldApi ? {} : { totalCount: sorted.length, appliedSort: params.get('sort') || 'relevance' }),
      };
    }
    await route.fulfill({ status, headers, json: body });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.bringToFront();
    await run({ context, page, state });
    results.push({ id, fixture: !!fixture, status: 'PASS' }); console.log(`PASS ${id}`);
  } catch (error) {
    results.push({ id, fixture: !!fixture, status: 'FAIL', error: error.message.slice(0, 2500) }); console.log(`FAIL ${id}: ${error.message.slice(0, 2500)}`);
    await capture(page, `${id}-failure`).catch(() => {});
  } finally {
    state.moreGate?.release(); state.firstGate?.release();
    await context.unrouteAll({ behavior: 'ignoreErrors' }); await context.close();
  }
}
const cards = page => page.locator('main .results .card h3');
const ready = page => page.locator('main').getByRole('status').filter({ hasText: /results.*loaded|products loaded|Search unavailable/ }).waitFor();
const catalogRequests = state => state.requests.filter(url => url.pathname === '/api/v1/catalog/products');
(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  try {
    await check('semantic-fallback-forwards-pagination-cursor', {}, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta&mode=semantic`); await ready(page);
      assert.equal(await cards(page).count(), 2);
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.waitForFunction(() => document.querySelectorAll('main .results .card h3').length === 4);
      const requests = state.requests.filter(url => url.pathname === '/api/v1/catalog/search');
      assert.equal(requests.at(-1).searchParams.get('after'), products[1].productId);
    });
    await check('full-count-server-order-and-pagination', {}, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta&vendor=browser-fixture`); await ready(page);
      assert.deepEqual(await cards(page).allTextContents(), products.slice(0, 2).map(item => item.name));
      await page.getByText('5 results for “kurta” · 2 loaded', { exact: true }).waitFor();
      await page.getByLabel('Sort results', { exact: true }).selectOption('price_asc'); await ready(page);
      assert.deepEqual(await cards(page).allTextContents(), [products[1].name, products[3].name]);
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.getByText('5 results for “kurta” · 4 loaded', { exact: true }).waitFor();
      assert.deepEqual(await cards(page).allTextContents(), [products[1], products[3], products[2], products[4]].map(item => item.name));
      const next = catalogRequests(state).find(url => url.searchParams.has('after'));
      assert.equal(next.searchParams.get('sort'), 'price_asc'); assert.equal(next.searchParams.get('vendor'), 'browser-fixture');
      assert.equal(next.searchParams.get('inStock'), 'true');
      await page.getByLabel('Sort results', { exact: true }).selectOption('newest'); await ready(page);
      assert.deepEqual(await cards(page).allTextContents(), [products[4].name, products[3].name]);
      assert.equal(catalogRequests(state).at(-1).searchParams.has('after'), false);
      await capture(page, 'fixture-server-sorted-search');
    });
    await check('filters-survive-reload-and-back', {}, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta&category=qa-clothing&sort=price_desc&minPrice=500&maxPrice=5000&attribute=fabric:cotton`); await ready(page);
      await page.getByLabel('Cotton', { exact: true }).waitFor();
      assert(await page.getByLabel('Cotton', { exact: true }).isChecked());
      assert.equal(await page.getByLabel('Minimum price (PKR)', { exact: true }).inputValue(), '500');
      assert.equal(catalogRequests(state).at(-1).searchParams.get('attribute'), 'fabric:cotton');
      await page.reload(); await ready(page);
      assert.equal(await page.getByLabel('Sort results', { exact: true }).inputValue(), 'price_desc');
      await page.getByLabel('Sort results', { exact: true }).selectOption('newest'); await ready(page);
      await page.goBack(); await ready(page);
      assert.equal(await page.getByLabel('Sort results', { exact: true }).inputValue(), 'price_desc');
      assert(await page.getByLabel('Cotton', { exact: true }).isChecked());
    });
    await check('draft-price-validation-before-submit', {}, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      const before = catalogRequests(state).length;
      await page.getByLabel('Minimum price (PKR)', { exact: true }).fill('5000');
      await page.getByLabel('Maximum price (PKR)', { exact: true }).fill('500');
      await page.getByText('Minimum price must not exceed maximum price.', { exact: true }).waitFor();
      assert(await page.getByRole('button', { name: 'Apply price range', exact: true }).isDisabled());
      assert.equal(catalogRequests(state).length, before);
      await page.getByLabel('Maximum price (PKR)', { exact: true }).fill('7000');
      await page.getByRole('button', { name: 'Apply price range', exact: true }).click(); await ready(page);
      assert.equal(new URL(page.url()).searchParams.get('minPrice'), '5000');
      assert.equal(catalogRequests(state).at(-1).searchParams.get('maxPrice'), '7000');
    });
    await check('invalid-link-can-clear-filters', {}, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta&sort=rating`);
      await page.getByRole('heading', { name: 'Check your search filters', exact: true }).waitFor();
      assert.equal(catalogRequests(state).length, 0);
      await page.getByRole('button', { name: 'Clear filters', exact: true }).click(); await ready(page);
      assert.equal(new URL(page.url()).searchParams.get('q'), 'kurta');
      assert.equal(new URL(page.url()).searchParams.has('sort'), false);
    });
    await check('load-more-failure-preserves-products', { moreFailure: true }, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Search temporarily unavailable' }).waitFor();
      assert.equal(await cards(page).count(), 2);
      state.moreFailure = false;
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.getByText('5 results for “kurta” · 4 loaded', { exact: true }).waitFor();
      assert.equal(await cards(page).count(), 4);
    });
    await check('late-pagination-cannot-append-to-new-query', { moreGate: gate() }, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.waitForFunction(() => document.querySelector('.pages button')?.disabled);
      await page.evaluate(() => { history.pushState({}, '', '/search?q=no-match'); dispatchEvent(new PopStateEvent('popstate')); });
      await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();
      state.moreGate.release();
      await page.waitForTimeout(200);
      assert.equal(await cards(page).count(), 0);
      await page.getByText('0 results for “no-match” · 0 loaded', { exact: true }).waitFor();
    });
    await check('stale-cursor-offers-refresh-instead-of-silent-truncation', { staleCursor: true }, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.getByRole('button', { name: 'Refresh results', exact: true }).waitFor();
      assert.equal(await cards(page).count(), 2);
      await page.getByText('2 products loaded · Total count unavailable', { exact: true }).waitFor();
    });
    await check('changing-results-never-render-duplicate-products', { duplicatePage: true }, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByRole('button', { name: 'Load more products', exact: true }).click();
      await page.getByRole('button', { name: 'Refresh results', exact: true }).waitFor();
      assert.deepEqual(await cards(page).allTextContents(), products.slice(0, 2).map(item => item.name));
    });
    await check('category-error-and-retry-preserve-results', { categoryFailure: true }, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByRole('button', { name: 'Retry categories', exact: true }).waitFor();
      assert.equal(await cards(page).count(), 2);
      state.categoryFailure = false;
      await page.getByRole('button', { name: 'Retry categories', exact: true }).click();
      await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('qa-clothing'); await ready(page);
      assert.equal(new URL(page.url()).searchParams.get('category'), 'qa-clothing');
    });
    await check('attribute-error-retry-retains-selected-filter', { facetFailure: true }, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta&category=qa-clothing&attribute=fabric:cotton`); await ready(page);
      await page.getByRole('button', { name: 'Retry product filters', exact: true }).waitFor();
      assert.equal(await cards(page).count(), 2);
      state.facetFailure = false;
      await page.getByRole('button', { name: 'Retry product filters', exact: true }).click();
      await page.getByLabel('Cotton', { exact: true }).waitFor();
      assert(await page.getByLabel('Cotton', { exact: true }).isChecked());
    });
    await check('old-api-count-and-sort-fallback', { oldApi: true }, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByText('2 products loaded · Total count unavailable', { exact: true }).waitFor();
      assert(await page.locator('select[aria-label="Sort results"] option[value="price_asc"]').isDisabled());
      assert.equal(await cards(page).count(), 2);
    });
    await check('old-api-cannot-silently-ignore-sort-link', { oldApi: true }, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta&sort=price_asc`); await ready(page);
      await page.getByRole('alert').filter({ hasText: 'Sorting is temporarily unavailable' }).waitFor();
      assert.equal(await cards(page).count(), 0);
      await page.getByLabel('Sort results', { exact: true }).selectOption('relevance'); await ready(page);
      assert.equal(await cards(page).count(), 2);
    });
    await check('search-error-is-distinct-from-empty', { searchFailure: true }, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      assert.equal(await page.getByRole('heading', { name: 'No matching products', exact: true }).count(), 0);
      state.searchFailure = false; state.empty = true;
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();
      await capture(page, 'fixture-empty-search');
    });
    await check('unknown-stock-not-searchable-or-counted-as-exact', { unknownStock: true }, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      assert.equal(await cards(page).count(), 0);
      await page.getByText('0 products loaded · Total count unavailable', { exact: true }).waitFor();
    });
    await check('missing-product-image-does-not-substitute-another-product', { missingImage: true }, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta`); await ready(page);
      await page.getByRole('img', { name: 'Product image unavailable', exact: true }).waitFor();
      assert.equal(await page.locator('.results .card img').count(), 0);
    });
    await check('loading-state-is-visible', { firstGate: gate() }, async ({ page, state }) => {
      await page.goto(`${origin}/search?q=kurta`);
      await page.getByText('Loading matching products…', { exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'No matching products', exact: true }).count(), 0);
      state.firstGate.release(); await ready(page);
    });
    await check('image-results-cannot-reuse-another-modality-cache', {}, async ({ context, page, state }) => {
      await context.addInitScript(product => { sessionStorage.setItem('sahulat-search-cache', JSON.stringify({ mode: 'voice', items: [product], nextAfter: null })); }, products[0]);
      await page.goto(`${origin}/search?mode=image`);
      await page.getByRole('alert').filter({ hasText: 'Search results expired' }).waitFor();
      assert.equal(await cards(page).count(), 0);
      assert.equal(catalogRequests(state).length, 0);
    });
    await check('responsive-filters-and-layout', {}, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta&category=qa-clothing`); await ready(page);
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        if (width <= 720) {
          await page.getByRole('button', { name: /^Filter results/ }).click();
          await page.getByRole('combobox', { name: 'Category', exact: true }).waitFor({ state: 'visible' });
          await page.getByRole('button', { name: /^Hide filters/ }).click();
          await page.getByRole('combobox', { name: 'Category', exact: true }).waitFor({ state: 'hidden' });
        }
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow at ${width}px`);
        await capture(page, `fixture-search-${width}`);
      }
    });
    await check('live-api-count-and-sort-capability', null, async ({ page }) => {
      const responsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/catalog/products' && response.request().method() === 'GET');
      await page.goto(`${origin}/search?mode=text`); const payload = await (await responsePromise).json(); await ready(page);
      assert.equal(await page.locator('main .error-state').count(), 0);
      liveSortContract = typeof payload.totalCount === 'number' && payload.appliedSort === 'relevance';
      if (liveSortContract) {
        await page.getByText(`${payload.totalCount} results · ${payload.items.length} loaded`, { exact: true }).waitFor();
        assert.equal(await page.locator('select[aria-label="Sort results"] option[value="newest"]').isDisabled(), false);
      } else {
        await page.getByText(/products loaded · Total count unavailable/).waitFor();
        assert(await page.locator('select[aria-label="Sort results"] option[value="newest"]').isDisabled());
      }
      await capture(page, liveSortContract ? 'live-search-current-api' : 'live-search-existing-api');
    });
  } finally {
    await browser?.close();
    const report = { origin, preview: preview || null, liveBackendSortContractVerified: liveSortContract,
      passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, preview ? 'results-preview.json' : 'results-main.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed }));
    if (report.failed) process.exitCode = 1;
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
