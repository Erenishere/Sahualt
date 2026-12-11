// Visible homepage acceptance. Synthetic responses are confined to labelled browser contexts.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const origin = process.env.BROWSER_TEST_URL || 'http://localhost:3000';
const preview = process.env.SAHULAT_PREVIEW_URL;
const api = 'http://localhost:5272';
const output = process.env.BROWSER_TEST_OUTPUT || path.resolve(__dirname, '../../docs/uat/phase-two-home');
const referenceImage = fs.readFileSync(path.resolve(__dirname, '../public/home/hero-editorial.webp'));
const results = [];
const selectedCase = process.argv.find(argument => argument.startsWith('--case='))?.slice(7);
const category = { categoryId: '00000000-0000-0000-0000-000000000010', parentId: null, name: 'Kurtas & Suits', slug: 'kurtas-and-suits' };
const product = {
  productId: '00000000-0000-0000-0000-000000000020', name: 'Browser QA cotton kurta',
  vendorId: '00000000-0000-0000-0000-000000000030', vendorName: 'Contract QA store', vendorSlug: 'contract-qa-store',
  category: category.name, startingPrice: 2500, currency: 'PKR', availability: 'in_stock',
  availableStock: 3, allowsOffers: true, primaryImageId: '00000000-0000-0000-0000-000000000040',
};
const second = { ...product, productId: '00000000-0000-0000-0000-000000000021', name: 'Browser QA lawn suit' };
const fixtureProducts = [product, second,
  { ...product, productId: '00000000-0000-0000-0000-000000000022', name: 'UAT promotion must stay hidden', vendorName: 'Fashion UAT', vendorSlug: 'fashion-uat' },
  { ...product, productId: '00000000-0000-0000-0000-000000000023', name: 'Unknown stock must stay hidden', availableStock: null },
];
let browser;

async function check(id, fixture, run) {
  if (selectedCase && id !== selectedCase) return;
  try { await run(); results.push({ id, fixture, status: 'PASS' }); console.log(`PASS ${id}`); }
  catch (error) { results.push({ id, fixture, status: 'FAIL', error: error.message.slice(0, 3000) }); console.log(`FAIL ${id}: ${error.message.slice(0, 3000)}`); }
}

async function contextWithPreview(microphone = false) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Chrome requires loopback access for a document fulfilled by the test proxy.
  // This permission is scoped to this disposable context and the local app origin.
  await context.grantPermissions(['local-network-access', ...(microphone ? ['microphone'] : [])], { origin });
  // Only this test context reads frontend files from the isolated preview. The browser's
  // app origin stays unchanged, so real API CORS and origin checks remain in force.
  if (preview) await context.route(`${origin}/**`, async route => {
    const requestUrl = new URL(route.request().url());
    const target = new URL(preview);
    requestUrl.host = target.host;
    requestUrl.protocol = target.protocol;
    const response = await route.fetch({ url: requestUrl.href });
    await route.fulfill({ response });
  });
  return context;
}

async function closeContext(context) {
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await context.close();
}

