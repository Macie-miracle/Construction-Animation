// Optional IFC model. Geometry is read once with web-ifc and stored with the project as compact triangle data keyed by GlobalId.
const KEEP = /^IFC(WALL|SLAB|COLUMN|BEAM|FOOTING|PILE|ROOF|STAIR|RAMP|DOOR|WINDOW|CURTAINWALL|PLATE|MEMBER|COVERING|RAILING|BUILDINGELEMENTPROXY|FLOW|DUCT|PIPE|CABLE|PUMP|FAN|VALVE|TANK|TRANSPORTELEMENT|REINFORCING|FURNISHING|SANITARY|LIGHT|AIRTERMINAL|UNITARY|FURNITURE|CHILLER|COOLING|BOILER|FIRESUPPRESSION|EARTHWORKS|PAVEMENT|COURSE|KERB|DISTRIBUTION|OUTLET|SWITCHING|ELECTRIC)/;
const MAP = [[/COLUMN/, 'column'], [/BEAM|MEMBER/, 'column'], [/SLAB|RAMP|STAIR/, 'slab'], [/WALL(?!.*CURTAIN)|PLATE/, 'wall'], [/CURTAIN|WINDOW/, 'facade'], [/DOOR/, 'door'], [/COVERING/, 'ceiling'], [/ROOF/, 'roof'], [/FOOTING/, 'raft'], [/PILE/, 'pile'], [/DUCT|AIRTERMINAL|FAN/, 'duct'], [/PIPE|VALVE|PUMP|SANITARY/, 'pipe'], [/CABLE/, 'tray'], [/REINFORC/, 'rebar'], [/LIGHT/, 'light'], [/TRANSPORT/, 'liftcar'], [/PAVEMENT/, 'asphalt'], [/COURSE/, 'subbase'], [/KERB/, 'kerb'], [/CHILLER|BOILER|UNITARY|COOLING|TANK/, 'plant']];
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
export async function parseIFC(W, api, u8, name) {
  const m = api.OpenModel(u8, { COORDINATE_TO_ORIGIN: true }); if (m < 0) throw new Error('This IFC file could not be opened.');
  try {
    const V = x => x?.value ?? x ?? '', schema = api.GetModelSchema(m), storey = new Map(), lv = [];
    const ids = t => { const v = api.GetLineIDsWithType(m, t), o = []; for (let i = 0; i < v.size(); i++) o.push(v.get(i)); return o; };
    for (const id of ids(W.IFCBUILDINGSTOREY)) { const l = api.GetLine(m, id); lv.push({ id, name: V(l.Name) || V(l.LongName), el: +V(l.Elevation) || 0 }); } lv.sort((a, b) => a.el - b.el);
    const zero = Math.max(0, lv.findIndex(l => l.el >= -1e-6)); lv.forEach((l, i) => { const g = String(l.name).match(/-?\d+/); l.lvl = i - zero; l.label = l.name || (g ? g[0] : 'Storey ' + i); });
    const st = new Map(lv.map(l => [l.id, l])); for (const id of ids(W.IFCRELCONTAINEDINSPATIALSTRUCTURE)) { const r = api.GetLine(m, id), s = st.get(V(r.RelatingStructure)); if (s) for (const e of r.RelatedElements || []) storey.set(V(e), s); }
    for (const id of ids(W.IFCRELAGGREGATES)) { const r = api.GetLine(m, id), s = storey.get(V(r.RelatingObject)); if (s) for (const e of r.RelatedObjects || []) if (!storey.has(V(e))) storey.set(V(e), s); }
    const objs = [], skipped = {}; let tris = 0; const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    api.StreamAllMeshes(m, mesh => {
      const id = mesh.expressID, tn = api.GetNameFromTypeCode(api.GetLineType(m, id)).toUpperCase(); if (!KEEP.test(tn)) { skipped[tn] = (skipped[tn] || 0) + 1; return; }
      const P = [], I = []; let col = null;
      for (let k = 0; k < mesh.geometries.size(); k++) { const g = mesh.geometries.get(k), G = api.GetGeometry(m, g.geometryExpressID), v = api.GetVertexArray(G.GetVertexData(), G.GetVertexDataSize()), ix = api.GetIndexArray(G.GetIndexData(), G.GetIndexDataSize()), M = g.flatTransformation, b = P.length / 3; col ||= [g.color.x, g.color.y, g.color.z]; for (let i = 0; i < v.length; i += 6) { const x = v[i], y = v[i + 1], z = v[i + 2]; P.push(M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]); } for (const i of ix) I.push(i + b); G.delete?.(); }
      if (!I.length) return; tris += I.length / 3; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i++) { const a = i % 3; if (P[i] < lo[a]) lo[a] = P[i]; if (P[i] > hi[a]) hi[a] = P[i]; } for (let a = 0; a < 3; a++) { box[a] = Math.min(box[a], lo[a]); box[a + 3] = Math.max(box[a + 3], hi[a]); }
      const c = lo.map((v, a) => (v + hi[a]) / 2), line = api.GetLine(m, id), s = storey.get(id); for (let i = 0; i < P.length; i++) P[i] -= c[i % 3];
      objs.push({ id: V(line.GlobalId) || 'IFC-' + id, t: MAP.find(([r]) => r.test(tn))?.[1] || 'ifc', cls: tn, name: V(line.Name) || tn, p: c, s: hi.map((v, a) => Math.max(.01, v - lo[a])), lvl: s?.lvl ?? null, storey: s?.label, zone: s ? (s.lvl < 0 ? 'B' + -s.lvl : 'L' + String(s.lvl).padStart(2, '0')) : 'SITE', grow: 'y', g: 'mesh', col, v: b64(new Uint8Array(new Float32Array(P).buffer)), i: b64(new Uint8Array(new Uint32Array(I).buffer)) });
    });
    if (!objs.length) throw new Error('No building elements with geometry were found in this IFC file.');
    const dx = (box[0] + box[3]) / 2, dz = (box[2] + box[5]) / 2, gy = lv[zero] && objs.some(o => o.lvl === 0) ? Math.min(...objs.filter(o => o.lvl === 0).map(o => o.p[1] - o.s[1] / 2)) : box[1]; for (const o of objs) { o.p[0] -= dx; o.p[2] -= dz; o.p[1] -= gy; }
    return { name, schema, objs, storeys: lv.map(l => ({ name: l.label, lvl: l.lvl, el: l.el })), tris, skipped };
  } finally { api.CloseModel(m); }
}
