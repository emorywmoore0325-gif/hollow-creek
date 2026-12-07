// Hollow Creek: the yard shop. Pull a truck (or a machine) into the equipment shed at one of your yards, stop, and press
// E to customize that one vehicle: lift kits (front and rear set separately), tyres up to 40" mud-terrains, engine work,
// hitches (a receiver for bumper-pull trailers and an under-bed gooseneck ball: pickups don't come with either), an
// auxiliary fuel tank, and for the grinder and mulcher heads, carbide teeth and a heavy rotor. Every part changes how
// that vehicle drives, pulls, burns fuel and handles mud, and the lift and tyres show on the truck.
// The old company-wide Upgrades tab is gone: what was spent on it is refunded.
'use strict';
(() => {
  const U = HC.Units, C = () => HC.company;
  // pickups leave the dealer bare: no receiver, no gooseneck ball (the heavy trucks keep their factory pintle hitches)
  const PICKUPS = ['truck', 'truck2', 'dually', 'squat'];
  const base = (k) => HC.baseOf(k);
  const isPickup = (k) => PICKUPS.includes(base(k));
  const isTruck = (k) => { const e = HC.EQUIP[k]; return !!e && e.move === 'car' && !e.hidden; };
  // can this model take a gooseneck at all (read from the factory numbers: apply() rewrites e.gooseneck)
  const canGn = (k) => { const e = HC.EQUIP[k] || HC.EQUIP[base(k)]; return !!e && !!(e._fac ? e._fac.gooseneck : e.gooseneck); };
  const STOCK_IN = { truck: 32, truck2: 32, dually: 32, squat: 35 }; // factory tyre diameter (in): the show truck already rolls on 35s

  // ---------- the parts list ----------
  const LIFT = [0, 2, 4, 6]; // inches
  const LIFT_PRICE = { f: [0, 240, 1050, 2100], r: [0, 180, 900, 1850] }; // a 2" front leveling kit up to 6" lifts; the rear is blocks and add-a-leafs
  const TIRES = {
    stock: { name: 'Factory highway tyres', d: 0, price: 0, grip: 1, mud: 1, slip: 0 },
    at: { name: 'All-terrain', d: 33, price: 1250, grip: 1.07, mud: 0.92, slip: 0.04 },
    mt35: { name: 'Mud-terrain 35"', d: 35, price: 1800, grip: 1.14, mud: 0.8, slip: 0.08, lift: 2 },
    mt37: { name: 'Mud-terrain 37"', d: 37, price: 2400, grip: 1.17, mud: 0.74, slip: 0.1, lift: 4 },
    mt40: { name: 'Mud-terrain 40"', d: 40, price: 3500, grip: 1.2, mud: 0.68, slip: 0.12, lift: 6 },
    drive: { name: 'Off-road drive tyres', d: 0, price: 2600, grip: 1.08, mud: 0.88, slip: 0.05, heavy: true }, // the heavy trucks: lug-tread drive tyres
  };
  const ENGINE = {
    light: [{ name: 'Stock', price: 0 }, { name: 'Cold-air intake + tune', price: 650 }, { name: 'Bigger turbo + tune', price: 2900 }, { name: 'Built engine', price: 7600 }],
    heavy: [{ name: 'Stock', price: 0 }, { name: 'ECM power tune', price: 1300 }, { name: 'Turbo + injectors', price: 5200 }],
  };
  const ENG = { power: [1, 1.08, 1.2, 1.34], speed: [1, 1.03, 1.07, 1.11], fuel: [1, 0.98, 1.06, 1.17] };
  const PRICES = { recv: 380, gn: 1150, tank: 900, teeth: 650, rotor: 1400 };

  const get = (k) => { const c = C(); c.vmods = c.vmods || {}; return c.vmods[k] || (c.vmods[k] = { lf: 0, lr: 0, tire: 'stock', eng: 0, recv: false, gn: false, tank: false, teeth: false, rotor: false }); };
  const peek = (k) => (C().vmods && C().vmods[k]) || null;
  const diam = (k, m) => (TIRES[m.tire] && TIRES[m.tire].d) || STOCK_IN[base(k)] || 0;
  const tireScale = (k, m) => { const s = STOCK_IN[base(k)]; return s && TIRES[m.tire] && TIRES[m.tire].d ? TIRES[m.tire].d / s : 1; };

  // ---------- what the parts do: written straight onto that vehicle's own spec, from its factory numbers ----------
  function apply(k) {
    const e = HC.EQUIP[k]; if (!e || !(isTruck(k) || ['grinder', 'mulcher', 'fmulcher'].includes(base(k)))) return;
    const o = e._fac || (e._fac = { speed: e.speed, power: e.power || 1, fuelUse: e.fuelUse, fuelCap: e.fuelCap, tows: !!e.tows, gooseneck: !!e.gooseneck });
    const m = peek(k) || { lf: 0, lr: 0, tire: 'stock', eng: 0 }, t = TIRES[m.tire] || TIRES.stock, eng = m.eng || 0;
    const d = diam(k, m), sd = STOCK_IN[base(k)] || d || 1, big = d && sd ? d / sd : 1, avgLift = ((m.lf || 0) + (m.lr || 0)) / 2;
    e.speed = o.speed * ENG.speed[eng] * (t.d > 33 ? 1 - (t.d - 33) * 0.006 : 1); // big mud tyres hum and drag on the road
    e.power = o.power * ENG.power[eng] * Math.pow(1 / big, 0.6); // taller tyres without a regear: less pull
    e.fuelUse = o.fuelUse * ENG.fuel[eng] * Math.pow(big, 0.9) * (1 + avgLift * 0.012);
    e.fuelCap = o.fuelCap * (m.tank ? 1.5 : 1);
    if (isPickup(k)) { e.tows = !!(m.recv || m.gn); e.gooseneck = o.gooseneck && !!m.gn; }
    else { e.tows = o.tows; e.gooseneck = o.gooseneck; }
  }
  function applyAll() { const S = HC.session; if (!S) return; for (const k in S.units) apply(k); }

  // traction on dirt and grass, how far it sinks in mud and how long before it slips (realism.js reads these)
  HC.Mods = {
    get, peek, apply, applyAll, isPickup, isTruck, TIRES, LIFT, ENGINE, PRICES,
    offroad(k) { const m = peek(k); return m && TIRES[m.tire] ? TIRES[m.tire].grip : 1; },
    mud(k) {
      const m = peek(k); if (!m) return { press: 1, slip: 0, clear: 0 };
      const t = TIRES[m.tire] || TIRES.stock, d = diam(k, m), sd = STOCK_IN[base(k)] || d;
      return { press: t.mud, slip: t.slip, clear: ((m.lf || 0) + (m.lr || 0)) / 2 * 0.012 + Math.max(0, d - sd) * 0.01 }; // lift and taller tyres: more clearance before it bellies out
    },
    // the stance the renderer shows: front and rear lift (m) and the tyre scale
    visual(k) {
      const m = peek(k); if (!m) return null;
      const s = tireScale(k, m); if (!m.lf && !m.lr && s === 1) return null;
      return { lf: (m.lf || 0) * 0.0254, lr: (m.lr || 0) * 0.0254, s };
    },
    describe(m, k) {
      if (!m) return '';
      const p = [];
      if (m.lf || m.lr) p.push(m.lf === m.lr ? `${m.lf}" lift` : `${m.lf}" front / ${m.lr}" rear lift`);
      if (m.tire && m.tire !== 'stock') p.push(TIRES[m.tire].name.toLowerCase());
      if (m.eng) p.push(((k && !isPickup(k) ? ENGINE.heavy : ENGINE.light)[m.eng] || {}).name);
      if (m.recv) p.push('receiver hitch'); if (m.gn) p.push('gooseneck ball'); if (m.tank) p.push('aux fuel tank');
      return p.join(', ');
    },
    // a used truck sometimes comes with the last owner's parts on it
    randomUsed(k) {
      if (!isTruck(k)) return null;
      const m = { lf: 0, lr: 0, tire: 'stock', eng: 0, recv: false, gn: false, tank: false };
      if (isPickup(k)) {
        m.recv = Math.random() < 0.55; m.gn = canGn(k) && Math.random() < 0.3;
        if (Math.random() < 0.25) { m.lf = HC.pick([2, 4]); m.lr = Math.random() < 0.5 ? m.lf : Math.max(0, m.lf - 2); }
        if (Math.random() < 0.3) m.tire = m.lf + m.lr >= 4 ? HC.pick(['at', 'mt35']) : 'at';
        if (Math.random() < 0.2) m.eng = 1;
      } else {
        if (Math.random() < 0.2) m.tire = 'drive';
        if (Math.random() < 0.15) m.eng = 1;
      }
      if (Math.random() < 0.12) m.tank = true;
      return HC.Mods.describe(m, k) ? m : null;
    },
    // what a set of parts cost new
    value(m, k) {
      if (!m) return 0;
      const pick = isPickup(k), E = pick ? ENGINE.light : ENGINE.heavy, t = TIRES[m.tire];
      return (pick ? LIFT_PRICE.f[LIFT.indexOf(m.lf || 0)] + LIFT_PRICE.r[LIFT.indexOf(m.lr || 0)] : 0) + (t ? t.price : 0) + ((E[m.eng] || {}).price || 0)
        + (m.recv ? PRICES.recv : 0) + (m.gn ? PRICES.gn : 0) + (m.tank ? PRICES.tank : 0);
    },
    set(k, m) { if (!m) return; C().vmods = C().vmods || {}; C().vmods[k] = Object.assign(get(k), m); apply(k); },
  };

  // ---------- the old upgrades: refunded once, and gone ----------
  function migrate() {
    const c = C(); if (!c || c.vmodsInit) return;
    c.vmodsInit = 1;
    const isNew = (c.day || 1) <= 1 && !c.jobsDone && !c.savedAt;
    let refund = 0;
    for (const id in c.upgrades || {}) { const u = HC.UPGRADES[id]; if (u) for (let i = 0; i < c.upgrades[id]; i++) refund += u.prices[i] || 0; }
    c.upgrades = {};
    if (refund) { c.money += refund; c.vmodsRefund = refund; }
    if (!isNew) for (const k in c.owned) if (c.owned[k] && HC.EQUIP[k] && isPickup(k)) { const m = get(k); m.recv = true; if (canGn(k)) m.gn = true; } // the trucks you already have keep the hitches they've been using
  }
  const baseLoad = HC.Save.load;
  HC.Save.load = function () { const r = baseLoad.apply(this, arguments); if (r) migrate(); return r; };

  // keep every vehicle's numbers current (purchases, clones, loads, co-op)
  const baseUpdate = HC.Game.update;
  let acc = 0;
  HC.Game.update = function (dt) {
    const r = baseUpdate.apply(this, arguments);
    acc += dt || 0;
    if (acc > 1 && HC.session && !HC.session.preview) {
      acc = 0; migrate(); applyAll();
      const c = C();
      if (c.vmodsRefund) { HC.Game.toast(`The company-wide upgrades are gone: every truck and machine is customized on its own now, in the shed at any of your yards. ${HC.money(c.vmodsRefund)} refunded.`, 'good'); delete c.vmodsRefund; }
      const t = HC.session.units[HC.session.active];
      if (t && isPickup(t.kind) && !t.hidden) { const m = peek(t.kind); if (!m || (!m.recv && !m.gn)) HC.Game.hintOnce('Pickups come from the dealer with no hitch. Stop at the repair shop bay door (or in the equipment shed) at your yard and press E to add a receiver hitch or a gooseneck ball.'); }
    }
    return r;
  };
  // a sold truck takes its parts with it: the next one bought under that number starts out stock
  const baseSell = HC.Game.sellUnit;
  HC.Game.sellUnit = function (k) {
    const r = baseSell.apply(this, arguments);
    if (r && C().vmods && C().vmods[k]) { delete C().vmods[k]; apply(k); HC.Save.save(); }
    return r;
  };
  // the grinder's carbide teeth and the mulcher's heavy rotor work on the machine they're fitted to
  const baseMult = HC.Co.mult;
  HC.Co.mult = function (stat) {
    let m = baseMult.apply(this, arguments);
    const S = HC.session, u = S && S.units[S.active], mm = u && peek(u.kind);
    if (stat === 'grind' && mm && mm.teeth) m *= 1.3;
    if (stat === 'mulch' && mm && mm.rotor) m *= 1.3;
    return m;
  };

  // ---------- towing: a bumper-pull trailer needs the receiver; a gooseneck needs the ball in the bed ----------
  const baseHitch = U.hitchToggle;
  U.hitchToggle = function (u, S) {
    if (u && isPickup(u.kind) && !S.trailers.some((t) => t.hitch === u.kind && !U.isBed(t))) {
      const m = peek(u.kind) || {}, name = HC.EQUIP[base(u.kind)].short.toLowerCase();
      if (!m.recv && !m.gn) return HC.Game.toast(`The ${name} has no hitch. Stop at the repair shop door at your yard and press E to put on a receiver hitch (${HC.money(PRICES.recv)}) or a gooseneck ball.`, 'warn');
      // which trailer is it backing up to?
      const near = S.trailers.filter((t) => !t.hitch && !U.isBed(t)).map((t) => { const h = U.hitchPt(u, t), c = U.coupler(t); return { t, d: HC.dist(c.x, c.y, h.x, h.y) }; }).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < 34) {
        const gn = HC.TRAILERS[near.t.kind] && HC.TRAILERS[near.t.kind].gooseneck;
        if (gn && !m.gn) return HC.Game.toast(`That's a gooseneck: the ${name} needs a gooseneck ball in the bed (repair shop, ${HC.money(PRICES.gn)}).`, 'warn');
        if (!gn && !m.recv) return HC.Game.toast(`That's a bumper-pull trailer: the ${name} needs a receiver hitch (repair shop, ${HC.money(PRICES.recv)}).`, 'warn');
      }
    }
    return baseHitch.apply(this, arguments);
  };

  // ---------- the shed: stop inside it at one of your yards and press E ----------
  function inShop(u, S) {
    if (!u || !HC.EQUIP[u.kind] || !(isTruck(u.kind) || ['grinder', 'mulcher', 'fmulcher'].includes(base(u.kind))) || Math.abs(u.v || 0) > 3 || u.on) return null;
    const sh = (HC.world.sheds || []).find((s) => HC.inRect(u.x, u.y, { x: s.x - 6, y: s.y - 6, w: s.w + 12, h: s.h + 24 }));
    if (!sh) return null;
    const yd = HC.World.yardAt(u.x, u.y, true); // only at a yard you own
    return yd ? sh : null;
  }
  HC.Mods.inShop = inShop;
  const baseInteract = U.interact;
  U.interact = function (u, S) {
    if (inShop(u, S)) {
      if (HC.Net && HC.Net.role === 'guest') return HC.Game.toast('Only the company owner can buy parts for the trucks.');
      if (Math.abs(u.v || 0) < 1 && HC.Shop && HC.Shop.enterShop(u.kind)) { u.v = 0; return; } // climb out inside the shop bay
      return openShop(u.kind);
    }
    return baseInteract.apply(this, arguments);
  };
  const baseHint = U.hint;
  U.hint = function (u, S) {
    if (inShop(u, S)) return `In the yard shop. E: climb out and work on the ${HC.EQUIP[u.kind].short.toLowerCase()} (lift, tyres, engine, hitches, repairs).`;
    return baseHint.apply(this, arguments);
  };

  // ---------- the shop screen ----------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function rows(k) {
    const m = get(k), money = C().money, out = [], pick = isPickup(k), heavy = isTruck(k) && !pick, b = base(k);
    const opt = (group, id, label, price, on, note, disabled) => ({ group, id, label, price, on, note, disabled });
    if (pick) {
      for (const end of ['f', 'r']) for (let i = 0; i < LIFT.length; i++) {
        const cur = end === 'f' ? m.lf : m.lr, price = Math.max(0, LIFT_PRICE[end][i] - LIFT_PRICE[end][LIFT.indexOf(cur)] * 0.5); // the old kit trades in at half
        out.push(opt(end === 'f' ? 'Front lift' : 'Rear lift', `${end}:${LIFT[i]}`, LIFT[i] ? `${LIFT[i]}"` : 'Factory height', LIFT[i] === cur ? 0 : Math.round(price), LIFT[i] === cur, '', false));
      }
      for (const id of ['stock', 'at', 'mt35', 'mt37', 'mt40']) {
        const t = TIRES[id], need = t.lift || 0, have = Math.min(m.lf, m.lr), dual = b === 'dually' ? 1.5 : 1; // the dually runs six
        if (b === 'squat' && id === 'at') continue;
        out.push(opt('Tyres', `t:${id}`, t.d ? `${t.name}${t.d && !t.name.includes('"') ? ` ${t.d}"` : ''}` : t.name, m.tire === id ? 0 : Math.round(t.price * dual), m.tire === id, need ? `needs ${need}" of lift front and rear` : '', have < need));
      }
    } else if (heavy) {
      for (const id of ['stock', 'drive']) out.push(opt('Tyres', `t:${id}`, TIRES[id].name, m.tire === id ? 0 : TIRES[id].price, m.tire === id, '', false));
    }
    if (isTruck(k)) {
      const E = pick ? ENGINE.light : ENGINE.heavy;
      E.forEach((en, i) => out.push(opt('Engine', `e:${i}`, en.name, m.eng === i ? 0 : Math.max(0, en.price - (E[m.eng] ? E[m.eng].price * 0.4 : 0)), m.eng === i, '', false)));
      if (pick) {
        out.push(opt('Hitches', 'recv', 'Receiver hitch + 2-5/16" ball (bumper-pull trailers)', m.recv ? 0 : PRICES.recv, m.recv, '', false));
        if (canGn(k)) out.push(opt('Hitches', 'gn', 'Under-bed gooseneck ball (gooseneck trailers)', m.gn ? 0 : PRICES.gn, m.gn, '', false));
      }
      out.push(opt('Fuel', 'tank', 'Auxiliary fuel tank (+50% range)', m.tank ? 0 : PRICES.tank, m.tank, '', false));
    }
    if (b === 'grinder') out.push(opt('Cutter', 'teeth', 'Carbide grinder teeth (30% faster)', m.teeth ? 0 : PRICES.teeth, m.teeth, '', false));
    if (b === 'mulcher' || b === 'fmulcher') out.push(opt('Rotor', 'rotor', 'Heavy mulcher rotor (30% faster)', m.rotor ? 0 : PRICES.rotor, m.rotor, '', false));
    return out.map((r) => Object.assign(r, { afford: money >= r.price }));
  }
  function stats(k) {
    apply(k); const e = HC.EQUIP[k], o = e._fac || e, m = get(k);
    const pct = (a, b2) => { const v = Math.round((a / b2 - 1) * 100); return v ? `${v > 0 ? '+' : ''}${v}%` : 'stock'; };
    const mud = HC.Mods.mud(k);
    return `<div class="vm-stats"><span>Top speed <b>${pct(e.speed, o.speed)}</b></span><span>Pulling power <b>${pct(e.power || 1, o.power || 1)}</b></span><span>Fuel burn <b>${pct(e.fuelUse, o.fuelUse)}</b></span><span>Fuel tank <b>${pct(e.fuelCap, o.fuelCap)}</b></span><span>Off-road grip <b>${pct(HC.Mods.offroad(k), 1)}</b></span><span>Mud <b>${mud.press < 1 ? `sinks ${Math.round((1 - mud.press) * 100)}% less` : 'stock'}</b></span><span>Hitch <b>${isPickup(k) ? [m.recv ? 'receiver' : '', m.gn ? 'gooseneck' : ''].filter(Boolean).join(' + ') || 'none' : 'factory'}</b></span></div>`;
  }
  function openShop(k) {
    const S = HC.session; if (!S) return;
    if (!(HC.Net && HC.Net.role)) S.paused = true;
    const e = HC.EQUIP[k], list = rows(k), groups = [...new Set(list.map((r) => r.group))];
    const html = `<div class="hub vm-shop"><header class="hub-head"><div class="hub-brand"><h2>Yard shop <span>${esc(e.name)}</span></h2><p>Parts are fitted while you wait. Bank ${HC.money(C().money)}</p></div></header>
      <main class="hub-body">${stats(k)}${groups.map((g) => `<section class="vm-group"><h3>${esc(g)}</h3><div class="vm-opts">${list.filter((r) => r.group === g).map((r) => `<button class="btn vm-opt ${r.on ? 'on' : ''}" data-id="${esc(r.id)}" ${r.on || r.disabled || !r.afford ? 'disabled' : ''}>${esc(r.label)}<span class="small">${r.on ? 'fitted' : r.disabled ? esc(r.note) : HC.money(r.price)}</span></button>`).join('')}</div></section>`).join('')}
      <p class="small">A lift kit raises the truck for bigger tyres and clearance (bigger mud tyres need it). Mud-terrains grip and float in soft ground but burn more fuel and cost a little road speed. Engine work adds power for towing; taller tyres take some back.</p>
      <div class="buy-row"><button class="btn primary" id="vm-close">Done</button></div></main></div>`;
    HC.UI.show(html, 'hub-screen');
    HC.UI.bind('.vm-opt', (el) => { const msg = buy(k, el.dataset.id); if (msg) HC.Game.toast(msg, 'good'); openShop(k); });
    HC.UI.bind('#vm-close', () => { HC.UI.hide(); if (HC.session) HC.session.paused = false; });
  }
  function buy(k, id) {
    const r = rows(k).find((q) => q.id === id); if (!r || r.on || r.disabled) return null;
    if (C().money < r.price) return 'Not enough money.';
    const m = get(k);
    const [kind, v] = id.split(':');
    if (kind === 'f') m.lf = +v; else if (kind === 'r') m.lr = +v;
    else if (kind === 't') m.tire = v;
    else if (kind === 'e') m.eng = +v;
    else m[kind] = true;
    // dropping the lift under what the tyres need: they go back to factory tyres (the shop keeps the old set)
    const need = (TIRES[m.tire] && TIRES[m.tire].lift) || 0;
    const have = Math.min(m.lf, m.lr);
    if (have < need) m.tire = ['mt40', 'mt37', 'mt35'].find((t) => TIRES[t].lift <= have) || (base(k) === 'squat' ? 'stock' : 'at');
    C().money -= r.price; HC.Audio.cash(); apply(k); HC.Save.save();
    return `${r.group === 'Front lift' || r.group === 'Rear lift' ? r.group + ' ' + r.label.toLowerCase() : r.label} fitted to the ${HC.EQUIP[k].short.toLowerCase()} (${HC.money(r.price)}).`;
  }
  HC.Mods.openShop = openShop; HC.Mods.buy = buy; HC.Mods.rows = rows;
})();
