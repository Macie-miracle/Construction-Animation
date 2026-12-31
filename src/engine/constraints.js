// Site rules and what each one is doing to the plan.
import { conflicts, actState, isHold, STATUS } from './state.js';
import { fmt, fmtDur, DAY, HOUR, dayKey } from './time.js';

export const RULE_TYPES = { inspection: 'Inspection hold', booking: 'Shared resource', route: 'Occupied route', fall: 'Utility connection', delivery: 'Delivery', window: 'Weather, outage or access window', gate: 'Approval required', calendar: 'Calendar closure', info: 'Missing information' };

/** Evaluate every rule against the context's dates. Returns items with the consequence spelled out. */
export function evaluate(ctx, t, st) {
  const { project, tz, dates, map } = ctx, out = [], N = id => map.get(id)?.name || id, S = id => st?.get(id) || (map.has(id) ? actState(ctx, map.get(id), t) : { st: 'todo' });
  for (const a of ctx.acts) if (a.insp && isHold(S(a.id).st)) {
    const s = S(a.id), inc = (ctx.succ.get(a.id) || []).map(x => x.id);
    out.push({ id: 'I-' + a.id, type: 'inspection', sev: 'hard', live: true, title: `${a.name}: ${STATUS[s.st][0].toLowerCase()}`, zone: a.zone, acts: [a.id, ...inc], source: 'Inspection and test plan', owner: ctx.crews.get(a.outTrade)?.name || 'Outgoing trade', release: a.crit || 'Signed acceptance', detail: `${s.insp?.note ? s.insp.note + ' ' : ''}Outgoing: ${ctx.crews.get(a.outTrade)?.name || '–'}. Receiving: ${ctx.crews.get(a.inTrade)?.name || '–'}. ${inc.length ? 'Waiting: ' + inc.map(N).join('; ') + '.' : ''}` });
  }
  for (const c of conflicts(ctx)) { const m = project.machines.find(m => m.id === c.res); out.push({ id: `B-${c.res}-${c.a.act}-${c.b.act}`, type: 'booking', sev: 'hard', live: t >= c.s && t < c.f, title: `${c.res} is booked twice`, zone: map.get(c.b.act)?.zone, acts: [c.a.act, c.b.act], res: c.res, from: c.s, to: c.f, source: 'Bookings', owner: ctx.crews.get(m?.crew)?.name || 'Logistics', release: 'Move one booking or assign another machine', detail: `One ${m?.name.toLowerCase() || 'resource'}, two lifts: ${N(c.a.act)} and ${N(c.b.act)}, overlapping ${fmt(c.s, tz)} to ${fmt(c.f, tz, 'time')}.`, pair: c }); }
  for (const r of project.rules) {
    if (r.off) continue; const x = { ...r, live: false };
    if (r.type === 'route') {
      const b = dates.get(r.blocker), e = dates.get(r.affected); if (!b || !e) continue;
      const from = Math.max(b.s, e.s), to = Math.min(b.f, e.f), before = r.order && b.s < e.f && b.f <= e.s;
      if (!(to > from) && !before) { x.clear = true; x.detail = `${N(r.blocker)} and ${N(r.affected)} do not overlap in this schedule.`; }
      else { x.from = before ? b.f : from; x.to = before ? e.f : to; x.live = t >= x.from && t < x.to; x.detail = `${N(r.blocker)} closes the route needed by ${N(r.affected)} from ${fmt(x.from, tz)}. Test a new sequence in a scenario.`; }
      x.acts = [r.blocker, r.affected];
    } else if (r.type === 'fall') {
      const u = project.req.ext.utils.find(u => 'UT-' + u.id === r.zone), up = parseFloat(u?.up), dn = parseFloat(u?.down);
      if (!u || isNaN(up) || isNaN(dn)) { x.detail = 'Both invert levels are needed to check the fall.'; x.sev = 'warning'; }
      else { const need = u.len / (u.fall || 200), have = up - dn; x.clear = have >= need - 1e-9; x.live = !x.clear; x.detail = `Available fall ${have.toFixed(2)} m over ${u.len} m; the specified 1:${u.fall || 200} needs ${need.toFixed(2)} m. ${x.clear ? 'Accepted.' : 'Check the receiving manhole by survey and refer the connection for design review.'}`; }
    } else if (r.type === 'delivery') {
      const d = dates.get(r.delivery), n = dates.get(r.need); if (!d || !n) continue; const eta = r.eta ?? d.f; x.acts = [r.delivery, r.need];
      x.clear = eta <= n.s; x.live = !x.clear && t >= n.s && t < eta; x.from = n.s; x.to = eta; x.detail = x.clear ? `Expected ${fmt(eta, tz)}, ${fmtDur(ctx.C.get('24H').work(eta, n.s) / 3)} before it is needed.`.replace(/, .* before/, `, ${Math.floor((n.s - eta) / DAY)} days before`) : `Expected ${fmt(eta, tz)}, after the planned start of ${N(r.need)} (${fmt(n.s, tz)}).`;
    } else if (r.type === 'window') {
      const hit = r.acts.filter(id => { const d = dates.get(id); return d && d.s < r.to && d.f > r.from; }); x.live = t >= r.from && t < r.to; x.clear = !hit.length;
      const nx = r.acts.map(id => map.get(id)).filter(Boolean)[0], cal = ctx.C.get(nx?.cal); x.detail = `${hit.length ? `${hit.length} ${hit.length > 1 ? 'activities fall' : 'activity falls'} in this period: ${hit.map(N).join('; ')}. ` : 'No planned work falls in this period. '}Next eligible work window: ${fmt(cal.next(r.to), tz)}.${hit.length ? ` Crew left waiting: ${[...new Set(hit.map(id => ctx.crews.get(map.get(id).crew)?.name))].join(', ')}.` : ''}`;
    } else if (r.type === 'gate') { const s = S(r.gate); x.clear = s.st === 'done'; x.live = !x.clear && r.acts.some(id => dates.get(id)?.s <= t); x.acts = [r.gate, ...r.acts]; x.detail = `${N(r.gate)} must be complete before ${r.acts.map(N).join('; ')}. Now: ${STATUS[s.st][0].toLowerCase()}.`; }
    out.push(x);
  }
  const days = new Map(); for (const c of project.cals) for (const [k, e] of Object.entries(c.exceptions || {})) if (!e.hours?.length) (days.get(k) || days.set(k, { name: e.name, cals: [] }).get(k)).cals.push(c);
  for (const [k, e] of [...days].sort()) {
    const c = ctx.C.get(e.cals[0].id), noon = c.next(Date.parse(k + 'T00:00Z') - 12 * HOUR), from = Date.parse(k + 'T00:00Z') - (ctx.C.get('24H').tz ? 0 : 0);
    const tr = ctx.acts.filter(a => e.cals.some(q => q.id === a.cal) && !a.ms && dates.get(a.id)?.s <= from + 5 * HOUR && dates.get(a.id)?.f > from + 5 * HOUR);
    out.push({ id: 'C-' + k, type: 'calendar', sev: 'hard', auto: true, live: dayKey(t, tz) === k, title: `${e.name || 'Closure'}, ${k}`, zone: 'SITE', acts: tr.slice(0, 12).map(a => a.id), source: 'Project calendar', owner: 'Project controls', release: 'Ends with the closure', detail: `Applies to ${e.cals.map(c => c.name).join(' and ')}. ${tr.length} ${tr.length === 1 ? 'activity pauses' : 'activities pause'} and resume at ${fmt(c.next(from + 5 * HOUR), tz)}.` });
  }
  const rank = x => (x.live ? 0 : x.clear ? 4 : 1) + (x.sev === 'hard' ? 0 : 1) + (x.type === 'calendar' ? 1 : 0);
  return out.sort((a, b) => rank(a) - rank(b));
}
