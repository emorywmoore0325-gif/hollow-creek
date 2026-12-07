// Hollow Creek — the rollback: a medium-duty truck whose 24 ft steel deck tilts, then slides back until its tail rests on the ground.
// Machines drive straight up the deck (or get winched up it, dead or stuck), strap down, and ride level once the deck is pulled back.
// The deck is a built-in "bed" (HC.TRAILERS.rbdeck) whose origin is its front edge, so the trailer deck, strap and payload code all apply.
'use strict';
(() => {
  const U = HC.Units, PXM = 32 / 3;
  // geometry in metres, in the truck's frame (+x toward the cab, origin at the truck's centre)
  const G = {
    DH: 1.35,          // deck surface height when level
    P: -4.6,           // tilt pivot: the back of the chassis, at deck height
    DF: 1.45,          // deck front edge (behind the cab) when level
    DL: 7.3,           // deck length (24 ft)
    TH: 13 * Math.PI / 180, // full tilt
    A: 0.35,           // the first 35% of the cycle tilts the deck; the rest slides it back
    TIME: 9,           // seconds for a full cycle, like the real hydraulics (a bit quicker)
  };
  G.SMAX = G.DF - G.DL - G.P + (G.DH - 0.04) / Math.sin(G.TH); // slide that sets the tail on the ground
  const isRB = (k) => !!(HC.EQUIP[k] && HC.EQUIP[HC.baseOf(k)] && HC.EQUIP[HC.baseOf(k)].rbDeck);
  const deckOf = (u, S) => S.trailers.find((t) => t.kind === 'rbdeck' && t.hitch === u.kind);
  // tilt angle and slide distance for a cycle position q (0 level and home .. 1 tail on the ground)
  function geom(q) {
    q = HC.clamp(q || 0, 0, 1);
    if (q < G.A) { const f = q / G.A, e = f * f * (3 - 2 * f); return { th: G.TH * e, s: 0 }; }
    const f = (q - G.A) / (1 - G.A); return { th: G.TH, s: G.SMAX * f * f * (3 - 2 * f) };
  }
  // where the deck's front edge and tail are, seen from above (m along the truck)
  const front2D = (q) => { const g = geom(q); return G.P + (G.DF - g.s - G.P) * Math.cos(g.th); };
  const tail2D = (q) => { const g = geom(q); return G.P + (G.DF - G.DL - g.s - G.P) * Math.cos(g.th); };
  function place(u, t) {
    const f = front2D(u.rbQ) * PXM, c = Math.cos(u.a), s = Math.sin(u.a);
    t.x = u.x + c * f; t.y = u.y + s * f; t.a = u.a;
    t.rampsDown = (u.rbQ || 0) >= 0.995;
  }
  // height of the deck surface (m above the ground) under a point, and the deck's pitch there
  function liftAt(truck, x, y) {
    const g = geom(truck.rbQ), al = ((x - truck.x) * Math.cos(truck.a) + (y - truck.y) * Math.sin(truck.a)) / PXM;
    return { h: Math.max(0.02, G.DH + (al - G.P) * Math.tan(g.th)), th: g.th };
  }
  const local = (truck, o) => { const dx = o.x - truck.x, dy = o.y - truck.y, c = Math.cos(truck.a), s = Math.sin(truck.a); return { al: (dx * c + dy * s) / PXM, sd: (-dx * s + dy * c) / PXM }; };
  // is this machine on (or lined up at the foot of) the rollback's lowered deck?
  function aboard(truck, o, S) {
    const t = deckOf(truck, S); if (!t) return false;
    if (U.onDeck(t, o)) return true;
    if (truck.winch && truck.winch.k === o.kind) return true;
    if (!t.rampsDown) return false;
    const L = local(truck, o), tl = tail2D(truck.rbQ);
    return Math.abs(L.sd) < 1.6 && L.al < tl + 0.5 && L.al > tl - 4;
  }
  const extent = (o) => { const e = HC.EQUIP[o.kind].ext || HC.EQUIP[HC.baseOf(o.kind)].ext, r = HC.EQUIP[o.kind].r || 12; return e ? { front: e[0] * PXM, back: e[1] * PXM } : { front: r, back: r }; };
  // the truck's body for everything else: the cab and chassis, and the deck wherever it is (unless a machine is driving up the lowered deck)
  const R = 13; // px: a 2.44 m wide body
  function pushOut(u, truck, S) {
    const q = truck.rbQ || 0, L = local(truck, u), rides = HC.RIDES(u.kind), loading = rides && q >= 0.995 && Math.abs(L.sd) < 1.7;
    const c = Math.cos(truck.a), s = Math.sin(truck.a), pts = [3.9, 2.2, 0.5];
    if (!loading) pts.push(-1.3, -3.0, -4.4); // chassis under the deck
    if (!(loading && aboard(truck, u, S)) && !(truck.winch && truck.winch.k === u.kind)) {
      const f = front2D(q), tl = tail2D(q), n = Math.max(2, Math.ceil((f - tl) / 1.7));
      for (let i = 0; i <= n; i++) { const al = f - (f - tl) * (i / n); if (al < -4.6 || q > 0.02) pts.push(al); }
    }
    for (const al of pts) HC.pushOutCircle(u, truck.x + c * al * PXM, truck.y + s * al * PXM, R);
    if (loading) { // the headache rack: a machine driving up stops with its nose (or tail) at the front of the deck
      const L2 = local(truck, u), ex = extent(u), facing = Math.cos(HC.angDiff(u.a, truck.a)) >= 0, lead = (facing ? ex.front : ex.back) / PXM;
      const over = L2.al + lead - (front2D(q) - 0.1);
      if (over > 0) { u.x -= c * over * PXM; u.y -= s * over * PXM; if ((u.v || 0) * (facing ? 1 : -1) > 0) u.v = 0; }
    }
  }
  const name = (k) => HC.EQUIP[k].short.toLowerCase();
  HC.Rollback = { G, geom, front2D, tail2D, place, liftAt, aboard, pushOut, isRB, deckOf };

  // Q in the rollback: roll the deck back to the ground, or pull it level again
  const baseMode = U.mode;
  U.mode = function (u, S) {
    if (!u || !isRB(u.kind)) return baseMode.apply(this, arguments);
    if (Math.abs(u.v || 0) > 3) return HC.Game.toast('Stop the truck first.');
    if (S.trailers.some((t) => t.hitch === u.kind && !U.isBed(t))) return HC.Game.toast('Drop the trailer first (R): the deck slides back over the hitch.', 'warn');
    const t = deckOf(u, S); if (!t) return;
    if ((u.rbTo || 0) < 0.5) {
      u.rbTo = 1; HC.Audio.pick();
      return HC.Game.toast('Rolling the deck back: it tilts, then slides back until the tail is on the ground.');
    }
    const loose = Object.values(S.units).filter((o) => o !== u && !o.on && !o.hidden && HC.RIDES(o.kind) && U.onDeck(t, o));
    if (loose.length) return HC.Game.toast(`Strap the ${name(loose[0].kind)} down first (stop on the deck, E in it).`, 'warn');
    if (u.winch) return HC.Game.toast('The winch is still pulling. Let it finish (or E to stop it).', 'warn');
    u.rbTo = 0; HC.Audio.pick();
    const on = Object.values(S.units).filter((o) => o.on && o.on.id === t.id);
    return HC.Game.toast(on.length ? `Pulling the deck level with the ${on.map((o) => name(o.kind)).join(' and the ')} aboard.` : 'Pulling the deck level.');
  };

  // E in the rollback with the deck down: winch a machine up the deck (or stop the winch)
  const baseInteract = U.interact;
  U.interact = function (u, S) {
    if (!u || !isRB(u.kind)) return baseInteract.apply(this, arguments);
    if (u.winch) { u.winch = null; HC.Audio.drop(); return HC.Game.toast('Winch stopped.'); }
    const t = deckOf(u, S);
    if (t && t.rampsDown) {
      const tl = tail2D(u.rbQ), cands = Object.values(S.units).filter((o) => o !== u && !o.on && !o.hidden && !o.boarded && (HC.RIDES(o.kind) || HC.EQUIP[o.kind].move === 'tank'))
        .map((o) => ({ o, L: local(u, o) })).filter(({ L }) => L.al < tl + 6.5 && L.al > tl - 25 && Math.abs(L.sd) < 5).sort((a, b) => b.L.al - a.L.al);
      const c = cands[0];
      if (c) {
        const o = c.o, add = HC.massOf(o.kind), have = HC.deckLoad(S, t), cap = HC.payloadOf(t);
        if (have + add > cap + 0.05) return HC.Game.toast(`Too heavy: the ${name(o.kind)} is ${add} t and the deck is rated ${cap} t${have ? ` (${have} t already aboard)` : ''}.`, 'warn');
        if (o.carrying && o.carrying.length) return HC.Game.toast(`The ${name(o.kind)} is still holding something. Drop it first.`, 'warn');
        u.winch = { k: o.kind }; HC.Audio.pick();
        return HC.Game.toast(`Winching the ${name(o.kind)} up the deck${o.broken ? ' (broken down)' : o.stuck ? ' out of the mud' : ''}. E stops the winch.`);
      }
    }
    return baseInteract.apply(this, arguments);
  };

  // R: no hitching under a tilted deck
  const baseHitch = U.hitchToggle;
  U.hitchToggle = function (u, S) {
    if (u && isRB(u.kind) && ((u.rbQ || 0) > 0.002 || (u.rbTo || 0) > 0)) return HC.Game.toast('Pull the deck level first (Q): the hitch is under it.', 'warn');
    return baseHitch.apply(this, arguments);
  };

  // the hydraulics, the parked brake while the deck is off its rails, and the winch
  const baseUpdate = U.update;
  U.update = function (u, dt, S, active) {
    if (!u || !isRB(u.kind)) return baseUpdate.apply(this, arguments);
    const px = u.x, py = u.y, pa = u.a, parked = (u.rbQ || 0) > 0.002 || (u.rbTo || 0) > 0;
    baseUpdate.apply(this, arguments);
    const to = u.rbTo || 0, q0 = u.rbQ || 0;
    if (q0 !== to) {
      u.rbQ = q0 + HC.clamp(to - q0, -dt / G.TIME, dt / G.TIME);
      if (Math.abs(u.rbQ - to) < 1e-4) { u.rbQ = to; if (active) HC.Game.toast(to ? 'Deck down. Drive the machine straight up, stop, and press E in it to strap it down (or E here to winch it up).' : 'Deck level and locked. Ready to roll.', to ? '' : 'good'); }
    }
    if (parked) { // it's in park with the PTO engaged: the truck can't drive with the deck off its rails
      u.x = px; u.y = py; u.a = pa; u.v = 0; u.moving = false;
      if (active && (HC.input.keys.has('w') || HC.input.keys.has('s'))) HC.Game.hintOnce('The deck is off its rails. Q pulls it level before you can drive.');
    }
    const t = deckOf(u, S); if (t) place(u, t);
    const w = u.winch;
    if (w) {
      const o = S.units[w.k];
      if (!o || !t || !t.rampsDown || o.on || o.hidden) { u.winch = null; return; }
      const c = Math.cos(t.a), s = Math.sin(t.a), dx = o.x - t.x, dy = o.y - t.y;
      let al = dx * c + dy * s, sd = -dx * s + dy * c;
      const back = Math.cos(HC.angDiff(o.a, t.a)) < 0, ex = extent(o), stop = -(back ? ex.back : ex.front) - 2; // the cable hooks the end facing the cab
      const step = 9 * dt; // ~0.85 m/s of cable
      if (al < stop - 0.5) {
        al = Math.min(stop, al + step); sd -= Math.sign(sd) * Math.min(Math.abs(sd), step * 0.7);
        o.x = t.x + c * al - s * sd; o.y = t.y + s * al + c * sd;
        const want = back ? t.a + Math.PI : t.a; o.a += HC.clamp(HC.angDiff(o.a, want), -dt * 0.6, dt * 0.6); // it swings in line behind the cable
        o.v = 0; o.vx = 0; o.vy = 0; if (o.stuck) { o.stuck = false; o.sink = 0; }
        if (Math.random() < dt * 2) HC.Game.dust(o.x, o.y, '#6a5a44', 2, 40);
      } else {
        u.winch = null;
        if (U.strapToggle(o, S) && o.on) HC.Game.toast(`The ${name(o.kind)} is up and strapped down. Q pulls the deck level.`, 'good');
      }
    }
  };
  // hints
  const baseHint = U.hint;
  U.hint = function (u, S) {
    if (!u || !isRB(u.kind)) return baseHint.apply(this, arguments);
    const t = deckOf(u, S), q = u.rbQ || 0, to = u.rbTo || 0;
    const on = t ? Object.values(S.units).filter((o) => o.on && o.on.id === t.id) : [];
    const load = t ? ` Deck: ${on.length ? on.map((o) => HC.EQUIP[o.kind].short).join(', ') : 'empty'} · ${HC.deckLoad(S, t)}/${HC.payloadOf(t)} t.` : '';
    if (u.winch) return `Winching the ${name(u.winch.k)} aboard... E stops the winch.`;
    if (q !== to) return `${to ? 'Rolling the deck back' : 'Pulling the deck level'}... ${Math.round(q * 100)}%`;
    if (q >= 0.995) return `Deck down. Machines drive straight up it (stop and press E in them to strap down). E: winch a machine up. Q: pull the deck level.${load}`;
    return `Q: roll the deck back to load.${load} ${baseHint.apply(this, arguments)}`;
  };
  // selling: not with a machine strapped to it
  const baseSell = HC.Game.sellUnit;
  HC.Game.sellUnit = function (k) {
    const S = HC.session, u = S && S.units[k];
    if (u && isRB(k)) { const t = deckOf(u, S); if (t && Object.values(S.units).some((o) => o.on && o.on.id === t.id)) { HC.Game.toast('Unload the deck first.', 'warn'); return false; } }
    return baseSell.apply(this, arguments);
  };
})();
