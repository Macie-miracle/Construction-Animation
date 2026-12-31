// Microsoft Project XML (MSPDI). Also written by ProjectLibre, Asta Powerproject and Bentley SYNCHRO.
import { parseLocal, WEEK } from '../engine/time.js';
import { parseXML } from './xml.js';
const LT = ['FF', 'FS', 'SF', 'SS'], CON = { 2: 'MSO', 3: 'MFO', 4: 'SNET', 5: 'SNLT', 6: 'FNET', 7: 'FNLT' };
export const isoH = s => { const m = String(s).match(/^-?P(?:(\d+)D)?T?(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?/); return m ? (+(m[1] || 0) * 24 + +(m[2] || 0) + (m[3] || 0) / 60 + (m[4] || 0) / 3600) * (s[0] === '-' ? -1 : 1) : 0; };
const HM = s => { const [h, m] = s.split(':'); return +h * 60 + +m; };
export function parseMSPDI(text, tz) {
  const pr = parseXML(text).one('Project'); if (!pr || !pr.one('Tasks')) throw new Error('This XML is not a Microsoft Project export (no Project/Tasks element).');
  const D = s => /^\d{4}/.test(s) && s.slice(0, 4) !== '1984' ? parseLocal(s.slice(0, 19), tz) : null, issues = [], unmapped = [];
  const wt = n => (n?.one('WorkingTimes')?.all('WorkingTime') || []).filter(w => w.get('FromTime')).map(w => [HM(w.get('FromTime')), HM(w.get('ToTime')) || 1440]);
  const raw = (pr.one('Calendars')?.all('Calendar') || []).map(c => ({ c, uid: c.get('UID') })), build = ({ c, uid }, depth = 0) => {
    const bu = c.get('BaseCalendarUID'), b = bu && bu !== '-1' && bu !== uid && depth < 5 ? raw.find(x => x.uid === bu) : null, base = b ? build(b, depth + 1) : null, week = base ? structuredClone(base.week) : WEEK([]), exceptions = base ? structuredClone(base.exceptions) : {};
    const addEx = (n, name) => { const p = n.one('TimePeriod'), a = p?.get('FromDate').slice(0, 10), z = p?.get('ToDate').slice(0, 10); if (!a) return; for (let d = Date.parse(a), k = 0; d <= Date.parse(z) && k++ < 400; d += 864e5) exceptions[new Date(d).toISOString().slice(0, 10)] = { name: name || 'Calendar exception', hours: n.get('DayWorking') === '1' ? wt(n) : [] }; };
    for (const d of c.one('WeekDays')?.all('WeekDay') || []) { const t = +d.get('DayType'); if (t >= 1 && t <= 7) week[t - 1] = d.get('DayWorking') === '1' ? wt(d) : []; else if (t === 0) addEx(d); }
    for (const e of c.one('Exceptions')?.all('Exception') || []) { if (+e.get('Type') > 1) issues.push({ sev: 'warning', code: 'recurring-exception', msg: `The repeating exception “${e.get('Name')}” was applied to its date range only.` }); addEx(e, e.get('Name')); }
    return { id: 'MSP-' + uid, name: c.get('Name'), week, exceptions };
  };
  const used = new Set([pr.get('CalendarUID'), ...pr.one('Tasks').all('Task').map(t => t.get('CalendarUID'))]), cals = raw.filter(x => used.has(x.uid) || x.c.get('IsBaseCalendar') === '1').map(x => build(x)).filter(c => Object.values(c.week).some(d => d.length)), dc = 'MSP-' + pr.get('CalendarUID'); cals.sort((a, b) => (b.id === dc) - (a.id === dc));
  const rs = new Map((pr.one('Resources')?.all('Resource') || []).map(r => [r.get('UID'), r.get('Name')])), as = new Map(); for (const a of pr.one('Assignments')?.all('Assignment') || []) { const n = rs.get(a.get('ResourceUID')); if (n) (as.get(a.get('TaskUID')) || as.set(a.get('TaskUID'), []).get(a.get('TaskUID'))).push(n); }
  const attr = new Map((pr.one('ExtendedAttributes')?.all('ExtendedAttribute') || []).map(e => [e.get('FieldID'), e.get('Alias') || e.get('FieldName')])), idField = [...attr].find(([, n]) => /activity id|stable id/i.test(n))?.[0];
  const T = pr.one('Tasks').all('Task').filter(t => t.get('UID') !== '0' && t.get('IsNull') !== '1'), key = t => t.all('ExtendedAttribute').find(e => e.get('FieldID') === idField)?.get('Value') || t.get('UID'), code = new Map(T.map(t => [t.get('UID'), key(t)])), dataDate = D(pr.get('StatusDate')), path = [], acts = [], events = [], baseline = {}; let elapsed = 0;
  for (const t of T) {
    const lv = +t.get('OutlineLevel') || 1, name = t.get('Name'); path.length = Math.max(0, lv - 1); if (t.get('Summary') === '1') { path[lv - 1] = name; continue; }
    const id = key(t), ms = t.get('Milestone') === '1', durH = isoH(t.get('Duration')), fmtN = +t.get('DurationFormat'), el = [4, 6, 8, 10, 12, 20].includes(fmtN), ct = CON[+t.get('ConstraintType')]; if (el) elapsed++;
    acts.push({ id, name, wbs: path.filter(Boolean).join('/') || 'Schedule', s: D(t.get('Start')), f: D(t.get('Finish')), durH, cal: el ? '24H' : t.get('CalendarUID') && t.get('CalendarUID') !== '-1' ? 'MSP-' + t.get('CalendarUID') : dc, ms: ms || undefined, res: as.get(t.get('UID')), links: t.all('PredecessorLink').map(l => { const f = +l.get('LagFormat'); if (f === 19 || f === 20) issues.push({ sev: 'warning', code: 'percent-lag', act: id, msg: `${id} uses a percentage lag. It was read as zero lag.` }); return { p: code.get(l.get('PredecessorUID')) || 'UID ' + l.get('PredecessorUID'), t: LT[+l.get('Type')] || 'FS', lag: f === 19 || f === 20 ? 0 : (+l.get('LinkLag') || 0) / 600, ...([4, 6, 8, 10, 12].includes(f) ? { lagCal: '24H' } : {}) }; }), ...(ct && D(t.get('ConstraintDate')) ? { con: { type: ct, ts: D(t.get('ConstraintDate')) } } : {}) });
    const b = t.one('Baseline'); if (b && D(b.get('Start')) && D(b.get('Finish'))) baseline[id] = [D(b.get('Start')), D(b.get('Finish'))];
    const s0 = D(t.get('ActualStart')), f0 = D(t.get('ActualFinish')), rec = dataDate ?? f0 ?? s0; if (s0 != null) events.push({ act: id, type: 'start', eff: s0, rec: Math.max(rec, s0) }); if (f0 != null) events.push({ act: id, type: 'finish', eff: f0, rec: Math.max(rec, f0) }); else if (s0 != null && dataDate && +t.get('PercentComplete') > 0) events.push({ act: id, type: 'progress', pct: +t.get('PercentComplete'), eff: dataDate, rec: dataDate });
  }
  if (!idField) issues.push({ sev: 'warning', code: 'id', msg: 'No “Activity ID” custom field was found, so Microsoft Project unique IDs are used as stable IDs.' });
  const splits = T.filter(t => t.deep('TimephasedData').length).length; if (splits) unmapped.push(`Timephased data on ${splits} tasks`); const ex = [...attr].filter(([k]) => k !== idField).map(([, n]) => n); if (ex.length) unmapped.push('Custom fields: ' + ex.join(', ')); if (elapsed) issues.push({ sev: 'info', code: 'elapsed', msg: `${elapsed} tasks use elapsed durations and follow the 24-hour calendar.` });
  return { source: 'Microsoft Project XML', name: pr.get('Title') || pr.get('Name'), acts, cals, events, baseline, dataDate, issues, unmapped };
}
