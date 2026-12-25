// Writes preview/: the shop front with a fixed product list and no server.
import { cp, writeFile, rm, mkdtemp } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path';
import { openStore } from './lib/store.js';
const s = await openStore(process.cwd(), await mkdtemp(path.join(os.tmpdir(), 'preview-')));
await s.sync();
await rm('preview', { recursive: true, force: true });
await cp('public', 'preview', { recursive: true }); await rm('preview/admin.html');
await writeFile('preview/config.js', 'window.STORE_PREVIEW = true;\n');
await writeFile('preview/products.json', JSON.stringify({ ...s.catalogue(), store: { ...s.catalogue().store, currencies: [], topCurrencies: [] } }, null, 1));
