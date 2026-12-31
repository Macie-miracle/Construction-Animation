// Project store operations. Every accepted change is a new revision or an appended event; nothing reported is overwritten.
import { generateActivities, generateBookings, defaultCalendars, defaultRequirements, layout, assumptions, CREWS, MACHINES } from './generate.js';
import { concept } from './concept.js';
import { validate, schedule } from './cpm.js';
import { calendars, parseLocal, dayKey, HOUR } from './time.js';
import { calculate, progressFrom } from './scenario.js';

export const ROLES = {
  planner: ['Planner', ['edit', 'baseline', 'import', 'scenario', 'map', 'report', 'rules']], lead: ['Site lead', ['report', 'scenario']],
  authority: ['Release authority', ['sign', 'report']], viewer: ['Viewer', []],
};
export const can = (role, what) => ROLES[role]?.[1].includes(what) || false;
function need(who, what) { if (!can(who.role, what)) throw new Error(`${ROLES[who.role]?.[0] || 'This role'} cannot do this. It needs the ${Object.values(ROLES).filter(r => r[1].includes(what)).map(r => r[0]).join(' or ')} role.`); }
let n = 0; export const uid = p => p + '-' + Date.now().toString(36) + (n++).toString(36) + Math.random().toString(36).slice(2, 5);
const log = (p, who, what, ts = Date.now()) => p.log.push({ ts, who: who.name || ROLES[who.role]?.[0], role: who.role, what });

