export const $ = (s, r = document) => r.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = n => (n == null || Number.isNaN(Number(n)) ? '–' : Math.round(Number(n)).toLocaleString('en-HK'));
export const f1 = n => (n == null ? '–' : (Math.round(n * 10) / 10).toString());
export const sc1 = n => (n == null ? '–' : Number(n).toFixed(1));
export const pct = n => `${Math.round(n * 100)}%`;
export const pfmt = p => (p == null ? '–' : p < 0.001 ? 'p < 0.001' : `p = ${p < 0.01 ? p.toFixed(3) : p.toFixed(2)}`);
export const safeUrl = u => (/^https?:\/\//i.test(u || '') ? u : null);
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const hhmm = iso => new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(11, 16);
export const LINE = ['var(--l1)', 'var(--l2)', 'var(--l3)'];             // one colour per ranked area, everywhere
export const CRIT = { A: ['Rent', '#2563eb'], C: ['Commute', '#0d9488'], S: ['Listings', '#8b5cf6'], V: ['Vibe', '#d97706'], Q: ['Quality', '#16a34a'], G: ['Groceries', '#db2777'] };
