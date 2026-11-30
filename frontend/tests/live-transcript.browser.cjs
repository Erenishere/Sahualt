const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const page = await browser.newPage({ permissions: ['microphone'] });
  let calls = 0;
  let unavailable = false;
  await page.route('http://{localhost,127.0.0.1}:5272/**', async route => {
    const url = route.request().url();
    const headers = { 'access-control-allow-origin': 'http://localhost:3000', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let status = 200, body = [];
    if (url.includes('/auth/me')) status = 401;
    else if (url.endsWith('/search/transcribe')) {
      calls++;
      if (unavailable) { status = 404; body = {}; }
      else body = { text: 'red dress', language: 'ur' };
    } else if (url.includes('/products')) body = { items: [], nextAfter: null };
    return route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
  });
  try {
    await page.goto('http://localhost:3000');
    await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording' }).waitFor();
    await page.waitForTimeout(5000);
    if (calls !== 0) throw Error('Transcription started before recording stopped');
    await page.getByRole('button', { name: 'Stop recording' }).click();
    await page.getByRole('button', { name: 'Use transcript' }).waitFor();
    if (calls !== 1) throw Error('Expected one transcription of the complete recording');
    await page.getByLabel('Review transcript').fill('blue kurta');
    await page.getByRole('button', { name: 'Use transcript' }).click();
    await page.waitForURL(/\/search\?/);
    const query = new URL(page.url()).searchParams.get('q');
    if (query !== 'blue kurta') throw Error(`Unexpected reviewed query: ${query}`);
    console.log('PASS: complete clip transcribed once; corrected transcript used for search (stubbed inference)');
    unavailable = true;
    await page.goto('http://localhost:3000');
    await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
    await page.getByRole('button', { name: 'Stop recording' }).waitFor();
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Stop recording' }).click();
    await page.getByRole('alert').filter({ hasText: 'running API is out of date' }).waitFor();
    console.log('PASS: transcription failure is visible');
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message.split('Call log:')[0]); process.exitCode = 1; });
