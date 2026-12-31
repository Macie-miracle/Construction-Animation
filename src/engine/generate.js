// Turns project requirements into a draft WBS, activities, logic, durations, crew assignments and a concept model.
// Everything here is a proposal: each activity records the quantity, rate and assumption it came from.
import { link } from './cpm.js';
import { parseLocal, WEEK } from './time.js';

export const CREWS = [
  ['PC', 'Project controls', 'Management', 'Planning manager', 2, ['Tablet'], '#4b5563'],
  ['TC', 'Technical coordination', 'Management', 'BIM coordinator', 2, ['Tablet', 'Drawings'], '#475569'],
  ['SV', 'Survey', 'Management', 'Lead surveyor', 2, ['Total station', 'Laser level'], '#c2410c'],
  ['SF', 'Safety', 'Management', 'Safety manager', 2, ['Gas detector', 'Barriers'], '#b91c1c'],
  ['QA', 'Quality and inspection', 'Management', 'Quality inspector', 1, ['Torch', 'Test instruments'], '#7e22ce'],
  ['LG', 'Logistics', 'Management', 'Logistics lead', 4, ['Pallet truck', 'Radios'], '#a16207'],
  ['FN', 'Foundations', 'Building', 'Groundworks foreman', 8, ['Vibrator', 'Shovels'], '#92400e'],
  ['FR', 'Structural frame', 'Building', 'Frame foreman', 14, ['Rebar tier', 'Vibrator', 'Laser level'], '#9a3412'],
  ['EN', 'Enclosure', 'Building', 'Façade supervisor', 6, ['Suction lifter', 'Drill'], '#0e7490'],
  ['PT', 'Partitions and ceilings', 'Building', 'Drylining foreman', 8, ['Laser level', 'Drill'], '#4d7c0f'],
  ['FI', 'Finishes', 'Building', 'Finishes foreman', 8, ['Spray unit', 'Tile cutter'], '#be185d'],
  ['HV', 'HVAC', 'Specialist', 'HVAC supervisor', 6, ['Duct lift', 'Air flow meter'], '#1d4ed8'],
  ['PL', 'Plumbing', 'Specialist', 'Plumbing supervisor', 5, ['Test pump', 'Pipe threader'], '#0369a1'],
  ['EL', 'Electrical', 'Specialist', 'Electrical supervisor', 7, ['Multimeter', 'Drill'], '#ca8a04'],
  ['FP', 'Fire protection', 'Specialist', 'Fire systems supervisor', 4, ['Test pump', 'Pipe threader'], '#dc2626'],
  ['CC', 'Controls and communications', 'Specialist', 'Controls engineer', 3, ['Laptop', 'Cable tester'], '#6d28d9'],
  ['LF', 'Lifts', 'Specialist', 'Lift installation lead', 4, ['Chain hoist', 'Plumb line'], '#334155'],
  ['UT', 'External utilities', 'External', 'Utilities foreman', 6, ['Pipe laser', 'CCTV crawler', 'Test pump'], '#0f766e'],
  ['RL', 'Roads and landscaping', 'External', 'Roads foreman', 8, ['Compaction gauge', 'Rakes'], '#3f6212'],
  ['CM', 'Commissioning', 'Commissioning', 'Commissioning manager', 4, ['Air flow meter', 'Multimeter', 'Laptop'], '#5b21b6'],
].map(([id, name, group, lead, size, tools, color]) => ({ id, name, group, lead, org: 'To be appointed', size, tools, color, cal: id === 'QA' ? 'INSP' : 'CREW' }));

export const MACHINES = [
  ['TC-01', 'Tower crane', 'towercrane', 'LG'], ['MC-01', 'Mobile crane', 'mobilecrane', 'LG'], ['HO-01', 'Passenger and goods hoist', 'hoist', 'LG'],
  ['EX-01', 'Excavator 1', 'excavator', 'FN'], ['EX-02', 'Excavator 2', 'excavator', 'UT'], ['TR-01', 'Tipper truck 1', 'truck', 'LG'], ['TR-02', 'Tipper truck 2', 'truck', 'LG'],
  ['PR-01', 'Piling rig', 'rig', 'FN'], ['CP-01', 'Concrete pump', 'pump', 'FR'], ['MX-01', 'Concrete mixer', 'mixer', 'FR'],
  ['RO-01', 'Road roller', 'roller', 'RL'], ['PV-01', 'Asphalt paver', 'paver', 'RL'], ['DL-01', 'Delivery truck', 'delivery', 'LG'],
].map(([id, name, type, crew]) => ({ id, name, type, crew, count: 1 }));

