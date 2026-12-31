// Time zones and working calendars. Every instant in the project is epoch milliseconds (UTC);
// calendars are written in the project's local wall-clock time and materialised to UTC intervals.
export const MIN = 60e3, HOUR = 3600e3, DAY = 864e5;
export const NEVER = Infinity; // an unresolved date

const fmtCache = new Map();
function partsFmt(tz) {
  let f = fmtCache.get(tz);
  if (!f) fmtCache.set(tz, f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  return f;
}
const offCache = new Map();
export function tzOffset(ts, tz) { // ms to add to UTC to get local wall time
  const key = tz + '|' + Math.floor(ts / 900e3);
  let v = offCache.get(key);
  if (v === undefined) {
    const p = {}; const q = Math.floor(ts / 1000) * 1000;
    for (const x of partsFmt(tz).formatToParts(q)) p[x.type] = +x.value;
    v = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - q;
    if (offCache.size > 2e5) offCache.clear();
    offCache.set(key, v);
  }
  return v;
}
export function fromLocal(wall, tz) { // wall: ms as if the local time were UTC
  let t = wall - tzOffset(wall, tz);
  return wall - tzOffset(t, tz);
}
/** Parse 'YYYY-MM-DD[THH:MM[:SS]]' as local project time; strings carrying Z or an offset are absolute. */
export function parseLocal(s, tz) {
  if (s == null || s === '') return null;
  if (typeof s === 'number') return s;
  s = String(s).trim();
  if (/(Z|[+-]\d\d:?\d\d)$/.test(s) && s.length > 12) { const v = Date.parse(s); return isNaN(v) ? null : v; }
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const w = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  const d = new Date(w);
  if (d.getUTCMonth() !== m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return fromLocal(w, tz);
}
export function local(ts, tz) { return new Date(ts + tzOffset(ts, tz)); } // read with getUTC*
export function dayKey(ts, tz) { return local(ts, tz).toISOString().slice(0, 10); }
export function isoLocal(ts, tz) { return isFinite(ts) && ts != null ? local(ts, tz).toISOString().slice(0, 16) : ''; }
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmt(ts, tz, how = 'full') {
  if (ts == null) return '–';
  if (!isFinite(ts)) return 'Unresolved';
  const d = local(ts, tz), p = n => String(n).padStart(2, '0');
  const day = `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MO[d.getUTCMonth()]}`, time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  if (how === 'day') return `${day} ${d.getUTCFullYear()}`;
  if (how === 'short') return `${d.getUTCDate()} ${MO[d.getUTCMonth()]} ${time}`;
  if (how === 'time') return time;
  return `${day} ${d.getUTCFullYear()}, ${time}`;
}
export const fmtDur = ms => {
  if (ms == null) return '–'; if (!isFinite(ms)) return 'Unresolved';
  const s = ms < 0 ? '−' : '', h = Math.abs(ms) / HOUR;
  const n = x => String(Math.round(x * 100) / 100);
  return h < 8 || h % 8 && h < 24 ? `${s}${n(h)} h` : `${s}${n(h / 8)} d`;
};

export const WEEK = (days, ints = [[480, 720], [780, 1020]]) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, days.includes(d) ? ints : []]));
export const ELAPSED = { id: '24H', name: 'Elapsed time (24 h)', week: WEEK([0, 1, 2, 3, 4, 5, 6], [[0, 1440]]), exceptions: {} };

