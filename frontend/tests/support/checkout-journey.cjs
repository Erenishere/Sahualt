// The Cart/Checkout controls include a decorative arrow in their accessible name.
function checkoutButton(page, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return page.getByRole('button', { name: new RegExp(`^${escaped}(?:\\s*\u2192)?$`) });
}

async function reviewStoreCheckout(page, delivery) {
  await checkoutButton(page, 'Checkout this store').click();
  await page.getByRole('heading', { name: 'Complete your order', exact: true }).waitFor();
  for (const [label, value] of [
    ['Full name', delivery.name], ['Phone', delivery.phone],
    ['Address', delivery.addressLine1], ['City', delivery.city],
  ]) await page.getByLabel(label, { exact: true }).fill(value);
  await checkoutButton(page, 'Continue to payment').click();
  await checkoutButton(page, 'Review order').click();
  await page.getByRole('button', { name: 'Place order', exact: true }).waitFor();
}

module.exports = { checkoutButton, reviewStoreCheckout };
