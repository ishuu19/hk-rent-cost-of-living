// Small, dependency-free statistics for the "evidence" part of the website. All random draws use a seeded generator, so a
// given input always gives the same numbers.
export function rng(seed = 20261122) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const sortNum = v => [...v].sort((a, b) => a - b);
export const quantile = (sorted, q) => {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
export const median = v => quantile(sortNum(v), 0.5);

/** Bootstrap 95% confidence interval for the median. */
export function bootstrapMedianCI(values, { B = 1000, seed = 1 } = {}) {
  if (values.length < 2) return null;
  const r = rng(seed), n = values.length, meds = [];
  for (let b = 0; b < B; b++) { const s = new Array(n); for (let i = 0; i < n; i++) s[i] = values[Math.floor(r() * n)]; meds.push(median(s)); }
  meds.sort((a, b) => a - b);
  return { median: median(values), lo: quantile(meds, 0.025), hi: quantile(meds, 0.975), n };
}

/** Error function (Abramowitz-Stegun 7.1.26) -> standard normal CDF. */
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
export const normCdf = z => 0.5 * (1 + erf(z / Math.SQRT2));

/** Mann-Whitney U test (two-sided, normal approximation with tie correction). effect = rank-biserial correlation (-1..1; positive: x tends to be larger). */
export function mannWhitney(x, y) {
  const n1 = x.length, n2 = y.length;
  if (n1 < 3 || n2 < 3) return null;
  const all = [...x.map(v => [v, 0]), ...y.map(v => [v, 1])].sort((a, b) => a[0] - b[0]);
  const ranks = new Array(all.length); let tieTerm = 0;
  for (let i = 0; i < all.length;) { let j = i; while (j + 1 < all.length && all[j + 1][0] === all[i][0]) j++; const r = (i + j) / 2 + 1; for (let k = i; k <= j; k++) ranks[k] = r; const t = j - i + 1; tieTerm += t ** 3 - t; i = j + 1; }
  let r1 = 0; all.forEach((a, i) => { if (a[1] === 0) r1 += ranks[i]; });
  const U1 = r1 - n1 * (n1 + 1) / 2, N = n1 + n2;
  const mu = n1 * n2 / 2, sd = Math.sqrt(n1 * n2 / 12 * ((N + 1) - tieTerm / (N * (N - 1))));
  const z = sd ? (U1 - mu) / sd : 0;
  return { U: U1, z, p: Math.min(1, 2 * (1 - normCdf(Math.abs(z)))), effect: 2 * U1 / (n1 * n2) - 1, n1, n2 };
}

/** Wilson 95% interval for a proportion. */
export function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return { p, lo: (c - m) / d, hi: (c + m) / d, k, n };
}

/** Two-proportion z test (two-sided). */
export function twoProportion(k1, n1, k2, n2) {
  if (!n1 || !n2) return null;
  const p = (k1 + k2) / (n1 + n2), se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  const z = se ? (k1 / n1 - k2 / n2) / se : 0;
  return { z, p: Math.min(1, 2 * (1 - normCdf(Math.abs(z)))) };
}

/**
 * How stable is the ranking? Re-score every district 2,000 times with randomly perturbed criteria weights (each weight multiplied
 * by exp(sigma x N(0,1)), then renormalised) and count how often each district ranks first / in the top 3.
 * Also: leave-one-criterion-out winners.
 */
export function rankStability(ranking, weights, { draws = 2000, sigma = 0.5, seed = 7 } = {}) {
  const keys = Object.keys(weights), r = rng(seed);
  const score = (c, w) => keys.reduce((s, k) => s + w[k] * (c[k] ?? 0.5), 0);
  const first = new Map(ranking.map(a => [a.district, 0])), top3 = new Map(first), rankSum = new Map(first);
  for (let d = 0; d < draws; d++) {
    const w = {}; let tot = 0;
    for (const k of keys) { w[k] = weights[k] * Math.exp(sigma * normal(r)); tot += w[k]; }
    for (const k of keys) w[k] /= tot;
    const order = ranking.map(a => ({ d: a.district, s: score(a.components, w) })).sort((a, b) => b.s - a.s);
    order.forEach((o, i) => { rankSum.set(o.d, rankSum.get(o.d) + i + 1); if (i === 0) first.set(o.d, first.get(o.d) + 1); if (i < 3) top3.set(o.d, top3.get(o.d) + 1); });
  }
  const rows = ranking.map(a => ({ district: a.district, pFirst: first.get(a.district) / draws, pTop3: top3.get(a.district) / draws, meanRank: rankSum.get(a.district) / draws }))
    .sort((a, b) => b.pTop3 - a.pTop3 || b.pFirst - a.pFirst);
  const leaveOut = keys.map(drop => {
    const w = Object.fromEntries(keys.filter(k => k !== drop).map(k => [k, weights[k]])); const tot = Object.values(w).reduce((a, b) => a + b, 0);
    const order = ranking.map(a => ({ d: a.district, s: keys.filter(k => k !== drop).reduce((s, k) => s + w[k] / tot * (a.components[k] ?? 0.5), 0) })).sort((a, b) => b.s - a.s);
    return { dropped: drop, top3: order.slice(0, 3).map(o => o.d) };
  });
  return { draws, sigma, rows, leaveOut };
}
