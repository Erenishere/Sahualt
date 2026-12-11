// Run against a local frontend with NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED=1.
// API responses are stubbed: this checks browser behavior, not model accuracy or SQL.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    const page = await browser.newPage({ permissions: ['microphone'] });
    const origin = process.env.BROWSER_TEST_URL || 'http://127.0.0.1:3100';
    const requests = [];
    const clicks = [];
    let unavailable = false;
    let changedRanking = false;
    const api = process.env.BROWSER_TEST_API || 'http://{localhost,127.0.0.1}:5272';
    const attachedResult = url => url.searchParams.get('mode') === 'fashionclip-live-multimodal' && url.searchParams.has('result');
    await page.route(`${api}/**`, async route => {
      const request = route.request();
      const url = request.url();
      const headers = { 'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (url.endsWith('/search/click')) {
        clicks.push(JSON.parse(request.postData()));
        return route.fulfill({ status: 204, headers });
      }
      let body = [];
      let status = 200;
      if (url.includes('/auth/me')) { status = 401; body = { title: 'Sign in' }; }
      else if (url.endsWith('/search/transcribe')) {
        const raw = request.postDataBuffer().toString('latin1');
        const language = raw.match(/name="language"\r\n\r\n([^\r]*)/)[1];
        body = { text: `${language} spoken kurta`, language };
      }
      else if (url.includes('/attributes')) body = [{ key: 'color', displayName: 'Color', filterable: true, options: [{ key: 'blue', label: 'Blue' }] }];
      else if (url.includes('/categories')) body = [{ categoryId: 'cat-1', parentId: null, name: 'Clothing', slug: 'clothing' }];
      else if (url.includes('/products')) body = { items: [], nextAfter: null };
      else if (url.includes('/fashionclip/')) {
        const raw = request.postDataBuffer()?.toString('utf8') || '';
        requests.push({ url, raw });
        if (unavailable) { status = 503; body = { title: 'Experimental FashionCLIP search is unavailable.' }; }
        else if (url.endsWith('/page') && changedRanking) {
          status = 409;
          body = { title: 'Search results changed or expired. Start the search again.' };
        }
        else {
          const field = name => raw.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`))?.[1];
          const language = field('language') || 'en';
          const hasVoice = field('reviewedVoice') === 'true';
          const results = url.endsWith('/text') ? [] : [{ product: {
            productId: url.endsWith('/page') ? '00000000-0000-0000-0000-000000000003' : '00000000-0000-0000-0000-000000000001',
            name: url.endsWith('/page') ? 'Next ranked fixture' : field('query') === 'second image request' ? 'Second image browser fixture' : 'Blue kurta browser fixture',
            vendorName: 'Browser fixture', vendorSlug: 'browser-fixture', primaryImageId: null,
            startingPrice: 1200, currency: 'PKR', availability: 'in_stock', availableStock: 3,
          }, matchedImageId: 'fixture-image', similarity: 0.8 }];
          body = { model: 'fashionclip', embeddingVersion: 'test', results, language,
            nextCursor: url.endsWith('/multimodal') ? 'opaque-ranked-page' : null,
            totalCount: url.endsWith('/text') ? 0 : 2,
            searchId: '00000000-0000-0000-0000-000000000002',
            query: url.endsWith('/text') ? JSON.parse(raw).query : field('query'),
            transcript: null, modalities: ['text', ...(raw.includes('name="image"') ? ['image'] : []), ...(hasVoice ? ['voice'] : [])] };
        }
      }
      await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(origin);
    await page.getByLabel('Search products', { exact: true }).last().fill('blue kurta');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('q') === 'blue kurta' && url.searchParams.get('mode') === 'fashionclip-live');
    await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();
    assert(requests.at(-1).url.endsWith('/text'));
    console.log('PASS text only: shareable URL and empty results');
    await page.getByLabel(/^Category/).selectOption('clothing');
    await page.getByLabel('Minimum price (PKR)', { exact: true }).fill('100');
    await page.getByLabel('Maximum price (PKR)', { exact: true }).fill('2000');
    await page.getByRole('button', { name: 'Apply price range' }).click();
    await page.getByLabel('Blue', { exact: true }).check();
    await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();

    async function attach(kind, language = 'en', correction) {
      await page.getByRole('button', { name: `Search by ${kind}`, exact: true }).click();
      const dialog = page.getByRole('dialog');
      if (kind === 'voice') {
        await dialog.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
        await page.waitForTimeout(1000);
        await dialog.getByRole('button', { name: 'Stop recording', exact: true }).click();
        await dialog.locator('audio').waitFor();
        await dialog.getByLabel('Spoken language', { exact: true }).selectOption(language);
        await dialog.getByRole('button', { name: 'Transcribe recording', exact: true }).click();
        if (correction) await dialog.getByLabel('Review transcript').fill(correction);
        await dialog.getByRole('button', { name: 'Use transcript', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
        return;
      }
      await dialog.locator(`input[type=file][accept${kind === 'image' ? '^="image"' : '^=".wav"'}]`).setInputFiles({
        name: kind === 'image' ? 'shirt.png' : 'speech.wav',
        mimeType: kind === 'image' ? 'image/png' : 'audio/wav',
        buffer: kind === 'image' ? Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZQAAAABJRU5ErkJggg==', 'base64') : Buffer.alloc(3244),
      });
      await dialog.getByRole('button', { name: `Attach ${kind}`, exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    const before = requests.length;
    await attach('image');
    assert.equal(requests.length, before, 'attaching must not start a search');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.waitForURL(attachedResult);
    await page.getByText('Inputs used: text, image', { exact: false }).waitFor();
    assert(requests.at(-1).raw.includes('name="image"'));
    for (const field of ['name="category"\r\n\r\nclothing', 'name="minimumPrice"\r\n\r\n100', 'name="maximumPrice"\r\n\r\n2000', 'name="attribute"\r\n\r\ncolor:blue']) assert(requests.at(-1).raw.includes(field));
    await page.getByRole('heading', { name: 'Blue kurta browser fixture' }).waitFor();
    console.log('PASS image plus text: deferred upload and cached results');

    const first = page.url();
    await page.getByRole('button', { name: 'Load more products', exact: true }).click();
    await page.getByRole('heading', { name: 'Next ranked fixture', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Blue kurta browser fixture' }).waitFor();
    assert.deepEqual(JSON.parse(requests.at(-1).raw), { cursor: 'opaque-ranked-page' });
    console.log('PASS next page uses only the cursor and appends ranked products');

    await page.getByLabel('Search products', { exact: true }).last().fill('second image request');
    await attach('image');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('heading', { name: 'Second image browser fixture' }).waitFor();
    assert.notEqual(page.url(), first);
    const second = page.url();
    await page.goBack();
    await page.getByRole('heading', { name: 'Blue kurta browser fixture' }).waitFor();
    assert.equal(page.url(), first);
    await page.goForward();
    await page.getByRole('heading', { name: 'Second image browser fixture' }).waitFor();
    changedRanking = true;
    await page.getByRole('button', { name: 'Load more products', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Search results changed or expired.' }).waitFor();
    await page.getByRole('heading', { name: 'Second image browser fixture' }).waitFor();
    await page.getByRole('button', { name: 'Start a new search', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('mode') === 'fashionclip-live');
    assert.equal(new URL(page.url()).searchParams.get('category'), 'clothing');
    await page.getByRole('button', { name: 'Search by image', exact: true }).waitFor();
    changedRanking = false;
    const wrongScope = new URL(second);
    wrongScope.searchParams.set('vendor', 'unrelated-store');
    await page.goto(wrongScope.toString());
    await page.getByText('Search results expired.', { exact: false }).waitFor();
    console.log('PASS Back and Forward retain distinct results and a changed scope is rejected');

    for (const language of ['en', 'ur', 'sd']) {
      await page.goto(`${origin}/search?q=blue&mode=fashionclip-live`);
      await attach('voice', language);
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await page.waitForURL(attachedResult);
      assert(requests.at(-1).raw.includes(`name="query"\r\n\r\nblue ${language} spoken kurta`));
      assert(requests.at(-1).raw.includes('name="reviewedVoice"\r\n\r\ntrue'));
      assert(!requests.at(-1).raw.includes('name="audio"'));
      console.log(`PASS reviewed recorded voice plus text: ${language}`);
    }
    await page.goto(`${origin}/search?q=blue&mode=fashionclip-live`);
    await attach('image');
    await attach('voice', 'sd', 'corrected blue kurta');
    if (process.env.BROWSER_TEST_SCREENSHOT) await page.screenshot({ path: process.env.BROWSER_TEST_SCREENSHOT, fullPage: true });
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.waitForURL(attachedResult);
    await page.getByText('Inputs used: text, voice, image', { exact: false }).waitFor();
    await page.reload();
    assert(requests.at(-1).raw.includes('name="query"\r\n\r\nblue corrected blue kurta'));
    assert(!requests.at(-1).raw.includes('sd spoken kurta'));
    await page.getByText('Transcript: corrected blue kurta', { exact: false }).waitFor();
    console.log('PASS all three inputs and cached page reload');
    unavailable = true;
    await page.goto(`${origin}/search?q=blue&mode=fashionclip-live&category=clothing&minPrice=100&vendor=browser-fixture`);
    await attach('image');
    await attach('voice');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'unavailable' }).first().waitFor();
    await page.getByRole('button', { name: 'Remove image' }).waitFor();
    await page.getByRole('button', { name: 'Search by text instead', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('mode') === 'text');
    const fallback = new URL(page.url()).searchParams;
    assert.equal(fallback.get('q'), 'blue en spoken kurta');
    assert.equal(fallback.get('category'), 'clothing');
    assert.equal(fallback.get('minPrice'), '100');
    assert.equal(fallback.get('vendor'), 'browser-fixture');
    assert.equal(fallback.get('source'), 'voice');
    console.log('PASS 503: attachment retained and explicit text fallback keeps the query and filters');
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(`${origin}/search?mode=fashionclip-live-multimodal`);
    await page.getByText('Search results expired.', { exact: false }).waitFor();
    console.log('PASS missing cache: asks to repeat search');
    unavailable = false;
    await page.goto(`${origin}/search?q=blue&mode=fashionclip-live`);
    await attach('image');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('heading', { name: 'Blue kurta browser fixture' }).waitFor();
    const clickResponse = page.waitForResponse(response => response.url().endsWith('/search/click'));
    await page.getByRole('link', { name: /Blue kurta browser fixture/ }).click();
    await clickResponse;
    assert.deepEqual(clicks.at(-1), { searchId: '00000000-0000-0000-0000-000000000002',
      productId: '00000000-0000-0000-0000-000000000001' });
    console.log('PASS result click: original search and product identifiers sent');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
