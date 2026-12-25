import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './lib/store.js';

const root = path.dirname(fileURLToPath(import.meta.url)), pub = path.join(root, 'public');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const hash = s => createHash('sha256').update(s).digest();

export async function createApp({ password, dataDir } = {}) {
  const store = await openStore(root, dataDir);
  const want = hash('admin:' + password);
  const isAdmin = req => {
    const h = req.headers.authorization ?? '';
    return h.startsWith('Basic ') && timingSafeEqual(hash(Buffer.from(h.slice(6), 'base64').toString()), want);
  };
  const json = async req => {
    // JSON only: other sites cannot send this type here without permission.
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw Object.assign(new Error('Send JSON'), { code: 415 });
    let s = ''; req.setEncoding('utf8');
    for await (const c of req) if ((s += c).length > 50000) throw Object.assign(new Error('Too large'), { code: 413 });
    try { return JSON.parse(s); } catch { throw Object.assign(new Error('Bad JSON'), { code: 400 }); }
  };
  const server = http.createServer(async (req, res) => {
    const send = (code, body, type = 'application/json', extra = {}) => {
      res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'cache-control': 'no-cache', ...extra });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      let url;
      // Decode once, before the admin check, so an encoded address cannot slip past it.
      try { url = path.posix.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { return send(400, { error: 'Bad address' }); }
      const at = `${req.method} ${url}`;
      if (/^\/(admin|api\/admin)/.test(url) && !isAdmin(req)) return send(401, 'Password needed', 'text/plain', { 'www-authenticate': 'Basic realm="Store admin"' });
      if (at === 'GET /api/products') return send(200, store.catalogue(new URL(req.url, 'http://x').searchParams.get('currency') ?? undefined));
      if (at === 'POST /api/orders') return send(201, await store.order(await json(req)));
      if (at === 'GET /api/admin') return send(200, store.admin());
      if (at === 'POST /api/admin/sync') { await json(req); await store.sync(); return send(200, store.admin()); }
      if (at === 'POST /api/admin/pricing') { await store.setPricing(await json(req)); return send(200, store.admin()); }
      if (at === 'POST /api/admin/status') { const b = await json(req); await store.setStatus(b.id, b.status); return send(200, store.admin()); }
      if (req.method !== 'GET') return send(404, { error: 'Not found' });
      const f = path.normalize(path.join(pub, url === '/' ? '/index.html' : url === '/admin' ? '/admin.html' : url));
      if (!f.startsWith(pub + path.sep)) return send(404, { error: 'Not found' });
      send(200, await readFile(f), types[path.extname(f)] ?? 'application/octet-stream');
    } catch (e) {
      if (['ENOENT', 'EISDIR'].includes(e.code)) return send(404, { error: 'Not found' });
      if (typeof e.code === 'number') return send(e.code, { error: e.message });
      console.error(e); send(500, { error: 'Something went wrong. Please try again.' });
    }
  });
  return { server, store };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const password = process.env.ADMIN_PASSWORD || randomBytes(6).toString('hex'), port = process.env.PORT || 3000;
  const { server, store } = await createApp({ password, dataDir: process.env.DATA_DIR });
  // Open within 25 seconds even if a supplier is slow; it carries on in the background.
  await Promise.race([store.sync().then(s => console.log('Suppliers:', JSON.stringify(s))), new Promise(r => setTimeout(r, 25000))]);
  setInterval(() => store.sync().catch(console.error), store.config.syncEveryHours * 36e5);
  server.listen(port, () => {
    console.log(`Shop:  http://localhost:${port}\nAdmin: http://localhost:${port}/admin  (user: admin)`);
    if (!process.env.ADMIN_PASSWORD) console.log(`Admin password for this run: ${password}  (set ADMIN_PASSWORD to choose your own)`);
  });
}
