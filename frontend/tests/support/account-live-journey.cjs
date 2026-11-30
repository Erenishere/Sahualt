const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');

// Reuses the Cart harness's real, scoped users and catalog; no success mocks.
module.exports = async function accountJourney({ web, page, buyer, outsider, scope, request, check, data, capture }) {
  const accountPath = '/api/v1/account';
  const inboxPath = accountPath + '/notifications';
  const profile = () => request(buyer, 'GET', accountPath + '/profile');
  async function waitForNotification(context, predicate) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const inbox = await request(context, 'GET', inboxPath + '?limit=100');
      const found = inbox.items.find(predicate);
      if (found) return found;
      await sleep(500);
    }
    throw new Error('The real notification worker did not deliver the scoped event within 20 seconds.');
  }
  // Cart uses most of the buyer's write budget. Keep subsequent UI writes clear
  // of that window; the shared HTTP helper separately retries genuine 429s.
  console.log('Waiting 61s for the commerce write window before the Account lifecycle.');
  await sleep(61000);
  let first, second, delivered;
  await check('real-private-profile-save-reload-and-canonical-account', async () => {
    const redirect = await buyer.request.get(web + '/profile', { maxRedirects: 0 });
    assert([307, 308].includes(redirect.status()));
    assert.equal(new URL(redirect.headers().location, web).pathname, '/account');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(web + '/account');
    await page.getByLabel('Display name', { exact: true }).fill('Temporary account acceptance');
    await page.getByLabel('Phone (optional)', { exact: true }).fill('03001234567');
    await page.getByRole('button', { name: 'Save profile', exact: true }).click();
    await page.getByText('Profile saved.', { exact: true }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: 'Personal details', exact: true }).waitFor();
    assert.equal(await page.getByLabel('Display name', { exact: true }).inputValue(), 'Temporary account acceptance');
    const own = await profile();
    assert.equal(own.phone, '03001234567');
    assert.notEqual((await request(outsider, 'GET', accountPath + '/profile')).userId, own.userId);
    assert(await page.getByLabel('Email', { exact: true }).getAttribute('readonly') !== null);
    await page.getByText(own.emailVerifiedAt ? 'Email verified' : 'Email not verified', { exact: true }).waitFor();
    await capture('real-account-profile');
  }, page);
  await check('real-address-validation-create-and-owned-versioned-edit', async () => {
    await page.getByRole('button', { name: 'Save address', exact: true }).click();
    await page.getByText('Address is required.', { exact: true }).waitFor();
    for (const [label, value] of [['Address label', 'UAT home'], ['Recipient name', 'Temporary recipient'], ['Delivery phone', '03001234567'], ['Address line 1', 'Temporary account UAT address'], ['City', 'Karachi']]) {
      await page.getByLabel(label, { exact: true }).fill(value);
    }
    await page.getByLabel('Use as default delivery address', { exact: true }).check();
    await page.getByRole('button', { name: 'Save address', exact: true }).click();
    await page.getByText('Address saved.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit UAT home', exact: true }).click();
    first = (await profile()).addresses.find(row => row.label === 'UAT home');
    assert(first.updatedAt);
    await request(outsider, 'DELETE', accountPath + '/addresses/' + first.addressId, undefined, 404);
    await page.getByLabel('City', { exact: true }).fill('Lahore');
    await page.getByRole('button', { name: 'Update address', exact: true }).click();
    await page.getByText('Address updated.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit UAT home', exact: true }).waitFor({ state: 'visible' });
    await request(buyer, 'PUT', accountPath + '/addresses/' + first.addressId, { ...first, city: 'Stale city', expectedUpdatedAt: first.updatedAt }, 409);
    first = (await profile()).addresses.find(row => row.addressId === first.addressId);
    assert.equal(first.city, 'Lahore');
  }, page);
  await check('real-default-address-removal-preserves-order-snapshots', async () => {
    const before = await request(buyer, 'GET', '/api/v1/orders');
    second = await request(buyer, 'POST', accountPath + '/addresses', { ...first, addressId: null, label: 'UAT office', isDefault: true, expectedUpdatedAt: null }, 201);
    await page.reload();
    await page.getByRole('button', { name: 'Remove UAT office', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    assert.equal((await profile()).addresses.length, 2);
    await page.getByRole('button', { name: 'Confirm removal', exact: true }).click();
    await page.getByRole('heading', { name: 'UAT home · Default', exact: true }).waitFor();
    assert.equal((await profile()).addresses.length, 1);
    await request(buyer, 'DELETE', accountPath + '/addresses/' + second.addressId, undefined, 204);
    assert.deepEqual(await request(buyer, 'GET', '/api/v1/orders'), before);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await capture('real-account-mobile');
  }, page);
  await check('real-private-store-bookmark-persists-and-unfollows', async () => {
    const slug = 'cart-uat-' + scope.runId + '-1';
    await page.goto(web + '/shop/' + slug);
    await page.getByRole('button', { name: 'Follow store', exact: true }).click();
    await page.getByRole('button', { name: 'Unfollow store', exact: true }).waitFor();
    await page.reload();
    await page.getByRole('button', { name: 'Unfollow store', exact: true }).waitFor();
    await page.goto(web + '/account');
    await page.getByRole('button', { name: 'Unfollow Cart UAT temporary store 1', exact: true }).waitFor();
    assert.deepEqual(await request(outsider, 'GET', accountPath + '/followed-stores'), []);
    await page.getByRole('button', { name: 'Unfollow Cart UAT temporary store 1', exact: true }).click();
    await page.getByText('No followed stores yet. Follow a store from its storefront.', { exact: true }).waitFor();
    assert.deepEqual(await request(buyer, 'GET', accountPath + '/followed-stores'), []);
  }, page);
  await check('real-recovery-capability-controls-account-action', async () => {
    const options = await request(buyer, 'GET', '/api/v1/auth/recovery-options').catch(error => {if(/HTTP 404/.test(error.message))return {passwordRecoveryAvailable:false};throw error;});
    if(options.passwordRecoveryAvailable) {
      await page.getByRole('button', { name: 'Reset password by email', exact: true }).waitFor();
    } else {
      assert(await page.getByRole('button', { name: 'Recovery email unavailable', exact: true }).isDisabled());
      await page.getByText('Email recovery is unavailable until email delivery is configured.', { exact: true }).waitFor();
    }
  }, page);
  await check('real-outbox-worker-delivery-deduplication-and-ownership', async () => {
    data('OfferOwner');
    const order = (await request(buyer, 'GET', '/api/v1/orders')).find(row => row.vendorId === scope.fixtures[0].vendorId);
    await request(buyer, 'PUT', `/api/v1/vendors/${order.vendorId}/commerce/orders/${order.orderId}/status`, { status: 'confirmed' }, 204);
    delivered = await waitForNotification(buyer, row => row.type === 'order_confirmed' && row.targetPath === '/orders/' + order.orderId);
    await request(outsider, 'PUT', `${inboxPath}/${delivered.notificationId}/read`, { read: true }, 404);
    await sleep(2500);
    const copies = (await request(buyer, 'GET', inboxPath + '?limit=100')).items.filter(row => row.type === delivered.type && row.targetPath === delivered.targetPath);
    assert.equal(copies.length, 1);
    await page.goto(web + '/account/notifications');
    await page.getByRole('heading', { name: 'Order confirmed', exact: true }).waitFor();
    await capture('real-notification-worker-inbox');
  }, page);
  await check('real-inbox-mark-read-unread-and-supported-preferences', async () => {
    const card = page.locator('.notification-card').filter({ has: page.getByRole('heading', { name: 'Order confirmed', exact: true }) });
    await card.getByRole('button', { name: 'Mark read', exact: true }).click();
    await card.getByRole('button', { name: 'Mark unread', exact: true }).waitFor();
    assert((await request(buyer, 'GET', inboxPath)).items.find(row => row.notificationId === delivered.notificationId).readAt);
    await card.getByRole('button', { name: 'Mark unread', exact: true }).click();
    await card.getByRole('button', { name: 'Mark read', exact: true }).waitFor();
    assert.equal((await request(buyer, 'GET', inboxPath)).items.find(row => row.notificationId === delivered.notificationId).readAt, null);
    const preferences = await request(buyer, 'GET', inboxPath + '/preferences');
    assert.equal(preferences.preferences.length, 10);
    assert.deepEqual(preferences.channels, ['in_app']);
    await request(buyer, 'PUT', inboxPath + '/preferences', { preferences: [{ eventType: 'order_confirmed', channel: 'email', enabled: true }] }, 400);
    await page.getByLabel('Offer declined · In-app', { exact: true }).uncheck();
    await page.getByRole('button', { name: 'Save notification preferences', exact: true }).click();
    await page.getByText('Notification preferences saved. They apply to future delivery.', { exact: true }).waitFor();
  }, page);
  await check('real-preference-suppression-does-not-hide-other-recipient', async () => {
    const offer = await request(outsider, 'POST', '/api/v1/offers', { listingId: scope.fixtures[0].listingId, offeredPrice: 800, message: 'Temporary notification acceptance', idempotencyKey: crypto.randomUUID() }, 201);
    await request(buyer, 'PUT', `/api/v1/vendors/${scope.fixtures[0].vendorId}/commerce/offers/${offer.offerId}/decision`, { action: 'reject', counterPrice: null, expectedUpdatedAt: offer.updatedAt }, 204);
    const recipient = await waitForNotification(outsider, row => row.type === 'offer_rejected' && row.targetPath === '/account/offers/' + offer.offerId);
    assert(recipient);
    assert(!(await request(buyer, 'GET', inboxPath + '?limit=100')).items.some(row => row.type === 'offer_rejected'));
    await page.reload();
    await page.getByLabel('Offer declined · In-app', { exact: true }).waitFor();
    assert.equal(await page.getByLabel('Offer declined · In-app', { exact: true }).isChecked(), false);
    await page.setViewportSize({ width: 390, height: 900 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await capture('real-notification-preferences-mobile');
  }, page);
};