async function fixturePage(scenario = {}) {
  const context = await contextWithPreview(true);
  const requests = [];
  await context.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => { document.title = 'BROWSER FIXTURE | Sahulat homepage QA'; });
  });
  await context.route(`${api}/**`, async route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    requests.push({ path: url.pathname, params: url.searchParams, raw: request.postDataBuffer() });
    let status = 200, body = [];
    if (url.pathname.endsWith('/auth/me')) { status = 401; body = {}; }
    else if (url.pathname.endsWith('/catalog/categories')) {
      status = scenario.categoryFailure ? 503 : 200;
      body = scenario.categoryFailure ? { title: 'Category service unavailable' } : scenario.empty ? [] : [category];
    } else if (url.pathname.includes('/images/')) {
      return route.fulfill({ headers, contentType: 'image/webp', body: referenceImage });
    } else if (url.pathname === '/api/v1/catalog/products') {
      if (scenario.networkFailure) return route.abort('internetdisconnected');
      if (scenario.productsGate) await scenario.productsGate;
      status = scenario.productFailure ? 503 : 200;
      body = scenario.productFailure ? { title: 'Catalog service unavailable' } : { items: scenario.empty ? [] : fixtureProducts, nextAfter: null };
    } else if (url.pathname === `/api/v1/catalog/products/${product.productId}`) {
      body = { ...product, description: 'Explicit browser-only product fixture.', vendorDescription: null, listings: [{
        listingId: '00000000-0000-0000-0000-000000000050', variantId: '00000000-0000-0000-0000-000000000060',
        variantCode: 'qa', color: null, size: null, price: product.startingPrice, currency: 'PKR',
        availability: 'in_stock', availableStock: 3, allowsOffers: true,
      }] };
    } else if (url.pathname.endsWith('/search/image')) {
      if (scenario.imageGate) await scenario.imageGate;
      body = { mode: 'image', query: null, items: [], nextAfter: null };
    } else if (url.pathname.endsWith('/search/transcribe')) {
      const raw = request.postDataBuffer();
      assert(raw.includes(Buffer.from('RIFF')) && raw.includes(Buffer.from('WAVE')), 'Recording must be WAV');
      body = { text: 'raw red dress', language: 'ur' };
    } else if (url.pathname.includes('/experimental/fashionclip/')) {
      status = scenario.searchFailure ? 503 : 200;
      const raw = request.postDataBuffer()?.toString('utf8') || '';
      const query = url.pathname.endsWith('/text') ? JSON.parse(raw).query
        : raw.match(/name="query"\r\n\r\n([^\r]*)/)?.[1] || null;
      body = scenario.searchFailure ? { title: 'Search temporarily unavailable' }
        : { model: 'fashionclip', embeddingVersion: 'browser-contract-fixture', query, modalities: [], results: [] };
    }
    await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: 'body::after{content:"BROWSER TEST FIXTURE · SYNTHETIC RESPONSES";position:fixed;bottom:8px;right:8px;z-index:99999;max-width:90vw;padding:8px;background:#073a30;color:white;font:11px sans-serif;border:2px solid #ed704e}' });
  return { context, page, requests, errors };
}

async function fixtureCheck(id, scenario, run) {
  await check(id, true, async () => {
    const state = await fixturePage(scenario);
    try { await run(state); assert.deepEqual(state.errors, []); }
    finally { await closeContext(state.context); }
  });
}

async function capture(page, name) {
  const width = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
  assert(width.document <= width.viewport + 1, `Horizontal overflow: ${JSON.stringify(width)}`);
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
}

