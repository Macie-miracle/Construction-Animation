// Critical-path schedule engine. No knowledge of the 3D scene or the interface.
import { calendars, HOUR, NEVER } from './time.js';

export const LINK_TYPES = ['FS', 'SS', 'FF', 'SF'];
/** 'A10', 'A10:SS', 'A10:FF+8', 'A10-4' (lag in hours) -> link object */
export function link(s) {
  if (typeof s === 'object') return s;
  const m = s.match(/^(.*?)(?::(FS|SS|FF|SF))?(?:([+-][\d.]+)(h24)?)?$/);
  return { p: m[1], t: m[2] || 'FS', lag: +(m[3] || 0), ...(m[4] ? { lagCal: '24H' } : {}) };
}

/** Structural checks run before any import or edit is committed. */
export function validate(acts, calDefs, opts = {}) {
  const issues = [], add = (sev, code, act, msg) => issues.push({ sev, code, act, msg });
  const seen = new Map(), ids = new Set(acts.map(a => a.id)), cals = new Set(['24H', ...calDefs.map(c => c.id)]);
  acts.forEach(a => {
    if (!a.id) add('error', 'missing-id', '', `“${a.name || 'Unnamed row'}” has no activity ID.`);
    if (seen.has(a.id)) add('error', 'duplicate-id', a.id, `Activity ID ${a.id} is used more than once (“${seen.get(a.id)}” and “${a.name}”).`);
    else seen.set(a.id, a.name);
    if (a.cal && !cals.has(a.cal)) add('warning', 'unknown-calendar', a.id, `Calendar “${a.cal}” is not defined. The project calendar will be used.`);
    if (a.s != null && a.f != null && a.f < a.s) add('error', 'unresolved-date', a.id, `Finish is before start on ${a.id}.`);
    if ((a.s == null || a.f == null) && !(a.durH >= 0 && (a.links?.length || a.s != null || a.f != null || opts.computeDates))) add('error', 'unresolved-date', a.id, `${a.id} has no usable start and finish, and no duration to derive them.`);
    for (const l of a.links || []) {
      if (!ids.has(l.p)) add('warning', 'missing-predecessor', a.id, `${a.id} refers to predecessor ${l.p}, which is not in the file. The link will be dropped.`);
      if (l.p === a.id) add('error', 'cycle', a.id, `${a.id} is linked to itself.`);
    }
  });
  const cyc = findCycle(acts); if (cyc) add('error', 'cycle', cyc[0], `The links form a loop: ${cyc.join(' → ')}.`);
  const C = calendars(calDefs, opts.tz || 'UTC');
  for (const c of calDefs) if (C.get(c.id).empty) add('error', 'calendar-conflict', '', `Calendar “${c.name || c.id}” has no working time.`);
  for (const a of acts) if (a.s != null && !a.ms && a.durH > 0 && (!a.cal || cals.has(a.cal))) {
    const c = C.get(a.cal); if (!c.empty && c.next(a.s) !== a.s) add('warning', 'calendar-conflict', a.id, `${a.id} starts outside the working hours of ${c.def.name || c.id}. The authored date is kept.`);
  }
  const linked = acts.filter(a => a.links?.length).length;
  if (acts.length > 1 && !linked) add('warning', 'no-logic', '', 'No predecessor links were found. Playback works, but delays cannot be traced and the critical path is not available.');
  else {
    const hasSucc = new Set(acts.flatMap(a => (a.links || []).map(l => l.p)));
    const loose = acts.filter(a => !a.links?.length && !hasSucc.has(a.id));
    if (loose.length) add('warning', 'missing-logic', '', `${loose.length} ${loose.length > 1 ? 'activities have' : 'activity has'} no predecessor or successor (${loose.slice(0, 5).map(a => a.id).join(', ')}${loose.length > 5 ? '…' : ''}). Impact analysis will not reach them.`);
  }
  return issues;
}
export function findCycle(acts) {
  const m = new Map(acts.map(a => [a.id, a])), st = new Map();
  for (const root of acts) {
    if (st.get(root.id)) continue;
    const stack = [[root.id, 0]]; st.set(root.id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1], ls = m.get(top[0])?.links || [];
      if (top[1] >= ls.length) { st.set(top[0], 2); stack.pop(); continue; }
      const p = ls[top[1]++].p; if (!m.has(p)) continue;
      if (st.get(p) === 1) { const i = stack.findIndex(x => x[0] === p); return [...stack.slice(i).map(x => x[0]), p].reverse(); }
      if (!st.get(p)) { st.set(p, 1); stack.push([p, 0]); }
    }
  }
  return null;
}
function topo(acts, idx) {
  const n = acts.length, deg = new Int32Array(n), succ = Array.from({ length: n }, () => []);
  acts.forEach((a, i) => (a.links || []).forEach(l => { const p = idx.get(l.p); if (p !== undefined) { deg[i]++; succ[p].push([i, l]); } }));
  const q = [], order = []; for (let i = 0; i < n; i++) if (!deg[i]) q.push(i);
  for (let h = 0; h < q.length; h++) { const i = q[h]; order.push(i); for (const [j] of succ[i]) if (!--deg[j]) q.push(j); }
  if (order.length < n) throw new Error('The schedule contains a dependency loop: ' + findCycle(acts).join(' → '));
  return { order, succ };
}
const span = (cal, a, s) => { // finish of a (possibly split) activity started at s
  if (!a.splits?.length) return cal.add(s, a.durH * HOUR);
  return cal.add(s, (a.durH + a.splits.reduce((x, y) => x + y.gapH, 0)) * HOUR);
};
const spanH = a => a.durH + (a.splits || []).reduce((x, y) => x + y.gapH, 0);

