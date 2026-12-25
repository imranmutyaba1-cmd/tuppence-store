// Daily exchange rates from ExchangeRate-API. Its terms ask for the credit link shown in the
// shop footer and do not allow passing the rates on, so prices are converted here, on the server.
const MAX_AGE = 4 * 864e5; // older than this, sell in the store's own currency only
const UNUSED = new Set(['CLF', 'CNH', 'XDR', 'SLL', 'ZWL']); // accounting units and withdrawn currencies

export async function fetchRates(base, source = 'https://open.er-api.com/v6/latest/') {
  const r = await fetch(source + base, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`exchange rates answered HTTP ${r.status}`);
  const d = await r.json();
  if (d.result !== 'success' || d.base_code !== base) throw new Error('exchange rates were not usable');
  const rates = Object.fromEntries(Object.entries(d.rates).filter(([c, v]) => /^[A-Z]{3}$/.test(c) && !UNUSED.has(c) && Number.isFinite(v) && v > 0));
  return { base, at: d.time_last_update_unix * 1000, next: d.time_next_update_unix * 1000, rates };
}
export const usable = (r, base, now = Date.now()) => (r?.base === base && now - r.at < MAX_AGE ? r.rates : {});

// Rounds UP to a tidy amount, so changing currency never eats the profit.
export function convert(amount, rate, currency) {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
  const step = Math.max(rate >= 1000 ? 100 : rate >= 100 ? 10 : rate >= 20 ? 1 : 0.01, 10 ** -digits);
  return +(Math.ceil(+((amount * rate) / step).toFixed(6)) * step).toFixed(2);
}
