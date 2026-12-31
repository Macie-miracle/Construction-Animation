// Primavera P6: XER (tab-delimited export) and XML (APIBusinessObjects / PMXML).
import { parseLocal, WEEK } from '../engine/time.js';
import { parseXML } from './xml.js';

const LT = { PR_FS: 'FS', PR_SS: 'SS', PR_FF: 'FF', PR_SF: 'SF', 'Finish to Start': 'FS', 'Start to Start': 'SS', 'Finish to Finish': 'FF', 'Start to Finish': 'SF' };
const CON = { CS_MSOA: 'SNET', CS_MSOB: 'SNLT', CS_MEOA: 'FNET', CS_MEOB: 'FNLT', CS_MANDSTART: 'MSO', CS_MANDFIN: 'MFO', CS_MSO: 'MSO', CS_MEO: 'MFO', 'Start On or After': 'SNET', 'Start On or Before': 'SNLT', 'Finish On or After': 'FNET', 'Finish On or Before': 'FNLT', 'Mandatory Start': 'MSO', 'Mandatory Finish': 'MFO', 'Start On': 'MSO', 'Finish On': 'MFO' };
const HM = s => { const [h, m] = s.split(':'); return +h * 60 + +m; };

/** P6 clndr_data: nested (0||key(args)(children)) blocks. Exception dates are Excel day serials. */
export function parseClndr(txt) {
  const week = WEEK([]), exceptions = {}; let i = 0; const s = txt.replace(/[\x7f\r\n]/g, '');
  const node = () => { // at '('
    i++; let head = ''; while (i < s.length && s[i] !== '(' && s[i] !== ')') head += s[i++];
    const n = { head, args: '', kids: [] }; if (s[i] === '(') { i++; let d = 1, a = ''; while (i < s.length && d) { if (s[i] === '(') d++; if (s[i] === ')') d--; if (d) a += s[i]; i++; } n.args = a; }
    while (i < s.length && s[i] !== ')') { if (s[i] === '(') { i++; while (i < s.length && s[i] !== ')') { if (s[i] === '(') n.kids.push(node()); else i++; } i++; } else i++; } i++; return n;
  };
  const start = s.indexOf('('); if (start < 0) return null; i = start; const root = node();
  const hours = n => n.kids.map(k => { const m = k.args.match(/s\|(\d+:\d+)\|f\|(\d+:\d+)/), r = k.args.match(/f\|(\d+:\d+)\|s\|(\d+:\d+)/); const [a, b] = m ? [m[1], m[2]] : r ? [r[2], r[1]] : []; return a ? [HM(a), HM(b) || 1440] : null; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
  const walk = n => {
    if (/DaysOfWeek/.test(n.head)) for (const d of n.kids) { const k = +d.head.split('||')[1]; if (k >= 1 && k <= 7) week[k - 1] = hours(d); }
    else if (/Exceptions/.test(n.head)) for (const d of n.kids) { const m = d.args.match(/d\|(\d+)/); if (m) exceptions[new Date(Date.UTC(1899, 11, 30) + m[1] * 864e5).toISOString().slice(0, 10)] = { name: 'P6 calendar exception', hours: hours(d) }; }
    else n.kids.forEach(walk);
  }; walk(root); return { week, exceptions };
}

export function parseXER(text, tz) {
  const T = {}; let cur = null, ver = '';
  for (const line of text.split(/\r?\n/)) {
    const c = line.split('\t');
    if (c[0] === 'ERMHDR') ver = c[1]; else if (c[0] === '%T') cur = T[c[1].trim()] = { f: [], r: [] }; else if (c[0] === '%F' && cur) cur.f = c.slice(1).map(x => x.trim()); else if (c[0] === '%R' && cur) cur.r.push(Object.fromEntries(cur.f.map((f, i) => [f, c[i + 1] ?? ''])));
  }
  if (!T.TASK) throw new Error('This XER file has no TASK table, so it contains no activities.');
  const issues = [], D = s => parseLocal(s, tz), rows = n => T[n]?.r || [];
  const projs = rows('PROJECT'), pid = projs[0]?.proj_id; if (projs.length > 1) issues.push({ sev: 'warning', code: 'multi-project', msg: `The file holds ${projs.length} projects. Only the first, ${projs[0].proj_short_name}, was read.` });
  const wbsR = new Map(rows('PROJWBS').map(w => [w.wbs_id, w])), wbs = id => { const o = []; for (let w = wbsR.get(id), g = 0; w && g++ < 50; w = wbsR.get(w.parent_wbs_id)) if (w.proj_node_flag !== 'Y') o.unshift(w.wbs_name); return o.join('/') || 'Schedule'; };
  const cals = rows('CALENDAR').map(c => { const d = parseClndr(c.clndr_data || ''); if (!d) issues.push({ sev: 'warning', code: 'calendar', msg: `Calendar ${c.clndr_name} could not be read. Mon–Fri day shifts are used.` }); return { id: 'P6-' + c.clndr_id, name: c.clndr_name, ...(d || { week: WEEK([1, 2, 3, 4, 5]), exceptions: {} }) }; });
  const tasks = rows('TASK').filter(t => !pid || t.proj_id === pid), code = new Map(tasks.map(t => [t.task_id, t.task_code])), rs = new Map(rows('RSRC').map(r => [r.rsrc_id, r])), as = new Map(); let wbsSum = 0;
  for (const r of rows('TASKRSRC')) (as.get(r.task_id) || as.set(r.task_id, []).get(r.task_id)).push(rs.get(r.rsrc_id)?.rsrc_name || r.rsrc_id);
  const links = new Map(); for (const l of rows('TASKPRED')) (links.get(l.task_id) || links.set(l.task_id, []).get(l.task_id)).push({ p: code.get(l.pred_task_id) || 'external-' + l.pred_task_id, t: LT[l.pred_type] || 'FS', lag: +l.lag_hr_cnt || 0 });
  const acts = [], events = [], baseline = {}, dataDate = D(projs[0]?.last_recalc_date);
  for (const t of tasks) {
    if (t.task_type === 'TT_WBS') { wbsSum++; continue; }
    const ms = t.task_type === 'TT_Mile' || t.task_type === 'TT_FinMile', as0 = D(t.act_start_date), af = D(t.act_end_date), s = as0 ?? D(t.early_start_date) ?? D(t.target_start_date), f = af ?? D(t.early_end_date) ?? D(t.target_end_date);
    acts.push({ id: t.task_code, name: t.task_name, wbs: wbs(t.wbs_id), s: s ?? (ms ? f : null), f: f ?? (ms ? s : null), durH: ms ? 0 : +t.target_drtn_hr_cnt || 0, cal: 'P6-' + t.clndr_id, ms: ms || undefined, links: links.get(t.task_id) || [], res: as.get(t.task_id), ...(CON[t.cstr_type] && t.cstr_date ? { con: { type: CON[t.cstr_type], ts: D(t.cstr_date) } } : {}) });
    if (t.target_start_date && t.target_end_date) baseline[t.task_code] = [D(t.target_start_date), D(t.target_end_date)];
    const rec = dataDate ?? af ?? as0; if (as0 != null) events.push({ act: t.task_code, type: 'start', eff: as0, rec: Math.max(rec, as0) }); if (af != null) events.push({ act: t.task_code, type: 'finish', eff: af, rec: Math.max(rec, af) });
    else if (as0 != null && +t.phys_complete_pct > 0 && dataDate) events.push({ act: t.task_code, type: 'progress', pct: +t.phys_complete_pct, eff: dataDate, rec: dataDate });
  }
  const unmapped = Object.keys(T).filter(k => !['TASK', 'TASKPRED', 'PROJWBS', 'CALENDAR', 'PROJECT', 'RSRC', 'TASKRSRC', 'CURRTYPE'].includes(k)).map(k => `Table ${k} (${T[k].r.length} rows)`); if (wbsSum) unmapped.push(`${wbsSum} WBS summary activities`);
  return { source: `Primavera P6 XER ${ver}`.trim(), name: projs[0]?.proj_short_name, acts, cals, events, baseline, dataDate, issues, unmapped };
}

export function parseP6XML(text, tz) {
  const doc = parseXML(text), root = doc.one('APIBusinessObjects'); if (!root) throw new Error('This XML is not a Primavera P6 export (APIBusinessObjects was not found).');
  const pr = root.one('Project') || root.one('BaselineProject'); if (!pr) throw new Error('The P6 XML file contains no project.');
  const D = s => parseLocal(s, tz), issues = [], W = new Map(pr.all('WBS').map(w => [w.get('ObjectId'), w])), wbs = id => { const o = []; for (let w = W.get(id), g = 0; w && g++ < 50; w = W.get(w.get('ParentObjectId'))) o.unshift(w.get('Name')); return o.join('/') || 'Schedule'; };
  const DN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const span = w => { const a = HM(w.get('Start')); let b = HM(w.get('Finish')); if (b % 60 === 59) b++; return [a, b || 1440]; }; // P6 writes finishes as 11:59 for 12:00
  const cals = [...root.all('Calendar'), ...pr.all('Calendar')].map(c => { const week = WEEK([]), exceptions = {}; for (const h of c.one('StandardWorkWeek')?.all('StandardWorkHours') || []) week[DN.indexOf(h.get('DayOfWeek'))] = h.all('WorkTime').filter(w => w.get('Start')).map(span); for (const h of c.one('HolidayOrExceptions')?.all('HolidayOrException') || []) exceptions[h.get('Date').slice(0, 10)] = { name: 'P6 calendar exception', hours: h.all('WorkTime').filter(w => w.get('Start')).map(span) }; return { id: 'P6-' + c.get('ObjectId'), name: c.get('Name'), week, exceptions }; });
  const A = pr.all('Activity'), code = new Map(A.map(a => [a.get('ObjectId'), a.get('Id')])), links = new Map(); for (const l of [...pr.all('Relationship'), ...root.all('Relationship')]) { const k = l.get('SuccessorActivityObjectId'); (links.get(k) || links.set(k, []).get(k)).push({ p: code.get(l.get('PredecessorActivityObjectId')) || 'external-' + l.get('PredecessorActivityObjectId'), t: LT[l.get('Type')] || 'FS', lag: +l.get('Lag') || 0 }); }
  const rs = new Map(root.all('Resource').map(r => [r.get('ObjectId'), r.get('Name')])), as = new Map(); for (const r of pr.all('ResourceAssignment')) { const k = r.get('ActivityObjectId'); (as.get(k) || as.set(k, []).get(k)).push(rs.get(r.get('ResourceObjectId')) || r.get('ResourceObjectId')); }
  const dataDate = D(pr.get('DataDate')), acts = [], events = [], baseline = {};
  for (const a of A) {
    const id = a.get('Id'), ms = /Milestone/.test(a.get('Type')), s0 = D(a.get('ActualStartDate')), f0 = D(a.get('ActualFinishDate')), s = s0 ?? D(a.get('StartDate')) ?? D(a.get('PlannedStartDate')), f = f0 ?? D(a.get('FinishDate')) ?? D(a.get('PlannedFinishDate')), ct = CON[a.get('PrimaryConstraintType')];
    if (/WBS Summary/.test(a.get('Type'))) continue;
    acts.push({ id, name: a.get('Name'), wbs: wbs(a.get('WBSObjectId')), s: s ?? (ms ? f : null), f: f ?? (ms ? s : null), durH: ms ? 0 : +a.get('PlannedDuration') || 0, cal: 'P6-' + a.get('CalendarObjectId'), ms: ms || undefined, links: links.get(a.get('ObjectId')) || [], res: as.get(a.get('ObjectId')), ...(ct ? { con: { type: ct, ts: D(a.get('PrimaryConstraintDate')) } } : {}) });
    const bs = D(a.get('PlannedStartDate')), bf = D(a.get('PlannedFinishDate')); if (bs && bf) baseline[id] = [bs, bf]; const rec = dataDate ?? f0 ?? s0;
    if (s0 != null) events.push({ act: id, type: 'start', eff: s0, rec: Math.max(rec, s0) }); if (f0 != null) events.push({ act: id, type: 'finish', eff: f0, rec: Math.max(rec, f0) }); else if (s0 != null && dataDate && +a.get('PercentComplete') > 0) events.push({ act: id, type: 'progress', pct: +a.get('PercentComplete') * (+a.get('PercentComplete') <= 1 ? 100 : 1), eff: dataDate, rec: dataDate });
  }
  const known = new Set(['Project', 'Calendar', 'Resource', 'Relationship']), seen = {}; for (const k of root.kids) if (!known.has(k.name)) seen[k.name] = (seen[k.name] || 0) + 1; for (const k of pr.kids) if (k.kids.length && !['WBS', 'Activity', 'Relationship', 'Calendar', 'ResourceAssignment'].includes(k.name)) seen[k.name] = (seen[k.name] || 0) + 1;
  return { source: 'Primavera P6 XML', name: pr.get('Name') || pr.get('Id'), acts, cals, events, baseline, dataDate, issues, unmapped: Object.entries(seen).map(([k, n]) => `${k} (${n})`) };
}
