// Site state as a pure function of (project, view, instant). The scene, the Gantt and the panels all read from here,
// so seeking to the same instant from either direction always gives the same result.
import { calendars, HOUR, DAY, NEVER, fmt, fmtDur } from './time.js';
import { bookingConflicts, bookingTimes } from './cpm.js';
import { runForecast } from './scenario.js';

export const STATUS = {
  todo: ['Not started', '○'], active: ['Working', '▶'], paused: ['Off shift', '⏸'], done: ['Complete', '✓'], hold: ['On hold', '✕'],
  failed: ['Failed, on hold', '✕'], awaiting: ['Awaiting signature', '✎'], unreported: ['Unreported', '?'],
};
export const isHold = s => s === 'hold' || s === 'failed' || s === 'awaiting';

/** view: {mode:'planned'|'reported'|'forecast', src:'current'|baseline or revision id, asKnown:bool, scenario:id} */
export function makeContext(project, view) {
  const C = calendars(project.cals, project.tz);
  let acts = project.acts, dates, result = null;
  if (view.mode === 'forecast') { result = runForecast(project, view.scenario, C); acts = result.acts; dates = new Map(acts.map(a => { const r = result.map.get(a.id); return [a.id, { s: r.es, f: r.ef, rel: r.release }]; })); }
  else {
    const snap = view.src && view.src !== 'current' ? [...project.baselines, ...project.revs].find(b => b.id === view.src) : null;
    dates = snap ? new Map(Object.entries(snap.dates).map(([k, [s, f]]) => [k, { s, f }])) : new Map(acts.map(a => [a.id, { s: a.s, f: a.f }]));
    if (snap?.acts) acts = snap.acts;
    acts = acts.filter(a => dates.has(a.id));
  }
  const map = new Map(acts.map(a => [a.id, a])), succ = new Map();
  for (const a of acts) for (const l of a.links || []) (succ.get(l.p) || succ.set(l.p, []).get(l.p)).push({ id: a.id, ...l });
  const ev = new Map(), voided = new Map(project.events.filter(e => e.type === 'void').map(e => [e.ref, e.rec]));
  for (const e of project.events) if (e.act && e.type !== 'void') (ev.get(e.act) || ev.set(e.act, []).get(e.act)).push(e);
  for (const l of ev.values()) l.sort((a, b) => a.eff - b.eff || a.rec - b.rec);
  const zone = new Map((project.zones || []).map(z => [z.id, z]));
  let lo = Infinity, hi = -Infinity; for (const d of dates.values()) { if (d.s < lo) lo = d.s; if (isFinite(d.f) && d.f > hi) hi = d.f; }
  return { project, view, C, acts, map, dates, succ, ev, voided, zone, result, crews: new Map(project.crews.map(c => [c.id, c])), lo, hi, tz: project.tz };
}
export function events(ctx, id, t) {
  const cut = ctx.view.asKnown ? t : ctx.project.reportingDate, l = ctx.ev.get(id); if (!l) return [];
  return l.filter(e => e.eff <= t && e.rec <= cut && !(ctx.voided.get(e.id) <= cut));
}
const curve = (pts, x) => { for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = pts[i - 1], [c, d] = pts[i]; return b + (d - b) * (x - a) / (c - a || 1); } return 1; };
export function plannedFraction(ctx, a, s, f, t) {
  if (t >= f) return 1; if (t <= s) return 0;
  const cal = ctx.C.get(a.cal), tot = cal.work(s, f); let x = tot > 0 ? cal.work(s, t) / tot : (t - s) / (f - s);
  if (a.splits?.length) { let h = x * (a.durH + a.splits.reduce((q, y) => q + y.gapH, 0)), g = 0; for (const p of a.splits) if (h > p.atH + g) { g += Math.min(p.gapH, h - p.atH - g); } x = (h - g) / a.durH; }
  return a.curve ? curve(a.curve, x) : x;
}
/** Status and installed fraction of one activity at t. */
export function actState(ctx, a, t) {
  const d = ctx.dates.get(a.id), cal = ctx.C.get(a.cal); if (!d) return { st: 'todo', frac: 0 };
  if (ctx.view.mode === 'reported') {
    const E = events(ctx, a.id, t); let start = null, fin = null, pct = null, last = null, insp = null, rel = null;
    for (const e of E) {
      if (e.type === 'start') start = e; else if (e.type === 'finish') { fin = e; pct = 1; last = e; } else if (e.type === 'progress') { pct = e.qty != null && a.qty ? Math.min(1, e.qty / a.qty) : (e.pct ?? 0) / 100; last = e; start ||= e; }
      else if (e.type === 'inspection') { insp = e; last = e; start ||= e; } else if (e.type === 'release') { rel = e; last = e; }
    }
    if (rel && insp && rel.decision === 'accept' && insp.result === 'fail' && insp.eff > rel.eff) rel = null;
    const base = { start: start?.eff ?? null, fin: fin?.eff ?? null, last, insp, rel, frac: pct ?? 0, basis: a.qty && E.some(e => e.qty != null) ? 'Reported quantity' : 'Reported progress' };
    if (a.insp) {
      if (rel?.decision === 'accept') return { ...base, st: 'done', frac: 1 };
      if (rel?.decision === 'reject' || insp?.result === 'fail') return { ...base, st: 'failed', frac: 0 };
      if (insp?.result === 'pass') return { ...base, st: 'awaiting', frac: 0 };
      if (start) return { ...base, st: cal.isWork(t) ? 'active' : 'paused', frac: 0 };
    } else {
      if (fin) return { ...base, st: 'done', frac: 1 };
      if (start) return { ...base, st: cal.isWork(t) ? 'active' : 'paused', stale: t - (last || start).eff > 7 * DAY };
    }
    return { ...base, st: d.s <= t ? 'unreported' : 'todo', frac: 0 };
  }
  const basis = a.curve ? 'Quantity curve' : a.cont ? 'Elapsed time, planned estimate' : 'Working-time interpolation, planned estimate';
  if (!isFinite(d.s)) return { st: 'todo', frac: 0, basis, why: 'A prerequisite has no release date' };
  if (t < d.s) return { st: 'todo', frac: 0, basis };
  if (d.f <= t) {
    const r = ctx.result?.map.get(a.id);
    if (r && r.release > t) return { st: 'hold', frac: a.insp ? 0 : 1, basis, why: r.unresolved || 'Release pending' };
    return { st: 'done', frac: 1, basis };
  }
  return { st: cal.isWork(t) ? 'active' : 'paused', frac: plannedFraction(ctx, a, d.s, d.f, t), basis };
}
export function siteState(ctx, t) { const m = new Map(); for (const a of ctx.acts) m.set(a.id, actState(ctx, a, t)); return m; }

