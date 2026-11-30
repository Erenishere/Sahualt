const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const output = process.env.SAHULAT_ROUTE_REPORT_DIR
  ? path.resolve(root, process.env.SAHULAT_ROUTE_REPORT_DIR) : path.join(root, 'docs/uat/phase-one-routes');
const web = 'http://localhost:3000';
const configuredApi = 'http://localhost:5272';
const api = process.env.SAHULAT_API_PREVIEW || configuredApi;
const results = [];
const errors = [];
const privateValues = [];
let browser;

async function browserContext() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.grantPermissions(['local-network-access'], { origin: web });
  if (api !== configuredApi) await context.route(`${configuredApi}/**`, async route => {
    const url = new URL(route.request().url()); url.host = new URL(api).host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  return context;
}

function clean(value) {
  return privateValues.reduce((text, secret) => text.split(secret).join('[REDACTED]'), String(value));
}

async function check(id, run) {
  const result = { id, status: 'RUNNING' };
  results.push(result);
  try {
    await run();
    result.status = 'PASS';
  } catch (error) {
    result.status = 'FAIL';
    result.error = clean(error.message);
  }
  console.log(`${result.status} ${id}${result.error ? `: ${result.error}` : ''}`);
}

function observe(page) {
  page.on('pageerror', error => errors.push(clean(error.message)));
  page.on('response', response => {
    if ((response.url().startsWith(`${api}/api/`) || response.url().startsWith(`${configuredApi}/api/`)) && response.status() >= 500) {
      errors.push(`${response.status()} ${response.url().split('?')[0]}`);
    }
  });
}

async function capture(page, name) {
  await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true });
  const dimensions = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
  assert(dimensions.document <= dimensions.viewport + 1, `Horizontal overflow: ${JSON.stringify(dimensions)}`);
}

async function route(page, url, heading) {
  const response = await page.goto(`${web}${url}`, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200, url);
  if (heading) await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
  else await page.locator('main').first().waitFor();
  await page.waitForTimeout(400);
}

