// What-if copies. A scenario is a named list of changes applied to a clone of the plan; the plan itself is never touched.
import { schedule, level, link, LEVEL_RULE } from './cpm.js';
import { calendars, HOUR, NEVER } from './time.js';

export const CHANGE_TYPES = {
  dur: 'Change a duration', start: 'Delay a start', reinspect: 'Fail and reinspect', hold: 'Hold until released', res: 'Use another machine', book: 'Move a booking', closure: 'Add a closure', window: 'Block activities for a period', link: 'Add a link', level: 'Level a shared resource',
};
/** Reported facts at the reporting date, in the form the scheduler needs. */
export function progressFrom(project, C) {
  const cut = project.reportingDate, voided = new Set(project.events.filter(e => e.type === 'void' && e.rec <= cut).map(e => e.ref)), out = {}, A = new Map(project.acts.map(a => [a.id, a]));
  for (const e of [...project.events].sort((a, b) => a.eff - b.eff || a.rec - b.rec)) {
    const a = A.get(e.act); if (!a || e.type === 'void' || e.eff > cut || e.rec > cut || voided.has(e.id)) continue;
    const p = out[a.id] ||= {};
    if (e.type === 'start') p.as = e.eff;
    if (e.type === 'progress') { p.as ??= e.eff; const k = e.qty != null && a.qty ? e.qty / a.qty : (e.pct || 0) / 100; p.rem = a.durH * (1 - Math.min(1, k)); }
    if (e.type === 'finish') { p.as ??= e.eff; p.af = e.eff; }
    if (e.type === 'inspection') { p.as ??= e.eff; p.af = e.eff; p.hold = e.result === 'fail' ? 'Failed inspection, no reinspection date' : 'Passed, awaiting signed release'; }
    if (e.type === 'release') { if (e.decision === 'accept') { delete p.hold; p.as ??= e.eff; p.af = e.eff; } else p.hold = 'Release rejected'; }
  }
  for (const [id, p] of Object.entries(out)) if (p.as != null && p.af == null && p.rem == null) p.rem = A.get(id).durH;
  return out;
}
const hardWindows = (project, rules) => (rules || project.rules).filter(r => r.sev === 'hard' && !r.off && r.from != null && r.to != null && r.type === 'window').map(r => ({ acts: r.acts, from: r.from, to: r.to, label: r.title }));
export const planStart = p => p.start ?? Math.min(...p.acts.map(a => a.s).filter(x => x != null));

