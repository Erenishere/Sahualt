// Browser contract tests: actual MediaRecorder with Chrome's synthetic mic; HTTP inference is stubbed.
// These are not real-speech quality or live-model UAT results.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.BROWSER_TEST_URL || 'http://localhost:3000';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const context = await browser.newContext({ permissions: ['microphone'] });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const searches = [], transcriptions = [], errors = [];
  let offline = 0;
  page.on('pageerror', e => errors.push(e.message));
  await context.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.__uatTracks = [];
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await original(...args); window.__uatTracks.push(...stream.getTracks()); return stream;
    };
  });
  await page.route('http://{localhost,127.0.0.1}:5272/**', async route => {
    const req = route.request(), url = req.url();
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let status = 200, body = [];
    if (url.includes('/auth/me')) { status = 401; body = {}; }
    else if (url.endsWith('/search/transcribe')) {
      const raw = req.postDataBuffer();
      assert(raw.includes(Buffer.from('RIFF')) && raw.includes(Buffer.from('WAVE')), 'Recorder must submit an actual WAV');
      const language = raw.toString('latin1').match(/name="language"\r\n\r\n([^\r]*)/)[1];
      transcriptions.push(language);
      status = offline || 200;
      body = offline ? { title: 'Voice transcription is unavailable. Retry or type your search.' } : { text: 'uncorrected product', language };
    } else if (url.includes('/fashionclip/')) {
      searches.push(req.postDataBuffer().toString('utf8'));
      body = { model: 'fashionclip', embeddingVersion: 'browser-fixture', query: 'reviewed kurta', modalities: ['text','image'], results: [] };
    } else if (url.includes('/products')) body = { items: [], nextAfter: null };
    await route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  async function record(language) {
    await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
    const dialog = page.getByRole('dialog');
    assert.equal(await dialog.locator('input[type=file]').count(), 0, 'Voice must not use a file picker');
    await dialog.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
    await page.waitForTimeout(1100);
    await dialog.getByRole('button', { name: 'Stop recording', exact: true }).click();
    await dialog.locator('audio').waitFor();
    await dialog.getByLabel('Spoken language', { exact: true }).selectOption(language);
    return dialog;
  }
  try {
    for (const language of ['en','ur','sd']) {
      await page.goto(origin + '/search?q=office&mode=fashionclip-live&vendor=fashion-uat');
      await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();
      const before = searches.length;
      const dialog = await record(language);
      assert.equal(await page.evaluate(() => window.__uatTracks.every(t => t.readyState === 'ended')), true, 'Stop releases microphone');
      await dialog.getByRole('button', { name: 'Transcribe recording', exact: true }).click();
      await dialog.getByLabel('Review transcript', { exact: true }).fill('reviewed kurta');
      assert.equal(searches.length, before, 'No retrieval before transcript approval and Search');
      await dialog.getByRole('button', { name: 'Use transcript', exact: true }).click();
      assert.equal(await page.getByLabel('Search products', { exact: true }).last().inputValue(), 'office reviewed kurta');
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      await page.waitForURL(url => url.searchParams.get('q') === 'office reviewed kurta');
      await page.getByRole('heading', { name: 'No matching products', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('vendor'), 'fashion-uat');
      const submitted = JSON.parse(searches.at(-1));
      assert.equal(submitted.query, 'office reviewed kurta'); assert.equal(submitted.vendor, 'fashion-uat');
      console.log('PASS recorded ' + language + ': WAV, playback, editable transcript, explicit search, vendor scope');
    }
    await page.goto(origin + '/search?q=office&mode=fashionclip-live&vendor=fashion-uat');
    await page.getByRole('button', { name: 'Search by image', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'garment.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZQAAAABJRU5ErkJggg==','base64') });
    await page.getByRole('button', { name: 'Attach image', exact: true }).click();
    const dialog = await record('ur');
    await dialog.getByRole('button', { name: 'Transcribe recording', exact: true }).click();
    await dialog.getByLabel('Review transcript', { exact: true }).fill('green kurta');
    await dialog.getByRole('button', { name: 'Use transcript', exact: true }).click();
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.waitForURL(url => url.searchParams.get('mode') === 'fashionclip-live-multimodal');
    assert(searches.at(-1).includes('office green kurta'));
    assert(searches.at(-1).includes('name="image"')); assert(!searches.at(-1).includes('name="audio"'), 'Reviewed speech is not retranscribed');
    assert(searches.at(-1).includes('fashion-uat'));
    console.log('PASS image + typed context + corrected recorded voice; no duplicate transcription');

    offline = 503;
    await page.goto(origin + '/');
    const failedDialog = await record('ur');
    await failedDialog.getByRole('button', { name: 'Transcribe recording', exact: true }).click();
    await failedDialog.getByRole('alert').filter({ hasText: 'unavailable' }).waitFor();
    assert.equal(await failedDialog.locator('audio').count(), 1, 'Failed transcription keeps playback');
    await failedDialog.getByLabel('Review transcript', { exact: true }).fill('typed fallback');
    await failedDialog.getByRole('button', { name: 'Use transcript', exact: true }).click();
    console.log('PASS transcription outage preserves recording and permits manual text');

    offline = 404;
    const staleDialog = await record('ur');
    await staleDialog.getByRole('button', { name: 'Transcribe recording', exact: true }).click();
    await staleDialog.getByRole('alert').filter({ hasText: 'running API is out of date' }).waitFor();
    await staleDialog.getByRole('button', { name: 'Close voice search', exact: true }).click();
    console.log('PASS outdated API gives a useful transcription error');

    await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('dialog').count(), 0);
    assert.equal(await page.evaluate(() => window.__uatTracks.every(t => t.readyState === 'ended')), true);
    console.log('PASS cancel/Escape releases microphone');
    assert.deepEqual(errors, []);
    assert(['en','ur','sd'].every(language => transcriptions.includes(language)));
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Test denial', 'NotAllowedError'); }; });
    await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
    await page.getByRole('button', { name: 'Start recording', exact: true }).click();
    await page.getByRole('dialog').getByRole('alert').filter({ hasText: 'permission was denied' }).waitFor();
    await page.getByLabel('Review transcript', { exact: true }).fill('typed after microphone denial');
    assert.equal(await page.getByRole('button', { name: 'Use transcript', exact: true }).isEnabled(), true);
    console.log('PASS explicit microphone permission denial and typed fallback');
    require('node:fs').mkdirSync('docs/uat/fashion-search', { recursive: true });
    await page.screenshot({ path: 'docs/uat/fashion-search/voice-permission-fallback-desktop.png', fullPage: true });
    for (const width of [390,320]) {
      await page.setViewportSize({ width, height: 844 });
      const box = await page.getByRole('dialog').boundingBox();
      assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= 844, 'Voice dialog must fit a narrow viewport');
      await page.getByRole('button', { name: 'Close voice search', exact: true }).scrollIntoViewIfNeeded();
      const unobstructed = await page.getByRole('button', { name: 'Close voice search', exact: true }).evaluate(el => {
        const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
      });
      assert(unobstructed, 'Header and hero must not cover the dialog close control');
      await page.screenshot({ path: `docs/uat/fashion-search/voice-dialog-${width}.png`, fullPage: true });
    }
    console.log('PASS 390px/320px recording-dialog layout');
  } catch (error) {
    require('node:fs').mkdirSync('docs/uat/fashion-search', { recursive: true });
    await page.screenshot({ path: 'docs/uat/fashion-search/recording-contract-failure.png', fullPage: true });
    console.error((await page.getByRole('dialog').innerText().catch(() => page.locator('main').innerText())).slice(0, 1400));
    throw error;
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message.split('Call log:')[0]); process.exitCode = 1; });
