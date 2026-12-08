// Dirt Sandbox: a blank test site for dirt physics before it goes into Hollow Creek.
//
// The ground is a height field of 0.25 m cells, in metres throughout. Each cell is a soil column:
//   - in-place (bank) ground in three layers: topsoil, clay-loam subsoil, and weathered shale below that.
//   - on top of it, any fill that's been placed. The fill keeps its bank volume and its physical depth, so we always
//     know how loose or how compacted it is, plus what it's made of (topsoil / subsoil / rock fractions).
// The numbers are textbook earthmoving values: bank densities, swell when dug, shrink when compacted, angles of repose,
// and specific cutting resistance. Machines push with the traction their weight and running gear can give, so a
// dozer stalls in rock, tires spin in wet clay, and a loaded truck ruts soft fill. Compaction comes from tracks,
// tires and the roller, pass by pass, and depends on lift thickness and moisture, the way real fill behaves.
'use strict';
(() => {
  const N = 256, CS = 0.25, SIZE = N * CS, HALF = SIZE / 2, AREA = CS * CS, GRAV = 9.81, DEG = Math.PI / 180;
  // rho: bank density t/m³; swell: loose / bank volume; comp: compacted / bank volume; repose: loose pile angle;
  // face: steepest a cut face stands short term; kc: specific cutting resistance, kPa
  const MAT = {
    t: { name: 'Topsoil', rho: 1.45, swell: 1.40, comp: 1.00, repose: 35, face: 45, kc: 45, col: [0.30, 0.22, 0.15] },
    s: { name: 'Clay loam subsoil', rho: 1.90, swell: 1.27, comp: 0.90, repose: 37, face: 63, kc: 100, col: [0.66, 0.47, 0.30] },
    r: { name: 'Weathered shale', rho: 2.25, swell: 1.45, comp: 1.15, repose: 40, face: 80, kc: 1500, col: [0.49, 0.48, 0.47] },
  };
  const KC_LOOSE = 12; // kPa: shoving loose fill
  // moisture: angle changes, compaction efficiency and the best compaction it allows (the Proctor curve), traction,
  // and the bed angle where a truck load starts to slide
  const MOIST = [
    { name: 'Dry (8%)', repose: -3, face: 0, compEff: 0.45, cMax: 0.93, muT: 0.90, muW: 0.70, sink: 0, tint: 1.1, dumpAt: 0.52 },
    { name: 'Optimum (15%)', repose: 3, face: 0, compEff: 1.0, cMax: 1.0, muT: 0.85, muW: 0.62, sink: 0, tint: 1.0, dumpAt: 0.55 },
    { name: 'Wet (24%)', repose: -8, face: -15, compEff: 0.4, cMax: 0.86, muT: 0.55, muW: 0.36, sink: 1, tint: 0.74, dumpAt: 0.68 },
  ];
  let moistK = 1, MO = MOIST[1];
  const TANR = {}, TANF = {};
  function setMoist(k) {
    moistK = k; MO = MOIST[k];
    for (const m of 'tsr') { const rep = MAT[m].repose + MO.repose; TANR[m] = Math.tan(rep * DEG); TANF[m] = Math.tan(Math.max(rep + 3, MAT[m].face + MO.face) * DEG); }
    dirtyAllRender();
  }

  const H = new Float32Array(N * N), FD = new Float32Array(N * N), FB = new Float32Array(N * N), FT = new Float32Array(N * N), FR = new Float32Array(N * N);
  const TOPB = new Float32Array(N * N), ROCK = new Float32Array(N * N), D = new Uint8Array(N * N);
  const TARGET = { x0: -16, x1: 0, z0: -9, z1: 3, y: 0 };
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const idx = (cx, cz) => cz * N + cx;
  const cellX = (x) => clamp(Math.floor((x + HALF) / CS), 0, N - 1), cellZ = cellX;
  const cellAt = (x, z) => idx(cellX(x), cellZ(z));
  const cc = (c) => (c + 0.5) * CS - HALF; // cell index -> centre coordinate
  function heightAt(x, z) {
    const fx = clamp((x + HALF) / CS - 0.5, 0, N - 1.001), fz = clamp((z + HALF) / CS - 0.5, 0, N - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = H[idx(ix, iz)], b = H[idx(ix + 1, iz)], c = H[idx(ix, iz + 1)], d = H[idx(ix + 1, iz + 1)];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  const matAt = (i, y) => (y > TOPB[i] ? 't' : y > ROCK[i] ? 's' : 'r');

  // ---------- material packets: bank m³ of each material ----------
  const P0 = () => ({ t: 0, s: 0, r: 0 });
  const pVol = (p) => p.t + p.s + p.r;
  const pLoose = (p) => p.t * MAT.t.swell + p.s * MAT.s.swell + p.r * MAT.r.swell;
  const pMass = (p) => p.t * MAT.t.rho + p.s * MAT.s.rho + p.r * MAT.r.rho;
  const pAdd = (a, b) => { a.t += b.t; a.s += b.s; a.r += b.r; return a; };
  const pClear = (p) => { p.t = p.s = p.r = 0; return p; };
  function pSplit(p, k) { const o = { t: p.t * k, s: p.s * k, r: p.r * k }; p.t -= o.t; p.s -= o.s; p.r -= o.r; return o; } // take fraction k out

  // fill mix in a cell
  const fsub = (i) => Math.max(0, 1 - FT[i] - FR[i]);
  const mixSwell = (i) => FT[i] * MAT.t.swell + FR[i] * MAT.r.swell + fsub(i) * MAT.s.swell;
  const mixComp = (i) => FT[i] * MAT.t.comp + FR[i] * MAT.r.comp + fsub(i) * MAT.s.comp;
  function compIdx(i) { // 0 = just dumped, 1 = as dense as it gets at optimum moisture
    if (FD[i] <= 1e-5 || FB[i] <= 1e-7) return 1;
    const sw = mixSwell(i), cf = mixComp(i);
    return clamp((sw - FD[i] / FB[i]) / (sw - cf), 0, 1);
  }

  // ---------- the site ----------
  let seed = 1, dug = 0;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  let SP = null; // the site's terrain phases: the land around the site keeps rolling the same way
  const landH = (x, z) => { const p = SP; return 0.9 * Math.sin(x * 0.07 + p[0]) + 0.7 * Math.cos(z * 0.06 + p[1]) + 0.25 * Math.sin((x + z) * 0.18 + p[2]) + 0.05 * Math.sin(x * 0.9 + p[3]) * Math.cos(z * 0.8 + p[4]) + Math.max(-HALF, Math.min(HALF, z)) * 0.03; };
  function newSite(fixedSeed) {
    seed = fixedSeed || 1 + Math.floor(Math.random() * 1e6);
    const p = []; for (let k = 0; k < 9; k++) p.push(rnd() * 6.28);
    SP = p;
    const LX = 16, LZ = -13; // a shale ledge close under the surface: rip it first
    for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) {
      const x = cc(cx), z = cc(cz), i = idx(cx, cz);
      const h = 0.9 * Math.sin(x * 0.07 + p[0]) + 0.7 * Math.cos(z * 0.06 + p[1]) + 0.25 * Math.sin((x + z) * 0.18 + p[2]) + 0.05 * Math.sin(x * 0.9 + p[3]) * Math.cos(z * 0.8 + p[4]) + z * 0.03;
      H[i] = h;
      const near = smooth((Math.hypot(x - LX, z - LZ) - 3.5) / 7); // 0 on the ledge, 1 away from it
      const td = 0.22 + 0.14 * (0.5 + 0.5 * Math.sin(x * 0.21 + p[5]) * Math.cos(z * 0.17 + p[6]));
      TOPB[i] = h - (0.12 + (td - 0.12) * near); // thin soil over the outcrop
      const rd = 1.6 + 1.2 * (0.5 + 0.5 * Math.sin(x * 0.05 + p[7]) * Math.cos(z * 0.07 + p[8]));
      ROCK[i] = Math.min(h - (0.28 + (rd - 0.28) * near), TOPB[i] - 0.06);
    }
    FD.fill(0); FB.fill(0); FT.fill(0); FR.fill(0); D.fill(0); dug = 0;
    TARGET.y = balancedGrade();
    $('i-target').textContent = TARGET.y.toFixed(2) + ' m';
    for (const m of machines) m.reset();
    actA.fill(0); actB.fill(0);
    dirtyAllRender(); buildPadLine(); buildSurround();
  }
  function forPad(f) {
    const a0 = cellX(TARGET.x0), a1 = cellX(TARGET.x1), b0 = cellZ(TARGET.z0), b1 = cellZ(TARGET.z1);
    for (let cz = b0; cz < b1; cz++) for (let cx = a0; cx < a1; cx++) f(idx(cx, cz), cx, cz);
  }
  // pad grade where the subsoil cut, once compacted, fills the low side (topsoil is stripped and stockpiled, never used as fill)
  function balancedGrade() {
    let lo = 1e9, hi = -1e9; forPad((i) => { lo = Math.min(lo, TOPB[i]); hi = Math.max(hi, TOPB[i]); });
    for (let k = 0; k < 40; k++) {
      const y = (lo + hi) / 2; let cut = 0, fill = 0;
      forPad((i) => { const e = TOPB[i] - y; if (e > 0) cut += e; else fill -= e; });
      if (cut * MAT.s.comp > fill) lo = y; else hi = y;
    }
    return Math.round(((lo + hi) / 2) * 20) / 20;
  }

  // ---------- moving soil ----------
  // take soil off a cell down to height y (fill first, then the bank layers); adds it to packet p; returns bank m³
  function takeFrom(i, y, maxBank, p) {
    let h = H[i]; if (h <= y + 1e-6 || maxBank <= 0) return 0;
    let got = 0;
    if (FD[i] > 1e-6) {
      const ratio = FD[i] / Math.max(1e-7, FB[i]);
      let dd = Math.min(h - y, FD[i]), bank = (dd / ratio) * AREA;
      if (bank > maxBank) { bank = maxBank; dd = (bank / AREA) * ratio; }
      const ft = FT[i], fr = FR[i];
      p.t += bank * ft; p.r += bank * fr; p.s += bank * Math.max(0, 1 - ft - fr);
      FD[i] -= dd; FB[i] -= bank / AREA; if (FD[i] < 1e-5 || FB[i] < 1e-7) { FD[i] = 0; FB[i] = 0; FT[i] = 0; FR[i] = 0; }
      h -= dd; got += bank;
    }
    if (FD[i] === 0 && got < maxBank - 1e-9 && h > y + 1e-6) {
      const dd = Math.min(h - y, (maxBank - got) / AREA), tb = TOPB[i], rk = ROCK[i], lo = h - dd;
      const seg = (a, b) => Math.max(0, Math.min(h, a) - Math.max(lo, b));
      p.t += seg(1e9, tb) * AREA; p.s += seg(tb, rk) * AREA; p.r += seg(rk, -1e9) * AREA;
      h = lo; got += dd * AREA; dug += dd * AREA;
    }
    H[i] = h; D[i] = 1; wake(i);
    return got;
  }
  // put a packet on a cell as loose fill (it swells as it lands)
  function addTo(i, p) {
    const v = pVol(p); if (v <= 1e-10) return;
    const b = v / AREA, fb = FB[i], nb = fb + b;
    FT[i] = (FT[i] * fb + p.t / AREA) / nb; FR[i] = (FR[i] * fb + p.r / AREA) / nb;
    const dd = pLoose(p) / AREA; FD[i] += dd; FB[i] = nb; H[i] += dd; D[i] = 1; wake(i);
  }
  // a bucket, a bed or a blade end letting go: a small cone of loose soil
  function dropSpread(x, z, p, r) {
    if (pVol(p) <= 1e-10) return;
    const c0 = cellX(x - r), c1 = cellX(x + r), z0 = cellZ(z - r), z1 = cellZ(z + r), cells = [];
    let ws = 0;
    for (let cz = z0; cz <= z1; cz++) for (let cx = c0; cx <= c1; cx++) { const d = Math.hypot(cc(cx) - x, cc(cz) - z) / r; if (d < 1) { const w = 1 - d; cells.push(idx(cx, cz), w); ws += w; } }
    if (!cells.length) { addTo(cellAt(x, z), p); pClear(p); return; }
    for (let k = 0; k < cells.length; k += 2) { const w = cells[k + 1] / ws; addTo(cells[k], { t: p.t * w, s: p.s * w, r: p.r * w }); }
    pClear(p);
  }
  // compaction under a tire, track or drum: each pass closes part of the gap to the densest this moisture allows
  function compactCell(i, k) {
    if (FD[i] < 0.004) return 0;
    const sw = mixSwell(i), cf = mixComp(i), fb = FB[i], c = clamp((sw - FD[i] / fb) / (sw - cf), 0, 1), cm = MO.cMax;
    if (c >= cm) return 0;
    const nd = fb * (sw - (c + (cm - c) * k) * (sw - cf)), drop = FD[i] - nd;
    FD[i] = nd; H[i] -= drop; wake(i);
    return drop;
  }

  // ---------- slumping: block-scheduled, 8 neighbours so piles come out round ----------
  const BS = 16, NBK = N / BS;
  let actA = new Uint8Array(NBK * NBK), actB = new Uint8Array(NBK * NBK);
  const rdirty = new Uint8Array(NBK * NBK);
  function wake(i) {
    const cx = i % N, cz = (i / N) | 0, bx = (cx / BS) | 0, bz = (cz / BS) | 0, lx = cx - bx * BS, lz = cz - bz * BS;
    const x0 = lx === 0 && bx > 0 ? bx - 1 : bx, x1 = lx === BS - 1 && bx < NBK - 1 ? bx + 1 : bx;
    const z0 = lz === 0 && bz > 0 ? bz - 1 : bz, z1 = lz === BS - 1 && bz < NBK - 1 ? bz + 1 : bz;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { actB[z * NBK + x] = 1; rdirty[z * NBK + x] = 1; }
  }
  const NB8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  const slP = P0();
  function slumpCell(cx, cz) {
    const i = idx(cx, cz);
    let lim, rate;
    if (FD[i] > 0.02) { // fill on top: loose slides at its angle of repose, compacted fill stands a little steeper
      const ft = FT[i], fr = FR[i], f2 = Math.max(0, 1 - ft - fr), c = compIdx(i);
      const rep = ft * TANR.t + f2 * TANR.s + fr * TANR.r, face = ft * TANF.t + f2 * TANF.s + fr * TANF.r;
      lim = rep + (face - rep) * c * 0.6; rate = 0.11;
    } else { lim = TANF[matAt(i, H[i] - 0.01)]; rate = 0.025; } // a bank face crumbles slowly
    let moved = 0;
    for (const [dx, dz, df] of NB8) {
      const j = idx(cx + dx, cz + dz), d = H[i] - H[j], L = lim * CS * df;
      if (d <= L + 1e-4) continue;
      const m = ((d - L) * rate) / df;
      pClear(slP); takeFrom(i, H[i] - m, 1e9, slP); addTo(j, slP); moved += m;
    }
    return moved;
  }
  function settle(passes) {
    for (let it = 0; it < passes; it++) {
      const t = actA; actA = actB; actB = t; actB.fill(0);
      let any = false;
      for (let b = 0; b < NBK * NBK; b++) {
        if (!actA[b]) continue; any = true;
        const bx = (b % NBK) * BS, bz = ((b / NBK) | 0) * BS;
        let moved = 0;
        for (let cz = Math.max(1, bz); cz < Math.min(N - 1, bz + BS); cz++) for (let cx = Math.max(1, bx); cx < Math.min(N - 1, bx + BS); cx++) moved += slumpCell(cx, cz);
        if (moved > 1e-5) actB[b] = 1;
      }
      if (!any) break;
    }
  }
  function relaxBox(x0, x1, z0, z1, passes) { // extra settling right at a blade so the roll forms as it's pushed
    const a0 = Math.max(1, cellX(x0)), a1 = Math.min(N - 2, cellX(x1)), b0 = Math.max(1, cellZ(z0)), b1 = Math.min(N - 2, cellZ(z1));
    for (let it = 0; it < passes; it++) for (let cz = b0; cz <= b1; cz++) for (let cx = a0; cx <= a1; cx++) slumpCell(cx, cz);
  }

  // ---------- a cutting edge moving through the ground (blade, loader bucket, mini-ex blade) ----------
  // The edge occupies the strip just behind its face from edgeY up to topY: soil there is cut and shoved ahead of the
  // face (or behind it when backing up: back-dragging). A bucket takes it in until it's heaped. Whatever rises above
  // the top of the blade spills over the back. Returns the push the machine has to make, kN.
  const ewP = P0();
  function edgeWork(o) {
    const fx = o.fx, fz = o.fz, rx = -fz, rz = fx, ext = o.hw + 0.4;
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
    for (const [u, v] of [[-o.back - CS * 1.5, -ext], [-o.back - CS * 1.5, ext], [3.0, -ext], [3.0, ext]]) { const X = o.x + fx * u + rx * v, Z = o.z + fz * u + rz * v; mnx = Math.min(mnx, X); mxx = Math.max(mxx, X); mnz = Math.min(mnz, Z); mxz = Math.max(mxz, Z); }
    const a0 = cellX(mnx), a1 = cellX(mxx), b0 = cellZ(mnz), b1 = cellZ(mxz);
    let force = 0, pileT = 0, mat = '', matD = 0, moved = 0, refS = 0, refN = 0;
    // the ground the roll is heading onto, so only what's heaped above it counts as the load on the blade
    for (let cz = b0; cz <= b1; cz++) for (let cx = a0; cx <= a1; cx++) {
      const X = cc(cx) - o.x, Z = cc(cz) - o.z, u = X * fx + Z * fz, v = X * rx + Z * rz;
      if (u > 2.4 && u <= 3.0 && Math.abs(v) <= o.hw) { refS += H[idx(cx, cz)]; refN++; }
    }
    const ref = Math.max(o.edgeY, refN ? refS / refN : o.edgeY);
    // read: what's right ahead of the face (cutting resistance) and the pile it's rolling (friction)
    for (let cz = b0; cz <= b1; cz++) for (let cx = a0; cx <= a1; cx++) {
      const X = cc(cx) - o.x, Z = cc(cz) - o.z, u = X * fx + Z * fz, v = X * rx + Z * rz;
      if (u <= 0 || u > 2.0 || Math.abs(v) > o.hw + 0.3) continue;
      const i = idx(cx, cz), h = H[i], bt = h - FD[i];
      if (u <= CS && Math.abs(v) <= o.hw) {
        const bank = Math.max(0, Math.min(bt, o.topY) - o.edgeY), fill = Math.max(0, Math.min(h, o.topY) - Math.max(bt, o.edgeY));
        if (bank > 0) { const m = matAt(i, Math.max(o.edgeY, bt - bank / 2)); force += bank * CS * MAT[m].kc; if (bank > matD) { matD = bank; mat = m; } }
        if (fill > 0) { force += fill * CS * KC_LOOSE; if (!mat) mat = 'f'; }
      }
      const f = Math.min(FD[i], h - ref); if (f > 0) pileT += f * AREA * (FB[i] / Math.max(1e-6, FD[i])) * 1.85;
    }
    force += pileT * GRAV * 0.55; // soil sliding on soil
    // cut and shove
    const dep = o.dir > 0 ? CS * 1.05 : -(o.back + CS * 1.05);
    for (let cz = b0; cz <= b1; cz++) for (let cx = a0; cx <= a1; cx++) {
      const X = cc(cx) - o.x, Z = cc(cz) - o.z, u = X * fx + Z * fz, v = X * rx + Z * rz;
      if (u > 0 || u < -o.back || Math.abs(v) > o.hw) continue;
      const i = idx(cx, cz); if (H[i] <= o.edgeY + 1e-4) continue;
      pClear(ewP); moved += takeFrom(i, o.edgeY, 1e9, ewP);
      if (o.bucket && o.dir > 0) { // a bucket fills until it's heaped
        const room = o.bucket.capL - pLoose(o.bucket.p), l = pLoose(ewP);
        if (room > 0 && l > 0) pAdd(o.bucket.p, pSplit(ewP, Math.min(1, room / l)));
      }
      if (pVol(ewP) > 0) addTo(cellAt(o.x + fx * dep + rx * v, o.z + fz * dep + rz * v), ewP);
    }
    if (o.dir > 0) { // over the top
      for (let cz = b0; cz <= b1; cz++) for (let cx = a0; cx <= a1; cx++) {
        const X = cc(cx) - o.x, Z = cc(cz) - o.z, u = X * fx + Z * fz, v = X * rx + Z * rz;
        if (u <= 0 || u > CS * 1.6 || Math.abs(v) > o.hw) continue;
        const i = idx(cx, cz); if (H[i] <= o.topY + 0.05) continue;
        pClear(ewP); moved += takeFrom(i, o.topY, 1e9, ewP);
        addTo(cellAt(o.x - fx * (o.back + CS * 1.1) + rx * v, o.z - fz * (o.back + CS * 1.1) + rz * v), ewP);
      }
    }
    if (moved > 0) { const R = o.hw + 1.4; relaxBox(o.x - R, o.x + R, o.z - R, o.z + R, 2); }
    o.pileT = pileT; o.mat = mat;
    return force;
  }

  // ---------- renderer ----------
  const canvas = $('c');
  let renderer = null; // the plainest settings the browser will accept
  for (const o of [{ antialias: true }, { antialias: false }, { antialias: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: false }]) { try { renderer = new THREE.WebGLRenderer(Object.assign({ canvas }, o)); break; } catch (e) { /* next */ } }
  if (!renderer) { document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;display:grid;place-items:center;background:#1e3418;color:#f2e6c9;font:16px/1.5 sans-serif;padding:20px;text-align:center"><div><h2>Your browser turned off 3D graphics</h2><p>Restart the browser (update it if it asks), and make sure Settings, System, "Use graphics acceleration" is on.</p></div></div>'); return; }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9c0d2'); scene.fog = new THREE.Fog('#a9c0d2', 80, 190);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  scene.add(new THREE.HemisphereLight('#dfeaf5', '#5a4a36', 0.65));
  const sun = new THREE.DirectionalLight('#fff3dc', 1.6);
  sun.position.set(30, 50, 20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 }); sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  // grain: a small tiling noise texture multiplied over the vertex colours, so soil reads as soil up close
  function grainTexture() {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S);
    let s2 = 7; const r2 = () => { s2 = (s2 * 16807) % 2147483647; return s2 / 2147483647; };
    const bn = new Float32Array(S * S); for (let k = 0; k < S * S; k++) bn[k] = r2();
    const at = (x, y) => bn[((y + S) % S) * S + ((x + S) % S)];
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const blur = (at(x, y) * 4 + at(x + 1, y) + at(x - 1, y) + at(x, y + 1) + at(x, y - 1)) / 8;
      let v = 0.86 + (blur - 0.5) * 0.22 + (at(x, y) - 0.5) * 0.12;
      if (at(x + 3, y + 5) > 0.985) v -= 0.18; // the odd pebble shadow
      if (at(x + 7, y + 2) > 0.99) v += 0.14; // and a light stone
      const k = (y * S + x) * 4, b = Math.round(clamp(v, 0, 1) * 255);
      img.data[k] = img.data[k + 1] = img.data[k + 2] = b; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
    return t;
  }
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), uv = new Float32Array(N * N * 2), ind = [];
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) { const i = idx(cx, cz); pos[i * 3] = cc(cx); pos[i * 3 + 2] = cc(cz); uv[i * 2] = cc(cx) / 2.5; uv[i * 2 + 1] = cc(cz) / 2.5; }
  for (let cz = 0; cz < N - 1; cz++) for (let cx = 0; cx < N - 1; cx++) { const a = idx(cx, cz), b = a + 1, c = a + N, d = c + 1; ind.push(a, c, b, b, c, d); }
  geo.setIndex(ind);
  const aPos = new THREE.BufferAttribute(pos, 3), aNor = new THREE.BufferAttribute(nor, 3), aCol = new THREE.BufferAttribute(col, 3);
  for (const a of [aPos, aNor, aCol]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos); geo.setAttribute('normal', aNor); geo.setAttribute('color', aCol); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), SIZE);
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: grainTexture(), roughness: 0.97, metalness: 0 }));
  ground.receiveShadow = true; scene.add(ground);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.MeshStandardMaterial({ color: new THREE.Color('#5d8a3e').convertSRGBToLinear(), roughness: 1 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -6; apron.receiveShadow = true; scene.add(apron);
  // the field around the site: the same rolling ground carried on out to the fog, meeting the site's edge, with a short
  // earth skirt under the seam (the site used to float as a slab above a flat green floor)
  let surround = null;
  function buildSurround() {
    if (surround) { scene.remove(surround); surround.traverse((o) => o.geometry && o.geometry.dispose()); }
    surround = new THREE.Group(); scene.add(surround);
    const E = HALF - CS / 2, xs = [];
    for (let v = -160; v < -E - 6; v += 8) xs.push(v);
    xs.push(-E - 4); for (let k = 0; k <= 32; k++) xs.push(-E + (2 * E) * k / 32); xs.push(E + 4);
    for (let v = Math.ceil((E + 6) / 8) * 8; v <= 160; v += 8) xs.push(v);
    const n = xs.length, pos = [], col = [], uvs = [], ind = [], lin = (r, g, b) => [r ** 2.2, g ** 2.2, b ** 2.2], g0 = lin(0.31, 0.49, 0.20), g1 = lin(0.335, 0.525, 0.205); // the site's own turf colour, stored linear like it
    const inside = (v) => v > -E + 1e-6 && v < E - 1e-6;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = xs[i], z = xs[j], c = (Math.sin(x * 0.11) * Math.cos(z * 0.09) > 0.2 ? g1 : g0);
      pos.push(x, landH(x, z) - 0.02, z); col.push(...c); uvs.push(x / 2.5, z / 2.5);
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      if (inside((xs[i] + xs[i + 1]) / 2) && inside((xs[j] + xs[j + 1]) / 2)) continue; // the site itself
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1; ind.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); geo.setIndex(ind); geo.computeVertexNormals();
    const field = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: ground.material.map, roughness: 0.97 })); field.receiveShadow = true; surround.add(field);
    // the skirt: a band of subsoil hanging under each site edge
    const sp = [], si = [];
    const edge = (x0, z0, x1, z1) => { for (let k = 0; k <= 128; k++) { const t = k / 128, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, h = landH(x, z); sp.push(x, h, z, x, h - 1.2, z); if (k) { const b = sp.length / 3 - 4; si.push(b, b + 1, b + 2, b + 2, b + 1, b + 3); } } };
    edge(-E, -E, E, -E); edge(E, -E, E, E); edge(E, E, -E, E); edge(-E, E, -E, -E);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setIndex(si); sg.computeVertexNormals();
    surround.add(new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: new THREE.Color('#6b5236').convertSRGBToLinear(), roughness: 1, side: THREE.DoubleSide })));
  }
  const padLine = new THREE.Group(); scene.add(padLine);
  function buildPadLine() {
    padLine.clear();
    const stake = new THREE.MeshStandardMaterial({ color: '#d9c39a' }), flag = new THREE.MeshStandardMaterial({ color: '#ff5a8a' });
    const corners = [[TARGET.x0, TARGET.z0], [TARGET.x1, TARGET.z0], [TARGET.x1, TARGET.z1], [TARGET.x0, TARGET.z1]], pts = [];
    for (const [x, z] of corners) {
      const y = heightAt(x, z), s = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.2, 0.05), stake); s.position.set(x, y + 0.45, z); s.castShadow = true; padLine.add(s);
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.06), flag); f.position.set(x, y + 1.0, z); padLine.add(f);
      pts.push(new THREE.Vector3(x, TARGET.y + 0.02, z));
    }
    pts.push(pts[0].clone());
    padLine.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ff5a8a' })));
  }

  let view = 0; // 0 normal, 1 grade, 2 compaction
  function dirtyAllRender() { rdirty.fill(1); }
  const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const inPad = (x, z) => x >= TARGET.x0 && x < TARGET.x1 && z >= TARGET.z0 && z < TARGET.z1;
  function colourCell(i, cx, cz, ny, out) {
    const v = hash(cx, cz), v2 = hash(cz + 911, cx + 37);
    let r, g, b;
    const bt = H[i] - FD[i], m = matAt(i, bt - 0.01), mc = MAT[m].col;
    if (!D[i]) { r = 0.30 + v * 0.05; g = 0.47 + v * 0.07; b = 0.20; if (v > 0.93) { r += 0.08; g += 0.06; } if (v2 > 0.96) { r -= 0.05; g -= 0.06; } }
    else { // exposed bank: the layer at the surface, darker right at a layer change so the strata show in a cut
      r = mc[0] + (v - 0.5) * 0.05; g = mc[1] + (v - 0.5) * 0.04; b = mc[2] + (v - 0.5) * 0.03;
      if (Math.abs(bt - TOPB[i]) < 0.05 || Math.abs(bt - ROCK[i]) < 0.05) { r *= 0.9; g *= 0.9; b *= 0.9; }
      if (m === 'r' && v2 > 0.7) { r += 0.05; g += 0.05; b += 0.05; } // shale flakes
      r -= (1 - ny) * 0.12; g -= (1 - ny) * 0.1; b -= (1 - ny) * 0.07;
    }
    if (FD[i] > 0.003) { // fill on top: its own mix; loose is darker and lumpy, compacted is smoother and lighter
      const ft = FT[i], fr = FR[i], f2 = Math.max(0, 1 - ft - fr), c = compIdx(i);
      let fr2 = MAT.t.col[0] * ft + MAT.s.col[0] * f2 + MAT.r.col[0] * fr, fg = MAT.t.col[1] * ft + MAT.s.col[1] * f2 + MAT.r.col[1] * fr, fb = MAT.t.col[2] * ft + MAT.s.col[2] * f2 + MAT.r.col[2] * fr;
      const lump = (v - 0.5) * (0.16 - c * 0.12), dark = 0.82 + c * 0.2;
      fr2 = fr2 * dark + lump; fg = fg * dark + lump * 0.8; fb = fb * dark + lump * 0.6;
      const w = Math.min(1, FD[i] / 0.06);
      r += (fr2 - r) * w; g += (fg - g) * w; b += (fb - b) * w;
    }
    if (D[i]) { r *= MO.tint; g *= MO.tint; b *= MO.tint; }
    if (view === 1 && inPad(cc(cx), cc(cz))) {
      const e = H[i] - TARGET.y;
      if (Math.abs(e) <= 0.05) { r = 0.42; g = 0.78; b = 0.36; } else if (e > 0) { const t = Math.min(1, e / 1.2); r = 0.85; g = 0.45 - t * 0.25; b = 0.35 - t * 0.2; } else { const t = Math.min(1, -e / 1.2); r = 0.35 - t * 0.2; g = 0.6 - t * 0.2; b = 0.9; }
      if (bt > TOPB[i] + 0.02) { r = r * 0.55 + 0.14; g = g * 0.55 + 0.09; b = b * 0.55 + 0.05; } // topsoil still in place: a brown cast
    } else if (view === 2 && FD[i] > 0.01) {
      const c = compIdx(i); if (c >= 0.9) { r = 0.42; g = 0.78; b = 0.36; } else { r = 0.9; g = 0.3 + c * 0.55; b = 0.25; }
    }
    out[0] = r; out[1] = g; out[2] = b;
  }
  const cOut = [0, 0, 0];
  function upload() {
    let zmin = N, zmax = -1;
    for (let b = 0; b < NBK * NBK; b++) {
      if (!rdirty[b]) continue; rdirty[b] = 0;
      const bx = (b % NBK) * BS, bz = ((b / NBK) | 0) * BS;
      zmin = Math.min(zmin, bz); zmax = Math.max(zmax, bz + BS - 1);
      for (let cz = bz; cz < bz + BS; cz++) for (let cx = bx; cx < bx + BS; cx++) {
        const i = idx(cx, cz); pos[i * 3 + 1] = H[i];
        const hl = H[idx(Math.max(0, cx - 1), cz)], hr = H[idx(Math.min(N - 1, cx + 1), cz)], hd = H[idx(cx, Math.max(0, cz - 1))], hu = H[idx(cx, Math.min(N - 1, cz + 1))];
        let nx = hl - hr, ny = 2 * CS, nz = hd - hu; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        nor[i * 3] = nx; nor[i * 3 + 1] = ny; nor[i * 3 + 2] = nz;
        colourCell(i, cx, cz, ny, cOut);
        col[i * 3] = Math.max(0, cOut[0]) ** 2.2; col[i * 3 + 1] = Math.max(0, cOut[1]) ** 2.2; col[i * 3 + 2] = Math.max(0, cOut[2]) ** 2.2; // picked in sRGB, stored linear
      }
    }
    if (zmax < 0) return;
    const start = zmin * N * 3, count = (zmax - zmin + 1) * N * 3;
    for (const a of [aPos, aNor, aCol]) { a.updateRange.offset = start; a.updateRange.count = count; a.needsUpdate = true; }
  }

  // ---------- model parts ----------
  const MATS = {};
  const M = (c, r = 0.7, m = 0.1) => MATS[c + r + m] || (MATS[c + r + m] = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }));
  const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };
  const cyl = (r, l, mat, x, y, z, ax = 'z', seg = 18) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, seg), mat); if (ax === 'z') o.rotation.x = Math.PI / 2; else if (ax === 'x') o.rotation.z = Math.PI / 2; o.position.set(x, y, z); o.castShadow = true; return o; };
  const BLK = M('#24262a', 0.85), STEEL = M('#6f747a', 0.45, 0.6), GLASS = M('#26343d', 0.15, 0.4), DIRT = M('#5e4128', 1), TIRE = M('#1d1e20', 0.92), RIM = M('#b9b3a4', 0.5, 0.4);
  const fwd = (a) => new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
  const rgt = (a) => new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  function trackSet(len, w, gauge, h) {
    const g = new THREE.Group();
    for (const s of [1, -1]) {
      const z = s * gauge / 2;
      g.add(box(len - h, h, w, BLK, 0, h / 2, z));
      g.add(cyl(h / 2, w, BLK, len / 2 - h / 2, h / 2, z), cyl(h / 2, w, BLK, -len / 2 + h / 2, h / 2, z));
      g.add(cyl(h * 0.36, w * 1.03, STEEL, len / 2 - h / 2, h / 2, z), cyl(h * 0.33, w * 1.03, STEEL, -len / 2 + h / 2, h / 2, z));
      const nr = Math.max(2, Math.round(len / 0.5));
      for (let k = 0; k < nr; k++) g.add(cyl(h * 0.17, w * 0.5, STEEL, -len / 2 + h * 0.8 + k * (len - h * 1.6) / (nr - 1), h * 0.22, z));
      const ng = Math.round(len / 0.2);
      for (let k = 0; k < ng; k++) g.add(box(0.05, 0.04, w * 1.02, BLK, -len / 2 + h / 2 + k * (len - h) / (ng - 1), h + 0.015, z)); // grousers
    }
    g.add(box(len * 0.75, h * 0.45, Math.max(0.1, gauge - w), STEEL, 0, h * 0.6, 0));
    return g;
  }
  function wheel(r, w, x, z, g) {
    g.add(cyl(r, w, TIRE, x, r, z, 'z', 24), cyl(r * 0.55, w * 1.04, RIM, x, r, z, 'z', 14));
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, t = box(r * 0.12, r * 0.2, w * 0.98, TIRE, x + Math.cos(a) * r * 0.97, r + Math.sin(a) * r * 0.97, z); t.rotation.z = a; g.add(t); } // lugs
  }
  function cab(g, w, h, d, x, y, paint, cz = 0) { // a ROPS cab with glass on all four sides
    g.add(box(d, 0.06, w, paint, x, y + h, cz));
    for (const [px, pz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(box(0.07, h, 0.07, BLK, x + px * (d / 2 - 0.04), y + h / 2, cz + pz * (w / 2 - 0.04)));
    g.add(box(0.03, h * 0.85, w - 0.12, GLASS, x + d / 2 - 0.03, y + h * 0.5, cz), box(0.03, h * 0.85, w - 0.12, GLASS, x - d / 2 + 0.03, y + h * 0.5, cz));
    g.add(box(d - 0.12, h * 0.85, 0.03, GLASS, x, y + h * 0.5, cz + w / 2 - 0.03), box(d - 0.12, h * 0.85, 0.03, GLASS, x, y + h * 0.5, cz - w / 2 + 0.03));
    g.add(box(0.3, 0.45, 0.4, BLK, x - d * 0.1, y + 0.25, cz)); // seat
  }
  function loaderBucket(w, L, hgt, hO) { // origin at the hinge; lip at (L, -hO)
    const b = new THREE.Group();
    b.add(box(L, 0.05, w, BLK, L / 2, -hO, 0), box(0.06, hgt, w, BLK, 0, -hO + hgt / 2, 0), box(L * 0.35, 0.05, w, BLK, L * 0.17, -hO + hgt, 0));
    for (const s of [1, -1]) b.add(box(L, hgt * 0.8, 0.04, BLK, L / 2, -hO + hgt * 0.4, s * (w / 2 - 0.02)));
    b.add(box(0.12, 0.05, w * 1.01, STEEL, L - 0.04, -hO, 0));
    const fill = box(L * 0.9, hgt * 0.8, w - 0.12, DIRT, L * 0.46, -hO + hgt * 0.4, 0); fill.visible = false; b.add(fill); b.userData.fill = fill;
    const lip = new THREE.Object3D(); lip.position.set(L, -hO, 0); b.add(lip); b.userData.lip = lip;
    return b;
  }

  // ---------- machines ----------
  const key = {};
  const machines = [];
  let active = 0;
  function base(def) {
    const m = Object.assign({ x: 0, z: 0, y: 0, a: 0, v: 0, pitch: 0, roll: 0, toolF: 0, slip: 0, msg: '', mat: '', drag: 1 }, def);
    m.home = [def.x, def.z, def.a];
    m.baseReset = () => { m.x = m.home[0]; m.z = m.home[1]; m.a = m.home[2]; m.v = 0; m.toolF = 0; m.slip = 0; m.y = heightAt(m.x, m.z); m.pitch = 0; m.roll = 0; };
    m.g = new THREE.Group(); scene.add(m.g);
    machines.push(m);
    return m;
  }
  function sitOnGround(m) {
    const f = fwd(m.a), r = rgt(m.a), hl = m.halfL, hw = m.halfW;
    const s = (u, v) => heightAt(m.x + f.x * u + r.x * v, m.z + f.z * u + r.z * v);
    const fr = Math.max(s(hl, hw), s(hl, -hw), s(hl, 0)), bk = Math.max(s(-hl, hw), s(-hl, -hw), s(-hl, 0));
    const lf = Math.max(s(hl, -hw), s(-hl, -hw), s(0, -hw)), rt = Math.max(s(hl, hw), s(-hl, hw), s(0, hw));
    const y = Math.max((fr + bk) / 2, (lf + rt) / 2);
    m.y += (y - m.y) * 0.5;
    m.pitch += (Math.atan2(fr - bk, hl * 2) - m.pitch) * 0.3; m.roll += (Math.atan2(rt - lf, hw * 2) - m.roll) * 0.3;
    m.g.position.set(m.x, m.y, m.z); m.g.rotation.set(0, 0, 0); m.g.rotateY(m.a); m.g.rotateZ(m.pitch); m.g.rotateX(-m.roll);
    return { f, r };
  }
  function softUnder(m) { // how much of the ground under it is soft fill
    const c = cellAt(m.x, m.z); if (FD[c] < 0.03) return 0;
    return (1 - compIdx(c)) * Math.min(1, FD[c] / 0.25);
  }
  // drive: traction from weight and running gear against rolling, grade and tool resistance; it slips when that runs out
  function drive(m, dt, on, topK = 1) {
    const want = on ? (key.w ? 1 : 0) - (key.s ? 1 : 0) : 0, steer = on ? (key.a ? 1 : 0) - (key.d ? 1 : 0) : 0;
    const mass = m.mass + (m.payload ? m.payload() : 0), W = mass * GRAV, cos = Math.cos(m.pitch), sin = Math.sin(m.pitch);
    const tr = m.gear === 'track', soft = softUnder(m);
    const mu = (tr ? MO.muT : MO.muW) * (1 - soft * (tr ? 0.12 : 0.3));
    const rr = (tr ? 0.04 : 0.025) + soft * (tr ? 0.05 : 0.1) + MO.sink * soft * (tr ? 0.03 : 0.08);
    const Ftr = mu * W * cos, dir = want || Math.sign(m.v);
    const Fres = rr * W * cos + dir * W * sin + m.toolF;
    let target = 0;
    m.slip = 0;
    if (want) {
      const margin = clamp((Ftr - Fres) / (0.3 * Ftr), 0, 1);
      target = want * m.top * topK * margin;
      m.slip = 1 - margin;
    }
    if (Math.abs(W * sin) > Ftr * 0.98) { target = -Math.sign(sin) * Math.min(1.5, m.top); m.slip = 1; m.msg = 'Too steep: it\'s sliding back'; } // gravity beats grip
    m.v += (target - m.v) * Math.min(1, dt * (want ? 1.3 : 2.6));
    if (m.steer === 'skid') m.a += steer * m.turn * dt * (1 - m.slip * 0.6);
    else m.a += (steer * m.v * Math.tan(m.turn) / m.wb) * dt;
    const f = fwd(m.a), sg = Math.sign(m.v), run = Math.abs(m.v * dt), nx = m.x + f.x * m.v * dt, nz = m.z + f.z * m.v * dt;
    if (sg && run > 1e-6) { // a near-vertical face taller than it can climb stops it
      const front = (hx, hz) => heightAt(hx + f.x * (m.halfL + 0.15) * sg, hz + f.z * (m.halfL + 0.15) * sg);
      const fNow = front(m.x, m.z), fNext = front(nx, nz);
      if ((fNext - fNow) / run > 1.7 && fNext - m.y > m.stepMax) { m.v = 0; m.msg = 'Blocked by a face too tall to climb'; return; }
    }
    m.x = clamp(nx, -HALF + 3, HALF - 3); m.z = clamp(nz, -HALF + 3, HALF - 3);
  }
  // contact patches: tracks, tires and the drum compact what they roll over; on wet soft fill, tires squeeze it out sideways
  const roP = P0();
  function rollOver(m, dt) {
    if (Math.abs(m.v) < 0.03) return;
    const f = fwd(m.a), r = rgt(m.a);
    const loadK = m.payload && m.capT ? 0.65 + 0.35 * Math.min(1.4, m.payload() / m.capT) : 1;
    for (const p of m.patches) {
      const eff = (typeof p.eff === 'function' ? p.eff() : p.eff) * loadK * MO.compEff, k0 = Math.min(1, (Math.abs(m.v) * dt) / p.len), depth = typeof p.depth === 'function' ? p.depth() : p.depth;
      let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
      for (const [u, v] of [[p.u0, p.v0], [p.u0, p.v1], [p.u1, p.v0], [p.u1, p.v1]]) { const X = m.x + f.x * u + r.x * v, Z = m.z + f.z * u + r.z * v; mnx = Math.min(mnx, X); mxx = Math.max(mxx, X); mnz = Math.min(mnz, Z); mxz = Math.max(mxz, Z); }
      for (let cz = cellZ(mnz); cz <= cellZ(mxz); cz++) for (let cx = cellX(mnx); cx <= cellX(mxx); cx++) {
        const X = cc(cx) - m.x, Z = cc(cz) - m.z, u = X * f.x + Z * f.z, v = X * r.x + Z * r.z;
        if (u < p.u0 || u > p.u1 || v < p.v0 || v > p.v1) continue;
        const i = idx(cx, cz); if (FD[i] < 0.004) continue;
        const c = compIdx(i);
        compactCell(i, eff * k0 * Math.min(1, depth / FD[i]));
        if (p.tire && MO.sink && c < 0.6) { // pumping: wet soft fill squeezes out from under a tire and bulges at the sides
          const mv = k0 * 0.03 * (1 - c), side = v < (p.v0 + p.v1) / 2 ? p.v0 - CS * 0.7 : p.v1 + CS * 0.7;
          pClear(roP); takeFrom(i, H[i] - mv, 1e9, roP); addTo(cellAt(m.x + f.x * u + r.x * side, m.z + f.z * u + r.z * side), roP);
        }
      }
    }
  }
  const trackPatches = (len, w, gauge, eff, depth) => [-1, 1].map((s) => ({ u0: -len / 2, u1: len / 2, v0: s * gauge / 2 - w / 2, v1: s * gauge / 2 + w / 2, len, eff, depth }));
  const tirePatch = (u, v, w, eff, depth) => ({ u0: u - 0.15, u1: u + 0.15, v0: v - w / 2, v1: v + w / 2, len: 0.3, eff, depth, tire: true });
  const pressure = (m) => { let a = 0; for (const p of m.patches) a += (p.u1 - p.u0) * (p.v1 - p.v0); return ((m.mass + (m.payload ? m.payload() : 0)) * GRAV) / a; }; // kPa

  // ripping: the shank breaks the bank up into loose material in place, in a V that's full depth at the shank and
  // tapers out about one depth to either side, the way rock breaks out ahead of a ripper tooth
  const layered = (i, top, bot) => { const seg = (a, b) => Math.max(0, Math.min(top, a) - Math.max(bot, b)); return seg(1e9, TOPB[i]) * MAT.t.kc + seg(TOPB[i], ROCK[i]) * MAT.s.kc + seg(ROCK[i], -1e9) * MAT.r.kc; };
  function ripAt(tip, f, r, offsets) {
    let F = 0;
    for (const off of offsets) {
      const sx = tip.x + r.x * off, sz = tip.z + r.z * off;
      const ia = cellAt(sx + f.x * CS, sz + f.z * CS), bta = H[ia] - FD[ia]; // the shank pulls through what's just ahead of it, layer by layer
      if (bta > tip.y) F += 0.2 * layered(ia, bta, Math.max(tip.y, bta - 0.7));
      const i0 = cellAt(sx, sz), d0 = Math.min(0.6, H[i0] - FD[i0] - tip.y);
      if (d0 <= 0) continue;
      const half = Math.max(CS * 0.5, d0 * 0.9);
      for (let w = -half; w <= half + 1e-6; w += CS) {
        const i = cellAt(sx + r.x * w, sz + r.z * w), bt = H[i] - FD[i], lo = Math.max(tip.y + (Math.abs(w) / half) * d0, bt - 0.7);
        if (lo >= bt - 0.01) continue;
        const seg = (a, b) => Math.max(0, Math.min(bt, a) - Math.max(lo, b));
        const p = { t: seg(1e9, TOPB[i]) * AREA, s: seg(TOPB[i], ROCK[i]) * AREA, r: seg(ROCK[i], -1e9) * AREA };
        H[i] -= bt - lo; dug += (bt - lo) * AREA; // the bank top drops under whatever fill is there...
        addTo(i, p); // ...and comes back up swollen, as loose fill
      }
    }
    return F;
  }

  // ----- excavators (20 t and 3.5 t): the same machine at two sizes -----
  function makeExcavator(o) {
    const s = o.scale, m = base({ kind: 'ex', name: o.name, x: o.x, z: o.z, a: o.a, mass: o.mass, gear: 'track', steer: 'skid', top: o.top, turn: 0.6, halfL: 2.2 * s, halfW: 1.5 * s, stepMax: 0.5 * s, circles: [[0, 2.6 * s]], Fmax: o.Fmax, bw: 1.1 * s });
    m.patches = trackPatches(3.6 * s, 0.6 * s, 2.6 * s, 0.1, 0.25);
    m.bucket = { p: P0(), capL: 1.1 * s * s * s };
    m.payload = () => 0;
    const YEL = M(o.paint, 0.55, 0.15), g = new THREE.Group(); g.scale.setScalar(s); m.g.add(g);
    g.add(trackSet(4.5, 0.6, 2.6, 0.85));
    const house = m.house = new THREE.Group(); house.position.y = 1.0; g.add(house);
    house.add(box(3.0, 1.0, 2.5, YEL, -0.5, 0.55, 0), box(1.2, 0.9, 2.5, M(o.dark, 0.6), -1.95, 0.5, 0));
    cab(house, 0.95, 1.55, 1.0, 0.55, 1.05, YEL, 0.72);
    house.add(box(0.5, 0.7, 0.1, BLK, -1.4, 1.25, -0.9), cyl(0.07, 0.6, BLK, -1.2, 1.45, -0.6, 'y'));
    const boom = m.boomG = new THREE.Group(); boom.position.set(0.6, 1.1, -0.25); house.add(boom);
    boom.add(box(5.7, 0.55, 0.5, YEL, 2.85, 0, 0), cyl(0.09, 1.9, STEEL, 1.4, -0.45, 0, 'x'));
    const stick = m.stickG = new THREE.Group(); stick.position.set(5.7, 0, 0); boom.add(stick);
    stick.add(box(2.9, 0.42, 0.4, YEL, 1.45, 0, 0), cyl(0.07, 1.6, STEEL, 0.9, 0.35, 0, 'x'));
    const bucket = m.bucketG = new THREE.Group(); bucket.position.set(2.9, 0, 0); stick.add(bucket);
    bucket.add(box(1.1, 0.08, 1.1, BLK, 0.6, -0.35, 0), box(0.08, 0.8, 1.1, BLK, 0.08, 0, 0), box(1.1, 0.08, 1.1, BLK, 0.55, 0.35, 0));
    for (const z of [-0.56, 0.56]) bucket.add(box(1.15, 0.78, 0.05, BLK, 0.58, 0, z));
    for (let k = 0; k < 5; k++) bucket.add(box(0.18, 0.06, 0.08, STEEL, 1.2, -0.33, -0.44 + k * 0.22));
    m.fillM = box(0.9, 0.6, 0.98, DIRT, 0.55, 0, 0); m.fillM.visible = false; bucket.add(m.fillM);
    m.tip = new THREE.Object3D(); m.tip.position.set(1.3, -0.33, 0); bucket.add(m.tip);
    if (o.blade) { // the mini's backfill blade
      const bl = m.bladeG = new THREE.Group(); g.add(bl);
      bl.add(box(0.25, 0.75, 3.3, YEL, 2.65, 0.37, 0)); for (const z of [1, -1]) bl.add(box(0.9, 0.16, 0.18, YEL, 2.2, 0.5, z * 0.9));
      m.bladeEdge = new THREE.Object3D(); m.bladeEdge.position.set(2.78, 0, 0); bl.add(m.bladeEdge);
    }
    m.reset = () => { m.baseReset(); Object.assign(m, { swing: 0, boom: 0.45, stick: -1.6, buck: -1.9, hyd: 1, tipW: null, bladeH: 0.3, lastF: 0 }); pClear(m.bucket.p); };
    const tipPrev = new THREE.Vector3(), tipNow = new THREE.Vector3(), q = new THREE.Quaternion(), tooth = new THREE.Vector3(), across = new THREE.Vector3(), tmpV = new THREE.Vector3();
    const depthAt = (p) => heightAt(p.x, p.z) - p.y;
    const pose = () => { m.house.rotation.y = m.swing; m.boomG.rotation.z = m.boom; m.stickG.rotation.z = m.stick; m.bucketG.rotation.z = m.buck; if (m.bladeG) m.bladeG.position.y = m.bladeH; m.g.updateMatrixWorld(true); };
    m.step = (dt, on) => {
      m.msg = '';
      drive(m, dt, on); sitOnGround(m);
      const prev = [m.swing, m.boom, m.stick, m.buck];
      if (on) {
        const k = m.hyd;
        m.swing += ((key.q ? 1 : 0) - (key.e ? 1 : 0)) * 0.8 * dt;
        m.boom = clamp(m.boom + ((key.i ? 1 : 0) - (key.k ? 1 : 0) * k) * 0.45 * dt, -0.75, 1.05);
        m.stick = clamp(m.stick + ((key.j ? 1 : 0) - (key.l ? 1 : 0)) * 0.6 * dt * k, -2.65, -0.45);
        m.buck = clamp(m.buck + ((key.o ? 1 : 0) - (key.u ? 1 : 0)) * 1.1 * dt * k, -2.7, 0.7);
        if (m.bladeG) m.bladeH = clamp(m.bladeH + ((key.r ? 1 : 0) - (key.f ? 1 : 0)) * 0.3 * dt, -0.35, 0.5);
      }
      pose();
      if (!m.tipW) m.tipW = m.tip.getWorldPosition(new THREE.Vector3());
      tipPrev.copy(m.tipW); m.tip.getWorldPosition(tipNow);
      m.bucketG.getWorldQuaternion(q);
      tooth.set(1, 0, 0).applyQuaternion(q); across.set(0, 0, 1).applyQuaternion(q).setY(0).normalize();
      const motion = tmpV.copy(tipNow).sub(tipPrev), dist = motion.length();
      const holds = m.buck < -0.35, room = m.bucket.capL - pLoose(m.bucket.p);
      const leading = dist > 1e-5 && motion.dot(tooth) > 0.25 * dist; // the teeth lead: it's cutting, not shoving with the back
      const d0 = depthAt(tipPrev), d1 = depthAt(tipNow);
      // digging force at the new edge position: cut depth x bucket width x the soil's cutting resistance
      let F = 0, mat = '';
      for (let w = -0.375; w <= 0.38; w += 0.25) {
        const i = cellAt(tipNow.x + across.x * w * m.bw, tipNow.z + across.z * w * m.bw), h = H[i], bt = h - FD[i];
        const bank = clamp(bt - tipNow.y, 0, 0.6), fill = clamp(h - Math.max(bt, tipNow.y), 0, 0.6);
        if (bank > 0) { const mm = matAt(i, tipNow.y + bank / 2); F += bank * m.bw * 0.25 * MAT[mm].kc; mat = mm; }
        if (fill > 0) { F += fill * m.bw * 0.25 * KC_LOOSE; mat = mat || 'f'; }
      }
      const shoving = d1 > 0.04 && d1 > d0 + 1e-4 && (!leading || !holds || room <= 0);
      const swingIn = d1 > 0.12 && m.swing !== prev[0];
      const overF = F > m.Fmax && F > m.lastF + 1e-6; // it can always back out
      if (shoving || swingIn || overF) { // can't push the bucket there: the hydraulics stall
        m.msg = overF ? (mat === 'r' ? 'Stalled in rock: take thinner bites' : 'Stalled: the bite is too deep') : room <= 0 && holds ? 'Bucket is full' : 'The bucket can\'t be shoved in that way';
        [m.swing, m.boom, m.stick, m.buck] = prev; pose(); m.tip.getWorldPosition(tipNow); F = m.lastF;
      } else if (leading && holds && room > 0) {
        const steps = Math.ceil(dist / (CS * 0.5));
        for (let st = 1; st <= steps; st++) {
          const p = tipPrev.clone().lerp(tipNow, st / steps);
          for (let w = -0.5; w <= 0.5; w += (CS * 0.5) / m.bw) {
            const i = cellAt(p.x + across.x * w * m.bw, p.z + across.z * w * m.bw);
            if (H[i] <= p.y) continue;
            const left = m.bucket.capL - pLoose(m.bucket.p); if (left <= 0) break;
            takeFrom(i, p.y, left / 1.45, m.bucket.p);
          }
        }
      }
      m.mat = mat; m.lastF = F; m.hyd = clamp(1 - F / m.Fmax, 0.15, 1);
      m.tipW = tipNow.clone();
      // dumping: roll the bucket open and it empties, into a truck bed if it's over one
      if (pVol(m.bucket.p) > 1e-6 && m.buck > -0.15) {
        const out = pSplit(m.bucket.p, Math.min(1, dt * 1.5 * (m.buck + 0.4)));
        const t = overBed(tipNow); if (t) truckAdd(t, out, tipNow); else dropSpread(tipNow.x, tipNow.z, out, 0.6 * s + 0.2);
      }
      const f = Math.min(1.2, pLoose(m.bucket.p) / m.bucket.capL); m.fillM.visible = f > 0.01; m.fillM.scale.set(1, Math.max(0.05, f), 1); m.fillM.position.y = -0.35 + 0.3 * f;
      m.toolF = 0;
      if (m.bladeG) { const e = m.bladeEdge.getWorldPosition(new THREE.Vector3()), fw = fwd(m.a); m.toolF = edgeWork({ x: e.x, z: e.z, fx: fw.x, fz: fw.z, hw: 1.6 * s, edgeY: e.y, topY: e.y + 0.75 * s, back: 0.3, dir: m.v >= -0.02 ? 1 : -1 }); }
      rollOver(m, dt);
    };
    m.tool = () => `Bucket ${pLoose(m.bucket.p).toFixed(2)} / ${m.bucket.capL.toFixed(2)} m³ · ${pMass(m.bucket.p).toFixed(2)} t · ${m.lastF.toFixed(0)} of ${m.Fmax} kN`;
    m.toolPct = () => pLoose(m.bucket.p) / m.bucket.capL;
    m.keys = [['W A S D', 'Drive the tracks'], ['Q · E', 'Swing the house'], ['I · K', 'Boom up · down'], ['J · L', 'Stick out · in'], ['U · O', 'Curl the bucket · open it to dump'], ...(o.blade ? [['R · F', 'Backfill blade up · down']] : [])];
    m.hint = `Open the bucket (O) so the teeth point down, lower the boom until they bite, then pull the stick in (L) and curl (U) with a little boom down (K). The back of the bucket won't shove into the ground. Breakout force is about ${o.Fmax} kN, so take thin bites in hard ground. Swing over a truck bed and open the bucket to load it.`;
    return m;
  }
  // ----- dozers -----
  function makeDozer(o) {
    const m = base({ kind: 'dozer', name: o.name, x: o.x, z: o.z, a: o.a, mass: o.mass, gear: 'track', steer: 'skid', top: o.top, turn: 0.7, halfL: o.tl / 2, halfW: o.gauge / 2 + o.shoe / 2, stepMax: 0.5, circles: [[0.6, o.bw / 2 + 0.3], [-0.8, o.gauge / 2 + 0.5]] });
    m.patches = trackPatches(o.tl * 0.85, o.shoe, o.gauge, 0.1, 0.25);
    const YEL = M('#e8a21a', 0.55, 0.15), g = m.g, k = o.k;
    g.add(trackSet(o.tl, o.shoe, o.gauge, 0.75 * k));
    g.add(box(o.tl * 0.8, 1.0 * k, o.gauge * 0.8, YEL, 0.25 * k, 1.2 * k, 0), box(o.tl * 0.42, 0.75 * k, o.gauge * 0.85, YEL, -o.tl * 0.3, 1.6 * k, 0));
    cab(g, o.gauge * 0.8, 1.2 * k, 1.3 * k, -o.tl * 0.28, 1.95 * k, YEL);
    g.add(box(0.14, 0.9 * k, 0.14, BLK, o.tl * 0.3, 2.1 * k, o.gauge * 0.25));
    for (let j = 0; j < 7; j++) g.add(box(0.03, 0.6 * k, 0.04, BLK, o.tl * 0.55 + 0.02, 1.2 * k, (j - 3) * o.gauge * 0.1)); // grille bars
    const bl = m.bladeG = new THREE.Group(); g.add(bl);
    const fx = o.tl / 2 + 0.55;
    bl.add(box(0.28, o.bh, o.bw, YEL, fx, o.bh / 2, 0), box(0.12, 0.1, o.bw, STEEL, fx + 0.14, 0.05, 0));
    for (const sd of [1, -1]) { bl.add(box(0.3, o.bh, 0.08, YEL, fx - 0.1, o.bh / 2, sd * o.bw / 2)); bl.add(box(fx - 0.2, 0.18, 0.18, YEL, fx / 2, 0.45, sd * (o.gauge / 2 + 0.05))); }
    bl.add(cyl(0.07, 1.3, STEEL, fx - 0.65, 1.05 * k, 0.45, 'x'), cyl(0.07, 1.3, STEEL, fx - 0.65, 1.05 * k, -0.45, 'x'));
    m.bladeEdge = new THREE.Object3D(); m.bladeEdge.position.set(fx + 0.14, 0, 0); bl.add(m.bladeEdge);
    if (o.ripper) {
      const rp = m.ripG = new THREE.Group(); g.add(rp);
      rp.add(box(0.5, 0.25, o.gauge * 0.7, YEL, -o.tl / 2 - 0.45, 0.85, 0), box(0.12, 1.45, 0.1, YEL, -o.tl / 2 - 0.65, 0.1, 0), box(0.25, 0.1, 0.1, STEEL, -o.tl / 2 - 0.58, -0.62, 0));
      m.ripTip = new THREE.Object3D(); m.ripTip.position.set(-o.tl / 2 - 0.5, -0.65, 0); rp.add(m.ripTip); // a single shank that goes in about 0.65 m
    }
    m.reset = () => { m.baseReset(); m.blade = 0.3; m.rip = false; m.ripY = 0.7; m.pileT = 0; };
    m.step = (dt, on) => {
      m.msg = '';
      drive(m, dt, on);
      if (on) m.blade = clamp(m.blade + ((key.r ? 1 : 0) - (key.f ? 1 : 0)) * 0.35 * dt, -0.45, 1.0);
      const { f, r } = sitOnGround(m);
      m.bladeG.position.y = m.blade;
      if (m.ripG) { m.ripY += ((m.rip ? 0 : 0.7) - m.ripY) * Math.min(1, dt * 2); m.ripG.position.y = m.ripY; }
      m.g.updateMatrixWorld(true);
      const e = m.bladeEdge.getWorldPosition(new THREE.Vector3());
      const eo = { x: e.x, z: e.z, fx: f.x, fz: f.z, hw: o.bw / 2, edgeY: e.y, topY: e.y + o.bh, back: 0.4, dir: m.v >= -0.02 ? 1 : -1 };
      let F = edgeWork(eo);
      m.mat = eo.mat; m.pileT = eo.pileT;
      if (m.ripG && m.rip && m.v > 0.03) F += ripAt(m.ripTip.getWorldPosition(new THREE.Vector3()), f, r, [0]);
      m.toolF += (F - m.toolF) * Math.min(1, dt * 6);
      if (m.slip > 0.9 && m.toolF > 0.5 * m.mass * GRAV * MO.muT) m.msg = m.mat === 'r' ? 'Blade stalled in rock: rip it first (T)' : 'Tracks slipping: lift the blade a little (R)';
      rollOver(m, dt);
    };
    const bladeLoose = () => ((m.pileT || 0) / 1.85) * 1.3;
    m.tool = () => `Blade load ${bladeLoose().toFixed(1)} m³ loose · ${m.toolF.toFixed(0)} kN`;
    m.toolPct = () => Math.min(1, bladeLoose() / (0.8 * o.bw * o.bh * o.bh));
    m.keys = [['W A S D', 'Drive the tracks'], ['R · F', 'Blade up · down'], ...(o.ripper ? [['T', 'Ripper down / up']] : []), ['Back up', 'With the blade on the ground: back-drag to smooth']];
    m.hint = `Blade capacity is about ${(0.8 * o.bw * o.bh * o.bh).toFixed(1)} m³ loose (SAE: 0.8 × width × height²). Take shallow cuts; a deep cut stalls the tracks.${o.ripper ? ' Rip rock before you push it.' : ''}`;
    return m;
  }
  // ----- loaders: skid steers, track loaders, wheel loader, tractor loader -----
  function makeLoader(o) {
    const m = base({ kind: 'loader', name: o.name, x: o.x, z: o.z, a: o.a, mass: o.mass, gear: o.gear, steer: o.steer, top: o.top, turn: o.turn, wb: o.wb, halfL: o.len / 2, halfW: o.wid / 2, stepMax: o.step, circles: o.circles, roc: o.roc });
    m.patches = o.patches;
    m.bucket = { p: P0(), capL: o.cap };
    m.payload = () => pMass(m.bucket.p);
    const paint = M(o.paint, 0.55, 0.15), g = m.g;
    o.body(g, paint);
    const arm = m.armG = new THREE.Group(); arm.position.set(o.pivot[0], o.pivot[1], 0); g.add(arm);
    for (const sd of [1, -1]) arm.add(box(o.La, 0.22 * o.k, 0.14 * o.k, paint, o.La / 2, 0, sd * (o.bw / 2 - 0.12)));
    arm.add(box(0.2, 0.2, o.bw - 0.3, paint, o.La * 0.55, 0, 0));
    const bk = m.bucketG = loaderBucket(o.bw, o.Ld, o.bH, o.hO); bk.position.set(o.La, 0, 0); arm.add(bk);
    m.lip = bk.userData.lip;
    m.thMin = Math.asin(clamp((o.hO - o.pivot[1]) / o.La, -1, 1)) - 0.06; m.thMax = Math.asin(clamp((o.pinH - o.pivot[1]) / o.La, -1, 1));
    if (o.ripper) {
      const rp = m.ripG = new THREE.Group(); g.add(rp);
      rp.add(box(0.45, 0.22, o.wid * 0.7, paint, -o.len / 2 - 0.35, 0.85, 0));
      for (const z of [-0.6, 0, 0.6]) rp.add(box(0.1, 1.15, 0.08, paint, -o.len / 2 - 0.5, 0.25, z));
      m.ripTip = new THREE.Object3D(); m.ripTip.position.set(-o.len / 2 - 0.45, -0.35, 0); rp.add(m.ripTip);
    }
    m.reset = () => { m.baseReset(); m.th = m.thMin + 0.12; m.tilt = -0.15; m.rip = false; m.ripY = 0.7; pClear(m.bucket.p); };
    m.step = (dt, on) => {
      m.msg = '';
      const loadT = pMass(m.bucket.p), over = loadT / m.roc;
      drive(m, dt, on, over > 1 ? 0.6 : 1);
      if (on) {
        const liftK = clamp(1.8 - over, 0, 1); // past its rated operating capacity it lifts slower, then not at all
        if (key.r && liftK <= 0) m.msg = 'Over the rated operating capacity: it can\'t lift this';
        m.th = clamp(m.th + ((key.r ? liftK : 0) - (key.f ? 1 : 0)) * 0.42 * dt, m.thMin, m.thMax);
        m.tilt = clamp(m.tilt + ((key.o ? 1 : 0) - (key.u ? 1 : 0)) * 0.9 * dt, -0.8, 0.95);
      }
      if (over > 1 && !m.msg) m.msg = `Load ${loadT.toFixed(2)} t is over its rated ${m.roc.toFixed(2)} t`;
      const { f, r } = sitOnGround(m);
      m.armG.rotation.z = m.th; m.bucketG.rotation.z = -m.th - m.tilt;
      if (m.ripG) { m.ripY += ((m.rip ? 0 : 0.7) - m.ripY) * Math.min(1, dt * 2); m.ripG.position.y = m.ripY; }
      m.g.updateMatrixWorld(true);
      const lp = m.lip.getWorldPosition(new THREE.Vector3());
      let F = 0;
      if (m.tilt < 0.3 || m.v < -0.02) {
        const open = m.tilt > -0.4 && m.tilt < 0.3;
        const eo = { x: lp.x, z: lp.z, fx: f.x, fz: f.z, hw: o.bw / 2, edgeY: lp.y, topY: lp.y + o.bH * Math.cos(m.tilt), back: o.Ld * 0.9, dir: m.v >= -0.02 ? 1 : -1, bucket: open ? m.bucket : null };
        F = edgeWork(eo); m.mat = eo.mat;
      }
      if (m.ripG && m.rip && m.v > 0.03) F += ripAt(m.ripTip.getWorldPosition(new THREE.Vector3()), f, r, [-0.6, 0, 0.6]);
      m.toolF += (F - m.toolF) * Math.min(1, dt * 6);
      // dumping: tip the bucket past the soil's friction angle and it pours off the lip
      if (m.tilt > 0.35 && pVol(m.bucket.p) > 0) {
        const out = pSplit(m.bucket.p, Math.min(1, dt * 1.6 * (m.tilt - 0.3)));
        const t = overBed(lp); if (t) truckAdd(t, out, lp); else dropSpread(lp.x + f.x * 0.15, lp.z + f.z * 0.15, out, Math.max(0.35, o.bw * 0.3));
      }
      const fl = Math.min(1.25, pLoose(m.bucket.p) / m.bucket.capL), fm = m.bucketG.userData.fill;
      fm.visible = fl > 0.02; fm.scale.set(1, Math.max(0.05, fl), 1); fm.position.y = -o.hO + o.bH * 0.4 * fl;
      if (m.slip > 0.9 && m.toolF > 0.4 * m.mass * GRAV * MO.muT && !m.msg) m.msg = m.mat === 'r' ? 'Stalled on rock' : (m.gear === 'tire' ? 'Wheels spinning: crowd less, curl the bucket' : 'Tracks slipping: raise the bucket a little');
      rollOver(m, dt);
    };
    m.tool = () => `Bucket ${pLoose(m.bucket.p).toFixed(2)} / ${o.cap.toFixed(2)} m³ · ${pMass(m.bucket.p).toFixed(2)} t (rated ${o.roc.toFixed(2)} t)`;
    m.toolPct = () => pLoose(m.bucket.p) / o.cap;
    m.keys = [['W A S D', o.steer === 'skid' ? 'Drive (skid steering)' : 'Drive and steer'], ['R · F', 'Arms up · down'], ['U · O', 'Curl the bucket · dump'], ...(o.ripper ? [['T', 'Ripper down / up']] : []), ['Back up', 'With the bucket dumped and down: back-drag to level']];
    m.hint = `Drive into the pile with the bucket flat on the ground, then curl and lift. Over a truck bed, dump. It lifts ${o.roc.toFixed(2)} t safely (rated operating capacity).`;
    return m;
  }
  // ----- dump trucks -----
  function makeTruck(o) {
    const m = base({ kind: 'truck', name: o.name, x: o.x, z: o.z, a: o.a, mass: o.mass, gear: 'tire', steer: 'car', top: 6, turn: 0.6, wb: o.wb, halfL: o.len / 2 - 0.4, halfW: 1.1, stepMax: 0.35, capT: o.capT });
    m.circles = [[o.len / 2 - 1.3, 1.5], [0, 1.5], [-o.len / 2 + 1.3, 1.5]];
    m.load = P0(); m.capL = o.capL;
    m.payload = () => pMass(m.load);
    m.patches = o.axles.map((u) => [tirePatch(u, 1.0, 0.6, 0.3, 0.3), tirePatch(u, -1.0, 0.6, 0.3, 0.3)]).flat();
    const paint = M(o.paint, 0.5, 0.2), g = m.g, L = o.len, BED = M('#8a8f96', 0.5, 0.5);
    g.add(box(L - 0.6, 0.3, 1.0, BLK, -0.1, 0.95, 0));
    const cx = L / 2 - 1.15;
    g.add(box(1.9, 1.65, 2.45, paint, cx, 2.0, 0), box(0.05, 0.8, 2.1, GLASS, cx + 0.96, 2.35, 0), box(1.0, 1.0, 2.4, paint, cx + 0.75, 1.45, 0));
    g.add(box(0.1, 0.5, 2.0, M('#2b2d30', 0.6, 0.4), L / 2 - 0.05, 1.2, 0)); // bumper and grille
    for (const u of o.axles) for (const z of [1.05, -1.05]) wheel(0.52, 0.5, u, z, g);
    const bedLen = o.bedLen, bedU = -L / 2 + 0.2; m.bedU0 = bedU; m.bedU1 = bedU + bedLen; m.tailU = bedU;
    const bed = m.bedG = new THREE.Group(); bed.position.set(bedU, 1.15, 0); g.add(bed);
    bed.add(box(bedLen, 0.12, 2.4, BED, bedLen / 2, 0.06, 0));
    for (const z of [1.17, -1.17]) bed.add(box(bedLen, o.bedH, 0.08, BED, bedLen / 2, o.bedH / 2 + 0.06, z));
    bed.add(box(0.1, o.bedH + 0.35, 2.4, BED, bedLen, (o.bedH + 0.35) / 2, 0), box(0.08, o.bedH, 2.3, M('#7a7f86', 0.5, 0.5), 0.04, o.bedH / 2 + 0.06, 0));
    bed.add(box(0.5, 0.08, 2.4, BED, bedLen + 0.25, o.bedH + 0.3, 0)); // cab shield
    m.loadM = box(bedLen - 0.2, 1, 2.25, DIRT, bedLen / 2, 0.5, 0); m.loadM.visible = false; bed.add(m.loadM);
    m.reset = () => { m.baseReset(); m.bed = 0; m.raising = false; pClear(m.load); };
    m.step = (dt, on) => {
      m.msg = '';
      const over = pMass(m.load) / m.capT;
      drive(m, dt, on, m.bed > 0.05 ? 0.2 : over > 1 ? 0.55 : 1);
      if (over > 1) m.msg = `Overloaded: ${pMass(m.load).toFixed(1)} t on a ${m.capT} t payload`;
      const { f } = sitOnGround(m);
      m.bed = clamp(m.bed + (m.raising ? 0.25 : -0.4) * dt, 0, 0.87);
      m.bedG.rotation.z = m.bed;
      if (m.bed > MO.dumpAt && pVol(m.load) > 0) { // it slides once the bed passes the soil's friction angle (later when it's wet and sticky)
        const out = pSplit(m.load, Math.min(1, dt * 0.7 * (m.bed - MO.dumpAt) / (0.87 - MO.dumpAt) + dt * 0.04));
        const u = m.tailU - 0.5;
        dropSpread(m.x + f.x * u, m.z + f.z * u, out, 1.1);
      }
      const fl = pLoose(m.load) / m.capL;
      m.loadM.visible = fl > 0.01; m.loadM.scale.y = Math.max(0.05, fl * o.bedH * 1.2); m.loadM.position.y = 0.12 + m.loadM.scale.y / 2;
      rollOver(m, dt);
    };
    m.tool = () => `Bed ${pLoose(m.load).toFixed(1)} / ${m.capL.toFixed(1)} m³ · ${pMass(m.load).toFixed(1)} / ${m.capT} t`;
    m.toolPct = () => pLoose(m.load) / m.capL;
    m.keys = [['W A S D', 'Drive (it creeps with the bed up: spread a lift)'], ['X', 'Raise / lower the bed']];
    m.hint = 'Watch the payload: clay and rock are heavy, so you can overload by weight before the box looks full. Creep forward with the bed up to spread a lift.';
    return m;
  }
  function overBed(p) {
    for (const t of machines) {
      if (t.kind !== 'truck' || t.bed > 0.05) continue;
      const f = fwd(t.a), r = rgt(t.a), dx = p.x - t.x, dz = p.z - t.z, u = dx * f.x + dz * f.z, v = dx * r.x + dz * r.z;
      if (u > t.bedU0 && u < t.bedU1 && Math.abs(v) < 1.25 && p.y > t.y + 1.3 && p.y < t.y + 7) return t;
    }
    return null;
  }
  let fullT = 0;
  function truckAdd(t, p, at) { // what doesn't fit heaps over the sides
    const room = t.capL - pLoose(t.load), l = pLoose(p);
    if (l <= room) { pAdd(t.load, p); pClear(p); return; }
    if (room > 0) pAdd(t.load, pSplit(p, room / l));
    const r = rgt(t.a), sd = (at.x - t.x) * r.x + (at.z - t.z) * r.z >= 0 ? 1.7 : -1.7;
    dropSpread(t.x + r.x * sd + (at.x - t.x) * 0.0, t.z + r.z * sd, p, 0.8);
    if (fullT <= 0) { toast(`${t.name} is full (${pLoose(t.load).toFixed(1)} m³): the rest spills over the side`); fullT = 2; }
  }
  // ----- smooth-drum roller -----
  function makeRoller(o) {
    const m = base({ kind: 'roller', name: o.name, x: o.x, z: o.z, a: o.a, mass: 10.5, gear: 'tire', steer: 'car', top: 3, turn: 0.55, wb: 2.9, halfL: 2.4, halfW: 1.1, stepMax: 0.4, circles: [[1.2, 1.4], [-1.3, 1.3]] });
    m.vibe = true;
    m.patches = [{ u0: 1.45, u1: 1.75, v0: -1.06, v1: 1.06, len: 0.3, eff: () => (m.vibe ? 0.5 : 0.22), depth: () => (m.vibe ? 0.5 : 0.3) }, tirePatch(-1.3, 0.78, 0.55, 0.2, 0.3), tirePatch(-1.3, -0.78, 0.55, 0.2, 0.3)];
    const paint = M('#e8a21a', 0.55, 0.15), g = m.g;
    g.add(cyl(0.76, 2.13, M('#3a3c40', 0.4, 0.6), 1.6, 0.76, 0, 'z', 28));
    g.add(box(0.25, 0.9, 2.4, paint, 1.6, 1.25, 0), box(1.1, 0.25, 2.3, paint, 1.6, 1.85, 0));
    for (const z of [1.2, -1.2]) g.add(box(1.7, 0.85, 0.12, paint, 1.6, 1.15, z));
    g.add(box(2.4, 1.0, 1.9, paint, -1.1, 1.35, 0));
    wheel(0.7, 0.55, -1.3, 0.78, g); wheel(0.7, 0.55, -1.3, -0.78, g);
    cab(g, 1.5, 1.3, 1.4, -0.4, 1.85, paint);
    m.reset = () => { m.baseReset(); };
    m.step = (dt, on) => { m.msg = ''; drive(m, dt, on); sitOnGround(m); m.toolF = 0; rollOver(m, dt); };
    m.tool = () => `Vibration ${m.vibe ? 'on: compacts 0.5 m lifts' : 'off: compacts 0.3 m lifts'}`;
    m.toolPct = () => (m.vibe ? 1 : 0.4);
    m.keys = [['W A S D', 'Drive'], ['V', 'Vibration on / off']];
    m.hint = 'Compact in lifts: dump a layer, spread it, roll it. 4 to 6 passes with vibration gets clay loam to 95% at optimum moisture; dry or wet soil won\'t get there.';
    return m;
  }

  // ----- the fleet: every dirt-moving machine in Hollow Creek, plus a roller for the compaction tests -----
  const trackBody = (len, wid, h, gauge, shoe, cabW, cabH, cabX, cabD, cabY, hood) => (g, paint) => {
    g.add(trackSet(len, shoe, gauge, h));
    g.add(box(len * 0.8, 0.7, wid * 0.7, paint, -len * 0.05, h + 0.3, 0), box(hood[0], hood[1], wid * 0.7, paint, -len / 2 + hood[0] / 2, h + 0.4 + hood[1] / 2, 0));
    cab(g, cabW, cabH, cabD, cabX, cabY, paint);
  };
  const tires4 = (us, v, w, eff) => us.map((u) => [tirePatch(u, v, w, eff, 0.3), tirePatch(u, -v, w, eff, 0.3)]).flat();
  makeExcavator({ name: 'Excavator (20 t, thumb)', x: -23, z: 17.5, a: Math.PI / 2, scale: 1, mass: 21, top: 1.5, Fmax: 140, paint: '#e8a21a', dark: '#d9951a' });
  makeExcavator({ name: 'Mini Excavator (3.5 t)', x: -15.5, z: 17.5, a: Math.PI / 2, scale: 0.48, mass: 3.5, top: 1.2, Fmax: 30, paint: '#e8a21a', dark: '#c98a18', blade: true });
  makeDozer({ name: 'Compact Dozer (D3 class)', x: -9, z: 17.5, a: Math.PI / 2, mass: 8, top: 2.4, tl: 2.4, shoe: 0.4, gauge: 1.6, bw: 2.7, bh: 0.95, k: 0.82 });
  makeDozer({ name: 'Crawler Dozer (D6 class, ripper)', x: -2, z: 17.5, a: Math.PI / 2, mass: 20, top: 2.8, tl: 3.0, shoe: 0.56, gauge: 1.95, bw: 3.4, bh: 1.25, k: 1, ripper: true });
  makeLoader({ name: 'Track Loader (crawler, 27 t, ripper)', x: 5.5, z: 17.5, a: Math.PI / 2, mass: 27, gear: 'track', steer: 'skid', top: 2.5, turn: 0.6, len: 3.6, wid: 2.6, step: 0.5, roc: 9.5, cap: 3.2, bw: 2.9, Ld: 1.35, bH: 1.25, hO: 0.4, La: 3.0, pivot: [-0.3, 2.1], pinH: 4.0, k: 1.5, paint: '#e8a21a', ripper: true,
    circles: [[1.2, 1.7], [-0.6, 1.6]], patches: trackPatches(3.0, 0.55, 2.05, 0.1, 0.25), body: trackBody(3.6, 2.6, 0.85, 2.05, 0.55, 1.5, 1.3, -0.9, 1.4, 1.95, [1.6, 0.9]) });
  makeLoader({ name: 'Wheel Loader (rubber tire)', x: 13.5, z: 17.5, a: Math.PI / 2, mass: 16, gear: 'tire', steer: 'car', wb: 3.3, top: 6, turn: 0.62, len: 5.6, wid: 2.6, step: 0.45, roc: 5.0, cap: 3.0, bw: 2.75, Ld: 1.25, bH: 1.2, hO: 0.4, La: 2.8, pivot: [0.9, 2.0], pinH: 4.0, k: 1.4, paint: '#e8a21a',
    circles: [[1.6, 1.6], [-1.6, 1.5]], patches: tires4([1.65, -1.65], 0.95, 0.6, 0.3),
    body: (g, paint) => { for (const u of [1.65, -1.65]) for (const z of [0.95, -0.95]) wheel(0.8, 0.6, u, z, g); g.add(box(4.8, 0.7, 1.4, paint, -0.3, 1.25, 0), box(2.0, 1.2, 1.9, paint, -1.8, 1.8, 0), box(0.5, 1.4, 2.0, M('#d9951a', 0.6), -2.95, 1.5, 0)); cab(g, 1.5, 1.4, 1.5, -0.2, 1.75, paint); } });
  makeLoader({ name: 'Utility Tractor (110 hp, loader)', x: 21, z: 17.5, a: Math.PI / 2, mass: 5.5, gear: 'tire', steer: 'car', wb: 2.7, top: 5, turn: 0.6, len: 4.2, wid: 2.2, step: 0.4, roc: 1.1, cap: 0.6, bw: 2.1, Ld: 0.8, bH: 0.75, hO: 0.25, La: 2.3, pivot: [0.6, 1.85], pinH: 3.3, k: 1, paint: '#b8452c',
    circles: [[1.0, 1.3], [-1.0, 1.3]], patches: [tirePatch(-1.0, 0.85, 0.5, 0.28, 0.3), tirePatch(-1.0, -0.85, 0.5, 0.28, 0.3), tirePatch(1.6, 0.8, 0.35, 0.25, 0.3), tirePatch(1.6, -0.8, 0.35, 0.25, 0.3)],
    body: (g, paint) => { wheel(0.8, 0.5, -1.0, 0.85, g); wheel(0.8, 0.5, -1.0, -0.85, g); wheel(0.52, 0.35, 1.6, 0.8, g); wheel(0.52, 0.35, 1.6, -0.8, g); g.add(box(2.2, 0.85, 0.9, paint, 1.0, 1.25, 0), box(1.0, 0.5, 1.4, paint, -0.6, 1.25, 0)); cab(g, 1.3, 1.25, 1.2, -0.65, 1.5, paint); g.add(cyl(0.05, 0.7, BLK, 1.5, 2.0, 0.3, 'y')); } });
  makeLoader({ name: 'Skid Steer (dirt bucket)', x: -24, z: 26.5, a: Math.PI / 2, mass: 3.5, gear: 'tire', steer: 'skid', top: 3.3, turn: 1.6, len: 2.2, wid: 1.8, step: 0.3, roc: 0.95, cap: 0.45, bw: 1.83, Ld: 0.75, bH: 0.6, hO: 0.22, La: 2.35, pivot: [-0.85, 1.55], pinH: 3.1, k: 0.8, paint: '#e06a1a',
    circles: [[0.3, 1.2]], patches: tires4([0.55, -0.55], 0.78, 0.3, 0.27),
    body: (g, paint) => { for (const u of [0.55, -0.55]) for (const z of [0.78, -0.78]) wheel(0.38, 0.3, u, z, g); g.add(box(2.0, 0.7, 1.2, paint, -0.1, 0.75, 0), box(0.8, 0.8, 1.3, paint, -0.75, 1.3, 0)); cab(g, 0.95, 1.1, 1.0, 0.05, 1.0, paint); } });
  makeLoader({ name: 'Large Track Loader (110 hp CTL, dirt bucket)', x: -18.5, z: 26.5, a: Math.PI / 2, mass: 5.2, gear: 'track', steer: 'skid', top: 3.6, turn: 1.4, len: 2.4, wid: 2.0, step: 0.35, roc: 1.6, cap: 0.65, bw: 2.13, Ld: 0.82, bH: 0.66, hO: 0.24, La: 2.55, pivot: [-0.9, 1.7], pinH: 3.3, k: 0.9, paint: '#f2efe6',
    circles: [[0.3, 1.3]], patches: trackPatches(1.9, 0.45, 1.6, 0.12, 0.25), body: trackBody(2.3, 2.0, 0.55, 1.6, 0.45, 1.0, 1.15, 0.05, 1.05, 1.05, [0.9, 0.8]) });
  makeLoader({ name: 'Mini Track Loader (stand-on, dirt bucket)', x: -13.5, z: 26.5, a: Math.PI / 2, mass: 1.6, gear: 'track', steer: 'skid', top: 1.7, turn: 1.5, len: 1.6, wid: 1.07, step: 0.22, roc: 0.4, cap: 0.15, bw: 1.07, Ld: 0.55, bH: 0.42, hO: 0.16, La: 1.45, pivot: [-0.45, 1.05], pinH: 2.0, k: 0.6, paint: '#c23b2b',
    circles: [[0.1, 0.9]], patches: trackPatches(1.15, 0.23, 0.85, 0.08, 0.2),
    body: (g, paint) => { g.add(trackSet(1.3, 0.23, 0.85, 0.36)); g.add(box(1.1, 0.5, 0.75, paint, -0.05, 0.6, 0), box(0.35, 0.95, 0.75, paint, -0.5, 1.0, 0), box(0.1, 0.05, 0.6, BLK, -0.75, 0.5, 0)); } });
  makeRoller({ name: 'Smooth-Drum Roller (10 t, vibratory)', x: -7, z: 26.5, a: Math.PI / 2 });
  makeTruck({ name: 'Single-Axle Dump Truck', x: 1, z: 27, a: 0, len: 7.0, wb: 4.2, axles: [2.1, -1.9], bedLen: 3.6, bedH: 0.85, capL: 4.6, capT: 7, mass: 9.5, paint: '#f2efe6' });
  makeTruck({ name: 'Tandem-Axle Dump Truck', x: 10.5, z: 27, a: 0, len: 8.4, wb: 5.3, axles: [2.8, -1.9, -3.25], bedLen: 5.0, bedH: 1.1, capL: 10, capT: 14, mass: 12, paint: '#b8382a' });
  makeTruck({ name: 'Tri-Axle Dump Truck', x: 21, z: 27, a: 0, len: 9.4, wb: 6.4, axles: [3.3, -1.9, -3.25, -4.0], bedLen: 6.0, bedH: 1.2, capL: 13, capT: 19, mass: 15, paint: '#2f5a8a' });

  function select(i) {
    active = clamp(i, 0, machines.length - 1);
    const sel = $('pick'); if (sel) sel.value = String(active);
    const m = machines[active];
    $('i-machine').textContent = m.name;
    $('keys-dl').innerHTML = m.keys.map(([k, t]) => `<dt>${k}</dt><dd>${t}</dd>`).join('') + '<dt>[ · ]</dt><dd>Previous · next machine</dd><dt>G · C</dt><dd>Grade view · compaction view</dd><dt>M</dt><dd>Soil moisture</dd><dt>Right-drag · wheel</dt><dd>Orbit · zoom</dd><dt>N</dt><dd>New site</dd>';
    $('hint').textContent = m.hint;
  }
  function separate() {
    for (let a = 0; a < machines.length; a++) for (let b = a + 1; b < machines.length; b++) {
      const A = machines[a], B = machines[b];
      if (Math.abs(A.x - B.x) > 14 || Math.abs(A.z - B.z) > 14) continue;
      const fa = fwd(A.a), fb = fwd(B.a);
      for (const [ua, ra] of A.circles) for (const [ub, rb] of B.circles) {
        const ax = A.x + fa.x * ua, az = A.z + fa.z * ua, bx = B.x + fb.x * ub, bz = B.z + fb.z * ub;
        const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz), min = ra + rb;
        if (d >= min || d < 1e-3) continue;
        const push = min - d, ux = dx / d, uz = dz / d, ka = B.mass / (A.mass + B.mass), kb = 1 - ka; // the lighter one gets shoved more
        A.x -= ux * push * ka; A.z -= uz * push * ka; B.x += ux * push * kb; B.z += uz * push * kb; A.v *= 0.6; B.v *= 0.6;
      }
    }
  }

  // ---------- pad checks ----------
  function padStats() {
    let n = 0, on = 0, strip = 0, fillCells = 0, compd = 0, cut = 0, fill = 0;
    forPad((i) => {
      n++; const e = H[i] - TARGET.y, bt = H[i] - FD[i];
      if (Math.abs(e) <= 0.05) on++; else if (e > 0) cut += e * AREA; else fill -= e * AREA;
      const topsoilInFill = FD[i] > 0.03 && FT[i] > 0.15;
      if (bt <= TOPB[i] + 0.02 && !topsoilInFill) strip++;
      if (FD[i] > 0.03) { fillCells++; if (compIdx(i) >= 0.9) compd++; }
    });
    return { onGrade: on / n, stripped: strip / n, compacted: fillCells ? compd / fillCells : 1, fillCells, cut, fill };
  }
  function carried() { let v = 0; for (const m of machines) { if (m.bucket) v += pVol(m.bucket.p); if (m.load) v += pVol(m.load); } return v; }
  function totalBank() { let s = 0; for (let i = 0; i < N * N; i++) s += (H[i] - FD[i] + FB[i]) * AREA; return s + carried(); }

  // ---------- input, camera, loop ----------
  addEventListener('keydown', (e) => {
    if (e.target && e.target.tagName === 'SELECT') return;
    const k = e.key.toLowerCase(); key[k] = true;
    const m = machines[active];
    if (k === '[') select((active + machines.length - 1) % machines.length);
    if (k === ']') select((active + 1) % machines.length);
    if (k === 'x' && m.kind === 'truck') m.raising = !m.raising;
    if (k === 't' && m.ripG) { m.rip = !m.rip; toast(m.rip ? 'Ripper down' : 'Ripper up'); }
    if (k === 'v' && m.kind === 'roller') { m.vibe = !m.vibe; toast(m.vibe ? 'Vibration on' : 'Vibration off'); }
    if (k === 'g') setView(view === 1 ? 0 : 1);
    if (k === 'c') setView(view === 2 ? 0 : 2);
    if (k === 'm') { setMoist((moistK + 1) % 3); toast('Soil moisture: ' + MO.name); }
    if (k === 'n') newSite();
  });
  addEventListener('keyup', (e) => { key[e.key.toLowerCase()] = false; });
  addEventListener('blur', () => { for (const k in key) key[k] = false; });
  const pick = $('pick');
  pick.innerHTML = machines.map((m, i) => `<option value="${i}">${m.name}</option>`).join('');
  pick.addEventListener('change', () => { select(+pick.value); pick.blur(); });
  $('b-grade-view').addEventListener('click', () => setView(view === 1 ? 0 : 1));
  $('b-comp-view').addEventListener('click', () => setView(view === 2 ? 0 : 2));
  $('b-moist').addEventListener('click', () => { setMoist((moistK + 1) % 3); toast('Soil moisture: ' + MO.name); });
  function setView(v) { view = v; $('legend').style.display = v === 1 ? 'block' : 'none'; $('legend2').style.display = v === 2 ? 'block' : 'none'; $('b-grade-view').classList.toggle('on', v === 1); $('b-comp-view').classList.toggle('on', v === 2); dirtyAllRender(); }
  let toastT = 0;
  function toast(t) { const el = $('toast'); if (el.textContent === t && toastT > 0) return; el.textContent = t; el.style.display = 'block'; toastT = 3; }
  const cam = { yaw: -0.9, pitch: 0.55, dist: 22, tx: 0, ty: 0, tz: 0 };
  let drag = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 2 || e.button === 1 || e.pointerType === 'touch') { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; cam.yaw -= (e.clientX - drag.x) * 0.006; cam.pitch = clamp(cam.pitch + (e.clientY - drag.y) * 0.005, 0.12, 1.45); drag = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = clamp(cam.dist * (1 + Math.sign(e.deltaY) * 0.1), 5, 80); }, { passive: false });
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  function simStep(dt) {
    for (let i = 0; i < machines.length; i++) machines[i].step(dt, i === active);
    separate();
    settle(3);
    if (fullT > 0) fullT -= dt;
  }
  const NAMES = { t: MAT.t.name, s: MAT.s.name, r: MAT.r.name, f: 'Loose fill' };
  let last = performance.now(), uiT = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    simStep(dt); upload();
    const m = machines[active];
    cam.tx += (m.x - cam.tx) * Math.min(1, dt * 4); cam.ty += (m.y - cam.ty) * Math.min(1, dt * 4); cam.tz += (m.z - cam.tz) * Math.min(1, dt * 4);
    const h = cam.dist * Math.cos(cam.pitch);
    camera.position.set(cam.tx - Math.cos(cam.yaw) * h, cam.ty + cam.dist * Math.sin(cam.pitch), cam.tz + Math.sin(cam.yaw) * h);
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 1);
    camera.lookAt(cam.tx, cam.ty + 1.5, cam.tz);
    sun.position.set(cam.tx + 30, 50, cam.tz + 20); sun.target.position.set(cam.tx, 0, cam.tz);
    if ((uiT -= dt) <= 0) {
      uiT = 0.2;
      $('i-weight').textContent = `${(m.mass + (m.payload ? m.payload() : 0)).toFixed(1)} t · ${pressure(m).toFixed(0)} kPa`;
      $('i-tool').textContent = m.tool(); $('b-tool').style.width = Math.min(100, m.toolPct() * 100) + '%';
      $('i-drive').textContent = m.msg || (Math.abs(m.v) < 0.05 ? 'Stopped' : m.slip > 0.5 ? `Slipping ${Math.round(m.slip * 100)}%` : `${(Math.abs(m.v) * 3.6).toFixed(1)} km/h`);
      $('i-drive').classList.toggle('warn', !!m.msg || m.slip > 0.5);
      $('i-mat').textContent = NAMES[m.mat] || '—';
      let nt = null, nd = 1e9; for (const t of machines) if (t.kind === 'truck') { const d = Math.hypot(t.x - m.x, t.z - m.z); if (d < nd) { nd = d; nt = t; } }
      $('i-truck').textContent = nt ? `${nt.name.replace(' Dump Truck', '')}: ${pLoose(nt.load).toFixed(1)} m³ · ${pMass(nt.load).toFixed(1)} t` : '—';
      $('i-moist').textContent = MO.name;
      $('i-dug').textContent = `${dug.toFixed(1)} m³`;
      const g = padStats();
      $('i-strip').textContent = Math.round(g.stripped * 100) + '%'; $('b-strip').style.width = (g.stripped * 100) + '%';
      $('i-grade').textContent = Math.round(g.onGrade * 100) + '%'; $('b-grade').style.width = (g.onGrade * 100) + '%';
      $('i-comp').textContent = g.fillCells ? Math.round(g.compacted * 100) + '%' : 'no fill yet'; $('b-comp').style.width = (g.compacted * 100) + '%';
      $('i-cf').textContent = `${g.cut.toFixed(0)} · ${g.fill.toFixed(0)} m³`;
    }
    if (toastT > 0 && (toastT -= dt) <= 0) $('toast').style.display = 'none';
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  setMoist(1); newSite(); select(0);
  window.Sandbox = { cam, N, CS, AREA, H, FD, FB, FT, FR, TOPB, ROCK, MAT, machines, key, TARGET, heightAt, cellAt, takeFrom, addTo, dropSpread, settle, compIdx, padStats, totalBank, select, setMoist, newSite, step: simStep, P0, pVol, pLoose, pMass, get dug() { return dug; }, get active() { return active; } }; // for tests
  requestAnimationFrame(frame);
})();
