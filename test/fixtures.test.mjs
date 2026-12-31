// The five acceptance fixtures from the build brief, run against the engine.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { demoProject } from '../src/engine/demo.js';
import * as P from '../src/engine/project.js';
import { defaultRequirements } from '../src/engine/generate.js';
import { makeContext, siteState, actState, objectState, blockers, conflicts, resourceState, events } from '../src/engine/state.js';
import { compare, trace, runForecast } from '../src/engine/scenario.js';
import { evaluate } from '../src/engine/constraints.js';
import { parseLocal, isoLocal, HOUR, DAY } from '../src/engine/time.js';
import { readSchedule, enrich } from '../src/io/index.js'; import { tableToImport } from '../src/io/table.js';
const tz = 'Asia/Phnom_Penh', T = s => parseLocal(s, tz), I = t => isoLocal(t, tz), who = { role: 'planner', name: 'Test' }, auth = { role: 'authority', name: 'Test authority' };
const A = (p, id) => p.acts.find(a => a.id === id), scene = (p, v, t) => { const c = makeContext(p, v), st = siteState(c, t), m = P.model(p); return JSON.stringify([...m.by].map(([o, b]) => [o, objectState(b, st)])); };

test('1. requirements only: generate, approve, play to handover, change floors', () => {
  const req = defaultRequirements(); Object.assign(req, { start: '2027-03-15' }); req.ext.roads = [{ id: 'A', name: 'Site road', len: 80, width: 8 }]; const p = P.createProject(req, who);
  assert.equal(p.req.bld.storeys, 12); assert.equal(p.req.bld.basements, 1); assert.equal(p.req.ext.utils.length, 2); assert.ok(A(p, 'L11-CON') && A(p, 'B1-CON') && A(p, 'RA-PAV') && A(p, 'U2-PIP'));
  assert.ok(p.acts.every(a => a.ms || a.basis)); P.editActivity(p, 'RA-PAV', { durH: 40 }, who); const road = structuredClone(A(p, 'RA-PAV'));
  const q = structuredClone(p.req); q.bld.storeys = 9; const d = P.regenerate(p, q, who); assert.ok(!A(p, 'L09-CON') && A(p, 'L08-CON')); assert.ok(d.removed.every(a => !/^(R|U)/.test(a.id))); assert.deepEqual(A(p, 'RA-PAV'), road);
  q.bld.storeys = 12; P.regenerate(p, q, who); P.approveBaseline(p, who); assert.equal(p.draft, false);
  const c = makeContext(p, { mode: 'planned' }), s0 = siteState(c, c.lo - 1), s1 = siteState(c, A(p, 'C-HND').f); assert.ok([...s0.values()].every(s => s.st === 'todo')); assert.equal(s1.get('C-HND').st, 'done'); assert.ok(p.acts.filter(a => !a.target).every(a => s1.get(a.id).st === 'done'));
  let n = 0; for (let t = c.lo; t < c.hi; t += 5 * DAY) { const k = [...siteState(c, t).values()].filter(s => s.st === 'done').length; assert.ok(k >= n); n = k; }
});
test('2. exact pause and calendar', () => {
  const p = demoProject(), r = p.demoRoom, c = makeContext(p, { mode: 'planned' }), rin = A(p, r + '-RIN'), ins = A(p, r + '-INS'), cei = A(p, r + '-CEI'), t = T('2027-09-07T08:30');
  assert.equal(I(rin.f), '2027-09-04T17:00'); assert.equal(I(ins.s), '2027-09-07T08:00'); assert.equal(I(ins.f), '2027-09-07T09:00'); assert.equal(ins.crew, 'QA'); assert.equal(I(cei.s), '2027-09-07T09:00');
  const st = siteState(c, t), m = P.model(p); assert.equal(st.get(ins.id).st, 'active'); const ceil = m.objs.filter(o => o.t === 'ceiling' && o.zone === r); assert.equal(ceil.length, 6); assert.ok(ceil.every(o => objectState(m.by.get(o.id), st).vis === 0));
  assert.match(blockers(c, ins, T('2027-09-06T10:00'))[0].text, /closure.*7 Sep 2027, 08:00/i); assert.equal(actState(c, ins, T('2027-09-07T09:00')).st, 'done');
  const lunch = actState(c, cei, T('2027-09-07T12:30')); assert.equal(lunch.st, 'paused'); assert.equal(lunch.frac, actState(c, cei, T('2027-09-07T12:00')).frac);
  assert.equal(scene(p, { mode: 'planned' }, t), (scene(p, { mode: 'planned' }, t + 90 * DAY), scene(p, { mode: 'planned' }, t)));
});
test('3. failure, reinspection and float', () => {
  const p = demoProject(), r = p.demoRoom, v = { mode: 'reported' }, t = T('2027-09-07T14:00'); let c = makeContext(p, v), st = siteState(c, t);
  assert.equal(actState(c, A(p, r + '-INS'), T('2027-09-07T08:59')).st, 'unreported'); assert.equal(st.get(r + '-INS').st, 'failed'); assert.notEqual(st.get(r + '-CEI').st, 'active'); assert.ok([...st].some(([id, s]) => s.st === 'active' && !id.startsWith(r)), 'other rooms continue');
  const k = compare(p, 'SC-1'), ce = k.rows.find(x => x.a.id === r + '-CEI'); assert.equal(I(ce.o.es), '2027-09-07T09:00'); assert.equal(I(ce.n.es), '2027-09-08T09:00'); assert.equal(ce.delay / HOUR, 8); assert.ok(ce.left > 0); assert.equal(k.finish.n, k.finish.o); assert.equal(k.milestones.find(m => m.a.id === 'C-HND').n, A(p, 'C-HND').f); assert.deepEqual(trace(k, r + '-PNT'), [r + '-INS-R1', r + '-CEI', r + '-PNT']); assert.ok(k.proceed.length);
  const f = runForecast(p, null); assert.equal(f.map.get(r + '-CEI').es, Infinity); assert.ok(f.map.unresolved);
  p.reportingDate = T('2027-09-09T17:00'); const rel = { act: r + '-INS', type: 'release', decision: 'accept', eff: T('2027-09-08T09:10'), criterion: 'All defects closed', person: 'A. Signer' };
  assert.throws(() => P.report(p, rel, auth), /not passed/); P.report(p, { act: r + '-INS', type: 'inspection', result: 'pass', eff: T('2027-09-08T09:00'), rec: T('2027-09-08T09:05') }, { role: 'lead' });
  assert.equal(actState(makeContext(p, v), A(p, r + '-INS'), T('2027-09-08T10:00')).st, 'awaiting'); assert.throws(() => P.report(p, rel, { role: 'planner' }), /Release authority/); P.report(p, { ...rel, rec: T('2027-09-08T09:15') }, auth);
  assert.equal(actState(makeContext(p, v), A(p, r + '-INS'), T('2027-09-08T10:00')).st, 'done'); assert.equal(actState(makeContext(p, v), A(p, r + '-INS'), T('2027-09-07T14:00')).st, 'failed');
});
test('4. shared plant and external works', () => {
  const p = demoProject(), c = makeContext(p, { mode: 'planned' }), k = conflicts(c); assert.equal(k.length, 1); assert.equal(k[0].res, 'TC-01'); assert.notEqual(A(p, k[0].a.act).zone, A(p, k[0].b.act).zone);
  const t = k[0].s + HOUR, rs = resourceState(c, t, siteState(c, t)); assert.equal(rs.get('TC-01').booked.length, 2); assert.equal([...rs.keys()].filter(x => x === 'TC-01').length, 1);
  const lv = compare(p, 'SC-2'); assert.ok(lv.moves.length && lv.rows.length && lv.notes.some(n => /priority/i.test(n))); p.scenarios.push({ id: 'X', name: 'swap', changes: [{ k: 'res', act: k[0].b.act, from: 'TC-01', to: 'TC-02' }] }); assert.equal(conflicts(makeContext(p, { mode: 'forecast', scenario: 'X' })).length, 0);
  const r = makeContext(p, { mode: 'reported' }), now = T('2027-09-07T14:00'), st = siteState(r, now); assert.equal(st.get('RA-CMP').st, 'failed'); assert.equal(st.get('RA-PAV').frac, 0); assert.equal(st.get('RB-PAV').st, 'done');
  const m = P.model(p), vis = id => objectState(m.by.get(id), st).vis; assert.equal(vis('RA-asphalt-0'), 0); assert.equal(vis('RB-asphalt-0'), 1); const ev = evaluate(r, now, st); assert.ok(ev.some(x => x.type === 'inspection' && x.acts.includes('RA-PAV') && x.live)); assert.ok(ev.some(x => x.type === 'fall' && x.zone === 'UT-2' && x.live));
});
const load = f => new Uint8Array(readFileSync(new URL('../samples/' + f, import.meta.url)));
const imp = (f, p) => { const x = readSchedule(f, load(f), tz); return enrich(x.table ? tableToImport(x.rows, x.map, tz, { source: x.source }) : x, p.crews, p.zones); };
test('5. versions, history and round trip', () => {
  const p = demoProject(); P.commitImport(p, imp('schedule.csv', p), who, { replace: true, file: { name: 'schedule.csv' } }); P.approveBaseline(p, who, 'BL'); const bl = JSON.stringify(p.baselines), id = 'RB-LND', links = P.model(p).by.get('RB-TRE-0'), crew = A(p, id).crew, s0 = A(p, id).s;
  p.binds['RB-TRE-1'] = [{ o: 'RB-TRE-1', a: id, r: 'in', f: [0, 1], src: 'manual' }]; const d = P.commitImport(p, imp('schedule-revision-2.csv', p), who, { file: { name: 'schedule-revision-2.csv' } });
  assert.equal(A(p, id).name, 'Road section B: soft landscaping and irrigation'); assert.equal(A(p, id).crew, crew); assert.equal(A(p, id).s - s0, 2 * DAY); assert.ok(d.changed.find(x => x.id === id).fields.includes('s')); assert.deepEqual(d.added.map(a => a.id), ['RB-SGN']); assert.deepEqual(d.removed.map(a => a.id), ['RA-LND']); assert.equal(JSON.stringify(p.baselines), bl); assert.deepEqual(P.model(p).by.get('RB-TRE-0'), links); assert.equal(P.model(p).by.get('RB-TRE-1')[0].src, 'manual'); assert.equal(p.files.length, 2);
  const before = JSON.stringify(p); assert.throws(() => P.commitImport(p, imp('schedule-cyclic.csv', p), who), /loop/); assert.equal(JSON.stringify(p), before);
  const q = demoProject(), re = P.restore(P.serialise(q)), t = T('2027-09-07T08:30'); for (const v of [{ mode: 'planned' }, { mode: 'reported' }, { mode: 'forecast', scenario: 'SC-1' }]) assert.equal(scene(re, v, t), scene(q, v, t));
  const e = q.events.find(e => e.id === q.lateEvent), at = e.eff + HOUR; assert.ok(e.rec > at); assert.ok(!events(makeContext(q, { mode: 'reported', asKnown: true }), e.act, at).some(x => x.id === e.id)); assert.ok(events(makeContext(q, { mode: 'reported' }), e.act, at).some(x => x.id === e.id));
});
test('renumbered activities must be resolved by the planner', () => { const p = demoProject(), x = imp('schedule.csv', p); P.commitImport(p, x, who, { replace: true }); const y = structuredClone(imp('schedule.csv', p)); y.acts.find(a => a.id === 'RB-LND').id = 'NEW-1'; assert.deepEqual(P.previewImport(p, y).ambiguous[0].candidates, ['NEW-1']); assert.throws(() => P.commitImport(p, y, who), /renumbered/); P.commitImport(p, y, who, { resolve: { 'RB-LND': 'NEW-1' } }); assert.ok(P.model(p).by.get('RB-TRE-0').some(b => b.a === 'NEW-1')); });