export function createProject(req = defaultRequirements(), who = { role: 'planner' }) {
  const p = { v: 1, id: uid('P'), name: req.name, tz: req.tz, req: structuredClone(req), cals: defaultCalendars(), crews: structuredClone(CREWS), machines: structuredClone(MACHINES), acts: [], bookings: [], rules: [], binds: {}, objEdits: {}, ifc: null, baselines: [], revs: [], events: [], scenarios: [], files: [], log: [], draft: true, weightsAgreed: false, reportingDate: 0, start: null };
  regenerate(p, req, who); return p;
}
const SYNC = ['name', 'wbs', 'zone', 'crew', 'cal', 'durH', 'links', 'con', 'mach', 'tools', 'splits', 'curve', 'qty', 'unit'];
/** Rebuild generated activities from requirements. Planner edits and unrelated work keep their values. */
export function regenerate(p, req, who = { role: 'planner' }) {
  need(who, 'edit'); req = structuredClone(req);
  const old = new Map(p.acts.map(a => [a.id, a])), next = generateActivities(req).map(a => { const o = old.get(a.id); if (o?.edited) for (const k of Object.keys(o.edited)) { a[k] = structuredClone(o[k]); (a.edited ||= {})[k] = true; } if (o?.note) a.note = o.note; return a; });
  const ids = new Set(next.map(a => a.id)); for (const a of p.acts) if (a.src !== 'generated' && a.src !== 'requirements' && !ids.has(a.id)) { next.push(a); ids.add(a.id); }
  for (const a of next) a.links = a.links.filter(l => ids.has(l.p));
  const iss = validate(next, p.cals, { tz: req.tz, computeDates: true }).filter(i => i.sev === 'error'); if (iss.length) throw new Error(iss[0].msg);
  const q = { ...p, req, tz: req.tz, start: parseLocal(req.start + 'T08:00', req.tz) }; const C = calendars(p.cals, req.tz), r = schedule(next, p.cals, { tz: req.tz, cals: C, start: q.start, windows: [] });
  for (const a of next) { a.s = r.get(a.id).es; a.f = r.get(a.id).ef; }
  const diff = diffActs(p.acts, next); const userB = p.bookings.filter(b => b.user && ids.has(b.act)), gen = generateBookings(next, req);
  Object.assign(p, { req, name: req.name, tz: req.tz, start: q.start, acts: next, bookings: [...gen.filter(g => !userB.some(u => u.id === g.id)), ...userB], zones: layout(req).zones });
  p.rules = mergeRules(p, req, ids); p.reportingDate ||= p.start;
  addRev(p, 'Generated from requirements', who, null, diff); return diff;
}
function mergeRules(p, req, ids) {
  const keep = p.rules.filter(r => !r.gen), gen = [];
  for (const u of req.scope === 'building' ? [] : req.ext.utils) gen.push({ id: 'F-' + u.id, gen: 1, type: 'fall', sev: 'hard', title: `${u.name}: fall to receiving manhole`, zone: 'UT-' + u.id, acts: [`U${u.id}-PIP`, `U${u.id}-TIE`], source: 'Drainage drawing', owner: 'Technical coordination', release: 'Survey and design review' });
  if (ids.has('V-PDL')) gen.push({ id: 'R-PDL', gen: 1, type: 'route', order: true, sev: 'hard', title: 'Façade opening needed for plant delivery', zone: 'L02', blocker: 'V-FCL', affected: 'V-PDL', source: 'Logistics plan', owner: 'Logistics', release: 'Plant is inside the building' }, { id: 'D-PFC', gen: 1, type: 'delivery', sev: 'warning', title: 'Façade panels on site before fixing', zone: 'L00', delivery: 'G-PFC', need: 'L00-FCD', source: 'Procurement schedule', owner: 'Project controls', release: 'Delivery received' }, { id: 'D-PLF', gen: 1, type: 'delivery', sev: 'warning', title: 'Lift equipment on site before installation', zone: 'L00', delivery: 'G-PLF', need: 'V-LFI', source: 'Procurement schedule', owner: 'Project controls', release: 'Delivery received' });
  gen.push({ id: 'G-PER', gen: 1, type: 'gate', sev: 'hard', title: 'Permits before ground is broken', zone: 'PIT', gate: 'G-PER', acts: ['X-RET', 'U1-LOC'].filter(i => ids.has(i)), source: 'Authority approvals', owner: 'Project controls', release: 'Permit issued' });
  for (const g of gen) { const o = p.rules.find(r => r.id === g.id); if (o?.off) g.off = true; }
  return [...gen, ...keep];
}
const slim = p => ({ dates: Object.fromEntries(p.acts.map(a => [a.id, [a.s, a.f]])), acts: structuredClone(p.acts) });
export function addRev(p, label, who, file = null, diff = null) {
  const r = { id: uid('REV'), no: p.revs.length + 1, label, ts: Date.now(), by: who.name || ROLES[who.role][0], file, diff: diff && { added: diff.added.length, changed: diff.changed.length, removed: diff.removed.length }, ...slim(p) };
  p.revs.push(r); while (p.revs.length > 25) p.revs.splice(1, 1); // the first and the newest revisions are always kept
  log(p, who, `Revision ${r.no}: ${label}`); return r;
}
export function approveBaseline(p, who, name) {
  need(who, 'baseline'); const b = { id: uid('BL'), name: name || `Baseline ${p.baselines.length + 1}`, ts: Date.now(), by: who.name || ROLES[who.role][0], ...slim(p) }; delete b.acts;
  p.baselines.push(b); p.draft = false; log(p, who, `Approved ${b.name}`); return b;
}
export function diffActs(a, b) {
  const A = new Map(a.map(x => [x.id, x])), B = new Map(b.map(x => [x.id, x])), changed = [];
  for (const x of b) { const o = A.get(x.id); if (!o) continue; const f = ['name', 's', 'f', 'durH', 'cal', 'crew', 'zone'].filter(k => (o[k] ?? null) !== (x[k] ?? null)); if (JSON.stringify((o.links || []).map(l => [l.p, l.t, l.lag || 0]).sort()) !== JSON.stringify((x.links || []).map(l => [l.p, l.t, l.lag || 0]).sort())) f.push('links'); if (f.length) changed.push({ id: x.id, name: x.name, fields: f, from: o, to: x }); }
  return { added: b.filter(x => !A.has(x.id)), removed: a.filter(x => !B.has(x.id)), changed };
}
export function editActivity(p, id, patch, who) {
  need(who, 'edit'); const next = structuredClone(p.acts), a = next.find(x => x.id === id); if (!a) throw new Error(id + ' was not found.');
  Object.assign(a, patch); a.edited ||= {}; for (const k of Object.keys(patch)) if (SYNC.includes(k)) a.edited[k] = true;
  commitPlan(p, next, who, `Edited ${id}`);
}
export function addActivity(p, a, who) { need(who, 'edit'); commitPlan(p, [...structuredClone(p.acts), { cal: 'CREW', mach: [], links: [], wbs: 'Additional work', zone: 'SITE', crew: 'LG', durH: 8, src: 'manual', basis: 'Entered by planner', ...a }], who, `Added ${a.id}`); }
export function removeActivity(p, id, who) { need(who, 'edit'); commitPlan(p, structuredClone(p.acts).filter(a => a.id !== id).map(a => ({ ...a, links: (a.links || []).filter(l => l.p !== id) })), who, `Removed ${id}`); }
/** Validate then commit a plan edit. Generated and manual plans are recalculated; imported authored dates move only for the edited activity. */
export function commitPlan(p, next, who, label) {
  const e = validate(next, p.cals, { tz: p.tz, computeDates: true }).filter(i => i.sev === 'error'); if (e.length) throw new Error(e[0].msg);
  const diff0 = p.acts, q = { ...p, acts: next }; if (!p.authored) { const r = calculate(q, calendars(p.cals, p.tz)); for (const a of next) { a.s = r.get(a.id).es; a.f = r.get(a.id).ef; } }
  else { const C = calendars(p.cals, p.tz), o = new Map(p.acts.map(a => [a.id, a])); for (const a of next) { const b = o.get(a.id); if (!b || b.durH !== a.durH || a.s == null) { a.s ??= C.get(a.cal).next(p.start); a.f = C.get(a.cal).add(a.s, a.durH * HOUR); } } }
  p.acts = next; const ids = new Set(next.map(a => a.id)); p.bookings = p.bookings.filter(b => ids.has(b.act)); return addRev(p, label, who, null, diffActs(diff0, next));
}
export function setCalendars(p, cals, who) { need(who, 'edit'); const C = calendars(cals, p.tz); for (const c of cals) if (C.get(c.id).empty) throw new Error(`${c.name} has no working time.`); const old = p.cals; p.cals = cals; try { commitPlan(p, structuredClone(p.acts), who, 'Calendars changed'); } catch (e) { p.cals = old; throw e; } }

