// Local, additive UAT setup through the actual catalog APIs. Existing stores are untouched.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const sharpPath = path.join(root, 'frontend/node_modules/sharp');
const sharp = fs.existsSync(sharpPath) ? require(sharpPath) : require('sharp');
const records = [
  ['Emerald Embroidered Lawn Kurta', 'embroidered-lawn-kurta', 'kurtas-and-suits', 'green', 'M', 4850, 'Green cotton lawn kurta with embroidery for everyday and office wear.'],
  ['Maroon Chiffon Embroidered Kurta', 'chiffon-embroidered-kurta', 'kurtas-and-suits', 'maroon', 'M', 6990, 'Maroon chiffon embroidered kurta for evening and formal occasions.'],
  ['Printed Lawn Suit', 'printed-lawn-suit', 'kurtas-and-suits', 'multicolor', 'M', 3490, 'Printed cotton lawn suit for casual summer wear.'],
  ['Three Piece Lawn Suit', 'three-piece-lawn-suit', 'kurtas-and-suits', 'pink', 'M', 5490, 'Pink three piece lawn outfit including a matching dupatta for smart daytime wear.'],
  ['Premium Chiffon Scarf', 'premium-chiffon-scarf', 'dupattas-and-scarves', 'multicolor', 'one size', 1490, 'Lightweight chiffon scarf and dupatta in coordinated fashion colors.'],
  ['Embroidered Khussa', 'embroidered-khussa', 'footwear', 'beige', '38', 2990, 'Beige traditional embroidered khussa shoes for formal and festive outfits.'],
  ['Textured Handbag', 'textured-handbag', 'bags-and-accessories', 'green', 'one size', 3990, 'Green textured everyday handbag with room for office essentials.'],
];

async function main() {
  if (!process.argv.includes('--apply')) {
    console.log('Plan: create/resume seven fashion-only demonstration products under fashion-uat, with labelled local test stock. Use --apply.');
    return;
  }
  const runtime = JSON.parse(fs.readFileSync(path.join(root, 'backend/.local-runtime-secrets.json'), 'utf8'));
  assert.equal(runtime.host, 'localhost');
  assert.equal(runtime.databaseName, 'sahulat_ai_dev');
  const baseUrl = 'http://localhost:5272';
  const cookies = new Map();
  async function call(method, route, options = {}) {
    const headers = { Origin: 'http://localhost:3000', ...(options.headers || {}) };
    if (cookies.size) headers.Cookie = [...cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; ');
    const init = { method, headers };
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.json);
    } else if (options.body !== undefined) init.body = options.body;
    let response = await fetch(baseUrl + route, init);
    for (let retries = 0; response.status === 429 && retries < 5; retries++) {
      console.log('Respecting the configured API rate limit…');
      await new Promise(resolve => setTimeout(resolve, 15000));
      response = await fetch(baseUrl + route, init);
    }
    for (const entry of typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []) {
      const name = entry.split('=')[0];
      const value = entry.split(';')[0].slice(name.length + 1);
      cookies.set(name, value);
    }
    if (!response.ok) throw new Error(`${method} ${route}: HTTP ${response.status}; ${(await response.text()).slice(0, 300)}`);
    if (response.status === 204) return null;
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }
  await call('POST', '/api/v1/auth/login', { json: { email: runtime.vendorEmail, password: runtime.vendorPassword } });
  const session = await call('GET', '/api/v1/auth/me');
  const vendor = session.vendors.find(v => v.displayName === 'Sahulat Fashion UAT');
  assert(vendor, 'Run prepare-fashion-search-uat.ps1 -Apply first.');
  const scope = '/api/v1/vendors/' + vendor.vendorId;
  const profile = await call('GET', scope + '/settings');
  assert.equal(profile.slug, 'fashion-uat');
  await call('PUT', scope + '/settings', { json: { displayName: profile.displayName, description: profile.description, allowCustomerOffers: true } });
  const categories = await call('GET', '/api/v1/catalog/categories');
  const existing = await call('GET', scope + '/catalog/products?limit=50');
  const catalog = [];
  for (const [name, image, categorySlug, color, size, price, description] of records) {
    const category = categories.find(c => c.slug === categorySlug);
    assert(category, categorySlug);
    const product = existing.items.find(p => p.productName === name) || await call('POST', scope + '/catalog/products', {
      json: { name, description: description + ' UAT demonstration item with simulated local stock; not an actual sale listing.' },
    });
    const route = scope + '/catalog/products/' + product.productId;
    let detail = await call('GET', route);
    if (detail.productStatus === 'draft') {
      await call('PUT', route + '/category', { json: { categoryId: category.categoryId } });
      if (!detail.listings.length) await call('POST', route + '/variants', { json: {
        variantCode: 'uat-' + size.replaceAll(' ', '-'), price, currency: 'PKR', availability: 'in_stock',
        color, size, onHandQuantity: 12, allowCustomerOffers: true,
      } });
      const imagePath = path.join(root, 'frontend/public/demo/stores/noor-fashion/products', image + '.webp');
      if (!detail.images.length) {
        const jpeg = await sharp(fs.readFileSync(imagePath)).jpeg({ quality: 90 }).toBuffer();
        const form = new FormData();
        form.append('image', new Blob([jpeg], { type: 'image/jpeg' }), image + '.jpg');
        await call('POST', route + '/images', { body: form });
      }
      const definitions = await call('GET', `/api/v1/catalog/categories/${category.categoryId}/attributes`);
      assert(!definitions.some(d => d.requiredForPublication), 'This catalog needs explicit attribute values before publication.');
      await call('POST', route + '/publish');
      detail = await call('GET', route);
    }
    assert.equal(detail.productStatus, 'published');
    assert(detail.listings.some(l => l.onHandQuantity > 0 && l.availability === 'in_stock'));
    catalog.push({
      productId: product.productId, name, category: categorySlug, color, size, price,
      imagePath: 'frontend/public/demo/stores/noor-fashion/products/' + image + '.webp',
      listings: detail.listings.map(l => ({ listingId: l.listingId, price: l.price, onHandQuantity: l.onHandQuantity })),
    });
    console.log('READY ' + name);
  }
  const destination = path.join(root, 'docs/uat/fashion-search');
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'catalog.json'), JSON.stringify({
    createdAt: new Date().toISOString(), vendorId: vendor.vendorId, slug: 'fashion-uat',
    storefront: 'http://localhost:3000/shop/fashion-uat',
    provenance: 'Existing repository-generated demo fashion artwork. No frozen ML evaluation fixtures used. Stock is simulated for local UAT.',
    products: catalog,
  }, null, 2) + '\n');
  console.log('Fashion-only UAT vendor ready: ' + catalog.length + ' products.');
}

main().catch(error => { console.error(error.message.split('Call log:')[0].trim()); process.exitCode = 1; });
