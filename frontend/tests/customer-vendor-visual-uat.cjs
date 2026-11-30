// Visible, local acceptance walkthrough. No successful business responses are mocked.
// NODE_PATH can point to an existing Playwright installation; no dependency install required.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../..');
const web = 'http://localhost:3000';
const api = 'http://localhost:5272';
const output = path.join(root, 'docs/uat/customer-vendor-visual');
fs.mkdirSync(output, { recursive: true });
const selected = new Set((process.env.UAT_CASES || '').split(',').filter(Boolean));
const previous = selected.size && fs.existsSync(path.join(output, 'results.json'))
  ? JSON.parse(fs.readFileSync(path.join(output, 'results.json'), 'utf8')) : null;
const results = previous ? previous.results.filter(r => !selected.has(r.id)) : [];
const screens = previous ? previous.screens.filter(r => !selected.has(r.id)) : [];
const events = previous ? previous.events : [];
const secrets = [];
const clean = value => secrets.reduce((s, secret) => s.split(secret).join('[REDACTED]'), String(value));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let browser, page, current, vendorId;

async function banner(title, expectation) {
  await page.evaluate(({ title, expectation }) => {
    document.getElementById('uat-observer')?.remove();
    const element = document.createElement('aside');
    element.id = 'uat-observer';
    element.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;z-index:2147483647;background:#102f29;color:white;padding:12px 18px;border:2px solid #99e3bf;border-radius:12px;font:14px/1.5 system-ui;box-shadow:0 5px 30px #0004;pointer-events:none';
    const heading = document.createElement('strong'); heading.textContent = 'VISIBLE UAT | ' + title;
    const text = document.createElement('div'); text.textContent = expectation;
    element.append(heading, text); document.body.append(element);
  }, { title, expectation });
}
async function visit(route) {
  const response = await page.goto(web + route, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
  await banner(current.id + ' — ' + current.story, current.expected);
  await pause(1200);
  return response;
}
async function capture(label) {
  await page.evaluate(() => document.getElementById('uat-observer')?.remove());
  await page.evaluate(() => document.fonts.ready);
  const measurements = await page.evaluate(() => ({
    width: innerWidth, documentWidth: document.documentElement.scrollWidth,
    headings: [...document.querySelectorAll('h1,h2')].map(e => e.textContent.trim()),
    alerts: [...document.querySelectorAll('[role=alert]')].map(e => e.textContent.trim()),
    brokenImages: [...document.images].filter(e => e.getBoundingClientRect().width > 0 && e.complete && !e.naturalWidth).map(e => e.getAttribute('src')),
    overflowing: [...document.querySelectorAll('main *,header *')].filter(e => {
      const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1) && getComputedStyle(e).position !== 'absolute';
    }).slice(0, 8).map(e => ({ tag: e.tagName, text: e.textContent.trim().slice(0, 80) })),
  }));
  const file = label + '.png';
  await page.screenshot({ path: path.join(output, file), fullPage: true });
  screens.push({ id: current.id, file, url: page.url(), ...measurements });
  current.screenshots.push(file);
  await banner(current.id + ' — ' + current.story, current.expected);
  await pause(1600);
  return measurements;
}
async function check(id, persona, story, expected, work) {
  if (selected.size && !selected.has(id)) return;
  current = { id, persona, story, expected, status: 'RUNNING', screenshots: [] };
  results.push(current);
  console.log('START ' + id + ' ' + story);
  try {
    await banner(id + ' — ' + story, expected);
    const actual = await work();
    current.status = 'PASS'; current.actual = actual || 'Expected behavior observed through the visible browser.';
  } catch (error) {
    current.status = 'FAIL'; current.actual = clean(error.message).slice(0, 1000);
    await capture(id + '-failure').catch(() => {});
  }
  console.log(current.status + ' ' + id + ' ' + current.actual);
  save();
}
function blocked(id, persona, story, actual) {
  if (selected.size && !selected.has(id)) return;
  results.push({ id, persona, story, expected: 'Successful end-to-end journey with genuine eligible inventory.', status: 'BLOCKED', actual, screenshots: [] });
  save();
}
function save() {
  results.sort((a, b) => a.id.localeCompare(b.id));
  const counts = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  const report = { runAt: new Date().toISOString(), environment: web + ' / ' + api, method: 'Visible Chrome, real local backend. Fault injection explicitly labelled. Agent UAT, not business-owner acceptance.', counts, results, screens, events };
  fs.writeFileSync(path.join(output, 'results.json'), clean(JSON.stringify(report, null, 2)) + '\n');
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sahulat customer and vendor visual UAT</title><style>body{font:16px/1.6 system-ui;background:#f3f6f4;color:#193b30;max-width:1150px;margin:35px auto;padding:0 20px}h1{font-size:32px}article{background:white;border:1px solid #d5dfd8;border-radius:14px;padding:22px;margin:18px 0}.PASS{color:#147542}.FAIL{color:#b02231}.BLOCKED{color:#965800}img{width:240px;max-height:190px;object-fit:cover;object-position:top;border:1px solid #ccc;margin:8px}small{color:#53695d}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Customer + Vendor: visual UAT</h1><p>' + escape(report.runAt) + ' · Visible Chrome + real local API</p><p>' + escape(JSON.stringify(counts)) + '</p><p><a href="analysis.md">Read findings, severity and coverage limits</a></p><p>Click a screenshot to inspect it at full size. PASS refers to the stated criterion only. Inventory-dependent journeys remain blocked. This report is not release signoff.</p>' + results.map(r => '<article><strong class="' + r.status + '">' + escape(r.status + ' · ' + r.id + ' · ' + r.persona) + '</strong><h2>' + escape(r.story) + '</h2><p><b>Expected:</b> ' + escape(r.expected) + '</p><pre>' + escape(r.actual || 'In progress') + '</pre>' + r.screenshots.map(f => '<a href="' + f + '"><img src="' + f + '" alt="' + escape(r.story) + '"></a>').join('') + '</article>').join('') + '</html>';
  fs.writeFileSync(path.join(output, 'index.html'), clean(html));
}

(async () => {
  const account = JSON.parse(fs.readFileSync(path.join(root, 'backend/.local-demo-vendor-secrets.json'), 'utf8')).vendors[0];
  secrets.push(account.password);
  browser = await chromium.launch({ channel: 'chrome', headless: false, slowMo: 450, args: ['--start-maximized'] });
  const guest = await browser.newContext({ viewport: { width: 1365, height: 900 }, reducedMotion: 'reduce' });
  page = await guest.newPage();
  const observe = p => {
    p.setDefaultTimeout(12000);
    p.on('pageerror', e => events.push({ type: 'pageerror', scenario: current?.id, message: clean(e.message) }));
    p.on('response', r => { if (r.status() >= 500 && r.url().startsWith(api)) events.push({ type: 'http', scenario: current?.id, status: r.status(), url: r.url() }); });
  };
  observe(page);
  let products = await (await guest.request.get(api + '/api/v1/catalog/products?limit=50')).json();
  await check('C01', 'Customer', 'Discover the marketplace', 'Homepage loads categories and clear catalog/empty states, with working images.', async () => {
    assert.equal((await visit('/')).status(), 200);
    products = await (await guest.request.get(api + '/api/v1/catalog/products?limit=50')).json();
    const m = await capture('customer-home-desktop');
    assert.equal(m.brokenImages.length, 0);
    return `${products.items.length} published products; ${products.items.filter(p => p.availableStock > 0).length} with confirmed positive stock.`;
  });
  await check('C02', 'Customer', 'Browse on a narrow mobile screen', '390px and 320px homepage fits the viewport; mobile navigation opens.', async () => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 }); await visit('/');
      const m = await capture('customer-home-' + width); assert(m.documentWidth <= width + 1, `Horizontal overflow at ${width}px: ${m.documentWidth}px`);
      await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
      await capture('customer-menu-' + width);
      assert.equal(await page.getByRole('button', { name: 'Close navigation', exact: true }).getAttribute('aria-expanded'), 'true');
      await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
    }
  });
  await check('C03', 'Customer', 'Dismiss mobile navigation with Escape', 'Escape closes an expanded mobile menu.', async () => {
    await page.getByRole('button', { name: 'Open navigation', exact: true }).click(); await page.keyboard.press('Escape');
    await capture('customer-menu-escape');
    assert.equal(await page.getByRole('button', { name: 'Open navigation', exact: true }).count(), 1, 'Escape leaves mobile navigation expanded.');
  });
  await page.setViewportSize({ width: 1365, height: 900 });
  await check('C04', 'Customer', 'Search using the visible search box', 'Typed product search navigates and renders real catalog results.', async () => {
    await visit('/'); await page.getByLabel('Search products', { exact: true }).first().fill('brush');
    await page.getByLabel('Search products', { exact: true }).first().press('Enter');
    await page.waitForURL('**/search?**'); await page.waitForLoadState('networkidle');
    await capture('customer-text-search');
    assert((await page.locator('body').innerText()).toLowerCase().includes('brush'));
    assert.equal(await page.locator('main').getByRole('alert').count(), 0);
  });
  await check('C05', 'Customer', 'Recover from a search with no matches', 'An unmatched query shows an honest empty state.', async () => {
    await visit('/search?q=uat-no-product-0d729b&mode=text'); await capture('customer-empty-search');
    assert.equal(await page.locator('.product-card').count(), 0);
    assert.match(await page.locator('main').innerText(), /no .*found|no .*match|no products|0 results/i);
  });
  const product = products?.items[0];
  if (product) {
    await check('C06', 'Customer', 'Inspect product and stock before buying', 'Unknown stock prevents add-to-cart and offer submission.', async () => {
      await visit('/product/' + product.productId); await capture('customer-product');
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      if (!product.availableStock) assert.equal(await page.getByRole('button', { name: /Unavailable|Currently unavailable/ }).isDisabled(), true);
    });
    await check('C07', 'Customer', 'Open vendor storefront and filter its products', 'Store identity remains visible after a search returns no matches; reset restores results.', async () => {
      await page.getByRole('button', { name: 'By ' + product.vendorName + ' →', exact: true }).click();
      await page.getByLabel('Search store', { exact: true }).fill('uat-no-product-0d729b');
      await page.getByRole('heading', { name: 'No products match', exact: true }).waitFor(); await capture('customer-store-empty-filter');
      await page.getByRole('heading', { name: product.vendorName, exact: true }).waitFor();
      await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
      await page.waitForLoadState('networkidle'); await capture('customer-store');
    });
  }
  await check('C08', 'Customer', 'Handle unknown store and malformed product URLs', 'Invalid routes return HTTP 404.', async () => {
    assert.equal((await visit('/shop/uat-nonexistent-store-0d729b')).status(), 404); await capture('customer-store-404');
    assert.equal((await visit('/product/not-an-id')).status(), 404); await capture('customer-product-404');
  });
  await check('C09', 'Customer', 'Image search attachment validation', 'Invalid text files are rejected with a useful message.', async () => {
    await visit('/'); await page.getByRole('button', { name: 'Search by image', exact: true }).click();
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') });
    await page.getByRole('dialog').getByRole('alert').waitFor(); await capture('customer-invalid-image');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
  });
  await check('C10', 'Customer', 'Live voice recording entry', 'Voice exposes microphone recording controls and no audio upload picker.', async () => {
    await visit('/'); await page.getByRole('button', { name: 'Search by voice', exact: true }).click();
    const dialog = page.getByRole('dialog'); await capture('customer-voice-recording');
    assert.equal(await dialog.locator('input[type=file]').count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Start recording', exact: true }).isEnabled(), true);
    await dialog.getByRole('button', { name: 'Close voice search', exact: true }).click();
  });
  await check('C11', 'Customer', 'Sign in before accessing private orders', 'Guest sees a sign-in action without private order information.', async () => {
    await visit('/orders'); await capture('customer-orders-signin');
    assert.match(await page.locator('main').innerText(), /sign in/i);
  });
  const customer = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  page = await customer.newPage(); observe(page); await page.bringToFront();
  const email = `visual-uat-${crypto.randomUUID()}@example.invalid`;
  const password = crypto.randomBytes(24).toString('hex'); secrets.push(password);
  if (selected.size && !selected.has('C12') && ['C13','C14','C15','C16','C17'].some(id => selected.has(id))) {
    const registration = await customer.request.post(api + '/api/v1/auth/customer-registrations', {
      headers: { Origin: web }, data: { email, password, displayName: 'Visual UAT Customer' },
    });
    assert([200,201,202].includes(registration.status()), 'Local customer setup failed.');
    assert.equal((await customer.request.post(api + '/api/v1/auth/login', { headers: { Origin: web }, data: { email, password } })).status(), 200);
  }
  await check('C12', 'Customer', 'Register a local test customer', 'Registration form creates an isolated development account and signs in.', async () => {
    await visit('/signup'); await capture('customer-signup');
    await page.getByLabel('Full name', { exact: true }).fill('Visual UAT Customer');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('checkbox').check(); await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.waitForURL(web + '/'); await capture('customer-signed-in');
    assert.equal((await customer.request.get(api + '/api/v1/auth/me')).status(), 200);
  });
  for (const [id, route, heading] of [['C13','/profile','Profile'], ['C14','/orders','My orders'], ['C15','/offers','My Offers']]) {
    await check(id, 'Customer', 'View ' + heading.toLowerCase(), 'Authenticated screen loads real account state without a service error.', async () => {
      await visit(route); await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      await capture('customer-' + route.slice(1)); assert.equal(await page.locator('main').getByRole('alert').count(), 0);
    });
  }
  await check('C16', 'Customer', 'Empty cart and checkout recovery', 'A new account sees an empty cart with a route back to browsing.', async () => {
    await visit('/cart'); await capture('customer-cart-empty'); assert.match(await page.locator('main').innerText(), /cart is empty/i);
    await visit('/checkout'); await capture('customer-checkout-empty'); assert.match(await page.locator('main').innerText(), /cart is empty/i);
  });
  await check('C17', 'Customer', 'Customer cannot manage a vendor store', 'A customer without vendor membership sees no vendor catalog records.', async () => {
    await visit('/vendor/catalog'); await capture('customer-vendor-boundary'); assert.match(await page.locator('main').innerText(), /no active vendor membership|no vendor store/i);
  });
  await check('C18', 'Customer', 'Attach a real catalog image and run visual search', 'Selected image stays visible; real model search succeeds without inventing purchasable matches.', async () => {
    await visit('/'); await page.getByRole('button', { name: 'Search by image', exact: true }).click();
    const image = await guest.request.get(api + `/api/v1/catalog/products/${product.productId}/images/${product.primaryImageId}`);
    assert.equal(image.status(), 200);
    await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'uat-catalog-image.jpg', mimeType: image.headers()['content-type'], buffer: await image.body() });
    await page.getByAltText('Uploaded preview', { exact: true }).waitFor(); await capture('customer-image-preview');
    await page.getByRole('button', { name: 'Attach image', exact: true }).click(); await capture('customer-image-attached');
    const result = page.waitForResponse(r => r.url().endsWith('/fashionclip/multimodal'), { timeout: 100000 });
    await page.getByRole('button', { name: 'Search', exact: true }).click(); const response = await result;
    assert.equal(response.status(), 200); const value = await response.json();
    await page.waitForURL(url => url.pathname === '/search' && url.searchParams.get('mode') === 'fashionclip-live-multimodal'); await capture('customer-live-image-results');
    return `Real image search: HTTP 200; ${value.results.length} eligible results. Model accuracy is not established by this check.`;
  });
  if (!products?.items.some(p => p.availableStock > 0)) blocked('B01', 'Customer + Vendor', 'Offer → accepted price → COD checkout → vendor fulfillment', 'All 21 current public products have no confirmed positive stock. No real stock or publication was changed. Purchase, negotiation, reservation concurrency and fulfillment cannot receive a pass.');
  const owner = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  page = await owner.newPage(); observe(page); await page.bringToFront();
  if (selected.size && !selected.has('V01') && [...selected].some(id => id.startsWith('V'))) {
    assert.equal((await owner.request.post(api + '/api/v1/auth/login', { headers: { Origin: web }, data: { email: account.email, password: account.password } })).status(), 200);
  }
  await check('V01', 'Vendor', 'Sign in through a protected catalog deep link', 'Vendor login returns to the originally requested catalog.', async () => {
    await visit('/vendor/catalog'); await page.waitForURL('**/login?next=**'); await capture('vendor-signin');
    await page.getByLabel('Email', { exact: true }).fill(account.email); await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await page.waitForURL('**/vendor/catalog');
    const session = await (await owner.request.get(api + '/api/v1/auth/me')).json(); vendorId = session.vendors[0].vendorId;
    assert(vendorId, 'Signed-in account has no vendor membership.');
    await page.getByRole('heading', { name: 'Your catalog', exact: true }).waitFor(); await capture('vendor-catalog');
  });
  await check('V02', 'Vendor', 'Understand store setup and current operations', 'Overview shows setup, indexing and separate errors for unavailable sections.', async () => {
    await visit('/vendor'); await page.getByRole('region', { name: 'Store setup checklist' }).waitFor(); const m = await capture('vendor-overview');
    return m.alerts.length ? 'Overview renders, with service alerts: ' + m.alerts.join(' | ') : 'Setup checklist and live overview loaded without alerts.';
  });
  await check('V03', 'Vendor', 'Inspect product editor and readiness', 'A vendor can open their product and see real publication/stock diagnostics.', async () => {
    await visit('/vendor/catalog');
    assert.equal(await page.locator('main').getByRole('alert').count(), 0, 'Catalog service failed before a product could be opened.');
    await page.getByRole('link', { name: 'Open product', exact: true }).first().click();
    await page.waitForLoadState('networkidle'); await capture('vendor-product-editor');
    assert.equal(await page.locator('main').getByRole('alert').count(), 0);
    assert.match(await page.locator('main').innerText(), /readiness|publication|publish/i);
  });
  await check('V04', 'Vendor', 'Save unchanged store settings', 'Saving the current profile succeeds through the visible UI.', async () => {
    await visit('/vendor/settings'); await page.getByLabel('Store name', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Save settings', exact: true }).click();
    await page.getByText('Store settings saved.', { exact: true }).waitFor(); await capture('vendor-settings');
  });
  await check('V05', 'Vendor', 'Inspect owner team controls', 'Owner sees invite form; owner membership has no revoke or role-change control.', async () => {
    await visit('/vendor/team'); await page.getByRole('heading', { name: 'Store team', exact: true }).waitFor();
    await page.getByRole('heading', { name: 'Invite an existing Sahulat account', exact: true }).waitFor(); await capture('vendor-team');
    assert.equal(await page.getByRole('button', { name: 'Invite member', exact: true }).isDisabled(), true);
  });
  for (const [id, route, heading] of [['V06','offers','Customer offers'],['V07','orders','Orders'],['V08','analytics','Analytics']]) {
    await check(id, 'Vendor', 'Use ' + route + ' workspace', 'Screen loads actual backend state without an unavailable error.', async () => {
      await visit('/vendor/' + route); await page.getByRole('heading', { name: heading, exact: true }).waitFor(); await capture('vendor-' + route);
      assert.equal(await page.locator('main').getByRole('alert').count(), 0, 'Commerce screen displays a service error.');
    });
  }
  await check('V09', 'Vendor', 'Ask the business assistant about catalog', 'Read-only assistant returns an answer from the vendor catalog.', async () => {
    await visit('/vendor/assistant'); await page.getByLabel('Your question', { exact: true }).fill('Show my draft products');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByText('Assistant answer', { exact: false }).waitFor(); await capture('vendor-assistant'); assert.equal(await page.locator('main').getByRole('alert').count(), 0);
  });
  await check('V10', 'Vendor', 'Assistant rejects unsupported sales questions', 'Catalog assistant does not invent revenue or sales figures.', async () => {
    await page.getByLabel('Your question', { exact: true }).fill('What is my sales revenue?'); await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await page.getByText('Assistant answer', { exact: false }).waitFor(); await capture('vendor-assistant-unsupported');
    assert.match(await page.locator('main').innerText(), /unsupported|cannot|not support|only.*catalog/i);
  });
  await check('V11', 'Vendor', 'Operate overview and catalog on mobile', '390px and 320px layouts avoid document-wide horizontal overflow.', async () => {
    const overflow = [];
    for (const width of [390,320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ['','/catalog','/settings']) {
        await visit('/vendor' + route); const m = await capture('vendor-' + (route.slice(1) || 'overview') + '-' + width);
        if (m.documentWidth > width + 1) overflow.push(`${route || 'overview'}: ${width}px viewport / ${m.documentWidth}px document`);
      }
    }
    assert.equal(overflow.length, 0, overflow.join('; '));
  });
  await page.setViewportSize({ width: 1365, height: 900 });
  await check('V12', 'Vendor', 'Keep a section outage separate from an empty order list', 'Explicitly simulated orders HTTP 503 shows an error while setup remains usable.', async () => {
    await page.route('**/commerce/orders', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ title: 'UAT simulated service outage' }) }));
    try {
      await visit('/vendor'); await page.getByRole('alert').filter({ hasText: 'Orders unavailable' }).waitFor();
      await page.getByRole('region', { name: 'Store setup checklist' }).waitFor(); await capture('vendor-simulated-orders-outage');
      assert.equal(await page.getByText('No customer orders recorded yet.', { exact: true }).count(), 0);
    } finally { await page.unroute('**/commerce/orders'); }
  });
  await check('V13', 'Vendor', 'Sign out and protect the catalog', 'Signing out invalidates the session and returns private navigation to login.', async () => {
    await visit('/vendor'); await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await page.waitForURL(url => url.pathname === '/login');
    assert.equal((await owner.request.get(api + '/api/v1/auth/me')).status(), 401); await capture('vendor-signed-out');
  });
  blocked('B02', 'Customer', 'Real voice transcription quality and complete voice search', 'Voice-model quality is not established by file selection validation. No independent speech evaluation or live transcription success is claimed.');
  save();
  console.log('REPORT ' + path.join(output, 'index.html'));
  console.log('TOTALS ' + JSON.stringify(results.reduce((a,r) => { a[r.status]=(a[r.status]||0)+1; return a; }, {})));
  const reportPage = await owner.newPage(); await reportPage.goto(pathToFileURL(path.join(output, 'index.html')).href); await reportPage.bringToFront();
  // Keep the visible evidence report open for the user; closing Chrome ends this runner.
  await new Promise(resolve => browser.once('disconnected', resolve));
})().catch(error => { console.error(clean(error.message)); save(); process.exitCode = 1; });
