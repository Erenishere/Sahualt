// Direct visible local acceptance. Real HTTP/DB only; exact temporary fixture scope is cleaned in finally.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { withRateLimit } = require('./support/live-rate-limit.cjs');
const { reviewStoreCheckout } = require('./support/checkout-journey.cjs');
const web = process.env.BROWSER_TEST_URL || 'http://127.0.0.1:3002';
const api = process.env.BROWSER_API_URL || 'http://127.0.0.1:5273';
assert(['http://127.0.0.1:3002', 'http://localhost:3000'].includes(web));
assert(['http://127.0.0.1:5273', 'http://localhost:5272'].includes(api));
const root = path.resolve(__dirname, '../..');
const stage = web.includes('3002') ? 'preview' : 'main';
const checkoutQa = process.env.CHECKOUT_QA === '1';
const ordersQa = process.env.ORDERS_QA === '1';
const offersQa = process.env.OFFERS_QA === '1';
const authQa = process.env.AUTH_QA === '1';
const accountQa = process.env.ACCOUNT_QA === '1' || authQa;
assert([ordersQa,checkoutQa,offersQa,accountQa].filter(Boolean).length<=1,'Choose one live acceptance mode.');
const output = path.join(root, authQa ? 'docs/uat/phase-two-auth' : accountQa ? 'docs/uat/phase-two-account' : offersQa ? 'docs/uat/phase-two-offers' : ordersQa ? 'docs/uat/phase-two-orders' : checkoutQa ? 'docs/uat/phase-two-checkout' : 'docs/uat/phase-two-cart', `live-${stage}`);
const runId = crypto.randomUUID().replaceAll('-', '');
const scope = { runId, users: [], fixtures: [1, 2].map(number => ({ number, vendorId: crypto.randomUUID(), productId: crypto.randomUUID(), variantId: crypto.randomUUID(), listingId: crypto.randomUUID() })) };
const manifest = path.join(root, 'backend/obj/cart-live-uat', `${runId}.json`);
const accounts = [1, 2].map(number => ({ email: `cart-live-uat-${runId}-${number}@example.invalid`, password: crypto.randomBytes(32).toString('hex'), displayName: `Cart UAT temporary customer ${number}` }));
const sensitiveValues = [];
const clean = text => [...accounts.flatMap(account=>[account.password,account.email]),...sensitiveValues].reduce((value,secret)=>value.split(secret).join("[REDACTED]"),text);
const results = [];
let browser, buyer, outsider, page, cleanup = false;
function data(mode,resetTokenHash) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-File', path.join(root, 'scripts/cart-live-uat-data.ps1'), '-Mode', mode, '-ManifestPath', manifest,...(resetTokenHash?['-ResetTokenHash',resetTokenHash]:[])], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw new Error(`Scoped ${mode} failed: ${result.stderr || result.stdout}`);
}
async function request(context, method, route, body, expected = 200) {
  const response = await withRateLimit(() => context.request.fetch(api + route, { method, headers: { Origin: web }, ...(body === undefined ? {} : { data: body }) }));
  assert.equal(response.status(), expected, `${method} ${route}: HTTP ${response.status()}, expected ${expected}`);
  if (expected === 204) return null;
  const bodyText = await response.text();
  return bodyText ? JSON.parse(bodyText) : null;
}
async function check(name, work, evidencePage) {
  try { await work(); results.push({ name, status: 'PASS' }); console.log(`PASS ${name}`); }
  catch (error) {
    results.push({ name, status: 'FAIL', error: error.message });
    if (evidencePage) await evidencePage.evaluate(()=>document.querySelectorAll('input[autocomplete="current-password"],input[autocomplete="new-password"]').forEach(input=>input.type='password')).catch(()=>{});
    if (evidencePage) await evidencePage.screenshot({path:path.join(output,`failure-${name}.png`),fullPage:true}).catch(()=>{});
    throw error;
  }
}
async function capture(name) { await page.screenshot({ path: path.join(output, `${name}.png`), fullPage: true }); }
async function openCart() {
  assert.equal((await page.goto(web + '/cart')).status(), 200);
  await page.getByRole('heading', { name: 'Your cart', exact: true }).waitFor();
}
async function loginUi() {
  await page.locator('#auth-email').fill(accounts[0].email); await page.locator('#auth-password').fill(accounts[0].password);
  await page.locator('form.auth-card button[type=submit]').click();
}
async function addProduct(fixture, quantity = 1) {
  await page.goto(`${web}/product/${fixture.productId}?listingId=${fixture.listingId}`);
  await page.getByRole('heading', { name: `Cart UAT temporary kurta ${fixture.number}`, exact: true }).waitFor();
  for (let n = 1; n < quantity; n++) await page.getByRole('button', { name: 'Increase quantity', exact: true }).click();
  await page.getByRole('button', { name: 'Add to cart', exact: true }).click();
  await page.waitForURL(web + '/cart'); await page.locator('.cart-store').first().waitFor();
}
async function reviewCheckout(number) {
  await page.locator('.cart-store').filter({ has: page.getByRole('heading', { name: `Cart UAT temporary store ${number}`, exact: true }) }).getByRole('button', { name: 'Checkout this store' }).click();
  await page.getByRole('heading', { name: 'Complete your order', exact: true }).waitFor();
  await page.getByLabel('Full name', { exact: true }).fill('Temporary cart acceptance');
  await page.getByLabel('Phone', { exact: true }).fill('03001234567');
  await page.getByLabel('Address', { exact: true }).fill('Temporary local UAT address');
  await page.getByLabel('City', { exact: true }).fill('Lahore');
  await page.getByRole('button', { name: 'Continue to payment' }).click(); await page.getByRole('button', { name: 'Review order' }).click();
}
(async () => {
  fs.mkdirSync(output, { recursive: true }); fs.mkdirSync(path.dirname(manifest), { recursive: true });
  browser = await chromium.launch({ channel: 'chrome', headless: false });
  buyer = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); outsider = await browser.newContext();
  page = await buyer.newPage(); page.setDefaultTimeout(20000);
  const runtimeErrors = []; page.on('pageerror', error => runtimeErrors.push(error.message));
  try {
    await check('fresh-preview-health-catalog-and-cart-contract', async () => {
      assert.equal((await request(buyer, 'GET', '/health/ready')).status, 'ready');
      assert(Array.isArray((await request(buyer, 'GET', '/api/v1/catalog/products?limit=1')).items));
      assert.deepEqual((await request(buyer, 'POST', '/api/v1/cart/preview', { items: [] })).groups, []);
    });
    await check('temporary-customers-and-two-scoped-vendors-ready', async () => {
      for (const [n, context] of [buyer, outsider].entries()) {
        await request(context, 'POST', '/api/v1/auth/customer-registrations', accounts[n], 202);
        await request(context, 'POST', '/api/v1/auth/login', accounts[n], 200);
        const session = await request(context, 'GET', '/api/v1/auth/me'); scope.users.push({ userId: session.userId });
        fs.writeFileSync(manifest, JSON.stringify(scope));
      }
      data('Setup');
      for (const fixture of scope.fixtures) assert.equal((await request(buyer, 'GET', `/api/v1/catalog/products/${fixture.productId}`)).listings[0].listingId, fixture.listingId);
    });
    await check('guest-pdp-add-then-signin-merges-without-doubling', async () => {
      await request(buyer, 'POST', '/api/v1/cart/merge', { items: [{ listingId: scope.fixtures[0].listingId, quantity: 1 }] }, 204);
      await request(buyer, 'POST', '/api/v1/auth/logout', undefined, 204);
      await addProduct(scope.fixtures[0], 2);
      await page.getByRole('button', { name: 'Sign in to checkout' }).click(); await loginUi();
      await page.getByRole('heading', { name: 'Complete your order', exact: true }).waitFor();
      const cart = await request(buyer, 'GET', '/api/v1/cart'); assert.equal(cart.groups[0].lines[0].quantity, 2);
      assert.equal(await page.evaluate(() => localStorage.getItem('sahulat-guest-cart-v1')), null);
      await page.getByRole('button', { name: 'Back to cart', exact: true }).click();
    });
    await check('two-vendors-live-quantity-and-invalid-promo-field-error', async () => {
      await addProduct(scope.fixtures[1]); assert.equal(await page.locator('.cart-store').count(), 2);
      const first = page.locator('.cart-store').filter({ hasText: 'Cart UAT temporary store 1' });
      await first.getByRole('button', { name: 'Increase quantity for Cart UAT temporary kurta 1' }).click();
      await page.getByRole('button', { name: 'View cart, 4 items' }).waitFor();
      await first.getByLabel('Promo code').fill('UAT_INVALID'); await first.getByRole('button', { name: 'Apply', exact: true }).click();
      await first.getByRole('alert').filter({ hasText: 'invalid' }).waitFor();
      assert.equal((await request(buyer, 'GET', '/api/v1/cart')).groups.find(g => g.vendorId === scope.fixtures[0].vendorId).pricing.total, 3000);
      await capture('real-cart-groups');
    });
    await check('save-for-later-direct-link-reload-and-variant-return', async () => {
      await page.locator('.cart-store').filter({ hasText: 'Cart UAT temporary store 1' }).getByRole('button', { name: 'Save for later', exact: true }).click();
      assert.equal((await page.goto(web + '/account/saved')).status(), 200);
      await page.locator('.cart-saved').getByRole('heading', { name: 'Cart UAT temporary kurta 1', exact: true }).waitFor();
      await page.reload(); await page.getByRole('button', { name: 'Choose options', exact: true }).click();
      await page.getByRole('button', { name: 'Add to cart', exact: true }).click(); await page.waitForURL(web + '/cart');
      const cart = await request(buyer, 'GET', '/api/v1/cart'); assert.equal(cart.groups.length, 2); assert.equal(cart.savedItems.length, 0);
    });
    await check('cart-survives-visible-signout-and-signin', async () => {
      await page.goto(web + '/profile'); await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.waitForURL(web + '/login'); await page.goto(web + '/login?next=%2Fcart'); await loginUi();
      await page.waitForURL(web + '/cart'); await page.locator('.cart-store').nth(1).waitFor();
      assert.equal((await request(buyer, 'GET', '/api/v1/cart')).groups.length, 2);
    });
    await check('another-customer-cannot-read-or-remove-owned-lines', async () => {
      assert.equal((await request(outsider, 'GET', '/api/v1/cart')).groups.length, 0);
      await request(outsider, 'DELETE', `/api/v1/cart/items/${scope.fixtures[0].listingId}?revision=0`, undefined, 204);
      assert.equal((await request(buyer, 'GET', '/api/v1/cart')).groups.length, 2);
    });
    await check('paused-store-line-retained-and-cannot-checkout', async () => {
      data('Pause'); await openCart(); const blocked = page.locator('.cart-store').filter({ hasText: 'Cart UAT temporary store 2' });
      await blocked.getByText('This product is no longer available.', { exact: false }).waitFor();
      assert(await blocked.getByRole('button', { name: 'Checkout this store' }).isDisabled()); await capture('real-paused-line');
    });
    await check('real-order-lost-response-retry-replays-identical-key', async () => {
      await reviewCheckout(1); const sent = [];
      page.on('request', request => { if (request.url() === api + '/api/v1/cart/checkout' && request.method() === 'POST') sent.push(request.postDataJSON()); });
      await page.route(api + '/api/v1/cart/checkout', async route => { await route.fetch(); await route.abort('connectionreset'); }, { times: 1 });
      await page.getByRole('button', { name: 'Place order', exact: true }).click(); await page.getByRole('button', { name: 'Retry this checkout' }).waitFor();
      assert.equal((await request(buyer, 'GET', '/api/v1/orders')).length, 1);
      await page.reload(); await page.getByRole('heading', { name: 'Checkout awaiting confirmation', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Retry this checkout' }).click(); await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
      assert.equal(sent.length, 2); assert.deepEqual(sent[0], sent[1]); assert.equal((await request(buyer, 'GET', '/api/v1/orders')).length, 1);
      await capture('real-recovered-order');
    });
    await check('successful-store-consumed-and-failed-store-remains', async () => {
      await page.getByRole('button', { name: 'Continue with your cart' }).click(); await page.locator('.cart-store').waitFor();
      const cart = await request(buyer, 'GET', '/api/v1/cart'); assert.equal(cart.groups.length, 1); assert.equal(cart.groups[0].vendorId, scope.fixtures[1].vendorId); assert.equal(cart.groups[0].pricing, null);
    });
    await check('stale-quote-rejected-with-no-additional-order', async () => {
      data('Resume'); await openCart(); await page.getByRole('button', { name: 'Checkout this store' }).waitFor({ state: 'visible' });
      await request(buyer, 'POST', '/api/v1/cart/checkout', { vendorId: scope.fixtures[1].vendorId, idempotencyKey: crypto.randomUUID(), expectedQuote: '0'.repeat(64), delivery: { name: 'Temporary cart acceptance', phone: '03001234567', addressLine1: 'Temporary local UAT address', addressLine2: null, city: 'Lahore', province: null, postalCode: null } }, 409);
      assert.equal((await request(buyer, 'GET', '/api/v1/orders')).length, 1);
    });
    await check('second-vendor-order-uses-server-total-and-empty-cart', async () => {
      await reviewCheckout(2); await page.getByRole('button', { name: 'Place order', exact: true }).click(); await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
      const orders = await request(buyer, 'GET', '/api/v1/orders'); assert.equal(orders.length, 2); assert.equal(new Set(orders.map(order => order.vendorId)).size, 2);
      for (const order of orders) { assert.equal(order.total, order.subtotal - order.discountTotal + order.deliveryTotal); assert.equal(order.total, 1000); }
      await page.getByRole('button', { name: 'Continue with your cart' }).click(); await page.getByRole('heading', { name: 'Your cart is empty', exact: true }).waitFor(); await capture('real-empty-after-two-orders');
    });
    await check('direct-mobile-cart-and-checkout-routes-have-no-runtime-errors', async () => {
      for (const width of [390, 320]) { await page.setViewportSize({ width, height: 900 }); await openCart(); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); }
      assert.equal((await page.goto(`${web}/checkout?vendor=${scope.fixtures[0].vendorId}`)).status(), 200); await page.getByRole('heading', { name: 'Review your cart', exact: true }).waitFor(); assert.deepEqual(runtimeErrors, []);
    });
    if (accountQa) {
      await require('./support/account-live-journey.cjs')({web,page,buyer,outsider,scope,request,check,data,capture});
    }
    if (authQa) {
      await require('./support/auth-live-journey.cjs')({web,api,browser,buyer,page,accounts,request,check,data,sensitiveValues});
    }
    if (offersQa) {
      console.log('Waiting 61s for the commerce write window before the Offers lifecycle.'); await sleep(61000);
      data('OfferOwner');
      const vendor=scope.fixtures[0].vendorId, rulesPath=`/api/v1/vendors/${vendor}/commerce/offer-rules`;
      const offerPage=await outsider.newPage();let offer;
      await check('real-private-opt-in-rules-and-authorization',async()=>{
        const rules=await request(buyer,'GET',rulesPath);assert.equal(rules.version,0);assert.equal(rules.maxRounds,3);
        await request(outsider,'GET',rulesPath,undefined,404);
        await request(buyer,'PUT',rulesPath,{expectedVersion:0,floorPrice:600,autoAcceptPrice:980},204);
      });
      await check('real-pdp-manual-offer-and-exact-key-replay',async()=>{
        await offerPage.goto(`${web}/product/${scope.fixtures[0].productId}?listingId=${scope.fixtures[0].listingId}`);
        await offerPage.getByRole('button',{name:'Make an Offer',exact:true}).click();await offerPage.getByLabel('Your Offer',{exact:true}).fill('800');
        await offerPage.getByRole('button',{name:'Review offer',exact:true}).click();
        const sent=offerPage.waitForRequest(row=>row.url()===api+'/api/v1/offers' && row.method()==='POST');
        await offerPage.getByRole('button',{name:'Confirm and send offer',exact:true}).click();const payload=(await sent).postDataJSON();assert(payload.idempotencyKey);
        await offerPage.waitForURL(new RegExp('/account/offers/[0-9a-f-]+$'));offer=(await request(outsider,'GET','/api/v1/offers'))[0];assert.equal(offer.status,'pending');assert.equal(offer.roundNo,1);
        assert.equal((await request(outsider,'POST','/api/v1/offers',payload,201)).offerId,offer.offerId);assert(!JSON.stringify(offer).includes('floorPrice'));
        await request(buyer,'PUT',rulesPath,{expectedVersion:1,floorPrice:700,autoAcceptPrice:990},204);assert.equal((await request(outsider,'GET',`/api/v1/offers/${offer.offerId}`)).ruleVersion,1);
      });
      await check('real-vendor-and-buyer-counters-reset-clock-and-cap-rounds',async()=>{
        const vendorPath=`/api/v1/vendors/${vendor}/commerce/offers/${offer.offerId}/decision`;
        await request(buyer,'PUT',vendorPath,{action:'counter',counterPrice:900,expectedUpdatedAt:offer.updatedAt},204);
        await offerPage.reload();await offerPage.getByText('Round 2 of 3',{exact:false}).waitFor();await offerPage.getByLabel('Your counter (PKR)',{exact:true}).fill('850');
        await offerPage.getByRole('button',{name:'Send counter',exact:true}).click();await offerPage.getByText('Round 3 of 3',{exact:false}).waitFor();
        offer=await request(outsider,'GET',`/api/v1/offers/${offer.offerId}`);assert.equal(offer.status,'pending');assert.equal(offer.events.length,3);assert(Date.parse(offer.expiresAt)>Date.now()+23*3600000);
        await request(buyer,'PUT',vendorPath,{action:'counter',counterPrice:950,expectedUpdatedAt:offer.updatedAt},409);
        await offerPage.screenshot({path:path.join(output,'real-third-round.png'),fullPage:true});
      });
      await check('real-vendor-acceptance-refreshes-the-owned-queue',async()=>{
        await page.goto(web+'/vendor/offers');const card=page.locator('.offer-record-card').filter({hasText:offer.offerNumber});
        await card.getByRole('button',{name:'View history',exact:true}).click();await card.getByRole('heading',{name:'Offer history',exact:true}).waitFor();
        await card.getByRole('button',{name:'Accept offer',exact:true}).click();await card.locator('.status').filter({hasText:'Accepted'}).waitFor();
        assert.equal((await request(outsider,'GET',`/api/v1/offers/${offer.offerId}`)).status,'accepted');await capture('real-vendor-accepted');
      });
      await check('real-accepted-offer-cart-checkout-and-single-use',async()=>{
        await offerPage.reload();await offerPage.getByRole('button',{name:'Use accepted offer in cart',exact:true}).click();await offerPage.waitForURL(web+'/cart');
        const cart=await request(outsider,'GET','/api/v1/cart');assert.equal(cart.groups[0].pricing.total,850);assert.equal(cart.groups[0].acceptedOfferId,offer.offerId);
        await reviewStoreCheckout(offerPage,{name:'Temporary negotiated buyer',phone:'03001234567',addressLine1:'Temporary local UAT address',city:'Lahore'});
        const sent=offerPage.waitForRequest(row=>row.url()===api+'/api/v1/cart/checkout'&&row.method()==='POST');await offerPage.getByRole('button',{name:'Place order',exact:true}).click();const payload=(await sent).postDataJSON();
        await offerPage.getByRole('heading',{name:'Order placed',exact:true}).waitFor();const orders=await request(outsider,'GET','/api/v1/orders');assert.equal(orders.length,1);assert.equal(orders[0].total,850);
        assert.equal((await request(outsider,'POST','/api/v1/cart/checkout',payload)).orderId,orders[0].orderId);
        const final=await request(outsider,'GET',`/api/v1/offers/${offer.offerId}`);assert.equal(final.status,'converted');assert.equal(final.events.length,5);
        await offerPage.screenshot({path:path.join(output,'real-negotiated-checkout.png'),fullPage:true});
      },offerPage);
      await check('real-product-deactivation-expires-offer-without-default-floor',async()=>{
        const open=await request(outsider,'POST','/api/v1/offers',{listingId:scope.fixtures[1].listingId,offeredPrice:100,message:'Temporary manual-review control',idempotencyKey:crypto.randomUUID()},201);assert.equal(open.status,'pending');
        const orders=await request(buyer,'GET','/api/v1/orders');data('Pause');
        const expired=await request(outsider,'GET',`/api/v1/offers/${open.offerId}`);assert.equal(expired.status,'expired');assert.equal(expired.events.at(-1).action,'expired');
        assert.deepEqual((await request(buyer,'GET','/api/v1/orders')).map(row=>row.orderId),orders.map(row=>row.orderId));
        await offerPage.goto(web+'/account/offers/'+open.offerId);await offerPage.getByText('This negotiation is closed.',{exact:true}).waitFor();data('Resume');
      });
      await check('real-offer-alias-redirects-to-canonical-route',async()=>{
        const redirect=await outsider.request.get(web+'/offers',{maxRedirects:0});assert([307,308].includes(redirect.status()));assert.equal(new URL(redirect.headers().location,web).pathname,'/account/offers');
      });
      await offerPage.close();
    }
    if (ordersQa) {
      // Cart regressions use most of this buyer's 20/minute write allowance.
      // Start the UI review/Buy Again lifecycle with a fresh window; API-only
      // calls and cleanup additionally handle genuine 429 responses below.
      console.log('Waiting 61s for the commerce write window before the Orders lifecycle.');
      await sleep(61000);
      data('OfferOwner');
      const owned = (await request(buyer, 'GET', '/api/v1/orders')).find(order => order.vendorId === scope.fixtures[0].vendorId);
      const vendorPath = `/api/v1/vendors/${owned.vendorId}/commerce/orders/${owned.orderId}`;
      const reviewPath = `/api/v1/orders/${owned.orderId}/items/${owned.items[0].orderItemId}/review`;
      await check('real-order-history-and-ownership-boundaries', async () => {
        const placed = await request(buyer, 'GET', `/api/v1/orders/${owned.orderId}`); assert.equal(placed.events.length, 1);
        await request(outsider, 'GET', `/api/v1/orders/${owned.orderId}`, undefined, 404);
        await request(outsider, 'POST', reviewPath, {rating:5,body:'Unauthorized review'}, 404);
        await request(buyer, 'POST', reviewPath, {rating:5,body:'Not delivered'}, 409);
      });
      await check('real-courier-tracking-and-delivered-unpaid-history', async () => {
        await request(buyer, 'PUT', vendorPath+'/status', {status:'confirmed'}, 204);
        await request(buyer, 'PUT', vendorPath+'/shipment', {courier:'UAT courier',trackingNumber:'UAT-'+runId}, 204);
        await request(buyer, 'PUT', vendorPath+'/shipment', {courier:'Stale edit',trackingNumber:'stale'}, 409);
        for(const status of ['processing','shipped','completed']) await request(buyer, 'PUT', vendorPath+'/status', {status}, 204);
        const delivered = await request(buyer, 'GET', `/api/v1/orders/${owned.orderId}`);
        assert.deepEqual(delivered.events.map(row=>row.status), ['placed','confirmed','processing','shipped','completed']); assert.equal(delivered.paymentStatus,'cod_due'); assert.equal(delivered.codCollectedAt,null);
        await page.setViewportSize({width:1440,height:1000}); await page.goto(web+'/orders/'+owned.orderId);
        await page.getByText('UAT-'+runId,{exact:true}).waitFor(); await page.getByText('Delivered — COD payment outstanding',{exact:true}).waitFor(); await capture('real-delivered-unpaid');
      });
      await check('real-delivered-review-and-idempotent-submission', async () => {
        const item = owned.items[0];
        await page.getByLabel(`Rating for ${item.itemName}`,{exact:true}).selectOption('5');
        await page.getByLabel(`Your review of ${item.itemName}`,{exact:true}).fill('Temporary delivered-purchase acceptance review');
        await page.getByRole('button',{name:'Submit review',exact:true}).click(); await page.getByText('Your rating: 5 out of 5',{exact:false}).waitFor();
        await request(buyer, 'POST', reviewPath, {rating:5,body:'Temporary delivered-purchase acceptance review'},204);
        await request(buyer, 'POST', reviewPath, {rating:4,body:'Changed existing review'},409);
        assert.equal((await request(buyer, 'GET', `/api/v1/orders/${owned.orderId}`)).reviews.length,1);
      });
      await check('real-snapshot-invoice-download', async () => {
        await page.getByRole('button',{name:'View invoice',exact:true}).click();
        await page.frameLocator('iframe').getByText(owned.orderNumber,{exact:false}).waitFor();
        const download = page.waitForEvent('download'); await page.getByRole('button',{name:'Download invoice (HTML)',exact:true}).click();
        const file = path.join(output,'real-invoice.html'); await (await download).saveAs(file); assert(fs.readFileSync(file,'utf8').includes(owned.orderNumber)); await capture('real-invoice');
      });
      await check('real-explicit-cod-collection-and-replay', async () => {
        await request(outsider, 'POST', vendorPath+'/cod-collection', {idempotencyKey:crypto.randomUUID()},404);
        const key = crypto.randomUUID();
        await request(buyer, 'POST', vendorPath+'/cod-collection', {idempotencyKey:key},204);
        await request(buyer, 'POST', vendorPath+'/cod-collection', {idempotencyKey:key},204);
        const paid = await request(buyer, 'GET', `/api/v1/orders/${owned.orderId}`); assert.equal(paid.paymentStatus,'paid'); assert(paid.codCollectedAt);
        await page.goto(web+'/orders/'+owned.orderId); await page.getByText('COD collected',{exact:true}).waitFor(); await capture('real-cod-collected');
      });
      await check('real-buy-again-merges-current-catalog-line', async () => {
        await page.getByRole('button',{name:'Buy again',exact:true}).click(); await page.waitForURL(web+'/cart'); await page.getByRole('button',{name:'Checkout this store'}).waitFor();
        const line = (await request(buyer,'GET','/api/v1/cart')).groups[0].lines[0]; assert.equal(line.listingId,owned.items[0].listingId); assert.equal(line.acceptedOfferId,null);
      });
    }
    if (checkoutQa) {
      await check('real-saved-address-default-and-inline-delivery-validation', async () => {
        await request(buyer, 'POST', '/api/v1/account/addresses', { label: 'UAT home', recipientName: 'Temporary saved recipient', phone: '03001234567', addressLine1: 'Temporary saved UAT address', addressLine2: null, city: 'Karachi', province: 'Sindh', postalCode: null, isDefault: true }, 201);
        await request(buyer, 'POST', '/api/v1/cart/merge', { items: [{ listingId: scope.fixtures[1].listingId, quantity: 1 }] }, 204);
        await page.goto(`${web}/checkout?vendor=${scope.fixtures[1].vendorId}`); await page.getByRole('button', { name: 'UAT home · Karachi', exact: true }).waitFor();
        assert.equal(await page.getByLabel('City', { exact: true }).inputValue(), 'Karachi');
        await page.getByLabel('Full name', { exact: true }).fill(' '); await page.getByLabel('Phone', { exact: true }).fill('123');
        await page.getByRole('button', { name: 'Continue to payment' }).click(); await page.getByText('Full name is required.', { exact: true }).waitFor();
        assert.equal(await page.getByLabel('Phone', { exact: true }).getAttribute('aria-invalid'), 'true');
        assert.equal((await request(buyer, 'GET', '/api/v1/orders')).length, 2);
        await page.getByRole('button', { name: 'UAT home · Karachi', exact: true }).click(); await page.getByRole('button', { name: 'Continue to payment' }).click();
        await page.getByRole('button', { name: 'Review order' }).click(); await capture('real-saved-address-review');
      });
      await check('profile-network-failure-is-visible-and-manual-checkout-remains-available', async () => {
        await page.route(api + '/api/v1/account/profile', route => route.abort('connectionreset'), { times: 1 });
        await page.goto(`${web}/checkout?vendor=${scope.fixtures[1].vendorId}`);
        await page.getByRole('alert').filter({ hasText: 'Saved addresses could not be loaded' }).waitFor();
        await page.getByLabel('City', { exact: true }).fill('Lahore'); await page.getByRole('button', { name: 'Retry saved addresses' }).click();
        await page.getByRole('button', { name: 'UAT home · Karachi', exact: true }).waitFor(); assert.equal(await page.getByLabel('City', { exact: true }).inputValue(), 'Lahore');
      });
      await check('owned-accepted-offer-creates-one-negotiated-order-with-server-total', async () => {
        data('OfferOwner');
        const offer = await request(outsider, 'POST', '/api/v1/offers', { listingId: scope.fixtures[0].listingId, offeredPrice: 800, message: 'Temporary negotiated checkout acceptance' }, 201);
        await request(buyer, 'PUT', `/api/v1/vendors/${scope.fixtures[0].vendorId}/commerce/offers/${offer.offerId}/decision`, { action: 'accept', counterPrice: null }, 204);
        await request(outsider, 'PUT', `/api/v1/cart/items/${scope.fixtures[0].listingId}`, { expectedRevision: (await request(outsider, 'GET', '/api/v1/cart')).revision, item: { listingId: scope.fixtures[0].listingId, quantity: 1, acceptedOfferId: offer.offerId } }, 204);
        const negotiatedPage = await outsider.newPage();
        await negotiatedPage.goto(`${web}/checkout?vendor=${scope.fixtures[0].vendorId}`); await negotiatedPage.getByText('Agreed offer applied', { exact: true }).waitFor();
        const group = (await request(outsider, 'GET', '/api/v1/cart')).groups[0]; assert.equal(group.pricing.discountTotal, 200); assert.equal(group.pricing.total, 800);
        await negotiatedPage.getByLabel('Full name', { exact: true }).fill('Temporary negotiated buyer'); await negotiatedPage.getByLabel('Phone', { exact: true }).fill('03001234567');
        await negotiatedPage.getByLabel('Address', { exact: true }).fill('Temporary negotiated address'); await negotiatedPage.getByLabel('City', { exact: true }).fill('Lahore');
        await negotiatedPage.getByRole('button', { name: 'Continue to payment' }).click(); await negotiatedPage.getByRole('button', { name: 'Review order' }).click();
        const sent = negotiatedPage.waitForRequest(request => request.url() === api + '/api/v1/cart/checkout' && request.method() === 'POST');
        await negotiatedPage.getByRole('button', { name: 'Place order', exact: true }).click(); const payload = (await sent).postDataJSON();
        await negotiatedPage.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
        const orders = await request(outsider, 'GET', '/api/v1/orders'); assert.equal(orders.length, 1); assert.equal(orders[0].total, 800); assert.equal(orders[0].discountTotal, 200);
        assert.equal((await request(outsider, 'POST', '/api/v1/cart/checkout', payload)).orderId, orders[0].orderId);
        assert.equal((await request(outsider, 'GET', '/api/v1/orders')).length, 1);
        await negotiatedPage.screenshot({ path: path.join(output, 'real-negotiated-order.png'), fullPage: true }); await negotiatedPage.close();
      });
    }
  } finally {
    if (scope.users.length) {
      try {
        await request(buyer, 'POST', '/api/v1/auth/login', accounts[0], 200);
        for (const context of [buyer, outsider]) for (const order of await request(context, 'GET', '/api/v1/orders')) if (['placed','confirmed'].includes(order.status)) await request(context, 'POST', `/api/v1/orders/${order.orderId}/cancel`, undefined, 204);
        data('Cleanup'); cleanup = true;
      } catch (error) { results.push({ name: 'scoped-cleanup', status: 'FAIL', error: error.message }); }
    }
    await browser?.close();
    const report = { web, api, ...(authQa?{passwordResetTokenSource:'Scoped QA token issued through the real database function; external email delivery is not exercised',externalEmailSent:false}:{}), visibleBrowser: true, directHttp: true, mockedSuccessResponses: false, oneOrderResponseIntentionallyDropped: true, dataset: 'Two temporary labelled catalog fixtures in the local development database; no existing inventory modified', cleanup, passed: results.filter(result => result.status === 'PASS').length, failed: results.filter(result => result.status === 'FAIL').length, results };
    fs.writeFileSync(path.join(output, 'results.json'), clean(JSON.stringify(report, null, 2)) + '\n');
    console.log(JSON.stringify({ passed: report.passed, failed: report.failed, cleanup })); if (report.failed || !cleanup) process.exitCode = 1;
  }
})().catch(error => { console.error(clean(error.message)); process.exitCode = 1; });
