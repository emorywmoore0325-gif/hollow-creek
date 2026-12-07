// Hollow Creek: the bucket truck does real work. Park it, press E: the outriggers come down and the boom unlocks. The
// mouse swings the turret and runs the boom out toward the cursor, W/S raise and lower the bucket, and the climber in the
// bucket cuts with a top-handle saw (hold click) when a flagged limb is within arm's reach. Limbs come off a section at a
// time and drop as brush below; a section hanging over a roof or a line is roped down instead, which takes longer.
// The truck's boom is insulated, but the rules aren't: get the bucket within arm's reach of a line and it's a fine.
// New work: tree trimming, limbs over roofs and the service lines along the road.
'use strict';
(() => {
  const U = HC.Units, TS = HC.TILE || 32, PXM = 32 / 3, base = (k) => HC.baseOf(k);
  // the boom, in metres in the truck's frame
  const BK = {
    pivot: [-3.3, 2.95],   // turret centre along the truck, boom foot height
    Lmin: 6.7, Lmax: 13.6, // boom length, fully retracted (stowed over the cab) to fully run out: about 18 m working height
    eMin: -0.12, eMax: 1.42,
    slewRate: 0.42, runRate: 1.25, liftRate: 1.1, // rad/s, m/s, m/s
    reachHand: 1.25,       // how far the climber can reach with the saw from the bucket
    section: 1.5,          // a limb comes off in pieces this long
  };
  HC.BUCKET = BK;
  const isBucket = (u) => u && HC.EQUIP[u.kind] && base(u.kind) === 'bucket';
  const st = (u) => u.bk || (u.bk = { on: false, out: 0, slew: 0, len: BK.Lmin, elev: 0, tLen: BK.Lmin, tElev: 0, tSlew: 0 });

  Object.assign(HC.EQUIP.bucket, {
    name: 'Bucket Truck (60 ft, insulated)', boom: true,
    help: 'Park it and press E: the outriggers come down and the boom unlocks (you can\'t drive until it\'s stowed: E again). The mouse swings the turret and runs the boom out toward the cursor; W/S raise and lower the bucket. When a flagged limb is within reach the climber can cut it: hold left click. Limbs come off a section at a time; over a roof or a line they\'re roped down. Keep the bucket away from power lines. With the outriggers down beside a tree you\'re felling, the climber rigs it: felling spread drops by 75%.',
  });

  // ---------- geometry: where the turret and the bucket are ----------
  function turret(u) { const c = Math.cos(u.a), s = Math.sin(u.a); return { x: u.x + c * BK.pivot[0] * PXM, y: u.y + s * BK.pivot[0] * PXM }; }
  // the boom tip (the climber's hands) in the world: x, y in sim pixels, h in metres above the ground under the truck
  function tip(u) {
    const b = st(u), p = turret(u), r = Math.cos(b.elev) * b.len, a = u.a + b.slew;
    return { x: p.x + Math.cos(a) * r * PXM, y: p.y + Math.sin(a) * r * PXM, h: BK.pivot[1] + Math.sin(b.elev) * b.len, r };
  }
  // a reach/height pair the boom can actually get to
  function clampRH(r, h) {
    let L = Math.hypot(r, h - BK.pivot[1]), e = Math.atan2(h - BK.pivot[1], r);
    L = HC.clamp(L, BK.Lmin, BK.Lmax); e = HC.clamp(e, BK.eMin, BK.eMax);
    return { L, e };
  }

  // ---------- limbs ----------
  // a flagged limb belongs to a tree: it leaves the trunk at height h (m), heading a, rising, and comes off in sections
  const limbsOf = (S) => S.lot.trees.filter((t) => t.limbs && t.limbs.length && t.state === 'standing');
  function limbPt(t, L, along) { // a point along a limb, `along` metres out from the trunk
    return { x: t.x + Math.cos(L.a) * along * PXM, y: t.y + Math.sin(L.a) * along * PXM, h: L.h + along * L.rise };
  }
  const limbLen = (L) => L.left * BK.section - (L.left ? BK.section - L.last : 0); // what's left of it
  function cutPoint(t, L) { return limbPt(t, L, Math.max(0.6, limbLen(L) - BK.section * 0.5)); } // the saw goes in partway along the outermost piece
  function nearestLimb(u, S) {
    const p = tip(u); let best = null;
    for (const t of limbsOf(S)) for (const L of t.limbs) {
      if (L.left <= 0) continue;
      const c = cutPoint(t, L), d = Math.hypot((c.x - p.x) / PXM, (c.y - p.y) / PXM, c.h - p.h);
      if (!best || d < best.d) best = { t, L, c, d };
    }
    return best;
  }
  // what's under a point: a roof, a line, or open ground
  function overWhat(S, x, y) {
    for (const h of S.lot.houses) if (HC.inRect(x, y, h)) return 'roof';
    for (const w of S.lot.wires) if (!w.down && HC.segPointDist(w.x1, w.y1, w.x2, w.y2, x, y) < 0.9 * PXM) return 'line';
    return null;
  }
  // a dropped piece lands where it falls, or (lowered off a roof) just past the eave
  function landing(S, x, y) {
    for (const h of S.lot.houses) if (HC.inRect(x, y, h)) {
      const dl = x - h.x, dr = h.x + h.w - x, dt = y - h.y, db = h.y + h.h - y, m = Math.min(dl, dr, dt, db);
      if (m === dl) return { x: h.x - 14, y }; if (m === dr) return { x: h.x + h.w + 14, y }; if (m === dt) return { x, y: h.y - 14 }; return { x, y: h.y + h.h + 14 };
    }
    return { x, y };
  }
  function dropSection(u, S, t, L) {
    const len = limbLen(L), mid = limbPt(t, L, Math.max(0.4, len - BK.section * 0.5)), p = landing(S, mid.x, mid.y);
    L.left--; L.prog = 0; L.last = BK.section;
    const big = L.left > 0 ? 0.55 : 0.8; // the butt end is the heaviest piece
    S.lot.items.push({ id: HC.uid(), kind: 'brush', x: p.x + HC.rand(-6, 6), y: p.y + HC.rand(-6, 6), a: HC.rand(0, 6.28), size: HC.rand(big, big + 0.25), value: 0, seed: Math.random() * 99, parcel: t.parcel });
    for (let i = 0; i < 8; i++) HC.Game.dust(p.x + HC.rand(-10, 10), p.y + HC.rand(-10, 10), HC.pick(['#5f8f35', '#7a5a3a', '#4f7a2c']), 1, 50);
    HC.Audio.drop(); HC.Limbs.ver++;
    if (!L.left) HC.Game.float(mid.x, mid.y, 'Limb off', '#ffd27a');
  }

  // ---------- power lines: the minimum approach distance ----------
  const lineH = (w, t) => 3.35 * 3 - (w.down ? 3.0 : 0.35) * 3 * 4 * t * (1 - t); // the render's sag, in metres above the ground
  function lineGap(p) { // metres from the climber's hands to the nearest live line
    let best = 99, wire = null;
    for (const w of HC.session.lot.wires) {
      if (w.down) continue;
      const dx = w.x2 - w.x1, dy = w.y2 - w.y1, l2 = dx * dx + dy * dy || 1, t = HC.clamp(((p.x - w.x1) * dx + (p.y - w.y1) * dy) / l2, 0, 1);
      const cx = w.x1 + dx * t, cy = w.y1 + dy * t;
      for (const off of [-0.45, 0, 0.45]) { // three conductors across the crossarm
        const d = Math.hypot((p.x - cx) / PXM, (p.y - cy) / PXM - off * 3, p.h - lineH(w, t));
        if (d < best) { best = d; wire = w; }
      }
    }
    return { d: best, wire };
  }

  // ---------- the controls ----------
  let hyd = 0, sawing = 0;
  function work(u, dt, S, active) {
    const b = st(u), m = HC.input.mouse, keys = HC.input.keys;
    u.v = 0; u.working = false;
    // outriggers first, then the boom; stowing runs the other way
    if (b.on) b.out = Math.min(1, b.out + dt / 1.6);
    else {
      b.tSlew = 0; b.tLen = BK.Lmin; b.tElev = 0;
      if (Math.abs(b.slew) < 0.02 && b.len - BK.Lmin < 0.05 && Math.abs(b.elev) < 0.02) b.out = Math.max(0, b.out - dt / 1.6);
    }
    if (b.on && b.out >= 1 && active) {
      const p = turret(u), wantA = Math.atan2(m.wy - p.y, m.wx - p.x), r = Math.hypot(m.wx - p.x, m.wy - p.y) / PXM;
      b.tSlew = Math.atan2(Math.sin(wantA - u.a), Math.cos(wantA - u.a));
      const up = keys.has('w') ? 1 : keys.has('s') ? -1 : 0;
      b.tH = HC.clamp((b.tH ?? tip(u).h) + up * BK.liftRate * dt, 0.6, BK.pivot[1] + BK.Lmax * Math.sin(BK.eMax));
      const c = clampRH(Math.max(0.5, r), b.tH); b.tLen = c.L; b.tElev = c.e;
    }
    // hydraulics move at their own pace
    const mv = (cur, to, rate) => cur + HC.clamp(to - cur, -rate * dt, rate * dt);
    const s0 = b.slew, l0 = b.len, e0 = b.elev;
    if (b.out >= 1 || !b.on) {
      b.slew = mv(b.slew, b.tSlew, BK.slewRate);
      b.len = mv(b.len, b.tLen, BK.runRate);
      b.elev = mv(b.elev, b.tElev, BK.liftRate / Math.max(4, b.len));
    }
    // the bucket can't go through a roof
    const tp = tip(u), h0 = BK.pivot[1] + Math.sin(e0) * l0; // (moving up out of trouble is always allowed)
    for (const h of S.lot.houses) if (HC.inRect(tp.x, tp.y, h) && tp.h < HC.roofTop(h) + 1.05 && tp.h <= h0 + 1e-4) { /* the bucket's floor hangs about a metre under the climber's hands */ b.slew = s0; b.len = l0; b.elev = e0; b.tH = Math.max(b.tH || 0, HC.roofTop(h) + 1.2); HC.Game.hintOnce('The bucket is down on the roof: W raises it.'); break; }
    const moved = Math.abs(b.slew - s0) + Math.abs(b.len - l0) + Math.abs(b.elev - e0) * 4;
    if (active) hyd = Math.max(hyd, moved > 0.001 ? 1 : b.out > 0 && b.out < 1 ? 0.7 : 0);
    // the line: warn inside 3 m, a violation inside arm's reach
    const g = lineGap(tip(u));
    if (g.d < 3.05 && active) HC.Game.hintOnce('Too close to the line: keep the bucket at least 3 m (10 ft) off it.');
    if (g.d < 0.9 && !b.zapped) {
      b.zapped = true; g.wire.down = true; HC.Render.wiresChanged && HC.Render.wiresChanged();
      HC.Game.penalty('wire', tip(u).x, tip(u).y); HC.Audio.zap && HC.Audio.zap();
      HC.Game.toast('The bucket got into the line and it came down. The boom is insulated, so the climber is fine, but the utility bills you for it.', 'bad');
    } else if (g.d > 2) b.zapped = false;
    // cutting
    if (active && b.on && b.out >= 1 && m.down) {
      const n = nearestLimb(u, S);
      if (n && n.d < BK.reachHand) {
        const over = overWhat(S, n.c.x, n.c.y), secs = (1.1 + (n.L.left > 1 ? 0 : 0.6)) * (over ? 1.8 : 1) / (HC.Co ? HC.Co.crew('climber', 1.25, 1) : 1);
        n.L.prog = (n.L.prog || 0) + dt / secs; u.working = true; sawing = 1;
        if (Math.random() < dt * 14) HC.Game.dust(n.c.x + HC.rand(-4, 4), n.c.y + HC.rand(-4, 4), '#e8d2a2', 1, 40);
        if (n.L.prog >= 1) dropSection(u, S, n.t, n.L);
      } else sawing = Math.max(sawing, 0.3);
    }
  }

  const baseUpd = U.update;
  U.update = function (u, dt, S, active) {
    if (!isBucket(u)) return baseUpd.apply(this, arguments);
    const b = st(u);
    if (b.on || b.out > 0 || b.len > BK.Lmin + 0.05 || Math.abs(b.slew) > 0.02) { work(u, dt, S, active); return; }
    return baseUpd.apply(this, arguments);
  };
  const baseInteract = U.interact;
  U.interact = function (u, S) {
    if (!isBucket(u)) return baseInteract.apply(this, arguments);
    const b = st(u);
    const pump = S.lot.pumps && S.lot.pumps.find((p) => HC.dist(p.x, p.y, u.x, u.y) < 76 && HC.World.yardAt(p.x, p.y));
    if (!b.on && pump && u.fuel < U.fuelCap(u.kind) - 1) return baseInteract.apply(this, arguments);
    if (!b.on) {
      if (Math.abs(u.v) > 3) return HC.Game.toast('Stop the truck first.');
      if (S.trailers.some((t) => t.hitch === u.kind && !U.isBed(t))) return HC.Game.toast('Drop the trailer before you set up the boom.');
      b.on = true; b.tH = BK.pivot[1]; HC.Audio.pick();
      return HC.Game.toast('Outriggers down. Mouse swings the boom out to the cursor, W/S raise and lower the bucket, hold click to cut a flagged limb in reach. E stows it.');
    }
    b.on = false; b.tH = null; HC.Audio.drop();
    return HC.Game.toast('Stowing the boom: it rests over the cab, then the outriggers come up.');
  };
  // no hitching, and no driving off, while it's set up
  const baseHitch = U.hitchToggle;
  U.hitchToggle = function (u, S) { if (isBucket(u) && u.bk && (u.bk.on || u.bk.out > 0)) return HC.Game.toast('Stow the boom first (E).'); return baseHitch.apply(this, arguments); };
  const baseHint = U.hint;
  U.hint = function (u, S) {
    if (!isBucket(u)) return baseHint.apply(this, arguments);
    const b = st(u);
    if (!b.on && b.out > 0) return 'Stowing the boom...';
    if (!b.on) {
      const n = limbsOf(S).some((t) => HC.dist(t.x, t.y, u.x, u.y) < 18 * PXM && t.limbs.some((L) => L.left > 0));
      return (n ? 'Flagged limbs in range of the boom. ' : '') + 'E sets the outriggers and unlocks the boom. ' + baseHint.apply(this, arguments);
    }
    if (b.out < 1) return 'Outriggers going down...';
    const p = tip(u), n = nearestLimb(u, S), g = lineGap(p);
    let s = `Bucket ${p.h.toFixed(1)} m up, ${p.r.toFixed(1)} m out.`;
    if (g.d < 4) s += ` Line ${g.d.toFixed(1)} m away!`;
    if (n && n.d < BK.reachHand) s += ` Limb in reach: hold click to cut${overWhat(S, n.c.x, n.c.y) ? ' (it\'s over the ' + (overWhat(S, n.c.x, n.c.y) === 'roof' ? 'roof' : 'line') + ', so each piece is roped down)' : ''}. ${n.L.left} piece${n.L.left > 1 ? 's' : ''} left.`;
    else if (n && n.d < 14) { const dh = n.c.h - p.h; s += ` Nearest flagged limb ${n.d.toFixed(1)} m away${Math.abs(dh) > 0.6 ? ` (${dh > 0 ? 'W: up' : 'S: down'} ${Math.abs(dh).toFixed(1)} m)` : ''}.`; }
    return s + ' E stows the boom.';
  };

  // the climber rigs a tree you're felling only with the outriggers down beside it
  HC.Game.bucketTree = function (t) {
    return Object.values(HC.session.units).some((b) => isBucket(b) && !b.hidden && b.bk && b.bk.on && b.bk.out >= 1 && HC.dist(b.x, b.y, t.x, t.y) < 16 * PXM);
  };

  // ---------- roofs ----------
  HC.roofTop = (h) => { const D = (h.h / TS) * 3; return { ranch: 3.2 + D * 0.22, cape: 3.4 + D * 0.5, colonial: 8.2, farmhouse: 5.8 + D * 0.45, store: 5.5, modern: 6.2 }[h.style || 'ranch'] || 6; };

  // ---------- the job: tree trimming ----------
  HC.JOBS.tree_trim = { name: 'Tree Trimming (Bucket Truck)', color: '#3d8b5a', needs: ['bucket'], disposal: 'haul',
    blurb: 'Flagged limbs hanging over the roof and the service lines. Set up the bucket truck, cut each limb back a piece at a time, then chip or haul the brush.' };
  HC.REQUESTS.tree_trim = ['The oak is scraping our roof every time the wind blows. Can you cut it back?', 'Limbs are growing into the lines along the road. The utility says it\'s on us.',
    'We need the big branches over the house taken off before winter.', 'There\'s a limb hanging right over the bedroom. Please take it back to the trunk.'];
  HC.Game.ESTIMATE.tree_trim = (tier) => {
    const count = HC.randi(3, 5) + tier * 2;
    return { count, pay: 330 + count * 150 + tier * 160, par: 30 + count * 9, summary: `${count} flagged limbs over the roof and the lines, cut back from the bucket` };
  };
  const L = HC.Lot;
  L.GEN.tree_trim = function (lot, job) {
    L.scatterTrees(lot, Math.round(lot.w * lot.h / 60), ['oak', 'maple', 'pine']);
    const h = lot.house, py = lot.wires.length ? lot.wires[0].y1 : lot.ph - TS * 2;
    let made = 0;
    const plant = (x, y, aim, over) => {
      if (x < TS * 1.5 || x > lot.pw - TS * 1.5 || y < TS * 1.5 || y > lot.ph - TS * 1.5) return false;
      if (lot.houses.some((q) => HC.circleRectHit(x, y, 26, q))) return false;
      if (lot.drive && x > lot.drive.x - 20 && x < lot.drive.x + lot.drive.w + 20 && y > lot.drive.y0 - 10) return false; // leave the driveway clear to park on
      if (lot.trees.some((t) => t.limbs && HC.dist(t.x, t.y, x, y) < 90)) return false; // not crowding another trim tree
      lot.trees = lot.trees.filter((t) => HC.dist(t.x, t.y, x, y) > 60);
      const t = L.makeTree(HC.pick(['oak', 'oak', 'maple']), x, y, HC.rand(1.05, 1.25)); t.limbs = [];
      const n = Math.min(job.count - made, over === 'roof' ? HC.randi(1, 2) : HC.randi(1, 3));
      for (let i = 0; i < n; i++) {
        const a = aim + HC.rand(-0.45, 0.45) + (i - (n - 1) / 2) * 0.5;
        let reach, h0;
        if (over === 'roof') { const dd = HC.dist(x, y, HC.clamp(x, h.x, h.x + h.w), HC.clamp(y, h.y, h.y + h.h)) / PXM; reach = dd + HC.rand(1.8, 3.4); h0 = HC.roofTop(h) + HC.rand(1.5, 2.5); } // high enough over the ridge for the bucket to get under it
        else { reach = Math.abs(py - y) / PXM / Math.max(0.5, Math.abs(Math.sin(a))) + HC.rand(1.0, 2.2); h0 = HC.rand(8.2, 9.0); }
        reach = HC.clamp(reach, 3.5, 9.5);
        const left = Math.ceil(reach / BK.section);
        t.limbs.push({ a, h: h0, rise: over === 'roof' ? HC.rand(0.04, 0.12) : HC.rand(0.03, 0.09), left, last: reach - (left - 1) * BK.section, n0: left, over, prog: 0 });
      }
      made += n; lot.trees.push(t); return true;
    };
    for (let tries = 0; made < job.count && tries < 600; tries++) {
      if (h && (tries % 2 === 0 || !lot.wires.length)) { // beside the house, leaning over the roof
        const side = HC.randi(0, 2), d = HC.rand(TS * 1.1, TS * 1.8);
        const x = side === 0 ? h.x - d : side === 1 ? h.x + h.w + d : HC.rand(h.x + 10, h.x + h.w - 10), y = side === 2 ? h.y - d : HC.rand(h.y + 10, h.y + h.h - 10);
        plant(x, y, Math.atan2(h.y + h.h / 2 - y, h.x + h.w / 2 - x), 'roof');
      } else { // in the front yard, reaching over the road and into the lines
        const x = HC.rand(TS * 2, lot.pw - TS * 2), y = py - HC.rand(TS * 1.1, TS * 1.9);
        plant(x, y, Math.PI / 2, 'line');
      }
    }
    // short of what the call promised (a cramped lot): give the trim trees already there another limb each
    for (const t of lot.trees.filter((q) => q.limbs && q.limbs.length)) {
      while (made < job.count && t.limbs.length < 3) { const L0 = t.limbs[0]; const L = { ...L0, a: L0.a + (t.limbs.length % 2 ? 0.7 : -0.7), h: L0.h + HC.rand(-0.4, 0.6), prog: 0 }; t.limbs.push(L); made++; }
    }
    job.count = made || job.count;
  };
  HC.Game.OBJECTIVES.tree_trim = (S) => {
    const pid = S.job.parcel, trees = S.lot.trees.filter((t) => t.parcel === pid && t.limbs && t.limbs.length);
    let of = 0, done = 0;
    for (const t of trees) for (const Lb of t.limbs) { of++; if (Lb.left <= 0 || t.state !== 'standing') done++; }
    const debris = S.lot.items.filter((i) => i.kind === 'brush' && i.parcel === pid).length + S.lot.items.filter((i) => i.kind === 'pile' && i.parcel === pid && i.content && i.content.some((c) => c.kind === 'brush')).length;
    return [{ label: 'Cut back the flagged limbs', n: done, of: Math.max(of, 1) }, { label: 'Clear the brush', n: debris || done < of ? 0 : 1, of: 1, left: debris }];
  };

  // ---------- sounds ----------
  const baseGU = HC.Game.update;
  HC.Game.update = function (dt) {
    const r = baseGU.apply(this, arguments);
    HC.Audio.setLoop('hyd', hyd ? 0.05 * hyd : 0, 140 + hyd * 40, 600, 0.05);
    HC.Audio.setLoop('bsaw', sawing ? 0.07 + sawing * 0.12 : 0, sawing > 0.5 ? 250 + Math.random() * 20 : 110, 1500, 0.35);
    hyd = 0; sawing = 0;
    return r;
  };
  HC.Limbs = { ver: 0, tip, turret, nearestLimb, limbPt, limbLen, cutPoint, lineGap, st };
})();
