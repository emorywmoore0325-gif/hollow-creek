// Hollow Creek — hired crew run jobs on their own.
// Send a hired hand to a call on the board and they take the company's gear out of the yard: they hitch the
// equipment trailer, strap the mower down (or pin the V-plow on a truck), drive the roads to the property, do
// the work where you can see it, take payment and drive the rig home. The gear is gone while they're out.
'use strict';
(() => {
  const G = HC.Game, U = HC.Units, TS = HC.TILE || 32, PXM = 32 / 3;
  const T = HC.T;

  // which jobs a crew can run alone, and how good each hand is at them (0..1)
  const CAN = {
    lawn_mowing: { gear: 'mower', skill: { ground: 0.95, operator: 0.86, climber: 0.8 } },
    leaf_cleanup: { gear: 'mower', skill: { ground: 0.93, operator: 0.84, climber: 0.8 } },
    snow_plowing: { gear: 'plow', skill: { operator: 0.95, ground: 0.86, climber: 0.8 } },
    snow_lot: { gear: 'plow', skill: { operator: 0.94, ground: 0.82, climber: 0.76 } },
    hazard_tree: { gear: 'saw', skill: { climber: 0.96 } },
  };
  const STAMP = new Set(['lawn_mowing', 'hazard_tree']);
  const WHAT = { mower: 'mowing', plow: 'plowing', saw: 'taking the tree down' };

  const C = () => HC.company;
  const jobsOut = () => (C().crewJobs = C().crewJobs || []);
  const isOut = (id) => jobsOut().some((c) => c.crew === id);
  // a hand who is out on a job isn't beside you, so their bonus on your own job is gone until they're back
  { const crew0 = HC.Co.crew; HC.Co.crew = (id, yes, no) => (isOut(id) ? no : crew0(id, yes, no)); }

  // ---------- picking the gear ----------
  const S0 = () => HC.session;
  const inYard = (u) => !!HC.World.yardAt(u.x, u.y);
  const free = (S, u) => u && !u.hidden && !u.boarded && !u.crewOut && !u.occupied && S.active !== u.kind && !(HC.Net && HC.Net.heldBy && HC.Net.heldBy(u.kind));
  const towsOK = (u, t) => {
    const TT = HC.TRAILERS[t.kind], E = HC.EQUIP[u.kind], B = HC.EQUIP[HC.baseOf(u.kind)];
    return E.tows && !(TT.gooseneck && !E.gooseneck) && !(TT.heavy && !B.heavyHaul);
  };
  const trucks = (S) => Object.values(S.units).filter((u) => U.isTruck(u.kind) && free(S, u) && inYard(u) && !u.on && !HC.EQUIP[HC.baseOf(u.kind)].noCrew);
  const ridersOn = (S, t) => Object.values(S.units).filter((o) => o.on && o.on.id === t.id);
  function mowerRig(S) {
    const mowers = Object.values(S.units).filter((u) => HC.baseOf(u.kind) === 'mower' && !u.hidden && !u.crewOut && S.active !== u.kind && (inYard(u) || u.on));
    for (const tk of trucks(S)) {
      if (!HC.EQUIP[tk.kind].tows) continue;
      const hitched = S.trailers.find((t) => t.hitch === tk.kind && !U.isBed(t));
      // already loaded: the mower strapped on the trailer behind this truck
      if (hitched) {
        const m = mowers.find((q) => q.on && q.on.id === hitched.id);
        if (m && ridersOn(S, hitched).length === 1) return { truck: tk, trailer: hitched, mower: m };
        continue; // the truck has something else behind it
      }
      for (const t of S.trailers) {
        const TT = HC.TRAILERS[t.kind];
        if (t.hitch || U.isBed(t) || !TT || !TT.deck || !TT.slots || HC.EQUIP[t.kind] || (t.cargo && t.cargo.length) || !inYard(t) || !towsOK(tk, t)) continue;
        const on = ridersOn(S, t);
        const m = on.length === 1 && mowers.includes(on[0]) ? on[0] : !on.length ? mowers.find((q) => !q.on && free(S, q)) : null;
        if (m && !(S.attachments || []).some((a) => a.on === 'trailer:' + t.id)) return { truck: tk, trailer: t, mower: m };
      }
    }
    return null;
  }
  function plowRig(S) {
    const fits = HC.ATT_FITS && HC.ATT_FITS.truckplow;
    const plows = (S.attachments || []).filter((a) => a.kind === 'truckplow');
    for (const tk of trucks(S)) {
      if (fits && !fits(tk.kind)) continue;
      const on = plows.find((a) => a.on === tk.kind);
      if (on) return { truck: tk, plow: on };
    }
    const loose = plows.find((a) => !a.on && HC.World.yardAt(a.x, a.y));
    if (!loose) return null;
    const tk = trucks(S).find((u) => (!fits || fits(u.kind)) && !(S.attachments || []).some((a) => a.on === u.kind && a.kind !== 'spreader'));
    return tk ? { truck: tk, plow: loose } : null;
  }
  function rigFor(S, gear) {
    if (gear === 'mower') return mowerRig(S);
    if (gear === 'plow') return plowRig(S);
    const tk = trucks(S).find((u) => !S.trailers.some((t) => t.hitch === u.kind && !U.isBed(t)));
    return tk ? { truck: tk } : null;
  }
  const NEEDS = {
    mower: 'a pickup, an equipment trailer and a mower parked in your yard',
    plow: 'a pickup or dump truck and the V-plow in your yard',
    saw: 'a pickup parked in your yard with nothing hitched',
  };
  function hands(type) {
    const can = CAN[type];
    if (!can) return [];
    return Object.keys(can.skill).filter((id) => C().crew && C().crew[id] && !isOut(id)).sort((a, b) => can.skill[b] - can.skill[a]);
  }
  // what the board shows: null (no crew option), or { ok, text }
  function offer(j) {
    const can = CAN[j.type], S = S0();
    if (!can || !S || j.lost) return null;
    const hired = Object.keys(can.skill).filter((id) => C().crew && C().crew[id]);
    if (!hired.length) return null;
    const avail = hands(j.type);
    if (!avail.length) return { ok: false, text: `${hired.map((id) => HC.CREW[id].name.split(' ')[0]).join(' and ')} ${hired.length > 1 ? 'are' : 'is'} out on a job.` };
    const rig = rigFor(S, can.gear);
    if (!rig) return { ok: false, text: `To send ${HC.CREW[avail[0]].name.split(' ')[0]}, leave ${NEEDS[can.gear]}.` };
    return { ok: true, who: avail[0], text: `Send ${HC.CREW[avail[0]].name.split(' ')[0]} with the ${HC.EQUIP[rig.truck.kind].short.toLowerCase()}` };
  }

  // ---------- route finding on the tile map ----------
  let grid = null;
  function buildGrid() {
    const W = HC.world, w = W.w, h = W.h, cost = new Float32Array(w * h), block = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = W.tile(x, y), i = y * w + x;
      if (t === T.WATER || t === T.ROCKFACE || t === -1) { block[i] = 1; continue; }
      cost[i] = t === T.ROAD || t === T.ASPHALT || t === T.LOTLINE ? 1 : t === T.GRAVEL || t === T.DIRTROAD || t === T.QUARRY ? 1.5 : 4;
    }
    const mark = (x0, y0, x1, y1) => {
      for (let y = Math.max(0, Math.floor(y0 / TS)); y <= Math.min(h - 1, Math.floor(y1 / TS)); y++)
        for (let x = Math.max(0, Math.floor(x0 / TS)); x <= Math.min(w - 1, Math.floor(x1 / TS)); x++) block[y * w + x] = 1;
    };
    for (const hs of W.houses) mark(hs.x, hs.y, hs.x + hs.w, hs.y + hs.h);
    for (const f of W.fences) if (!f.broken) mark(f.x + 1, f.y + 1, f.x + f.w - 1, f.y + f.h - 1);
    for (const b of W.boulders) mark(b.x - b.r * 0.6, b.y - b.r * 0.6, b.x + b.r * 0.6, b.y + b.r * 0.6);
    for (const t of W.trees) if (t.state === 'standing') { const x = Math.floor(t.x / TS), y = Math.floor(t.y / TS); if (x >= 0 && y >= 0 && x < w && y < h) block[y * w + x] = 1; }
    // keep off the edges of things: a rig with a trailer needs room
    const near = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (block[i]) continue;
      if (block[i - 1] || block[i + 1] || block[i - w] || block[i + w]) near[i] = 2.5;
    }
    for (let i = 0; i < w * h; i++) cost[i] += near[i];
    grid = { w, h, cost, block, at: performance.now() };
    return grid;
  }
  const gridNow = () => (grid && performance.now() - grid.at < 20000 ? grid : buildGrid());
  // A* over tiles, 8 directions (no cutting the corner of something solid). Returns pixel waypoints.
  function route(x0, y0, x1, y1, box) {
    const g = gridNow(), w = g.w, h = g.h;
    let sx = HC.clamp(Math.floor(x0 / TS), 0, w - 1), sy = HC.clamp(Math.floor(y0 / TS), 0, h - 1);
    let ex = HC.clamp(Math.floor(x1 / TS), 0, w - 1), ey = HC.clamp(Math.floor(y1 / TS), 0, h - 1);
    const okAt = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !g.block[y * w + x] && (!box || (x >= box[0] && y >= box[1] && x <= box[2] && y <= box[3]));
    const nearestOpen = (x, y) => { if (okAt(x, y)) return [x, y]; for (let r = 1; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (okAt(x + dx, y + dy)) return [x + dx, y + dy]; return null; };
    const s = nearestOpen(sx, sy), e = nearestOpen(ex, ey);
    if (!s || !e) return null;
    [sx, sy] = s; [ex, ey] = e;
    const N = w * h, gs = new Float32Array(N).fill(1e9), from = new Int32Array(N).fill(-1), shut = new Uint8Array(N);
    const heap = [], push = (i, f) => { heap.push([f, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const si = sy * w + sx, ei = ey * w + ex;
    gs[si] = 0; push(si, 0);
    const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    let n = 0;
    while (heap.length && n++ < 400000) {
      const [, i] = pop();
      if (shut[i]) continue;
      if (i === ei) break;
      shut[i] = 1;
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy, dl] of D) {
        const nx = x + dx, ny = y + dy;
        if (!okAt(nx, ny)) continue;
        if (dx && dy && (!okAt(x + dx, y) || !okAt(x, y + dy))) continue;
        const j = ny * w + nx, c = gs[i] + dl * (g.cost[i] + g.cost[j]) * 0.5;
        if (c < gs[j]) { gs[j] = c; from[j] = i; push(j, c + Math.hypot(ex - nx, ey - ny)); }
      }
    }
    if (from[ei] < 0 && ei !== si) return null;
    const pts = [];
    for (let i = ei; i >= 0; i = from[i]) { pts.push({ x: (i % w + 0.5) * TS, y: (((i / w) | 0) + 0.5) * TS, road: g.cost[i] < 1.6 }); if (i === si) break; }
    pts.reverse();
    pts.push({ x: x1, y: y1, road: false });
    return pts;
  }

  // ---------- the property: where to park, and the work pattern ----------
  function parkSpot(p) {
    const W = HC.world, rd = W.roads.filter((r) => r.name === p.road);
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    let best = null, bd = 1e18;
    for (const r of rd.length ? rd : W.roads) for (let i = 0; i < r.pts.length; i += 2) {
      const q = r.pts[i], x = q[0] * TS, y = q[1] * TS, d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < bd) { bd = d; best = { x, y, i, r }; }
    }
    if (!best) return { x: p.x + p.w / 2, y: p.y + p.h + TS, a: 0 };
    const a0 = best.r.pts[Math.max(0, best.i - 3)], a1 = best.r.pts[Math.min(best.r.pts.length - 1, best.i + 3)];
    let a = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]);
    // pull over on the property's side of the road
    const nx = -Math.sin(a), ny = Math.cos(a), side = Math.sign((cx - best.x) * nx + (cy - best.y) * ny) || 1;
    return { x: best.x + nx * side * TS * 0.9, y: best.y + ny * side * TS * 0.9, a };
  }
  function pattern(p, gear, from) {
    const g = gridNow(), W = HC.world;
    const x0 = Math.ceil(p.x / TS), y0 = Math.ceil(p.y / TS), x1 = Math.floor((p.x + p.w) / TS) - 1, y1 = Math.floor((p.y + p.h) / TS) - 1;
    const open = (x, y) => x >= x0 && y >= y0 && x <= x1 && y <= y1 && !g.block[y * g.w + x];
    let cells = (t) => t !== T.ROAD && t !== T.GRAVEL && t !== T.ASPHALT && t !== T.LOTLINE && t !== T.DIRTROAD;
    if (gear === 'mower') { let n = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (open(x, y) && W.tile(x, y) === T.TALL) n++; if (n >= 10) cells = (t) => t === T.TALL; }
    if (gear === 'plow') {
      const paved = (t) => t === T.ASPHALT || t === T.LOTLINE || t === T.GRAVEL || t === T.SNOW || t === T.SALT || t === T.PAVER;
      let n = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (open(x, y) && paved(W.tile(x, y))) n++;
      if (n >= 8) cells = paved;
      else { // no drive to speak of: plow the front apron, the strip nearest the road
        const ps = parkSpot(p), nearTop = Math.abs(ps.y - p.y) < Math.abs(ps.y - (p.y + p.h));
        const lo = nearTop ? y0 : y1 - 3, hi = nearTop ? y0 + 3 : y1;
        cells = (t, x, y) => y >= lo && y <= hi;
      }
    }
    const rows = [];
    const step = gear === 'plow' ? 1 : 1; // a 3 m tile is about one mower deck or one plow width
    for (let y = y0, k = 0; y <= y1; y += step, k++) {
      const row = [];
      for (let x = x0; x <= x1; x++) if (open(x, y) && cells(W.tile(x, y), x, y)) row.push(x);
      if (row.length) rows.push({ y, xs: k % 2 ? row.reverse() : row });
    }
    const pts = [];
    let last = from;
    const box = [x0 - 1, y0 - 1, x1 + 1, y1 + 1];
    for (const r of rows) {
      // runs of neighbouring cells drive straight; a gap (a house, a tree) goes around on a short route
      let runStart = r.xs[0];
      for (let i = 0; i < r.xs.length; i++) {
        const x = r.xs[i], nx = r.xs[i + 1];
        if (nx !== undefined && Math.abs(nx - x) === 1) continue;
        const a = { x: (runStart + 0.5) * TS, y: (r.y + 0.5) * TS }, b = { x: (x + 0.5) * TS, y: (r.y + 0.5) * TS };
        if (last && HC.dist(last.x, last.y, a.x, a.y) > TS * 1.5) { const link = route(last.x, last.y, a.x, a.y, box); if (link) pts.push(...link.slice(1, -1)); }
        pts.push(a, b);
        last = b; runStart = nx;
      }
    }
    return pts;
  }
  const pathLen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += HC.dist(pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y); return L; };

  // ---------- driving ----------
  // follow a path by steering at a point a little way ahead (smooth through the tile corners); returns true at the end
  function drive(u, pts, st, dt, spd, look) {
    if (!pts || !pts.length) return true;
    let k = st.k || 0;
    while (k < pts.length - 1 && HC.dist(u.x, u.y, pts[k].x, pts[k].y) < look) k++;
    st.k = k;
    const tgt = pts[k], d = HC.dist(u.x, u.y, tgt.x, tgt.y);
    if (k >= pts.length - 1 && d < 6) { u.v = 0; u.moving = false; return true; }
    const want = Math.atan2(tgt.y - u.y, tgt.x - u.x), turn = HC.angDiff(u.a, want);
    const maxTurn = (spd > 60 ? 1.4 : 2.6) * dt;
    u.a += HC.clamp(turn, -maxTurn, maxTurn);
    // the player's machines have the right of way: wait for them to clear
    const S = S0(), me = S.units[S.active];
    const ahead = me && me !== u && Math.abs(HC.angDiff(u.a, Math.atan2(me.y - u.y, me.x - u.x))) < 0.6 && HC.dist(u.x, u.y, me.x, me.y) < (u.r || 16) * 2 + (me.r || 12) + 22;
    let v = ahead ? 0 : spd * Math.max(0.3, 1 - Math.abs(turn) * 0.8);
    if (k >= pts.length - 1) v = Math.min(v, Math.max(8, d * 1.5));
    u.v = HC.lerp(u.v || 0, v, Math.min(1, dt * 2.5));
    u.x += Math.cos(u.a) * u.v * dt; u.y += Math.sin(u.a) * u.v * dt;
    u.moving = Math.abs(u.v) > 1;
    return false;
  }

  // ---------- the job, start to finish ----------
  const live = new Map(); // per crew job: paths and steering state (rebuilt after a reload)
  const unitsOf = (cj) => [cj.truck, cj.mower].filter(Boolean);
  function send(j) {
    const S = S0(), o = offer(j);
    if (!o || !o.ok) return o && G.toast(o.text, 'warn');
    const can = CAN[j.type], rig = rigFor(S, can.gear);
    const p = HC.world.parcels.find((q) => q.id === j.parcel);
    if (!rig || !p) return;
    const keep = (u) => u && { x: u.x, y: u.y, a: u.a, on: u.on ? Object.assign({}, u.on) : null };
    const cj = {
      id: j.id, inst: j.inst || null, crew: o.who, type: j.type, client: j.client, address: j.address, parcel: j.parcel, pay: j.pay, par: j.par, tier: j.tier,
      gear: can.gear, phase: 'load', t: 0, truck: rig.truck.kind, mower: rig.mower ? rig.mower.kind : null, trailer: rig.trailer ? rig.trailer.id : null,
      plow: rig.plow ? rig.plow.id : null,
      home: { truck: keep(rig.truck), mower: keep(rig.mower), trailer: rig.trailer && { x: rig.trailer.x, y: rig.trailer.y, a: rig.trailer.a, hitch: rig.trailer.hitch || null },
        plow: rig.plow && { x: rig.plow.x, y: rig.plow.y, a: rig.plow.a, on: rig.plow.on || null, along: rig.plow.along, side: rig.plow.side, ra: rig.plow.ra } },
      fuel: 0,
    };
    // the property as the customer described it (the overgrown lawn, the dead trees), so the work shows when it's done
    if (STAMP.has(j.type)) try { j.h = HC.World.PH + 2; HC.World.stamp(HC.world, p, HC.Lot.generate(j), false); HC.Render.restamp(p); grid = null; } catch (e) { console.warn(e); }
    jobsOut().push(cj);
    for (const k of unitsOf(cj)) S.units[k].crewOut = true;
    C().board = (C().board || []).filter((x) => x.id !== j.id);
    HC.Audio.horn();
    G.toast(`${HC.CREW[cj.crew].name} is loading the ${HC.EQUIP[cj.truck].short.toLowerCase()} for ${j.client} (${j.address}). That gear is out until they're back.`, 'good');
    HC.Save.save();
    if (HC.UI && HC.UI.refresh) HC.UI.refresh();
  }
  function trailerOf(S, cj) { return cj.trailer != null ? S.trailers.find((t) => t.id === cj.trailer) : null; }
  function plowOf(S, cj) { return cj.plow != null ? (S.attachments || []).find((a) => a.id === cj.plow) : null; }
  // hitch the trailer and strap the mower down (done while the crew 'loads up' in the yard)
  function hookUp(S, cj) {
    const tk = S.units[cj.truck], t = trailerOf(S, cj), m = cj.mower && S.units[cj.mower];
    if (t && t.hitch !== tk.kind) {
      t.hitch = tk.kind; t.a = tk.a;
      const hp = U.hitchPt(tk, t);
      t.x = hp.x - Math.cos(tk.a) * t.len; t.y = hp.y - Math.sin(tk.a) * t.len;
    }
    if (t && m && !(m.on && m.on.id === t.id)) m.on = { id: t.id, slot: 0, off: HC.TRAILERS[t.kind].slots[0] };
    const pl = plowOf(S, cj);
    if (pl && pl.on !== tk.kind) pl.on = tk.kind;
    if (m) { m.v = 0; m.moving = false; }
    U.snapRiders(S);
  }
  function backHome(S, cj) {
    const tk = S.units[cj.truck], t = trailerOf(S, cj), m = cj.mower && S.units[cj.mower], H = cj.home;
    const put = (u, h) => { if (u && h) { u.x = h.x; u.y = h.y; u.a = h.a; u.v = 0; u.moving = false; u.on = h.on ? Object.assign({}, h.on) : null; } };
    put(tk, H.truck); if (tk) tk.occupied = false;
    if (t && H.trailer) Object.assign(t, { x: H.trailer.x, y: H.trailer.y, a: H.trailer.a, hitch: H.trailer.hitch });
    put(m, H.mower);
    const pl = plowOf(S, cj);
    if (pl && H.plow) Object.assign(pl, H.plow);
    for (const k of unitsOf(cj)) if (S.units[k]) { S.units[k].crewOut = false; S.units[k].occupied = false; }
    U.snapRiders(S);
  }
  // pay, a review, a little wear and the fuel they burned
  function settle(S, cj) {
    const skill = CAN[cj.type].skill[cj.crew] || 0.8;
    const cond = Math.min(...unitsOf(cj).map((k) => C().cond[k] ?? 100)) / 100;
    const q = HC.clamp(skill * 100 - HC.rand(0, 16) - (1 - cond) * 25, 30, 100);
    const stars = q >= 90 ? 5 : q >= 75 ? 4 : q >= 58 ? 3 : q >= 40 ? 2 : 1;
    const pay = Math.round(cj.pay * (0.5 + 0.5 * q / 100) / 5) * 5;
    const fuelCost = Math.round(cj.fuel * (HC.FUEL_PRICE || 4.2));
    let damage = 0, dmgText = '';
    if (Math.random() < (cj.gear === 'saw' ? 0.06 : 0.05) * (1.4 - skill)) {
      damage = cj.gear === 'mower' ? 85 : cj.gear === 'plow' ? 140 : 260;
      dmgText = cj.gear === 'mower' ? 'clipped a sprinkler head' : cj.gear === 'plow' ? 'caught the edge of the lawn with the plow' : 'a limb clipped the gutter';
    }
    C().money += pay - damage - fuelCost;
    C().stats.earned += pay;
    C().stats.damages += damage;
    C().ratings.push(stars);
    C().jobsDone++;
    if (cj.inst && HC.PUBLIC && stars <= 2) { C().instBan = C().instBan || {}; C().instBan[cj.inst] = (C().day || 1) + 7; }
    if (HC.Clients) HC.Clients.checkUnlocks();
    for (const k of unitsOf(cj)) C().cond[k] = Math.max(0, (C().cond[k] ?? 100) - HC.rand(0.6, 1.6));
    cj.result = { stars, pay, damage, fuelCost };
    const name = HC.CREW[cj.crew].name.split(' ')[0];
    HC.Audio.cash();
    G.toast(`${name} finished ${HC.JOBS[cj.type].name.toLowerCase()} for ${cj.client}: ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}, paid ${HC.money(pay)}${fuelCost ? `, ${HC.money(fuelCost)} fuel` : ''}${damage ? `. They ${dmgText} (${HC.money(damage)})` : ''}. Heading back to the yard.`, stars >= 4 ? 'good' : stars <= 2 ? 'bad' : '');
  }

  const SPEED = { road: 12.5 * PXM, off: 4.5 * PXM, mow: 2.4 * PXM, plow: 3.2 * PXM };
  function step(S, cj, dt) {
    const L = live.get(cj.id) || live.set(cj.id, {}).get(cj.id);
    const tk = S.units[cj.truck], p = HC.world.parcels.find((q) => q.id === cj.parcel);
    if (!tk || !p) { finishNow(S, cj, false); return; }
    for (const k of unitsOf(cj)) if (S.units[k]) S.units[k].crewOut = true;
    const t = trailerOf(S, cj), m = cj.mower && S.units[cj.mower];
    const truckDrive = (to, a) => {
      if (!L.path) { L.path = route(tk.x, tk.y, to.x, to.y); L.st = {}; if (!L.path) { L.path = [to]; } }
      const pt = L.path[Math.min(L.path.length - 1, L.st.k || 0)];
      const done = drive(tk, L.path, L.st, dt, pt && pt.road ? SPEED.road : SPEED.off, t ? 34 : 26);
      U.tow(tk, S);
      cj.fuel += Math.abs(tk.v) * dt / PXM / 1000 * 0.18; // about 0.18 L a km for the rig, roughly 18 L/100 km
      if (done) { L.path = null; if (a !== undefined) tk.a = a; }
      return done;
    };
    tk.occupied = true;
    switch (cj.phase) {
      case 'load': // a few minutes to hitch up, strap down and walk round the rig
        cj.t += dt;
        if (cj.t > 6) { hookUp(S, cj); cj.phase = 'out'; cj.t = 0; L.path = null; }
        break;
      case 'out': {
        const ps = L.park || (L.park = parkSpot(p));
        if (truckDrive(ps)) {
          cj.phase = cj.gear === 'mower' ? 'unload' : 'work'; cj.t = 0; cj.prog = 0;
          G.toast(`${HC.CREW[cj.crew].name.split(' ')[0]} is on site at ${cj.address}.`);
        }
        break;
      }
      case 'unload': // straps off, the mower backs down the ramps
        cj.t += dt;
        tk.v = 0; tk.moving = false;
        if (m && cj.t > 2) {
          m.on = null;
          const c = Math.cos(t ? t.a : tk.a), s = Math.sin(t ? t.a : tk.a);
          m.x = (t ? t.x : tk.x) - c * 30; m.y = (t ? t.y : tk.y) - s * 30; m.a = (t ? t.a : tk.a) + Math.PI;
          cj.phase = 'work'; cj.t = 0; L.work = null;
        } else if (!m) { cj.phase = 'work'; cj.t = 0; }
        break;
      case 'work': {
        tk.v = 0; tk.moving = false;
        cj.t += dt;
        const par = cj.par || 60;
        if (cj.gear === 'saw') {
          // the climber's up the tree: sawdust and the odd falling limb, then the wood goes in the truck
          const tr = L.tree !== undefined ? L.tree : (L.tree = HC.world.trees.filter((q) => q.state === 'standing' && q.parcel === cj.parcel && (q.marked || !HC.world.trees.some((z) => z.marked && z.parcel === cj.parcel)) && HC.inRect(q.x, q.y, p)).sort((a, b) => HC.dist(a.x, a.y, tk.x, tk.y) - HC.dist(b.x, b.y, tk.x, tk.y))[0] || null);
          if (tr && Math.random() < dt * 3) G.dust(tr.x + HC.rand(-10, 10), tr.y + HC.rand(-10, 10), '#cdb48a', 2, 30);
          cj.prog = Math.min(1, cj.t / (par * 0.85));
          if (cj.prog >= 1) {
            // the dead trees are down, cut up and gone in the truck; the stumps stay (grinding is another job)
            for (const q of HC.world.trees) if (q.parcel === cj.parcel && q.marked && q.state === 'standing') {
              q.state = 'gone'; q.marked = false;
              const d = HC.TREES[q.type] || {};
              HC.world.stumps.push({ id: HC.uid(), x: q.x, y: q.y, r: q.trunkR + 3, hp: 0, grind: (d.grind || 5) * q.s, type: q.type, fromMarked: true, parcel: q.parcel });
            }
            settle(S, cj); cj.phase = 'home'; L.path = null;
          }
          break;
        }
        const u = cj.gear === 'mower' ? m : tk;
        if (!L.work) {
          L.work = pattern(p, cj.gear, { x: u.x, y: u.y });
          L.wst = { k: Math.round((cj.prog || 0) * Math.max(0, L.work.length - 1)) }; // after a reload, carry on from where they were
          if (!L.work.length) L.work = [{ x: u.x, y: u.y }];
          // a crew works at a crew's pace: the whole pattern fits inside about 85% of par
          L.spd = HC.clamp(pathLen(L.work) / Math.max(10, par * 0.85 - (cj.t || 0)), cj.gear === 'mower' ? SPEED.mow : SPEED.plow, 7 * PXM);
        }
        u.occupied = true;
        { // keep to the crew's pace: what's left of the pattern over what's left of the time (turns at the row ends slow them)
          L.acc = (L.acc || 0) + dt;
          if (L.acc > 1 || !L.rem) { L.acc = 0; const k0 = L.wst.k || 0; let rem = 0; for (let i = k0 + 1; i < L.work.length; i++) rem += HC.dist(L.work[i - 1].x, L.work[i - 1].y, L.work[i].x, L.work[i].y); L.rem = rem;
            L.spd = HC.clamp(rem / Math.max(5, par * 0.85 - cj.t) * 1.35, cj.gear === 'mower' ? SPEED.mow : SPEED.plow, (cj.gear === 'mower' ? 7 : 8) * PXM); }
        }
        const done = drive(u, L.work, L.wst, dt, L.spd, 14);
        if (cj.gear === 'plow') { U.tow(tk, S); if (Math.random() < dt * 6 && u.moving) G.dust(u.x + Math.cos(u.a) * 40, u.y + Math.sin(u.a) * 40, '#f4f6f8', 2, 40); }
        else if (u.moving) { // the deck cuts the tall grass it passes over and throws clippings out the side
          const c = Math.cos(u.a), sn = Math.sin(u.a), W = HC.world; let cut = 0;
          for (let o = -16; o <= 16; o += 8) { const x = u.x - sn * o, y = u.y + c * o, tx = Math.floor(x / TS), ty = Math.floor(y / TS); if (W.tile(tx, ty) === T.TALL && HC.inRect(x, y, p)) { G.setTile(tx, ty, T.MOWED); cut++; } }
          if (cut && Math.random() < dt * 8) G.dust(u.x - sn * 18, u.y + c * 18, '#7fa84a', 1, 25);
        }
        cj.fuel += (u.moving ? 0.6 : 0.2) * dt / 60;
        cj.prog = Math.min(1, (L.wst.k || 0) / Math.max(1, L.work.length - 1));
        if ((done || cj.t > par * 1.15) && cj.gear === 'mower' && cj.type === 'lawn_mowing') { // the trimmer and the last strips: the whole lawn ends up cut
          const W = HC.world; for (let y = Math.floor(p.y / TS); y < Math.ceil((p.y + p.h) / TS); y++) for (let x = Math.floor(p.x / TS); x < Math.ceil((p.x + p.w) / TS); x++) if (W.tile(x, y) === T.TALL) G.setTile(x, y, T.MOWED);
        }
        if (done || cj.t > par * 1.15) { settle(S, cj); cj.phase = cj.gear === 'mower' ? 'pack' : 'home'; L.path = null; cj.t = 0; } // trimming and the last strips: done about on par
        break;
      }
      case 'pack': { // mower back up the ramps and strapped down
        const c = Math.cos(t.a), s = Math.sin(t.a), ramp = { x: t.x - c * 34, y: t.y - s * 34 };
        if (!L.path) { L.path = route(m.x, m.y, ramp.x, ramp.y, null) || [ramp]; L.st = {}; }
        if (drive(m, L.path, L.st, dt, SPEED.off * 0.8, 12)) {
          m.on = { id: t.id, slot: 0, off: HC.TRAILERS[t.kind].slots[0] }; m.occupied = false;
          U.snapRiders(S);
          cj.phase = 'home'; L.path = null;
        }
        break;
      }
      case 'home':
        if (truckDrive(cj.home.truck, cj.home.truck.a)) {
          finishNow(S, cj, true);
          G.toast(`${HC.CREW[cj.crew].name.split(' ')[0]} is back in the yard. The ${HC.EQUIP[cj.truck].short.toLowerCase()} is parked where it was.`);
        }
        break;
    }
  }
  function finishNow(S, cj, ok) {
    if (!cj.result && ok !== false && cj.phase !== 'load' && cj.phase !== 'out') settle(S, cj);
    backHome(S, cj);
    C().crewJobs = jobsOut().filter((x) => x !== cj);
    live.delete(cj.id);
    HC.Save.save();
  }

  // ---------- hooks ----------
  const upd0 = G.update;
  G.update = function (dt) {
    const S = S0();
    // at quitting time the crew wraps up wherever they are, finishes the job and brings the gear home
    if (S && !S.paused && jobsOut().length && S.time + dt * 2 >= 21.5 * 60 - 1) {
      for (const cj of jobsOut().slice()) finishNow(S, cj, cj.phase === 'load' ? false : true);
    }
    upd0.call(this, dt);
    if (!S || S.paused || !jobsOut().length) return;
    for (const cj of jobsOut().slice()) step(S, cj, Math.min(dt, 0.1));
  };
  // the units the crew is driving aren't run by the normal physics (they steer themselves)
  const unitUpd0 = U.update;
  U.update = function (u, dt, S, active) {
    if (u.crewOut) {
      const cj = jobsOut().find((c) => c.truck === u.kind || c.mower === u.kind);
      if (cj && !u.on) return; // the crew moves it in step()
    }
    return unitUpd0.call(this, u, dt, S, active);
  };
  // a save made while they're out: the gear is wherever it got to and the job carries on after loading
  const snap0 = G.snapshot;
  G.snapshot = function () { return snap0.apply(this, arguments); };

  HC.Crew = { CAN, offer, send, route, parkSpot, pattern, out: jobsOut, isOut, live,
    status(cj) {
      const n = HC.CREW[cj.crew].name.split(' ')[0];
      const ph = { load: 'loading up in the yard', out: `driving to ${cj.address}`, unload: 'unloading', work: `${WHAT[cj.gear]}, ${Math.round((cj.prog || 0) * 100)}% done`, pack: 'loading the mower back up', home: 'driving back to the yard' }[cj.phase] || '';
      return `${n}: ${HC.JOBS[cj.type].name} for ${cj.client}, ${ph}`;
    },
    unitBusy: (k) => { const u = S0() && S0().units[k]; return !!(u && u.crewOut); },
  };
})();
