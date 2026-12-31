// Small XML reader: elements, attributes, text, CDATA and entities. Enough for schedule and spreadsheet files.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unesc = s => s.replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export class Node {
  constructor(name, attrs) { this.name = name; this.attrs = attrs; this.kids = []; this.text = ''; }
  all(n) { return this.kids.filter(k => k.name === n); }
  one(n) { return this.kids.find(k => k.name === n); }
  get(n) { return this.one(n)?.text.trim() ?? ''; }
  deep(n, out = []) { for (const k of this.kids) { if (k.name === n) out.push(k); k.deep(n, out); } return out; }
}
export function parseXML(src) {
  const root = new Node('#doc', {}), st = [root]; let i = 0; src = src.replace(/^\uFEFF/, '');
  while (i < src.length) {
    const lt = src.indexOf('<', i), top = st[st.length - 1];
    if (lt < 0) break; if (lt > i) top.text += unesc(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { i = src.indexOf('-->', lt) + 3; if (i < 3) throw new Error('XML comment is not closed.'); continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt); if (e < 0) throw new Error('XML CDATA is not closed.'); top.text += src.slice(lt + 9, e); i = e + 3; continue; }
    let gt = lt + 1, q = null; for (; gt < src.length; gt++) { const c = src[gt]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; }
    if (gt >= src.length) throw new Error('XML ends inside a tag. The file may be incomplete.');
    const tag = src.slice(lt + 1, gt); i = gt + 1; if (tag[0] === '?' || tag[0] === '!') continue;
    if (tag[0] === '/') { const n = tag.slice(1).trim().replace(/^.*:/, ''); if (st.length < 2 || top.name !== n) throw new Error(`XML tag </${n}> does not match <${top.name}>.`); st.pop(); continue; }
    const m = tag.match(/^([^\s/]+)([\s\S]*?)(\/?)$/), at = {}; for (const a of m[2].matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) at[a[1].replace(/^.*:/, '')] = unesc(a[3] ?? a[4]);
    const n = new Node(m[1].replace(/^.*:/, ''), at); top.kids.push(n); if (!m[3]) st.push(n);
  }
  if (st.length > 1) throw new Error(`XML tag <${st[st.length - 1].name}> is not closed. The file may be incomplete.`);
  return root;
}
