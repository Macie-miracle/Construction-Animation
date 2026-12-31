// Suggests links between model objects and activities by level, zone, trade and object type.
const RX = {
  formwork: /form ?work|falsework|shutter/i, prop: /form ?work|falsework|prop/i, rebar: /reinforc|rebar|steel fix/i, column: /pour|concrete|column|frame|structur/i, wall: /pour|concrete|core|wall|structur/i, slab: /pour|concrete|slab|structur/i,
  facade: /fa[cç]ade|clad|curtain|envelope|window/i, duct: /duct|hvac|mechanical|ventil/i, pipe: /pipe|plumb|water/i, waste: /pipe|plumb|waste|drain/i, spk: /sprinkler|fire/i, tray: /tray|electric|cable/i, conduit: /rough|conduit|electric/i, partition: /partition|dry ?wall|blockwork|stud/i, ceiling: /ceiling/i, membrane: /waterproof|membrane|tank/i, tile: /til(e|ing)/i, door: /door|fixture|joinery/i, light: /light|second fix|switch|grille/i, riser: /riser/i, soil: /excavat|trench|dig/i, pile: /pil(e|ing)/i, retwall: /retention|retaining|secant|sheet/i, raft: /raft|foundation/i, drain: /drain|pipe/i, chamber: /pipe|chamber|manhole/i, bedding: /bedding/i, backfill: /backfill/i, subgrade: /sub-?grade/i, subbase: /sub-?base/i, asphalt: /asphalt|pav(e|ing)|surfac/i, kerb: /kerb|curb/i, marking: /marking|kerb/i, tree: /landscap|plant(ing)?\b/i, hoarding: /hoarding|mobilis/i, cabin: /cabin|mobilis|hoarding/i, plant: /plant|ahu|chiller/i, liftcar: /lift|elevator/i, roof: /roof/i, lamp: /lighting|kerb/i,
};
const REMOVE = /strip|remove|demob|dismantl|strike/i, NOT = /inspect|test|procure|design|approv|deliver|handover/i;
const lvlOf = s => { let m; if (/\bbasement\b|\bB\d\b/i.test(s)) { m = s.match(/(?:basement|\bB)\s*-?(\d+)/i); return -(m ? +m[1] : 1); } if (/ground/i.test(s)) return 0; m = s.match(/\b(?:level|floor|storey|L)\s*-?0*(\d+)\b/i); return m ? +m[1] : null; };
export function suggest(objs, acts, minScore = 3) {
  const A = acts.filter(a => !a.ms && !a.insp).map(a => { const s = `${a.name} ${a.wbs || ''} ${a.id}`; return { a, s: a.name, lvl: lvlOf(s), rm: REMOVE.test(a.name), no: NOT.test(a.name) }; }), out = [], cache = new Map();
  for (const o of objs) {
    if (o.t === 'status') continue; const key = [o.t, o.lvl, o.zone].join('|'); let c = cache.get(key);
    if (!c) {
      const rx = RX[o.t] || new RegExp((o.cls || o.t).replace(/^Ifc/, ''), 'i'), l = [];
      for (const x of A) { if (x.no || !rx.test(x.s)) continue; let sc = 2; const why = ['type']; if (o.zone && x.a.zone === o.zone) { sc += 3; why.push('zone'); } if (o.lvl != null && x.lvl != null) { if (x.lvl === o.lvl) { sc += 2; why.push('level'); } else continue; } else if (o.lvl == null && x.lvl == null) sc += 1; const temp = ['formwork', 'prop', 'soil', 'hoarding', 'cabin'].includes(o.t); if (x.rm && !temp) continue; l.push({ a: x.a.id, r: o.t === 'soil' || x.rm ? 'out' : 'in', score: sc, why }); }
      l.sort((p, q) => q.score - p.score); c = l; cache.set(key, c);
    }
    const best = c.filter(x => x.score >= minScore), use = []; const i = best.find(x => x.r === 'in'), r = best.find(x => x.r === 'out'); if (i) use.push(i); if (r) use.push(r);
    if (use.length) out.push({ o: o.id, links: use });
  }
  // objects sharing a link are built one after another
  const g = new Map(); for (const s of out) for (const l of s.links) (g.get(l.a + l.r) || g.set(l.a + l.r, []).get(l.a + l.r)).push(l);
  for (const l of g.values()) l.forEach((x, k) => { x.f = [k / l.length, (k + 1) / l.length]; });
  return out;
}
export const unmappedActs = (acts, by) => { const used = new Set([...by.values()].flat().map(b => b.a)); return acts.filter(a => !a.ms && !used.has(a.id)); };
