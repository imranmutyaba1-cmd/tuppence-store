import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { sellingPrice, profit } from '../lib/pricing.js';
import { parseCsv, fetchSupplier } from '../lib/suppliers.js';
import { createApp } from '../server.js';
import { convert, fetchRates, usable } from '../lib/rates.js';
import { fetchCj } from '../lib/cj.js';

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
  const pens = await fetchSupplier({ id: 'b', type: 'json', source: source + '/x', list: 'products', currency: 'GBP', map: { id: 'id', name: 'title', cost: 'price', image: 'thumbnail' } }, '.', { GBP: 0.5 });
  assert.equal(pens.length, 1); assert.equal(pens[0].cost, 4); assert.equal(pens[0].image, '');
});

test('shop end to end', async t => {
  delete process.env.CJ_API_KEY;
  const { server, store } = await createApp({ password: 'pw', dataDir: await mkdtemp(path.join(os.tmpdir(), 'shop-')) });
  const fx = await serve(t, () => rateReply);
  store.config.ratesSource = fx + '/';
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
  const ugx = await (await fetch(base + '/api/products?currency=UGX')).json(), u = ugx.products[0];
  assert.equal(ugx.store.currency, 'UGX'); assert.equal(u.price, 114000);
  assert.equal((await (await fetch(base + '/api/products?currency=constructor')).json()).store.currency, 'USD');
  assert.equal((await post('/api/orders', { customer, currency: 'UGX', items: [{ id: u.id, qty: 2, price: p.price }] })).status, 409);
  assert.equal((await post('/api/orders', { customer, currency: 'XXX', items: [{ id: u.id, qty: 2, price: 1 }] })).status, 409);
  const uo = await (await post('/api/orders', { customer, currency: 'UGX', items: [{ id: u.id, qty: 2, price: u.price }] })).json();
  assert.deepEqual([uo.total, uo.currency], [228000, 'UGX']);
  const saved = (await (await fetch(base + '/api/admin', { headers: auth })).json()).orders[0];
  assert.deepEqual([saved.baseTotal, saved.rate], [57, 4000]);
  assert.equal((await post('/api/admin/pricing', {}, auth)).status, 400);
  const d = await (await post('/api/admin/pricing', { markupPercent: 50, minProfit: 0, paymentFeePercent: 0, roundTo: 1 }, auth)).json();
  assert.equal(d.products[0].price, 36); assert.equal(d.orders.length, 2); assert.ok(d.orders[0].profit > 0);
});

const now = Math.floor(Date.now() / 1000);
const rateReply = { result: 'success', base_code: 'USD', time_last_update_unix: now, time_next_update_unix: now + 86400, rates: { USD: 1, UGX: 4000, GBP: 0.8, XDR: 0.7, BAD: 0 } };
async function serve(t, reply) {
  const s = http.createServer(async (q, r) => { let b = ''; for await (const c of q) b += c; r.end(JSON.stringify(reply(q, b))); });
  await new Promise(r => s.listen(0, r)); t.after(() => s.close());
  return `http://localhost:${s.address().port}`;
}
test('currency conversion rounds up to tidy amounts', async t => {
  assert.equal(convert(28.5, 4277.002676, 'UGX'), 121900); assert.equal(convert(10, 0.782334, 'GBP'), 7.83);
  assert.equal(convert(10, 156.3, 'JPY'), 1570); assert.equal(convert(1, 5.5, 'XAF'), 6);
  const r = await fetchRates('USD', await serve(t, () => rateReply) + '/');
  assert.deepEqual(Object.keys(r.rates), ['USD', 'UGX', 'GBP']);
  assert.deepEqual(usable(r, 'USD', Date.now() + 5 * 864e5), {}); assert.deepEqual(usable(r, 'EUR'), {});
});
test('CJ Dropshipping, using the replies in its documentation', async t => {
  process.env.TEST_CJ = 'key1'; let logins = 0; const seen = [];
  const source = await serve(t, (q, body) => {
    if (q.url.endsWith('getAccessToken')) { logins++; return JSON.parse(body).apiKey === 'key1' ? { code: 200, data: { accessToken: 'tok', accessTokenExpiryDate: '2099-01-01T00:00:00+08:00' } } : { code: 1601000, message: 'User not find', data: null }; }
    seen.push(q.headers['cj-access-token']);
    return { code: 200, data: { content: [{ productList: [{ id: 'A1', nameEn: 'Cat hoody', sku: 'CJ1', bigImage: 'https://x/y.png', sellPrice: '3.10 -- 11.85', warehouseInventoryNum: 500, description: '<b>Warm</b>' }] }] } };
  });
  const s = { id: 'cj', type: 'cj', keyEnv: 'TEST_CJ', source, searches: [{ category: 'Wear', keyword: 'hoodie' }] };
  const [p] = await fetchSupplier(s, '.');
  assert.deepEqual([p.id, p.supplierSku, p.cost, p.category, p.stock, p.description], ['cj-A1', 'CJ1', 11.85, 'Wear', 500, 'Warm']);
  await fetchCj(s, 0); assert.equal(logins, 1); assert.deepEqual(seen, ['tok', 'tok']);
  process.env.TEST_CJ = 'wrong'; await assert.rejects(fetchCj(s, 0), /User not find/);
});