export const RATES = [
  ['pile', 'Bored piles', 'no.', 4], ['ret', 'Retention wall', 'm', 12], ['exc', 'Bulk excavation', 'm³', 420], ['raft', 'Raft reinforcement', 't', 9],
  ['form', 'Formwork', 'm²', 280], ['rebar', 'Slab and column reinforcement', 't', 7.5], ['conc', 'Concrete placement', 'm³', 200],
  ['facade', 'Façade panels', 'm²', 95], ['duct', 'Ductwork', 'm', 24], ['pipe', 'Pipework', 'm', 42], ['tray', 'Cable tray', 'm', 30], ['spk', 'Sprinkler pipe', 'm', 38],
  ['part', 'Partitions', 'm²', 64], ['rough', 'Rough-in', 'm²', 110], ['ceil', 'Ceilings', 'm²', 100], ['tile', 'Tiling', 'm²', 24], ['paint', 'Painting', 'm²', 300], ['second', 'Second fix', 'm²', 100],
  ['trench', 'Utility trench', 'm', 14], ['lay', 'Pipe laying', 'm', 15], ['back', 'Backfill', 'm', 15], ['road', 'Road layers', 'm²', 280], ['asph', 'Asphalt', 'm²', 550],
].map(([key, name, unit, rate]) => ({ key, name, unit, rate }));

export function defaultRequirements() {
  return {
    name: 'New project', location: '', scope: 'both', units: 'metric', tz: 'Asia/Phnom_Penh', start: '2027-01-04', target: '',
    site: { w: 150, d: 100 }, access: [{ name: 'Gate 1', x: 75, z: 20 }], milestones: [],
    bld: { w: 30, d: 20, storeys: 12, basements: 1, fh: 3.6, bh: 4, system: 'RC flat slab', zones: ['A', 'B'], x: -20, z: -12 },
    ext: { start: '', roads: [{ id: 'A', name: 'Road section A', len: 60, width: 9 }, { id: 'B', name: 'Road section B', len: 60, width: 9 }],
      utils: [{ id: '1', name: 'Storm drain, west', type: 'Storm drain', len: 60, depth: 2.4, up: null, down: null, fall: 200 }, { id: '2', name: 'Storm drain, east', type: 'Storm drain', len: 60, depth: 2.4, up: null, down: null, fall: 200 }] },
    custom: [], rates: Object.fromEntries(RATES.map(r => [r.key, r.rate])), cureH: 72,
    restrictions: '', deliveries: '', method: '', notes: '',
  };
}
export const defaultCalendars = () => [
  { id: 'CREW', name: 'Crews, Mon–Sat', week: WEEK([1, 2, 3, 4, 5, 6]), exceptions: {} },
  { id: 'INSP', name: 'Inspectors, Mon–Fri', week: WEEK([1, 2, 3, 4, 5]), exceptions: {} },
];

const pad = n => String(n).padStart(2, '0');
export const levelId = l => l < 0 ? 'B' + -l : 'L' + pad(l);
export const levelName = l => l < 0 ? 'Basement ' + -l : l === 0 ? 'Ground floor' : 'Level ' + l;

