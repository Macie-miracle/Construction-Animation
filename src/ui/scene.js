// 3D site. Draws whatever state.js reports for an instant; holds no schedule logic of its own.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { objectState, STATUS, isHold } from '../engine/state.js';
import { HOUR, DAY } from '../engine/time.js';

const COL = { formwork: '#c9964f', prop: '#8d8f91', rebar: '#9a4b2b', column: '#b4b2ab', wall: '#a9a7a0', slab: '#c6c4bd', facade: '#7fb0bd', duct: '#a9bccb', pipe: '#2f7fc1', waste: '#6b5b4b', spk: '#c8322b', tray: '#d9a521', conduit: '#d98321', partition: '#d8cfae', painted: '#f4f1ea', ceiling: '#efeee9', membrane: '#3d6fa8', tile: '#dfe6e6', door: '#7b4f2f', light: '#fff3b0', riser: '#4c7fa6', soil: '#a58a63', pile: '#8f8c84', retwall: '#8a867b', raft: '#b0aea6', drain: '#d0703c', chamber: '#8b8b86', bedding: '#d9c690', backfill: '#b39a72', subgrade: '#a08b66', subbase: '#8c8a84', asphalt: '#3a3b3d', kerb: '#d5d3cc', marking: '#ffffff', tree: '#5c8a48', hoarding: '#e7e5de', cabin: '#5f7f95', plant: '#7d8f98', liftcar: '#596069', roof: '#74776f', lamp: '#55595c', ifc: '#b0b0aa' };
const ST = { active: '#2a78d6', paused: '#2a78d6', done: '#3f9b57', failed: '#d42a1e', hold: '#d42a1e', awaiting: '#8a4fc9' };
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
const V = (x, y, z) => new THREE.Vector3(x, y, z), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = V(0, 0, 0), S = V(1, 1, 1), C = new THREE.Color(), UP = V(0, 1, 0);
const ease = x => x < .5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2, tri = x => { x = x - Math.floor(x); return x < .5 ? x * 2 : 2 - x * 2; };

