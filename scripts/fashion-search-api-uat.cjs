// API-level fashion search UAT (no browser stubs). Complements fashion-search-visible.cjs.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'docs/uat/fashion-search');
const api = 'http://localhost:5272';
const origin = 'http://localhost:3000';
const results = [];

async function call(route, init = {}) {
  const response = await fetch(api + route, {
    ...init,
    headers: { Origin: origin, ...(init.headers || {}) },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${init.method || 'GET'} ${route}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function check(id, story, expected, work) {
  const item = { id, story, expected, status: 'RUNNING', actual: '' };
  results.push(item);
  try {
    item.actual = (await work()) || 'Expected behavior observed.';
    item.status = 'PASS';
  } catch (error) {
    item.actual = error.message.slice(0, 900);
    item.status = 'FAIL';
  }
  console.log(item.status + ' ' + id);
}

function report() {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'search-results.json'), JSON.stringify({
    runAt: new Date().toISOString(),
    method: 'Live local API checks with catalog.json. Browser UI checks remain in frontend/tests/*.browser.cjs.',
    results,
  }, null, 2) + '\n');
}

(async () => {
  const health = await fetch(api + '/health/ready');
  if (health.status !== 200) throw new Error('Local API is not ready.');
  const catalogPath = path.join(directory, 'catalog.json');
  if (!fs.existsSync(catalogPath)) throw new Error('Run scripts/seed-fashion-search-uat.cjs --apply first.');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  assert.equal(catalog.products.length, 7);

  await check('S01', 'Fashion-only storefront', 'Seven published in-stock fashion-uat products.', async () => {
    const data = await call('/api/v1/catalog/products?vendor=fashion-uat&inStock=true&limit=50');
    assert.equal(data.items.length, 7);
    assert(data.items.every(p => p.vendorId === catalog.vendorId && p.availableStock > 0));
    return data.items.length + ' published in-stock products.';
  });

  for (const [id, query, target] of [
    ['S02', 'green embroidered kurta', 'Emerald Embroidered Lawn Kurta'],
    ['S03', 'embroidered khussa shoes', 'Embroidered Khussa'],
    ['S04', 'chiffon scarf', 'Premium Chiffon Scarf'],
  ]) {
    await check(id, 'Text search: ' + query, 'Expected item in top three.', async () => {
      const data = await call('/api/v1/catalog/search/experimental/fashionclip/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, vendor: 'fashion-uat', limit: 24 }),
      });
      assert(data.results.every(r => r.product.vendorId === catalog.vendorId));
      const rank = data.results.findIndex(r => r.product.name === target) + 1;
      assert(rank >= 1 && rank <= 3, `${target} rank was ${rank || 'missing'}.`);
      return `Rank ${rank} for ${target}.`;
    });
  }

  const garment = catalog.products[0];
  await check('S05', 'Image-only search', 'Reference image matches top three.', async () => {
    const imagePath = path.join(root, garment.imagePath);
    const sharp = require(path.join(root, 'frontend/node_modules/sharp'));
    const jpeg = await sharp(fs.readFileSync(imagePath)).jpeg({ quality: 90 }).toBuffer();
    const form = new FormData();
    form.append('image', new Blob([jpeg], { type: 'image/jpeg' }), 'query.jpg');
    form.append('vendor', 'fashion-uat');
    const response = await fetch(api + '/api/v1/catalog/search/experimental/fashionclip/image', {
      method: 'POST',
      headers: { Origin: origin },
      body: form,
    });
    const text = await response.text();
    if (!response.ok) throw new Error(response.status + ' ' + text.slice(0, 300));
    const data = JSON.parse(text);
    const rank = data.results.findIndex(r => r.product.productId === garment.productId) + 1;
    assert(rank >= 1 && rank <= 3);
    return `Reference garment rank ${rank}.`;
  });

  await check('S06', 'Context + budget', 'PKR 5000 cap and vendor scope.', async () => {
    const imagePath = path.join(root, garment.imagePath);
    const form = new FormData();
    const sharp = require(path.join(root, 'frontend/node_modules/sharp'));
    const jpeg = await sharp(fs.readFileSync(imagePath)).jpeg({ quality: 90 }).toBuffer();
    form.append('query', 'for office wear');
    form.append('language', 'en');
    form.append('maximumPrice', '5000');
    form.append('currency', 'PKR');
    form.append('vendor', 'fashion-uat');
    form.append('image', new Blob([jpeg], { type: 'image/jpeg' }), 'query.jpg');
    const response = await fetch(api + '/api/v1/catalog/search/experimental/fashionclip/multimodal', {
      method: 'POST',
      headers: { Origin: origin },
      body: form,
    });
    const data = JSON.parse(await response.text());
    if (!response.ok) throw new Error(JSON.stringify(data));
    assert(data.results.length > 0);
    assert(data.results.every(r => r.product.startingPrice <= 5000 && r.product.vendorId === catalog.vendorId));
    return data.results.length + ' results under budget.';
  });

  results.push({
    id: 'S09',
    story: 'Human microphone + real fashion query',
    status: 'PENDING',
    expected: 'Record, review transcript, search, judge relevance.',
    actual: 'Requires human microphone session on the running frontend.',
  });
  results.push({
    id: 'S10',
    story: 'Pashto proposal acceptance',
    status: 'BLOCKED',
    expected: 'Pashto recording and retrieval.',
    actual: 'Serving contract rejects Pashto; UI shows unavailable.',
  });
  report();
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
})().catch(error => {
  results.push({ id: 'ENV', story: 'API fashion UAT', status: 'BLOCKED', expected: 'Ready API and catalog.', actual: error.message });
  report();
  process.exitCode = 1;
});