/** Fraction of an object visible, plus its finish colour, from its links. */
export function objectState(binds, st) {
  let vis = null, fin = null, status = null, active = false;
  for (const b of binds) {
    const s = st.get(b.a); if (!s) continue;
    const k = Math.max(0, Math.min(1, (s.frac - b.f[0]) / (b.f[1] - b.f[0] || 1)));
    if ((s.st === 'active' || s.st === 'paused') && k > 0 && k < 1) active = true;
    if (b.r === 'in') vis = Math.max(vis ?? 0, k); else if (b.r === 'fin') { if (k >= 1) fin = b.c || 'painted'; } else if (b.r === 'st') status = s.st;
  }
  for (const b of binds) if (b.r === 'out') { const s = st.get(b.a); if (!s) continue; const k = Math.max(0, Math.min(1, (s.frac - b.f[0]) / (b.f[1] - b.f[0] || 1))); vis = Math.min(vis ?? 1, 1 - k); }
  return { vis: status ? 1 : vis ?? 1, fin, status, active };
}

/** What stops this activity from starting or finishing at t. */
export function blockers(ctx, a, t, st = null) {
  const S = id => st?.get(id) || actState(ctx, ctx.map.get(id), t), me = S(a.id), out = [], tz = ctx.tz, d = ctx.dates.get(a.id);
  if (me.st === 'done') return out;
  if (me.st === 'failed') out.push({ hard: true, text: `Failed inspection: ${(me.insp?.note || 'defect recorded').replace(/\.$/, '')}. A reinspection and a signed release are required.` });
  if (me.st === 'awaiting') out.push({ hard: true, text: 'Passed on site. The authorised person has not signed the release.' });
  if (me.why) out.push({ hard: true, text: me.why + '.' });
  let waiting = 0;
  for (const l of a.links || []) {
    const p = ctx.map.get(l.p); if (!p) continue; const s = S(l.p), needStart = l.t === 'SS' || l.t === 'SF';
    const ok = s.st === 'done' || (needStart && ['active', 'paused'].includes(s.st)); if (ok) continue;
    if ((l.t === 'FF' || l.t === 'SF') && me.st === 'todo') continue;
    waiting++;
    const pd = ctx.dates.get(l.p), oos = ['active', 'paused'].includes(me.st) && (l.t === 'FS' || l.t === 'SS');
    out.push({ hard: true, act: l.p, oos, text: `${oos ? 'Started before its prerequisite: ' : ''}${p.name} is ${STATUS[s.st][0].toLowerCase()}${ctx.view.mode !== 'reported' && isFinite(pd?.f) && pd.f > t ? `, planned to finish ${fmt(pd.f, tz)}` : ''}.` });
  }
  if (me.st === 'todo' && !waiting && d && isFinite(d.s) && t < d.s) {
    const cal = ctx.C.get(a.cal), n = cal.next(t), x = cal.exception(t);
    out.push({ hard: false, text: n > t ? `${x ? (x.name || 'Calendar exception') + '. ' : 'Outside working hours. '}${cal.def.name} next work ${fmt(n, tz)}.` : `Ready. Planned start ${fmt(d.s, tz)}.` });
  }
  if (me.st === 'paused') { const cal = ctx.C.get(a.cal), x = cal.exception(t); out.push({ hard: false, text: `${x ? (x.name || 'Closure') : 'Crew off shift'}. Work resumes ${fmt(cal.next(t), tz)}.` }); }
  return out;
}