export class Scene {
  constructor(canvas, labels, onPick) {
    this.canvas = canvas; this.labels = labels; this.onPick = onPick; this.opts = { cut: null, under: false, facade: true, labels: true, hidden: new Set(), ghosts: false };
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.s = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(40, 1, .5, 900); this.ctl = new OrbitControls(this.cam, canvas); this.ctl.maxPolarAngle = Math.PI * .52; this.ctl.minDistance = 4; this.ctl.maxDistance = 400; this.ctl.addEventListener('change', () => { this.dirty = true; });
    this.s.add(new THREE.HemisphereLight('#ffffff', '#b9ab92', 1.7)); const sun = this.sun = new THREE.DirectionalLight('#fff4de', 2.4); sun.position.set(70, 110, 60); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, far: 320 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .15; this.s.add(sun, sun.target);
    this.geo = { box: new THREE.BoxGeometry(1, 1, 1), cyl: new THREE.CylinderGeometry(.5, .5, 1, 14), cone: new THREE.ConeGeometry(.5, 1, 9), sph: new THREE.SphereGeometry(.5, 12, 8) };
    this.world = new THREE.Group(); this.people = new THREE.Group(); this.mach = new THREE.Group(); this.hi = new THREE.Group(); this.s.add(this.world, this.people, this.mach, this.hi); this.#crowd(); this.dirty = true;
    let down = null; canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; }); canvas.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) { const h = this.pick(e.clientX, e.clientY); if (h) this.onPick(h); } down = null; });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }
  theme(bg, fog) { this.s.background = new THREE.Color(bg); this.dirty = true; }
  resize() { const e = this.canvas.parentElement, w = e.clientWidth, h = e.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true; }
  view(k) {
    const b = this.L.b, H = this.L.hasB ? b.storeys * b.fh : 6, port = this.cam.aspect < 1 ? 1.5 : 1, go = (p, t) => { this.cam.position.set(...p); this.ctl.target.set(...t); this.ctl.update(); this.dirty = true; };
    if (k === 'top') go([0, 190 * port, 1], [0, 0, 0]); else if (k === 'street') go([-62, 7, 58], [b.x + 8, H * .35, 0]); else go(this.L.hasB ? [66 * port, 26 + H * .75 * port, 86 * port] : [50 * port, 38 * port, 78 * port], this.L.hasB ? [b.x * .35, H * .42, b.z * .3 + 4] : [0, 0, 24]);
  }
  focus(z) { if (!z) return; const y = (z.y0 + z.y1) / 2, r = Math.max(z.w, z.d, 6), k = this.cam.aspect < 1 ? 1.6 : 1.05; this.ctl.target.set(z.x, y, z.z); this.cam.position.set(z.x + r * .55 * k, y + r * .85 * k, z.z + r * 1.05 * k); this.ctl.update(); this.dirty = true; }

  setModel(m, project) {
    this.L = m.layout; this.model = m; this.zones = new Map(project.zones.map(z => [z.id, z])); this.world.traverse(o => { if (o.isMesh) { o.dispose?.(); if (o.userData.own) o.geometry.dispose(); o.material.dispose?.(); } }); this.world.clear(); this.items = []; this.byId = new Map();
    const groups = new Map();
    for (const o of m.objs) {
      const it = { o, binds: m.by.get(o.id) || [], key: null, base: new THREE.Color(o.col ? new THREE.Color(...o.col) : COL[o.t] || COL.ifc), crews: new Set() }; this.items.push(it); this.byId.set(o.id, it);
      if (o.g === 'mesh') { const g = new THREE.BufferGeometry(), D = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(D(o.v)), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(D(o.i)), 1)); g.computeVertexNormals(); const x = it.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: it.base, side: THREE.DoubleSide })); x.position.set(...o.p); x.castShadow = x.receiveShadow = true; x.userData = { ids: [it], own: 1 }; this.world.add(x); continue; }
      const kind = o.t === 'facade' ? 'glass' : o.t === 'status' ? 'stat' : o.ground ? 'soil' : o.detail ? 'detail' : 'solid', k = (o.g || 'box') + '|' + kind; (groups.get(k) || groups.set(k, []).get(k)).push(it);
    }
    this.mats = {};
    for (const [k, l] of groups) {
      const [g, kind] = k.split('|'), mat = this.mats[kind] ||= new THREE.MeshLambertMaterial(kind === 'glass' ? { transparent: true, opacity: .78 } : kind === 'stat' ? { transparent: true, opacity: .8, depthWrite: false } : {});
      const im = new THREE.InstancedMesh(this.geo[g], mat, l.length); im.frustumCulled = false; im.castShadow = kind !== 'stat' && kind !== 'detail'; im.receiveShadow = true; im.userData = { ids: l, kind }; l.forEach((it, i) => { it.im = im; it.i = i; im.setMatrixAt(i, M.makeScale(0, 0, 0)); im.setColorAt(i, it.base); }); this.world.add(im);
    }
    this.#ground(project); this.#machines(project); this.sel = null; this.last = null; this.dirty = true;
  }
  #ground(p) {
    const L = this.L, W = p.req.site.w, D = p.req.site.d, holes = []; if (L.hasB && !p.ifc) holes.push([L.b.x - L.b.w / 2 - 2, L.b.x + L.b.w / 2 + 2, L.b.z - L.b.d / 2 - 2, L.b.z + L.b.d / 2 + 2]); if (!p.ifc) for (const u of L.utils) holes.push([u.x0, u.x0 + +u.len, u.z - .8, u.z + .8]);
    const xs = [...new Set([-W / 2, W / 2, ...holes.flatMap(h => [h[0], h[1]])])].sort((a, b) => a - b), zs = [...new Set([-D / 2, D / 2, ...holes.flatMap(h => [h[2], h[3]])])].sort((a, b) => a - b), cells = [];
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) { const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; if (!holes.some(h => x > h[0] && x < h[1] && z > h[2] && z < h[3])) cells.push([x, z, xs[i + 1] - xs[i], zs[j + 1] - zs[j]]); }
    const gm = this.gmat = new THREE.MeshLambertMaterial({ color: '#c3b799', transparent: true }), im = new THREE.InstancedMesh(this.geo.box, gm, cells.length); cells.forEach(([x, z, w, d], i) => im.setMatrixAt(i, M.compose(P.set(x, -3.5, z), Q.identity(), S.set(w, 7, d)))); im.receiveShadow = true; im.userData.noPick = 1; this.world.add(im);
    const out = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), this.omat = new THREE.MeshLambertMaterial({ color: '#b9bdbb', transparent: true })), hole = new THREE.Shape([[-450, -450], [450, -450], [450, 450], [-450, 450]].map(a => new THREE.Vector2(...a))); hole.holes.push(new THREE.Path([[-W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2], [W / 2, -D / 2]].map(a => new THREE.Vector2(...a)))); out.geometry = new THREE.ShapeGeometry(hole); out.rotation.x = -Math.PI / 2; out.position.y = -.05; out.receiveShadow = true; out.userData = { noPick: 1, own: 1 }; this.world.add(out);
    const ax = p.req.access[0] || { x: W / 2, z: 20 }; this.gate = V(ax.x + (ax.x > 0 ? 12 : -12), 0, ax.z); this.gateIn = V(ax.x - Math.sign(ax.x || 1) * 6, 0, ax.z); this.yard = V(W / 2 - 24, 0, -4); this.cab = V(W / 2 - 20, 0, -D / 2 + 14);
    const st = new THREE.Mesh(this.geo.box, new THREE.MeshLambertMaterial({ color: '#8f8f8b' })); st.scale.set(9, .04, 900); st.position.set(W / 2 + 13, -.02, 0); st.receiveShadow = true; st.userData.noPick = 1; this.world.add(st);
  }

  /** Bring every object, person and machine to instant t. */
  update(ctx, st, res, t, sel) {
    this.last = [ctx, st, res, t, sel]; const o = this.opts, touched = new Set(); this.front = new Map();
    const hidden = b => o.hidden.size && b.length && b.every(x => o.hidden.has(ctx.map.get(x.a)?.crew));
    for (const it of this.items) {
      const ob = it.o, s = objectState(it.binds, st); let v = s.vis, col = s.fin ? COL[s.fin] : null, tint = s.active ? 1 : 0;
      if (ob.t === 'status') { const b = it.binds[0], x = b && st.get(b.a), d = b && ctx.dates.get(b.a); v = x && (x.st in ST) && (x.st !== 'done' || t - Math.max(d.f, x.last?.eff || 0) < 2 * DAY) ? 1 : 0; col = ST[x?.st]; tint = 0; }
      else if (!it.binds.length) v = o.ghosts || ob.g === 'mesh' ? 1 : 0;
      if (s.active) for (const b of it.binds) { const x = st.get(b.a); if (x && x.frac >= b.f[0] && x.frac < b.f[1]) this.front.set(b.a, it); }
      if (o.cut != null && ob.lvl != null && (ob.lvl > o.cut || ob.lvl === o.cut && ['slab', 'rebar', 'formwork'].includes(ob.t))) v = 0;
      if (o.cut != null && (ob.t === 'liftcar' || ob.t === 'roof')) v = 0; if (!o.facade && ob.t === 'facade') v = 0; if (v && hidden(it.binds)) v = 0;
      const key = v.toFixed(3) + (col || '') + tint; if (key === it.key) continue; it.key = key; it.v = v;
      if (it.mesh) { it.mesh.visible = v > 0; it.mesh.scale.y = Math.max(.001, v); it.mesh.position.y = ob.p[1] - ob.s[1] * (1 - v) / 2; it.mesh.material.color.copy(it.base); if (tint) it.mesh.material.color.lerp(C.set('#ff9a1f'), .35); continue; }
      const sc = [...ob.s], ps = [...ob.p]; if (v <= 0) M.makeScale(0, 0, 0); else { if (v < 1 && ob.grow) { const a = ob.grow.at(-1) === 'x' ? 0 : ob.grow.at(-1) === 'y' ? 1 : 2, full = sc[a]; sc[a] = full * v; ps[a] += (ob.grow[0] === '-' ? 1 : -1) * full * (1 - v) / 2; } M.compose(P.set(...ps), Q.identity(), S.set(...sc)); }
      it.im.setMatrixAt(it.i, M); C.copy(it.base); if (col) C.set(col); if (tint && !ob.ground) C.lerp(new THREE.Color('#ff9a1f'), .3); it.im.setColorAt(it.i, C); touched.add(it.im);
    }
    for (const m of touched) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.boundingSphere = null; }
    this.gmat.opacity = o.under ? .16 : 1; this.gmat.depthWrite = !o.under; this.omat.opacity = o.under ? .35 : 1; this.omat.depthWrite = !o.under; if (this.mats.soil) { this.mats.soil.transparent = o.under; this.mats.soil.opacity = o.under ? .3 : 1; this.mats.soil.depthWrite = !o.under; this.mats.soil.needsUpdate = true; }
    this.#staff(ctx, st, t, sel); this.#plant(ctx, st, res, t, sel); this.#highlight(ctx, st, sel); this.#tags(ctx, st, res, t, sel); this.dirty = true;
  }
  /** Work position of an activity: the object being built, else the centre of its zone. */
  spot(ctx, a, st) {
    const z = this.zones.get(a.zone) || this.zones.get('SITE'), f = this.front.get(a.id)?.o; let x = z.x, y = Math.max(z.y0, z.id === 'PIT' ? -this.L.pitD + .3 : -99), Z = z.z;
    if (!f && z.id === 'SITE') { const h = hash(a.id); x = 24 + h * 22; Z = 2 + hash(a.id + 'z') * 14; y = 0; } if (f) { x = f.p[0]; Z = f.p[2]; if (z.id === 'SITE') y = 0; }
    if (z.lvl != null && z.lvl > -9 && this.L.hasB) { if (/RBR|CON|MIN|PPI/.test(a.id) && z.id !== 'PIT') y = z.y1; if (z.id === 'ROOF') y = z.y0 + .1; if (f?.t === 'facade') { x += Math.sign(z.x - x) * (Math.abs(f.p[0] - z.x) > z.w / 2 - 1 ? 1.4 : 0); Z += Math.sign(z.z - Z) * (Math.abs(f.p[2] - z.z) > z.d / 2 - 1 ? 1.4 : 0); } }
    if (z.id.startsWith('UT-')) { y = 0; Z = z.z - 2.2; } if (z.id.startsWith('RD-')) y = .3; if (f && ['pile', 'retwall'].includes(f.t)) y = 0; return V(x, y, Z);
  }
  #crowd() {
    const N = this.N = 220, mk = (g, c) => { const m = new THREE.InstancedMesh(this.geo[g], new THREE.MeshLambertMaterial(), N); m.frustumCulled = false; m.castShadow = true; m.count = 0; for (let i = 0; i < N; i++) m.setColorAt(i, C.set(c)); this.people.add(m); return m; };
    this.body = { leg: mk('box', '#2d3340'), leg2: mk('box', '#2d3340'), torso: mk('box', '#fff'), head: mk('sph', '#c98f6b'), hat: mk('sph', '#fff'), arm: mk('box', '#fff'), arm2: mk('box', '#fff'), tool: mk('box', '#ffb100'), tool2: mk('cyl', '#555') };
  }
  #staff(ctx, st, t, sel) {
    let n = 0, k = 0; const B = this.body, who = this.who = [], put = (m, i, x, y, z, sx, sy, sz, ry, rx = 0, off = [0, 0, 0]) => { Q.setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')); P.set(...off).applyEuler(new THREE.Euler(0, ry, 0)); m.setMatrixAt(i, M.compose(P.add(V(x, y, z)), Q, S.set(sx, sy, sz))); };
    const man = (a, crew, x, y, z, ry, ph, pose, grey) => {
      if (n >= this.N) return; const i = n++, sw = Math.sin(ph * 6.283), bend = pose === 'low' ? .35 : 0, c = grey ? '#9aa0a3' : crew.color; who[i] = { act: a.id, crew: crew.id };
      put(B.leg, i, x, y + .42 - bend * .3, z, .15, .84 - bend, .17, ry, pose === 'walk' ? sw * .5 : 0, [-.1, 0, 0]); put(B.leg2, i, x, y + .42 - bend * .3, z, .15, .84 - bend, .17, ry, pose === 'walk' ? -sw * .5 : 0, [.1, 0, 0]);
      const h = y - bend; put(B.torso, i, x, h + 1.13, z, .44, .6, .26, ry, bend * .9); put(B.head, i, x, h + 1.58, z, .23, .27, .24, ry, 0, [0, 0, bend * .4]); put(B.hat, i, x, h + 1.69, z, .31, .2, .34, ry, 0, [0, 0, bend * .4]);
      const a1 = pose === 'up' ? -2.4 + sw * .25 : pose === 'still' ? -.9 : -1 + sw * .5; put(B.arm, i, x, h + 1.12, z, .11, .52, .12, ry, a1, [-.28, .02, .2]); put(B.arm2, i, x, h + 1.12, z, .11, .52, .12, ry, pose === 'still' ? -.9 : a1 * .9, [.28, .02, .2]);
      B.torso.setColorAt(i, C.set(c)); B.arm.setColorAt(i, C); B.arm2.setColorAt(i, C); B.hat.setColorAt(i, C.set(crew.id === 'QA' ? '#ffffff' : crew.group === 'Management' ? '#e9ecef' : '#ffcc00')); };
    const prop = (x, y, z, s, c, ry = 0) => { if (k >= this.N) return; put(B.tool, k, x, y + s[1] / 2, z, ...s, ry); B.tool.setColorAt(k, C.set(c)); who['t' + k] = 1; k++; }; let k2 = 0; const rod = (x, y, z, r, h, rx, ry) => { if (k2 >= this.N) return; put(B.tool2, k2++, x, y + h / 2, z, r, h, r, ry, rx); };
    const on = ctx.acts.filter(a => { const s = st.get(a.id).st; return !a.ms && !a.action && !a.cont && (s === 'active' || s === 'paused'); }).sort((a, b) => (b.id === sel) - (a.id === sel)); this.spots = new Map(); let rest = 0;
    for (const a of on.slice(0, 40)) {
      const s = st.get(a.id), crew = ctx.crews.get(a.crew); if (!crew || this.opts.hidden.has(crew.id)) continue; const z = this.zones.get(a.zone); if (this.opts.cut != null && z?.lvl != null && z.lvl > this.opts.cut) continue;
      const p = this.spot(ctx, a, st); this.spots.set(a.id, p); const d = ctx.dates.get(a.id), cal = ctx.C.get(a.cal), u = cal.work(Math.min(d.s, t), t) / HOUR / 8, m = Math.min(a.insp ? 1 : crew.size, 6);
      if (s.st === 'paused') { for (let i = 0; i < Math.min(2, m) && rest < 24; i++, rest++) man(a, crew, this.cab.x - 2 + rest % 8 * 1.1, 0, this.cab.z + (rest >> 3) * 1.4, Math.PI + hash(a.id + i), 0, 'still', true); continue; }
      const T = `${(a.tools || crew.tools).join()} ${a.name}`, survey = /total station|laser level.*locat/i.test(T) && crew.id === 'SV', test = /test pump|pressure/i.test(T) && /test/i.test(a.name), high = /duct|sprinkler|tray|ceiling|switches|lights/i.test(a.name), low = /reinforc|rebar|til|membrane|drain|bedding|waterproof|kerb/i.test(a.name);
      if (survey || /pre-cover|set-out/i.test(a.name)) { rod(p.x, p.y, p.z, .06, 1.3, .16, 0); rod(p.x, p.y, p.z, .06, 1.3, -.16, 1); rod(p.x, p.y, p.z, .06, 1.3, .16, 2.2); prop(p.x, p.y + 1.25, p.z, [.26, .32, .22], '#ffb100', u * 2); man(a, crew, p.x, p.y, p.z - .7, 0, 0, 'still'); const q = 6 + 4 * tri(u); man(a, crew, p.x + q, p.y, p.z + 4, Math.PI, u * 8, 'walk'); rod(p.x + q + .4, p.y, p.z + 4, .05, 2, 0, 0); continue; }
      if (test) { prop(p.x + .8, p.y, p.z, [.6, .5, .4], '#c8322b'); prop(p.x + .8, p.y + .5, p.z, [.16, .3 + .1 * tri(u * 4), .16], '#222'); }
      if (a.insp) { const q = tri(u * 3) * 4 - 2; man(a, crew, p.x + q, p.y, p.z + 1.5, u * 3 % 1 < .5 ? 1.57 : -1.57, u * 12, 'walk'); prop(p.x + q + .25, p.y + 1.05, p.z + 1.75, [.28, .03, .36], '#fff'); continue; }
      for (let i = 0; i < m; i++) { const h = hash(a.id + i), g = hash(i + a.id), spread = /pour|paint|rough|partition/i.test(a.name) ? 4 : 3, wk = i === m - 1 && m > 2, dx = (h - .5) * 2 * spread + (wk ? (tri(u * 2 + h) - .5) * 6 : 0), dz = (g - .5) * spread; man(a, crew, p.x + dx, p.y, p.z + dz, wk ? ((u * 2 + h) % 1 < .5 ? 1.57 : -1.57) : h * 6.283, u * 8 + h, wk ? 'walk' : high ? 'up' : low ? 'low' : 'work'); if (!wk) prop(p.x + dx + Math.sin(h * 6.283) * .45, p.y + (high ? 1.75 : low ? .5 : .95), p.z + dz + Math.cos(h * 6.283) * .45, [.1, .12, .3], /drill|laser/i.test(T) ? '#ffb100' : '#4a4f55', h * 6.283); if (high && i < 2) prop(p.x + dx, p.y - .001, p.z + dz, [.9, .06, .6], '#d5d8da'); }
    }
    this.shown = n; for (const b in B) { B[b].count = b === 'tool' ? k : b === 'tool2' ? k2 : n; B[b].instanceMatrix.needsUpdate = true; if (B[b].instanceColor) B[b].instanceColor.needsUpdate = true; B[b].boundingSphere = null; }
  }
  #machines(p) {
    this.mach.traverse(o => { if (o.isMesh) o.material.dispose(); }); this.mach.clear(); this.rigs = new Map(); const L = this.L, H = L.hasB ? L.b.storeys * L.b.fh + 15 : 30;
    for (const m of p.machines) {
      const g = new THREE.Group(), Y = '#f2b705', mats = {}, B = (par, c, x, y, z, w, h, d, geo = 'box') => { const e = new THREE.Mesh(this.geo[geo], mats[c] ||= new THREE.MeshLambertMaterial({ color: c })); e.scale.set(w, h, d); e.position.set(x, y, z); e.castShadow = true; par.add(e); return e; }, wheel = (par, x, z, r = .5) => { const w = B(par, '#26282a', x, r, z, r * 2, .4, r * 2, 'cyl'); w.rotation.x = Math.PI / 2; }, G = (par, x, y, z) => { const q = new THREE.Group(); q.position.set(x, y, z); par.add(q); return q; }, r = { g, m };
      const truck = (len, c) => { B(g, '#2d3340', 0, .9, 0, len, .3, 2); B(g, c, len / 2 - .9, 1.8, 0, 1.8, 1.8, 2.2); B(g, '#a9d3e0', len / 2 - .15, 2.1, 0, .35, .8, 1.9); for (const x of [-len / 2 + 1, -len / 2 + 2.3, len / 2 - 1]) for (const z of [-1, 1]) wheel(g, x, z); };
      const track = () => { B(g, '#26282a', 0, .4, -1, 3.6, .8, .6); B(g, '#26282a', 0, .4, 1, 3.6, .8, .6); };
      switch (m.type) {
        case 'towercrane': B(g, '#8d8f91', 0, .4, 0, 5, .8, 5); r.mast = G(g, 0, 0, 0); for (let y = 0; y < H; y += 3) { for (const [x, z] of [[-.7, -.7], [.7, -.7], [-.7, .7], [.7, .7]]) B(r.mast, Y, x, y + 1.5, z, .16, 3, .16); B(r.mast, Y, 0, y + 3, .7, 1.5, .1, .1); B(r.mast, Y, 0, y + 3, -.7, 1.5, .1, .1); B(r.mast, Y, .7, y + 3, 0, .1, .1, 1.5); B(r.mast, Y, -.7, y + 3, 0, .1, .1, 1.5); const q = B(r.mast, Y, 0, y + 1.5, .7, .08, 3.3, .08); q.rotation.z = .43; } r.top = G(g, 0, H, 0); B(r.top, '#fff', 0, .9, 1.4, 1.6, 1.8, 1.4); B(r.top, Y, 0, 4, 0, .5, 7, .5); for (const z of [-.6, .6]) B(r.top, Y, 20, 1.2, z, 40, .16, .16); B(r.top, Y, 20, 2.5, 0, 38, .16, .16); for (let x = 1; x < 40; x += 2) { const q = B(r.top, Y, x, 1.85, 0, .08, 1.6, .08); q.rotation.z = x % 4 < 2 ? .7 : -.7; } B(r.top, Y, -7, 1.2, 0, 14, .3, 1.4); B(r.top, '#7a7d80', -12, .3, 0, 3, 2.4, 1.8); r.trolley = G(r.top, 20, 1, 0); B(r.trolley, '#333', 0, 0, 0, 1.4, .4, 1.4); r.rope = B(r.trolley, '#222', 0, -.5, 0, .07, 1, .07); r.load = G(r.trolley, 0, -4, 0); B(r.load, '#d42a1e', 0, .3, 0, .5, .6, .5); r.cargo = B(r.load, '#9a4b2b', 0, -.9, 0, 6, .4, .7); r.H = H; g.position.set(L.b.x + L.b.w / 2 + 6.5, 0, L.b.z - 3); break;
        case 'mobilecrane': truck(8, '#e0573a'); r.top = G(g, -1.5, 1.6, 0); B(r.top, '#e0573a', 0, .5, 0, 2.4, 1.2, 2); { const q = G(r.top, 0, 1, 0); q.rotation.z = .95; B(q, Y, 9, 0, 0, 18, .55, .55); B(r.top, '#222', 10.4, 9, 0, .07, 13, .07); r.cargo = B(r.top, '#7d8f98', 10.4, 2.6, 0, 2.6, 1.6, 1.8); } break;
        case 'hoist': r.mast = G(g, 0, 0, 0); B(r.mast, '#c9372c', 0, H / 2 - 5, 0, .5, H - 10, .5); r.car = G(g, 0, 0, 0); B(r.car, '#c9372c', 0, 1.4, 1.5, 1.7, 2.6, 2.4); g.position.set(L.b.x - L.b.w / 2 - 1.2, 0, L.b.z + 3); break;
        case 'excavator': track(); r.top = G(g, 0, .9, 0); B(r.top, Y, -.4, .7, 0, 2.8, 1.2, 2.2); B(r.top, '#a9d3e0', .7, 1.5, -.6, 1.2, 1.3, 1); r.boom = G(r.top, 1.1, .8, .3); B(r.boom, Y, 1.9, 0, 0, 3.8, .4, .4); r.arm = G(r.boom, 3.8, 0, 0); B(r.arm, Y, 1.2, 0, 0, 2.4, .3, .3); r.bucket = B(r.arm, '#444', 2.5, -.3, 0, .9, .8, .9); break;
        case 'truck': truck(6.6, '#d9822b'); r.bed = B(g, '#6d7174', -.9, 1.9, 0, 4.4, 1.4, 2.2); r.soil = B(g, '#a58a63', -.9, 2.7, 0, 4, .6, 1.9); break;
        case 'delivery': truck(9, '#3f6f9f'); r.cargo = B(g, '#b88a52', -1, 1.7, 0, 6, 1.2, 1.8); break;
        case 'mixer': truck(7.4, '#4f8a5b'); r.drum = B(g, '#d8d6cf', -1.1, 2.3, 0, 2.2, 4.2, 2.2, 'cyl'); r.drum.rotation.z = 1.35; break;
        case 'pump': truck(8.4, '#c9372c'); r.b1 = B(this.mach, '#c9372c', 0, 0, 0, .3, 1, .3); r.b2 = B(this.mach, '#c9372c', 0, 0, 0, .26, 1, .26); r.hose = B(this.mach, '#333', 0, 0, 0, .2, 1, .2); break;
        case 'rig': track(); B(g, Y, -.6, 1.6, 0, 3, 1.5, 2.2); B(g, '#777', 2, 7, 0, .7, 14, .7); r.auger = B(g, '#444', 2.6, 5, 0, .7, 9, .7, 'cyl'); break;
        case 'roller': B(g, Y, -.4, 1.3, 0, 2.6, 1.1, 1.7); B(g, '#a9d3e0', -.2, 2.2, 0, 1.3, .9, 1.4); { r.drum = B(g, '#5d6063', 1.6, .75, 0, 1.5, 2, 1.5, 'cyl'); r.drum.rotation.x = Math.PI / 2; } wheel(g, -1.3, -.8, .7); wheel(g, -1.3, .8, .7); break;
        case 'paver': track(); B(g, Y, 0, 1.4, 0, 3.6, 1.1, 2.6); B(g, '#333', -2.2, .5, 0, .8, .5, 6); B(g, '#555', 2.2, 1.3, 0, 1.4, .9, 2.8); break;
        default: truck(6, '#777');
      }
      g.userData.res = m.id; if (r.b1) for (const b of [r.b1, r.b2, r.hose]) b.userData.res = m.id; this.mach.add(g); this.rigs.set(m.id, r);
    }
  }
  #plant(ctx, st, res, t, sel) {
    const L = this.L, b = L.b, seg = (m, p, q) => { const d = q.clone().sub(p), l = d.length(); m.visible = l > .1; m.position.copy(p).addScaledVector(d, .5); m.scale.y = l; m.quaternion.setFromUnitVectors(UP, d.normalize()); }, go = (g, p, q, k) => { g.position.lerpVectors(p, q, k); g.rotation.y = Math.atan2(-(q.z - p.z), q.x - p.x); }; let park = 0;
    for (const [id, r] of this.rigs) {
      const s = res.get(id), g = r.g, vis = s && s.phase !== 'away'; g.visible = !!vis; if (r.b1) r.b1.visible = r.b2.visible = r.hose.visible = false; if (!vis) continue;
      const a = s.on[0], opr = s.phase === 'operating', d = a && ctx.dates.get(a.id), u = a ? ctx.C.get(a.cal).work(Math.min(d.s, t), t) / HOUR / 8 : 0, ph = u - Math.floor(u), tp = r.m.type;
      const p = a ? this.spots.get(a.id) || this.spot(ctx, a, st) : null, slot = V(this.yard.x + park % 3 * 6, 0, this.yard.z + (park / 3 | 0) * 11); if (tp !== 'towercrane' && tp !== 'hoist') park++;
      if (tp === 'towercrane') { r.mast.scale.y = Math.max(.02, s.built); r.top.visible = s.built > .85; r.top.position.y = r.H * s.built; const o = g.position, yd = V(this.yard.x - 12, 0, this.yard.z); let tgt = p || V(o.x + 20, 0, o.z + 14), k = opr ? ease(tri(ph * 2)) : .15; const A = q => Math.atan2(-(q.z - o.z), q.x - o.x), R = q => Math.min(38, Math.max(4, Math.hypot(q.x - o.x, q.z - o.z))), a0 = A(yd); let da = A(tgt) - a0; da -= Math.round(da / 6.28318) * 6.28318; r.top.rotation.y = a0 + da * k; r.trolley.position.x = R(yd) + (R(tgt) - R(yd)) * k; const y = opr ? Math.max(2.5, r.H - (tgt.y + 2 + (1 - Math.abs(2 * k - 1)) * 6)) : 6; r.rope.scale.y = y; r.rope.position.y = -y / 2; r.load.position.y = -y; r.cargo.visible = opr && ph * 2 % 1 < .5; continue; }
      if (tp === 'hoist') { r.mast.scale.y = Math.max(.02, s.built); r.car.position.y = opr && p ? p.y * ease(tri(ph * 3)) : 0; continue; }
      if (!a || !p) { g.position.copy(slot); g.rotation.y = Math.PI / 2; if (s.phase === 'arriving' || s.phase === 'departing') { const q = s.phase === 'arriving' ? 1 : 0; go(g, q ? this.gate : slot, q ? slot : this.gate, .5); } continue; }
      const inB = L.hasB && this.zones.get(a.zone)?.lvl != null, pit = a.zone === 'PIT', edge = b.z + b.d / 2; let x = p.x, z = p.z, y = 0;
      if (inB || pit) { z = edge + (pit ? 4.2 : 6); x = Math.max(b.x - b.w / 2 + 3, Math.min(b.x + b.w / 2 - 3, p.x)); }
      if (tp === 'excavator') { if (a.zone?.startsWith('RD')) { z = p.z; } else if (!inB && !pit) z = p.z - 1.6; g.position.set(x, y, z); const sw = ease(tri(ph * 6)); g.rotation.y = pit ? Math.PI / 2 : -Math.PI / 2; r.top.rotation.y = opr ? sw * 1.7 : 0; r.boom.rotation.z = opr ? .55 - .5 * (1 - sw) : .5; r.arm.rotation.z = opr ? -1.5 - .4 * (1 - sw) : -1.6; }
      else if (tp === 'truck' || tp === 'delivery' || tp === 'mixer') { const off = id === 'TR-02' ? .5 : 0, k = tri(ph * 2 + off), dest = V(x + (tp === 'mixer' ? 8 : 6), y, z + (tp === 'mixer' ? 3.5 : 2.6)), back = (ph * 2 + off) % 1 > .5; if (a.zone?.startsWith('RD')) dest.set(x + 7, .3, z); const kk = Math.min(1, k * 1.7); if (opr) go(g, back ? dest : this.gateIn, back ? this.gateIn : dest, back ? 1 - kk : kk); else { g.position.copy(dest); g.rotation.y = Math.PI; } if (r.soil) r.soil.visible = back; if (r.cargo) r.cargo.visible = !back; if (r.drum && opr) r.drum.rotation.y = u * 40; }
      else if (tp === 'pump') { g.position.set(b.x - 4, 0, edge + 8); g.rotation.y = 0; const f = V(b.x - 5, 2.4, edge + 8), e = V(p.x, p.y + 4, p.z), mid = V((f.x + e.x) / 2, Math.max(f.y, e.y) + 7, (f.z * 2 + e.z) / 3); seg(r.b1, f, mid); seg(r.b2, mid, e); seg(r.hose, e, V(p.x, p.y + .6, p.z)); }
      else if (tp === 'rig') { g.position.set(p.x - 2.6, 0, p.z); g.rotation.y = 0; if (this.front.get(a.id)?.o.p[2] < b.z) { g.position.set(p.x, 0, p.z + 2.6); g.rotation.y = Math.PI / 2; } else if (!pit) g.position.z = p.z; r.auger.position.y = opr ? 2 + 4 * tri(ph * 5) : 6; r.auger.rotation.y = u * 60; }
      else if (tp === 'roller' || tp === 'paver') { const zn = this.zones.get(a.zone), q = tp === 'roller' ? (tri(ph * 4) - .5) * 12 : 0; g.position.set(Math.max(zn.x - zn.w / 2 + 2, Math.min(zn.x + zn.w / 2 - 2, p.x + (opr ? q : 0) - (tp === 'roller' ? 5 : 0))), a.zone.startsWith('RD') ? .26 : 0, a.zone.startsWith('RD') ? zn.z + (tp === 'roller' ? (Math.floor(ph * 4) % 3 - 1) * 2.4 : 0) : zn.z - 2); g.rotation.y = 0; if (r.drum) r.drum.rotation.y = u * 30; }
      else if (tp === 'mobilecrane') { if (!inB && !pit) { x = b.x + b.w / 2 + 13; z = b.z + 6; } else z = edge + 9; g.position.set(x, 0, z); g.rotation.y = 0; r.top.rotation.y = 1.2 + (opr ? ease(tri(ph * 3)) * .9 : 0); r.cargo.visible = opr; }
      else g.position.set(x, y, z);
    }
  }
  #highlight(ctx, st, sel) {
    this.hi.traverse(o => { if (o.isMesh || o.isLine) { o.material.dispose(); if (o.userData.own) o.geometry.dispose(); } }); this.hi.clear(); const list = Array.isArray(sel) ? sel : sel ? [sel] : []; if (!list.length) return;
    const ids = new Set(list), its = this.items.filter(i => !i.mesh && i.o.t !== 'status' && i.binds.some(b => ids.has(b.a) && b.r !== 'st')).slice(0, 300), gs = {}; for (const i of its) (gs[i.o.g || 'box'] ||= []).push(i);
    for (const g in gs) { const m = new THREE.InstancedMesh(this.geo[g], new THREE.MeshBasicMaterial({ color: '#ffd500', transparent: true, opacity: .34, depthTest: false, depthWrite: false }), gs[g].length); gs[g].forEach((i, k) => m.setMatrixAt(k, M.compose(P.set(...i.o.p), Q.identity(), S.set(...i.o.s.map(v => v + .06))))); m.renderOrder = 5; m.userData.noPick = 1; m.frustumCulled = false; this.hi.add(m); }
    for (const i of this.items) if (i.mesh && i.binds.some(b => ids.has(b.a))) { const m = new THREE.Mesh(i.mesh.geometry, new THREE.MeshBasicMaterial({ color: '#ffd500', transparent: true, opacity: .4, depthTest: false })); m.position.set(...i.o.p); m.renderOrder = 5; m.userData.noPick = 1; this.hi.add(m); }
    for (const id of list) { const z = this.zones.get(ctx.map.get(id)?.zone); if (!z || z.id === 'SITE') continue; const e = new THREE.LineSegments(new THREE.EdgesGeometry(this.geo.box), new THREE.LineBasicMaterial({ color: '#111', depthTest: false, transparent: true, opacity: .75 })); e.userData.own = 1; e.position.set(z.x, (z.y0 + z.y1) / 2, z.z); e.scale.set(z.w + .4, z.y1 - z.y0, z.d + .4); e.renderOrder = 6; this.hi.add(e); }
  }
  #tags(ctx, st, res, t, sel) {
    const L = this.tagList = [], sl = new Set([].concat(sel || []));
    for (const a of ctx.acts) { const s = st.get(a.id); const z = this.zones.get(a.zone); if (this.opts.cut != null && z?.lvl > this.opts.cut) continue; if (sl.has(a.id)) { const p = this.spots.get(a.id) || (z ? V(z.x, z.y1, z.z) : null); if (p) L.push({ p: p.clone().add(V(0, 2.6, 0)), k: 'sel', t: a.name, act: a.id }); } else if (a.insp && isHold(s.st) && z) L.push({ p: V(z.x, z.y0 + 1.4, z.z), k: 'hold', t: `${STATUS[s.st][1]} ${a.zone} ${STATUS[s.st][0].toLowerCase()}`, act: a.id }); }
    if (this.opts.labels) { for (const [id, r] of this.rigs) { const s = res.get(id); if (!s || !r.g.visible) continue; const c = s.booked.length > (s.m.count || 1); if (s.phase === 'operating' || c) L.push({ p: r.g.position.clone().add(V(0, r.H ? r.H * s.built + 5 : 4.6, 0)), k: c ? 'hold' : 'm', t: c ? `✕ ${id} booked twice` : id, res: id }); } }
    this.labels.replaceChildren(...L.slice(0, 26).map(l => { const e = document.createElement('button'); e.className = 'tag ' + l.k; e.textContent = l.t; e.onclick = () => this.onPick(l.act ? { acts: [l.act] } : { res: l.res }); l.e = e; return e; })); this.tagList = L.slice(0, 26);
  }
  #place() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = V(0, 0, 0); for (const l of this.tagList || []) { v.copy(l.p).project(this.cam); const on = v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.02; l.xy = on ? [(v.x + 1) / 2, (1 - v.y) / 2] : null; l.e.style.display = on ? '' : 'none'; if (on) l.e.style.transform = `translate(-50%,-100%) translate(${(v.x + 1) / 2 * w}px,${(1 - v.y) / 2 * h}px)`; } }
  render(force) {
    if (!this.dirty && !force) return; this.dirty = false; const far = this.cam.position.distanceTo(this.ctl.target) > 170; // level of detail: small services drop out at distance
    if (far !== this.far) { this.far = far; for (const m of this.world.children) if (m.userData.kind === 'detail') m.visible = !far; } this.r.render(this.s, this.cam); this.#place();
  }
  pick(cx, cy) {
    const b = this.canvas.getBoundingClientRect(), ray = this.ray ||= new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((cx - b.left) / b.width * 2 - 1, 1 - (cy - b.top) / b.height * 2), this.cam); this.s.updateMatrixWorld();
    for (const h of ray.intersectObjects([this.people, this.mach, this.world], true)) {
      if (h.object.userData.noPick) continue; let o = h.object; if (o.parent === this.people) { const w = this.who[h.instanceId]; if (w && !['tool', 'tool2'].some(k => this.body[k] === o)) return { acts: [w.act], crew: w.crew }; continue; }
      let res = null; for (let q = o; q && q !== this.mach; q = q.parent) if (q.userData.res) res = q.userData.res; if (res) { if (this.rigs.get(res).g.visible) return { res }; continue; }
      const it = o.userData.ids?.[h.instanceId ?? 0]; if (!it || !(it.v > 0)) continue; if (this.opts.under && it.o.ground) continue; return { obj: it.o, acts: [...new Set(it.binds.map(b => b.a))] };
    }
    return null;
  }
}
