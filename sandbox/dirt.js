// Dirt Sandbox: a blank test site for dirt physics before it goes into Hollow Creek.
// The ground is a height field (0.25 m cells, metres throughout). Soil is cut by the excavator bucket and the dozer
// blade, swells by 25% when it's dug (bank m³ -> loose m³), and every loose slope steeper than its angle of repose
// (about 34°) slumps until it's stable. A dump truck hauls it, and a level pad shows cut and fill against grade.
'use strict';
(() => {
  const N = 240, CS = 0.25, SIZE = N * CS, HALF = SIZE / 2, AREA = CS * CS;
  const SWELL = 1.25, REPOSE = Math.tan(34 * Math.PI / 180) * CS, BANK_REPOSE = Math.tan(60 * Math.PI / 180) * CS; // loose dirt slumps at 34°, undisturbed bank stands to ~60°
  const H = new Float32Array(N * N), LOOSE = new Float32Array(N * N), D = new Uint8Array(N * N); // height, loose depth on top, disturbed (no grass)
  const TARGET = { x0: -14, x1: 2, z0: -2, z1: 10, y: 0 }; // the pad to grade
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const idx = (cx, cz) => cz * N + cx;
  const cellOf = (x, z) => [Math.floor((x + HALF) / CS), Math.floor((z + HALF) / CS)];
  const inGrid = (cx, cz) => cx >= 0 && cz >= 0 && cx < N && cz < N;
  function heightAt(x, z) { // bilinear between cell centres
    const fx = clamp((x + HALF) / CS - 0.5, 0, N - 1.001), fz = clamp((z + HALF) / CS - 0.5, 0, N - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = H[idx(ix, iz)], b = H[idx(ix + 1, iz)], c = H[idx(ix, iz + 1)], d = H[idx(ix + 1, iz + 1)];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }

  // ---------- the site ----------
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  function newSite() {
    seed = 1 + Math.floor(Math.random() * 1e6);
    const p = [rnd() * 6, rnd() * 6, rnd() * 6, rnd() * 6];
    for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) {
      const x = (cx + 0.5) * CS - HALF, z = (cz + 0.5) * CS - HALF;
      H[idx(cx, cz)] = 0.9 * Math.sin(x * 0.07 + p[0]) + 0.7 * Math.cos(z * 0.06 + p[1]) + 0.25 * Math.sin((x + z) * 0.18 + p[2]) + 0.08 * Math.sin(x * 0.9 + p[3]) * Math.cos(z * 0.8) + z * 0.035;
    }
    LOOSE.fill(0); D.fill(0);
    // the pad is set at the average ground level over it, so the cut balances the fill (before swell)
    let s = 0, n = 0;
    forPad((i) => { s += H[i]; n++; });
    TARGET.y = Math.round((s / n) * 20) / 20;
    $('i-target').textContent = TARGET.y.toFixed(2) + ' m';
    dug = 0; truck.load = 0; ex.load = 0; dz.carry = 0;
    for (const m of [ex, dz, truck]) m.reset();
    dirtyAll();
  }
  function forPad(f) {
    const [a0, b0] = cellOf(TARGET.x0, TARGET.z0), [a1, b1] = cellOf(TARGET.x1, TARGET.z1);
    for (let cz = b0; cz < b1; cz++) for (let cx = a0; cx < a1; cx++) f(idx(cx, cz), cx, cz);
  }

  // ---------- soil moves ----------
  let dug = 0; // bank m³ taken out of the ground
  // take soil off a cell down to height y; returns the bank volume removed (loose material on top comes off first, at its loose volume)
  function cutTo(cx, cz, y, maxBank) {
    if (!inGrid(cx, cz)) return 0;
    const i = idx(cx, cz); if (H[i] <= y) return 0;
    let dh = Math.min(H[i] - y, maxBank / AREA);
    const fromLoose = Math.min(dh, LOOSE[i]);
    LOOSE[i] -= fromLoose; H[i] -= dh; D[i] = 1;
    const bank = fromLoose / SWELL + (dh - fromLoose); // loose soil was already swollen
    dug += (dh - fromLoose) * AREA; wake(cx, cz);
    return bank * AREA;
  }
  // drop loose soil (given as bank m³) on a cell; it lands swollen
  function dropOn(cx, cz, bank) {
    if (!inGrid(cx, cz) || bank <= 0) return;
    const i = idx(cx, cz), dh = (bank * SWELL) / AREA;
    H[i] += dh; LOOSE[i] += dh; D[i] = 1; wake(cx, cz);
  }
  function dropSpread(x, z, bank, r) { // a bucket or a bed emptying: a little cone of soil
    const [c0, z0] = cellOf(x - r, z - r), [c1, z1] = cellOf(x + r, z + r), cells = [];
    let wsum = 0;
    for (let cz = z0; cz <= z1; cz++) for (let cx = c0; cx <= c1; cx++) { const px = (cx + 0.5) * CS - HALF, pz = (cz + 0.5) * CS - HALF, d = Math.hypot(px - x, pz - z) / r; if (d < 1 && inGrid(cx, cz)) { const w = 1 - d; cells.push([cx, cz, w]); wsum += w; } }
    for (const [cx, cz, w] of cells) dropOn(cx, cz, bank * w / wsum);
  }
  // slumping: any step steeper than the angle of repose sheds half its excess downhill; bank soil stands steeper than loose soil
  let act = null; // the region still settling
  function wake(cx, cz) { if (!act) act = { x0: cx, x1: cx, z0: cz, z1: cz }; else { act.x0 = Math.min(act.x0, cx); act.x1 = Math.max(act.x1, cx); act.z0 = Math.min(act.z0, cz); act.z1 = Math.max(act.z1, cz); } markDirty(cx, cz); }
  const NB = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  function settle(iters) {
    for (let it = 0; it < iters && act; it++) {
      const x0 = Math.max(1, act.x0 - 1), x1 = Math.min(N - 2, act.x1 + 1), z0 = Math.max(1, act.z0 - 1), z1 = Math.min(N - 2, act.z1 + 1);
      let moved = 0; act = null;
      for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
        const i = idx(cx, cz);
        for (const [dx, dz] of NB) {
          const j = idx(cx + dx, cz + dz), d = H[i] - H[j];
          const lim = LOOSE[i] > 0.01 ? REPOSE : BANK_REPOSE; // loose soil on top slides at 34°, a dug bank holds a steep face
          if (d <= lim + 1e-4) continue;
          let m = (d - lim) * 0.25;
          if (LOOSE[i] <= 0.01) m *= 0.5; // a bank face crumbles slowly
          const fromLoose = Math.min(m, LOOSE[i]);
          LOOSE[i] -= fromLoose; H[i] -= m; D[i] = 1;
          H[j] += m; LOOSE[j] += m; D[j] = 1; // what falls is loose
          moved += m; wake(cx, cz); wake(cx + dx, cz + dz);
        }
      }
      if (moved < 1e-4) act = null;
    }
  }

  // ---------- renderer ----------
  const canvas = $('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#a9c0d2'); scene.fog = new THREE.Fog('#a9c0d2', 70, 160);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight('#dfeaf5', '#5a4a36', 0.65));
  const sun = new THREE.DirectionalLight('#fff3dc', 1.6);
  sun.position.set(30, 50, 20); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 150 }); sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  // the ground mesh: one vertex per cell centre
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), ind = [];
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) { const i = idx(cx, cz); pos[i * 3] = (cx + 0.5) * CS - HALF; pos[i * 3 + 2] = (cz + 0.5) * CS - HALF; }
  for (let cz = 0; cz < N - 1; cz++) for (let cx = 0; cx < N - 1; cx++) { const a = idx(cx, cz), b = a + 1, c = a + N, d = c + 1; ind.push(a, c, b, b, c, d); }
  geo.setIndex(ind);
  const aPos = new THREE.BufferAttribute(pos, 3), aNor = new THREE.BufferAttribute(nor, 3), aCol = new THREE.BufferAttribute(col, 3);
  for (const a of [aPos, aNor, aCol]) a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', aPos); geo.setAttribute('normal', aNor); geo.setAttribute('color', aCol);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), SIZE);
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const ground = new THREE.Mesh(geo, groundMat); ground.receiveShadow = true; scene.add(ground);
  // a flat apron of grass around the plot so it isn't floating in the sky
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: '#5d8a3e', roughness: 1 }));
  apron.rotation.x = -Math.PI / 2; apron.position.y = -1.6; apron.receiveShadow = true; scene.add(apron);
  // stakes and string line around the pad
  const padLine = new THREE.Group(); scene.add(padLine);
  function buildPadLine() {
    padLine.clear();
    const stake = new THREE.MeshStandardMaterial({ color: '#d9c39a' }), flag = new THREE.MeshStandardMaterial({ color: '#ff5a8a' });
    const corners = [[TARGET.x0, TARGET.z0], [TARGET.x1, TARGET.z0], [TARGET.x1, TARGET.z1], [TARGET.x0, TARGET.z1]];
    const pts = [];
    for (const [x, z] of corners) {
      const y = heightAt(x, z), s = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.2, 0.05), stake); s.position.set(x, y + 0.45, z); s.castShadow = true; padLine.add(s);
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.06), flag); f.position.set(x, y + 1.0, z); padLine.add(f);
      pts.push(new THREE.Vector3(x, TARGET.y + 0.02, z));
    }
    pts.push(pts[0].clone());
    padLine.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ff5a8a' })));
  }

  let dirty = null, gradeView = false;
  function markDirty(cx, cz) { if (!dirty) dirty = { x0: cx, x1: cx, z0: cz, z1: cz }; else { dirty.x0 = Math.min(dirty.x0, cx); dirty.x1 = Math.max(dirty.x1, cx); dirty.z0 = Math.min(dirty.z0, cz); dirty.z1 = Math.max(dirty.z1, cz); } }
  function dirtyAll() { dirty = { x0: 0, x1: N - 1, z0: 0, z1: N - 1 }; buildPadLine(); }
  const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const inPad = (x, z) => x >= TARGET.x0 && x < TARGET.x1 && z >= TARGET.z0 && z < TARGET.z1;
  function upload() {
    if (!dirty) return;
    const x0 = Math.max(0, dirty.x0 - 1), x1 = Math.min(N - 1, dirty.x1 + 1), z0 = Math.max(0, dirty.z0 - 1), z1 = Math.min(N - 1, dirty.z1 + 1);
    dirty = null;
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const i = idx(cx, cz), h = H[i];
      pos[i * 3 + 1] = h;
      const hl = H[idx(Math.max(0, cx - 1), cz)], hr = H[idx(Math.min(N - 1, cx + 1), cz)], hd = H[idx(cx, Math.max(0, cz - 1))], hu = H[idx(cx, Math.min(N - 1, cz + 1))];
      let nx = hl - hr, ny = 2 * CS, nz = hd - hu; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      nor[i * 3] = nx; nor[i * 3 + 1] = ny; nor[i * 3 + 2] = nz;
      const v = hash(cx, cz), slope = 1 - ny;
      let r, g, b;
      if (!D[i]) { r = 0.30 + v * 0.05; g = 0.47 + v * 0.07; b = 0.20; if (v > 0.93) { r += 0.08; g += 0.06; } } // sod
      else if (LOOSE[i] > 0.02) { const w = Math.min(1, LOOSE[i] * 3); r = 0.42 - w * 0.08 + v * 0.05; g = 0.30 - w * 0.06 + v * 0.04; b = 0.19 - w * 0.04 + v * 0.03; } // loose, darker and lumpier
      else { r = 0.55 + v * 0.05 - slope * 0.1; g = 0.42 + v * 0.04 - slope * 0.08; b = 0.28 + v * 0.03; } // cut bank: lighter, smooth subsoil
      if (gradeView) {
        const x = pos[i * 3], z = pos[i * 3 + 2];
        if (inPad(x, z)) { const e = h - TARGET.y; if (Math.abs(e) <= 0.05) { r = 0.42; g = 0.78; b = 0.36; } else if (e > 0) { const t = Math.min(1, e / 1.2); r = 0.85; g = 0.45 - t * 0.25; b = 0.35 - t * 0.2; } else { const t = Math.min(1, -e / 1.2); r = 0.35 - t * 0.2; g = 0.6 - t * 0.2; b = 0.9; } }
      }
      col[i * 3] = r * r; col[i * 3 + 1] = g * g; col[i * 3 + 2] = b * b; // the colours above are picked in sRGB; the buffer wants linear
    }
    const start = z0 * N * 3, count = (z1 - z0 + 1) * N * 3;
    for (const a of [aPos, aNor, aCol]) { a.updateRange.offset = start; a.updateRange.count = count; a.needsUpdate = true; }
  }

  // ---------- machines ----------
  const M = (c, r = 0.7, m = 0.1) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; return o; };
  const cyl = (r, l, mat, x, y, z, ax = 'z') => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 16), mat); if (ax === 'z') o.rotation.x = Math.PI / 2; else if (ax === 'x') o.rotation.z = Math.PI / 2; o.position.set(x, y, z); o.castShadow = true; return o; };
  const YEL = M('#e8a21a', 0.55, 0.15), BLK = M('#24262a', 0.8), STEEL = M('#6f747a', 0.45, 0.6), GLASS = M('#26343d', 0.15, 0.4), DIRT = M('#5e4128', 1), RED = M('#b8382a', 0.5, 0.2), WHITE = M('#e9e7e1', 0.5);
  const fwd = (a) => new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
  function trackSet(len, w, gauge, h) { // two crawler tracks with sprockets and rollers
    const g = new THREE.Group();
    for (const s of [1, -1]) {
      g.add(box(len, h, w, BLK, 0, h / 2, s * gauge / 2));
      g.add(cyl(h * 0.55, w * 1.02, STEEL, len / 2 - h * 0.5, h * 0.55, s * gauge / 2), cyl(h * 0.5, w * 1.02, STEEL, -len / 2 + h * 0.5, h * 0.5, s * gauge / 2));
      for (let k = 0; k < 18; k++) g.add(box(0.06, 0.05, w * 1.04, STEEL, -len / 2 + 0.2 + k * (len - 0.4) / 17, h + 0.01, s * gauge / 2)); // grousers
    }
    g.add(box(len * 0.7, h * 0.5, gauge - w, STEEL, 0, h * 0.6, 0));
    return g;
  }
  // a machine sits on the ground under its footprint and tips with it
  function sitOnGround(m, halfL, halfW) {
    const f = fwd(m.a), r = new THREE.Vector3(Math.sin(m.a), 0, Math.cos(m.a));
    const s = (u, v) => heightAt(m.x + f.x * u + r.x * v, m.z + f.z * u + r.z * v);
    const fr = (s(halfL, halfW) + s(halfL, -halfW)) / 2, bk = (s(-halfL, halfW) + s(-halfL, -halfW)) / 2, lf = (s(halfL, -halfW) + s(-halfL, -halfW)) / 2, rt = (s(halfL, halfW) + s(-halfL, halfW)) / 2;
    const y = Math.max((fr + bk) / 2, (lf + rt) / 2);
    m.y += (y - m.y) * 0.5;
    m.pitch += (Math.atan2(fr - bk, halfL * 2) - m.pitch) * 0.3; m.roll += (Math.atan2(rt - lf, halfW * 2) - m.roll) * 0.3;
    m.g.position.set(m.x, m.y, m.z); m.g.rotation.set(0, 0, 0); m.g.rotateY(m.a); m.g.rotateZ(m.pitch); m.g.rotateX(-m.roll);
    return { f, r };
  }
  // drive: speed eases toward the target, slower uphill, and a slope too steep stops it
  function drive(m, dt, fwdKey, backKey, leftKey, rightKey, top, turn) {
    const want = (key[fwdKey] ? 1 : 0) - (key[backKey] ? 1 : 0), steer = (key[leftKey] ? 1 : 0) - (key[rightKey] ? 1 : 0);
    const grade = Math.sin(m.pitch) * Math.sign(m.v || want || 1);
    const limit = top * clamp(1 - grade * 2.2, 0.25, 1.15) * (m.drag || 1);
    m.v += (want * limit - m.v) * Math.min(1, dt * (want ? 1.6 : 3));
    m.a += steer * turn * dt * (m.tracked ? 1 : clamp(m.v / top, -1, 1));
    const f = fwd(m.a), nx = m.x + f.x * m.v * dt, nz = m.z + f.z * m.v * dt;
    const ahead = heightAt(nx + f.x * 1.5 * Math.sign(m.v), nz + f.z * 1.5 * Math.sign(m.v)) - heightAt(m.x, m.z);
    if (ahead / 1.5 > 0.75) { m.v *= 0.3; return; } // a face steeper than ~37°: it can't climb that
    m.x = clamp(nx, -HALF + 3, HALF - 3); m.z = clamp(nz, -HALF + 3, HALF - 3);
  }

  // excavator (20 t class): crawler, swinging house, 5.7 m boom, 2.9 m stick, 1.1 m³ bucket
  const ex = { name: 'Excavator', x: 6, z: 14, y: 0, a: Math.PI / 2, v: 0, pitch: 0, roll: 0, tracked: true, swing: Math.PI, boom: 0.45, stick: -1.6, bucket: -1.9, load: 0, cap: 1.1 / SWELL };
  ex.reset = () => Object.assign(ex, { x: 6, z: 14, a: Math.PI / 2, v: 0, swing: Math.PI, boom: 0.45, stick: -1.6, bucket: -1.9, load: 0 });
  {
    const g = ex.g = new THREE.Group(); g.add(trackSet(4.5, 0.6, 2.6, 0.85));
    const house = ex.house = new THREE.Group(); house.position.y = 1.0; g.add(house);
    house.add(box(3.0, 1.0, 2.5, YEL, -0.5, 0.55, 0), box(1.2, 0.9, 2.5, M('#d9951a', 0.6), -1.95, 0.5, 0)); // deck, counterweight
    house.add(box(1.0, 1.6, 0.95, YEL, 0.55, 1.6, 0.72), box(0.04, 1.1, 0.8, GLASS, 1.06, 1.75, 0.72), box(0.9, 1.0, 0.03, GLASS, 0.55, 1.8, 1.2)); // cab and glass
    house.add(box(0.5, 0.7, 0.1, BLK, -1.4, 1.25, -0.9)); // exhaust stack box
    const boom = ex.boomG = new THREE.Group(); boom.position.set(0.6, 1.1, -0.25); house.add(boom);
    boom.add(box(5.7, 0.55, 0.5, YEL, 2.85, 0, 0), cyl(0.09, 1.9, STEEL, 1.4, -0.45, 0.0, 'x'));
    const stick = ex.stickG = new THREE.Group(); stick.position.set(5.7, 0, 0); boom.add(stick);
    stick.add(box(2.9, 0.42, 0.4, YEL, 1.45, 0, 0));
    const bucket = ex.bucketG = new THREE.Group(); bucket.position.set(2.9, 0, 0); stick.add(bucket);
    bucket.add(box(1.1, 0.08, 1.1, BLK, 0.6, -0.35, 0), box(0.08, 0.8, 1.1, BLK, 0.08, 0, 0), box(1.1, 0.08, 1.1, BLK, 0.55, 0.35, 0));
    for (const z of [-0.56, 0.56]) bucket.add(box(1.15, 0.78, 0.05, BLK, 0.58, 0, z));
    for (let k = 0; k < 5; k++) bucket.add(box(0.18, 0.06, 0.08, STEEL, 1.2, -0.33, -0.44 + k * 0.22)); // teeth
    const fill = ex.fillM = box(0.9, 0.6, 0.98, DIRT, 0.55, 0, 0); fill.visible = false; bucket.add(fill);
    ex.tip = new THREE.Object3D(); ex.tip.position.set(1.3, -0.33, 0); bucket.add(ex.tip);
    scene.add(g);
  }
  // dozer (D6 class): 3.4 m blade with lift
  const dz = { name: 'Dozer', x: -18, z: 18, y: 0, a: 0, v: 0, pitch: 0, roll: 0, tracked: true, blade: 0.3, carry: 0, cut: 0 };
  dz.reset = () => Object.assign(dz, { x: -18, z: 18, a: 0, v: 0, blade: 0.3, carry: 0 });
  {
    const g = dz.g = new THREE.Group(); g.add(trackSet(3.3, 0.55, 2.0, 0.75));
    g.add(box(2.6, 1.1, 1.6, YEL, 0.3, 1.25, 0), box(1.3, 1.3, 1.7, YEL, -0.9, 1.9, 0), box(1.25, 1.0, 1.6, GLASS, -0.9, 2.95, 0), box(1.4, 0.08, 1.8, YEL, -0.9, 3.5, 0));
    g.add(box(0.2, 0.9, 0.2, BLK, 1.0, 2.1, 0.5));
    const blade = dz.bladeG = new THREE.Group(); g.add(blade);
    blade.add(box(0.28, 1.15, 3.4, YEL, 2.25, 0.58, 0), box(0.1, 0.1, 3.4, STEEL, 2.4, 0.03, 0));
    for (const s of [1, -1]) blade.add(box(1.6, 0.18, 0.18, YEL, 1.35, 0.45, s * 1.1));
    const pile = dz.pileM = box(0.8, 0.5, 3.0, DIRT, 2.75, 0.25, 0); pile.visible = false; blade.add(pile);
    scene.add(g);
  }
  // tandem dump truck, 10 m³ box
  const truck = { name: 'Dump truck', x: -4, z: 20, y: 0, a: Math.PI, v: 0, pitch: 0, roll: 0, tracked: false, load: 0, cap: 10, bed: 0, raising: false };
  truck.reset = () => Object.assign(truck, { x: -4, z: 20, a: Math.PI, v: 0, load: 0, bed: 0, raising: false });
  {
    const g = truck.g = new THREE.Group();
    g.add(box(7.6, 0.3, 1.0, BLK, 0, 0.95, 0));
    g.add(box(1.9, 1.7, 2.45, RED, 2.9, 1.95, 0), box(0.05, 0.8, 2.1, GLASS, 3.86, 2.3, 0), box(1.2, 1.0, 2.4, RED, 3.55, 1.45, 0));
    for (const [x, s] of [[3.0, 1], [-1.6, 1], [-2.95, 1]]) for (const z of [1.05, -1.05]) g.add(cyl(0.52, 0.5, BLK, x, 0.52, z));
    const bed = truck.bedG = new THREE.Group(); bed.position.set(-3.6, 1.15, 0); g.add(bed); // pivot at the rear
    bed.add(box(5.4, 0.12, 2.4, STEEL, 2.75, 0.06, 0));
    for (const z of [1.17, -1.17]) bed.add(box(5.4, 1.15, 0.08, M('#8a8f96', 0.5, 0.5), 2.75, 0.62, z));
    bed.add(box(0.1, 1.5, 2.4, M('#8a8f96', 0.5, 0.5), 5.45, 0.8, 0), box(0.08, 1.1, 2.3, M('#7a7f86', 0.5, 0.5), 0.04, 0.6, 0));
    const load = truck.loadM = box(5.2, 1, 2.25, DIRT, 2.75, 0.5, 0); load.visible = false; bed.add(load);
    scene.add(g);
  }
  const machines = [ex, dz, truck];
  let active = 0;
  function select(i) { active = i; document.querySelectorAll('#tabs button[data-m]').forEach((b) => b.classList.toggle('on', +b.dataset.m === i)); $('i-machine').textContent = machines[i].name; }

  // ---------- per-frame machine physics ----------
  const tipPrev = new THREE.Vector3(), tipNow = new THREE.Vector3();
  function stepExcavator(dt) {
    const m = ex, on = active === 0;
    if (on) drive(m, dt, 'w', 's', 'a', 'd', 1.6, 0.7); else m.v *= 0.9;
    sitOnGround(m, 2.2, 1.3);
    // hydraulics: each function at its own rate; digging slows the stick and bucket as the load fights back
    const resist = m.digging ? 0.45 : 1;
    if (on) {
      m.swing += ((key.q ? 1 : 0) - (key.e ? 1 : 0)) * 0.75 * dt;
      m.boom = clamp(m.boom + ((key.i ? 1 : 0) - (key.k ? 1 : 0)) * 0.45 * dt, -0.75, 1.05);
      m.stick = clamp(m.stick + ((key.j ? 1 : 0) - (key.l ? 1 : 0)) * 0.6 * dt * resist, -2.65, -0.45);
      m.bucket = clamp(m.bucket + ((key.o ? 1 : 0) - (key.u ? 1 : 0)) * 1.1 * dt * resist, -2.7, 0.7);
    }
    m.house.rotation.y = m.swing; m.boomG.rotation.z = m.boom; m.stickG.rotation.z = m.stick; m.bucketG.rotation.z = m.bucket;
    m.g.updateMatrixWorld(true);
    tipPrev.copy(m.tipW || m.tip.getWorldPosition(tipNow)); m.tip.getWorldPosition(tipNow); m.tipW = tipNow.clone();
    // the cutting edge: a 1.1 m line across the bucket at the teeth, swept from last frame to this one
    const across = new THREE.Vector3(0, 0, 1).applyQuaternion(m.bucketG.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
    const holds = m.bucket < -0.35; // the bucket mouth faces up enough to keep what it cuts
    m.digging = false;
    const moved = tipNow.distanceTo(tipPrev);
    if (moved > 0.0005 && holds && m.load < m.cap - 1e-4) {
      const steps = Math.ceil(moved / (CS * 0.5));
      for (let s = 1; s <= steps; s++) {
        const p = tipPrev.clone().lerp(tipNow, s / steps);
        for (let w = -0.55; w <= 0.55; w += CS * 0.6) {
          const q = p.clone().addScaledVector(across, w), [cx, cz] = cellOf(q.x, q.z);
          if (!inGrid(cx, cz) || H[idx(cx, cz)] <= q.y) continue;
          const got = cutTo(cx, cz, q.y, m.cap - m.load); m.load += got; if (got > 0) m.digging = true;
          if (m.load >= m.cap - 1e-4) break;
        }
      }
    }
    // dumping: open the bucket and it empties, into the truck bed if it's over it
    if (m.load > 0 && m.bucket > -0.15) {
      const out = Math.min(m.load, dt * 1.6 * (m.bucket + 0.4)), bed = overBed(tipNow);
      if (bed) { truck.load = Math.min(truck.cap, truck.load + out * SWELL); }
      else dropSpread(tipNow.x - across.x * 0, tipNow.z, out, 0.7);
      m.load -= out;
      if (bed && truck.load >= truck.cap) toast('The truck is full. Drive it to a spoil pile and press X to dump.');
    }
    m.fillM.visible = m.load > 0.01; const f = m.load / m.cap; m.fillM.scale.set(1, Math.max(0.05, f), 1); m.fillM.position.y = -0.35 + 0.3 * f;
  }
  function overBed(p) { // is a point over the truck's open box?
    const f = fwd(truck.a), r = new THREE.Vector3(Math.sin(truck.a), 0, Math.cos(truck.a)), dx = p.x - truck.x, dz2 = p.z - truck.z;
    const u = dx * f.x + dz2 * f.z, v = dx * r.x + dz2 * r.z;
    return truck.bed < 0.05 && u > -3.6 && u < 1.8 && Math.abs(v) < 1.2 && p.y > truck.y + 1.6 && p.y < truck.y + 6;
  }
  function stepDozer(dt) {
    const m = dz, on = active === 1;
    const BLADE_CAP = 3.0; // bank m³ a 3.4 m blade rolls ahead of it (about 3.7 m³ loose)
    m.drag = clamp(1 - (m.carry / BLADE_CAP) * 0.55, 0.3, 1); // a full blade bogs it down
    if (on) { drive(m, dt, 'w', 's', 'a', 'd', 2.6, 0.9); m.blade = clamp(m.blade + ((key.r ? 1 : 0) - (key.f ? 1 : 0)) * 0.35 * dt, -0.45, 0.9); } else m.v *= 0.9;
    const { f, r } = sitOnGround(m, 1.6, 1.0);
    m.bladeG.position.y = m.blade;
    // the cutting edge: what's above it gets peeled off into the roll of soil ahead of the blade; reversing leaves it behind
    const edgeY = m.y + m.blade + Math.sin(m.pitch) * 2.4, bx = m.x + f.x * 2.45, bz = m.z + f.z * 2.45;
    if (m.v > 0.05) {
      for (let w = -1.7; w <= 1.7; w += CS * 0.7) {
        const [cx, cz] = cellOf(bx + r.x * w, bz + r.z * w);
        m.carry += cutTo(cx, cz, edgeY, 0.02 + m.v * dt * 0.6);
      }
      // a full blade can't hold more: the extra heaps up just ahead of it (and gets pushed again next metre)
      if (m.carry > BLADE_CAP) { const ex2 = m.carry - BLADE_CAP; m.carry = BLADE_CAP; for (let w = -1.6; w <= 1.6; w += CS) { const [cx, cz] = cellOf(bx + f.x * 0.55 + r.x * w, bz + f.z * 0.55 + r.z * w); dropOn(cx, cz, ex2 / (3.2 / CS + 1)); } }
      // the roll ahead of the blade rides along; some spills off the ends and under the edge
      const spill = m.carry * Math.min(1, dt * 0.25);
      for (const s of [1.85, -1.85]) { const [cx, cz] = cellOf(bx + r.x * s + f.x * 0.3, bz + r.z * s + f.z * 0.3); dropOn(cx, cz, spill * 0.35); }
      m.carry -= spill * 0.7;
    }
    if (m.carry > 0.01 && (m.v <= 0.05 || m.blade > 0.6)) { // stopped, reversing or blade lifted: the roll stays where it is
      for (let w = -1.6; w <= 1.6; w += CS) { const [cx, cz] = cellOf(bx + f.x * 0.45 + r.x * w, bz + f.z * 0.45 + r.z * w); dropOn(cx, cz, m.carry / (3.2 / CS + 1)); }
      m.carry = 0;
    }
    m.pileM.visible = m.carry > 0.05; m.pileM.scale.set(1, clamp(m.carry / 3, 0.15, 2.2), 1); m.pileM.position.y = 0.25 * m.pileM.scale.y - m.blade * 0;
  }
  function stepTruck(dt) {
    const m = truck, on = active === 2;
    m.drag = 1 - (m.load / m.cap) * 0.35;
    if (on && m.bed < 0.05) drive(m, dt, 'w', 's', 'a', 'd', 6, 0.55); else m.v *= 0.85;
    const { f } = sitOnGround(m, 2.9, 1.1);
    m.bed = clamp(m.bed + (m.raising ? 0.35 : -0.5) * dt, 0, 0.9);
    m.bedG.rotation.z = m.bed;
    if (m.bed > 0.45 && m.load > 0) { // soil slides out the back and piles up behind the tailgate
      const out = Math.min(m.load, dt * 2.5 * (m.bed - 0.4));
      const bx = m.x - f.x * 4.6, bz = m.z - f.z * 4.6;
      dropSpread(bx, bz, out / SWELL, 1.4); m.load -= out;
    }
    m.loadM.visible = m.load > 0.05; m.loadM.scale.y = Math.max(0.05, (m.load / m.cap) * 1.25); m.loadM.position.y = 0.12 + m.loadM.scale.y / 2;
  }
  function separate() { // machines don't drive through each other
    const R = [2.6, 2.2, 3.2];
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const a = machines[i], b = machines[j], dx = b.x - a.x, dz2 = b.z - a.z, d = Math.hypot(dx, dz2), min = R[i] + R[j];
      if (d < min && d > 0.01) { const push = (min - d) / 2, ux = dx / d, uz = dz2 / d; a.x -= ux * push; a.z -= uz * push; b.x += ux * push; b.z += uz * push; a.v *= 0.5; b.v *= 0.5; }
    }
  }

  // ---------- grade check ----------
  let gradeT = 0;
  function gradeStats() {
    let on = 0, n = 0, cut = 0, fill = 0;
    forPad((i) => { const e = H[i] - TARGET.y; n++; if (Math.abs(e) <= 0.05) on++; else if (e > 0) cut += e * AREA; else fill += -e * AREA; });
    return { pct: on / n, cut, fill };
  }

  // ---------- input, camera, loop ----------
  const key = {};
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase(); key[k] = true;
    if (k === '1' || k === '2' || k === '3') select(+k - 1);
    if (k === 'x' && active === 2) truck.raising = !truck.raising;
    if (k === 'g') toggleGrade();
    if (k === 'n') newSite();
  });
  addEventListener('keyup', (e) => { key[e.key.toLowerCase()] = false; });
  addEventListener('blur', () => { for (const k in key) key[k] = false; });
  document.querySelectorAll('#tabs button[data-m]').forEach((b) => b.addEventListener('click', () => select(+b.dataset.m)));
  $('b-grade-view').addEventListener('click', toggleGrade);
  function toggleGrade() { gradeView = !gradeView; $('legend').style.display = gradeView ? 'block' : 'none'; $('b-grade-view').classList.toggle('on', gradeView); dirty = { x0: 0, x1: N - 1, z0: 0, z1: N - 1 }; }
  let toastT = 0;
  function toast(t) { const el = $('toast'); if (el.textContent === t && toastT > 0) return; el.textContent = t; el.style.display = 'block'; toastT = 3; }
  const cam = { yaw: -0.9, pitch: 0.55, dist: 22, tx: 0, ty: 0, tz: 0 };
  let drag = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => { if (e.button === 2 || e.button === 1 || e.pointerType === 'touch') { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; cam.yaw -= (e.clientX - drag.x) * 0.006; cam.pitch = clamp(cam.pitch + (e.clientY - drag.y) * 0.005, 0.12, 1.45); drag = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = clamp(cam.dist * (1 + Math.sign(e.deltaY) * 0.1), 6, 70); }, { passive: false });
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    stepExcavator(dt); stepDozer(dt); stepTruck(dt); separate();
    settle(6); upload();
    const m = machines[active];
    cam.tx += (m.x - cam.tx) * Math.min(1, dt * 4); cam.ty += (m.y - cam.ty) * Math.min(1, dt * 4); cam.tz += (m.z - cam.tz) * Math.min(1, dt * 4);
    const h = cam.dist * Math.cos(cam.pitch);
    camera.position.set(cam.tx - Math.cos(cam.yaw) * h, cam.ty + cam.dist * Math.sin(cam.pitch), cam.tz + Math.sin(cam.yaw) * h);
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 1);
    camera.lookAt(cam.tx, cam.ty + 1.5, cam.tz);
    sun.position.set(cam.tx + 30, 50, cam.tz + 20); sun.target.position.set(cam.tx, 0, cam.tz);
    // readouts
    $('i-bucket').textContent = `${(ex.load * SWELL).toFixed(2)} / ${(ex.cap * SWELL).toFixed(2)} m³`; $('b-bucket').style.width = (ex.load / ex.cap * 100) + '%';
    $('i-truck').textContent = `${truck.load.toFixed(1)} / ${truck.cap.toFixed(1)} m³`; $('b-truck').style.width = (truck.load / truck.cap * 100) + '%';
    $('i-blade').textContent = `${(dz.carry * SWELL).toFixed(2)} m³`;
    $('i-dug').textContent = `${dug.toFixed(1)} m³`;
    if ((gradeT -= dt) <= 0) { gradeT = 0.5; const g = gradeStats(); $('i-grade').textContent = Math.round(g.pct * 100) + '%'; $('b-grade').style.width = (g.pct * 100) + '%'; $('i-cf').textContent = `${g.cut.toFixed(0)} · ${g.fill.toFixed(0)} m³`; }
    if (toastT > 0 && (toastT -= dt) <= 0) $('toast').style.display = 'none';
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  newSite(); select(0);
  const step = (dt) => { stepExcavator(dt); stepDozer(dt); stepTruck(dt); separate(); settle(6); };
  window.Sandbox = { H, LOOSE, ex, dz, truck, heightAt, cutTo, dropSpread, settle, gradeStats, key, TARGET, select, step, get dug() { return dug; } }; // for tests
  requestAnimationFrame(frame);
})();