/** Files often name calendars that are not in the file. Match by name, then keep the activity's current calendar, then use the project calendar. */
function settleCalendars(p, imp) {
  const cals = imp.cals?.length ? imp.cals : p.cals, ids = new Set(['24H', ...cals.map(c => c.id)]), names = new Map(cals.map(c => [String(c.name).toLowerCase(), c.id])), old = new Map(p.acts.map(a => [a.id, a.cal])), lost = new Map();
  const acts = imp.acts.map(a => { if (!a.cal || ids.has(a.cal)) return a; const m = names.get(String(a.cal).toLowerCase()) || (ids.has(old.get(a.id)) ? old.get(a.id) : null); if (!m) lost.set(a.cal, (lost.get(a.cal) || 0) + 1); return { ...a, cal: m || cals[0]?.id }; });
  return { ...imp, acts, issues: [...(imp.issues || []), ...[...lost].map(([c, n]) => ({ sev: 'warning', code: 'unknown-calendar', msg: `Calendar “${c}” is not in this file or project. ${n} ${n > 1 ? 'activities' : 'activity'} will use ${cals[0]?.name}.` }))] };
}
/** Compare an import with the project before anything is saved. */
export function previewImport(p, imp) {
  imp = settleCalendars(p, imp);
  const cals = imp.cals?.length ? imp.cals : p.cals, issues = [...(imp.issues || []), ...validate(imp.acts, cals, { tz: p.tz })], diff = diffActs(p.acts, imp.acts), amb = [];
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const r of diff.removed) { const c = diff.added.filter(a => norm(a.name) === norm(r.name)); if (c.length) amb.push({ old: r.id, name: r.name, candidates: c.map(a => a.id) }); }
  return { issues, diff, ambiguous: amb, blocked: issues.some(i => i.sev === 'error') };
}
/** Commit an import. Works on a copy, so an exception leaves the saved project as it was. resolve: {oldId:newId|null} */
export function commitImport(p, imp, who, { resolve = {}, file = null, replace = false } = {}) {
  need(who, 'import'); const q = structuredClone(p), pv = previewImport(q, imp);
  if (pv.blocked) throw new Error('Import rejected: ' + pv.issues.find(i => i.sev === 'error').msg);
  if (!replace) { const open = pv.ambiguous.filter(a => !(a.old in resolve)); if (open.length) throw new Error(`Decide whether ${open.map(a => a.old).join(', ')} was renumbered before importing.`); }
  imp = settleCalendars(q, imp); if (imp.cals?.length) q.cals = structuredClone(imp.cals);
  const old = new Map(q.acts.map(a => [a.id, a])), ren = new Map(Object.entries(resolve).filter(([, v]) => v).map(([o, v]) => [v, o])), ids = new Set(imp.acts.map(a => a.id)), C = calendars(q.cals, q.tz);
  const next = structuredClone(imp.acts).map(a => {
    const o = old.get(ren.get(a.id) || a.id), m = { mach: [], tools: undefined, zone: 'SITE', crew: 'LG', src: imp.source, basis: 'Imported', ...(o || {}), ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== null && v !== '')) };
    m.links = (a.links || []).filter(l => ids.has(l.p)); if (!a.con) delete m.con; if (a.durH == null) m.durH = Math.max(0, C.get(m.cal).work(a.s, a.f) / HOUR) || 0; return m;
  });
  const need2 = next.filter(a => a.s == null || a.f == null); q.start = Math.min(...next.map(a => a.s).filter(x => x != null), Infinity); if (!isFinite(q.start)) q.start = p.start;
  if (need2.length) { const r = schedule(next, q.cals, { tz: q.tz, cals: C, start: q.start }); for (const a of need2) { const x = r.get(a.id); a.f ??= a.s != null ? C.get(a.cal).add(a.s, a.durH * HOUR) : x.ef; a.s ??= x.es; } }
  for (const [nw, o] of ren) { for (const k of Object.keys(q.binds)) q.binds[k].forEach(b => { if (b.a === o) b.a = nw; }); for (const e of q.events) if (e.act === o) e.act = nw; for (const b of q.bookings) if (b.act === o) b.act = nw; (q.alias ||= {})[o] = nw; }
  const diff = diffActs(p.acts, next); q.acts = next; q.bookings = q.bookings.filter(b => ids.has(b.act)); q.authored = true; if (imp.dataDate) q.reportingDate = imp.dataDate;
  if (imp.baseline && Object.keys(imp.baseline).length) q.baselines.push({ id: uid('BL'), name: 'Baseline from ' + (file?.name || imp.source), ts: Date.now(), by: 'Import', dates: imp.baseline });
  for (const e of imp.events || []) if (!q.events.some(x => x.act === e.act && x.type === e.type && x.eff === e.eff)) q.events.push({ id: uid('E'), src: imp.source, ...e });
  if (file) { file.id = uid('FILE'); q.files.push(file); } q.unmapped = imp.unmapped || []; q.name = q.name || imp.name;
  addRev(q, `Imported ${file?.name || imp.source}`, who, file?.id || null, diff);
  for (const k of Object.keys(p)) delete p[k]; Object.assign(p, q); return diff;
}

