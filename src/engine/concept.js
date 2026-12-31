// Concept geometry: plain boxes and cylinders with a default link to the generated activities.
// p = centre, s = size, grow = the axis along which the object is built, r = role of a link: in, out, fin, st.
import { layout, levelId } from './generate.js';

export const TYPE_NAMES = { formwork: 'Formwork', prop: 'Falsework', rebar: 'Reinforcement', column: 'Column', wall: 'Core wall', slab: 'Slab', facade: 'Façade panel', duct: 'Duct', pipe: 'Water pipe', waste: 'Waste pipe', spk: 'Sprinkler pipe', tray: 'Cable tray', conduit: 'Conduit', partition: 'Partition', ceiling: 'Ceiling', membrane: 'Waterproofing', tile: 'Tiling', door: 'Door', light: 'Light or grille', riser: 'Riser', soil: 'Soil', pile: 'Pile', retwall: 'Retention wall', raft: 'Raft', drain: 'Drain', chamber: 'Chamber', bedding: 'Bedding', backfill: 'Backfill', subgrade: 'Subgrade', subbase: 'Sub-base', asphalt: 'Asphalt', kerb: 'Kerb', marking: 'Marking', tree: 'Tree', hoarding: 'Hoarding', cabin: 'Site cabin', plant: 'Plant', liftcar: 'Lift car', roof: 'Roof', status: 'Release status', lamp: 'Street light', ifc: 'IFC element' };

