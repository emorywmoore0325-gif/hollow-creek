// Hollow Creek — the year turns. Seven days to a season: spring mowing and planting, summer storms, fall leaves and firewood,
// winter snow. Snow jobs are plowed with a V-plow on a truck or a snow pusher on a machine, then salted with a tailgate
// spreader filled at the landscape supply.
'use strict';
(() => {
  const TS = HC.TILE, T = HC.T, G = HC.Game, L = HC.Lot, U = HC.Units, C = () => HC.company;
  const SEASONS = ['spring', 'summer', 'fall', 'winter'], NAMES = { spring: 'Spring', summer: 'Summer', fall: 'Fall', winter: 'Winter' };
  HC.SEASON_DAYS = 7;
  HC.season = (day) => SEASONS[Math.floor(((day ?? (C() ? C().day : 1) ?? 1) - 1) / HC.SEASON_DAYS) % 4];
  HC.seasonName = () => NAMES[HC.season()];
  HC.seasonDay = () => (((C() ? C().day : 1) - 1) % HC.SEASON_DAYS) + 1;

  // ---------- weather by season ----------
  HC.WEATHER.push(
    { id: 'snow', name: 'Snow', p: 0, wind: 4, wet: false, snow: 1, dark: 0.18, note: 'Snow on the ground: plowing calls coming in.' },
    { id: 'blizzard', name: 'Heavy snow', p: 0, wind: 12, wet: false, snow: 2, dark: 0.3, note: 'Heavy snow. Every lot in town needs plowing.' },
    { id: 'cold', name: 'Cold & clear', p: 0, wind: 2, wet: false, dark: 0, note: 'Bitter cold, bright sun. Ice on anything not salted.' });
  const TABLE = {
    spring: { sunny: 0.34, overcast: 0.22, windy: 0.12, rain: 0.26, storm: 0.06 },
    summer: { sunny: 0.46, overcast: 0.14, windy: 0.08, rain: 0.14, storm: 0.18 },
    fall: { sunny: 0.36, overcast: 0.24, windy: 0.24, rain: 0.13, storm: 0.03 },
    winter: { cold: 0.28, overcast: 0.2, snow: 0.32, blizzard: 0.14, windy: 0.06 },
  };
  function roll(sea) {
    const tb = TABLE[sea], r = Math.random(); let acc = 0;
    for (const id in tb) { acc += tb[id]; if (r < acc) return Object.assign({}, HC.WEATHER.find((w) => w.id === id)); }
    return Object.assign({}, HC.WEATHER[0]);
  }
  HC.Game.rollWeather = () => roll(HC.season());
  const fits = (w, sea) => w && TABLE[sea][w.id] != null;

  // ---------- firewood is worth more when it's cold ----------
  const FW = { supply: HC.FIREWOOD_SUPPLY, stand: HC.FIREWOOD_STAND && HC.FIREWOOD_STAND.slice() };
  function seasonPrices() {
    const sea = HC.season(), k = sea === 'fall' ? 1.35 : sea === 'winter' ? 1.5 : sea === 'summer' ? 0.85 : 1;
    HC.FIREWOOD_SUPPLY = Math.round(FW.supply * k);
    if (FW.stand) HC.FIREWOOD_STAND = FW.stand.map((v) => Math.round(v * k));
  }

  // ---------- the day turns over: maybe a new season, its weather and prices ----------
  let lastSea = null;
  function turn(S, announce) {
    const sea = HC.season();
    if (!fits(S.weather, sea)) { S.weather = roll(sea); C().weather = S.weather; }
    seasonPrices();
    if (sea !== lastSea) {
      if (C() && C().board) { const before = C().board.length; C().board = C().board.filter((j) => !OFF[sea].includes(j.type)); if (C().board.length < before && HC.UI.refreshPhone) HC.UI.refreshPhone('jobs'); } // last season's calls are off the board
      if (lastSea && announce) HC.Game.toast(`${NAMES[sea]} is here. ${{ spring: 'Lawns are growing and folks want sod and planting.', summer: 'Storm season: expect trees down.', fall: 'Leaves are falling and everyone wants firewood (it pays more now).', winter: 'Snow season: get a plow on a truck or machine and a salt spreader. Salt is at the landscape supply.' }[sea]}`, 'call');
      lastSea = sea;
    }
  }
  const baseDayEnd = HC.UI.dayEnd;
  HC.UI.dayEnd = function (S) { S.weather = roll(HC.season()); C().weather = S.weather; turn(S, true); return baseDayEnd.apply(this, arguments); };
  const baseUpd = G.update;
  let tick = 0;
  G.update = function (dt) {
    baseUpd.apply(this, arguments);
    const S = HC.session; if (!S || S.preview) return;
    if ((tick += dt) > 3 || lastSea === null) { tick = 0; turn(S, false); }
  };

  // ---------- the season decides what people call about ----------
  const OFF = { spring: ['snow_plowing', 'snow_lot', 'leaf_cleanup'], summer: ['snow_plowing', 'snow_lot', 'leaf_cleanup'], fall: ['snow_plowing', 'snow_lot', 'sod_planting'], winter: ['lawn_mowing', 'sod_planting', 'leaf_cleanup', 'bush_hog', 'mulch_delivery', 'hardscape', 'fence_line'] };
  const BOOST = { spring: [['lawn_mowing', 0.2], ['sod_planting', 0.15]], summer: [['storm_cleanup', 0.12], ['lawn_mowing', 0.12]], fall: [['leaf_cleanup', 0.25], ['firewood_delivery', 0.15]], winter: [['snow_plowing', 0.42], ['snow_lot', 0.3], ['firewood_delivery', 0.12]] };
  let seasonPick = false;
  const baseBoard = G.makeBoard;
  G.makeBoard = function () { seasonPick = true; try { return baseBoard.apply(this, arguments); } finally { seasonPick = false; } };
  const baseMake = G.makeJob;
  G.makeJob = function (type, tier) {
    const sea = HC.season();
    let t = type;
    const random = seasonPick || /\bcalls\b/.test(new Error().stack || ''); // only random customer calls follow the season; a job asked for by name stays that job
    if (random) for (const [bt, p] of BOOST[sea]) if (HC.JOBS[bt] && Math.random() < p) { t = bt; break; }
    if (OFF[sea].includes(t) && !HC.forceJob) { /* never a lawn or planting job in the snow, and no snow job in summer */ const ok = Object.keys(HC.JOBS).filter((q) => !OFF[sea].includes(q) && !HC.JOBS[q].tract); t = HC.pick(ok); }
    const j = baseMake.call(this, t, tier);
    if (t === 'firewood_delivery' && (sea === 'fall' || sea === 'winter')) j.pay = Math.round((j.pay * (sea === 'winter' ? 1.4 : 1.25)) / 10) * 10;
    return j;
  };

  // ---------- plows and spreaders: attachments like any other (buy one, it waits at your yard, hook it on with Q) ----------
  const FIT = {
    truckplow: ['truck', 'truck2', 'dually', 'dumptruck', 'dumptruck2', 'dumptruck3', 'servicetruck'], // pickups and dump trucks; never the semis or the show truck
    pusher: ['skid', 'tractor'], // every skid steer and compact track loader on the quick-attach, or the tractor
    pusherXL: ['loader'], // the big snow box: wheel loader only
    spreader: ['truck', 'truck2', 'dually', 'dumptruck', 'dumptruck2', 'dumptruck3', 'servicetruck'],
    vbox: HC.FLATBEDS || ['truck', 'truck2'], // the bed-mount V-box sits on the flatbed pickups' flat beds only
  };
  const fitsOf = (id) => (k) => FIT[id].includes(HC.baseOf(k)) && !!HC.EQUIP[k];
  HC.ATT_FITS = Object.assign(HC.ATT_FITS || {}, { truckplow: fitsOf('truckplow'), pusher: fitsOf('pusher'), pusherXL: fitsOf('pusherXL'), spreader: fitsOf('spreader'), vbox: fitsOf('vbox') });
  HC.winterFits = (id) => Object.keys(HC.EQUIP).filter((k) => !k.includes('_') && fitsOf(id)(k) && HC.EQUIP[k].move).map((k) => HC.EQUIP[k].short);
  HC.ATT_POINT = Object.assign(HC.ATT_POINT || {}, {
    truckplow: (u) => { const d = Math.min(52, (u.r || 16) * 2.1 + 6); return { x: u.x + Math.cos(u.a) * d, y: u.y + Math.sin(u.a) * d }; }, // the blade just ahead of the bumper
    spreader: (u) => { const d = -Math.min(50, (u.r || 16) * 2.05 + 5); return { x: u.x + Math.cos(u.a) * d, y: u.y + Math.sin(u.a) * d }; }, // behind the tailgate
    vbox: (u) => ({ x: u.x - Math.cos(u.a) * 17, y: u.y - Math.sin(u.a) * 17 }), // centred on the flat bed
    pusherXL: (u) => { const d = (u.r || 26) + 16; return { x: u.x + Math.cos(u.a) * d, y: u.y + Math.sin(u.a) * d }; },
  });
  HC.WINTER = { truckplow: { w: 2.8 }, pusher: { w: 2.44 }, pusherXL: { w: 4.3 } };
  Object.assign(HC.EQUIP, {
    truckplow: { name: 'Truck V-Plow (8.5 ft, hydraulic)', short: 'V-plow', noUnit: true, price: 5200, attachTo: 'truck',
      help: 'A hydraulic V-plow. Drive the truck\'s nose up square to it and press Q to pin it on (Q again to drop it). Plows snow as you drive forward and rolls it off into a windrow.' },
    pusher: { name: 'Snow Pusher Box (8 ft)', short: 'Snow pusher', noUnit: true, price: 3400, attachTo: 'skid',
      help: 'A rubber-edge snow pusher. Skid steers lock it on the quick-attach like any head (drop the grapple with Q, pick this up with Q); the tractor hooks it on its loader. It carries the snow and leaves a heap where you stop or back up.' },
    pusherXL: { name: 'Loader Snow Box (14 ft)', short: 'Loader snow box', noUnit: true, price: 7800, attachTo: 'loader',
      help: 'A 14 ft snow box for the wheel loader: tall, deep and heavy. Drive the loader up square to it with the bucket down and press Q to lock it on. Moves a parking lot of snow in a few passes and stacks it in big heaps.' },
    spreader: { name: 'Tailgate Salt Spreader', short: 'Salt spreader', noUnit: true, price: 2400, attachTo: 'truck',
      help: 'A receiver-mount salt spreader. Back the truck up to it and press Q. Fill it with rock salt at the landscape supply pickup area (E), then it salts plowed pavement behind you.' },
    vbox: { name: 'V-Box Salt Spreader (bed-mount, 2 yd poly hopper)', short: 'V-box spreader', noUnit: true, price: 9800, attachTo: 'truck',
      help: 'A bed-mount V-box: a yellow poly hopper on a steel frame with a tarp, a conveyor feeding a rear spinner and its own light bar. Fits only the flatbed pickups. Back the truck up so the bed sits over it and press Q. Holds 60 units of rock salt (the tailgate spreader holds 24) and throws a wider pattern. It takes up the whole bed: no pallets, attachments or gooseneck while it\'s on.' },
  });
  HC.BLURB.truckplow = `Front-mount V-plow. Works on: ${HC.winterFits('truckplow').join(', ')}.`;
  HC.BLURB.pusher = `Snow pusher box. Works on: ${HC.winterFits('pusher').join(', ')}.`;
  HC.BLURB.pusherXL = `14 ft loader snow box. Works on: ${HC.winterFits('pusherXL').join(', ')}.`;
  HC.BLURB.spreader = `Receiver salt spreader. Works on: ${HC.winterFits('spreader').join(', ')}.`;
  HC.BLURB.vbox = `Bed-mount V-box: holds 60 units of salt and spreads wider. Works on: ${HC.winterFits('vbox').join(', ')}.`;
  HC.ATT_T = Object.assign(HC.ATT_T || {}, { truckplow: 0.45, pusher: 0.35, pusherXL: 1.1, spreader: 0.2, vbox: 0.45 });
  HC.ATT_DELIVERY = Object.assign(HC.ATT_DELIVERY || {}, {
    truckplow: 'V-plow delivered to your yard. Drive a pickup or dump truck nose-up to it and press Q.',
    pusher: 'Snow pusher delivered to your yard. Skid steer: drop the grapple (Q) and pick the pusher up (Q). Tractor: drive up square to it and press Q.',
    pusherXL: 'Loader snow box delivered to your yard. Drive the wheel loader up square to it with the bucket down and press Q.',
    spreader: 'Salt spreader delivered to your yard. Back a pickup or dump truck up to it and press Q. Salt is at the landscape supply.',
    vbox: 'V-box spreader delivered to your yard. Back a flatbed pickup up so the bed sits over it (empty bed, no gooseneck) and press Q. Salt is at the landscape supply.',
  });
  HC.SALT_PRICE = 16; HC.SALT_CAP = 24; HC.VBOX_CAP = 60; // per unit (a few bags); a tailgate spreader holds 24, the V-box 60
  const onUnit = (k, kind) => HC.session && (HC.session.attachments || []).find((a) => a.on === k && a.kind === kind);
  HC.hasPlow = (k) => !!(onUnit(k, 'truckplow') || onUnit(k, 'pusher') || onUnit(k, 'pusherXL'));
  HC.hasVbox = (k) => !!onUnit(k, 'vbox');
  HC.hasSpreader = (k) => !!(onUnit(k, 'spreader') || onUnit(k, 'vbox'));
  HC.saltCap = (k) => (HC.hasVbox(k) ? HC.VBOX_CAP : HC.SALT_CAP);
  // Q in a truck: hook up or drop a plow or spreader
  const baseMode = U.mode;
  U.mode = function (u, S) {
    if (u && ((U.isTruck(u.kind) && (FIT.truckplow.includes(HC.baseOf(u.kind)) || (S.attachments || []).some((a) => a.on === u.kind))) || (HC.baseOf(u.kind) === 'loader' && ((S.attachments || []).some((a) => a.on === u.kind) || HC.Game.attachmentNear(u, S))))) return HC.Game.attachToggle(u, S);
    return baseMode.apply(this, arguments);
  };
  // older saves bought plows per vehicle: turn those into real attachments, already hooked on
  function migrate() {
    const c = C(), S = HC.session; if (!c || !S || !S.attachments || !(c.plow || c.spreader)) return;
    for (const [map, kindOf] of [['plow', (v) => v], ['spreader', () => 'spreader']]) for (const k in c[map] || {}) {
      const kind = kindOf(c[map][k]); if (!HC.EQUIP[kind] || !S.units[k]) continue;
      let a = S.attachments.find((q) => q.kind === kind && !q.on);
      if (!a) { if (c.owned[kind]) HC.Game.buyAttachment(kind); else { c.owned[kind] = true; HC.Game.addAttachment(kind, true); } a = S.attachments.filter((q) => q.kind === kind && !q.on).pop(); }
      if (a) a.on = k;
    }
    delete c.plow; delete c.spreader;
  }
  const baseU = G.update; let migrated = null;
  G.update = function () { const r = baseU.apply(this, arguments); if (HC.session && migrated !== HC.session) { migrated = HC.session; try { migrate(); } catch (e) { console.warn(e); } } return r; };

  // clearing and salting: the blade scrapes snow tiles in front; the spreader salts plowed pavement behind
  const under = (W, i) => (W.snowUnder && W.snowUnder.get(i)) ?? T.ROAD;
  function plowAt(u, S) {
    const W = S.lot, item = onUnit(u.kind, 'truckplow') ? 'truckplow' : onUnit(u.kind, 'pusherXL') ? 'pusherXL' : 'pusher', wM = HC.WINTER[item].w, PXM = 32 / 3, c = Math.cos(u.a), s = Math.sin(u.a), half = (wM * PXM) / 2, ahead = item === 'truckplow' ? Math.min(52, (u.r || 16) * 2.1 + 6) : item === 'pusherXL' ? (u.r || 26) + 22 : (u.r || 14) + 16; // the blade's leading edge
    const cx = u.x + c * ahead, cy = u.y + s * ahead; let n = 0;
    for (let o = -half; o <= half + 0.01; o += 4) {
      const x = cx - s * o, y = cy + c * o, tx = Math.floor(x / TS), ty = Math.floor(y / TS);
      if (HC.Lot.tile(W, x, y) !== T.SNOW) continue;
      HC.Game.setTile(tx, ty, under(W, ty * W.w + tx)); n++;
    }
    if (n) {
      u.plowed = (u.plowed || 0) + n;
      if (item === 'truckplow') { // the V-plow rolls it off the right-hand wing into a windrow beside your pass
        const ox = cx - s * (half + 14), oy = cy + c * (half + 14);
        addSnow(W, ox, oy, n); HC.Game.dust(ox, oy, '#f4f7fa', 3, 70);
      } else u.blade = (u.blade || 0) + n; // the pusher boxes carry it along in front
    }
    // a pusher that runs into a snow pile scoops it up and keeps pushing (stack it at the edge of the lot)
    if (item === 'pusher' || item === 'pusherXL') for (const pl of W.snowPiles || []) if (HC.dist(pl.x, pl.y, cx, cy) < 16 + Math.sqrt(pl.n) * 2) { u.blade = (u.blade || 0) + pl.n; pl.n = 0; }
    if (item === 'truckplow') for (const pl of (W.snowPiles || []).slice()) { // a windrow in the path gets rolled further over, pass by pass, toward the edge
      const dx = pl.x - cx, dy = pl.y - cy, along = dx * c + dy * s, side = -dx * s + dy * c;
      if (pl.n > 0 && Math.abs(along) < 12 && side > -half && side < half + 6) { const m = pl.n; pl.n = 0; addSnow(W, cx - s * (half + 16), cy + c * (half + 16), m); }
    }
    if (W.snowPiles) W.snowPiles = W.snowPiles.filter((p) => p.n > 0);
    return n;
  }
  // snow piles: plowed snow doesn't vanish, it ends up in windrows and heaps that grow as you push more onto them
  // reversing with the V-plow down: the back of the blade scrapes the snow it sits on and drags it along
  function backDrag(u, S) {
    const W = S.lot, c = Math.cos(u.a), s = Math.sin(u.a), half = (HC.WINTER.truckplow.w * 32 / 3) / 2, d = Math.min(52, (u.r || 16) * 2.1 + 6) - 4;
    const bx = u.x + c * d, by = u.y + s * d; let n = 0;
    for (let o = -half; o <= half + 0.01; o += 4) {
      const x = bx - s * o, y = by + c * o, tx = Math.floor(x / TS), ty = Math.floor(y / TS);
      if (HC.Lot.tile(W, x, y) !== T.SNOW) continue;
      HC.Game.setTile(tx, ty, under(W, ty * W.w + tx)); n++;
    }
    for (const pl of W.snowPiles || []) if (pl.n > 0 && HC.dist(pl.x, pl.y, bx, by) < half * 0.8 + Math.sqrt(pl.n) * 1.5) { u.blade = (u.blade || 0) + pl.n; pl.n = 0; } // a pile in the way comes along too
    if (W.snowPiles) W.snowPiles = W.snowPiles.filter((p) => p.n > 0);
    if (n) { u.blade = (u.blade || 0) + n; u.plowed = (u.plowed || 0) + n; if (Math.random() < 0.5) HC.Game.dust(bx, by, '#f4f7fa', 2, 60); }
    return n;
  }
  function addSnow(W, x, y, n) {
    W.snowPiles = W.snowPiles || [];
    { const q = HC.clearOfHouses(x, y, 6 + Math.sqrt(n) * 1.5, W); x = q.x; y = q.y; } // a windrow against the house heaps up beside the wall, not inside it
    const near = W.snowPiles.find((p) => HC.dist(p.x, p.y, x, y) < 12 + Math.sqrt(p.n) * 1.5);
    if (near) { near.n += n; near.x += (x - near.x) * 0.05; near.y += (y - near.y) * 0.05; } else W.snowPiles.push({ x, y, n });
  }
  function dropBlade(u, S) { // the pusher stops or backs off: the snow it was carrying stays there as a heap
    if (!(u.blade > 0)) return;
    const c = Math.cos(u.a), s = Math.sin(u.a), d = U.isTruck(u.kind) ? Math.min(52, (u.r || 16) * 2.1 + 6) - 16 : (u.r || 14) * 1.05 + 8;
    addSnow(S.lot, u.x + c * d, u.y + s * d, u.blade); u.blade = 0;
  }
  HC.snowAhead = (u) => u.blade || 0;
  function saltAt(u, S) {
    const W = S.lot, c = Math.cos(u.a), s = Math.sin(u.a), back = (u.r || 14) * 1.15, bx = u.x - c * back, by = u.y - s * back, w = HC.hasVbox(u.kind) ? 34 : 22; let n = 0; // the V-box spinner throws about 6.5 m, the tailgate one about 4
    for (let o = -w; o <= w; o += 6) for (let d = 0; d <= 12; d += 6) {
      const x = bx - s * o - c * d, y = by + c * o - s * d, tx = Math.floor(x / TS), ty = Math.floor(y / TS), i = ty * W.w + tx;
      if (!W.snowUnder || !W.snowUnder.has(i)) continue; // only the pavement on a snow job
      const t = HC.Lot.tile(W, x, y); if (t === T.SNOW || t === T.SALT) continue;
      HC.Game.setTile(tx, ty, T.SALT); n++;
    }
    if (n) { u.saltAcc = (u.saltAcc || 0) + n; while (u.saltAcc >= 8) { u.saltAcc -= 8; u.salt = Math.max(0, (u.salt || 0) - 1); } if (Math.random() < 0.8) HC.Game.dust(bx, by, '#e6e9ec', 2, 60); }
    return n;
  }
  const baseUpdate = U.update;
  U.update = function (u, dt, S, active) {
    baseUpdate.apply(this, arguments);
    if (!u || u.hidden || u.on || u.broken) return;
    // the truck plow raises and lowers on its hydraulics: T up, G down (it only scrapes when it's down)
    if (U.isTruck(u.kind) && onUnit(u.kind, 'truckplow')) {
      if (active && HC.input.keys.has('t')) u.plowUp = true; if (active && HC.input.keys.has('g')) u.plowUp = false;
      u.plowT = HC.clamp((u.plowT || 0) + (u.plowUp ? 1 : -1) * dt * 2.5, 0, 1);
      if (active && u.plowUp && Math.abs(u.v || 0) > 20) HC.Game.hintOnce('Plow is up (G lowers it to plow).');
    }
    const bladeDown = U.isTruck(u.kind) ? !(u.plowT > 0.15) : !(u.armT > 0.3); // machines: the arms have to be down
    const truckPlow = U.isTruck(u.kind) && onUnit(u.kind, 'truckplow');
    if (HC.hasPlow(u.kind) && bladeDown && (u.v || 0) > 3) {
      if (truckPlow && u.blade > 0 && u.dragging) { dropBlade(u, S); u.dragging = false; } // done back-dragging: leave the pile and plow on
      const n = plowAt(u, S); if (n) u.v *= 1 - Math.min(0.4, n * 0.5 * dt); if (u.blade) u.v *= 1 - Math.min(0.5, u.blade * 0.05 * dt); // snow loads the blade (the heavier the load, the slower you go)
    } else if (truckPlow && bladeDown && (u.v || 0) < -3) { // back-drag: blade down in reverse pulls the snow away from a garage door or the end of a drive
      const n = backDrag(u, S); if (n || u.blade) u.v *= 1 - Math.min(0.4, (n * 0.4 + (u.blade || 0) * 0.04) * dt); u.dragging = true;
      if (active) HC.Game.hintOnce('Back-dragging: the blade pulls the snow along as you reverse. Stop or lift the plow (T) to leave the pile.');
    } else if (HC.hasPlow(u.kind) && u.blade > 0 && (Math.abs(u.v || 0) <= 0.5 || (truckPlow && !bladeDown))) { dropBlade(u, S); u.dragging = false; }
    if (HC.hasSpreader(u.kind) && (u.salt || 0) > HC.saltCap(u.kind)) u.salt = HC.saltCap(u.kind); // a V-box swapped for the smaller spreader spills the extra
    if (HC.hasSpreader(u.kind) && Math.abs(u.v || 0) > 3) {
      if ((u.salt || 0) > 0) saltAt(u, S);
      else if (active && S.job && S.job.type === 'snow_plowing') HC.Game.hintOnce('The spreader is empty. Fill it at the landscape supply pickup area (park there and press E).');
    }
  };
  // E at the landscape supply pickup with a spreader truck: fill it with salt
  const inPickup = (u) => HC.world.supply && HC.inRect(u.x, u.y, { x: HC.world.supply.x - 40, y: HC.world.supply.y - 40, w: HC.world.supply.w + 80, h: HC.world.supply.h + 140 }); // anywhere on the landscape supply lot (the salt shed is by the pickup area)
  const baseInteract = U.interact;
  U.interact = function (u, S) {
    if (u && HC.hasSpreader(u.kind) && inPickup(u)) {
      const room = HC.saltCap(u.kind) - Math.floor(u.salt || 0);
      if (room <= 0) return HC.Game.toast('The spreader is full of salt.');
      const n = Math.min(room, Math.floor(C().money / HC.SALT_PRICE)); if (n <= 0) return HC.Game.toast(`Salt is ${HC.money(HC.SALT_PRICE)} a unit. Not enough money.`, 'warn');
      C().money -= n * HC.SALT_PRICE; if (S.job) S.costs.fuel += n * HC.SALT_PRICE; u.salt = (u.salt || 0) + n; S.time += 6;
      HC.Audio.cash(); return HC.Game.toast(`The supply's loader filled the spreader: ${n} units of rock salt for ${HC.money(n * HC.SALT_PRICE)}.`, 'good');
    }
    return baseInteract.apply(this, arguments);
  };
  // the phone's Landscape supply page: fill a spreader truck that's parked at the supply
  HC.fillSalt = function () {
    const S = HC.session, u = Object.values(S.units).find((q) => HC.hasSpreader(q.kind) && inPickup(q));
    if (!u) return `Park a truck with a salt spreader at ${HC.world.supply ? HC.world.supply.name : 'the landscape supply'} first (the salt shed is on the supply lot).`;
    const room = HC.saltCap(u.kind) - Math.floor(u.salt || 0); if (room <= 0) return 'The spreader is already full.';
    const n = Math.min(room, Math.floor(C().money / HC.SALT_PRICE)); if (n <= 0) return 'Not enough money for salt.';
    C().money -= n * HC.SALT_PRICE; u.salt = (u.salt || 0) + n; S.time += 6; HC.Audio.cash(); HC.Save.save();
    return `The supply's loader dumped ${n} units of rock salt into the ${HC.EQUIP[u.kind].short.toLowerCase()}'s spreader: ${HC.money(n * HC.SALT_PRICE)}.`;
  };
  HC.saltTruckHere = () => Object.values(HC.session.units).some((q) => HC.hasSpreader(q.kind) && inPickup(q));
  const baseHint = U.hint;
  U.hint = function (u, S) {
    if (u && HC.hasSpreader(u.kind) && inPickup(u)) return `E: fill the salt spreader (${Math.floor(u.salt || 0)}/${HC.saltCap(u.kind)}, ${HC.money(HC.SALT_PRICE)} a unit)`;
    const h = baseHint.apply(this, arguments);
    if (u && (HC.hasPlow(u.kind) || HC.hasSpreader(u.kind))) return `${h}${HC.hasPlow(u.kind) ? (U.isTruck(u.kind) ? (u.plowT > 0.15 ? ' · Plow up (G: lower)' : ' · Plow down (T: raise)') : (u.armT > 0.3 ? ' · Pusher up (G: lower)' : ' · Pusher down')) : ''}${HC.hasSpreader(u.kind) ? ` · Salt ${Math.floor(u.salt || 0)}/${HC.saltCap(u.kind)}` : ''}`;
    return h;
  };

  // ---------- new jobs: snow plowing (winter), leaf cleanup (fall) ----------
  Object.assign(HC.JOBS, {
    snow_plowing: { name: 'Snow Plowing & Salting', color: '#7fa6c9', needs: ['plowtruck'], disposal: 'place', blurb: 'Plow the parking area and drive (V-plow on a truck or a snow pusher on a machine), then salt the pavement with a spreader.' },
    snow_lot: { name: 'Parking Lot Plowing', color: '#5f86b0', needs: ['plowtruck'], disposal: 'place', blurb: 'A whole snowed-in parking lot: plow it (V-plow, or a snow pusher on a machine), push the piles to the edges, and salt it before it opens.' },
    leaf_cleanup: { name: 'Fall Leaf Cleanup', color: '#c8742a', needs: ['mower'], disposal: 'place', blurb: 'Mulch the fallen leaves off the lawn with a mower.' },
  });
  HC.REQUESTS = HC.REQUESTS || {};
  HC.REQUESTS.snow_plowing = ['We got buried last night. Can you plow the driveway and salt it?', 'Need the drive plowed and salted before somebody slips.', 'The driveway is drifted shut. Plow and salt, please.'];
  HC.REQUESTS.snow_lot = ['Our parking lot needs plowing and salting before we open.', 'The store lot is buried and we open at eight. Can you clear it?', 'Plow the lot, push the piles to the corners, salt it. Customers slip, we get sued.', 'Delivery trucks can\'t get to the back door. The whole lot needs doing.', 'Lot needs to be clear and salted by opening.'];
  HC.REQUESTS.leaf_cleanup = ['The yard is ankle deep in leaves.', 'Can you mulch up all these leaves before the snow?', 'Leaves everywhere. Mow them up for us?'];
  Object.assign(G.ESTIMATE, {
    snow_plowing(tier) { return { pay: 190 + tier * 110, par: 25 + tier * 8, summary: 'A snowed-in driveway and parking apron to plow and salt' }; },
    snow_lot(tier) { return { pay: 620 + tier * 260, par: 70 + tier * 20, summary: 'A whole commercial parking lot to plow, push back and salt' }; },
    leaf_cleanup(tier) { return { pay: 210 + tier * 110, par: 35 + tier * 12, summary: 'A lawn buried in fallen leaves to mulch up' }; },
  });
  const tilesIn = (z, f) => { for (let y = Math.floor(z.y / TS); y < Math.floor((z.y + z.h) / TS); y++) for (let x = Math.floor(z.x / TS); x < Math.floor((z.x + z.w) / TS); x++) f(x, y); };
  Object.assign(L.GEN, {
    snow_plowing(lot) {
      L.scatterTrees(lot, 3, ['pine', 'oak']);
      // the driveway (from the house to the road) and the parking apron by the house are snowed in; the lawn isn't plowed
      const d = lot.drive, ap = d.apron || { x: d.x - TS, y: d.y0, w: d.w + 2 * TS, h: 3 * TS }, y1 = lot.roadY;
      const z = { x: Math.min(ap.x, d.x), y: ap.y, w: Math.max(ap.x + ap.w, d.x + d.w) - Math.min(ap.x, d.x), h: y1 - ap.y };
      lot.trees = lot.trees.filter((t) => !HC.circleRectHit(t.x, t.y, t.trunkR + 20, z));
      lot.snowUnder = true;
      const paved = [T.ASPHALT, T.GRAVEL, T.PAVER];
      const snow = (x, y) => { const t = lot.tiles[y * lot.w + x]; if (paved.includes(t)) lot.set(x, y, T.SNOW); };
      tilesIn(ap, snow); tilesIn({ x: d.x, y: d.y0, w: d.w, h: y1 - d.y0 }, snow);
      lot.zone = z;
    },
    snow_lot(lot) { // a commercial lot: the building, then blacktop with rows of stalls out to the road, all under snow
      lot.trees = [];
      const hs = lot.house; // a commercial building, not a house: block walls, a flat roof, a storefront
      Object.assign(hs, { style: 'store', garage: null, wall: HC.pick(['#b8ada0', '#a89c8c', '#c8bfb0', '#8f8a84', '#a5634a']), roof: '#5e6164', trim: HC.pick(['#e8e4da', '#3a3d40', '#c9c6be']), door: HC.pick(['#2f5a8a', '#8a2a2a', '#2f6a4a', '#b8862a']) });
      const top = Math.ceil((lot.house.y + lot.house.h) / TS) + 1, x0 = 2, x1 = Math.floor(lot.pw / TS) - 2, y1 = Math.floor(lot.roadY / TS);
      lot.bushes = []; lot.items = [];
      for (let y = top; y < y1; y++) for (let x = x0; x < x1; x++) if (lot.tiles[y * lot.w + x] !== T.WATER) lot.set(x, y, T.SNOW);
      lot.zone = { x: x0 * TS, y: top * TS, w: (x1 - x0) * TS, h: (y1 - top) * TS }; lot.snowUnder = true; lot.parking = true;
    },
    leaf_cleanup(lot) {
      L.scatterTrees(lot, 6, ['oak', 'maple']);
      const z = { x: TS * 2, y: TS * 2, w: lot.pw - TS * 4, h: lot.roadY - TS * 4 };
      tilesIn(z, (x, y) => { const t = lot.tiles[y * lot.w + x]; if ((t === T.GRASS || t === T.TALL) && HC.chance(0.9)) lot.set(x, y, T.LEAVES); });
      lot.zone = null;
    },
  });
  // once the job lot is stamped into the world: remember what's under each snow tile (the paved lot, or the gravel drive)
  const baseStamp = HC.World.stamp;
  HC.World.stamp = function (world, p, lot, isJob) {
    const r = baseStamp.apply(this, arguments);
    if (isJob && lot && lot.snowUnder) {
      world.snowUnder = new Map(); world.snowPiles = [];
      for (let y = p.gy - 2; y < p.gy + p.ph + 2; y++) for (let x = p.gx; x < p.gx + p.pw; x++) {
        const i = y * world.w + x; if (world.tiles[i] !== T.SNOW) continue;
        let ut = T.ASPHALT ?? T.ROAD; // blacktop under the snow; a parking lot has rows of painted stalls
        if (lot.parking && world.zone) { const ry = y - Math.floor(world.zone.y / TS), rx = x - Math.floor(world.zone.x / TS); if (ry % 6 !== 2 && ry % 6 !== 3 && rx % 3 === 1) ut = T.LOTLINE; }
        world.snowUnder.set(i, ut);
      }
      // a store lot opens straight onto the road: no roadside woods standing across its frontage
      if (lot.parking && world.zone) {
        const z = world.zone, cx = Math.floor((z.x + z.w / 2) / TS), road = (y) => world.tiles[y * world.w + cx] === T.ROAD;
        let side = 0, gap = 0;
        for (let k = 0; k < 8 && !side; k++) { gap = k; if (road(Math.floor((z.y + z.h) / TS) + k)) side = 1; else if (road(Math.floor(z.y / TS) - 1 - k)) side = -1; }
        if (side && gap) {
          const y0 = side > 0 ? z.y + z.h : z.y - gap * TS, y1 = side > 0 ? z.y + z.h + gap * TS : z.y;
          const front = (o) => o.parcel !== p.id && o.x > z.x - TS && o.x < z.x + z.w + TS && o.y > y0 && o.y < y1;
          world.trees = world.trees.filter((t) => !front(t)); world.bushes = world.bushes.filter((b) => !front(b)); world.stumps = world.stumps.filter((s) => !front(s));
        }
      }
      // nothing snows in under a roof: tiles under the house (or a garage) go back to what they were and aren't part of the job
      for (const [i, ut] of world.snowUnder) {
        const cx = (i % world.w + 0.5) * TS, cy = (Math.floor(i / world.w) + 0.5) * TS;
        if (world.houses.some((h) => cx > h.x - 4 && cx < h.x + h.w + 4 && cy > h.y - 4 && cy < h.y + h.h + 4)) { world.tiles[i] = ut === T.LOTLINE ? T.ASPHALT : ut; world.snowUnder.delete(i); }
      }
    }
    return r;
  };
  const count = (S, test) => { const p = HC.world.parcels.find((q) => q.id === S.job.parcel), W = S.lot; let n = 0; if (p) for (let y = Math.floor(p.y / TS) - 2; y < Math.ceil((p.y + p.h) / TS) + 2; y++) for (let x = Math.floor(p.x / TS); x < Math.ceil((p.x + p.w) / TS); x++) if (test(W.tiles[y * W.w + x], y * W.w + x)) n++; return n; };
  Object.assign(G.OBJECTIVES, {
    snow_plowing(S) {
      const snow = count(S, (t) => t === T.SNOW), salt = count(S, (t) => t === T.SALT);
      S.init = S.init || { snow: Math.max(1, snow) };
      const okSnow = Math.floor(S.init.snow * 0.05), needSalt = Math.floor(S.init.snow * 0.7);
      const z = HC.world.zone, inner = z && { x: z.x + TS * 1.5, y: z.y + TS * 1.5, w: z.w - TS * 3, h: z.h - TS * 3 };
      const blocking = (S.lot.snowPiles || []).filter((p) => inner && p.n > 3 && HC.inRect(p.x, p.y, inner)).length;
      return [{ label: S.job.type === 'snow_lot' ? 'Plow the parking lot' : 'Plow the driveway and apron', n: snow <= okSnow ? 1 : 0, of: 1, left: Math.max(0, snow - okSnow) },
        { label: 'Push the snow piles to the edges', n: snow <= okSnow && !blocking ? 1 : 0, of: 1, ...(snow <= okSnow ? { left: blocking } : {}) }, // not done until the lot is actually plowed
        { label: S.job.type === 'snow_lot' ? 'Salt the parking lot' : 'Salt the driveway', n: Math.min(salt, needSalt), of: needSalt, left: Math.max(0, needSalt - salt) }];
    },
    snow_lot: (S) => G.OBJECTIVES.snow_plowing(S),
    leaf_cleanup(S) {
      const leaves = count(S, (t) => t === T.LEAVES);
      S.init = S.init || { leaves: Math.max(1, leaves) };
      const ok = Math.floor(S.init.leaves * 0.05);
      return [{ label: 'Mulch the leaves off the lawn', n: leaves <= ok ? 1 : 0, of: 1, left: Math.max(0, leaves - ok) }];
    },
  });

  HC.Seasons = { roll, turn, TABLE, plowAt, saltAt, dropBlade };
})();
