// Hollow Creek — the yard repair shop, walk-in. Pull a truck or machine into the shed at one of your yards and press E:
// you climb out inside a working shop bay with the vehicle sitting between the posts of a two-post lift. Walk to the
// stations to work on it: the lift controls (lift kits, and raise the truck to look underneath), the tyre rack and
// changer, the engine stand and hoist, the welding bench (hitches), the parts shelves (aux tank, cutter teeth, rotor)
// and the service cart (repairs, oil and grease). Each job takes shop time, and the truck changes in front of you.
'use strict';
(() => {
  const I = HC.Interior;
  if (!I) return;
  const C = () => HC.company;
  let kind = null, holder = null, liftY = 0, liftTo = 0, panel = null, liftParts = [], stationOf = {};
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // shop hours for each kind of work (game minutes)
  const HOURS = (id) => {
    const [k, v] = id.split(':');
    if (k === 'f' || k === 'r') return 90;
    if (k === 't') return 45;
    if (k === 'e') return [0, 40, 150, 300][+v] || 60;
    return { recv: 60, gn: 120, tank: 90, teeth: 40, rotor: 75 }[k] || 30;
  };
  const STATIONS = {
    lift: { label: 'Lift controls: lift kits, raise the truck', groups: ['Front lift', 'Rear lift'] },
    tyres: { label: 'Tyre rack and changer: tyres', groups: ['Tyres'] },
    engine: { label: 'Engine stand: engine work', groups: ['Engine'] },
    weld: { label: 'Welding bench: hitches', groups: ['Hitches'] },
    parts: { label: 'Parts shelves: fuel tank, cutter teeth, rotor', groups: ['Fuel', 'Cutter', 'Rotor'] },
    service: { label: 'Service cart: repairs, oil and grease', groups: [] },
  };

  // ---------- the vehicle on the lift ----------
  function buildVehicle(scene) {
    if (holder) { scene.remove(holder); holder = null; }
    const R = HC.Render._dbg;
    const o = R.unit(kind);
    if (!o) return;
    if (o.userData.driver) o.userData.driver.visible = false;
    const st = R.stance ? R.stance(o, kind) : { lift: 0, pitch: 0 };
    o.position.y += st.lift; o.rotation.z += st.pitch;
    o.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    holder = new THREE.Group();
    holder.add(o);
    holder.scale.setScalar(3); // the town's models are built at a third of a metre per unit
    holder.rotation.y = Math.PI / 2; // nose to the back wall: it drove in through the overhead door
    holder.position.set(0, liftY, -0.8);
    scene.add(holder);
  }
  function footprint() {
    const e = HC.EQUIP[kind] || {}, b = HC.EQUIP[HC.baseOf(kind)] || {}, ext = e.ext || b.ext;
    const front = ext ? ext[0] : (e.r || 16) / (32 / 3) * 1.1, back = ext ? ext[1] : front;
    const half = Math.max(0.9, Math.min(1.5, ((e.r || 16) / (32 / 3)) * 0.55));
    return { front, back, half };
  }

  I.LAYOUTS.shopbay = (g, A) => {
    const { box, cyl, spot, wall, M, H } = A;
    kind = A.where.kind; holder = null;
    liftY = 0; liftTo = 0; liftParts = []; stationOf = {};
    const W = 16, D = 15, fp = footprint();
    // sealed concrete, saw-cut joints, a floor drain, yellow bay lines
    { const m = new THREE.Mesh(new THREE.PlaneGeometry(W, D), M('#9a978f', { roughness: 0.92 })); m.rotation.x = -Math.PI / 2; m.receiveShadow = true; g.add(m); }
    for (let x = -W / 2 + 4; x < W / 2; x += 4) box(g, 0.02, 0.003, D, x, 0.001, 0, M('#7d7a73'), false);
    for (let z = -D / 2 + 3.75; z < D / 2; z += 3.75) box(g, W, 0.003, 0.02, 0, 0.001, z, M('#7d7a73'), false);
    box(g, 0.6, 0.004, 0.25, 0.9, 0.002, 2.4, M('#3a3b3d', { metalness: 0.5 }), false); // floor drain grate
    for (const sx of [-1, 1]) box(g, 0.1, 0.004, 11.5, sx * 2.6, 0.002, -0.8, M('#e8c22a'), false);
    { const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.7), M('#4a3f30', { roughness: 1, transparent: true, opacity: 0.35 })); m.rotation.x = -Math.PI / 2; m.position.set(0.3, 0.004, -2.2); g.add(m); } // an old oil stain under the engine
    // steel walls on wainscot, with an overhead door in the front wall
    const steel = M('#c9ccc8', { roughness: 0.6, metalness: 0.25 });
    wall(g, -W / 2, -D / 2, W / 2, -D / 2, steel);
    wall(g, -W / 2, D / 2, W / 2, D / 2, steel, [{ at: W / 2, w: 4.6 }]);
    wall(g, -W / 2, -D / 2, -W / 2, D / 2, steel);
    wall(g, W / 2, -D / 2, W / 2, D / 2, steel);
    for (const x of [-W / 2 + 0.1, -2.6, 2.6, W / 2 - 0.1]) box(g, 0.22, H, 0.22, x, 0, -D / 2 + 0.15, M('#5a6168', { metalness: 0.5 }), false); // wall columns
    for (const s2 of [-1, 1]) box(g, 0.18, H, 0.3, s2 * 2.42, 0, D / 2, M('#e8c22a'), false); // the door jambs, safety yellow
    for (let i = 0; i < 4; i++) box(g, 4.6, 0.08, 0.06, 0, H - 0.16 - i * 0.1, D / 2 - 0.05, M('#dfe2e0'), false); // the rolled-up door's panels in the header
    // long fluorescent fixtures (seen from above as bright strips)
    for (const x of [-4.5, 0, 4.5]) box(g, 0.25, 0.06, 6, x, H - 0.1, -1, new THREE.MeshBasicMaterial({ color: '#f4f6ee' }), false);

    // the two-post lift: posts with power-unit, carriages and swing arms that ride up with the truck
    const postX = fp.half + 0.85, cz = -0.8;
    for (const s2 of [-1, 1]) {
      box(g, 0.32, 3.6, 0.42, s2 * postX, 0, cz, M('#2f5a8a', { metalness: 0.4, roughness: 0.5 }));
      box(g, 0.5, 0.02, 0.6, s2 * postX, 0, cz, M('#4a4b4d', { metalness: 0.5 }), false);
      const car = new THREE.Group(); car.position.set(s2 * postX, 0, cz);
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.5), M('#e8c22a')); c1.position.y = 0.45; car.add(c1);
      for (const dz of [-1, 1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(fp.half * 0.95, 0.1, 0.14), M('#3a3b3d', { metalness: 0.5 })); arm.position.set(-s2 * fp.half * 0.48, 0.22, dz * 0.95); arm.rotation.y = dz * s2 * 0.35; car.add(arm);
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 12), M('#1c1d1f')); pad.position.set(-s2 * fp.half * 0.9, 0.3, dz * 1.15); car.add(pad); }
      g.add(car); liftParts.push(car);
    }
    box(g, 2 * postX, 0.12, 0.3, 0, 3.55, cz, M('#2f5a8a', { metalness: 0.4 }), false); // overhead crossbar
    box(g, 0.32, 0.5, 0.3, -postX - 0.32, 1.1, cz, M('#2a2b2d', { metalness: 0.3 }), false); // power unit
    cyl(g, 0.11, 0.42, -postX - 0.32, 1.6, cz, M('#c42a24'), false); // hydraulic reservoir
    box(g, 0.12, 0.2, 0.08, -postX - 0.12, 1.2, cz + 0.32, M('#1c1d1f'), false); // up/down buttons
    // a solid box around the truck so you walk around it
    A.solids.push({ x0: -fp.half - 0.1, x1: fp.half + 0.1, z0: cz - fp.front - 0.2, z1: cz + fp.back + 0.2 });

    // west wall: tyre rack with a stack of tyres, a tyre changer and a wheel balancer
    { const rack = M('#d0632a', { metalness: 0.4, roughness: 0.5 }); // an open steel rack: orange uprights, three tiers of bars
      for (const z of [-5.0, -3.2, -1.4]) for (const x of [-W / 2 + 0.15, -W / 2 + 0.85]) box(g, 0.07, 2.2, 0.07, x, 0, z, rack, false);
      for (let r = 0; r < 3; r++) for (const x of [-W / 2 + 0.15, -W / 2 + 0.85]) box(g, 0.06, 0.08, 3.6, x, 0.08 + r * 0.7, -3.2, rack, false);
      A.solids.push({ x0: -W / 2, x1: -W / 2 + 0.95, z0: -5.05, z1: -1.35 }); }
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.13, 8, 18), M('#1c1d1f', { roughness: 0.95 })); t.position.set(-W / 2 + 0.5, 0.5 + r * 0.7, -4.6 + i * 0.9); t.rotation.y = Math.PI / 2; t.castShadow = true; g.add(t); }
    box(g, 0.8, 0.95, 0.8, -W / 2 + 1.2, 0, 0.4, M('#c42a24', { metalness: 0.3 })); cyl(g, 0.33, 0.06, -W / 2 + 1.2, 0.95, 0.4, M('#8a8d90', { metalness: 0.7 }), false); box(g, 0.08, 0.9, 0.08, -W / 2 + 0.9, 0.95, 0.1, M('#3a3b3d'), false); // tyre changer
    box(g, 0.7, 1.0, 0.6, -W / 2 + 1.2, 0, 2.0, M('#2f5a8a', { metalness: 0.3 })); cyl(g, 0.06, 0.4, -W / 2 + 1.5, 0.75, 2.0, M('#c9cdd2', { metalness: 0.8 }), false); // balancer
    spot(-W / 2 + 1.9, -1.4, 1.5, STATIONS.tyres.label, 'st:tyres');
    // east wall: engine on a stand, a folding engine hoist, a diagnostic cart
    box(g, 0.9, 0.25, 0.9, W / 2 - 1.5, 0, -3.6, M('#c42a24'), false); box(g, 0.12, 0.7, 0.12, W / 2 - 1.5, 0.25, -3.6, M('#c42a24'), false);
    box(g, 0.75, 0.6, 0.6, W / 2 - 1.5, 0.95, -3.6, M('#3a3e42', { metalness: 0.5, roughness: 0.45 }), false); box(g, 0.5, 0.2, 0.3, W / 2 - 1.5, 1.55, -3.6, M('#5a5d61', { metalness: 0.6 }), false); // the long block with its valve covers
    box(g, 1.6, 0.1, 0.1, W / 2 - 1.6, 0.1, -1.6, M('#c42a24'), false); box(g, 0.12, 1.9, 0.12, W / 2 - 0.8, 0.1, -1.6, M('#c42a24'), false); box(g, 1.4, 0.12, 0.12, W / 2 - 1.4, 2.0, -1.6, M('#c42a24'), false, 0); box(g, 0.03, 0.5, 0.03, W / 2 - 2.05, 1.5, -1.6, M('#8a8d90'), false); // hoist and chain
    box(g, 0.6, 0.9, 0.45, W / 2 - 0.6, 0, 0.6, M('#2a2b2d')); box(g, 0.5, 0.35, 0.05, W / 2 - 0.6, 0.95, 0.5, new THREE.MeshBasicMaterial({ color: '#2a5a3a' }), false); // scan tool cart
    spot(W / 2 - 2.0, -2.6, 1.5, STATIONS.engine.label, 'st:engine');
    // back wall: welding bench with a vise, a receiver hitch and a gooseneck ball on it, welder, pegboard of tools
    box(g, 2.4, 0.9, 0.8, -4.6, 0, -D / 2 + 0.55, M('#4a4f54', { metalness: 0.4 })); box(g, 2.45, 0.06, 0.85, -4.6, 0.9, -D / 2 + 0.55, M('#6a6f74', { metalness: 0.6 }), false);
    box(g, 0.2, 0.2, 0.25, -5.5, 0.96, -D / 2 + 0.55, M('#2f5a8a'), false); // vise
    box(g, 0.9, 0.08, 0.08, -4.5, 0.98, -D / 2 + 0.5, M('#1c1d1f'), false); box(g, 0.08, 0.08, 0.5, -4.1, 0.98, -D / 2 + 0.65, M('#1c1d1f'), false); // a receiver hitch
    cyl(g, 0.07, 0.12, -3.8, 0.96, -D / 2 + 0.5, M('#c9cdd2', { metalness: 0.8 }), false); // gooseneck ball
    box(g, 0.55, 0.75, 0.45, -3.0, 0, -D / 2 + 0.5, M('#2a6a8a', { metalness: 0.3 })); box(g, 1.8, 1.0, 0.03, -4.6, 1.2, -D / 2 + 0.16, M('#b8a678'), false); // welder, pegboard
    for (let i = 0; i < 7; i++) box(g, 0.06, 0.28, 0.03, -5.3 + i * 0.24, 1.5, -D / 2 + 0.19, M(['#c42a24', '#2a2b2d', '#c9cdd2'][i % 3], { metalness: 0.5 }), false);
    spot(-4.6, -D / 2 + 1.5, 1.4, STATIONS.weld.label, 'st:weld');
    // back wall, right: parts shelving with boxes, an aux tank, filters, oil
    box(g, 2.6, 2.2, 0.6, 4.4, 0, -D / 2 + 0.4, M('#6a7076', { metalness: 0.4 }));
    for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) box(g, 0.4, 0.28, 0.4, 3.4 + i * 0.5, 0.1 + r * 0.55, -D / 2 + 0.45, M(['#c9a66b', '#b89058', '#d8bc88'][(r + i) % 3]), false);
    box(g, 1.2, 0.4, 0.5, 4.4, 2.22, -D / 2 + 0.4, M('#3a3b3d', { metalness: 0.5 }), false); // a transfer tank on top
    spot(4.4, -D / 2 + 1.5, 1.4, STATIONS.parts.label, 'st:parts');
    // the lift controls, and the service cart by the door
    spot(-postX - 0.5, cz + 1.0, 1.1, STATIONS.lift.label, 'st:lift');
    box(g, 0.9, 0.85, 0.5, 3.4, 0, 3.4, M('#c42a24', { metalness: 0.3 })); for (let i = 0; i < 4; i++) box(g, 0.8, 0.02, 0.01, 3.4, 0.2 + i * 0.17, 3.66, M('#c9cdd2', { metalness: 0.7 }), false); // rolling tool chest
    cyl(g, 0.28, 0.9, 5.0, 0, 3.6, M('#2a5a3a')); cyl(g, 0.28, 0.9, 5.7, 0, 3.6, M('#1c3a5a')); // drums: used oil and coolant
    box(g, 0.5, 0.5, 0.5, 6.6, 0, 3.0, M('#c42a24')); cyl(g, 0.22, 0.9, 6.6, 0.5, 3.0, M('#c42a24'), false); // compressor
    spot(3.6, 2.6, 1.2, STATIONS.service.label, 'st:service');
    // a shop stool, a broom, a creeper on the floor
    cyl(g, 0.18, 0.6, -3.6, 0, 3.6, M('#2a2b2d')); box(g, 0.45, 0.06, 1.0, 2.4, 0.08, 0.8, M('#c42a24'), false);
    return { camH: 10.5, camB: 6.8, start: [1.4, D / 2 - 1.6], door: [0, D / 2 - 0.6], doorR: 1.6, doorLabel: 'Overhead door: back out to the yard', name: 'Yard repair shop' };
  };

  // ---------- the station panel ----------
  function closePanel() { if (panel) { panel.remove(); panel = null; } I.hold(false); }
  function repairCost(k) { return Math.round((100 - (C().cond[k] ?? 100)) * ((HC.EQUIP[k] && HC.EQUIP[k].repair) || 3)); }
  function addTime(min) { const S = HC.session; if (S) S.time = Math.min(21.5 * 60 - 2, S.time + min); }
  function openPanel(st) {
    closePanel();
    const S = HC.session, def = STATIONS[st], e = HC.EQUIP[kind];
    const rows = HC.Mods.rows(kind).filter((r) => def.groups.includes(r.group));
    let body = '';
    if (st === 'service') {
      const rc = repairCost(kind), due = HC.serviceDue && HC.serviceDue(kind), sc = HC.serviceCost ? HC.serviceCost(kind) : 0, broken = S.units[kind] && S.units[kind].broken;
      body = `<p>Condition <b>${Math.round(C().cond[kind] ?? 100)}%</b>${broken ? ', <b>broken down</b>' : ''}.</p>
        <div class="sb-opts">${rc ? `<button class="btn sb-do" data-do="repair" ${C().money < rc ? 'disabled' : ''}>Bodywork and repairs to 100% <span>${HC.money(rc)} · 2 h</span></button>` : '<span class="chip ok">No repairs needed</span>'}
        ${due || broken ? `<button class="btn sb-do" data-do="svc" ${C().money < sc ? 'disabled' : ''}>Oil, filters and grease <span>${HC.money(sc)} · 45 min</span></button>` : '<span class="chip ok">Service up to date</span>'}</div>`;
    } else if (!rows.length) {
      body = `<p>Nothing on this bench fits the ${esc(e.short.toLowerCase())}.</p>`;
    } else {
      const groups = [...new Set(rows.map((r) => r.group))];
      body = groups.map((gname) => `<h4>${esc(gname)}</h4><div class="sb-opts">${rows.filter((r) => r.group === gname).map((r) => `<button class="btn sb-opt ${r.on ? 'on' : ''}" data-id="${esc(r.id)}" ${r.on || r.disabled || !r.afford ? 'disabled' : ''}>${esc(r.label)}<span>${r.on ? 'fitted' : `${HC.money(r.price)} · ${HC.dur ? HC.dur(HOURS(r.id)) : HOURS(r.id) + ' min'}`}${r.note ? ` · ${esc(r.note)}` : ''}</span></button>`).join('')}</div>`).join('');
    }
    if (st === 'lift') body = `<div class="sb-opts"><button class="btn sb-do" data-do="raise">${liftTo > 0 ? 'Lower the truck' : 'Raise the truck on the lift'}</button></div>` + body;
    panel = document.createElement('div');
    panel.id = 'shop-panel';
    panel.innerHTML = `<header><b>${esc(def.label.split(':')[0])}</b><span>${esc(e.name)} · Bank ${HC.money(C().money)} · ${HC.clock(S.time)}</span></header>${body}<footer><button class="btn primary sb-close">Done (Esc)</button></footer>`;
    document.body.appendChild(panel);
    I.hold(true);
    panel.querySelector('.sb-close').onclick = closePanel;
    panel.querySelectorAll('.sb-opt').forEach((b) => (b.onclick = () => {
      const id = b.dataset.id, msg = HC.Mods.buy(kind, id);
      if (msg) { addTime(HOURS(id)); HC.Game.toast(msg, 'good'); I.say(msg, 3); buildVehicle(I.scene()); }
      openPanel(st);
    }));
    panel.querySelectorAll('.sb-do').forEach((b) => (b.onclick = () => {
      const d = b.dataset.do;
      if (d === 'raise') { liftTo = liftTo > 0 ? 0 : 1.6; closePanel(); I.say(liftTo ? 'The lift whines up. Mind your head under it.' : 'Lowering the truck.'); return; }
      if (d === 'repair' && HC.UI.ACT && HC.UI.ACT['.repair']) { HC.UI.ACT['.repair']({ k: kind }); addTime(120); I.say('Panels straightened, parts replaced. Good as new.'); }
      if (d === 'svc' && HC.UI.ACT && HC.UI.ACT['.svc']) { HC.UI.ACT['.svc']({ k: kind }); addTime(45); I.say('Fresh oil and filters, every zerk greased.'); }
      HC.Save.save(); openPanel(st);
    }));
  }

  // ---------- going in and out ----------
  function enterShop(k) {
    if (!HC.Mods) return false;
    return I.enter({ id: 'shopbay', kind: k }, {
      use(act, say) { if (act.startsWith('st:')) openPanel(act.slice(3)); else say('Nothing to use here.'); },
      closePanel,
      exit() { closePanel(); HC.Save.save(); },
      frame(dt, me, scene) {
        if (!holder && scene) buildVehicle(scene);
        if (Math.abs(liftY - liftTo) > 0.001) {
          liftY += HC.clamp(liftTo - liftY, -dt * 0.45, dt * 0.45); // a real lift takes about 4 s to go up 1.6 m
          if (holder) holder.position.y = liftY;
          for (const c of liftParts) c.position.y = liftY;
          HC.Audio.setLoop && HC.Audio.setLoop('hyd', 0.06, 70, 500, 0.1);
        } else HC.Audio.setLoop && HC.Audio.setLoop('hyd', 0);
      },
    });
  }
  HC.Shop = { enterShop, openPanel, closePanel, STATIONS, kind: () => kind };
})();

