// Visible exploratory UAT against the configured local API; no catalog mutations.
const { chromium } = require('playwright');
const imagePath = process.argv[2];
if (!imagePath) throw new Error('Usage: node tests/image-search-uat.cjs <image-path>');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--start-maximized'] });
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Search by image' }).first().click();
  const dialog = page.getByRole('dialog');
  const upload = dialog.locator('input[type=file]');
  await upload.setInputFiles(imagePath);
  await dialog.getByAltText('Uploaded preview').waitFor();
  console.log('PREVIEW', JSON.stringify(await dialog.innerText()));
  await dialog.getByRole('button', { name: 'Remove image' }).click();
  console.log('REMOVAL attachDisabled=' + await dialog.getByRole('button', { name: 'Attach image' }).isDisabled());
  await upload.setInputFiles(imagePath);
  await dialog.getByAltText('Uploaded preview').waitFor();
  await dialog.getByRole('button', { name: 'Attach image' }).click();
  console.log('ATTACHED', JSON.stringify(await page.locator('.search-attachments').first().innerText()));
  const responsePromise = page.waitForResponse(response => response.url().includes('/fashionclip/multimodal'), { timeout: 90000 });
  await page.getByRole('button', { name: 'Search', exact: true }).first().click();
  const response = await responsePromise;
  const data = await response.json().catch(() => null);
  console.log('RESPONSE', response.status(), JSON.stringify(data && { modalities: data.modalities, results: (data.results || []).map(({ product, similarity }) => ({ name: product.name, vendor: product.vendorName, price: product.startingPrice, stock: product.availableStock, similarity })) }));
  await page.waitForTimeout(1500);
  console.log('URL', page.url());
  console.log('PAGE', JSON.stringify((await page.locator('main').innerText()).slice(0, 5000)));
  console.log('PAGE_ERRORS', JSON.stringify(errors));
  console.log('Browser left open for inspection.');
  await new Promise(resolve => browser.once('disconnected', resolve));
})().catch(error => { console.error('UAT_ERROR', error.message); process.exitCode = 1; });
