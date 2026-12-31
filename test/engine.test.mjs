import test from 'node:test'; import assert from 'node:assert/strict';
import { calendars, parseLocal, fmt, HOUR, WEEK, isoLocal } from '../src/engine/time.js';
import { schedule, validate, link } from '../src/engine/cpm.js';
const tz = 'Asia/Phnom_Penh', T = s => parseLocal(s, tz), I = t => isoLocal(t, tz);
const ex = { '2027-09-06': { name: 'Closure', hours: [] } }, cals = [{ id: 'CREW', name: 'Crew', week: WEEK([1, 2, 3, 4, 5, 6]), exceptions: ex }, { id: 'INSP', name: 'Insp', week: WEEK([1, 2, 3, 4, 5]), exceptions: ex }], C = calendars(cals, tz);
const run = (acts, o = {}) => schedule(acts.map(a => ({ cal: 'CREW', ...a, links: (a.links || []).map(link) })), cals, { tz, start: T('2027-08-02T08:00'), ...o });

test('calendar: breaks, weekend and closure', () => {
  const c = C.get('CREW'), i = C.get('INSP');
  assert.equal(I(c.add(T('2027-09-04T16:00'), HOUR)), '2027-09-04T17:00'); assert.equal(I(c.add(T('2027-09-04T16:00'), 2 * HOUR)), '2027-09-07T09:00');
  assert.equal(I(i.next(T('2027-09-04T17:00'))), '2027-09-07T08:00'); assert.equal(c.work(T('2027-09-03T08:00'), T('2027-09-07T12:00')) / HOUR, 20);
  assert.equal(c.isWork(T('2027-09-03T12:30')), false); assert.equal(I(c.add(T('2027-09-07T09:00'), -2 * HOUR)), '2027-09-04T16:00');
});
test('calendar: add and work agree in both directions', () => { const c = C.get('CREW'); for (let k = 1; k < 400; k += 7) { const s = c.next(T('2027-08-02T08:00') + k * 5 * HOUR), f = c.add(s, k * HOUR); assert.equal(c.work(s, f), k * HOUR); assert.equal(c.next(c.add(f, -k * HOUR)), s); } });
test('calendar: daylight saving zone keeps wall-clock hours', () => { const z = 'Europe/London', d = calendars([{ id: 'A', week: WEEK([1, 2, 3, 4, 5]), exceptions: {} }], z).get('A'); assert.equal(isoLocal(d.add(parseLocal('2027-03-26T16:00', z), 2 * HOUR), z), '2027-03-29T09:00'); });
test('links: FS, SS, FF, SF with leads and lags', () => {
  const r = run([{ id: 'A', durH: 16 }, { id: 'B', durH: 8, links: ['A'] }, { id: 'C', durH: 8, links: ['A:SS+4'] }, { id: 'D', durH: 8, links: ['A:FF+2'] }, { id: 'E', durH: 8, links: ['A:SF+12'] }, { id: 'F', durH: 8, links: ['A-4'] }, { id: 'G', durH: 8, links: ['A+24h24'] }]);
  assert.equal(I(r.get('B').es), '2027-08-04T08:00'); assert.equal(I(r.get('C').es), '2027-08-02T13:00'); assert.equal(I(r.get('D').ef), '2027-08-04T10:00'); assert.equal(I(r.get('E').ef), '2027-08-03T12:00'); assert.equal(I(r.get('F').es), '2027-08-03T13:00'); assert.equal(I(r.get('G').es), '2027-08-05T08:00');
});
test('float, critical path, constraints, splits and windows', () => {
  const r = run([{ id: 'A', durH: 8 }, { id: 'B', durH: 24, links: ['A'] }, { id: 'C', durH: 8, links: ['A'] }, { id: 'D', durH: 8, links: ['B', 'C'] }]);
  assert.equal(r.get('C').tf / HOUR, 16); assert.ok(r.get('B').crit && !r.get('C').crit);
  assert.equal(I(run([{ id: 'A', durH: 8, con: { type: 'SNET', ts: T('2027-08-05T08:00') } }]).get('A').es), '2027-08-05T08:00');
  assert.equal(run([{ id: 'A', durH: 16, con: { type: 'FNLT', ts: T('2027-08-02T17:00') } }]).get('A').tf / HOUR, -8);
  assert.equal(I(run([{ id: 'A', durH: 16, splits: [{ atH: 8, gapH: 8 }] }]).get('A').ef), '2027-08-04T17:00');
  const w = run([{ id: 'A', durH: 8 }], { windows: [{ acts: ['A'], from: T('2027-08-02T10:00'), to: T('2027-08-02T15:00'), label: 'Rain' }] }).get('A'); assert.equal(I(w.es), '2027-08-02T15:00'); assert.equal(w.driver.con, 'Rain');
});
test('an unknown release leaves dependants unresolved and others moving', () => { const r = run([{ id: 'A', durH: 8 }, { id: 'B', durH: 8, links: ['A'] }, { id: 'C', durH: 8 }], { holds: { A: null } }); assert.equal(r.get('B').es, Infinity); assert.ok(isFinite(r.get('C').ef)); assert.ok(r.unresolved); });
test('validation: duplicates, missing predecessors, cycles, dates, calendars', () => {
  const a = (id, o = {}) => ({ id, name: id, durH: 8, s: T('2027-08-02T08:00'), f: T('2027-08-02T17:00'), links: [], cal: 'CREW', ...o });
  const codes = l => validate(l, cals, { tz }).map(i => i.code);
  assert.ok(codes([a('A'), a('A')]).includes('duplicate-id')); assert.ok(codes([a('A', { links: [{ p: 'Z', t: 'FS' }] })]).includes('missing-predecessor')); assert.ok(codes([a('A', { links: [{ p: 'B' }] }), a('B', { links: [{ p: 'A' }] })]).includes('cycle'));
  assert.ok(codes([a('A', { s: null, f: null, durH: null })]).includes('unresolved-date')); assert.ok(codes([a('A', { s: T('2027-08-01T08:00') })]).includes('calendar-conflict')); assert.ok(codes([a('A'), a('B')]).includes('no-logic'));
});
test('5,000 activities schedule quickly', () => { const l = Array.from({ length: 5000 }, (_, i) => ({ id: 'T' + i, durH: 8 + i % 5 * 4, links: i > 20 ? ['T' + (i - 20), 'T' + (i - 7)] : [] })), t = performance.now(); run(l); const ms = performance.now() - t; assert.ok(ms < 3000, ms + ' ms'); });
test('the generator handles every scope and size', async () => {
  const { defaultRequirements } = await import('../src/engine/generate.js'), P = await import('../src/engine/project.js'), { makeContext, siteState, resourceState, summary } = await import('../src/engine/state.js'), { evaluate } = await import('../src/engine/constraints.js');
  for (const scope of ['both', 'building', 'infrastructure']) for (const [storeys, basements, zones] of [[1, 0, ['A']], [3, 3, ['A', 'B', 'C']], [30, 1, ['A', 'B']]]) {
    const r = defaultRequirements(); r.scope = scope; Object.assign(r.bld, { storeys, basements, zones }); if (scope !== 'building') { r.ext.roads.push({ id: 'C', name: 'C', len: 30, width: 6 }); if (storeys === 1) r.ext.utils = []; }
    const p = P.createProject(r), c = makeContext(p, { mode: 'planned' }), m = P.model(p); assert.ok(m.objs.every(o => m.by.get(o.id).length), 'unlinked objects'); assert.ok(m.objs.every(o => o.p.every(isFinite) && o.s.every(v => v > 0)));
    for (const k of [0, .3, .7, 1]) { const t = c.lo + (c.hi - c.lo) * k, st = siteState(c, t); resourceState(c, t, st); summary(c, t, st); evaluate(c, t, st); }
    const mid = p.acts.filter(a => !a.ms && !a.links.length).map(a => a.id); assert.deepEqual(mid, []); assert.equal(siteState(c, p.acts.find(a => a.id === 'C-HND').f).get('C-OCC').st, 'done');
  }
});
