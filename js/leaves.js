// Hollow Creek: fall leaf cleanup, done the way a crew really does it. Leaves lie on the lawn at a depth per tile. A leaf
// blower (a handheld or one of two backpacks) pushes them along in front of it, so walking a lawn with it rolls them into a
// windrow, and the windrows into piles. A leaf vacuum trailer, towed behind a dump truck or a chip truck, sucks the piles
// up through its 10" hose and blows them into the truck's box: climb out, grab the hose at the back of the trailer (G)
// and hold click while you swing it over the pile. Tip the leaves at the county dump (it composts them). A mower still
// mulches a thin layer of leaves into the lawn, but it can't do anything with a pile.
'use strict';
(() => {
  const U = HC.Units, T = HC.T, TS = HC.TILE || 32, PXM = 32 / 3, C = () => HC.company;
  const baseOf = (k) => HC.baseOf(k);

  // ---------- the gear ----------
  HC.BLOWERS = {
    b25: { name: 'Handheld leaf blower', spec: '25cc', price: 230, reach: 1.35, rate: 1.6, cone: 0.42, pack: false, color: '#4a6b3c',
      desc: 'A light handheld blower for decks, drives and small yards. Moves leaves about 4 m out; slow on a big lawn.' },
    b50: { name: 'Backpack blower', spec: '52cc', price: 520, reach: 2.0, rate: 2.6, cone: 0.4, pack: true, color: '#3d6b8c',
      desc: 'The everyday crew blower, worn on your back. About 6 m of reach and plenty of push for windrowing a lawn.' },
    b75: { name: 'Commercial backpack blower', spec: '76cc', price: 790, reach: 2.6, rate: 3.7, cone: 0.38, pack: true, color: '#7a2f2a',
      desc: 'The biggest backpack made: about 8 m of reach, and it rolls wet, matted leaves into piles fast.' },
  };
  HC.TRAILERS.leafvac = { name: 'Leaf Vacuum Trailer (10" hose)', len: 34, r: 16, solid: true, price: 5800, leafvac: true };
  HC.BLURB = HC.BLURB || {};
  HC.LEAF_PER_UNIT = 14; // a tile of leaves an inch or two deep is about 1 unit of depth; 14 of them pack down to one box load unit
  HC.LEAF_FEE = 4; // the county composts leaves for a few dollars a load unit
  const VAC_TRUCKS = ['dumptruck', 'dumptruck2', 'dumptruck3', 'chiptruck', 'chiptruck2'];
  const HOSE = 8 * PXM; // 8 m of intake hose
  const INTAKE = -1.18; // the intake port, metres behind the trailer's axle
  const LAWN = new Set([T.GRASS, T.MOWED, T.TALL, T.LEAVES]);
  const BLOCK = new Set([T.WATER, T.ROCKFACE]);

  // ---------- how deep the leaves lie on each tile ----------
  const W = () => HC.world;
  const lm = () => W().leaf || (W().leaf = new Map());
  const under = () => W().leafUnder || (W().leafUnder = new Map());
  let inside = false;
  // a tile you can't stand next to and reach with a hose: under a house, or under a boulder. Leaves can't be blown into one and don't count there.
  function walled(i) {
    const S = HC.session, lot = S && S.lot; if (!lot) return false;
    const w = W(), x = (i % w.w + 0.5) * TS, y = (((i / w.w) | 0) + 0.5) * TS;
    for (const h of lot.houses || []) if (HC.circleRectHit(x, y, 4, h)) return true;
    for (const b of lot.boulders || []) if (HC.dist(b.x, b.y, x, y) < b.r) return true;
    return false;
  }
  function get(i) { const m = lm(); return m.has(i) ? m.get(i) : W().tiles[i] === T.LEAVES && !walled(i) ? 1 : 0; }
  function set(i, v) {
    const w = W(); v = Math.max(0, v);
    lm().set(i, v); HC.Leaves.ver++;
    const t = w.tiles[i], x = i % w.w, y = (i / w.w) | 0;
    inside = true;
    try {
      if (v >= 0.15 && LAWN.has(t) && t !== T.LEAVES) { under().set(i, t); HC.Game.setTile(x, y, T.LEAVES); }
      else if (v < 0.15 && t === T.LEAVES) HC.Game.setTile(x, y, under().get(i) ?? T.GRASS);
    } finally { inside = false; }
  }
  const idx = (x, y) => { const w = W(), tx = Math.floor(x / TS), ty = Math.floor(y / TS); return tx < 0 || ty < 0 || tx >= w.w || ty >= w.h ? -1 : ty * w.w + tx; };
  // drop a load of leaves in a heap around a point (tipped out of a box)
  function heap(x, y, amount) {
    const cells = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const d = Math.hypot(dx, dy); if (d <= 2.2) cells.push([dx, dy, 1 / (1 + d * d)]); }
    const tot = cells.reduce((a, c) => a + c[2], 0);
    for (const [dx, dy, wgt] of cells) { const i = idx(x + dx * TS, y + dy * TS); if (i >= 0 && !BLOCK.has(W().tiles[i]) && !walled(i)) set(i, get(i) + amount * wgt / tot); }
  }

  // a mower mulches a thin layer into the lawn, but a pile just chokes the deck
  const baseSetTile = HC.Game.setTile;
  HC.Game.setTile = function (tx, ty, t) {
    const w = W();
    if (!inside && w && w.tiles && tx >= 0 && ty >= 0 && tx < w.w && ty < w.h && w.tiles[ty * w.w + tx] === T.LEAVES && t !== T.LEAVES) {
      const i = ty * w.w + tx, d = get(i);
      if (d > 1.6) { lm().set(i, d - 0.03); HC.Leaves.ver++; HC.Game.hintOnce('That pile is too deep to mow through. Blow it up and vacuum it, or haul it.'); return; }
      lm().set(i, 0); HC.Leaves.ver++;
    }
    return baseSetTile.apply(this, arguments);
  };
  // a new job lot starts with its own leaves; the old job's piles go with it
  const baseStamp = HC.World.stamp;
  HC.World.stamp = function (world, p, lot, isJob) {
    if (isJob && world) { world.leaf = new Map(); world.leafUnder = new Map(); if (HC.Leaves) HC.Leaves.ver++; }
    return baseStamp.apply(this, arguments);
  };

  // ---------- owning and carrying blowers ----------
  const owned = () => { const b = C().blowers || {}; return Object.keys(b).reduce((a, k) => a + (b[k] || 0), 0); };
  const office = () => { const y = HC.world.yard; return (y && (y.office || y.spawn)) || { x: 0, y: 0 }; };
  function ensure(S) {
    const want = C().blowers || {};
    S.blowers = S.blowers || [];
    const have = {}; for (const b of S.blowers) have[b.kind] = (have[b.kind] || 0) + 1;
    const saved = (C().blowerPos || []).slice();
    for (const kind in want) for (let n = have[kind] || 0; n < want[kind]; n++) {
      const sv = saved.findIndex((q) => q.kind === kind), o = office();
      const b = { id: HC.uid(), kind, blower: true, x: o.x + 30 + S.blowers.length * 12, y: o.y + 30, a: 0, holder: null, bed: null };
      if (sv >= 0) { const q = saved.splice(sv, 1)[0]; Object.assign(b, { x: q.x, y: q.y, a: q.a || 0, bed: q.bed && S.units[q.bed.u] ? q.bed : null }); }
      S.blowers.push(b);
    }
  }
  HC.buyBlower = function (id) {
    const B = HC.BLOWERS[id], c = C(); if (!B) return null;
    if (c.money < B.price) return `You need ${HC.money(B.price)}.`;
    c.money -= B.price; c.blowers = c.blowers || {}; c.blowers[id] = (c.blowers[id] || 0) + 1;
    if (HC.session) ensure(HC.session);
    HC.Audio.cash(); HC.Save.save();
    return `Bought a ${B.name.toLowerCase()} (${B.spec}). It's by the office at your yard: walk up to it and press G.`;
  };
  const held = (u, S) => (S.blowers || []).find((b) => b.holder === u.kind);
  const walker = (u) => u && HC.EQUIP[u.kind] && HC.EQUIP[u.kind].move === 'walk';
  if (HC.ToolBed) HC.ToolBed.register((S) => S.blowers || []);

  // the shop card for each blower
  HC.blowerCards = () => {
    const c = C(), money = c.money;
    return Object.entries(HC.BLOWERS).map(([id, B]) => {
      const n = (c.blowers || {})[id] || 0, img = HC.Render.thumb && HC.Render.thumb('blower:' + id, false);
      return `<article class="shop-item${B.msrp > B.price ? ' on-sale' : ''}">${img ? `<img class="thumb" src="${img}" alt="">` : ''}<h4>${B.name} <span class="role">${B.spec}</span></h4>${B.msrp > B.price ? `<p class="sale-tag">On sale today: ${Math.round((1 - B.price / B.msrp) * 100)}% off, was ${HC.money(B.msrp)}</p>` : ''}<p>${B.desc}</p>
        <div class="buy-row">${n ? `<span class="chip ok">Owned${n > 1 ? ' ×' + n : ''}</span>` : ''}<button class="btn buy-blower" data-id="${id}" ${money < B.price ? 'disabled' : ''}>${n ? 'Buy another' : 'Buy'} ${HC.money(B.price)}</button></div></article>`;
    }).join('');
  };

  // jobs: a leaf cleanup takes a blower or a mower
  const baseOwns = HC.ownsKind;
  HC.ownsKind = (k) => (k === 'blower' ? owned() > 0 : k === 'leafkit' ? owned() > 0 || baseOwns('mower') : baseOwns(k));
  HC.KIND_ALIAS.leafkit = ['mower'];
  const baseLabel = HC.needLabel;
  HC.needLabel = (k) => (k === 'leafkit' ? 'A leaf blower or a mower' : k === 'blower' ? 'A leaf blower' : baseLabel(k));
  HC.DISPOSAL.leaves = { short: 'Leaves to compost', text: 'Blow the leaves into piles and vacuum them into a truck box (or mulch a thin layer with a mower). Tip the loads at the county dump: it composts them for a few dollars a unit. Leaves blown into the street count as left behind.' };
  Object.assign(HC.JOBS.leaf_cleanup, { needs: ['leafkit'], disposal: 'leaves', blurb: 'Blow the leaves off the lawn into piles and vacuum them up with a leaf vacuum trailer behind a dump or chip truck, or mulch a light layer with a mower.' });
  Object.assign(HC.Game.ESTIMATE, {
    leaf_cleanup(tier) { return { pay: 280 + tier * 150, par: 70 + tier * 25, summary: tier ? 'A big wooded lot buried in fallen leaves, front and back' : 'A lawn buried in fallen leaves' }; },
  });
  HC.REQUESTS.leaf_cleanup = ['The yard is ankle deep in leaves. Can you blow them up and haul them off?', 'Leaves everywhere. Get them off the lawn before the snow, please.', 'Our oaks dropped everything at once. We need the leaves gone, not mowed in.', 'Can you vacuum up all the leaves? There are piles along the fence already.'];
  // what's left: the leaves on the property and out to the street in front of it
  function volume(S) {
    const w = W(), p = HC.world.parcels.find((q) => q.id === S.job.parcel); let v = 0;
    if (p) for (let y = Math.floor(p.y / TS) - 2; y < Math.ceil((p.y + p.h) / TS) + 3; y++) for (let x = Math.floor(p.x / TS) - 1; x < Math.ceil((p.x + p.w) / TS) + 1; x++) if (x >= 0 && y >= 0 && x < w.w && y < w.h) v += get(y * w.w + x);
    return v;
  }
  HC.Game.OBJECTIVES.leaf_cleanup = (S) => {
    const v = volume(S);
    if (!S.init || S.init.leaves == null) S.init = Object.assign(S.init || {}, { leaves: Math.max(1, v) });
    const ok = S.init.leaves * 0.05, pct = Math.round(Math.max(0, v - ok) / S.init.leaves * 100);
    return [{ label: 'Get the leaves off the lawn (and out of the street)', n: v <= ok ? 1 : 0, of: 1, left: pct ? `${pct}%` : 0 }];
  };

  // ---------- blowing ----------
  function blow(u, b, dt, S) {
    const w = W(), B = HC.BLOWERS[b.kind], R = B.reach * TS, c = Math.cos(u.a), s = Math.sin(u.a);
    const ox = u.x + c * 6, oy = u.y + s * 6, cells = [];
    for (let ty = Math.floor((oy - R) / TS); ty <= Math.floor((oy + R) / TS); ty++) for (let tx = Math.floor((ox - R) / TS); tx <= Math.floor((ox + R) / TS); tx++) {
      if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) continue;
      const dx = (tx + 0.5) * TS - ox, dy = (ty + 0.5) * TS - oy, d = Math.hypot(dx, dy); if (d > R) continue;
      const along = dx * c + dy * s; if (along < -TS * 0.35) continue;
      if (d > TS * 0.75 && Math.abs(Math.atan2(-dx * s + dy * c, along)) > B.cone) continue;
      cells.push([tx, ty, d, along]);
    }
    cells.sort((a, q) => q[3] - a[3]); // the far edge first, so nothing jumps two tiles in one go
    const wear = 1;
    let moved = 0;
    for (const [tx, ty, d] of cells) {
      const i = ty * w.w + tx, dep = get(i); if (dep < 0.01) continue;
      const nx = Math.floor(((tx + 0.5) * TS + c * TS) / TS), ny = Math.floor(((ty + 0.5) * TS + s * TS) / TS);
      if ((nx === tx && ny === ty) || nx < 0 || ny < 0 || nx >= w.w || ny >= w.h) continue;
      const j = ny * w.w + nx; if (BLOCK.has(w.tiles[j]) || walled(j)) continue; // it piles up against the wall instead
      const resist = dep > 2.4 ? 2.4 / dep : 1; // a deep, packed pile hardly moves: that's how the piles build up
      const amt = Math.min(dep, B.rate * Math.max(0.15, 1 - d / R) * resist * dt * wear);
      set(i, dep - amt); set(j, get(j) + amt); moved += amt;
      if (Math.random() < amt * 6) HC.Game.dust((tx + Math.random()) * TS, (ty + Math.random()) * TS, HC.pick(['#c8642a', '#e0a030', '#a8442a', '#8a5a30']), 1, 70);
    }
    if (Math.random() < 0.4) HC.Game.dust(ox + c * R * 0.5, oy + s * R * 0.5, '#d9cfb8', 1, 90); // dust off the nozzle
    return moved;
  }

  // ---------- the leaf vacuum ----------
  const intake = (t) => ({ x: t.x + Math.cos(t.a) * INTAKE * PXM, y: t.y + Math.sin(t.a) * INTAKE * PXM });
  const vacNear = (u, S) => S.trailers.find((t) => t.kind === 'leafvac' && HC.dist(u.x, u.y, intake(t).x, intake(t).y) < 34);
  function vacuum(u, dt, S) {
    const t = S.trailers.find((q) => q.id === S.vac.t); if (!t) { S.vac = null; return 0; }
    const truck = t.hitch && S.units[t.hitch];
    if (!truck || !VAC_TRUCKS.includes(baseOf(truck.kind))) { HC.Game.hintOnce('The vacuum blows into a truck box: hitch it behind a dump truck or a chip truck, chute over the box.'); return 0; }
    const bed = S.trailers.find((q) => U.isBed(q) && q.hitch === truck.kind); if (!bed) return 0;
    const cap = HC.Game.trailerCap(bed);
    if (bed.cargo.some((c) => c.kind !== 'leaves')) { HC.Game.hintOnce('Empty the box first: the vacuum only blows into a box with nothing else in it.'); return 0; }
    if (bed.cargo.length >= cap) { HC.Game.hintOnce(`The ${HC.EQUIP[baseOf(truck.kind)].short.toLowerCase()} is full of leaves. Take it to the county dump and tip it (X).`); return 0; }
    const w = W(), c = Math.cos(u.a), s = Math.sin(u.a), nx = u.x + c * 0.95 * PXM, ny = u.y + s * 0.95 * PXM, R = TS * 0.95;
    let took = 0;
    for (let ty = Math.floor((ny - R) / TS); ty <= Math.floor((ny + R) / TS); ty++) for (let tx = Math.floor((nx - R) / TS); tx <= Math.floor((nx + R) / TS); tx++) {
      if (tx < 0 || ty < 0 || tx >= w.w || ty >= w.h) continue;
      const d = Math.hypot((tx + 0.5) * TS - nx, (ty + 0.5) * TS - ny); if (d > R) continue;
      const i = ty * w.w + tx, dep = get(i); if (dep < 0.01) continue;
      const amt = Math.min(dep, 5.5 * dt * (1 - d / R * 0.6)); set(i, dep - amt); took += amt;
      if (Math.random() < amt * 3) HC.Game.dust((tx + Math.random()) * TS, (ty + Math.random()) * TS, HC.pick(['#c8642a', '#a8442a', '#8a5a30']), 1, 30);
    }
    bed.leafAcc = (bed.leafAcc || 0) + took; // what's in the box short of a full load unit stays in the box when you hang the hose up
    while (bed.leafAcc >= HC.LEAF_PER_UNIT && bed.cargo.length < cap) { bed.leafAcc -= HC.LEAF_PER_UNIT; bed.cargo.push({ id: HC.uid(), kind: 'leaves' }); bed.load = bed.cargo.length; }
    return took;
  }

  // ---------- G: pick up / set down a blower, take the hose / hang it back up ----------
  const baseGrab = U.sawGrab;
  U.sawGrab = function (u, S) {
    if (!walker(u)) return baseGrab.apply(this, arguments);
    ensure(S);
    if (S.vac && S.vac.holder === u.kind) { S.vac = null; HC.Audio.drop(); return HC.Game.toast('Hose hung back on the rack.'); }
    const b = held(u, S);
    if (b) {
      if (HC.ToolBed && HC.ToolBed.stow(u, S, b, `The ${HC.BLOWERS[b.kind].name.toLowerCase()}`)) return;
      b.holder = null; b.on = false; b.x = u.x + Math.cos(u.a) * 12; b.y = u.y + Math.sin(u.a) * 12; b.a = u.a;
      HC.Audio.drop(); return HC.Game.toast('Blower set down.');
    }
    if ((S.saws || []).some((q) => q.holder === u.kind)) return baseGrab.apply(this, arguments); // the saw's in your hands: that's what G sets down
    const vt = vacNear(u, S);
    if (vt && !(S.vac && S.vac.holder)) { S.vac = { t: vt.id, holder: u.kind }; HC.Audio.pick(); return HC.Game.toast('Got the hose. Hold click over the leaves to suck them up; G hangs it back up. It reaches 8 m.'); }
    const bedB = HC.ToolBed ? HC.ToolBed.reachable(u, S).find((q) => q.blower) : null;
    const bedSaw = HC.ToolBed ? HC.ToolBed.reachable(u, S).some((q) => !q.blower) : false;
    if (bedB && !bedSaw) { HC.ToolBed.take(u, bedB, HC.BLOWERS[bedB.kind].name, S); return; }
    const near = (S.blowers || []).filter((q) => !q.holder && !q.bed).map((q) => ({ q, d: HC.dist(u.x, u.y, q.x, q.y) })).sort((a, q) => a.d - q.d)[0];
    const sawD = Math.min(Infinity, ...(S.saws || []).filter((q) => !q.holder && !q.bed).map((q) => HC.dist(u.x, u.y, q.x, q.y)));
    if (near && near.d < 40 && near.d <= sawD) { near.q.holder = u.kind; HC.Audio.pick(); return HC.Game.toast(`Picked up the ${HC.BLOWERS[near.q.kind].name.toLowerCase()}. Hold click to blow toward the cursor; G sets it down (or in a truck bed at the tailgate).`); }
    return baseGrab.apply(this, arguments);
  };

  // ---------- every frame: blowing, vacuuming, the hose's reach ----------
  let blowing = 0, vacking = 0;
  const baseUpd = U.update;
  U.update = function (u, dt, S, active) {
    if (!walker(u) || !S.blowers && !S.vac) return baseUpd.apply(this, arguments);
    const b = held(u, S), hose = S.vac && S.vac.holder === u.kind, m = HC.input.mouse, down = m.down;
    if ((b || hose) && active) m.down = false; // the click is the blower's (or the hose's), not the saw's
    let r;
    try { r = baseUpd.apply(this, arguments); } finally { m.down = down; }
    if (b) b.on = false;
    if (!active || !(b || hose)) return r;
    if (down) {
      const want = Math.atan2(m.wy - u.y, m.wx - u.x); u.a += HC.angDiff(u.a, want) * Math.min(1, dt * 10); // square up to where you're aiming it
      u.working = true;
      if (b) { blow(u, b, dt, S); b.on = true; blowing = Math.max(blowing, HC.BLOWERS[b.kind].rate); }
      if (hose) { vacuum(u, dt, S); vacking = 1; }
    }
    if (hose) { // the hose only reaches so far
      const t = S.trailers.find((q) => q.id === S.vac.t);
      if (!t) S.vac = null;
      else {
        const p = intake(t), d = HC.dist(u.x, u.y, p.x, p.y);
        if (d > HOSE * 2.2) { S.vac = null; HC.Game.toast('You dropped the hose.'); }
        else if (d > HOSE) { u.x = p.x + (u.x - p.x) * HOSE / d; u.y = p.y + (u.y - p.y) * HOSE / d; HC.Game.hintOnce('That\'s all the hose there is (8 m). Move the truck closer to the piles.'); }
      }
    }
    return r;
  };
  const baseHint = U.hint;
  U.hint = function (u, S) {
    const h = baseHint.apply(this, arguments);
    if (!walker(u)) return h;
    if (S.vac && S.vac.holder === u.kind) return 'Leaf vacuum hose: hold click over the leaves to suck them into the truck box. G hangs it back up.';
    const b = held(u, S);
    if (b) return `${HC.BLOWERS[b.kind].name}: hold click to blow toward the cursor. Work toward one spot to roll the leaves into piles. G sets it down.`;
    if (vacNear(u, S) && !(S.saws || []).some((q) => q.holder === u.kind)) return 'G: take the leaf vacuum hose.';
    const near = (S.blowers || []).find((q) => !q.holder && !q.bed && HC.dist(u.x, u.y, q.x, q.y) < 40);
    if (near && !(S.saws || []).some((q) => q.holder === u.kind)) return `G: pick up the ${HC.BLOWERS[near.kind].name.toLowerCase()}. ${h || ''}`.trim();
    return h;
  };
  // the toolbed wrapper asks this before letting a saw be picked up with a blower in hand
  HC.Blowers = { held: (u, S) => !!held(u, S) || !!(S.vac && S.vac.holder === u.kind), ensure, get, set, heap, volume };
  HC.Leaves = { ver: 0, get, set, heap, volume, VAC_TRUCKS };

  // the vacuum only hooks behind a truck with a box for it to blow into
  const baseHitch = U.hitchToggle;
  U.hitchToggle = function (u, S) {
    const near = S.trailers.filter((t) => t.kind === 'leafvac' && !t.hitch).find((t) => { const c = U.coupler(t), h = U.hitchPt(u, t); return HC.dist(c.x, c.y, h.x, h.y) < 34; });
    if (near && !S.trailers.some((t) => t.hitch === u.kind && !U.isBed(t)) && !VAC_TRUCKS.includes(baseOf(u.kind))) return HC.Game.toast('The leaf vacuum blows into a truck box: hitch it behind a dump truck or a chip truck.', 'warn');
    return baseHitch.apply(this, arguments);
  };

  // ---------- tipping a box of leaves ----------
  const baseDump = HC.Game.dumpLoad;
  HC.Game.dumpLoad = function (u) {
    const S = HC.session;
    const boxes = S && u ? S.trailers.filter((t) => t.hitch === u.kind && U.isBed(t) && t.cargo.some((c) => c.kind === 'leaves')) : [];
    if (!boxes.length || Math.abs(u.v || 0) > 4) return baseDump.apply(this, arguments);
    for (const t of boxes) {
      const n = t.cargo.filter((c) => c.kind === 'leaves').length, back = { dumptruck2: 66, dumptruck3: 80, dumptruck: 56, chiptruck: 58, chiptruck2: 70 }[baseOf(u.kind)] || 50;
      const p = { x: u.x - Math.cos(u.a) * back, y: u.y - Math.sin(u.a) * back };
      t.cargo = t.cargo.filter((c) => c.kind !== 'leaves'); t.leafAcc = 0; t.load = t.cargo.length; t.tipT = 1; t.tipN = (t.tipN || 0) + 1;
      const pad = HC.Game.padAt(p.x, p.y) || HC.Game.padAt(u.x, u.y);
      if (pad && pad.type !== 'mill' && pad.type !== 'scrap') {
        const fee = n * HC.LEAF_FEE; C().money -= fee; if (S.job) S.costs.dump += fee;
        HC.Game.toast(`The county took ${n} load unit${n > 1 ? 's' : ''} of leaves for compost (${HC.money(fee)}).`, 'good');
      } else {
        heap(p.x, p.y, n * HC.LEAF_PER_UNIT);
        const onJob = S.job && HC.world.parcels.some((q) => q.id === S.job.parcel && HC.inRect(p.x, p.y, { x: q.x - 40, y: q.y - 40, w: q.w + 80, h: q.h + 80 }));
        if (HC.World.yardAt(p.x, p.y, true)) HC.Game.toast('Leaves tipped at your yard. They\'ll rot down into compost here.');
        else if (onJob) HC.Game.toast('Tipped back out on the job: those leaves still count as left behind.', 'warn');
        else { const fine = Math.round(n * HC.DUMPING_FINE * 0.25); C().money -= fine; if (S.job) S.costs.damage += fine; HC.Game.toast(`Illegal dumping: leaves tipped on someone else's land. Fined ${HC.money(fine)}.`, 'bad'); }
      }
      for (let i = 0; i < 10; i++) HC.Game.dust(p.x + HC.rand(-16, 16), p.y + HC.rand(-16, 16), HC.pick(['#c8642a', '#a8442a', '#8a5a30']), 2, 70);
    }
    HC.Audio.drop();
    if (S.trailers.some((t) => t.hitch === u.kind && t.cargo.length)) return baseDump.apply(this, arguments); // anything else in there tips the usual way
  };

  // ---------- keeping track: sounds, blowers in the world, saving the piles ----------
  const baseGame = HC.Game.update;
  HC.Game.update = function (dt) {
    const r = baseGame.apply(this, arguments);
    const S = HC.session;
    if (S && !S.preview) {
      if (owned() && (!S.blowers || S.blowers.length < owned())) ensure(S);
      if (S.leafLoad === undefined) { // after loading a save mid-job: put the piles back where they were
        S.leafLoad = true; const c = C();
        if (c.leafJob && S.job && c.leafJob === S.job.id && c.leafMap) { for (const [i, v] of c.leafMap) set(i, v); }
      }
    }
    HC.Audio.setLoop('blower', blowing ? 0.07 + blowing * 0.012 : 0, 260 + blowing * 25 + Math.random() * 10, 1800, 0.15);
    HC.Audio.setLoop('vac', vacking ? 0.12 : 0, 95 + Math.random() * 5, 700, 0.2);
    blowing = 0; vacking = 0;
    return r;
  };
  const baseSave = HC.Save.save;
  HC.Save.save = function () {
    const S = HC.session, c = C();
    if (S && c && !S.preview) {
      c.blowerPos = (S.blowers || []).map((b) => { const h = b.holder && S.units[b.holder]; return { kind: b.kind, x: h ? h.x : b.x, y: h ? h.y : b.y, a: b.a || 0, bed: b.bed || null }; });
      if (S.job && S.job.type === 'leaf_cleanup' && W().leaf) { c.leafJob = S.job.id; c.leafMap = [...W().leaf].filter(([, v]) => Math.abs(v - 1) > 0.02); } else { c.leafJob = null; c.leafMap = null; }
    }
    return baseSave.apply(this, arguments);
  };

  // ---------- on sale and used ----------
  if (HC.Market) {
    const M = HC.Market, prev = { pool: M.extraPool, price: M.extraPrice, name: M.extraName, buy: M.extraBuy, deals: M.extraDeals, obj: M.extraObj, all: M.extraAll };
    const isB = (k) => k.startsWith('blw:');
    M.extraPool = () => (prev.pool ? prev.pool() : []).concat(Object.keys(HC.BLOWERS).map((id) => 'blw:' + id), ['tr:leafvac']);
    M.extraPrice = (k) => (isB(k) ? (HC.BLOWERS[k.slice(4)].msrp || HC.BLOWERS[k.slice(4)].price) : prev.price ? prev.price(k) : 0);
    M.extraName = (k) => (isB(k) ? HC.BLOWERS[k.slice(4)].name : prev.name ? prev.name(k) : k);
    M.extraBuy = (L) => {
      if (!isB(L.k)) return prev.buy ? prev.buy(L) : 'Bought.';
      const id = L.k.slice(4), c = C(); c.blowers = c.blowers || {}; c.blowers[id] = (c.blowers[id] || 0) + 1; if (HC.session) ensure(HC.session);
      return `Bought a used ${HC.BLOWERS[id].name.toLowerCase()} for ${HC.money(L.price)} (new ${HC.money(L.list)}). It's by the office at your yard.`;
    };
    M.extraDeals = () => (prev.deals ? prev.deals() : []).concat(Object.keys(HC.BLOWERS).map((id) => 'blw:' + id));
    M.extraObj = (k) => (isB(k) ? HC.BLOWERS[k.slice(4)] : prev.obj ? prev.obj(k) : null);
    M.extraAll = () => (prev.all ? prev.all() : []).concat(Object.values(HC.BLOWERS));
  }
})();
