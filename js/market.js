// Hollow Creek — the used equipment marketplace: a handful of second-hand machines, trucks and trailers at a discount.
// Listings come and go: a fresh batch every few hours of game time, and a good deal can be gone by the next look.
'use strict';
(() => {
  const SELLERS = ['Retiring contractor, Persimmon Ln', 'Bank repo lot', 'County surplus auction', 'Haddix Farm sale', 'Blue Ridge Tree Service (upgrading)',
    'Dealer trade-in', 'Estate sale, Cedar Knob Way', 'Pike Land Services (closing down)', 'Rental fleet sell-off', 'Old Mill Apartments maintenance'];
  const REFRESH = 4 * 60; // game minutes between batches
  const TRAILER_IDS = ['equip', 'dump', 'dump18', 'gndump', 'gnflat', 'deckover', 'lowboy', 'logtrailer'];

  // what can turn up used: anything sold new in the shop, implements and attachments included, and chainsaws
  // (only your model, or any model before you own one: a different model is a trade-in at the dealer)
  function pool() {
    const eq = Object.keys(HC.EQUIP).filter((k) => HC.EQUIP[k].price && (!HC.EQUIP[k].base || HC.EQUIP[k].shop) && (HC.EQUIP[k].move || HC.EQUIP[k].attachTo));
    const tr = TRAILER_IDS.filter((id) => HC.TRAILERS[id] && HC.TRAILERS[id].price).map((id) => 'tr:' + id);
    const C = HC.company, saws = Object.keys(HC.CHAINSAWS || {}).filter((id) => !C.owned.saw || C.sawKind === id).map((id) => 'saw:' + id);
    const extra = HC.Market && HC.Market.extraPool ? HC.Market.extraPool() : [];
    return eq.concat(tr, saws, saws, extra); // (saws listed twice as often: there are always a few for sale)
  }
  const regular = (o) => o.msrp || o.price; // used prices go off the regular price, not today's sale price
  const priceOf = (k) => (k.startsWith('tr:') ? HC.TRAILERS[k.slice(3)].price : k.startsWith('saw:') ? regular(HC.CHAINSAWS[k.slice(4)]) : k.includes(':') && HC.Market.extraPrice ? HC.Market.extraPrice(k) : regular(HC.EQUIP[k]));
  const nameOf = (k) => (k.startsWith('tr:') ? HC.TRAILERS[k.slice(3)].name : k.startsWith('saw:') ? HC.CHAINSAWS[k.slice(4)].name : k.includes(':') && HC.Market.extraName ? HC.Market.extraName(k) : HC.EQUIP[k].name);

  function listing(k) {
    const cond = HC.randi(32, 88), list = priceOf(k);
    // worn ones are cheap; the odd great deal; condition sets most of the price
    const f = HC.clamp(0.58 + cond / 350 + HC.rand(-0.05, 0.05) - (HC.chance(0.1) ? 0.08 : 0), 0.55, 0.9); // used machines hold their value: about 55-90% of new
    const years = Math.max(1, Math.round((100 - cond) / 9 + HC.rand(-1, 2)));
    const hours = k.includes(':') || HC.EQUIP[k].noUnit || !HC.lifeHours ? 0 : Math.round(HC.lifeHours(k) * (1 - cond / 100) * HC.rand(0.6, 1.0) / 10) * 10;
    // a used truck sometimes comes with the last owner's parts on it (a lift, tyres, a hitch...): worth about 40% of what they cost new
    const mods = !k.includes(':') && HC.Mods && HC.chance(0.45) ? HC.Mods.randomUsed(k) : null;
    const extra = mods ? Math.round(HC.Mods.value(mods, k) * 0.4) : 0;
    return { id: HC.uid(), k, hours, cond: k.startsWith('tr:') ? 100 : cond, years, price: Math.round((list * f + extra) / 50) * 50, list, seller: HC.pick(SELLERS), sold: false, mods };
  }
  function refresh(force) {
    const C = HC.company, S = HC.session;
    if (!C || !S) return;
    const now = (C.day || 1) * 24 * 60 + (S.time || 0);
    C.market = C.market || { list: [], next: 0 };
    if (!force && now < C.market.next) return false;
    const pick = pool().sort(() => Math.random() - 0.5).slice(0, HC.randi(5, 7));
    C.market.list = pick.map(listing);
    C.market.next = now + REFRESH;
    C.market.at = now;
    return true;
  }
  function minutesLeft() {
    const C = HC.company, S = HC.session;
    if (!C.market) return 0;
    return Math.max(0, C.market.next - ((C.day || 1) * 24 * 60 + (S.time || 0)));
  }

  // buying: it arrives at your yard in the condition it was listed
  function buy(id) {
    const C = HC.company, m = C.market, L = m && m.list.find((q) => q.id === +id);
    if (!L || L.sold) return 'That listing is gone.';
    if (C.money < L.price) return `You need ${HC.money(L.price)} for that.`;
    C.money -= L.price; L.sold = true;
    if (L.k.startsWith('tr:')) {
      const tid = HC.Game.buyTrailer(L.k.slice(3));
      HC.Audio.cash(); HC.Save.save();
      return `Bought a used ${nameOf(L.k).toLowerCase()} for ${HC.money(L.price)} (new ${HC.money(L.list)}). It's at your yard${tid !== L.k.slice(3) ? ' as #' + tid.split('_').pop() : ''}.`;
    }
    if (L.k.startsWith('saw:')) { // a used chainsaw: your first saw, or another of your model
      const id = L.k.slice(4), S = HC.session;
      if (!C.owned.saw) {
        C.owned.saw = true; C.sawKind = id; C.cond.saw = L.cond;
        if (S.units.op) S.saw = { x: S.units.op.x + 12, y: S.units.op.y, a: 0, holder: null, fuel: HC.Units.SAW_CAP };
      } else if (C.sawKind === id) {
        C.sawCount = (C.sawCount || 1) + 1; const o = HC.world.yard.office || HC.world.yard.spawn;
        S.saws.push({ x: o.x + 20 + S.saws.length * 10, y: o.y + 24, a: 0, holder: null, fuel: HC.Units.SAW_CAP });
      } else { C.money += L.price; L.sold = false; return 'That\'s a different model from your saws. Trade in at the dealer (Shop) to switch models.'; }
      HC.Audio.cash(); HC.Save.save();
      return `Bought a used ${nameOf(L.k).toLowerCase()} for ${HC.money(L.price)} (new ${HC.money(L.list)}). It's ${C.sawCount > 1 ? 'by the office at your yard' : 'beside you'}: press G to pick it up.`;
    }
    if (L.k.includes(':') && HC.Market.extraBuy) { HC.Audio.cash(); const r = HC.Market.extraBuy(L); HC.Save.save(); return r; }
    let key = L.k;
    if (HC.EQUIP[key].attachTo) { // an implement or attachment: it's left at your yard
      if (C.owned[key]) HC.Game.buyAttachment(key); else { C.owned[key] = true; HC.Game.addAttachment(key); }
      HC.Audio.cash(); HC.Save.save();
      return `Bought a used ${HC.EQUIP[key].name} (${L.years} yr old) for ${HC.money(L.price)}. New it's ${HC.money(L.list)}. It's at your yard.`;
    }
    if (C.owned[key]) key = HC.Game.buyAnother(L.k);
    else { C.owned[key] = true; C.fuel[key] = HC.EQUIP[key].fuelCap || 0; if (HC.EQUIP[key].attachTo) HC.Game.addAttachment(key); else HC.Game.addUnit(key); }
    C.cond[key] = L.cond;
    if (L.mods && HC.Mods) { if (C.vmods) delete C.vmods[key]; HC.Mods.set(key, L.mods); } // the parts come with it (and nothing from an earlier truck under that number)
    else if (HC.Mods && C.vmods) { delete C.vmods[key]; HC.Mods.apply(key); }
    HC.Audio.cash(); HC.Save.save();
    if (HC.UI.buildHud) HC.UI.buildHud();
    return `Bought a used ${HC.EQUIP[L.k].name} (${L.years} yr old, ${L.cond}% condition) for ${HC.money(L.price)}. New it's ${HC.money(L.list)}. It's parked at your yard; the shop can fix it up.`;
  }

  // ---------- today's deals: every morning the dealer marks a few things down (a machine or truck, implements and attachments, saws) ----------
  function dealPool() {
    const units = Object.keys(HC.EQUIP).filter((k) => HC.EQUIP[k].price && !HC.EQUIP[k].base && HC.EQUIP[k].move && HC.EQUIP[k].move !== 'walk');
    const impl = Object.keys(HC.EQUIP).filter((k) => HC.EQUIP[k].price && HC.EQUIP[k].attachTo);
    const saws = Object.keys(HC.CHAINSAWS || {}).map((id) => 'saw:' + id);
    const extra = HC.Market.extraDeals ? HC.Market.extraDeals() : [];
    return { units, small: impl.concat(saws, extra) };
  }
  const dealObj = (k) => (k.startsWith('saw:') ? HC.CHAINSAWS[k.slice(4)] : k.includes(':') && HC.Market.extraObj ? HC.Market.extraObj(k) : HC.EQUIP[k]);
  let appliedFor = null;
  function applyDeals() { // put every price back to regular, then mark today's deals down
    const C = HC.company;
    for (const o of [...Object.values(HC.EQUIP), ...Object.values(HC.CHAINSAWS || {}), ...(HC.Market.extraAll ? HC.Market.extraAll() : [])]) if (o && o.msrp) { o.price = o.msrp; delete o.msrp; }
    for (const d of (C && C.deals) || []) { const o = dealObj(d.k); if (o && o.price) { o.msrp = o.price; o.price = Math.round(o.price * (1 - d.pct) / 10) * 10; } }
    appliedFor = C && C.deals;
  }
  function rollDeals() {
    const C = HC.company, P = dealPool(), shuffle = (a) => a.slice().sort(() => Math.random() - 0.5);
    const picks = shuffle(P.units).slice(0, 1).concat(shuffle(P.small).slice(0, HC.randi(2, 3)));
    C.deals = picks.map((k) => ({ k, pct: HC.pick([0.1, 0.12, 0.15, 0.15, 0.2, 0.25]) }));
    C.dealsDay = C.day || 1;
    applyDeals();
    return C.deals;
  }
  HC.Deals = { roll: rollDeals, apply: applyDeals, list: () => (HC.company.deals || []).map((d) => ({ ...d, name: nameOf(d.k) })) };

  // refresh as the clock runs
  const base = HC.Game.update;
  let acc = 0;
  HC.Game.update = function (dt) {
    base.apply(this, arguments);
    acc += dt;
    if (acc < 2) return;
    acc = 0;
    const C0 = HC.company;
    if (HC.session && !HC.session.preview && C0) {
      if (C0.dealsDay !== (C0.day || 1) && !(HC.Net && HC.Net.role === 'guest')) {
        const ds = rollDeals();
        if ((C0.day || 1) > 1 && ds.length) HC.Game.toast(`Today's deals at the dealer: ${ds.map((d) => `${nameOf(d.k)} ${Math.round(d.pct * 100)}% off`).join(', ')}. Shop.`, 'call');
      } else if (appliedFor !== C0.deals) applyDeals(); // after loading a save: put today's sale prices back on
    }
    if (HC.session && !HC.session.preview && !(HC.Net && HC.Net.role === 'guest') && refresh()) {
      const best = HC.company.market.list.reduce((a, l) => (!a || l.price / l.list < a.price / a.list ? l : a), null);
      if (HC.company.market.at > 24 * 60 + 8 * 60 + 5 && best) HC.Game.toast(`New used listings: ${nameOf(best.k)} for ${HC.money(best.price)} (${Math.round((1 - best.price / best.list) * 100)}% off new). Shop > Used.`, 'call');
    }
  };

  // the firewood stand: drive-by customers buy a bundle or three now and then, more around midday and late afternoon
  let standAcc = 0;
  const baseUpd = HC.Game.update;
  HC.Game.update = function (dt) {
    baseUpd.apply(this, arguments);
    const S = HC.session, C = HC.company;
    if (!S || S.preview || S.paused || (HC.Net && HC.Net.role === 'guest')) return;
    standAcc += dt;
    if (standAcc < 5) return; // every 5 game minutes
    standAcc = 0;
    const st = C.stand, owned = (HC.world.yards.find((y) => y.id === 'firewood') || {}).owned;
    if (!st || !st.stock || !owned) return;
    const hr = S.time / 60, busy = (hr > 11 && hr < 13.5) || (hr > 15.5 && hr < 17.5) ? 2 : 1;
    if (Math.random() > 0.12 * busy * (S.weather && S.weather.wet ? 0.5 : 1)) return;
    const n = Math.min(st.stock, HC.randi(1, 3)), price = HC.randi(HC.FIREWOOD_STAND[0], HC.FIREWOOD_STAND[1]), pay = n * price;
    st.stock -= n; st.sold = (st.sold || 0) + n; st.earned = (st.earned || 0) + pay;
    C.money += pay; HC.Audio.cash();
    HC.Game.toast(`Firewood stand: a customer bought ${n} bundle${n > 1 ? 's' : ''} for ${HC.money(pay)}. ${st.stock ? st.stock + ' left on the stand.' : 'The stand is sold out.'}`, 'good');
  };

  // the sawmill and the county dump take in whatever is left lying on their pads
  let padAcc = 0;
  const baseUpd2 = HC.Game.update;
  HC.Game.update = function (dt) {
    baseUpd2.apply(this, arguments);
    const S = HC.session;
    if (!S || S.preview || S.paused || (HC.Net && HC.Net.role === 'guest')) return;
    padAcc += dt;
    if (padAcc < 3) return;
    padAcc = 0;
    HC.Game.sweepPads();
  };

  HC.Market = { refresh, buy, minutesLeft, nameOf, priceOf };
})();
