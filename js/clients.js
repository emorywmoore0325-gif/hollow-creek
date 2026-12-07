// Hollow Creek — reputation brings bigger clients. Past the homeowners and estates, three public clients keep an
// approved-vendor list: the Town (parks and highway departments), the school district, and the state DOT's district
// office. Each one puts you on its list once your reviews and your record are good enough, then sends better-paying
// calls for work it actually contracts out. They expect the job done right: a poor review gets you dropped for a while.
'use strict';
(() => {
  const G = HC.Game, C = () => HC.company;
  HC.PUBLIC = {
    town: {
      name: 'Town of Hollow Creek', short: 'Town', minRating: 4.0, minJobs: 10, payMul: 1.25, chance: 0.2,
      dept: { lawn_mowing: 'Parks Dept.', leaf_cleanup: 'Parks Dept.', hazard_tree: 'Parks Dept.', tree_removal: 'Parks Dept.', stump_grinding: 'Parks Dept.', tree_trim: 'Public Works',
        snow_plowing: 'Highway Dept.', snow_lot: 'Highway Dept.', storm_cleanup: 'Highway Dept.', brush_chipping: 'Highway Dept.', fence_line: 'Highway Dept.', junk_removal: 'Public Works' },
      asks: {
        lawn_mowing: ['The ball field and the park strip by the library are overdue. Purchase order to follow.', 'Town green needs mowing before the weekend market.'],
        leaf_cleanup: ['Leaves are piling up at the town park and the cemetery. Needs to be clean before the first snow.'],
        hazard_tree: ['A dead tree over the playground walk has to come down. We need it done safely and fenced off.', 'Dead ash along the park path. Liability says it goes this week.'],
        tree_removal: ['Clearing for the new pavilion. The flagged trees have to go, stumps left low.'],
        stump_grinding: ['Old stumps along the sidewalk are a trip hazard. Grind them below grade.'],
        tree_trim: ['Limbs over the town hall roof and into the service line. Bucket work, please.'],
        snow_plowing: ['Fire station apron and the town hall drive: plow and salt before 7.'],
        snow_lot: ['Town hall and library lots. Plow, push the piles to the islands, salt.'],
        storm_cleanup: ['Downed trees on a town road after last night. Clear and haul.'],
        brush_chipping: ['Brush pile at the transfer station needs chipping.'],
        fence_line: ['The overgrown fence line behind the highway garage. Mulch it back to the fence.'],
        junk_removal: ['Clean-out at the old highway shed: scrap, tires, a broken plow frame.'],
      },
    },
    school: {
      name: 'Hollow Creek School District', short: 'School district', minRating: 4.3, minJobs: 16, payMul: 1.35, chance: 0.16,
      dept: { lawn_mowing: 'Facilities', leaf_cleanup: 'Facilities', hazard_tree: 'Facilities', snow_lot: 'Facilities', snow_plowing: 'Facilities', mulch_delivery: 'Facilities', sod_planting: 'Facilities', tree_removal: 'Facilities', stump_grinding: 'Facilities' },
      asks: {
        lawn_mowing: ['Athletic fields before the home game Friday. Stripe them clean.', 'The elementary school grounds are overgrown. Done before the kids are back Monday.'],
        leaf_cleanup: ['The playground and the front lawns are buried in leaves.'],
        hazard_tree: ['A dead tree by the bus loop. It has to come down before school opens.'],
        snow_lot: ['Bus loop and staff lot plowed and salted by 6:30 a.m. Buses roll at 7.'],
        snow_plowing: ['The superintendent\'s office drive and the walks. Plow and salt early.'],
        mulch_delivery: ['Fresh mulch under the playground equipment (safety surface). Bring it and spread it.'],
        sod_planting: ['Re-sod the worn goal mouths on the soccer field.'],
        tree_removal: ['Flagged trees where the new parking row goes in.'],
        stump_grinding: ['Stumps along the fence by the playground.'],
      },
    },
    state: {
      name: 'State DOT, District 4', short: 'State DOT', minRating: 4.6, minJobs: 26, payMul: 1.6, chance: 0.14,
      dept: { storm_cleanup: 'Maintenance', brush_chipping: 'Maintenance', fence_line: 'Roadside', mulching: 'Roadside', hazard_tree: 'Roadside', tree_removal: 'Roadside', lot_clearing: 'Right-of-way', woodland_clear: 'Right-of-way' },
      asks: {
        storm_cleanup: ['State route blocked by blowdowns. Clear it, haul the wood, flaggers on you.'],
        brush_chipping: ['Roadside brush cut last week is piled on the shoulder. Chip it and haul.'],
        fence_line: ['Clear the right-of-way fence line back to the wire. No damage to the fence.'],
        mulching: ['Sight-line clearing at the intersection: mulch the brush, keep the big trees.'],
        hazard_tree: ['Dead trees leaning over the state road. Traffic control is on us; the trees are on you.'],
        tree_removal: ['Right-of-way clearing for a culvert replacement. Flagged trees only.'],
        lot_clearing: ['Clearing for a park-and-ride lot. Everything inside the line goes.'],
        woodland_clear: ['Right-of-way clearing through the woods for a new turn lane.'],
      },
    },
  };
  const order = ['town', 'school', 'state'];
  const qual = (id) => { const c = HC.PUBLIC[id], r = Math.round(HC.Co.rating() * 10) / 10; return r >= c.minRating && C().jobsDone >= c.minJobs && !(C().instBan && C().instBan[id] > (C().day || 1)); };
  HC.Clients = { qual, order };

  // a call from a public client: who calls is decided when the call comes in
  const make0 = G.makeJob;
  G.makeJob = function (type, tier) {
    const j = make0.apply(this, arguments);
    if (!j || j.tract && type !== 'woodland_clear') return j;
    for (const id of order.slice().reverse()) { // the biggest client you qualify for gets the first look
      const c = HC.PUBLIC[id];
      if (!c.dept[j.type] || !qual(id) || Math.random() > c.chance) continue;
      j.inst = id;
      j.client = `${c.name} ${c.dept[j.type]}`;
      const asks = c.asks[j.type]; if (asks) j.request = HC.pick(asks);
      j.pay = Math.round(j.pay * c.payMul / 10) * 10;
      break;
    }
    return j;
  };

  // after the job: a public client that got a poor job drops you from its list for a week; a good one is noted
  const res0 = HC.UI.results;
  HC.UI.results = function (r) {
    try {
      const j = r && r.S && r.S.job, id = j && j.inst;
      if (id) {
        const c = HC.PUBLIC[id];
        C().instDone = C().instDone || {}; C().instDone[id] = (C().instDone[id] || 0) + 1;
        if (r.stars <= 2) { C().instBan = C().instBan || {}; C().instBan[id] = (C().day || 1) + 7; G.toast(`${c.name} took you off its vendor list for a week after that review.`, 'bad'); }
      }
      checkUnlocks();
    } catch (e) { console.warn(e); }
    return res0.apply(this, arguments);
  };
  function checkUnlocks() {
    const seen = C().instSeen = C().instSeen || {};
    for (const id of order) if (qual(id) && !seen[id]) {
      seen[id] = true;
      const c = HC.PUBLIC[id];
      G.toast(`${c.name} put you on its approved vendor list. Expect calls from them on the board (they pay about ${Math.round((c.payMul - 1) * 100)}% more).`, 'good');
    }
  }
  HC.Clients.checkUnlocks = checkUnlocks;
})();