/** Append a site report. Both the effective time and the time it was recorded are kept. */
export function report(p, e, who) {
  const a = p.acts.find(x => x.id === e.act); if (e.type !== 'void' && !a) throw new Error('Choose an activity.');
  need(who, e.type === 'release' ? 'sign' : 'report');
  if (e.type === 'release') { if (!a.insp) throw new Error('Only inspection activities can be released.'); if (!e.criterion || !e.person) throw new Error('A release needs a criterion and the name of the authorised person.'); if (e.decision === 'accept') { const last = p.events.filter(x => x.act === a.id && x.type === 'inspection' && x.eff <= e.eff).sort((x, y) => x.eff - y.eff).pop(); if (!last || last.result !== 'pass') throw new Error('The latest inspection has not passed, so it cannot be accepted.'); } }
  if (e.eff == null || isNaN(e.eff)) throw new Error('Enter the date and time this happened.');
  const x = { id: uid('E'), rec: Date.now(), by: who.name || ROLES[who.role][0], src: 'Site report', ...e }; if (x.eff > x.rec) x.rec = x.eff;
  p.events.push(x); log(p, who, `${e.type === 'release' ? (e.decision === 'accept' ? 'Signed release for' : 'Rejected') : 'Reported ' + e.type + ' for'} ${e.act || e.ref}`, x.rec); return x;
}

export const conceptOf = p => concept(p.req);
/** Object list and links for the scene: concept or IFC geometry, generated links, then the planner's overrides. */
export function model(p) {
  const c = p.ifc ? { objs: p.ifc.objs, binds: [], layout: layout(p.req) } : concept(p.req), ids = new Set(p.acts.map(a => a.id)), by = new Map(c.objs.map(o => [o.id, []]));
  for (const b of c.binds) { const a = ids.has(b.a) ? b.a : p.alias?.[b.a]; if (a && ids.has(a)) by.get(b.o)?.push({ ...b, a, src: 'generated' }); }
  for (const [o, l] of Object.entries(p.binds)) if (by.has(o)) by.set(o, l.filter(b => ids.has(b.a)));
  const objs = c.objs.filter(o => !p.objEdits[o.id]?.hide).map(o => { const e = p.objEdits[o.id]; return e ? { ...o, p: o.p.map((v, i) => v + (e.d?.[i] || 0)), s: o.s.map((v, i) => v * (e.k?.[i] || 1)), name: e.name || o.name } : o; });
  return { objs, by, layout: c.layout };
}
export const serialise = p => JSON.stringify(p);
export function restore(s) { const p = typeof s === 'string' ? JSON.parse(s) : s; if (p?.v !== 1 || !Array.isArray(p.acts)) throw new Error('This is not a project file from this application.'); return p; }
export { progressFrom, dayKey, assumptions };