/** A calendar materialised over a growing range, with a prefix sum of working time for O(log n) queries. */
export class Calendar {
  constructor(def, tz) {
    this.def = def; this.tz = tz; this.id = def.id;
    this.always = [0, 1, 2, 3, 4, 5, 6].every(d => { const w = def.week[d] || []; return w.length === 1 && w[0][0] === 0 && w[0][1] === 1440; }) && !Object.keys(def.exceptions || {}).length;
    this.empty = [0, 1, 2, 3, 4, 5, 6].every(d => !(def.week[d] || []).length) && !Object.values(def.exceptions || {}).some(x => x.hours?.length);
    this.S = []; this.E = []; this.P = [0]; this.lo = null; this.hi = null;
  }
  intervalsOn(key) { const x = this.def.exceptions?.[key]; return x ? x.hours || [] : this.def.week[new Date(key + 'T00:00Z').getUTCDay()] || []; }
  exception(ts) { return this.def.exceptions?.[dayKey(ts, this.tz)] || null; }
  #ensure(a, b) {
    if (this.lo !== null && a >= this.lo && b <= this.hi) return;
    const from = Math.floor(Math.min(a, this.lo ?? a) / DAY) - 60, to = Math.floor(Math.max(b, this.hi ?? b) / DAY) + 200;
    if (to - from > 80000) throw new Error('Date range is too wide for calendar ' + this.id);
    const S = [], E = [], P = [0];
    for (let d = from; d <= to; d++) {
      const wall = d * DAY, key = new Date(wall).toISOString().slice(0, 10);
      for (const [x, y] of this.intervalsOn(key)) {
        const s = fromLocal(wall + x * MIN, this.tz), e = fromLocal(wall + y * MIN, this.tz);
        if (e <= s) continue;
        if (E.length && E[E.length - 1] === s) { P[P.length - 1] += e - s; E[E.length - 1] = e; }
        else { S.push(s); E.push(e); P.push(P[P.length - 1] + e - s); }
      }
    }
    Object.assign(this, { S, E, P, lo: (from + 1) * DAY, hi: (to - 1) * DAY });
  }
  #idx(t) { // last interval with S <= t
    let a = 0, b = this.S.length - 1, r = -1;
    while (a <= b) { const m = (a + b) >> 1; if (this.S[m] <= t) { r = m; a = m + 1; } else b = m - 1; }
    return r;
  }
  #pos(t) { const i = this.#idx(t); return i < 0 ? 0 : this.P[i] + Math.min(t, this.E[i]) - this.S[i]; }
  /** Earliest instant >= t at which work can begin. */
  next(t) {
    if (this.always || this.empty || !isFinite(t)) return t;
    this.#ensure(t, t + 60 * DAY);
    for (let k = 0; ; k++) {
      const i = this.#idx(t);
      if (i >= 0 && t < this.E[i]) return t;
      if (i + 1 < this.S.length) return this.S[i + 1];
      if (k > 6) return NEVER; this.#ensure(t, this.hi + 400 * DAY);
    }
  }
  /** Latest instant <= t at which work can end. */
  prev(t) {
    if (this.always || this.empty || !isFinite(t)) return t;
    this.#ensure(t - 60 * DAY, t);
    let i = this.#idx(t); if (i >= 0 && t === this.S[i]) i--;
    return i < 0 ? t : Math.min(t, this.E[i]);
  }
  /** Add (or with a negative value subtract) working time. Finishes land on the end of an interval, not the next start. */
  add(t, ms) {
    if (!isFinite(t)) return t;
    if (this.always || this.empty) return t + ms;
    if (ms === 0) return t;
    let span = Math.abs(ms) * 6 + 30 * DAY;
    for (let k = 0; k < 8; k++, span *= 2) {
      this.#ensure(Math.min(t, ms < 0 ? t - span : t), Math.max(t, ms > 0 ? t + span : t));
      const target = this.#pos(t) + ms, P = this.P, n = this.S.length;
      if (target > P[n] || target < 0 || (ms < 0 && target === 0)) continue;
      let a = 0, b = n; // smallest i with P[i] >= target (forward) / largest with P[i] <= target (backward)
      if (ms > 0) { while (a < b) { const m = (a + b) >> 1; if (P[m] >= target) b = m; else a = m + 1; } return this.E[a - 1] - (P[a] - target); }
      while (a < b) { const m = (a + b + 1) >> 1; if (P[m] <= target) a = m; else b = m - 1; }
      return this.S[a] + (target - P[a]);
    }
    return NEVER;
  }
  work(a, b) { // working ms between a and b, signed
    if (!isFinite(a) || !isFinite(b)) return b === a ? 0 : b > a ? NEVER : -NEVER;
    if (this.always || this.empty) return b - a;
    this.#ensure(Math.min(a, b), Math.max(a, b));
    return this.#pos(b) - this.#pos(a);
  }
  isWork(t) { if (this.always) return true; if (this.empty) return false; this.#ensure(t, t); const i = this.#idx(t); return i >= 0 && t < this.E[i]; }
  /** Non-working gaps inside [a,b]. */
  gaps(a, b) {
    if (this.always || this.empty) return [];
    this.#ensure(a, b); const out = []; let i = Math.max(0, this.#idx(a)), c = a;
    if (this.S[i] > c) { out.push([c, Math.min(b, this.S[i])]); }
    for (; i < this.S.length && this.E[i] < b; i++) if (this.E[i] >= a) out.push([Math.max(a, this.E[i]), Math.min(b, this.S[i + 1] ?? b)]);
    return out.filter(g => g[1] > g[0]);
  }
}
/** Lookup of calendars by id, always including the elapsed-time calendar. */
export function calendars(defs, tz) {
  const m = new Map();
  for (const d of [ELAPSED, ...defs]) m.set(d.id, new Calendar(d, tz));
  const first = defs[0] ? m.get(defs[0].id) : m.get('24H');
  return { get: id => m.get(id) || first, has: id => m.has(id), all: m };
}
