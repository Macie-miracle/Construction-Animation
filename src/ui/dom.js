// Tiny templating with escaping by default.
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const E = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => E[c]);
const put = v => v == null || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(put).join('') : esc(v);
export const html = (s, ...v) => new Raw(s.reduce((o, x, i) => o + x + (i < v.length ? put(v[i]) : ''), ''));
export const raw = s => new Raw(s);
export const $ = (q, e = document) => e.querySelector(q);
export const $$ = (q, e = document) => [...e.querySelectorAll(q)];
export const set = (e, h) => { e.innerHTML = String(h instanceof Raw ? h : esc(h)); };
export const opt = (l, cur) => l.map(([v, t]) => html`<option value="${v}" ${v === cur ? raw('selected') : ''}>${t}</option>`);
let tm; export function toast(msg, bad) { let e = $('#toast'); e.textContent = msg; e.className = 'on' + (bad ? ' bad' : ''); clearTimeout(tm); tm = setTimeout(() => { e.className = ''; }, bad ? 7000 : 3500); }
export function dialog(title, body, cls = '') { const d = $('#dlg'); d.className = cls; set(d, html`<form method="dialog"><h2>${title}</h2><button class="x" value="x" aria-label="Close">✕</button></form><div class="dbody">${body}</div>`); if (!d.open) d.showModal(); return d; }
export const closeDialog = () => { const d = $('#dlg'); if (d.open) d.close(); };
