// CJ Dropshipping, https://developers.cjdropshipping.com/en/api/api2/api/product.html
// Needs an API key in the environment variable named by "keyEnv". Free accounts get 1 request a second.
let token; // { key, value, expires }
const wait = ms => new Promise(r => setTimeout(r, ms));

export async function fetchCj(s, gap = 1200) {
  const api = s.source ?? 'https://developers.cjdropshipping.com/api2.0/v1', key = process.env[s.keyEnv];
  const call = async (path, init) => {
    const r = await fetch(api + path, { ...init, signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => null);
    if (d?.code !== 200 || !d.data) { token = null; throw new Error(`CJ said: ${d?.message ?? 'HTTP ' + r.status}`); }
    return d.data;
  };
  if (!token || token.key !== key || token.expires < Date.now() + 864e5) {
    const t = await call('/authentication/getAccessToken', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey: key }) });
    token = { key, value: t.accessToken, expires: Date.parse(t.accessTokenExpiryDate) || Date.now() + 2 * 864e5 };
  }
  const access = token.value, out = [];
  for (const q of s.searches) {
    await wait(gap);
    const query = new URLSearchParams({ keyWord: q.keyword, page: 1, size: q.count ?? 20, orderBy: 1, startWarehouseInventory: 10, features: 'enable_description' });
    const d = await call('/product/listV2?' + query, { headers: { 'CJ-Access-Token': access } });
    for (const p of (d.content ?? []).flatMap(c => c.productList ?? [])) {
      out.push({ id: p.id, sku: p.sku, name: p.nameEn, category: q.category, stock: p.warehouseInventoryNum, image: p.bigImage, description: p.description,
        // Prices can be a range across sizes and colours. Use the highest, so no choice loses money.
        cost: Math.max(...(String(p.sellPrice ?? '').match(/\d+(\.\d+)?/g) ?? [0]).map(Number)) });
    }
  }
  return out;
}
