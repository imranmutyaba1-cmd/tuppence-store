import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fetchSupplier } from './suppliers.js';
import { fetchRates, usable, convert } from './rates.js';
import { sellingPrice, profit, checkPricing } from './pricing.js';

export async function openStore(root, dataDir = path.join(root, 'data')) {
  const config = JSON.parse(await readFile(path.join(root, 'config.json'), 'utf8'));
  await mkdir(dataDir, { recursive: true });
  const file = n => path.join(dataDir, n + '.json');
  const read = async (n, d) => { try { return JSON.parse(await readFile(file(n), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
  let queue = Promise.resolve();
  const write = (n, v) => {
    const body = JSON.stringify(v, null, 1);
    const job = queue.then(async () => { await writeFile(file(n) + '.tmp', body); await rename(file(n) + '.tmp', file(n)); });
    queue = job.catch(() => {});
    return job;
  };
  let products = await read('products', []), orders = await read('orders', []), status = await read('status', {}), rates = await read('rates', null);
  let pricing = checkPricing(await read('pricing', config.pricing));
  let running;
  const price = p => sellingPrice(p.cost, pricing);
  const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };

  // A supplier with "keyEnv" starts once its key is set. A "fallback" one is used only when nothing else is on.
  const active = () => {
    const on = config.suppliers.filter(s => s.enabled === true && (!s.keyEnv || process.env[s.keyEnv]));
    return on.length ? on : config.suppliers.filter(s => s.enabled === 'fallback');
  };
  const base = config.currency, table = () => ({ ...usable(rates, base), [base]: 1 });
  const shown = (p, currency) => (currency === base ? price(p) : convert(price(p), table()[currency], currency));

  async function doSync() {
    if (!rates || rates.base !== base || rates.next < Date.now()) {
      try { rates = await fetchRates(base, config.ratesSource); status.rates = { ok: true }; await write('rates', rates); }
      catch (e) { status.rates = { ok: false, error: e.message }; }
    }
    const on = active();
    const fresh = await Promise.all(on.map(async s => {
      try {
        const items = await fetchSupplier(s, root, table(), base);
        status[s.id] = { ok: true, at: new Date().toISOString(), count: items.length };
        return items;
      } catch (e) {
        // Keep the last good list: one supplier being down must not empty the shop.
        status[s.id] = { ...status[s.id], ok: false, failedAt: new Date().toISOString(), error: e.message };
        return products.filter(p => p.supplier === s.id);
      }
    }));
    products = fresh.flat();
    await write('products', products); await write('status', status);
    return status;
  }

  return {
    config,
    sync: () => (running ??= doSync().finally(() => { running = null; })),
    // What shoppers see. Never include cost, supplier or url here.
    catalogue(want = base) {
      const currency = Object.hasOwn(table(), want) ? want : base, codes = Object.keys(table()).sort();
      return { store: { name: config.storeName, currency, currencies: codes, topCurrencies: config.topCurrencies.filter(c => codes.includes(c)),
        sample: active().some(s => s.enabled === 'fallback'), email: config.contactEmail, acceptOrders: config.acceptOrders === true },
      products: products.map(p => ({ id: p.id, name: p.name, category: p.category, image: p.image, description: p.description, stock: p.stock, price: shown(p, currency) })) };
    },
    admin: () => ({ store: config.storeName, currency: config.currency, pricing, orders: [...orders].reverse(),
      waiting: config.suppliers.filter(s => s.enabled === true && s.keyEnv && !process.env[s.keyEnv]).map(s => `${s.name}: add ${s.keyEnv} to connect`),
      suppliers: [...active().map(s => ({ id: s.id, name: s.name, ...status[s.id] })),
        { name: 'Exchange rates', ...status.rates, at: rates && new Date(rates.at).toISOString(), count: Object.keys(table()).length }],
      products: products.map(p => ({ ...p, price: price(p), profit: profit(p.cost, price(p), pricing) })) }),
    async setPricing(x) { let p; try { p = checkPricing(x); } catch (e) { fail(400, e.message); } pricing = p; await write('pricing', p); },
    async order(body) {
      if (config.acceptOrders !== true) fail(403, 'The shop is not taking orders yet.');
      const c = {};
      for (const k of ['name', 'email', 'phone', 'address']) {
        c[k] = String(body?.customer?.[k] ?? '').trim().slice(0, 400);
        if (!c[k]) fail(400, `Please fill in your ${k}.`);
      }
      if (!/^\S+@\S+\.\S+$/.test(c.email)) fail(400, 'That email address does not look right.');
      if (!Array.isArray(body.items) || !body.items.length || body.items.length > 50) fail(400, 'Your basket is empty.');
      const currency = body.currency ?? base;
      if (!Object.hasOwn(table(), currency)) fail(409, `We cannot price in ${String(currency).slice(0, 3)} right now. Please pick another currency.`);
      if (new Set(body.items.map(i => i?.id)).size !== body.items.length) fail(400, 'An item is listed twice.');
      const items = body.items.map(i => {
        const p = products.find(x => x.id === i?.id);
        if (!p) fail(409, 'Something in your basket is no longer sold. We have refreshed it.');
        if (!Number.isInteger(i.qty) || i.qty < 1 || i.qty > 99) fail(400, 'Check the quantities in your basket.');
        if (p.stock !== null && i.qty > p.stock) fail(409, `${p.name}: only ${p.stock} left.`);
        if (i.price !== shown(p, currency)) fail(409, `The price of ${p.name} has changed. Please check your basket.`);
        return { id: p.id, name: p.name, qty: i.qty, price: i.price, basePrice: price(p), cost: p.cost, supplier: p.supplier, supplierSku: p.supplierSku, url: p.url };
      });
      const sum = f => +items.reduce((a, i) => a + f(i) * i.qty, 0).toFixed(2);
      const o = { id: randomBytes(4).toString('hex').toUpperCase(), at: new Date().toISOString(), status: 'awaiting payment', customer: c, items, currency, rate: table()[currency],
        total: sum(i => i.price), baseTotal: sum(i => i.basePrice), profit: sum(i => profit(i.cost, i.basePrice, pricing)) };
      orders.push(o);
      await write('orders', orders);
      return { id: o.id, total: o.total, currency };
    },
    async setStatus(id, s) {
      const o = orders.find(x => x.id === id);
      if (!o || !['awaiting payment', 'paid', 'ordered from supplier', 'sent', 'cancelled'].includes(s)) fail(400, 'Unknown order or status');
      o.status = s; await write('orders', orders);
    },
  };
}