export function concept(req) {
  const L = layout(req), { b, hasB, hasX } = L, objs = [], binds = [];
  const O = (id, t, p, s, zone, lvl, o = {}) => { const x = { id, t, p, s, zone, lvl, ...o }; objs.push(x); return x; };
  const seq = (act, list, r = 'in', a = 0, c = 1, x = {}) => list.forEach((o, i) => binds.push({ o: o.id, a: act, r, f: [a + (c - a) * i / list.length, a + (c - a) * (i + 1) / list.length], ...x }));
  const W = req.site.w, D = req.site.d;
  // hoarding, cabins
  const hrd = []; const nW = 8;
  for (let i = 0; i < nW; i++) for (const s of [-1, 1]) hrd.push(O(`HRD-x${i}${s}`, 'hoarding', [-W / 2 + (i + .5) * W / nW, 1, s * D / 2], [W / nW, 2, .15], 'SITE', null));
  for (let i = 0; i < 6; i++) { const z = -D / 2 + (i + .5) * D / 6; hrd.push(O(`HRD-w${i}`, 'hoarding', [-W / 2, 1, z], [.15, 2, D / 6], 'SITE', null)); if (!req.access.some(a => Math.abs(a.x - W / 2) < 6 && Math.abs(a.z - z) < D / 12)) hrd.push(O(`HRD-e${i}`, 'hoarding', [W / 2, 1, z], [.15, 2, D / 6], 'SITE', null)); }
  const cab = [0, 1, 2, 3].map(i => O(`CAB-${i}`, 'cabin', [W / 2 - 14, 1.4 + (i % 2) * 2.8, -D / 2 + 9 + (i >> 1) * 8], [9, 2.7, 3], 'SITE', null, { grow: 'y' }));
  seq('S-HRD', [...hrd, ...cab]); seq('S-DEM', [...cab, ...hrd], 'out');
  if (hasB) {
    const x0 = b.x - b.w / 2, z0 = b.z - b.d / 2, pd = L.pitD, pw = b.w + 4, pp = b.d + 4;
    for (let st = 0; st < 2; st++) { const list = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) list.push(O(`SOIL-${st}-${i}${j}`, 'soil', [b.x - pw / 2 + (i + .5) * pw / 4, -pd / 4 - st * pd / 2, b.z - pp / 2 + (j + .5) * pp / 2], [pw / 4, pd / 2, pp / 2], 'PIT', -b.basements - 1, { grow: 'y', ground: 1 })); seq('X-EX' + (st + 1), list, 'out'); }
    const ret = []; const RL = pd + 3;
    for (let i = 0; i < 10; i++) for (const s of [-1, 1]) ret.push(O(`RET-x${i}${s}`, 'retwall', [b.x - pw / 2 + (i + .5) * pw / 10, -RL / 2, b.z + s * (pp / 2 + .2)], [pw / 10, RL, .4], 'PIT', -1, { grow: '-y' }));
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) ret.push(O(`RET-z${i}${s}`, 'retwall', [b.x + s * (pw / 2 + .2), -RL / 2, b.z - pp / 2 + (i + .5) * pp / 6], [.4, RL, pp / 6], 'PIT', -1, { grow: '-y' }));
    seq('X-RET', ret);
    const pil = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) pil.push(O(`PIL-${i}${j}`, 'pile', [x0 + 2 + i * (b.w - 4) / 4, -pd - 6, z0 + 2 + j * (b.d - 4) / 3], [.9, 12, .9], 'PIT', -b.basements - 1, { g: 'cyl', grow: '-y' }));
    seq('X-PIL', pil);
    const fy = -pd + .3;
    seq('X-DEW', [0, 1, 2, 3].map(i => { const o = O(`DEW-${i}`, 'pipe', [b.x + (i % 2 ? 1 : -1) * (pw / 2 - .8), -pd / 2, b.z + (i > 1 ? 1 : -1) * (pp / 2 - .8)], [.3, pd + 2, .3], 'PIT', -1, { g: 'cyl' }); binds.push({ o: o.id, a: 'L00-STR', r: 'out', f: [0, 1] }); return o; }));
    seq('X-BSD', [0, 1, 2].map(i => O(`BSD-${i}`, 'drain', [b.x, fy - .15, z0 + 3 + i * (b.d - 6) / 2], [b.w - 2, .25, .25], 'PIT', -b.basements - 1, { grow: 'x' })));
    seq('X-MEM', [0, 1, 2, 3].map(i => O(`MEM-${i}`, 'membrane', [x0 + (i + .5) * b.w / 4, fy, b.z], [b.w / 4, .06, b.d], 'PIT', -b.basements - 1)));
    const rrb = [0, 1, 2, 3].map(i => O(`RRB-${i}`, 'rebar', [x0 + (i + .5) * b.w / 4, fy + .4, b.z], [b.w / 4 - .3, .5, b.d - .4], 'PIT', -b.basements - 1, { grow: 'z' })); seq('X-RRB', rrb); seq('X-RCO', rrb, 'out');
    seq('X-RCO', [0, 1, 2, 3].map(i => O(`RFT-${i}`, 'raft', [x0 + (i + .5) * b.w / 4, fy + .45, b.z], [b.w / 4, .9, b.d], 'PIT', -b.basements - 1, { grow: 'y' })));
    for (const { l, id, y, h } of L.levels) {
      const top = y + h, sl = .22, T = (n, t, p, s, o) => O(`${id}-${n}`, t, p, s, o?.zone || id, l, o), sg = [0, 1, 2, 3];
      const frm = sg.map(i => T(`FRM-${i}`, 'formwork', [x0 + (i + .5) * b.w / 4, top - sl - .06, b.z], [b.w / 4 - .1, .1, b.d], {}));
      const prp = []; for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) prp.push(T(`PRP-${i}${j}`, 'prop', [x0 + (i + .5) * b.w / 6, y + (h - sl) / 2, z0 + (j + .5) * b.d / 4], [.14, h - sl - .1, .14], { g: 'cyl', grow: 'y', detail: 1 }));
      seq(`${id}-FRM`, prp, 'in', 0, .5); seq(`${id}-FRM`, frm, 'in', .5, 1); seq(`${id}-STR`, [...frm, ...prp], 'out');
      const rb = sg.map(i => T(`RBR-${i}`, 'rebar', [x0 + (i + .5) * b.w / 4, top - sl / 2, b.z], [b.w / 4 - .3, .12, b.d - .3], { grow: 'z' })); seq(`${id}-RBR`, rb); seq(`${id}-CON`, rb, 'out', .45, 1);
      const col = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) col.push(T(`COL-${i}${j}`, 'column', [x0 + .6 + i * (b.w - 1.2) / 4, y + (h - sl) / 2, z0 + .6 + j * (b.d - 1.2) / 2], [.6, h - sl, .6], { grow: 'y' }));
      const cw = [[-3, 0, .3, 6], [3, 0, .3, 6], [0, 3, 6.3, .3]].map(([dx, dz, sx, sz], i) => T(`COR-${i}`, 'wall', [b.x + dx, y + (h - sl) / 2, b.z - 3 + dz], [sx, h - sl, sz], { grow: 'y' }));
      if (l < 0) for (const s of [-1, 1]) { cw.push(T(`BW-x${s}`, 'wall', [b.x, y + (h - sl) / 2, b.z + s * (b.d / 2 - .15)], [b.w, h - sl, .3], { grow: 'y' })); cw.push(T(`BW-z${s}`, 'wall', [b.x + s * (b.w / 2 - .15), y + (h - sl) / 2, b.z], [.3, h - sl, b.d], { grow: 'y' })); }
      seq(`${id}-CON`, [...col, ...cw], 'in', 0, .45);
      seq(`${id}-CON`, sg.map(i => T(`SLB-${i}`, 'slab', [x0 + (i + .5) * b.w / 4, top - sl / 2, b.z], [b.w / 4, sl, b.d], { grow: 'z' })), 'in', .45, 1);
      if (l < 0) { seq(`${id}-MEP`, [0, 1, 2].map(i => T(`MEP-${i}`, i ? 'pipe' : 'duct', [b.x, top - .8, b.z + 5 + i], [b.w - 4, i ? .15 : .5, i ? .15 : .6], { grow: 'x' }))); continue; }
      const nx = Math.max(3, Math.round(b.w / 5)), nz = Math.max(2, Math.round(b.d / 5)), fc = [];
      for (let i = 0; i < nx; i++) fc.push(T(`FCD-s${i}`, 'facade', [x0 + (i + .5) * b.w / nx, y + h / 2, b.z + b.d / 2 + .15], [b.w / nx - .12, h - .1, .12], { name: `Façade south ${i + 1}` }));
      for (let i = 0; i < nz; i++) fc.push(T(`FCD-e${i}`, 'facade', [b.x + b.w / 2 + .15, y + h / 2, b.z + b.d / 2 - (i + .5) * b.d / nz], [.12, h - .1, b.d / nz - .12]));
      for (let i = 0; i < nx; i++) fc.push(T(`FCD-n${i}`, 'facade', [x0 + b.w - (i + .5) * b.w / nx, y + h / 2, z0 - .15], [b.w / nx - .12, h - .1, .12]));
      for (let i = 0; i < nz; i++) fc.push(T(`FCD-w${i}`, 'facade', [x0 - .15, y + h / 2, z0 + (i + .5) * b.d / nz], [.12, h - .1, b.d / nz - .12]));
      const open = l === Math.min(2, b.storeys - 1) ? fc.splice(1, 1) : []; seq(`${id}-FCD`, fc); if (open.length) seq('V-FCL', open);
      seq(`${id}-RIS`, [0, 1, 2].map(i => T(`RIS-${i}`, 'riser', [b.x - 1.6 + i * 1.6, y + h / 2, b.z - 2], [.35, h, .35], { g: 'cyl', grow: 'y', detail: 1 })));
      const nq = b.zones.length, qw = b.w / nq, C = { dct: [], pip: [], spk: [], try: [], par: [] }, cy = top - sl;
      b.zones.forEach((k, q) => {
        const cx = x0 + qw * (q + .5), zn = { zone: `${id}-${k}`, detail: 1 }, A = `${id}-${k}`;
        C.dct.push(T(`${k}-DCT-m`, 'duct', [cx, cy - .4, b.z + 3], [qw - 1.5, .45, .7], { grow: 'x', ...zn }));
        for (let i = 0; i < 3; i++) C.dct.push(T(`${k}-DCT-${i}`, 'duct', [cx - qw / 2 + (i + .7) * qw / 3.4, cy - .4, b.z + 6.3], [.45, .35, 5.6], { grow: 'z', ...zn }));
        for (let i = 0; i < 2; i++) C.pip.push(T(`${k}-PIP-${i}`, i ? 'waste' : 'pipe', [cx, cy - .75, b.z + .6 + i * .5], [qw - 1.5, .16, .16], { grow: 'x', ...zn }));
        for (let i = 0; i < 3; i++) C.spk.push(T(`${k}-SPK-${i}`, 'spk', [cx, cy - .2, b.z - 6 + i * 6], [qw - 1.2, .1, .1], { grow: 'x', ...zn }));
        C.try.push(T(`${k}-TRY-0`, 'tray', [cx, cy - .5, b.z + 1.8], [qw - 1.5, .1, .45], { grow: 'x', ...zn }));
        for (let i = 0; i < 2; i++) C.par.push(T(`${k}-PAR-${i}`, 'partition', [cx - qw / 6 + i * qw / 3, y + (h - 1) / 2, b.z - b.d / 4 - 1], [.12, h - 1, b.d / 2 - 2.4], { grow: 'z', ...zn }));
        C.par.push(T(`${k}-PAR-2`, 'partition', [cx, y + (h - 1) / 2, b.z - .1 - 1], [qw - 2.5, h - 1, .12], { grow: 'x', ...zn }));
        seq(`${A}-RIN`, [0, 1, 2, 3].map(i => T(`${k}-RIN-${i}`, 'conduit', [cx - qw / 2 + (i + .5) * qw / 4, y + (h - 1) / 2, b.z - .85], [.09, h - 1, .09], { grow: 'y', ...zn })));
        const cl = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) cl.push(T(`${k}-CEI-${i}${j}`, 'ceiling', [cx - qw / 2 + (i + .5) * qw / 3, y + h - 1.05, z0 + (j + .5) * b.d / 2], [qw / 3 - .06, .05, b.d / 2 - .06], zn)); seq(`${A}-CEI`, cl);
        seq(`${A}-SEC`, cl.map((c, i) => T(`${k}-LGT-${i}`, 'light', [c.p[0], c.p[1] - .06, c.p[2]], [1.2, .05, .3], zn)));
        seq(`${A}-INS`, [T(`${k}-STA`, 'status', [cx, y + .04, b.z], [qw - 1, .03, b.d - 1], { zone: A, grow: null })], 'st');
      });
      seq(`${id}-DCT`, C.dct); seq(`${id}-PIP`, C.pip); seq(`${id}-SPK`, C.spk); seq(`${id}-TRY`, C.try); seq(`${id}-PAR`, C.par);
      b.zones.forEach(k => seq(`${id}-${k}-PNT`, C.par.filter(o => o.zone === `${id}-${k}`), 'fin', 0, 1, { c: 'painted' }));
      const wet = T('WPF-0', 'membrane', [b.x, y + .05, z0 + 2], [7, .04, 3.4], { detail: 1 }); seq(`${id}-WPF`, [wet]); seq(`${id}-TIL`, [0, 1].map(i => T(`TIL-${i}`, 'tile', [b.x - 1.75 + i * 3.5, y + .1, z0 + 2], [3.5, .06, 3.4], { grow: 'z', detail: 1 })));
      seq(`${id}-DOR`, b.zones.map((k, q) => T(`DOR-${k}`, 'door', [x0 + qw * (q + .5) + 2, y + 1.05, b.z - 1.1], [1, 2.1, .2], { detail: 1 })));
    }
    const ry = b.storeys * b.fh, P2 = L.levels.find(x => x.l === Math.min(2, b.storeys - 1));
    seq('V-ROF', [0, 1, 2, 3].map(i => O(`ROF-${i}`, 'roof', [x0 + (i + .5) * b.w / 4, ry + .06, b.z], [b.w / 4, .1, b.d], 'ROOF', b.storeys, { grow: 'z' })));
    seq('V-RPL', [0, 1, 2].map(i => O(`RPL-${i}`, 'plant', [x0 + 5 + i * 6, ry + 1.1, b.z + 5], [4, 2, 2.6], 'ROOF', b.storeys)));
    seq('V-PDL', [O('AHU-1', 'plant', [x0 + 7.5, P2.y + 1.1, b.z + b.d / 2 - 2.5], [3.6, 2, 2], P2.id, P2.l)]);
    seq('V-LFI', [-1.4, 1.4].map((d, i) => O(`LFT-${i}`, 'liftcar', [b.x + d, ry / 2, b.z - 4.4], [1.9, ry - .4, 1.8], 'L00', 0, { grow: 'y' })));
  }
  if (hasX) {
    for (const u of L.utils) {
      const n = Math.max(3, Math.round(u.len / 10)), w = u.len / n, z = 'UT-' + u.id, p = s => `U${u.id}-${s}`, X = i => u.x0 + (i + .5) * w, A = Array.from({ length: n }, (_, i) => i), d = +u.depth;
      seq(p('TRN'), A.map(i => O(p('SOIL-' + i), 'soil', [X(i), -d / 2, u.z], [w, d, 1.6], z, null, { grow: 'y', ground: 1 })), 'out');
      seq(p('BED'), A.map(i => O(p('BED-' + i), 'bedding', [X(i), -d + .1, u.z], [w, .2, 1.5], z, null, { grow: 'x' })));
      seq(p('PIP'), [O(p('PIPE'), 'drain', [u.x0 + u.len / 2, -d + .55, u.z], [+u.len, .6, .6], z, null, { grow: 'x', name: `${u.name} pipe` })], 'in', 0, .9);
      seq(p('PIP'), [0, .5, 1].map((k, i) => O(p('MH-' + i), 'chamber', [u.x0 + Math.max(.8, Math.min(u.len - .8, u.len * k)), -d / 2 + .05, u.z], [1.4, d, 1.4], z, null, { g: 'cyl', name: `Manhole ${i + 1}` })), 'in', .1, 1);
      for (let k = 0; k < 2; k++) seq(p('BKF'), A.map(i => O(p(`BKF-${k}-${i}`), 'backfill', [X(i), -d + .9 + (d - .9) * (k + .5) / 2, u.z], [w, (d - .9) / 2, 1.58], z, null, { grow: 'x' })), 'in', k / 2, (k + 1) / 2);
    }
    for (const r of L.roads) {
      const n = Math.max(3, Math.round(r.len / 10)), w = r.len / n, z = 'RD-' + r.id, p = s => `R${r.id}-${s}`, X = i => r.x0 + (i + .5) * w, A = Array.from({ length: n }, (_, i) => i), lay = (act, t, y, h, W, a = 0, c = 1) => seq(p(act), A.map(i => O(p(`${t}-${i}`), t, [X(i), y, r.z], [w, h, W], z, null, { grow: 'x', name: `${r.name} ${TYPE_NAMES[t].toLowerCase()}, ch. ${Math.round(i * w)}–${Math.round((i + 1) * w)} m` })), 'in', a, c);
      lay('SUB', 'subgrade', .05, .1, +r.width + 1); lay('SBB', 'subbase', .18, .16, +r.width + .4); lay('PAV', 'asphalt', .33, .14, +r.width);
      seq(p('CMP'), [O(p('STA'), 'status', [r.x0 + r.len / 2, .3, r.z], [r.len - 1, .03, r.width - 1], z, null)], 'st');
      seq(p('KRB'), [-1, 1].map(s => O(p('KRB' + s), 'kerb', [r.x0 + r.len / 2, .35, r.z + s * (r.width / 2 + .1)], [+r.len, .3, .25], z, null, { grow: 'x' })), 'in', 0, .5);
      seq(p('KRB'), A.map(i => O(p('MRK-' + i), 'marking', [X(i), .41, r.z], [w * .5, .02, .18], z, null)), 'in', .5, .8);
      seq(p('KRB'), A.filter(i => i % 2 === 0).map(i => O(p('LMP-' + i), 'lamp', [X(i), 3.2, r.z + r.width / 2 + 1.2], [.16, 6.4, .16], z, null, { g: 'cyl', grow: 'y' })), 'in', .8, 1);
      seq(p('LND'), A.map(i => O(p('TRE-' + i), 'tree', [X(i) + 2, 1.9, r.z + r.width / 2 + 2.6], [2.2, 3.8, 2.2], z, null, { g: 'cone', grow: 'y' })));
    }
  }
  return { objs, binds, layout: L };
}
