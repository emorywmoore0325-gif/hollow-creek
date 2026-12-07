// Hollow Creek — the hard parts of the trade: oil and grease services, worn machines breaking down, heavy machines bogging
// down in mud after rain, and a service truck that repairs, services and winches machines out right on the job.
'use strict';
(() => {
  const U = HC.Units, TS = HC.TILE, T = HC.T;
  HC.SERVICE_EVERY = 900; // seconds of running between oil changes and grease (a few working days)

  const C = () => HC.company;
  const svc = (k) => ((C().svc = C().svc || {})[k] || 0);
  const engine = (k) => HC.EQUIP[k] && HC.EQUIP[k].fuelCap > 0 && HC.EQUIP[k].move !== 'walk';
  HC.serviceDue = (k) => engine(k) && svc(k) > HC.SERVICE_EVERY;
  HC.serviceCost = (k) => Math.round(60 + (HC.massOf ? HC.massOf(k) : 3) * 14);
  const repairCost = (k) => Math.round((100 - (C().cond[k] ?? 100)) * (HC.EQUIP[k].repair || HC.EQUIP[HC.baseOf(k)].repair || 5));
  function doService(k) { (C().svc = C().svc || {})[k] = 0; }
  HC.doService = doService;
  // ---------- mud: soft wet ground gives way under weight. A machine settles into it a little at a time: it slows, the
  // tyres cut ruts, and once it's down far enough the wheels just spin and dig it deeper. Keep moving steadily and it
  // rides over; back out along your own ruts early and you get out; spin the wheels and you dig yourself in. ----------
  const SOFT = { [T.DIRT]: 1.35, [T.BED]: 1.35, [T.FIELD]: 1.2, [T.MULCH]: 1.05, [T.TALL]: 1, [T.GRASS]: 0.95, [T.MOWED]: 0.9, [T.SOD]: 0.9 };
  // where the water goes: low-lying ground (hollows, valley floors, creek bottoms) stays soft and soggy; ground up on a
  // rise or a slope drains, so it only ruts a little. 0.2 = high and dry .. 1.6 = the wettest bottom land. Per tile, worked out once.
  let lowW = null, lowG = null;
  HC.lowness = (x, y) => {
    const w = HC.world; if (!w || !w.hT) return 1;
    const W = w.w, H = w.h, tx = HC.clamp(Math.floor(x / TS), 0, W - 1), ty = HC.clamp(Math.floor(y / TS), 0, H - 1), i = ty * W + tx;
    if (lowW !== w) { lowW = w; lowG = new Float32Array(W * H).fill(-1); }
    if (lowG[i] >= 0) return lowG[i];
    const cx = (tx + 0.5) * TS, cy = (ty + 0.5) * TS, h = HC.World.heightAt(cx, cy);
    let sum = 0, n = 0;
    for (const r of [4, 9]) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; sum += HC.World.heightAt(cx + Math.cos(a) * r * TS, cy + Math.sin(a) * r * TS); n++; }
    const rel = h - sum / n; // below the ground around it: water drains to here
    const depress = HC.clamp(-rel / 0.5, -1, 1), nearWater = HC.clamp(1 - (h - (w.WATER_Y ?? -99)) / 1.5, 0, 1);
    return (lowG[i] = HC.clamp(0.35 + 0.75 * Math.max(0, depress) + 0.9 * nearWater - 0.25 * Math.max(0, -depress), 0.2, 1.6));
  };
  // the ground is wet on a rainy day and stays wet through the next day while it drains
  HC.groundWet = (S) => { const c = C(); if (!S || !S.weather) return 0; if (S.weather.wet) { c.rainDay = c.day || 1; return 1; } return c.rainDay && (c.day || 1) - c.rainDay === 1 ? 0.65 : 0; };
  HC.mudSoft = (S, x, y) => { const wet = HC.groundWet(S), s = wet && SOFT[HC.Lot.tile(S.lot, x, y)]; return s ? s * wet * HC.lowness(x, y) : 0; };
  HC.isTracked = (k) => /track|crawler|dozer|excavator/i.test((HC.EQUIP[k] || HC.EQUIP[HC.baseOf(k)] || {}).name || '');
  function mudSpray(u, dir, dt, hard) { // clods flung off the back of the spinning tyres (off the front in reverse)
    if (Math.random() > dt * 14 * hard) return;
    const back = u.a + (dir >= 0 ? Math.PI : 0), side = (Math.random() < 0.5 ? -1 : 1) * (u.r || 14) * 0.5;
    const x = u.x + Math.cos(back) * (u.r || 14) * 0.8 + Math.cos(u.a + Math.PI / 2) * side, y = u.y + Math.sin(back) * (u.r || 14) * 0.8 + Math.sin(u.a + Math.PI / 2) * side;
    HC.Game.dust(x, y, Math.random() < 0.5 ? '#4a3a26' : '#5e4a31', 2, 50 + 40 * hard);
  }
  function mud(u, dt, S, active) {
    const k = u.kind, spec = HC.EQUIP[k];
    u.slip = 0; u.slipF = 0;
    if (!spec || !engine(k) || u.hidden || u.on || u.boarded) { if (u.on || u.boarded) u.sink = 0; return; }
    const soft = HC.mudSoft(S, u.x, u.y), speed = Math.abs(u.v || 0);
    const thr = active ? (HC.input.keys.has('w') ? 1 : 0) - (HC.input.keys.has('s') ? 1 : 0) : (u.moving ? Math.sign(u.v || 0) : 0);
    let sink = u.sink || 0;
    const mass = HC.massOf(k) + (spec.move === 'car' && HC.deckLoad ? HC.deckLoad(S, u, true) : 0);
    if (!soft || mass < 2) { // firm or dry ground: it climbs back up out of its ruts as it drives on
      if (sink) u.sink = Math.max(0, sink - dt * (speed > 3 ? 0.7 : 0));
      return;
    }
    const mods = HC.Mods ? HC.Mods.mud(k) : { press: 1, slip: 0, clear: 0 }; // yard-shop tyres and lift
    const tracked = HC.isTracked(k), press = (tracked ? 0.22 : spec.artic ? 0.7 : 1) * (tracked ? 1 : mods.press); // tracks spread the weight; big flotation tyres help some
    const weight = Math.pow(mass / 8, 0.7);
    // a rolling machine settles to the rut depth the ground can hold it at; past about half a wheel down the tyres start
    // to slip, and slipping tyres dig. Backing out runs on the ruts it already packed, so it slips later.
    const settle = HC.clamp(soft * press * weight * 0.38, 0, 0.95);
    const slipFrom = Math.min(0.92, (thr < 0 ? 0.8 : 0.6) + (tracked ? 0 : mods.slip + mods.clear));
    const slip = !thr ? 0 : speed < 1.5 && sink > 0.3 ? 1 : HC.clamp((sink - slipFrom) / (1 - slipFrom), 0, 1);
    const spinning = slip > 0;
    let rate = (u.moving && sink < settle ? 0.06 : 0) + soft * press * weight * 0.16 * slip;
    if (!spinning && u.moving && sink > settle + 0.02) rate -= 0.04; // onto firmer ground than it sank in: it climbs up out of its ruts
    if (!spinning && speed > 45) rate -= 0.045 * Math.min(1.5, (speed - 45) / 45); // momentum carries it over the top
    if (thr < 0 && (u.v || 0) < -0.5 && sink < slipFrom) rate = Math.min(rate, -0.08); // backing out the way it came, in its own ruts
    const low = HC.lowness(u.x, u.y);
    sink = HC.clamp(sink + rate * dt, 0, mass < 5 ? 0.72 : low < 0.8 ? 0.55 : 1); // light trucks never bury themselves; nothing gets stuck on ground that drains // light trucks rut and bog but don't bury themselves (and can always back out)
    u.sink = sink; u.slipF = slip;
    if (spinning) { u.slip = thr * (spec.speed || 60) * 0.6 * slip; mudSpray(u, thr, dt, 0.3 + slip * 0.7); }
    else if (u.moving && sink > 0.2) mudSpray(u, Math.sign(u.v), dt, 0.15);
    if (active) {
      if (sink > 0.35 && !u.mudWarn) { u.mudWarn = 1; HC.Game.toast(`The ${name(k)} is sinking into the soft ground. Keep a steady speed or back straight out in your ruts; spinning the ${tracked ? 'tracks' : 'wheels'} only digs it in.`, 'warn'); }
      else if (sink > 0.7 && u.mudWarn === 1) { u.mudWarn = 2; HC.Game.toast(`Sinking deep: back out now or the ${name(k)} will be stuck.`, 'bad'); }
      else if (sink < 0.2) u.mudWarn = 0;
    }
    if (sink >= 1) {
      u.stuck = true; u.v = 0; u.moving = false; u.mudWarn = 0;
      HC.Game.toast(`The ${name(k)} sank in to the frame and is stuck. Pull it out with another truck or machine (back up close and press R), winch it with the service truck (E), or press E in it to call a wrecker.`, 'bad');
    }
  }
  const name = (k) => HC.EQUIP[HC.baseOf(k)].short.toLowerCase();

  // ---------- each frame: hours on the meter, wear, breakdowns and bogging down ----------
  const baseUpdate = U.update;
  U.update = function (u, dt, S, active) {
    if (u.broken || u.stuck) { // it sits where it is until it's fixed or pulled out
      u.v = 0; u.vx = 0; u.vy = 0; u.moving = false; u.working = false;
      const thr = active ? (HC.input.keys.has('w') ? 1 : 0) - (HC.input.keys.has('s') ? 1 : 0) : 0;
      if (u.stuck) { u.sink = 1; u.slip = thr * (HC.EQUIP[u.kind].speed || 60) * 0.7; if (thr) mudSpray(u, thr, dt, 1); } // wheels and tracks spinning in place, throwing mud
      return;
    }
    baseUpdate.apply(this, arguments);
    const k = u.kind;
    mud(u, dt, S, active);
    if (u.stuck) return;
    if (!engine(k) || u.hidden || u.on || u.boarded || !(u.moving || u.working)) return;
    C().svc = C().svc || {}; C().svc[k] = svc(k) + dt;
    const due = svc(k) > HC.SERVICE_EVERY, cond = C().cond[k] ?? 100;
    if (due) U.wear(u, (HC.EQUIP[k].wear || 0.02) * dt); // dirty oil and dry pins: wear doubles
    if (active && due) HC.Game.hintOnce(`The ${name(k)} is due for an oil change and grease. Service it at your yard (phone > My equipment) or with the service truck.`);
    // breakdowns: worn-out or long overdue machines can quit mid-job
    const p = (cond < 35 ? (35 - cond) / 35 * 0.004 : 0) + (due ? 0.0008 * Math.min(3, svc(k) / HC.SERVICE_EVERY) : 0);
    if (p && Math.random() < p * dt) {
      u.broken = true; u.v = 0; HC.Audio.crash && HC.Audio.crash();
      HC.Game.toast(`The ${name(k)} broke down${cond < 35 ? ' (badly worn)' : ' (overdue for service)'}. Bring the service truck, or climb in and press E to call a mechanic.`, 'bad');
      return;
    }
  };

  // ---------- E: mechanic or wrecker from inside a broken or stuck machine; the service truck's work on whatever it's parked beside ----------
  function nearest(u, S, d, test) {
    let best = null, bd = d;
    for (const k in S.units) { const o = S.units[k]; if (o === u || o.hidden || o.boarded || !test(o)) continue; const dd = HC.dist(o.x, o.y, u.x, u.y) - (o.r || 12); if (dd < bd) { bd = dd; best = o; } }
    return best;
  }
  const baseInteract = U.interact;
  U.interact = function (u, S) {
    if (u && u.broken) {
      const cost = 260 + Math.round(repairCost(u.kind) * 0.3);
      HC.company.money -= cost; if (S.job) S.costs.damage += cost; S.time += 60; if (S.stage === 'onsite') S.workMins += 60;
      u.broken = false; C().cond[u.kind] = Math.max(C().cond[u.kind] ?? 0, 40); doService(u.kind);
      return HC.Game.toast(`A mobile mechanic came out: ${HC.money(cost)} and an hour. The ${name(u.kind)} runs again (serviced, patched up to 40%). The service truck does this for a lot less.`, 'warn');
    }
    if (u && u.stuck) {
      const cost = 280; HC.company.money -= cost; if (S.job) S.costs.damage += cost; S.time += 45; if (S.stage === 'onsite') S.workMins += 45;
      u.stuck = false; u.sink = 0; u.x += Math.cos(u.a + Math.PI) * 14; u.y += Math.sin(u.a + Math.PI) * 14;
      return HC.Game.toast(`A wrecker winched the ${name(u.kind)} out: ${HC.money(cost)} and 45 minutes.`, 'warn');
    }
    if (u && HC.EQUIP[HC.baseOf(u.kind)] && HC.EQUIP[HC.baseOf(u.kind)].service && Math.abs(u.v || 0) < 4) {
      const o = nearest(u, S, 46, (q) => engine(q.kind) || q.stuck);
      if (o) {
        if (o.stuck) { o.stuck = false; o.sink = 0.3; o.x += (u.x - o.x) * 0.15; o.y += (u.y - o.y) * 0.15; S.time += 15; HC.Audio.pick(); return HC.Game.toast(`Winched the ${name(o.kind)} out of the mud.`, 'good'); }
        const parts = o.broken ? 90 : 0, svcCost = HC.serviceDue(o.kind) || svc(o.kind) > HC.SERVICE_EVERY * 0.5 ? HC.serviceCost(o.kind) : 0, rep = repairCost(o.kind);
        if (!parts && !svcCost && !rep) return HC.Game.toast(`The ${name(o.kind)} is in good shape: serviced and no wear to fix.`);
        const cost = parts + svcCost + rep;
        if (HC.company.money < cost) return HC.Game.toast(`That's ${HC.money(cost)} of work. Not enough money.`, 'warn');
        HC.company.money -= cost; if (S.job) S.costs.damage += cost;
        o.broken = false; if (svcCost) doService(o.kind); C().cond[o.kind] = 100;
        const mins = (parts ? 20 : 0) + (svcCost ? 15 : 0) + Math.ceil(rep / 60) * 5; S.time += mins; if (S.stage === 'onsite') S.workMins += mins;
        HC.Audio.cash();
        return HC.Game.toast(`Service truck: ${[parts ? 'fixed the breakdown' : '', svcCost ? 'oil and grease' : '', rep ? 'repaired the wear' : ''].filter(Boolean).join(', ')} on the ${name(o.kind)} for ${HC.money(cost)} (${mins} min).`, 'good');
      }
    }
    return baseInteract.apply(this, arguments);
  };
  const baseHint = U.hint;
  U.hint = function (u, S) {
    if (u && u.broken) return `Broken down. E: call a mobile mechanic (about ${HC.money(260 + Math.round(repairCost(u.kind) * 0.3))}, 1 hour), or bring the service truck alongside.`;
    if (u && !u.stuck && u.sink > 0.15 && !u.on) { const pc = Math.round(u.sink * 100), bar = '█'.repeat(Math.round(u.sink * 10)) + '░'.repeat(10 - Math.round(u.sink * 10));
      return `Sinking ${bar} ${pc}%: ${u.sink > 0.6 ? 'it is starting to slip. Ease off and back straight out in your ruts.' : 'keep a steady speed, or back out the way you came.'}`; }
    if (u && u.stuck) return 'Stuck in the mud. E: call a wrecker ($280, 45 min), or have another truck or machine back up close and press R to pull it out.';
    if (u && HC.EQUIP[HC.baseOf(u.kind)] && HC.EQUIP[HC.baseOf(u.kind)].service) {
      const o = nearest(u, S, 46, (q) => engine(q.kind) || q.stuck);
      if (o) return o.stuck ? `E: winch the ${name(o.kind)} out of the mud` : o.broken ? `E: fix the ${name(o.kind)}'s breakdown on the spot` : (HC.serviceDue(o.kind) || repairCost(o.kind)) ? `E: service and repair the ${name(o.kind)} (${HC.money(HC.serviceCost(o.kind) * (HC.serviceDue(o.kind) ? 1 : 0) + repairCost(o.kind))})` : `The ${name(o.kind)} is in good shape.`;
    }
    return baseHint.apply(this, arguments);
  };
  // R in any truck or machine backed up close to a stuck one: chain up and pull it out
  const baseHitch = U.hitchToggle;
  U.hitchToggle = function (u, S) {
    if (u && !u.stuck) {
      const o = nearest(u, S, 40, (q) => q.stuck);
      if (o) { o.stuck = false; o.sink = 0.3; o.x += (u.x - o.x) * 0.2; o.y += (u.y - o.y) * 0.2; S.time += 10; HC.Audio.pick(); return HC.Game.toast(`Chained up and pulled the ${name(o.kind)} out of the mud.`, 'good'); }
    }
    return baseHitch.apply(this, arguments);
  };
  // the service truck pulls bumper-pull trailers only
  const hitch2 = U.hitchToggle;
  U.hitchToggle = function (u, S) {
    if (u && HC.EQUIP[HC.baseOf(u.kind)] && HC.EQUIP[HC.baseOf(u.kind)].service && !S.trailers.some((t) => t.hitch === u.kind)) {
      const t = S.trailers.find((q) => !q.hitch && !U.isBed(q) && HC.dist(U.coupler(q).x, U.coupler(q).y, u.x - Math.cos(u.a) * 40, u.y - Math.sin(u.a) * 40) < 34);
      if (t && HC.TRAILERS[t.kind] && (HC.TRAILERS[t.kind].gooseneck || HC.TRAILERS[t.kind].heavy)) return HC.Game.toast('The service truck pulls bumper-pull trailers only (no goosenecks or the lowboy).', 'warn');
    }
    return hitch2.apply(this, arguments);
  };
})();

// light-duty trucks (the show truck) pull light bumper-pull trailers only
(() => {
  const U = HC.Units, base = U.hitchToggle;
  U.hitchToggle = function (u, S) {
    const sp = u && HC.EQUIP[u.kind];
    if (sp && sp.lightTow && !S.trailers.some((t) => t.hitch === u.kind)) {
      const t = S.trailers.find((q) => !q.hitch && !U.isBed(q) && HC.dist(U.coupler(q).x, U.coupler(q).y, u.x - Math.cos(u.a) * (sp.hitchOff || 34), u.y - Math.sin(u.a) * (sp.hitchOff || 34)) < 34);
      const T2 = t && HC.TRAILERS[t.kind];
      if (T2 && (T2.gooseneck || T2.heavy || (T2.len || 0) > 50 || (T2.cap || 0) > 14 || HC.trailerKindOf(t.id) === 'equip')) return HC.Game.toast('The show truck only pulls light trailers: the dump trailer, chippers or the log splitter.', 'warn');
    }
    return base.apply(this, arguments);
  };
})();