async function login(context, account) {
  privateValues.push(account.password);
  const response = await context.request.post(`${api}/api/v1/auth/login`, {
    headers: { Origin: web }, data: { email: account.email, password: account.password },
  });
  assert.equal(response.status(), 200, 'Existing local test account must sign in');
  const me = await context.request.get(`${api}/api/v1/auth/me`);
  assert.equal(me.status(), 200);
  return me.json();
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--start-maximized'] });
  const guest = await browserContext();
  const page = await guest.newPage();
  observe(page);
  await check('guest-home', async () => {
    await route(page, '/');
    await capture(page, 'guest-home');
    const background = await page.locator('.marketplace-nav').evaluate(element => getComputedStyle(element).backgroundColor);
    assert.equal(background, 'rgb(7, 58, 48)');
  });
  await check('guest-empty-search', async () => {
    await route(page, '/search?q=phase1-unmatched-query-7d93bb');
    await page.getByRole('heading', { name: /No .*found|No .*match|Nothing .*found/i }).first().waitFor();
    await capture(page, 'guest-empty-search');
  });
  for (const url of ['/cart', '/checkout', '/orders', '/offers']) {
    await check(`guest-private-${url.slice(1)}`, async () => {
      await route(page, url);
      await page.getByRole('heading', { name: /Sign in/i }).first().waitFor();
      await capture(page, `guest-${url.slice(1)}`);
    });
  }
  await check('invalid-product-route', async () => {
    const response = await page.goto(`${web}/product/not-a-uuid`);
    assert.equal(response.status(), 404);
  });
  await check('unknown-store', async () => {
    const response = await page.goto(`${web}/shop/phase1-nonexistent-store-7d93bb`);
    assert.equal(response.status(), 404);
  });
  await check('mobile-home-and-menu', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await route(page, '/');
    const menu = page.locator('button[aria-controls="marketplace-menu"]');
    await menu.click();
    assert.equal(await menu.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    await capture(page, 'guest-home-390');
    await page.setViewportSize({ width: 320, height: 800 });
    await capture(page, 'guest-home-320');
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  const demo = JSON.parse(fs.readFileSync(path.join(root, 'backend/.local-demo-vendor-secrets.json'), 'utf8')).vendors[0];
  const vendor = await browserContext();
  const vendorPage = await vendor.newPage();
  observe(vendorPage);
  let vendorSession;
  await check('vendor-visible-login-deep-link', async () => {
    privateValues.push(demo.password);
    await route(vendorPage, '/login?next=%2Fvendor%2Fcatalog', 'Sign in');
    await vendorPage.getByLabel('Email', { exact: true }).fill(demo.email);
    await vendorPage.getByLabel('Password', { exact: true }).fill(demo.password);
    await vendorPage.getByRole('button', { name: 'Sign in', exact: true }).click();
    await vendorPage.waitForURL(`${web}/vendor/catalog`);
    await vendorPage.getByRole('table').waitFor();
    vendorSession = await (await vendor.request.get(`${api}/api/v1/auth/me`)).json();
    assert(vendorSession.vendors.length > 0);
    await capture(vendorPage, 'vendor-catalog');
  });
  if (vendorSession) {
    for (const [url, heading] of [
      ['/vendor', null], ['/vendor/orders', 'Orders'], ['/vendor/offers', 'Customer offers'],
      ['/vendor/analytics', 'Analytics'], ['/vendor/settings', 'Store settings'],
      ['/vendor/team', 'Store team'], ['/vendor/assistant', 'Ask Sahulat Assistant'],
    ]) {
      await check(`vendor-route-${url.split('/').pop() || 'overview'}`, async () => {
        await route(vendorPage, url, heading);
        await capture(vendorPage, url.replaceAll('/', '-').slice(1));
        assert.equal(await vendorPage.getByText(/Commerce is not configured|Store settings unavailable/).count(), 0);
      });
    }
    await check('vendor-mobile-catalog', async () => {
      await vendorPage.setViewportSize({ width: 390, height: 844 });
      await route(vendorPage, '/vendor/catalog');
      await vendorPage.getByRole('table').waitFor();
      await capture(vendorPage, 'vendor-catalog-390');
    });
  }

  const accounts = JSON.parse(process.env.SAHULAT_PHASE1_BROWSER_ACCOUNTS || '{}');
  for (const [role, routes] of [
    ['customer', ['/profile', '/orders', '/offers', '/cart', '/checkout']],
    ['admin', ['/admin', '/admin/users', '/admin/vendors']],
  ]) {
    if (!accounts[role]) {
      results.push({ id: `${role}-routes`, status: 'SKIP', reason: 'Run scripts/test-phase-one-routes.ps1 to supply temporary role fixtures.' });
      continue;
    }
    const privileged = await browserContext();
    const privilegedPage = await privileged.newPage();
    observe(privilegedPage);
    const session = await login(privileged, accounts[role]);
    assert(session.roles.includes(role), `Temporary account must have the ${role} capability`);
    for (const url of routes) {
      await check(`${role}-route-${url.replaceAll('/', '-').slice(1)}`, async () => {
        await route(privilegedPage, url);
        await capture(privilegedPage, `${role}${url.replaceAll('/', '-')}`);
        assert.equal(await privilegedPage.getByRole('heading', { name: /Sign in|Access denied|Administrator access required/i }).count(), 0);
      });
    }
  }
  await check('no-browser-runtime-errors', async () => assert.deepEqual(errors, []));
})().catch(error => {
  results.push({ id: 'harness', status: 'FAIL', error: clean(error.stack) });
}).finally(async () => {
  if (browser) {
    for (const context of browser.contexts()) await context.unrouteAll({ behavior: 'ignoreErrors' });
    await browser.close();
  }
  const report = {
    testedAt: new Date().toISOString(), frontend: web, backend: api,
    method: 'Visible installed Chrome; real routed pages and local API, no mocked successful business responses.',
    limits: 'Checks existing Phase 1 routes. Deferred canonical routes, real ML quality, purchase/fulfillment, and reload of the running Windows API are not established.',
    counts: results.reduce((counts, result) => ({ ...counts, [result.status]: (counts[result.status] || 0) + 1 }), {}),
    results, errors,
  };
  fs.writeFileSync(path.join(output, 'results.json'), clean(JSON.stringify(report, null, 2)) + '\n');
  console.log(JSON.stringify(report.counts));
  process.exitCode = results.some(result => result.status === 'FAIL' || result.status === 'SKIP') ? 1 : 0;
});
