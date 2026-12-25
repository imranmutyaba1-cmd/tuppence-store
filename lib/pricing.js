// Selling price: cost + markup (or the minimum profit if larger), raised to cover
// the payment fee, then rounded UP so rounding never eats the profit.
export function sellingPrice(cost, p) {
  const target = Math.max(cost * (1 + p.markupPercent / 100), cost + p.minProfit);
  const gross = target / (1 - p.paymentFeePercent / 100);
  const step = p.roundTo || 0.01;
  return +(Math.ceil(+(gross / step).toFixed(6)) * step).toFixed(2);
}
export const profit = (cost, price, p) => +(price - price * p.paymentFeePercent / 100 - cost).toFixed(2);

export function checkPricing(x) {
  const p = {};
  for (const [k, lo, hi] of [['markupPercent', 0, 500], ['minProfit', 0, 1e9], ['paymentFeePercent', 0, 50], ['roundTo', 0.01, 1e6]]) {
    const n = x?.[k];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < lo || n > hi) throw new Error(`${k} must be a number from ${lo} to ${hi}`);
    p[k] = n;
  }
  return p;
}
