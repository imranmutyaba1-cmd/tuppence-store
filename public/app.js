{
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const tints = ['#ffd0e5', '#cfe0ff', '#ffe08a', '#c4efe6', '#ffc9b5', '#dccdff'];
const keep = (box, k, v) => { try { return v === undefined ? JSON.parse(box().getItem(k)) : box().setItem(k, JSON.stringify(v)); } catch { return null; } };
const local = () => localStorage, session = () => sessionStorage;
const fields = ['name', 'email', 'phone', 'address'];
let products = [], store = { currency: 'USD' }, cat = 'All', busy = false;
const saved = keep(local, 'basket');
let cart = Array.isArray(saved) ? saved.filter(l => l && typeof l.id === 'string' && Number.isInteger(l.qty) && l.qty > 0) : [];

const money = n => new Intl.NumberFormat(undefined, { style: 'currency', currency: store.currency }).format(n);
const get = id => products.find(p => p.id === id);
const max = p => Math.min(p.stock ?? 99, 99);
const pic = (p, tag = 'button') => { const drawn = p.image.startsWith('img/');
  return `<${tag} class="pic ${drawn ? '' : 'photo'}" style="--c:${tints[products.indexOf(p) % tints.length]}" ${tag === 'button' ? `data-item="${esc(p.id)}" aria-label="See ${esc(p.name)}"` : ''}>${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : ''}</${tag}>`; };
const addBtn = p => `<button class="dark" data-add="${esc(p.id)}" ${max(p) ? '' : 'disabled'} aria-label="${max(p) ? 'Add' : 'Sold out:'} ${esc(p.name)}">${max(p) ? 'Add' : 'Sold out'}</button>`;
const low = p => (p.stock > 0 && p.stock < 10 ? `<p class="low">Only ${p.stock} left</p>` : '');

function grid() {
  const q = $('q').value.trim().toLowerCase(), s = $('sort').value;
  const list = products.filter(p => (cat === 'All' || p.category === cat) && (p.name + ' ' + p.description).toLowerCase().includes(q));
  if (s) list.sort((a, b) => (s === 'up' ? a.price - b.price : b.price - a.price));
  $('grid').innerHTML = list.map(p => `<article>${pic(p)}<h3>${esc(p.name)}</h3>${low(p)}<div class="row"><span class="price">${money(p.price)}</span>${addBtn(p)}</div></article>`).join('')
    || '<p>Nothing matches. Try another word or category.</p>';
}
function cats() {
  $('cats').innerHTML = ['All', ...new Set(products.map(p => p.category))].map(c => `<button data-cat="${esc(c)}" aria-pressed="${c === cat}">${esc(c)}</button>`).join('');
}
function basket() {
  cart = cart.filter(l => get(l.id) && max(get(l.id))).map(l => ({ id: l.id, qty: Math.min(l.qty, max(get(l.id))) }));
  keep(local, 'basket', cart);
  $('count').textContent = cart.reduce((a, l) => a + l.qty, 0);
  $('buy').hidden = !cart.length;
  $('lines').innerHTML = cart.map(l => { const p = get(l.id);
    return `<div class="line">${pic(p, 'div')}<div><h3>${esc(p.name)}</h3><div class="qty"><button data-q="-1" data-id="${esc(p.id)}" aria-label="One fewer ${esc(p.name)}">−</button><span>${l.qty}</span><button data-q="1" data-id="${esc(p.id)}" ${l.qty >= max(p) ? 'disabled' : ''} aria-label="One more ${esc(p.name)}">+</button></div></div><b>${money(p.price * l.qty)}</b></div>`; }).join('')
    + (cart.length ? `<div class="total"><span>Total before delivery</span><span class="price">${money(cart.reduce((a, l) => a + get(l.id).price * l.qty, 0))}</span></div>` : $('done').hidden ? '<p>Nothing in here yet.</p>' : '');
}
function currencies() {
  const names = new Intl.DisplayNames(undefined, { type: 'currency' });
  const opts = (label, list) => `<optgroup label="${label}">${list.map(c => `<option value="${esc(c)}">${esc(c)} · ${esc(names.of(c))}</option>`).join('')}</optgroup>`;
  const top = store.topCurrencies, rest = store.currencies.filter(c => !top.includes(c));
  $('currency').innerHTML = opts('Popular', top) + opts('All currencies', rest);
  $('currency').value = store.currency;
  $('code').textContent = store.currency + ' ▾';
  $('cur').hidden = $('rates').hidden = store.currencies.length < 2;
}
let latest = 0;
async function load(want = keep(local, 'currency')) {
  const mine = ++latest;
  const r = await fetch(window.STORE_PREVIEW ? 'products.json' : '/api/products' + (want ? '?currency=' + encodeURIComponent(want) : ''));
  if (!r.ok) throw new Error('load failed');
  const d = await r.json();
  if (mine !== latest) return; // a newer choice is already on its way
  ({ products, store } = d);
  currencies(); $('sample').hidden = !store.sample;
  $('note').hidden = store.acceptOrders && !window.STORE_PREVIEW;
  document.querySelectorAll('.logo').forEach(e => { e.textContent = store.name; });
  document.title = store.name + ' shop';
  if (store.email) $('mail').innerHTML = `Questions? <a href="mailto:${esc(store.email)}">${esc(store.email)}</a>`;
  if (cat !== 'All' && !products.some(p => p.category === cat)) cat = 'All';
  // One from each category first, so the shelf shows the range.
  const pics = products.filter(p => p.image), firsts = pics.filter((p, i) => pics.findIndex(x => x.category === p.category) === i);
  $('shelf').innerHTML = [...new Set(store.sample ? pics : [...firsts, ...pics])].slice(0, 6).map(p => `<button class="${p.image.startsWith('img/') ? '' : 'shot'}" data-item="${esc(p.id)}" aria-label="See ${esc(p.name)}"><img src="${esc(p.image)}" alt=""></button>`).join('');
  cats(); grid(); basket();
}

document.addEventListener('click', e => {
  if (e.target.tagName === 'DIALOG') {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
    return;
  }
  const b = e.target.closest('button'), d = b?.dataset;
  if (!d) return;
  if ('close' in d) b.closest('dialog').close();
  if (d.cat) { cat = d.cat; cats(); grid(); [...$('cats').children].find(x => x.dataset.cat === cat)?.focus(); }
  if (d.item) {
    const p = get(d.item);
    $('item').innerHTML = `${pic(p, 'div')}<div class="info"><h2>${esc(p.name)}</h2><span class="price">${money(p.price)}</span>${low(p)}<p>${esc(p.description)}</p><div>${addBtn(p)}<button data-close>Close</button></div></div>`;
    $('item').showModal();
  }
  if (d.add) {
    const l = cart.find(x => x.id === d.add);
    if (l) l.qty++; else cart.push({ id: d.add, qty: 1 });
    $('done').hidden = true; $('err').textContent = ''; basket(); $('item').close(); if (!$('cart').open) $('cart').showModal();
  }
  if (d.q && !busy) {
    const l = cart.find(x => x.id === d.id); l.qty += +d.q;
    if (!l.qty) cart = cart.filter(x => x !== l);
    basket(); [...$('lines').querySelectorAll('button')].find(x => x.dataset.id === d.id && x.dataset.q === d.q && !x.disabled)?.focus();
  }
  if (b.id === 'open') { $('done').hidden = true; basket(); $('cart').showModal(); }
});
$('currency').onchange = async e => {
  const c = e.target.value;
  try { await load(c); keep(local, 'currency', c); } catch { e.target.value = store.currency; }
};
$('q').oninput = $('sort').onchange = grid;

const draft = keep(session, 'draft') || {};
fields.forEach(f => { $(f).value = draft[f] || ''; });
$('buy').oninput = () => keep(session, 'draft', Object.fromEntries(fields.map(f => [f, $(f).value])));
$('buy').onsubmit = async e => {
  e.preventDefault(); if (busy) return;
  if (window.STORE_PREVIEW || !store.acceptOrders) { $('err').textContent = 'The shop is not open yet, so the order was not sent.'; return; }
  busy = true; const go = $('buy').querySelector('.go'); go.disabled = true; $('err').textContent = '';
  try {
    const r = await fetch('/api/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ currency: store.currency,
      customer: Object.fromEntries(fields.map(f => [f, $(f).value])), items: cart.map(l => ({ ...l, price: get(l.id).price })) }) });
    const o = await r.json();
    if (!r.ok) { if (r.status === 409) await load(); throw new Error(o.error); }
    cart = []; $('buy').reset(); keep(session, 'draft', {});
    $('done').innerHTML = `<h2>Order ${esc(o.id)} received</h2><p>Total ${money(o.total)} before delivery. We will contact you to arrange payment and delivery.</p>`;
    $('done').hidden = false; basket(); $('done').focus();
    load().catch(() => {});
  } catch (x) { $('err').textContent = x instanceof TypeError ? 'We could not reach the shop. Your order was not confirmed; please try again.' : x.message; }
  busy = false; go.disabled = false;
};
load().catch(() => { $('grid').innerHTML = '<p>The products could not be loaded. Please refresh the page.</p>'; });
}
