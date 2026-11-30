// Local browser smoke. Set VENDOR_BROWSER_DEMO=1 to use the protected existing demo account.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    const base = 'http://localhost:5272';
    const storeResponse = await page.request.get(`${base}/api/v1/stores/noor-fashion`);
    assert.equal(storeResponse.status(), 200);
    const store = await storeResponse.json();
    await page.goto(`http://localhost:3000/shop/${store.slug}`);
    await page.getByRole('heading', { name: store.displayName, exact: true }).waitFor();
    assert.equal(await page.getByText('VERIFIED VENDOR STOREFRONT', { exact: true }).count(), 0);
    const filtered = page.waitForResponse(response => response.url().includes('/api/v1/catalog/products?') && response.url().includes('query=no-match-vendor-platform'));
    await page.getByLabel('Search store', { exact: true }).fill('no-match-vendor-platform');
    assert.equal((await filtered).status(), 200);
    await page.getByRole('heading', { name: 'No products match', exact: true }).waitFor();
    await page.getByRole('heading', { name: store.displayName, exact: true }).waitFor();
    console.log('PASS authoritative store identity and server-side search');
    const unknown = await page.goto('http://localhost:3000/shop/nonexistent-vendor-platform-store');
    assert.equal(unknown.status(), 404);
    console.log('PASS unknown storefront HTTP 404');

    if (process.env.VENDOR_BROWSER_DEMO === '1') {
      const secretsPath = path.resolve(__dirname, '../../backend/.local-demo-vendor-secrets.json');
      const account = JSON.parse(readFileSync(secretsPath, 'utf8')).vendors[0];
      const login = await page.request.post(`${base}/api/v1/auth/login`, {
        headers: { Origin: 'http://localhost:3000' }, data: { email: account.email, password: account.password },
      });
      assert.equal(login.status(), 200);
      await page.goto('http://localhost:3000/vendor/settings');
      const name = page.getByLabel('Store name', { exact: true });
      await name.waitFor();
      assert((await name.inputValue()).length > 0);
      const saved = page.waitForResponse(response => response.url().endsWith('/settings') && response.request().method() === 'PUT');
      await page.getByRole('button', { name: 'Save settings', exact: true }).click();
      assert.equal((await saved).status(), 204);
      await page.getByText('Store settings saved.', { exact: true }).waitFor();
      console.log('PASS owner settings save through browser');
      await page.goto('http://localhost:3000/vendor/team');
      await page.getByRole('heading', { name: 'Store team', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'Invite an existing Sahulat account', exact: true }).waitFor();
      console.log('PASS owner team page');
      await page.route('**/commerce/orders', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ title: 'Test service offline.' }) }));
      await page.goto('http://localhost:3000/vendor');
      await page.getByRole('alert').filter({ hasText: 'Orders unavailable' }).waitFor();
      await page.getByRole('region', { name: 'Store setup checklist' }).waitFor();
      assert.equal(await page.getByRole('alert').filter({ hasText: 'Store readiness unavailable' }).count(), 0);
      assert.equal(await page.getByText('No customer orders recorded yet.', { exact: true }).count(), 0);
      console.log('PASS failed dashboard section is not an empty order list');
      if (process.env.VENDOR_BROWSER_SCREENSHOT) await page.screenshot({ path: process.env.VENDOR_BROWSER_SCREENSHOT, fullPage: true });
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