async function attachImage(page) {
  await page.getByRole('button', { name: 'Search by image', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'reference.webp', mimeType: 'image/webp', buffer: referenceImage });
  await dialog.getByRole('img', { name: 'Uploaded preview' }).waitFor();
  await dialog.getByRole('button', { name: 'Attach image', exact: true }).click();
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    await check('live-home-and-responsive-layout', false, async () => {
      const context = await contextWithPreview();
      const live = { stage: 'navigation', responses: [], pending: [] };
      let page;
      try {
        page = await context.newPage();
        await page.bringToFront();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('response', response => {
          if (response.url().startsWith(api)) live.responses.push({ path: new URL(response.url()).pathname, status: response.status() });
          live.pending = live.pending.filter(url => url !== response.url());
        });
        page.on('request', request => { live.pending.push(request.url()); });
        const response = await page.goto(origin, { waitUntil: 'domcontentloaded' });
        assert.equal(response.status(), 200);
        live.stage = 'trust bar';
        await page.getByText('Sahulat never asks for advance payment on WhatsApp.', { exact: true }).waitFor();
        live.stage = 'products';
        await page.locator('.customer-home .cards, .customer-home .catalog-state').waitFor();
        live.stage = 'categories';
        await page.locator('.home-category-section .home-categories, .home-category-section .home-section-state').waitFor();
        assert.equal(await page.locator('main').getByRole('alert').count(), 0);
        assert.equal(await page.locator('.customer-home .card').filter({ hasText: /UAT|demo|fixture/i }).count(), 0);
        assert.equal(await page.locator('.marketplace-nav').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)');
        for (const width of [1440, 768, 390, 320]) {
          live.stage = `screenshot ${width}`;
          await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
          await capture(page, `live-home-${width}`);
        }
        assert.deepEqual(errors, []);
      } catch (error) {
        if (page) await page.screenshot({ path: path.join(output, 'live-home-failure.png'), fullPage: true }).catch(() => {});
        throw new Error(`${live.stage}: ${error.message}\nPublic network state: ${JSON.stringify(live)}`);
      } finally { await closeContext(context); }
    });

    await fixtureCheck('eligible-products-and-independent-categories', {}, async ({ page, requests }) => {
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      assert.equal(await page.locator('.customer-home .cards .card').count(), 2);
      assert.equal(await page.getByText('UAT promotion must stay hidden', { exact: true }).count(), 0);
      assert.equal(await page.getByText('Unknown stock must stay hidden', { exact: true }).count(), 0);
      await page.locator('.home-categories').getByRole('link', { name: category.name, exact: true }).waitFor();
      const request = requests.find(item => item.path === '/api/v1/catalog/products');
      assert.equal(request.params.get('inStock'), 'true');
      assert.equal(request.params.get('currency'), 'PKR');
      await capture(page, 'fixture-populated-home');
    });

    await fixtureCheck('category-navigation-uses-api-slug', {}, async ({ page }) => {
      await page.locator('.home-categories').getByRole('link', { name: category.name, exact: true }).click();
      await page.waitForURL(url => url.pathname === '/search' && url.searchParams.get('category') === category.slug);
    });

    await fixtureCheck('all-categories-opens-mobile-filters', {}, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('link', { name: 'All categories', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/search' && url.searchParams.get('filters') === '1');
      await page.locator('#search-filters').waitFor();
      const toggle = page.getByRole('button', { name: 'Hide filters' });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await toggle.click();
      await page.locator('#search-filters').waitFor({ state: 'hidden' });
    });

    await fixtureCheck('product-card-opens-returned-product', {}, async ({ page }) => {
      await page.getByRole('heading', { name: product.name, exact: true }).click();
      await page.waitForURL(`${origin}/product/${product.productId}`);
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
    });

    await fixtureCheck('empty-states-for-each-rail', { empty: true }, async ({ page }) => {
      await page.getByText('No categories are available yet.', { exact: true }).waitFor();
      await page.getByRole('heading', { name: 'No available products to feature yet.', exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Explore local stores', exact: true }).count(), 0);
      assert.equal(await page.locator('main').getByRole('alert').count(), 0);
      await capture(page, 'fixture-empty-home');
    });

    const productOutage = { productFailure: true };
    await fixtureCheck('product-outage-preserves-categories-and-retries', productOutage, async ({ page }) => {
      await page.getByRole('alert').filter({ hasText: 'Catalog service unavailable' }).waitFor();
      await page.locator('.home-categories').getByRole('link', { name: category.name, exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'No available products to feature yet.', exact: true }).count(), 0);
      await capture(page, 'fixture-product-error');
      productOutage.productFailure = false;
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
    });

    const categoryOutage = { categoryFailure: true };
    await fixtureCheck('category-outage-preserves-products-and-retries', categoryOutage, async ({ page }) => {
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      await page.getByRole('alert').filter({ hasText: 'Categories are unavailable.' }).waitFor();
      categoryOutage.categoryFailure = false;
      await page.getByRole('button', { name: 'Retry categories', exact: true }).click();
      await page.locator('.home-categories').getByRole('link', { name: category.name, exact: true }).waitFor();
    });

    const offline = { productFailure: true };
    await fixtureCheck('offline-retry-preserves-query-and-recovers', offline, async ({ context, page }) => {
      await page.getByRole('alert').filter({ hasText: 'Catalog service unavailable' }).waitFor();
      await page.locator('main').getByRole('textbox', { name: 'Search products', exact: true }).fill('cotton kurta');
      offline.networkFailure = true;
      await context.setOffline(true);
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'You’re offline.' }).waitFor();
      assert.equal(await page.locator('main').getByRole('textbox', { name: 'Search products', exact: true }).inputValue(), 'cotton kurta');
      offline.productFailure = false; offline.networkFailure = false;
      await context.setOffline(false);
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
    });

    let releaseProducts;
    const slowProducts = { productsGate: new Promise(resolve => { releaseProducts = resolve; }) };
    await fixtureCheck('product-loading-does-not-block-categories', slowProducts, async ({ page }) => {
      try {
        await page.getByText('Loading products…', { exact: true }).waitFor();
        await page.locator('.home-categories').getByRole('link', { name: category.name, exact: true }).waitFor();
        await capture(page, 'fixture-products-loading');
      } finally { releaseProducts(); }
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
    });

    await fixtureCheck('empty-query-and-enter-button-parity', {}, async ({ page, requests }) => {
      assert.equal(await page.getByRole('button', { name: 'Search', exact: true }).isDisabled(), true);
      const input = page.locator('main').getByRole('textbox', { name: 'Search products', exact: true });
      await input.fill('cotton kurta');
      const enterRequest = page.waitForRequest(request => request.url().endsWith('/fashionclip/text'));
      await input.press('Enter'); await enterRequest;
      await page.waitForURL(url => url.searchParams.get('q') === 'cotton kurta' && url.searchParams.get('mode') === 'fashionclip-live');
      await page.goto(origin); await input.fill('cotton kurta');
      const buttonRequest = page.waitForRequest(request => request.url().endsWith('/fashionclip/text'));
      await page.getByRole('button', { name: 'Search', exact: true }).click(); await buttonRequest;
      await page.waitForURL(url => url.searchParams.get('q') === 'cotton kurta' && url.searchParams.get('mode') === 'fashionclip-live');
      const queries = requests.filter(item => item.path.endsWith('/fashionclip/text')).map(item => JSON.parse(item.raw).query);
      assert(queries.length >= 2 && queries.every(query => query === 'cotton kurta'));
    });

    await fixtureCheck('suggested-search-preserves-supported-mode', {}, async ({ page }) => {
      await page.getByRole('button', { name: 'Lawn suit', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('q') === 'Lawn suit' && url.searchParams.get('mode') === 'fashionclip-live');
    });

    await fixtureCheck('image-validation-focus-remove-and-no-early-search', {}, async ({ page, requests }) => {
      const trigger = page.getByRole('button', { name: 'Search by image', exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog');
      assert.equal(await dialog.getByRole('button', { name: 'Attach image', exact: true }).isDisabled(), true);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Close image search');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Browse image');
      await dialog.locator('input[type=file]').setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid') });
      await dialog.getByRole('alert').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
      await attachImage(page);
      await page.getByText('Image: reference.webp', { exact: true }).waitFor();
      assert.equal(requests.filter(item => item.path.includes('/fashionclip/')).length, 0);
      await page.getByRole('button', { name: 'Remove image', exact: true }).click();
      assert.equal(await page.getByText('Image: reference.webp', { exact: true }).count(), 0);
    });

    let releaseImage;
    const delayedImage = { imageGate: new Promise(resolve => { releaseImage = resolve; }) };
    await fixtureCheck('cancelled-image-request-cannot-navigate-later', delayedImage, async ({ page }) => {
      await page.goto(`${origin}/search?q=kurta&mode=text`);
      await page.locator('.cards .card').first().waitFor();
      await page.getByRole('button', { name: 'Search by image', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.locator('input[type=file]').setInputFiles({ name: 'reference.webp', mimeType: 'image/webp', buffer: referenceImage });
      const sent = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/search/image'));
      await dialog.getByRole('button', { name: 'Find similar products', exact: true }).click();
      await sent;
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      const response = page.waitForResponse(item => new URL(item.url()).pathname.endsWith('/search/image'));
      releaseImage(); await response;
      await page.waitForTimeout(100); // Let the completed response reach the cancelled component.
      assert.equal(new URL(page.url()).searchParams.get('mode'), 'text');
      assert.equal(await page.getByRole('dialog').count(), 0);
    });

    const searchOutage = { searchFailure: true };
    await fixtureCheck('failed-combined-search-retains-input-and-retries', searchOutage, async ({ page, requests }) => {
      await page.locator('main').getByRole('textbox', { name: 'Search products', exact: true }).fill('cotton');
      await attachImage(page);
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Search temporarily unavailable' }).waitFor();
      assert.equal(await page.locator('main').getByRole('textbox', { name: 'Search products', exact: true }).inputValue(), 'cotton');
      await page.getByText('Image: reference.webp', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/');
      searchOutage.searchFailure = false;
      await page.getByRole('button', { name: 'Try search again', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('mode') === 'fashionclip-live-multimodal');
      assert.equal(requests.filter(item => item.path.endsWith('/multimodal')).length, 2);
    });

    await fixtureCheck('reviewed-voice-image-and-text-submit-one-query', {}, async ({ page, requests }) => {
      await page.locator('main').getByRole('textbox', { name: 'Search products', exact: true }).fill('cotton');
      await attachImage(page);
      await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
      await page.waitForTimeout(700); // Allow Chrome's synthetic microphone to produce a decodable recording.
      await dialog.getByRole('button', { name: 'Stop recording', exact: true }).click();
      await dialog.getByRole('button', { name: 'Use transcript', exact: true }).waitFor();
      await dialog.getByLabel('Review transcript', { exact: true }).fill('blue kurta');
      assert.equal(requests.filter(item => item.path.endsWith('/multimodal')).length, 0);
      await dialog.getByRole('button', { name: 'Use transcript', exact: true }).click();
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('mode') === 'fashionclip-live-multimodal');
      const raw = requests.find(item => item.path.endsWith('/multimodal')).raw.toString('utf8');
      assert.equal(raw.match(/name="query"\r\n\r\n([^\r]*)/)[1], 'cotton blue kurta');
      assert(!raw.includes('raw red dress'));
      assert(raw.includes('name="image"') && raw.includes('name="audio"'), 'Recording is a separate provenance part');
      await page.getByText(/Inputs used: text, voice, image/).waitFor();
      await capture(page, 'fixture-reviewed-combined-search');
    });

    await fixtureCheck('microphone-denial-supports-typed-fallback', {}, async ({ page }) => {
      await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Browser contract test denial', 'NotAllowedError'); }; });
      await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
      await page.getByRole('dialog').getByRole('alert').filter({ hasText: 'permission was denied' }).waitFor();
      await page.getByRole('button', { name: 'Cancel and type instead', exact: true }).click();
      await page.locator('main').getByRole('textbox', { name: 'Search products', exact: true }).fill('lawn suit');
      assert.equal(await page.getByRole('button', { name: 'Search', exact: true }).isEnabled(), true);
    });
  } finally {
    if (browser) await browser.close();
    const report = { origin, preview: preview || null, liveMlVerified: false,
      passed: results.filter(item => item.status === 'PASS').length, failed: results.filter(item => item.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, selectedCase ? 'results-selected.json' : 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed, liveMlVerified: false }));
    if (report.failed) process.exitCode = 1;
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