/**
 * Forward and backward pass.
 * opts: tz, start, dataDate, progress{id:{as,af,rem(h),hold:'why'}}, delays{id:ts}, windows[{acts,from,to,label}], holds{id:ts|null}
 * Returns Map id -> {es,ef,ls,lf,tf(ms),crit,driver}
 */
export function schedule(acts, calDefs, opts) {
  const { tz, start, dataDate, progress = {}, delays = {}, windows = [], holds = {} } = opts;
  const C = opts.cals || calendars(calDefs, tz), idx = new Map(acts.map((a, i) => [a.id, i]));
  const { order, succ } = topo(acts, idx), n = acts.length, R = new Array(n);
  const win = new Map(); for (const w of windows) for (const id of w.acts) (win.get(id) || win.set(id, []).get(id)).push(w);
  const lagAdd = (l, pred, me, t, sign = 1) => { if (!l.lag) return t; const c = l.lagCal ? (l.lagCal === 'succ' ? C.get(me.cal) : C.get(l.lagCal)) : C.get(pred.cal); return c.add(t, sign * l.lag * HOUR); };
  for (const i of order) {
    const a = acts[i], cal = C.get(a.cal), pr = progress[a.id] || {}, D = spanH(a) * HOUR;
    let es = start, driver = null;
    const push = (t, why) => { if (t > es) { es = t; driver = why; } };
    for (const l of a.links || []) {
      const pi = idx.get(l.p); if (pi === undefined) continue; const p = R[pi], pa = acts[pi];
      const base = l.t === 'SS' || l.t === 'SF' ? p.es : p.release;
      const t = lagAdd(l, pa, a, base);
      push(l.t === 'FF' || l.t === 'SF' ? (isFinite(t) ? cal.add(t, -D) : t) : t, { link: l.p, type: l.t });
    }
    const c = a.con;
    if (c?.ts != null) {
      if (c.type === 'SNET') push(c.ts, { con: 'Start no earlier than' });
      if (c.type === 'FNET') push(cal.add(c.ts, -D), { con: 'Finish no earlier than' });
      if (c.type === 'MSO') { es = c.ts; driver = { con: 'Must start on' }; }
      if (c.type === 'MFO') { es = cal.add(c.ts, -D); driver = { con: 'Must finish on' }; }
    }
    if (delays[a.id] != null) push(delays[a.id], { con: 'Resource levelling' });
    let ef;
    if (pr.as != null) { es = pr.as; driver = { con: 'Reported start' }; }
    else if (dataDate != null && pr.af == null) push(dataDate, { con: 'Reporting date' });
    if (a.durH > 0 && pr.as == null) es = cal.next(es);
    if (pr.af != null) ef = pr.af;
    else if (pr.as != null && pr.rem != null) ef = cal.add(Math.max(cal.next(dataDate ?? es), es), pr.rem * HOUR);
    else ef = span(cal, a, es);
    if (pr.af == null) for (let k = 0; k < 50; k++) { // whole-activity shift clear of hard no-work windows
      const w = (win.get(a.id) || []).find(w => es < w.to && ef > w.from); if (!w) break;
      if (pr.as != null) { ef = cal.add(ef, cal.work(Math.max(w.from, dataDate ?? es), w.to)); break; }
      es = a.durH > 0 ? cal.next(w.to) : w.to; ef = span(cal, a, es); driver = { con: w.label || 'Restriction' };
    }
    let release = ef, unresolved = null;
    if (a.id in holds) release = holds[a.id] == null ? NEVER : Math.max(ef, holds[a.id]);
    if (pr.hold) release = NEVER;
    if (release === NEVER && ef !== NEVER) unresolved = pr.hold || 'Release date unknown';
    R[i] = { es, ef, release, driver, unresolved, dur: D };
  }
  const fin = R.reduce((m, r, i) => !acts[i].target && isFinite(r.ef) && r.ef > m ? r.ef : m, -Infinity); // target dates are goals, not work
  for (let k = n - 1; k >= 0; k--) {
    const i = order[k], a = acts[i], cal = C.get(a.cal), r = R[i], D = r.dur; let lf = a.target ? r.ef : fin;
    for (const [j, l] of succ[i]) {
      const s = R[j], sa = acts[j]; if (s.ls === undefined) continue;
      const t = lagAdd(l, a, sa, l.t === 'FS' || l.t === 'SS' ? s.ls : s.lf, -1);
      lf = Math.min(lf, l.t === 'FS' || l.t === 'FF' ? t : cal.add(t, D));
    }
    if (a.con?.ts != null) {
      if (a.con.type === 'FNLT' || a.con.type === 'MFO') lf = Math.min(lf, a.con.ts);
      if (a.con.type === 'SNLT' || a.con.type === 'MSO') lf = Math.min(lf, cal.add(a.con.ts, D));
    }
    r.lf = a.durH > 0 ? cal.prev(lf) : lf; r.ls = a.durH > 0 ? cal.add(r.lf, -D) : r.lf;
    r.tf = isFinite(r.es) ? cal.work(r.es, r.ls) : -NEVER;
  }
  // Critical = no float, plus the chain that actually drives the last finish (mixed calendars can show residual float).
  R.forEach(r => { r.crit = r.tf <= 0; }); acts.forEach((a, i) => { if (a.target) R[i].crit = false; });
  const last = R.findIndex((r, i) => r.ef === fin && !acts[i].target);
  for (let i = last, g = 0; i !== undefined && i >= 0 && g++ < n;) { R[i].crit = true; i = R[i].driver?.link !== undefined ? idx.get(R[i].driver.link) : undefined; }
  const out = new Map(acts.map((a, i) => [a.id, R[i]])); out.finish = fin; out.unresolved = R.some(r => !isFinite(r.release) || !isFinite(r.ef));
  out.succ = id => (succ[idx.get(id)] || []).map(([j, l]) => ({ id: acts[j].id, ...l, p: id }));
  return out;
}