/** Site layout shared by the activities and the concept model. */
export function layout(req) {
  const b = req.bld, hasB = req.scope !== 'infrastructure', hasX = req.scope !== 'building', zones = [];
  const Z = (id, name, x, z, w, d, y0, y1, lvl) => zones.push({ id, name, x, z, w, d, y0, y1, lvl });
  Z('SITE', 'Whole site', 0, 0, req.site.w, req.site.d, 0, 1, null);
  const pitD = b.basements * b.bh + 1.2, levels = [];
  if (hasB) {
    Z('PIT', 'Excavation and foundations', b.x, b.z, b.w + 4, b.d + 4, -pitD, 0, -b.basements - 1);
    for (let l = -b.basements; l < b.storeys; l++) {
      const h = l < 0 ? b.bh : b.fh, y = l < 0 ? l * b.bh : l * b.fh; levels.push({ l, id: levelId(l), y, h });
      Z(levelId(l), levelName(l), b.x, b.z, b.w, b.d, y, y + h, l);
      if (l >= 0) { const n = b.zones.length, w = b.w / n; b.zones.forEach((q, i) => Z(`${levelId(l)}-${q}`, `${levelName(l)}, room ${q}`, b.x - b.w / 2 + w * (i + .5), b.z, w, b.d, y, y + h, l)); }
    }
    Z('ROOF', 'Roof', b.x, b.z, b.w, b.d, b.storeys * b.fh, b.storeys * b.fh + 3, b.storeys);
  }
  const roads = [], utils = [];
  if (hasX) {
    const rz = req.site.d / 2 - 14, tot = req.ext.roads.reduce((s, r) => s + +r.len, 0); let x = -tot / 2;
    for (const r of req.ext.roads) { roads.push({ ...r, x0: x, z: rz }); Z('RD-' + r.id, r.name, x + r.len / 2, rz, +r.len, +r.width, 0, .6, null); x += +r.len; }
    const totU = req.ext.utils.reduce((s, r) => s + +r.len, 0); x = -totU / 2;
    const uz = rz - Math.max(6, ...req.ext.roads.map(r => r.width / 2 + 3.5));
    for (const u of req.ext.utils) { utils.push({ ...u, x0: x, z: uz }); Z('UT-' + u.id, u.name, x + u.len / 2, uz, +u.len, 2, -u.depth, 0, null); x += +u.len; }
  }
  return { b, hasB, hasX, zones, levels, pitD, roads, utils };
}