// the Repair shop building at the home yard: stop in front of its bay door with any truck or machine and press E
(() => {
  const U = HC.Units, TS = HC.TILE || 32;
  const shopB = () => (HC.world.houses || []).find((h) => h.label === 'Repair shop' && h.yard);
  const fits = (u) => u && HC.EQUIP[u.kind] && !['walk', 'tow'].includes(HC.EQUIP[u.kind].move) && !u.on && !u.boarded && !u.crewOut;
  function atDoor(u) {
    const h = shopB(); if (!h || !fits(u) || Math.abs(u.v || 0) > 3) return null;
    return HC.inRect(u.x, u.y, { x: h.x - TS * 0.5, y: h.y + h.h - 6, w: h.w + TS, h: TS * 2.6 }) ? h : null;
  }
  const i0 = U.interact;
  U.interact = function (u, S) {
    if (atDoor(u) && !(HC.Mods.inShop && HC.Mods.inShop(u, S))) {
      if (HC.Net && HC.Net.role === 'guest') return HC.Game.toast('Only the company owner can work on the trucks.');
      u.v = 0; if (HC.Shop.enterShop(u.kind)) return;
    }
    return i0.apply(this, arguments);
  };
  const h0 = U.hint;
  U.hint = function (u, S) {
    if (atDoor(u)) return `At the repair shop door. E: pull the ${HC.EQUIP[u.kind].short.toLowerCase()} into the bay (parts, tyres, engine, hitches, repairs).`;
    return h0.apply(this, arguments);
  };
  HC.Shop.atDoor = atDoor;
})();