/** Recalculate the plan (optionally with reported progress) without any scenario change. */
export function calculate(project, C, { actuals = false, acts = project.acts, rules } = {}) {
  return schedule(acts, project.cals, { tz: project.tz, cals: C, start: planStart(project), windows: hardWindows(project, rules), ...(actuals ? { progress: progressFrom(project, C), dataDate: project.reportingDate } : {}) });
}
export function runForecast(project, scenarioId, C0) {
  const sc = project.scenarios.find(s => s.id === scenarioId); let cals = project.cals, C = C0 || calendars(cals, project.tz);
  const acts = structuredClone(project.acts), A = new Map(acts.map(a => [a.id, a])), actuals = sc ? !!sc.actuals : true;
  const opts = { tz: project.tz, start: planStart(project), windows: hardWindows(project), holds: {}, delays: {} };
  if (actuals) Object.assign(opts, { progress: progressFrom(project, C), dataDate: project.reportingDate });
  let bookings = structuredClone(project.bookings), lv = null, moves = []; const notes = [];
  for (const c of sc?.changes || []) {
    const a = A.get(c.act); if (c.act && !a) { notes.push(`${c.act} is no longer in the schedule, so that change was skipped.`); continue; }
    if (c.k === 'dur') a.durH = c.h;
    if (c.k === 'start') opts.delays[a.id] = c.ts;
    if (c.k === 'hold') { opts.holds[a.id] = c.ts ?? null; if (opts.progress?.[a.id]) delete opts.progress[a.id].hold; }
    if (c.k === 'reinspect') {
      const id = a.id + '-R' + (acts.filter(x => x.id.startsWith(a.id + '-R')).length + 1);
      const n = { ...structuredClone(a), id, name: a.name + ' (reinspection)', links: [link(a.id)], con: { type: 'SNET', ts: c.ts }, scenarioOnly: true }; delete n.s; delete n.f;
      for (const x of acts) for (const l of x.links || []) if (l.p === a.id && x.id !== id) l.p = id;
      acts.push(n); A.set(id, n); if (opts.progress?.[a.id]) delete opts.progress[a.id].hold; // the failed attempt has happened; the reinspection is the release
    }
    if (c.k === 'res') { a.mach = (a.mach || []).map(m => m === c.from ? c.to : m); bookings.forEach(b => { if (b.act === a.id && b.res === c.from) b.res = c.to; }); }
    if (c.k === 'book') bookings.forEach(b => { if (b.id === c.booking) b.offH = c.offH; });
    if (c.k === 'closure') { cals = cals.map(x => c.cals && !c.cals.includes(x.id) ? x : { ...x, exceptions: { ...x.exceptions, [c.date]: { name: c.name || 'Scenario closure', hours: [] } } }); C = calendars(cals, project.tz); }
    if (c.k === 'window') opts.windows.push({ acts: c.acts, from: c.from, to: c.to, label: c.name || 'Restriction' });
    if (c.k === 'link') a.links.push(link(c.link));
    if (c.k === 'level') lv = c.res;
  }
  opts.cals = C; let map;
  if (lv) { const cap = new Map(project.machines.map(m => [m.id, m.count || 1])), r = level(acts, cals, opts, bookings, lv, id => cap.get(id) || 1); map = r.result; moves = r.moves; if (!r.resolved) notes.push('Levelling stopped before every clash was cleared.'); notes.push('Resource priority: ' + LEVEL_RULE + '.'); }
  else map = schedule(acts, cals, opts);
  return { acts, map, bookings, C, moves, notes, scenario: sc || null, actuals };
}
/** Compare a scenario with the recalculated plan: dates, working delay, float consumed, trace and what can still proceed. */
export function compare(project, scenarioId, C = calendars(project.cals, project.tz)) {
  const f = runForecast(project, scenarioId, C), base = calculate(project, C), A = new Map(project.acts.map(a => [a.id, a])), rows = [];
  const touched = new Set((f.scenario?.changes || []).flatMap(c => [c.act, ...(c.acts || [])]).filter(Boolean).concat(f.moves.map(m => m.move)));
  for (const a of f.acts) {
    const n = f.map.get(a.id), o = base.get(a.id); if (!o) { rows.push({ a, added: true, n, delay: 0 }); continue; }
    const cal = f.C.get(a.cal), un = !isFinite(n.es) || !isFinite(n.release), delay = un ? NEVER : cal.work(o.ef, n.ef);
    if (delay !== 0 || touched.has(a.id)) rows.push({ a, o, n, authored: { s: A.get(a.id).s, f: A.get(a.id).f }, delay, float: o.tf, used: un ? NEVER : Math.max(0, delay), left: un ? -NEVER : o.tf - delay, root: touched.has(a.id), via: n.driver });
  }
  rows.sort((x, y) => (x.n.es - y.n.es) || 0);
  const hit = new Set(rows.filter(r => r.delay > 0 || r.added).map(r => r.a.id));
  const t0 = rows.length ? Math.min(...rows.map(r => r.o?.es ?? r.n.es).filter(isFinite)) : null;
  const proceed = f.acts.filter(a => !a.ms && !hit.has(a.id) && t0 != null && f.map.get(a.id).ef > t0 && f.map.get(a.id).es < t0 + 21 * 864e5);
  const ms = f.acts.filter(a => a.ms && base.get(a.id)).map(a => ({ a, o: base.get(a.id).ef, n: f.map.get(a.id).ef }));
  return { ...f, base, rows, milestones: ms, proceed, finish: { o: base.finish, n: f.map.unresolved ? NEVER : f.map.finish } };
}
/** Path from a delayed activity back to the change that caused it. */
export function trace(cmp, id) {
  const out = [id]; for (let k = 0; k < 500; k++) { const d = cmp.map.get(out[out.length - 1])?.driver; if (!d?.link || out.includes(d.link)) break; const hit = cmp.rows.find(r => r.a.id === d.link); if (!hit) break; out.push(d.link); if (hit.root) break; }
  return out.reverse();
}
/** Authored dates are never overwritten; this lists where logic would put them. */
export function authoredVsCalculated(project, C = calendars(project.cals, project.tz)) {
  const r = calculate(project, C), out = [];
  for (const a of project.acts) { const x = r.get(a.id); if (a.s == null) continue; if (Math.abs(x.es - a.s) > 60e3 || Math.abs(x.ef - a.f) > 60e3) out.push({ a, s: x.es, f: x.ef, diff: C.get(a.cal).work(a.f, x.ef), why: x.driver?.link ? `Driven by ${x.driver.link} (${x.driver.type})` : x.driver?.con || (a.links?.length ? 'Logic allows an earlier date' : 'No predecessor: logic places it at the project start') }); }
  return out;
}
