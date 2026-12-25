import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fetchCj } from './cj.js';

const text = v => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const dig = (o, p) => (p ? p.split('.').reduce((a, k) => a?.[k], o) : o);
const webUrl = v => (/^https?:\/\//i.test(v ?? '') ? String(v) : '');
const image = v => (/^(https:\/\/|img\/)/i.test(v ?? '') ? String(v) : '');

async function load(source, root) {
  if (!/^https?:/.test(source)) return readFile(path.join(root, source), 'utf8');
  const r = await fetch(source, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json,text/csv' } });
  if (!r.ok) throw new Error(`supplier answered HTTP ${r.status}`);
  return r.text();
}

export function parseCsv(s) {
  const rows = [[]]; let cell = '', q = false;
  s = s.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  const [head, ...body] = rows.filter(r => r.some(Boolean));
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

async function shopify(s, root) {
  const out = [], base = s.source.replace(/\/$/, '');
  for (let page = 1; page <= 20; page++) {
    const { products = [] } = JSON.parse(await load(`${base}/products.json?limit=250&page=${page}`, root));
    for (const p of products) {
      const v = p.variants?.find(x => x.available !== false) ?? p.variants?.[0];
      if (!v) continue;
      out.push({ id: v.id, name: v.title && v.title !== 'Default Title' ? `${p.title}, ${v.title}` : p.title, cost: v.price,
        category: p.product_type, stock: v.available === false ? 0 : null, image: p.images?.[0]?.src, url: `${base}/products/${p.handle}`, description: p.body_html });
    }
    if (products.length < 250) break;
  }
  return out;
}

// rates: how much of each currency one unit of the store's currency buys.
export async function fetchSupplier(s, root, rates = {}, base = 'USD') {
  const from = s.currency ?? base, rate = from === base ? 1 : 1 / rates[from];
  if (!Number.isFinite(rate)) throw new Error(`no exchange rate for ${from} right now`);
  let raw;
  if (s.type === 'cj') raw = await fetchCj(s);
  else if (s.type === 'shopify') raw = await shopify(s, root);
  else {
    const body = await load(s.source, root);
    const rows = s.type === 'csv' ? parseCsv(body) : dig(JSON.parse(body), s.list);
    if (!Array.isArray(rows)) throw new Error('no product list found; check "list" in config.json');
    raw = rows.map(r => Object.fromEntries(Object.entries(s.map).map(([k, p]) => [k, dig(r, p)])));
  }
  const items = raw.map(r => {
    const cost = Number(r.cost) * rate, stock = Number(r.stock);
    return { id: `${s.id}-${r.id}`, supplier: s.id, supplierSku: String(r.sku ?? r.id ?? ''), name: text(r.name).slice(0, 140), cost: +cost.toFixed(2),
      category: text(r.category).slice(0, 40).replace(/^./, c => c.toUpperCase()) || 'Other',
      // null means the supplier does not say how many are left
      stock: r.stock == null || r.stock === '' || !Number.isFinite(stock) ? null : Math.max(0, Math.floor(stock)),
      image: image(r.image), url: webUrl(r.url), description: text(r.description).slice(0, 600) };
  }).filter(p => p.supplierSku && p.name && p.cost > 0);
  if (!items.length) throw new Error('no usable products returned');
  return [...new Map(items.map(p => [p.id, p])).values()];
}
