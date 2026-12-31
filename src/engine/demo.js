// Fictional Phnom Penh project used as the opening example and by the acceptance tests.
import { createProject, setCalendars, approveBaseline, commitPlan, editActivity } from './project.js';
import { defaultRequirements } from './generate.js';
import { calendars, parseLocal, HOUR } from './time.js';

export function demoRequirements() {
  const r = defaultRequirements();
  Object.assign(r, { name: 'Tonle Bassac mixed-use tower (fictional)', location: 'Phnom Penh, Cambodia', start: '2027-03-15', target: '2028-01-31', restrictions: 'No heavy deliveries 07:00–09:00 on the east road.', deliveries: 'Façade panels weekly; air-handling plant by mobile crane.', method: 'Curing shall be 72 hours before stripping. Excavation output is taken as 420 m3 per day.' });
  r.ext.start = '2027-08-02'; Object.assign(r.ext.utils[0], { up: 8.6, down: 8.25 }); Object.assign(r.ext.utils[1], { up: 8.6, down: 8.42 });
  r.milestones = [{ name: 'Client target: handover', date: '2028-01-31' }]; return r;
}
export function demoProject(who = { role: 'planner', name: 'Demo planner' }) {
  const p = createProject(demoRequirements(), who), tz = p.tz, T = s => parseLocal(s, tz);
  p.id = 'demo';
  const cals = structuredClone(p.cals); for (const c of cals) c.exceptions['2027-09-06'] = { name: 'Project closure (fictional)', hours: [] };
  setCalendars(p, cals, who);
  // Hold one room's rough-in so that it finishes at the end of Saturday 4 September.
  const C = calendars(p.cals, tz), end = T('2027-09-04T17:00'), room = p.acts.filter(a => a.id.endsWith('-A-RIN') && a.f <= end).sort((a, b) => b.f - a.f)[0];
  editActivity(p, room.id, { con: { type: 'SNET', ts: C.get(room.cal).add(end, -room.durH * HOUR) } }, who);
  p.demoRoom = room.zone; p.demoLevel = room.zone.slice(0, 3);
  // One deliberate double booking of the tower crane.
  const A = new Map(p.acts.map(a => [a.id, a])), lift = p.acts.filter(a => a.id.endsWith('-FRM') && a.s > T('2027-09-07T00:00')).sort((a, b) => a.s - b.s)[0], fac = p.acts.filter(a => /-(FCD|DCT)$/.test(a.id) && a.s < lift.s && a.f > lift.s + 6 * HOUR && a.zone !== lift.zone).sort((a, b) => b.id.endsWith('FCD') - a.id.endsWith('FCD'))[0];
  const off = Math.max(0, C.get(fac.cal).work(fac.s, lift.s) / HOUR); p.bookings.push({ id: 'BK-FCD', user: true, res: 'TC-01', act: fac.id, offH: off, durH: 3, note: fac.id.endsWith('FCD') ? 'Lift façade panels' : 'Lift duct bundles' }); fac.mach.push('TC-01'); (fac.edited ||= {}).mach = true;
  p.machines.push({ id: 'TC-02', name: 'Hired crawler crane', type: 'mobilecrane', crew: 'LG', count: 1 });
  p.rules.push({ id: 'W-RAIN', type: 'window', sev: 'warning', kind: 'weather', title: 'Recorded heavy rain, external works stopped', zone: 'RD-A', acts: ['RA-SUB', 'RA-SBB', 'RB-SUB', 'U2-TRN'], from: T('2027-08-19T13:00'), to: T('2027-08-19T17:00'), source: 'Site diary', owner: 'Roads and landscaping', release: 'Formation inspected and dry' },
    { id: 'W-PWR', type: 'window', sev: 'warning', kind: 'outage', title: 'Utility operator outage for tie-in', zone: 'UT-1', acts: ['U1-TIE'], from: T('2027-08-20T08:00'), to: T('2027-08-20T12:00'), source: 'Utility operator notice', owner: 'External utilities', release: 'Operator confirms isolation' },
    { id: 'R-EXC', type: 'route', sev: 'warning', title: 'Lifting over the east walkway', zone: 'SITE', blocker: lift.id, affected: fac.id, source: 'Lifting plan', owner: 'Safety', release: 'Walkway closed or lift moved' });
  commitPlan(p, structuredClone(p.acts), who, 'Demo setup'); approveBaseline(p, who, 'Approved baseline'); p.revs = p.revs.slice(-1); p.revs[0].no = 1; p.revs[0].label = 'Demo plan';
  seedReports(p, T); 
  const ins = p.demoRoom + '-INS';
  p.scenarios.push({ id: 'SC-1', name: 'Reinspect Wednesday 08:00', actuals: false, changes: [{ k: 'reinspect', act: ins, ts: T('2027-09-08T08:00') }] },
    { id: 'SC-2', name: 'Level tower crane TC-01', actuals: false, changes: [{ k: 'level', res: ['TC-01'] }] },
    { id: 'SC-3', name: 'Compaction A released Friday', actuals: true, changes: [{ k: 'reinspect', act: ins, ts: T('2027-09-08T08:00') }, { k: 'hold', act: 'RA-CMP', ts: T('2027-09-10T15:00') }] });
  const t0 = Date.now(); p.log = [{ ts: t0, who: 'Demo', role: 'planner', what: 'Fictional project created with a baseline, reports and three scenarios' }];
  return p;
}
function seedReports(p, T) {
  const cut = T('2027-09-07T17:00'); p.reportingDate = cut; let n = 0; const E = p.events, room = p.demoRoom, F = room + '-INS';
  const ev = (o, late = 1) => E.push({ id: 'E' + ++n, src: 'Daily site report', by: 'Site lead', ...o, rec: o.rec ?? o.eff + late * HOUR });
  const skip = new Set([F, 'RA-CMP']); for (let k = 0; k < 40; k++) for (const a of p.acts) if (a.links.some(l => skip.has(l.p))) skip.add(a.id); // nothing downstream of an open hold has happened
  const quiet = p.acts.filter(a => a.id.endsWith('-WPF') && a.f < cut).slice(-1)[0]?.id;
  const REL = (a, eff) => ev({ act: a.id, type: 'release', decision: 'accept', eff, area: a.zone, outTrade: a.outTrade, inTrade: a.inTrade, rev: 'C02', criterion: a.crit, evidence: 'Checklist and photos', defectOwner: '', person: 'S. Demo (release authority)', src: 'Signed release' }, .25);
  for (const a of p.acts) {
    if (a.target || skip.has(a.id) || a.s > cut) continue; if (a.id === quiet) continue;
    if (a.insp) { if (a.f > cut) continue; ev({ act: a.id, type: 'inspection', result: 'pass', eff: a.f, note: '' }, 0); REL(a, a.f); continue; }
    ev({ act: a.id, type: 'start', eff: a.s });
    if (a.f <= cut) ev({ act: a.id, type: 'finish', eff: a.f, ...(a.qty ? { qty: a.qty } : {}) });
    else if (!a.ms) { const k = Math.max(.05, Math.min(.95, (cut - a.s) / (a.f - a.s) * .9)); ev({ act: a.id, type: 'progress', eff: cut - 2 * HOUR, ...(a.qty ? { qty: Math.round(a.qty * k * 10) / 10 } : { pct: Math.round(k * 100) }) }); }
  }
  ev({ act: F, type: 'inspection', result: 'fail', eff: T('2027-09-07T09:00'), rec: T('2027-09-07T09:20'), note: 'Two duct hangers missing and one sprinkler branch not labelled.', evidence: 'Photo set 114', src: 'Inspection record', defectOwner: 'HVAC' });
  const pr = p.acts.find(a => a.id === 'RA-SBB'), cm = p.acts.find(a => a.id === 'RA-CMP');
  if (cm.f <= cut) ev({ act: 'RA-CMP', type: 'inspection', result: 'fail', eff: cm.f, note: 'Field density below the specified value at chainage 20–30 m.', evidence: 'Density test 7', src: 'Laboratory report', defectOwner: 'Roads and landscaping' }, 3);
  // A quantity report that reached the office five days late.
  const late = p.acts.find(a => a.id.endsWith('-DCT') && a.s < T('2027-08-27T00:00') && a.f > T('2027-08-28T17:00')) || pr;
  if (late && late.qty) ev({ act: late.id, type: 'progress', eff: Math.min(late.f - HOUR, T('2027-08-27T17:00')), rec: T('2027-09-01T10:00'), qty: Math.round(late.qty * .8), note: 'Backdated quantity, recorded late', src: 'Quantity survey' });
  p.lateEvent = E[E.length - 1].id;
}