/** Booking times follow their activity: offset and length in working hours. */
export function bookingTimes(bk, dates, C, act) {
  const d = dates.get(bk.act); if (!d || !isFinite(d.s)) return null;
  const c = C.get(act?.cal), s = c.next(bk.offH ? c.add(d.s, bk.offH * HOUR) : d.s);
  return { s, f: c.add(s, bk.durH * HOUR) };
}
export function bookingConflicts(bookings, dates, C, actMap, capacity) {
  const by = new Map(), out = [];
  for (const b of bookings) { const t = bookingTimes(b, dates, C, actMap.get(b.act)); if (t) (by.get(b.res) || by.set(b.res, []).get(b.res)).push({ ...b, ...t }); }
  for (const [res, l] of by) {
    const cap = capacity(res); l.sort((a, b) => a.s - b.s || (a.id < b.id ? -1 : 1));
    l.forEach((b, i) => {
      const clash = []; for (let j = i - 1; j >= 0; j--) if (l[j].f > b.s) clash.push(l[j]);
      if (clash.length >= cap) out.push({ res, a: clash[0], b, s: b.s, f: Math.min(b.f, ...clash.map(c => c.f)) });
    });
  }
  return out;
}
export const LEVEL_RULE = 'Lower total float first, then earlier start, then activity ID';
/** Serial levelling: the lower-priority activity of each clash waits until the resource is free. */
export function level(acts, calDefs, opts, bookings, resIds, capacity) {
  const C = opts.cals || calendars(calDefs, opts.tz), actMap = new Map(acts.map(a => [a.id, a])), delays = { ...(opts.delays || {}) }, moves = [];
  const base = schedule(acts, calDefs, { ...opts, cals: C }); let r = base;
  for (let k = 0; k < 400; k++) {
    const dates = new Map([...r].map(([id, x]) => [id, { s: x.es, f: x.ef }]));
    const c = bookingConflicts(bookings.filter(b => resIds.includes(b.res)), dates, C, actMap, capacity)[0];
    if (!c) return { result: r, delays, moves, resolved: true };
    const pri = b => [opts.progress?.[b.act]?.as != null ? -1 : 0, base.get(b.act).tf, base.get(b.act).es, b.act], A = pri(c.a), B = pri(c.b);
    let first = 0; for (let i = 0; i < 4 && !first; i++) first = A[i] < B[i] ? -1 : A[i] > B[i] ? 1 : 0;
    const [keep, move] = first <= 0 ? [c.a, c.b] : [c.b, c.a], cal = C.get(actMap.get(move.act).cal);
    delays[move.act] = Math.max(cal.add(cal.next(keep.f), -(move.offH || 0) * HOUR), r.get(move.act).es + 60e3);
    moves.push({ res: c.res, keep: keep.act, move: move.act, until: keep.f });
    r = schedule(acts, calDefs, { ...opts, cals: C, delays });
  }
  return { result: r, delays, moves, resolved: false };
}
