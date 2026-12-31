import { parseXER, parseP6XML } from './p6.js';
import { parseMSPDI } from './mspdi.js';
import { parseCSV, parseXLSX, guessMapping } from './table.js';
export const FORMATS = [
  ['Primavera P6 XER', 'P6 6.x to 24.x text export', 'Activity codes, UDFs, costs, risk and step tables are listed but not used. One project per file.'],
  ['Primavera P6 XML', 'APIBusinessObjects (PMXML)', 'Costs, codes and UDFs are listed but not used. The first project is read.'],
  ['Microsoft Project XML', 'MSPDI, Project 2003 to 2024 and Project for the web exports', 'Percentage lags read as zero. Timephased splits are listed but not used.'],
  ['CSV and XLSX', 'UTF-8 CSV; Excel 2007 or later, first sheet', 'Columns are mapped and previewed before import. Formula results are read as saved.'],
  ['Asta Powerproject, ProjectLibre, Bentley SYNCHRO', 'Export as Microsoft Project XML or P6 XML', 'Native .pp, .pod and .sp files are not read.'],
];
const dec = u8 => { if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8); if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8); try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('windows-1252').decode(u8); } };
/** Detect the format by content. Tables return rows and a suggested mapping; schedule formats return a finished import. */
export function readSchedule(name, u8, tz) {
  if (u8[0] === 0x50 && u8[1] === 0x4b) { const rows = parseXLSX(u8); return { table: true, source: 'XLSX', rows, map: guessMapping(rows[0] || []) }; }
  const t = dec(u8), h = t.slice(0, 4000);
  if (/^ERMHDR/.test(h)) return parseXER(t, tz);
  if (/<\w*:?APIBusinessObjects/.test(h)) return parseP6XML(t, tz);
  if (/^\s*(\uFEFF)?<(\?xml|\w*:?Project)/.test(h)) { if (/schemas\.microsoft\.com\/project|<Project/.test(h)) return parseMSPDI(t, tz); throw new Error('This XML format is not recognised. Export as Microsoft Project XML or Primavera P6 XML.'); }
  if (/\.(mpp|pp|pod|sp|xls)$/i.test(name) || /[\x00-\x08]/.test(h)) throw new Error(`${name} is a native file that cannot be read directly. Export it as Microsoft Project XML, P6 XML, XER, CSV or XLSX.`);
  const rows = parseCSV(t); if (rows.length < 2) throw new Error('This file has no schedule rows.'); return { table: true, source: 'CSV', rows, map: guessMapping(rows[0]) };
}
/** Suggest a crew and zone for imported activities from their names. */
export function enrich(imp, crews, zones) {
  const RX = [['SV', /survey|set.?out/i], ['QA', /inspect/i], ['CM', /commission|test.*(system|integrated)/i], ['LF', /\blifts?\b|elevator/i], ['HV', /duct|hvac|air.?hand|chiller/i], ['FP', /sprinkler|fire/i], ['PL', /plumb|pipe|riser|water serv/i], ['EL', /electric|cable|conduit|light|switch|rough/i], ['EN', /fa[cç]ade|clad|curtain|window|roof/i], ['PT', /partition|ceiling|dry ?wall/i], ['FI', /paint|til(e|ing)|floor finish|door|finish(es|ing)/i], ['UT', /trench|manhole|sewer|drain|utilit/i], ['RL', /road|pav|asphalt|kerb|landscap|sub-?base/i], ['FN', /pil(e|ing)|excavat|found|raft|retention/i], ['FR', /pour|concrete|form ?work|rebar|reinforc|slab|column|strip/i], ['LG', /mobilis|crane|hoarding|demob/i], ['PC', /procure|permit|handover|approval/i]];
  const Z = new Set(zones.map(z => z.id)), byName = new Map(crews.map(c => [c.name.toLowerCase(), c.id])), un = new Set();
  for (const a of imp.acts) {
    if (!a.crew) { const r = (a.res || []).map(x => byName.get(String(x).toLowerCase()) || (crews.some(c => c.id === x) ? x : null)).find(Boolean) || RX.find(([, rx]) => rx.test((a.res || []).join(' ') + ' ' + a.name))?.[0]; if (r) a.crew = r; }
    if (!a.zone || !Z.has(a.zone)) { const s = a.name + ' ' + (a.zone || '') + ' ' + (a.wbs || ''), b = s.match(/basement\s*(\d+)/i), l = s.match(/\b(?:level|floor|L)\s*0*(\d+)\b/i), z = b ? 'B' + b[1] : /ground floor/i.test(s) ? 'L00' : l ? 'L' + l[1].padStart(2, '0') : null; if (z && Z.has(z)) a.zone = z; else if (a.zone) { un.add(a.zone); delete a.zone; } }
    if (/\binspection\b|\bacceptance\b/i.test(a.name) && !a.ms) { a.insp = true; a.crit = 'As the inspection and test plan'; }
  }
  if (un.size) imp.issues.push({ sev: 'info', code: 'zone', msg: `Locations not in this project were placed on the whole site: ${[...un].slice(0, 6).join(', ')}.` }); return imp;
}
