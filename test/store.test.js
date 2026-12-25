import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { sellingPrice, profit } from '../lib/pricing.js';
import { parseCsv, fetchSupplier } from '../lib/suppliers.js';
import { createApp } from '../server.js';

test('price always leaves at least the promised profit', () => {
  const p = { markupPercent: 15, minProfit: 2, paymentFeePercent: 3, roundTo: 0.5 };
  for (let c = 0.5; c < 300; c += 0.37) assert.ok(profit(c, sellingPrice(c, p), p) >= Math.max(c * 0.15, 2) - 0.011);
  assert.equal(sellingPrice(10, { markupPercent: 10, minProfit: 0, paymentFeePercent: 0, roundTo: 1 }), 11);
});
test('csv quotes', () => assert.deepEqual(parseCsv('a,b\r\n"x, ""y""",2\r\n'), [{ a: 'x, "y"', b: '2' }]));

test('json and shopify suppliers', async t => {
  const s = http.createServer((q, r) => r.end(JSON.stringify(q.url.startsWith('/products.json')
    ? { products: [{ title: 'Tee', handle: 'tee', body_html: '<p>Soft</p>', images: [{ src: 'https://x/y.jpg' }], variants: [{ id: 1, title: 'S', price: '9.00', available: false }, { id: 2, title: 'M', price: '10.00', available: true }] }] }
    : { products: [{ id: 7, title: 'Pen', price: 2, thumbnail: 'javascript:x' }, { id: 8, title: 'Free', price: 0 }] })));
  await new Promise(r => s.listen(0, r)); t.after(() => s.close());
  const source = `http://localhost:${s.address().port}`;
  const [tee] = await fetchSupplier({ id: 'a', type: 'shopify', source }, '.');
  assert.equal(tee.name, 'Tee, M'); assert.equal(tee.cost, 10); assert.equal(tee.description, 'Soft');
  const pens = await fetchSupplier({ id: 'b', type: 'json', source: source + '/x', list: 'products', exchangeRate: 2, map: { id: 'id', name: 'title', cost: 'price', image: 'thumbnail' } }, '.');
  assert.equal(pens.length, 1); assert.equal(pens[0].cost, 4); assert.equal(pens[0].image, '');
});

test('shop end to end', async t => {
  const { server, store } = await createApp({ password: 'pw', dataDir: await mkdtemp(path.join(os.tmpdir(), 'shop-')) });
  store.config.acceptOrders = true;
  await store.sync(); await new Promise(r => server.listen(0, r)); t.after(() => server.close());
  const base = `http://localhost:${server.address().port}`, auth = { authorization: 'Basic ' + Buffer.from('admin:pw').toString('base64') };
  const post = (u, b, h = {}) => fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
  const cat = await (await fetch(base + '/api/products')).json();
  assert.equal(cat.products.length, 12);
  assert.doesNotMatch(JSON.stringify(cat), /cost|supplier\.example|profit/);
  for (const u of ['/admin', '/admin.html', '/%61dmin.html', '/%2fadmin.html', '/x%2f..%2fadmin.html', '/api/admin']) assert.equal((await fetch(base + u)).status, 401, u);
  assert.equal((await fetch(base + '/..%2fconfig.json')).status, 404);
  const p = cat.products[0], customer = { name: 'A', email: 'a@b.co', phone: '555', address: 'x' };
  assert.equal((await post('/api/orders', { customer, items: [{ id: p.id, qty: 1, price: 0.01 }] })).status, 409);
  assert.equal((await post('/api/orders', { customer, items: [{ id: p.id, qty: -1, price: p.price }] })).status, 400);
  assert.equal((await post('/api/orders', { customer, items: [{ id: p.id, qty: 99, price: p.price }] })).status, 409);
  const good = { customer, items: [{ id: p.id, qty: 2, price: p.price }] };
  store.config.acceptOrders = false;
  assert.equal((await post('/api/orders', good)).status, 403);
  store.config.acceptOrders = true;
  const o = await post('/api/orders', { customer, items: [{ id: p.id, qty: 2, price: p.price }] });
  assert.equal(o.status, 201); assert.equal((await o.json()).total, p.price * 2);
  assert.equal((await post('/api/admin/pricing', {}, auth)).status, 400);
  const d = await (await post('/api/admin/pricing', { markupPercent: 50, minProfit: 0, paymentFeePercent: 0, roundTo: 1 }, auth)).json();
  assert.equal(d.products[0].price, 36); assert.equal(d.orders.length, 1); assert.ok(d.orders[0].profit > 0);
});
