// Visible, real local UAT. No inference or catalog success responses are mocked.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const evidenceRoot = path.join(root, 'docs/uat/fashion-search');
const directory = path.join(evidenceRoot, 'review-first-live');
fs.mkdirSync(directory, { recursive: true });
const web = 'http://localhost:3000', api = 'http://localhost:5272';
const audioRoot = path.join(root, 'ml-pipeline/artifacts/voice_evaluation_v1/audio');
const voiceClips = [
  ['en', 'English', '1038214857203833067.wav'],
  ['ur', 'Urdu', '10396706355132117002.wav'],
  ['sd', 'Sindhi', '10365655603807326080.wav'],
  ['ps', 'Experimental Pashto', '10254002339876705778.wav'],
];
const results = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser, page;
const html = value => String(value).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x]);
function report() {
  fs.writeFileSync(path.join(directory, 'search-results.json'), JSON.stringify({
    runAt: new Date().toISOString(),
    method: 'Visible Chrome, real local APIs and the existing seven-item demo catalog. Voice uses cached public FLEURS read speech played through Chrome’s test microphone. The review edit supplies a known fashion query for the retrieval check.',
    results,
  }, null, 2) + '\n');
  fs.writeFileSync(path.join(directory, 'index.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fashion search UAT</title><style>body{font:16px/1.6 system-ui;max-width:1000px;margin:35px auto;padding:20px;background:#f6f4ed;color:#15382c}article{padding:22px;margin:20px 0;background:white;border:1px solid #ddd;border-radius:12px}img{max-width:300px;max-height:220px;object-fit:cover;object-position:top}.FAIL,.BLOCKED{color:#a73825}.PASS{color:#147447}pre{white-space:pre-wrap}</style><h1>Fashion search: real visual UAT</h1><p><a href="http://localhost:3000/shop/fashion-uat">Open fashion-only store</a> · <a href="../scope-validation.md">Earlier UAT scope and limitations</a></p><p>Voice uses public read speech through the browser test microphone. The edit supplies a known fashion query.</p>' + results.map(r => '<article><strong class="' + r.status + '">' + html(r.status + ' · ' + r.id) + '</strong><h2>' + html(r.story) + '</h2><p>' + html(r.expected) + '</p><pre>' + html(r.actual) + '</pre>' + (r.image ? '<a href="' + r.image + '"><img src="' + r.image + '" alt="' + html(r.story) + '"></a>' : '') + '</article>').join('') + '</html>');
}
async function label(text) {
  await page.evaluate(text => {
    document.getElementById('search-uat-observer')?.remove();
    const box = document.createElement('aside'); box.id = 'search-uat-observer'; box.textContent = text;
    box.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;padding:14px;background:#123d30;color:white;border:2px solid #e79764;border-radius:10px;z-index:2147483647;font:15px system-ui;pointer-events:none';
    document.body.append(box);
  }, text);
}
async function go(route) {
  await page.goto(web + route); await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await pause(1200);
}
async function screenshot(name) {
  await page.evaluate(() => document.getElementById('search-uat-observer')?.remove());
  await page.screenshot({ path: path.join(directory, name), fullPage: true });
}
async function check(id, story, expected, work) {
  const item = { id, story, expected, status: 'RUNNING', actual: '' }; results.push(item);
  console.log('START ' + id + ' ' + story); await label(id + ' | ' + story + ' | ' + expected);
  try { item.actual = await work() || 'Expected behavior observed.'; item.status = 'PASS'; }
  catch (error) { item.actual = error.message.slice(0, 1200); item.status = 'FAIL'; }
  item.image = id + '.png'; await screenshot(item.image);
  console.log(item.status + ' ' + id + ' ' + item.actual); report();
}
async function run() {
  browser = await chromium.launch({
    channel: 'chrome', headless: false, args: ['--start-maximized'],
  });
  page = await browser.newPage({ viewport: { width: 1365, height: 900 } }); page.setDefaultTimeout(15000);
  await go('/');
  assert.equal((await page.request.get(api + '/health/ready')).status(), 200, 'Local API readiness');
  const legacy = await page.request.post(api + '/api/v1/catalog/search/voice', { headers: { Origin: web } });
  assert.equal(legacy.status(), 410, 'The running API must retire direct audio search');
  const catalog = JSON.parse(fs.readFileSync(path.join(evidenceRoot, 'catalog.json'), 'utf8'));
  const scope = '&vendor=fashion-uat';
  await check('S01', 'Fashion-only storefront', 'Seven published, in-stock products, all belonging to the new UAT vendor.', async () => {
    await go('/shop/fashion-uat');
    const response = await page.request.get(api + '/api/v1/catalog/products?vendor=fashion-uat&inStock=true&limit=50');
    assert.equal(response.status(), 200); const data = await response.json(); assert.equal(data.items.length, 7);
    assert(data.items.every(p => p.vendorId === catalog.vendorId && p.availableStock > 0));
    assert(data.items.every(p => catalog.products.some(known => known.productId === p.productId)));
    return 'Seven fashion-only demonstration products; existing unrelated stores were preserved.';
  });
  for (const [id, query, target] of [['S02','green embroidered kurta','Emerald Embroidered Lawn Kurta'], ['S03','embroidered khussa shoes','Embroidered Khussa'], ['S04','chiffon scarf','Premium Chiffon Scarf']]) {
    await check(id, 'Text search: ' + query, 'Expected fashion item appears in the top three semantic results; no other vendor leaks.', async () => {
      await go('/search?mode=fashionclip-live' + scope);
      await page.getByLabel('Search products', { exact: true }).last().fill(query);
      const response = page.waitForResponse(r => r.url().endsWith('/fashionclip/text'));
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const result = await response; assert.equal(result.status(), 200); const data = await result.json();
      assert(data.results.every(r => r.product.vendorId === catalog.vendorId));
      const rank = data.results.findIndex(r => r.product.name === target) + 1;
      assert(rank >= 1 && rank <= 3, `${target} rank was ${rank || 'missing'}.`);
      return 'Expected item rank: ' + rank + '. Exploratory local example; no aggregate relevance score claimed.';
    });
  }
  const garment = catalog.products[0];
  async function attachImage() {
    await page.getByRole('button', { name: 'Search by image', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles(path.join(root, garment.imagePath));
    await page.getByAltText('Uploaded preview', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Attach image', exact: true }).click();
  }
  await check('S05', 'Image-only search', 'Real FashionCLIP retrieves the matching fashion product in its top three results.', async () => {
    await go('/search?mode=fashionclip-live' + scope); await attachImage();
    const response = page.waitForResponse(r => r.url().endsWith('/fashionclip/multimodal'));
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const result = await response; assert.equal(result.status(), 200); const data = await result.json();
    const rank = data.results.findIndex(r => r.product.productId === garment.productId) + 1;
    assert(rank >= 1 && rank <= 3, 'Matching image product missing from top three.');
    assert(data.results.every(r => r.product.vendorId === catalog.vendorId));
    await page.getByRole('heading', { name: garment.name, exact: true }).waitFor();
    return 'Reference garment rank: ' + rank;
  });
  await check('S06', 'Image + context + explicit budget', 'Text/image search respects the selected PKR 5,000 budget and fashion vendor.', async () => {
    await go('/search?mode=fashionclip-live' + scope);
    await page.getByLabel('Maximum price (PKR)', { exact: true }).fill('5000');
    await page.getByRole('button', { name: 'Apply price range', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('maxPrice') === '5000');
    await page.getByLabel('Search products', { exact: true }).last().fill('for office wear'); await attachImage();
    const response = page.waitForResponse(r => r.url().endsWith('/fashionclip/multimodal'));
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const result = await response; assert.equal(result.status(), 200); const data = await result.json();
    assert(data.results.length > 0); assert(data.results.every(r => r.product.startingPrice <= 5000 && r.product.vendorId === catalog.vendorId));
    await page.getByText('Resolved query: for office wear', { exact: true }).waitFor();
    return `${data.results.length} results within PKR 5,000.`;
  });
  await check('S07', 'Search image validation', 'A text document cannot be used as an image query.', async () => {
    await go('/shop/fashion-uat'); await page.getByRole('button', { name: 'Search by image', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.locator('input[type=file]').setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
    await dialog.getByRole('alert').waitFor(); assert.equal(await dialog.getByRole('button', { name: 'Attach image', exact: true }).isDisabled(), true);
  });
  await check('S08', 'Mobile recording dialog', 'Voice uses live microphone controls and transcript review, with no audio file picker.', async () => {
    await page.setViewportSize({ width: 390, height: 844 }); await go('/shop/fashion-uat');
    await page.getByRole('button', { name: 'Search by voice', exact: true }).click(); const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Start recording', exact: true }).waitFor(); assert.equal(await dialog.locator('input[type=file]').count(), 0);
    const width = await page.evaluate(() => ({ actual: innerWidth, document: document.documentElement.scrollWidth })); assert(width.document <= width.actual + 1);
  });
  await browser.close();
  for (const [language, name, file] of voiceClips) {
    const clip = path.join(audioRoot, language, file);
    assert(fs.existsSync(clip), `Missing prepared FLEURS clip for ${name}`);
    browser = await chromium.launch({ channel: 'chrome', headless: false, args: [
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${clip}%noloop`,
    ] });
    page = await browser.newPage({ permissions: ['microphone'], viewport: { width: 1365, height: 900 } });
    page.setDefaultTimeout(15000);
    await go('/search?mode=fashionclip-live' + scope);
    await check('voice-' + language, name + ' recording and reviewed search', 'One real transcription after Stop, then live catalog search using only the edited text and typed context.', async () => {
      let transcriptions = 0;
      page.on('request', request => {
        if (request.method() === 'POST' && request.url().endsWith('/search/transcribe')) transcriptions++;
      });
      const composer = page.locator('main');
      await composer.getByRole('textbox', { name: 'Search products', exact: true }).fill('green');
      if (language === 'ur') await attachImage();
      await composer.getByRole('button', { name: 'Search by voice', exact: true }).click();
      const dialog = page.getByRole('dialog');
      const spokenLanguage = dialog.getByLabel('Spoken language');
      const stop = dialog.getByRole('button', { name: 'Stop recording', exact: true });
      await stop.waitFor();
      if (await spokenLanguage.inputValue() !== language) {
        await spokenLanguage.selectOption(language);
        await dialog.getByRole('button', { name: 'Start recording', exact: true }).click();
        await stop.waitFor();
      }
      await pause((fs.statSync(clip).size - 44) / 32 + 500);
      assert.equal(transcriptions, 0);
      const started = Date.now();
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/search/transcribe'), { timeout: 120000 }),
        stop.click(),
      ]);
      assert.equal(response.status(), 200, await response.text());
      const raw = await response.json();
      assert.equal(raw.language, language);
      assert(raw.text.trim(), 'The real model must return recognized speech');
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      const reviewed = 'embroidered lawn kurta';
      assert.notEqual(raw.text.trim(), reviewed);
      await dialog.getByRole('button', { name: 'Use transcript', exact: true }).waitFor();
      await dialog.getByLabel('Review transcript').fill(reviewed);
      await dialog.getByRole('button', { name: 'Use transcript', exact: true }).click();
      const [search] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/fashionclip/multimodal'), { timeout: 45000 }),
        composer.getByRole('button', { name: 'Search', exact: true }).click(),
      ]);
      assert.equal(search.status(), 200, await search.text());
      const data = await search.json();
      assert.equal(data.query, 'green ' + reviewed);
      assert(data.results.every(r => r.product.vendorId === catalog.vendorId && r.product.availableStock > 0));
      const rank = data.results.findIndex(r => r.product.productId === garment.productId) + 1;
      assert(rank >= 1 && rank <= 3, 'Expected garment in top three');
      await page.getByText('Resolved query: green ' + reviewed, { exact: true }).waitFor();
      await page.getByText(new RegExp('Inputs used: text, voice' + (language === 'ur' ? ', image' : '') + '$')).waitFor();
      await page.getByRole('heading', { name: garment.name, exact: true }).waitFor();
      assert.equal(transcriptions, 1, 'Search must reuse the reviewed transcript');
      return `Real transcription in ${seconds}s after Stop. Catalog match at rank ${rank}.`;
    });
    await browser.close();
  }
  console.log('REPORT ' + path.join(directory, 'index.html'));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}

run().catch(error => {
  console.error(error.message.split('Call log:')[0]);
  results.push({ id: 'ENV', story: 'UAT runner', status: 'BLOCKED', expected: 'Real API and configured test data.', actual: error.message.split('Call log:')[0].slice(0,500) }); report(); process.exitCode = 1;
}).finally(() => browser?.close());