/** Requirements -> activities. Durations are quantity ÷ crew output, rounded up to half days. */
export function generateActivities(req) {
  const L = layout(req), { b, hasB, hasX, levels } = L, acts = [], R = { ...Object.fromEntries(RATES.map(r => [r.key, r.rate])), ...req.rates }, tz = req.tz;
  const add = (id, name, wbs, zone, crew, o) => {
    let { q, u, r, d, h, links = [], ...x } = o, basis;
    if (q != null) { const rate = +R[r] || 1; q = Math.round(q * 10) / 10; h = Math.max(4, Math.ceil(q / rate * 2) * 4); basis = `${q} ${u} ÷ ${rate} ${u}/day = ${h / 8} d`; x.qty = q; x.unit = u; x.rateKey = r; }
    else { if (d != null) h = d * 8; basis = x.ms ? 'Milestone' : `Assumed ${h < 8 ? h + ' h' : h / 8 + ' d'}; no quantity supplied`; }
    acts.push({ id, name, wbs, zone, crew, cal: x.insp ? 'INSP' : 'CREW', durH: h || 0, links: links.filter(Boolean).map(link), mach: [], src: 'generated', basis, ...x });
  };
  const I = (id, name, wbs, zone, links, o = {}) => add(id, name, wbs, zone, 'QA', { h: 1, insp: true, links, ...o });
  const area = b.w * b.d, slabV = area * .22, perim = 2 * (b.w + b.d), nb = b.basements, top = b.storeys - 1;
  const G = 'Management and procurement', S = 'Site establishment';
  add('G-START', 'Site possession', G, 'SITE', 'PC', { ms: true, links: [] });
  add('G-DES', 'Issue-for-construction design review', G, 'SITE', 'TC', { d: 10, action: true, links: ['G-START'] });
  add('G-PER', 'Permits and authority approvals', G, 'SITE', 'PC', { d: 12, action: true, links: ['G-START'] });
  add('S-SUR', 'Survey and set-out', S, 'SITE', 'SV', { d: 3, links: ['G-START'], tools: ['Total station'] });
  add('S-HRD', 'Hoarding, gates and site cabins', S, 'SITE', 'LG', { d: 5, links: ['S-SUR:SS+8'], mach: ['DL-01'] });
  add('S-DRN', 'Temporary drainage and services', S, 'SITE', 'UT', { d: 4, links: ['S-HRD:SS+16'], mach: ['EX-02'] });
  if (hasB) {
    const Su = 'Substructure', pitA = (b.w + 4) * (b.d + 4), raftV = area * .9;
    add('G-PRB', 'Procure reinforcement', G, 'SITE', 'PC', { h: 21 * 24, cal: '24H', action: true, links: ['G-DES:SS'] });
    add('G-PFC', 'Procure façade panels', G, 'SITE', 'PC', { h: 85 * 24, cal: '24H', action: true, links: ['G-DES'] });
    add('G-PLF', 'Procure lifts', G, 'SITE', 'PC', { h: 130 * 24, cal: '24H', action: true, links: ['G-DES'] });
    add('G-PPL', 'Procure air-handling plant', G, 'SITE', 'PC', { h: 120 * 24, cal: '24H', action: true, links: ['G-DES'] });
    add('X-RET', 'Install retention wall', Su, 'PIT', 'FN', { q: 2 * (b.w + b.d + 8), u: 'm', r: 'ret', links: ['S-HRD', 'S-DRN', 'G-PER'], mach: ['PR-01'] });
    add('X-PIL', 'Bored piling', Su, 'PIT', 'FN', { q: 5 * 4, u: 'no.', r: 'pile', links: ['X-RET'], mach: ['PR-01', 'MX-01'] });
    add('X-DEW', 'Dewatering system', Su, 'PIT', 'FN', { d: 2, links: ['X-PIL'] });
    add('X-EX1', 'Excavate stage 1', Su, 'PIT', 'FN', { q: pitA * L.pitD / 2, u: 'm³', r: 'exc', links: ['X-DEW'], mach: ['EX-01', 'TR-01', 'TR-02'] });
    I('X-EXI', 'Excavation stage approval', Su, 'PIT', ['X-EX1'], { crit: 'Wall movement and water level within limits', outTrade: 'FN', inTrade: 'FN' });
    add('X-EX2', 'Excavate stage 2 to formation', Su, 'PIT', 'FN', { q: pitA * L.pitD / 2, u: 'm³', r: 'exc', links: ['X-EXI'], mach: ['EX-01', 'TR-01', 'TR-02'] });
    add('X-BSD', 'Below-slab drainage, sleeves and earthing', Su, 'PIT', 'PL', { d: 3, links: ['X-EX2'] });
    add('X-MEM', 'Waterproof membrane', Su, 'PIT', 'FN', { d: 2, links: ['X-BSD'] });
    add('S-CRN', 'Erect tower crane TC-01', S, 'SITE', 'LG', { d: 4, links: ['X-EX2'], mach: ['MC-01', 'DL-01'] });
    add('X-RRB', 'Raft reinforcement', Su, 'PIT', 'FN', { q: raftV * .11, u: 't', r: 'raft', links: ['X-MEM', 'G-PRB', 'S-CRN'], mach: ['TC-01'] });
    I('X-RPI', 'Raft pre-pour inspection', Su, 'PIT', ['X-RRB'], { h: 2, crit: 'Cover, laps, sleeves and earthing match the drawing', outTrade: 'FN', inTrade: 'FR' });
    add('X-RCO', 'Pour raft', Su, 'PIT', 'FN', { q: raftV, u: 'm³', r: 'conc', links: ['X-RPI'], mach: ['CP-01', 'MX-01'] });
    add('X-RCU', 'Raft curing', Su, 'PIT', 'FN', { h: 96, cal: '24H', cont: true, links: ['X-RCO'] });
    for (const { l, id, h } of levels) {
      const W = `Building/${levelName(l)}`, z = id, P = s => l > -nb ? `${levelId(l - 1)}-${s}` : null, prevPour = l === -nb ? 'X-RCU' : null, colV = 15 * .36 * h + 12 * h * .3 + (l < 0 ? perim * h * .3 : 0);
      const n = levelName(l), up = l < top ? levelId(l + 1) : null;
      add(`${id}-FRM`, `${n}: formwork and falsework`, W, z, 'FR', { q: area + (l < 0 ? perim * h : 0), u: 'm²', r: 'form', links: [prevPour, l > -nb && `${levelId(l - 1)}-CON+24h24`], mach: ['TC-01'] });
      add(`${id}-RBR`, `${n}: reinforcement`, W, z, 'FR', { q: (slabV + colV) * .1, u: 't', r: 'rebar', links: [`${id}-FRM`], mach: ['TC-01'], tools: ['Rebar tier'] });
      add(`${id}-MIN`, `${n}: MEP inserts and sleeves`, W, z, 'EL', { d: .5, links: [`${id}-RBR:SS+8`, `${id}-RBR:FF+1`] });
      I(`${id}-PPI`, `${n}: pre-pour inspection`, W, z, [`${id}-RBR`, `${id}-MIN`], { h: 2, crit: 'Reinforcement, inserts and falsework accepted', outTrade: 'FR', inTrade: 'FR' });
      add(`${id}-CON`, `${n}: pour columns, walls and slab`, W, z, 'FR', { q: slabV + colV, u: 'm³', r: 'conc', links: [`${id}-PPI`], mach: ['CP-01', 'MX-01'], tools: ['Vibrator'] });
      add(`${id}-CUR`, `${n}: concrete curing`, W, z, 'FR', { h: +req.cureH || 72, cal: '24H', cont: true, links: [`${id}-CON`], basis: `${req.cureH || 72} h elapsed; confirm against cube results` });
      I(`${id}-AUT`, `${n}: strip and reshore authorisation`, W, z, [`${id}-CUR`], { crit: 'Cube strength reached; reshoring plan accepted', outTrade: 'FR', inTrade: 'FR' });
      add(`${id}-STR`, `${n}: strip formwork and reshore`, W, z, 'FR', { d: 1, links: [`${id}-AUT`] });
      if (l < 0) { add(`${id}-MEP`, `${n}: services installation`, W, z, 'HV', { d: 12, links: [`L00-STR`] }); I(`${id}-RDY`, `${n}: release`, W, z, [`${id}-MEP`], { crit: 'Services complete and tested', outTrade: 'HV', inTrade: 'CM' }); continue; }
      const mep = area / 4.5;
      add(`${id}-FCD`, `${n}: façade panels`, W, z, 'EN', { q: perim * h, u: 'm²', r: 'facade', links: [up ? `${up}-STR` : `${id}-STR`, l > 0 && P('FCD'), l === 0 && 'G-PFC'], mach: ['HO-01'] });
      add(`${id}-RIS`, `${n}: service risers`, W, z, 'PL', { d: 2, links: [`${id}-STR`, l > 0 && P('RIS')] });
      add(`${id}-DCT`, `${n}: HVAC ducts`, W, z, 'HV', { q: mep, u: 'm', r: 'duct', links: [`${id}-RIS`, l > 0 && P('DCT')], mach: ['HO-01'] });
      add(`${id}-PIP`, `${n}: water and waste pipes`, W, z, 'PL', { q: mep * 1.5, u: 'm', r: 'pipe', links: [`${id}-DCT:SS+8`, l > 0 && P('PIP')] });
      add(`${id}-SPK`, `${n}: sprinkler pipes`, W, z, 'FP', { q: mep * 1.3, u: 'm', r: 'spk', links: [`${id}-DCT:SS+8`, l > 0 && P('SPK')] });
      add(`${id}-TRY`, `${n}: cable trays and conduits`, W, z, 'EL', { q: mep, u: 'm', r: 'tray', links: [`${id}-DCT:SS+16`, l > 0 && P('TRY')] });
      add(`${id}-PTS`, `${n}: pipe pressure test`, W, z, 'PL', { h: 4, links: [`${id}-PIP`, `${id}-SPK`], tools: ['Test pump'] });
      add(`${id}-PAR`, `${n}: partition framing`, W, z, 'PT', { q: area * .6, u: 'm²', r: 'part', links: [`${id}-DCT:SS+16`, l > 0 && P('PAR')] });
      add(`${id}-WPF`, `${n}: wet-area waterproofing`, W, z, 'FI', { d: 1, links: [`${id}-PAR`] });
      add(`${id}-WPT`, `${n}: 24-hour flood test`, W, z, 'FI', { h: 24, cal: '24H', cont: true, links: [`${id}-WPF`] });
      add(`${id}-TIL`, `${n}: wet-area tiling`, W, z, 'FI', { q: 48, u: 'm²', r: 'tile', links: [`${id}-WPT`] });
      const A = area / b.zones.length;
      b.zones.forEach((k, i) => {
        const rz = `${id}-${k}`, w = `${W}/Room ${k}`, m = `${n}, room ${k}`;
        add(`${rz}-RIN`, `${m}: rough-in`, w, rz, 'EL', { q: A, u: 'm²', r: 'rough', links: [`${id}-PAR`, `${id}-TRY`, i > 0 && `${id}-${b.zones[i - 1]}-RIN`] });
        I(`${rz}-INS`, `${m}: above-ceiling inspection`, w, rz, [`${rz}-RIN`, `${id}-PTS`, `${id}-DCT`, `${id}-SPK`], { crit: 'Services complete, supported, labelled and tested', outTrade: 'EL', inTrade: 'PT' });
        add(`${rz}-CEI`, `${m}: close ceiling`, w, rz, 'PT', { q: A, u: 'm²', r: 'ceil', links: [`${rz}-INS`] });
        add(`${rz}-PNT`, `${m}: paint`, w, rz, 'FI', { q: A * 2.6, u: 'm²', r: 'paint', links: [`${rz}-CEI`, `${id}-FCD`] });
        add(`${rz}-SEC`, `${m}: switches, lights and grilles`, w, rz, 'EL', { q: A, u: 'm²', r: 'second', links: [`${rz}-PNT`] });
      });
      add(`${id}-DOR`, `${n}: doors and fixtures`, W, z, 'FI', { d: 2, links: [...b.zones.map(k => `${id}-${k}-PNT`), `${id}-TIL`] });
      I(`${id}-RDY`, `${n}: floor release`, W, z, [...b.zones.map(k => `${id}-${k}-SEC`), `${id}-DOR`], { crit: 'Defects closed and area clean', outTrade: 'FI', inTrade: 'CM' });
    }
    const T = levelId(top), Pn = levelId(Math.min(2, top)), V = 'Enclosure, lifts and plant';
    add('S-HOI', 'Install goods hoist HO-01', S, 'SITE', 'LG', { d: 2, links: [`${levelId(Math.min(1, top))}-STR`], mach: ['MC-01'] });
    acts.find(a => a.id === 'L00-FCD').links.push(link('S-HOI'));
    add('V-PDL', `Deliver air-handling plant through ${levelName(Math.min(2, top)).toLowerCase()} opening`, V, Pn, 'HV', { d: 1, links: [`${Pn}-FCD`, 'G-PPL'], mach: ['MC-01', 'DL-01'] });
    add('V-FCL', 'Close façade delivery opening', V, Pn, 'EN', { d: 1, links: ['V-PDL'], mach: ['HO-01'] });
    acts.find(a => a.id === `${Pn}-${b.zones[b.zones.length - 1]}-PNT`).links.push(link('V-FCL'));
    add('V-ROF', 'Roof waterproofing and plant bases', V, 'ROOF', 'FI', { d: 8, links: [`${T}-STR`] });
    add('V-RPL', 'Lift and fix roof plant', V, 'ROOF', 'HV', { d: 3, links: ['V-ROF', 'G-PPL'], mach: ['TC-01'] });
    I('V-LSR', 'Lift shaft release', V, T, [`${T}-STR`], { h: 2, crit: 'Shaft dimensions, edge protection and lighting accepted', outTrade: 'FR', inTrade: 'LF' });
    add('V-LFI', 'Install lifts', V, T, 'LF', { d: 40, links: ['V-LSR', 'G-PLF'], tools: ['Chain hoist'] });
    add('S-CRD', 'Dismantle tower crane TC-01', S, 'SITE', 'LG', { d: 4, links: ['V-RPL', `${T}-FCD`], mach: ['MC-01', 'DL-01'] });
    add('S-HOD', 'Remove goods hoist', S, 'SITE', 'LG', { d: 2, links: ['V-FCL', ...b.zones.map(k => `${T}-${k}-CEI`)], mach: ['MC-01'] });
  }
  if (hasX) {
    const extCon = req.ext.start ? { con: { type: 'SNET', ts: parseLocal(req.ext.start + 'T08:00', tz) } } : {};
    L.utils.forEach((u, i) => {
      const W = `External works/${u.name}`, z = 'UT-' + u.id, p = s => `U${u.id}-${s}`, prev = L.utils[i - 1];
      add(p('LOC'), `${u.name}: locate existing services`, W, z, 'SV', { d: 1, links: [hasB ? 'S-DRN' : 'S-HRD', 'G-PER', prev && `U${prev.id}-LOC`], tools: ['Laser level'], ...extCon });
      add(p('TRN'), `${u.name}: trench and shore`, W, z, 'UT', { q: +u.len, u: 'm', r: 'trench', links: [p('LOC'), prev && `U${prev.id}-TRN`], mach: ['EX-02', 'TR-02'] });
      add(p('BED'), `${u.name}: pipe bedding`, W, z, 'UT', { d: 1, links: [p('TRN'), prev && `U${prev.id}-BED`] });
      add(p('PIP'), `${u.name}: lay pipe and chambers`, W, z, 'UT', { q: +u.len, u: 'm', r: 'lay', links: [p('BED')], mach: ['EX-02'], tools: ['Pipe laser'] });
      I(p('PCS'), `${u.name}: pre-cover survey`, W, z, [p('PIP')], { h: 2, crit: 'Line, level and joints recorded before cover', outTrade: 'UT', inTrade: 'UT' });
      add(p('TST'), `${u.name}: leakage and CCTV test`, W, z, 'UT', { d: 1, links: [p('PCS')], tools: ['CCTV crawler', 'Test pump'] });
      add(p('BKF'), `${u.name}: staged backfill`, W, z, 'UT', { q: +u.len, u: 'm', r: 'back', links: [p('TST')], mach: ['EX-02', 'RO-01'] });
      add(p('TIE'), `${u.name}: utility tie-in`, W, z, 'UT', { d: 2, links: [p('BKF')] });
    });
    L.roads.forEach((r, i) => {
      const W = `External works/${r.name}`, z = 'RD-' + r.id, p = s => `R${r.id}-${s}`, a = r.len * r.width, u = L.utils[Math.min(i, L.utils.length - 1)], prev = L.roads[i - 1];
      add(p('SUB'), `${r.name}: subgrade`, W, z, 'RL', { q: a, u: 'm²', r: 'road', links: [u ? `U${u.id}-BKF` : 'S-DRN', prev && `R${prev.id}-SUB`], mach: ['EX-02', 'TR-01'], ...(!u ? extCon : {}) });
      add(p('SBB'), `${r.name}: sub-base and compaction`, W, z, 'RL', { q: a, u: 'm²', r: 'road', links: [p('SUB'), prev && `R${prev.id}-SBB`], mach: ['RO-01', 'TR-01'] });
      I(p('CMP'), `${r.name}: compaction acceptance`, W, z, [p('SBB')], { h: 2, crit: 'Field density at or above the specified value', outTrade: 'RL', inTrade: 'RL' });
      add(p('PAV'), `${r.name}: base course and asphalt`, W, z, 'RL', { q: a * 2, u: 'm²', r: 'asph', links: [p('CMP')], mach: ['PV-01', 'RO-01', 'TR-01'] });
      add(p('KRB'), `${r.name}: kerbs, markings and lighting`, W, z, 'RL', { d: 3, links: [p('PAV')] });
      add(p('LND'), `${r.name}: landscaping`, W, z, 'RL', { d: 3, links: [p('KRB')] });
    });
    add('C-ROP', 'Road opening', 'Commissioning and handover', 'SITE', 'RL', { ms: true, links: [...L.roads.map(r => `R${r.id}-LND`), ...L.utils.map(u => `U${u.id}-TIE`)] });
  }
  const K = 'Commissioning and handover', C = (id, name, d, links, o = {}) => add(id, name, K, 'SITE', 'CM', { d, links, ...o });
  if (hasB) {
    C('C-PWR', 'Permanent power and water ready', 3, ['V-RPL', 'B1-MEP', `${levelId(top)}-TRY`, ...L.utils.map(u => `U${u.id}-TIE`)]);
    C('C-SYS', 'System tests and air balancing', 15, ['C-PWR', ...levels.map(x => `${x.id}-RDY`)]);
    add('C-LFT', 'Lift tests and certificate', K, 'SITE', 'LF', { d: 6, links: ['V-LFI', 'C-PWR'] });
    C('C-CTL', 'Controls and fire interface checks', 6, ['C-SYS:SS+40'], { crew: 'CC' });
    C('C-INT', 'Integrated systems test', 5, ['C-SYS', 'C-CTL', 'C-LFT']);
    C('C-DEF', 'Defect correction', 8, ['C-INT:SS+16'], { crew: 'FI' });
    C('C-TRN', 'Operator training', 3, ['C-INT'], { action: true });
  }
  add('C-DOC', 'Handover documents and as-built model', K, 'SITE', 'TC', { d: 10, action: true, links: hasB ? ['C-SYS:SS+40'] : L.roads.map(r => `R${r.id}-PAV`) });
  I('C-OCC', hasB ? 'Occupancy inspection' : 'Final works inspection', K, 'SITE', ['C-INT', 'C-DEF', 'C-TRN', 'C-DOC', hasX && 'C-ROP'], { h: 4, crit: 'Authority conditions satisfied', outTrade: 'CM', inTrade: 'PC' });
  add('S-DEM', 'Demobilise cabins, hoarding and plant', S, 'SITE', 'LG', { d: 4, links: ['C-OCC', 'S-CRD', 'S-HOD'], mach: ['DL-01'] });
  add('C-HND', 'Project handover', K, 'SITE', 'PC', { ms: true, links: ['S-DEM', 'C-OCC'] });
  for (const c of req.custom || []) if (c.name) add(c.id, c.name, 'Additional work', c.zone || 'SITE', c.crew || 'LG', { d: +c.days || 1, links: [c.after || 'S-HRD'].map(x => x + ''), basis: 'Entered by planner' });
  const ids = new Set(acts.map(a => a.id));
  for (const a of acts) a.links = a.links.filter(l => ids.has(l.p));
  for (const m of req.milestones || []) if (m.name && m.date) acts.push({ id: m.id || 'MS-' + m.name.replace(/\W+/g, '').slice(0, 12), name: m.name, wbs: G, zone: 'SITE', crew: 'PC', cal: 'CREW', durH: 0, ms: true, links: [], mach: [], con: { type: 'MSO', ts: parseLocal(m.date + 'T17:00', tz) }, src: 'requirements', basis: 'Target date entered in requirements', target: true });
  return acts;
}
export function generateBookings(acts, req) {
  const out = [];
  for (const a of acts) if (a.mach?.includes('TC-01')) out.push({ id: 'BK-' + a.id, res: 'TC-01', act: a.id, offH: 0, durH: a.id.endsWith('RBR') ? 3 : 4, note: a.id.endsWith('RBR') ? 'Lift reinforcement' : 'Lift materials' });
  return out;
}
/** What the generator had to assume, and what it could not know. */
export function assumptions(req) {
  const L = layout(req), out = [], miss = [];
  out.push(['Durations', 'Quantity ÷ crew output per day, rounded up to half days. Rates are placeholders until the contractor confirms them.']);
  out.push(['Working time', 'Crews and inspectors follow the calendars in Requirements. Curing and flood tests run on elapsed time.']);
  if (L.hasB) { out.push(['Floor cycle', 'Formwork on the next floor starts 24 h after the pour below. Reshoring design must confirm this.']); out.push(['Foundations', 'Bored piles, perimeter retention wall and a 0.9 m raft are assumed.']); out.push(['Structure', `15 columns, 220 mm flat slabs and ${req.cureH} h minimum curing.`]); }
  if (L.hasX) out.push(['External works', 'Utilities are placed parallel to the road and completed before that road section starts.']);
  if (!req.method) miss.push(['Method statement', 'Sequence and temporary-works limits use general practice.']);
  if (L.hasB) miss.push(['Ground investigation', 'Pile lengths, water level and wall design need the geotechnical report.']);
  for (const u of L.utils) if (u.up == null || u.down == null || u.up === '' || u.down === '') miss.push([`${u.name} levels`, 'Enter upstream and receiving invert levels so the fall can be checked.']);
  if (!req.restrictions) miss.push(['Access restrictions', 'Delivery hours, lane closures and noise limits have not been entered.']);
  return { assumed: out, missing: miss };
}
/** Rule-based reading of a method statement. Each suggestion quotes the sentence it came from. */
export function readMethod(text) {
  const out = [], S = String(text || '').split(/(?<=[.;\n])\s+/).map(s => s.trim()).filter(Boolean);
  for (const s of S) {
    let m;
    if (/cur(e|ing)|strip/i.test(s) && (m = s.match(/(\d+)\s*(days?|hours?|h\b)/i))) out.push({ key: 'cureH', value: /^d/i.test(m[2]) ? m[1] * 24 : +m[1], label: `Set curing before stripping to ${m[1]} ${m[2]}`, quote: s });
    if (/closed|no work|shut ?down|holiday/i.test(s) && (m = s.match(/(\d{4}-\d\d-\d\d)/))) out.push({ key: 'closure', value: m[1], label: `Add a project closure on ${m[1]}`, quote: s });
    if (/excavat/i.test(s) && (m = s.match(/([\d.]+)\s*(m3|m³)/i))) out.push({ key: 'rate:exc', value: +m[1], label: `Set excavation output to ${m[1]} m³ per day`, quote: s });
    if (/formwork/i.test(s) && (m = s.match(/([\d.]+)\s*(m2|m²)/i))) out.push({ key: 'rate:form', value: +m[1], label: `Set formwork output to ${m[1]} m² per day`, quote: s });
    if (/(external|road|utilit)\w* .*(start|commence|begin)/i.test(s) && (m = s.match(/(\d{4}-\d\d-\d\d)/))) out.push({ key: 'extStart', value: m[1], label: `Start external works no earlier than ${m[1]}`, quote: s });
    if (/pil(e|ing)/i.test(s) && (m = s.match(/([\d.]+)\s*piles?\s*(per|\/|a)\s*day/i))) out.push({ key: 'rate:pile', value: +m[1], label: `Set piling output to ${m[1]} per day`, quote: s });
  }
  return out;
}
