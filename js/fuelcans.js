// Hollow Creek: emergency fuel cans. Keep a few full cans in the truck; when a machine runs dry out on a job, climb in
// and press E to pour one in: about an eighth of a tank, enough to get it back to a pump or the fuel truck. Empty cans ride back to the shop, where they're refilled at fuel price.
'use strict';
(() => {
  const U = HC.Units;
  HC.CAN_FRAC = 1 / 8;     // one can puts in about an eighth of a tank
  HC.CAN_PRICE = 35;       // a new heavy-duty can, empty
  HC.CAN_MAX = 8;          // as many as you'll carry around
  const C = () => HC.company;
  const cans = () => { const c = C(); c.cans = c.cans || { full: 0, empty: 0 }; return c.cans; };
  const fill = () => 15; // the fuel in one can, at the pump
  HC.fuelCans = cans;
  const runsOnFuel = (k) => { const e = HC.EQUIP[k] || HC.EQUIP[HC.baseOf(k)]; return e && e.fuelCap > 0 && e.move !== 'walk' && e.move !== 'tow'; };
  const capOf = (k) => (HC.EQUIP[k] && HC.EQUIP[k].fuelCap) || HC.EQUIP[HC.baseOf(k)].fuelCap;

  // the shop: a new full can, or refill the empties you brought back
  HC.buyFuelCan = () => {
    const c = cans(), price = HC.CAN_PRICE + fill();
    if (c.full + c.empty >= HC.CAN_MAX) return `You already have ${HC.CAN_MAX} cans. That's all the truck has room for.`;
    if (C().money < price) return 'Not enough money.';
    C().money -= price; c.full++; HC.Audio.cash(); HC.Save.save();
    return `Bought a full fuel can (${HC.money(price)}). You have ${c.full} full. When a machine runs dry, climb in and press E.`;
  };
  HC.fillFuelCans = () => {
    const c = cans(), n = c.empty, price = Math.round(n * fill() * 100) / 100;
    if (!n) return 'No empty cans to fill.';
    if (C().money < price) return 'Not enough money.';
    C().money -= price; c.full += n; c.empty = 0; HC.Audio.fuel(); HC.Save.save();
    return `Filled ${n} can${n === 1 ? '' : 's'} at the pump (${HC.money(price)}).`;
  };
  HC.fuelCanCard = () => {
    const c = cans(), price = HC.CAN_PRICE + fill(), full = c.full + c.empty >= HC.CAN_MAX, money = C().money;
    return `<article class="shop-item"><h4>Emergency fuel can <span class="role">filled, about 1/8 tank</span></h4>
      <p>Keep a few in the truck. When a machine runs out of fuel on a job, climb in and press E to pour one in (about an eighth of a tank, a couple of minutes), instead of waiting on the shop to bring one out. Empties come back here to be refilled.</p>
      <p class="small">You have <b>${c.full}</b> full, <b>${c.empty}</b> empty.</p>
      <div class="buy-row"><button class="btn buy-can" ${full || money < price ? 'disabled' : ''}>Buy a full can ${HC.money(price)}</button>${c.empty ? `<button class="btn fill-cans" ${money < c.empty * fill() ? 'disabled' : ''}>Fill ${c.empty} empty ${HC.money(c.empty * fill())}</button>` : ''}</div></article>`;
  };

  // E in a machine that's out of fuel: pour in a can, if you have one (otherwise the shop brings one out, as before)
  const baseInteract = U.interact;
  U.interact = function (u, S) {
    if (u && u.fuel <= 0 && runsOnFuel(u.kind) && cans().full > 0) {
      const c = cans(), add = Math.min(capOf(u.kind) * HC.CAN_FRAC, capOf(u.kind) - u.fuel);
      u.fuel += add; c.full--; c.empty++;
      if (C().fuel) C().fuel[u.kind] = u.fuel;
      S.time += 3; if (S.stage === 'onsite') S.workMins += 3;
      HC.Audio.fuel();
      return HC.Game.toast(`Poured a fuel can into the ${HC.EQUIP[HC.baseOf(u.kind)].short.toLowerCase()}: about 1/8 tank. ${c.full} full can${c.full === 1 ? '' : 's'} left. Refuel properly at a pump or the fuel truck.`, 'good');
    }
    return baseInteract.apply(this, arguments);
  };
  const baseHint = U.hint;
  U.hint = function (u, S) {
    if (u && u.fuel <= 0 && runsOnFuel(u.kind) && cans().full > 0 && !u.stuck && !u.broken) return `Out of fuel. E: pour in one of your fuel cans (${cans().full} full).`;
    return baseHint.apply(this, arguments);
  };
  // a towed machine (chipper, splitter, processor) tops up from the pump with the truck pulling it, now that you don't drive it
  { const baseUpd = HC.Game.update;
    HC.Game.update = function (dt) {
      const r = baseUpd.apply(this, arguments), S = HC.session;
      if (S && S.lot && S.lot.pumps) for (const k in S.units) {
        const u = S.units[k], E = HC.EQUIP[u.kind]; if (!E || E.move !== 'tow' || !u.hitch) continue;
        const t = S.units[u.hitch]; if (!t || Math.abs(t.v || 0) > 2 || t.fuel < U.fuelCap(t.kind) - 0.5 || u.fuel >= U.fuelCap(u.kind) - 0.5) continue;
        if (S.lot.pumps.some((p) => HC.dist(p.x, p.y, t.x, t.y) < 76 && HC.World.yardAt(p.x, p.y)) && U.refuel(u, true)) HC.Game.toast(`Topped up the ${E.short.toLowerCase()} on the trailer hitch too.`);
      }
      return r;
    };
  }
})();