/** Everything the status panel lists when the clock is paused. */
export function summary(ctx, t, st) {
  const o = { active: [], done: [], hold: [], off: [], unreported: [], next: [], milestones: [], oos: [] }, seen = new Set();
  for (const a of ctx.acts) {
    const s = st.get(a.id).st, d = ctx.dates.get(a.id);
    if (a.ms) { if (d.s > t && isFinite(d.s)) o.milestones.push(a); if (s === 'done') o.done.push(a); continue; }
    if (s === 'active') o.active.push(a); else if (s === 'done') o.done.push(a); else if (isHold(s) && (a.insp || ctx.result?.map.get(a.id)?.unresolved)) o.hold.push(a);
    else if (s === 'unreported') o.unreported.push(a);
    else if (s === 'paused') { o.active.push(a); if (!seen.has(a.crew)) { seen.add(a.crew); o.off.push(a); } }
    if (a.insp && d.s > t && d.s < t + 21 * DAY) o.next.push(a);
    if (ctx.view.mode === 'reported' && ['active', 'paused', 'done'].includes(s) && (a.links || []).some(l => l.t === 'FS' && ctx.map.has(l.p) && st.get(l.p).st !== 'done' && st.get(l.p).st !== 'unreported')) o.oos.push(a);
  }
  const by = (x, y) => ctx.dates.get(x.id).s - ctx.dates.get(y.id).s; o.next.sort(by); o.milestones.sort(by); o.done.sort((x, y) => ctx.dates.get(y.id).f - ctx.dates.get(x.id).f);
  return o;
}
/** Physical progress only with agreed weights; task counts otherwise. */
export function rollup(ctx, st, filter = () => true) {
  const l = ctx.acts.filter(a => !a.ms && filter(a)), done = l.filter(a => st.get(a.id).st === 'done').length;
  if (!ctx.project.weightsAgreed) return { kind: 'count', done, total: l.length, label: `${done} of ${l.length} tasks complete` };
  const w = a => a.weight ?? a.durH * (ctx.crews.get(a.crew)?.size || 1), tot = l.reduce((s, a) => s + w(a), 0), got = l.reduce((s, a) => s + w(a) * st.get(a.id).frac, 0);
  return { kind: 'weight', pct: tot ? got / tot * 100 : 0, done, total: l.length, label: `${(tot ? got / tot * 100 : 0).toFixed(1)}% by agreed labour-hour weights` };
}
/** Where each machine is and what it is doing at t. */
export function resourceState(ctx, t, st) {
  const out = new Map(), users = new Map();
  for (const a of ctx.acts) for (const m of a.mach || []) (users.get(m) || users.set(m, []).get(m)).push(a);
  const act = new Map(ctx.acts.map(a => [a.id, a]));
  const bk = (ctx.result?.bookings || ctx.project.bookings).map(b => ({ ...b, ...bookingTimes(b, ctx.dates, ctx.C, act.get(b.act)) })).filter(b => b.s != null);
  for (const m of ctx.project.machines) {
    const u = users.get(m.id) || []; let a0 = Infinity, a1 = -Infinity; const on = [];
    for (const a of u) { const d = ctx.dates.get(a.id), s = st.get(a.id); if (d.s < a0) a0 = d.s; if (isFinite(d.f) && d.f > a1) a1 = d.f; if (s.st === 'active' || s.st === 'paused') on.push(a); }
    const booked = bk.filter(b => b.res === m.id && b.s <= t && t < b.f).map(b => b.act);
    on.sort((x, y) => booked.includes(y.id) - booked.includes(x.id) || ctx.dates.get(y.id).s - ctx.dates.get(x.id).s);
    let phase = 'away'; if (u.length && isFinite(a0)) { if (t >= a0 - HOUR * 2 && t < a0) phase = 'arriving'; else if (t >= a0 && t <= a1) phase = on.length ? st.get(on[0].id).st === 'active' ? 'operating' : 'waiting' : 'waiting'; else if (t > a1 && t < a1 + HOUR * 2) phase = 'departing'; }
    if (m.id === 'TC-01' || m.id === 'HO-01') { // fixed plant follows its erection and removal activities
      const up = ctx.map.get(m.id === 'TC-01' ? 'S-CRN' : 'S-HOI'), dn = ctx.map.get(m.id === 'TC-01' ? 'S-CRD' : 'S-HOD');
      if (up) { const f = st.get(up.id).frac * (1 - (dn ? st.get(dn.id).frac : 0)); if (f <= 0) phase = 'away'; else if (phase === 'away') phase = 'waiting'; out.set(m.id, { m, phase, on, booked, built: f }); continue; }
    }
    out.set(m.id, { m, phase, on, booked, built: 1 });
  }
  return out;
}
export function conflicts(ctx) {
  const cap = new Map(ctx.project.machines.map(m => [m.id, m.count || 1]));
  return bookingConflicts(ctx.result?.bookings || ctx.project.bookings, ctx.dates, ctx.C, ctx.map, id => cap.get(id) || 1);
}
export { DAY, HOUR, NEVER, fmtDur };
