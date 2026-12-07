// Hollow Creek: hand tools ride in the truck bed. Walk to the back of a pickup, flatbed or the service truck with a
// chainsaw (or a backpack blower) in hand and press G: it goes in the bed and rides along with the truck. G at the
// tailgate takes it back out. Each bed holds a few tools, laid side by side.
'use strict';
(() => {
  const U = HC.Units, PXM = 32 / 3;
  // where tools lie in each truck's bed, in metres in the truck's own frame: along (from its centre), height of the bed
  // floor, and the side-to-side spot of the first slot (later slots go across the bed)
  HC.TOOL_BEDS = {
    truck: [-1.75, 1.02, 0.55], truck2: [-1.75, 1.02, 0.55], dually: [-1.85, 1.1, 0.5], squat: [-1.6, 1.28, 0.45],
    servicetruck: [-2.05, 1.08, 0.3],
  };
  HC.TOOL_BED_SLOTS = 4;
  const bedOf = (k) => HC.TOOL_BEDS[k] || HC.TOOL_BEDS[HC.baseOf(k)];
  // the tools in the game that can ride in a bed: chainsaws, plus anything another module registers (blowers)
  const lists = [(S) => S.saws || []];
  const allTools = (S) => lists.flatMap((f) => f(S) || []);
  // a tool's local spot in a bed: slots step across the bed, then along it
  function local(k, slot) {
    const b = bedOf(k); if (!b) return null;
    const across = [b[2], b[2] - 0.38, b[2] - 0.76, b[2] - 1.14][slot % 4], along = b[0] - Math.floor(slot / 4) * 0.5;
    return { along, side: across, h: b[1] };
  }
  function world(u, L) { // metres in the truck's frame -> sim pixels
    const c = Math.cos(u.a), s = Math.sin(u.a), lx = L.along * PXM, lz = L.side * PXM;
    return { x: u.x + c * lx - s * lz, y: u.y + s * lx + c * lz };
  }
  // the tailgate you're standing at: the truck with a tool bed whose bed is within reach
  function tailgate(op, S, reach = 44) {
    let best = null, bd = reach;
    for (const k in S.units) {
      const t = S.units[k]; if (t.hidden || t.on || !bedOf(k)) continue;
      const p = world(t, local(k, 0)), d = HC.dist(op.x, op.y, p.x, p.y);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }
  const freeSlot = (S, k) => { const used = new Set(allTools(S).filter((q) => q.bed && q.bed.u === k).map((q) => q.bed.slot)); for (let i = 0; i < HC.TOOL_BED_SLOTS; i++) if (!used.has(i)) return i; return -1; };
  const truckName = (k) => HC.EQUIP[HC.baseOf(k)].short.toLowerCase();

  // keep each stowed tool's position on its truck every frame (so everything that looks up where a tool is still works)
  function follow(S) {
    for (const q of allTools(S)) {
      if (!q.bed) continue;
      if (q.holder) { q.bed = null; continue; } // someone picked it up
      const t = S.units[q.bed.u];
      if (!t || t.hidden && !t.boarded) { if (!t) q.bed = null; continue; } // the truck was sold: it's left on the ground where it was
      const p = world(t, local(q.bed.u, q.bed.slot)); q.x = p.x; q.y = p.y; q.a = t.a + Math.PI / 2;
    }
  }
  const baseUpdate = HC.Game.update;
  HC.Game.update = function (dt) { const r = baseUpdate.apply(this, arguments); if (HC.session) follow(HC.session); return r; };

  // put a tool in the bed, or take one out; returns true if it handled the key
  HC.ToolBed = {
    bedOf, local, world, tailgate, freeSlot, follow,
    register(fn) { lists.push(fn); },
    // the hand tool this walker could take out of the bed they're standing at
    reachable(op, S) { const t = tailgate(op, S); return t ? allTools(S).filter((q) => q.bed && q.bed.u === t.kind) : []; },
    stow(op, S, q, label) {
      const t = tailgate(op, S); if (!t) return false;
      const slot = freeSlot(S, t.kind);
      if (slot < 0) { HC.Game.toast(`The ${truckName(t.kind)}'s bed is full of tools.`, 'warn'); return true; }
      q.holder = null; q.bed = { u: t.kind, slot }; follow(S);
      HC.Audio.drop();
      HC.Game.toast(`${label} is in the bed of the ${truckName(t.kind)}. It rides along; G at the tailgate takes it back out.`);
      return true;
    },
    take(op, q, label, S) {
      const t = S.units[q.bed.u]; q.bed = null; q.holder = op.kind;
      HC.Audio.pick();
      HC.Game.toast(`Took the ${label.toLowerCase()} out of the ${t ? truckName(t.kind) : 'truck'}.`);
    },
  };

  // G on foot with the saw in hand at a tailgate stows it; G at a tailgate with empty hands takes a saw out
  const baseGrab = U.sawGrab;
  U.sawGrab = function (u, S) {
    const L = S.saws || [], held = L.find((q) => q.holder === u.kind);
    if (held) { if (HC.ToolBed.stow(u, S, held, 'The chainsaw')) return; return baseGrab.apply(this, arguments); }
    if (HC.Blowers && HC.Blowers.held(u, S)) return; // hands full with a blower
    const inBed = HC.ToolBed.reachable(u, S).find((q) => L.includes(q));
    if (inBed) return HC.ToolBed.take(u, inBed, 'Chainsaw', S);
    // a stowed saw isn't on the ground: don't let a bed saw be grabbed from beside the truck by the plain pick-up
    const free = L.filter((q) => !q.bed);
    if (!free.length && L.length) return HC.Game.toast('The chainsaw is in a truck bed. Walk to the tailgate and press G.');
    return baseGrab.apply(this, arguments);
  };
  const baseHint = U.hint;
  U.hint = function (u, S) {
    const h = baseHint.apply(this, arguments);
    if (!u || !HC.EQUIP[u.kind] || HC.EQUIP[u.kind].move !== 'walk') return h;
    const L = S.saws || [], held = L.find((q) => q.holder === u.kind), t = tailgate(u, S);
    if (held && t) return `G: put the chainsaw in the bed of the ${truckName(t.kind)}. ${h || ''}`.trim();
    if (!held && t && HC.ToolBed.reachable(u, S).some((q) => L.includes(q))) return `G: take the chainsaw out of the ${truckName(t.kind)}. ${h || ''}`.trim();
    return h;
  };
})();
