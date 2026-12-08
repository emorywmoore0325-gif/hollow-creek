// Hollow Creek — the owner's 2000 one-ton SuperCab long-bed dually (leveled, 22.5" polished wheels), built to measure.
// A standalone model: HC.F350.build() returns a THREE.Group holding the truck and nothing else.
// Units are metres. +X is forward, +Y up, +Z is the truck's RIGHT (passenger) side, so the driver sits at -Z.
// The root pivot is on the ground, centred between the axles. Wheel pivots sit at the hub centres:
//   Wheels/Wheel_FL ... each is a steer group (front only) > roll group > wheel and tyre meshes.
// Dimensions come from the factory spec (158" wheelbase, 37"/48" overhangs, 96" over the rear fenders)
// and heights from the owner's side-profile photo, scaled on the tyres (35" = 0.89 m).
'use strict';
(() => {
  const HC = (window.HC = window.HC || {});
  const T = () => window.THREE;

  // ---------- the numbers ----------
  const D = {
    wb: 4.013, fa: 4.013 / 2, ra: -4.013 / 2, // axle x
    bumperF: 4.013 / 2 + 0.79, bodyR: -0.63 - 2.44, bumperR: -0.63 - 2.44 - 0.12, nose: 2.655, frontShift: -0.205, vfit: 0.93, // fitted to the side photo
    tyreR: 0.445, tyreW: 0.31, rimR: 0.286, // 35x12.5 on a 22.5" wheel
    fTrack: 0.88, rOut: 1.065, rIn: 0.72, // wheel centre z
    archR: 0.50, archY: 0.68, // the lift leaves ~0.29 m above the tyres (photo)
    cabW: 2.03, fenderW: 2.44,
    rocker: 0.63, brk: 0.97, belt: 1.47, roof: 2.075, rail: 1.52,
    doorF: 1.34, doorSeam: 0.08, doorR: -0.43, cabBack: -0.60, bedF: -0.63,
  };

  // ---------- small geometry helpers ----------
  const V2 = (x, y) => new (T().Vector2)(x, y);
  function arc(cx, cy, r, a0, a1, n = 24) { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); p.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } return p; }
  function rrect(x0, y0, x1, y1, r, n = 6) { // rounded rectangle outline, counter-clockwise
    return [...arc(x1 - r, y0 + r, r, -Math.PI / 2, 0, n), ...arc(x1 - r, y1 - r, r, 0, Math.PI / 2, n), ...arc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, n), ...arc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, n)];
  }
  const shapeOf = (pts, holes = []) => { const s = new (T().Shape)(pts.map((p) => V2(p[0], p[1]))); for (const h of holes) s.holes.push(new (T().Path)(h.map((p) => V2(p[0], p[1])))); return s; };
  // extrude an XY outline across Z, `depth` thick overall, every outline edge rounded by `bev`
  function ext(pts, depth, bev, holes = [], seg = 4, bevSize = bev) {
    const THREE = T(), d = Math.max(0.001, depth - 2 * bev);
    const g = new THREE.ExtrudeGeometry(shapeOf(pts, holes), { depth: d, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bevSize, bevelOffset: -bevSize, bevelSegments: Math.max(seg, 5), curveSegments: 16 });
    g.translate(0, 0, -d / 2);
    return smooth(g, 38, true);
  }
  // smooth normals across shared corners, but keep creases sharper than `crease` degrees hard
  function smooth(g, crease = 38, caps = false) {
    g = g.index ? g.toNonIndexed() : g;
    const pos = g.attributes.position, n = pos.count, cosC = Math.cos((crease * Math.PI) / 180);
    const fn = new Float32Array(n * 3), key = (i) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const a = new (T().Vector3)(), b = new (T().Vector3)(), c = new (T().Vector3)();
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
      const nn = b.clone().sub(a).cross(c.clone().sub(a)); const area = nn.length(); if (area > 0) nn.divideScalar(area);
      for (let k = 0; k < 3; k++) { fn[(i + k) * 3] = nn.x; fn[(i + k) * 3 + 1] = nn.y; fn[(i + k) * 3 + 2] = nn.z; }
    }
    const groups = new Map();
    for (let i = 0; i < n; i++) { const k = key(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
    const out = new Float32Array(n * 3);
    for (const list of groups.values()) for (const i of list) {
      let x = 0, y = 0, z = 0;
      if (caps && Math.abs(fn[i * 3 + 2]) > 0.9995) { out[i * 3] = fn[i * 3]; out[i * 3 + 1] = fn[i * 3 + 1]; out[i * 3 + 2] = fn[i * 3 + 2]; continue; }
      for (const j of list) { if (caps && Math.abs(fn[j * 3 + 2]) > 0.9995) continue; const d = fn[i * 3] * fn[j * 3] + fn[i * 3 + 1] * fn[j * 3 + 1] + fn[i * 3 + 2] * fn[j * 3 + 2]; if (d >= cosC) { x += fn[j * 3]; y += fn[j * 3 + 1]; z += fn[j * 3 + 2]; } }
      const l = Math.hypot(x, y, z) || 1; out[i * 3] = x / l; out[i * 3 + 1] = y / l; out[i * 3 + 2] = z / l;
    }
    g.setAttribute('normal', new (T().BufferAttribute)(out, 3));
    return g;
  }
  // cut a mesh along the plane y = h: returns [below, above]. Gives the two-tone paint a dead-straight, level break.
  function splitY(g, h) {
    const THREE = T(); g = g.index ? g.toNonIndexed() : g;
    const P = g.attributes.position, N = g.attributes.normal, lo = [], hi = [], loN = [], hiN = [];
    const vtx = (i) => ({ p: [P.getX(i), P.getY(i), P.getZ(i)], n: [N.getX(i), N.getY(i), N.getZ(i)] });
    const lerp = (A, B) => { const t = (h - A.p[1]) / (B.p[1] - A.p[1]); const n = A.n.map((v, k) => v + (B.n[k] - v) * t), l = Math.hypot(...n) || 1; return { p: A.p.map((v, k) => v + (B.p[k] - v) * t), n: n.map((v) => v / l) }; };
    const push = (arr, arrN, tri) => { for (const v of tri) { arr.push(...v.p); arrN.push(...v.n); } };
    for (let i = 0; i < P.count; i += 3) {
      const v = [vtx(i), vtx(i + 1), vtx(i + 2)], up = v.map((q) => q.p[1] >= h);
      const nUp = up.filter(Boolean).length;
      if (nUp === 3) { push(hi, hiN, v); continue; }
      if (nUp === 0) { push(lo, loN, v); continue; }
      // rotate so the odd one out is first
      const odd = nUp === 1 ? up.indexOf(true) : up.indexOf(false), A = v[odd], B = v[(odd + 1) % 3], C = v[(odd + 2) % 3];
      const AB = lerp(A, B), AC = lerp(A, C);
      const single = [A, AB, AC], quad1 = [AB, B, C], quad2 = [AB, C, AC];
      if (nUp === 1) { push(hi, hiN, single); push(lo, loN, quad1); push(lo, loN, quad2); } else { push(lo, loN, single); push(hi, hiN, quad1); push(hi, hiN, quad2); }
    }
    const mk = (p, n) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); return q; };
    return [mk(lo, loN), mk(hi, hiN)];
  }
  const lathe = (pts, seg = 48) => smooth(new (T().LatheGeometry)(pts.map((p) => V2(p[0], p[1])), seg), 50);

  // ---------- surface tools: lofted skins, caps, sweeps ----------
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // smooth curve through [x, y] points (cubic Hermite with Catmull-Rom slopes), sorted by x
  function spline(pts) {
    return (x) => {
      if (x <= pts[0][0]) return pts[0][1];
      if (x >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
      let i = 0; while (x > pts[i + 1][0]) i++;
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)], h = p2[0] - p1[0];
      const m1 = ((p2[1] - p0[1]) / (p2[0] - p0[0])) * h, m2 = ((p3[1] - p1[1]) / (p3[0] - p1[0])) * h, t = (x - p1[0]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * p1[1] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[1] + (t3 - t2) * m2;
    };
  }
  // x stations from x0 to x1, packed tight round every wheel opening so the arch edges come out round
  function stations(x0, x1, step, arches = [], extra = []) {
    const s = new Set([x0, x1, ...extra.filter((x) => x > x0 && x < x1)]);
    for (let x = x0; x < x1; x += step) s.add(+x.toFixed(4));
    for (const [cx, r] of arches) {
      for (let k = 0; k <= 48; k++) { const x = cx + Math.cos((Math.PI * k) / 48) * r; if (x > x0 && x < x1) s.add(+x.toFixed(5)); }
      for (const x of [cx - r - 0.003, cx + r + 0.003]) if (x > x0 && x < x1) s.add(x);
    }
    return [...s].sort((a, b) => a - b);
  }
  // a skin through rows of [x, y, z] points (all rows the same length), smooth-shaded across the grid
  function skin(rows, closed = false) {
    const THREE = T(), n = rows.length, m = rows[0].length, pos = [], idx = [];
    for (const r of rows) for (const p of r) pos.push(p[0], p[1], p[2]);
    const mm = closed ? m : m - 1;
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < mm; j++) { const j2 = (j + 1) % m, a = i * m + j, b = (i + 1) * m + j, c = (i + 1) * m + j2, d = i * m + j2; idx.push(a, b, d, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    return g;
  }
  // make every normal face away from `c` (a point inside the part), flipping the winding if needed
  function orient(g, c) {
    g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal; let s = 0;
    for (let i = 0; i < P.count; i++) s += (P.getX(i) - c[0]) * N.getX(i) + (P.getY(i) - c[1]) * N.getY(i) + (P.getZ(i) - c[2]) * N.getZ(i);
    if (s < 0) { const I = g.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } g.index.needsUpdate = true; g.computeVertexNormals(); }
    return g;
  }
  // a flat cap over a closed loop of 3-D points (the loop lies in a plane); `drop` picks the axis to project away
  function cap(loop, drop) {
    const THREE = T(), ax = [0, 1, 2].filter((k) => k !== drop);
    const tris = THREE.ShapeUtils.triangulateShape(loop.map((p) => new THREE.Vector2(p[ax[0]], p[ax[1]])), []);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(loop.flat(), 3)); g.setIndex(tris.flat());
    return g;
  }
  // sweep a profile of [out, y] along a plan path of [x, z, nx, nz] (point and outward normal)
  const sweep = (path, prof) => skin(path.map(([x, z, nx, nz]) => prof.map(([d, y]) => [x + nx * d, y, z + nz * d])));
  // mirror a half section (right side, ending on the centreline) into a full one
  const mirrorSec = (half) => [...half, ...half.slice(0, -1).reverse().map((p) => [p[0], p[1], -p[2]])];
  // a thin dark line laid on a surface, for panel gaps: pts are [x, y, z] along the gap, `up` the surface normal
  function gapLine(pts, width = 0.005, up = [0, 1, 0]) {
    const rows = pts.map((p, i) => { const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)], t = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
      const sd = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]], l = Math.hypot(...sd) || 1;
      const e = [0, 1, 2].map((k) => (sd[k] / l) * width), lift = [0, 1, 2].map((k) => up[k] * 0.0025);
      return [[p[0] + e[0] + lift[0], p[1] + e[1] + lift[1], p[2] + e[2] + lift[2]], [p[0] - e[0] + lift[0], p[1] - e[1] + lift[1], p[2] - e[2] + lift[2]]]; });
    const g = skin(rows); g.computeVertexNormals(); return g;
  }

  // ---------- materials (one of each, shared) ----------
  let MAT = null;
  function mats() {
    if (MAT) return MAT;
    const THREE = T(), Phys = THREE.MeshPhysicalMaterial, Std = THREE.MeshStandardMaterial;
    const em = (c, i = 0) => new Std({ color: 0x111111, emissive: c, emissiveIntensity: i, roughness: 0.3 });
    MAT = {
      white: new Phys({ color: 0xf1f0ea, roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 }),
      tan: new Phys({ color: 0xa8946a, roughness: 0.36, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.08 }),
      chrome: new Std({ color: 0xffffff, roughness: 0.04, metalness: 1 }),
      alu: new Std({ color: 0xe8e8e8, roughness: 0.1, metalness: 1 }),
      black: new Std({ color: 0x151515, roughness: 0.6, metalness: 0 }),
      tex: new Std({ color: 0x1a1a1a, roughness: 0.88, metalness: 0 }),
      rubber: new Std({ color: 0x0b0b0b, roughness: 0.92, metalness: 0 }),
      wall: new Std({ color: 0x131313, roughness: 0.88, metalness: 0 }),
      under: new Std({ color: 0x202020, roughness: 0.7, metalness: 0.3 }),
      steelDark: new Std({ color: 0x2e2f31, roughness: 0.55, metalness: 0.6 }),
      reflector: new Std({ color: 0xe6e9ec, roughness: 0.22, metalness: 0.55 }),
      headRefl: new Std({ color: 0xe6e9ec, roughness: 0.2, metalness: 0.55, emissive: 0xfff4e0, emissiveIntensity: 0 }),
      silver: new Std({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.9 }),
      glass: new Phys({ color: 0x05070a, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.84, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false }),
      lens: new Phys({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.1, clearcoat: 1, depthWrite: false }),
      mirror: new Std({ color: 0xcfd6dc, roughness: 0.02, metalness: 1 }),
      seat: new Std({ color: 0x6e6658, roughness: 0.85 }), dash: new Std({ color: 0x2b2b2a, roughness: 0.75 }), cabFloor: new Std({ color: 0x1d1c1b, roughness: 0.9 }),
      liner: new Std({ color: 0x161616, roughness: 0.95 }), well: new Std({ color: 0x0e0e0e, roughness: 0.95, side: THREE.DoubleSide }),
      visor: new Phys({ color: 0x24282c, roughness: 0.18, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
      plate: new Std({ color: 0xf0a020, roughness: 0.45 }), oval: new Std({ color: 0x17357a, roughness: 0.25, metalness: 0.2 }),
      // lamps: emissive, so they glow under bloom at night but don't wash out in daylight
      head: em(0xfff6e6, 0.15), led: em(0xffffff, 0), fog: em(0xfff3dc, 0), rock: em(0xffffff, 0),
      amber: em(0xffa21a, 0.35), amberLens: new Std({ color: 0xc85a06, emissive: 0xff7a00, emissiveIntensity: 0.25, roughness: 0.2 }),
      red: em(0xd0141a, 0.35), redLens: new Std({ color: 0x52060a, emissive: 0xc0101a, emissiveIntensity: 0.1, roughness: 0.12, metalness: 0.2 }),
      reverse: new Std({ color: 0xd4d6d8, emissive: 0xffffff, emissiveIntensity: 0.04, roughness: 0.12, metalness: 0.5 }), brake: em(0xff1a1a, 0.4),
    };
    return MAT;
  }

  // ---------- build ----------
  function build(opt = {}) {
    const THREE = T(), M = mats(), root = new THREE.Group(); root.name = 'F350_Dually';
    const G = (name, parent = root) => { const g = new THREE.Group(); g.name = name; parent.add(g); return g; };
    const body = G('Body'), interior = G('Interior'), chassis = G('Chassis'), wheels = G('Wheels'), lights = G('Lights', body);
    const add = (parent, geo, mat, pos, rot, name) => { const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot); if (name) m.name = name; m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    const box = (w, h, d, bev = 0) => (bev > 0 ? ext(rrect(-w / 2, -h / 2, w / 2, h / 2, Math.min(bev, w / 2.1, h / 2.1), 3), d, Math.min(bev, d / 2.1), [], 2) : new THREE.BoxGeometry(w, h, d));
    const cyl = (r0, r1, h, n = 24) => new THREE.CylinderGeometry(r0, r1, h, n);
    const side = (fn) => { fn(1); fn(-1); };
    // paint one geometry in two tones: white above the break, tan below
    const twoTone = (parent, geo, pos, rot, name) => { const [lo, hi] = splitY(geo, D.brk - (pos ? pos[1] : 0)); add(parent, hi, M.white, pos, rot, name + '_White'); add(parent, lo, M.tan, pos, rot, name + '_Tan'); };
    const { fa, ra, archR, archY } = D, W = D.cabW;

    // ===== body panels: lofted skins, smooth like pressed steel =====
    const q = opt.lod ? (opt.lod > 1 ? 3 : 2) : 1; // coarser stations on the lower levels of detail
    const W2F = 1.0, W2C = D.cabW / 2, R = archR;
    const paint = (geo, inside, name) => { orient(geo, inside); twoTone(body, geo, null, null, name); };
    const solid = (parent, geo, inside, mat, name) => add(parent, orient(geo, inside), mat, null, null, name);

    // --- front clip: fenders and hood, crowned on top, rounded shoulders, wheel openings cut by the stations ---
    const hood = spline([[1.3, 1.618], [1.6, 1.604], [2.0, 1.565], [2.31, 1.52], [2.53, 1.478], [D.nose, 1.442]]);
    const noseIn = (x) => { const rc = 0.07, x0 = D.nose - rc; return x > x0 ? rc - Math.sqrt(Math.max(0, rc * rc - (x - x0) ** 2)) : 0; };
    const fBottom = (x) => { const d = x - fa; if (Math.abs(d) <= R) return archY + Math.sqrt(R * R - d * d); return d < 0 ? D.rocker : 0.74; };
    const clipSec = (x) => {
      const w = W2F - noseIn(x), yt = hood(x), yb = fBottom(x), r = 0.055, crown = 0.03, dome = (0.024 + 0.05 * sstep(1.75, 2.45, x)) * sstep(1.36, 1.62, x), h = [];
      h.push([x, yb, w - 0.035], [x, yb, w]);
      for (let k = 1; k <= 6; k++) { const t = k / 6; h.push([x, yb + (yt - r - yb) * t, w + 0.007 * Math.sin(Math.PI * t)]); }
      for (let k = 1; k <= 7; k++) { const a = (k / 7) * (Math.PI / 2); h.push([x, yt - r + Math.sin(a) * r, w - r + Math.cos(a) * r]); }
      for (let k = 1; k <= 14; k++) { const zz = (w - r) * (1 - k / 14), az = Math.abs(zz); h.push([x, yt + crown * (1 - (zz / (w - r)) ** 2) + dome * sstep(0.58, 0.47, az), zz]); }
      return mirrorSec(h);
    };
    const clipX = stations(1.33, D.nose, 0.03 * q, [[fa, R]], [0.06, 0.04, 0.025, 0.015, 0.008, 0.003].map((d) => D.nose - d));
    const clipRows = clipX.map(clipSec);
    paint(skin(clipRows), [2.1, 1.1, 0], 'Body_FrontClip');
    paint(cap(clipRows[clipRows.length - 1], 0), [2.0, 1.1, 0], 'Body_Nose');
    paint(cap(clipRows[0], 0), [2.0, 1.1, 0], 'Body_Cowl');
    side((s) => { // hood cut lines along the fender shoulders, and across the cowl
      const pts = []; for (let x = 1.37; x <= D.nose - 0.02; x += 0.04) { const w = W2F - noseIn(x), r = 0.055, zz = w - r - 0.07; pts.push([x, hood(x) + 0.03 * (1 - (zz / (w - r)) ** 2), s * zz]); }
      add(body, gapLine(pts, 0.003), M.black);
    });
    { const pts = []; for (let z = -0.84; z <= 0.841; z += 0.06) pts.push([1.375, hood(1.375) + 0.03 * (1 - (z / 0.915) ** 2) + 0.024 * sstep(0.47, 0.4, Math.abs(z)) * 0.05, z]); add(body, gapLine(pts, 0.003), M.black); }
    const liner = (cx, z0, z1, r) => { const g = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), 36, 1, true, Math.PI / 2, Math.PI); g.rotateX(Math.PI / 2); return add(body, g, M.well, [cx, archY, (z0 + z1) / 2], null, 'WheelWell'); };
    side((s) => liner(fa, s * 0.6, s * 0.985, R - 0.006));
    const archLip = (cx, r, zAt, s, name) => { const pts = []; for (let i = 0; i <= 48; i++) { const a = Math.PI - (i / 48) * Math.PI, x = cx + Math.cos(a) * r, y = archY + Math.sin(a) * r; pts.push(new THREE.Vector3(x, y, s * (zAt(x, y) - 0.004))); }
      twoTone(body, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, 0.017, 10, false), null, null, name); };
    side((s) => archLip(fa, R + 0.004, () => W2F + 0.007, s, 'Body_ArchLipF'));
    // cowl vent and wipers
    add(body, box(0.08, 0.02, 1.8), M.tex, [1.335, hood(1.335) + 0.012, 0]);
    side((s) => add(body, box(0.016, 0.014, 0.6), M.black, [1.4, hood(1.4) + 0.03, s * 0.32], [0, s * 0.1, 0]));

    // --- cab lower: door skins, open at the top, rounded at the back corners ---
    const backIn = (x) => { const rc = 0.06, x0 = D.cabBack + rc; return x < x0 ? rc - Math.sqrt(Math.max(0, rc * rc - (x0 - x) ** 2)) : 0; };
    const cabSec = (x) => {
      const w = W2C - backIn(x), yt = D.belt, yb = D.rocker, r = 0.035, rt = 0.07, h = [[x, yt, w - 0.09]];
      for (let k = 0; k <= 5; k++) { const a = (Math.PI / 2) * (1 - k / 5); h.push([x, yt - r + Math.sin(a) * r, w - r + Math.cos(a) * r]); }
      for (let k = 1; k <= 8; k++) { const t = k / 8; h.push([x, yt - r + (yb + rt - (yt - r)) * t, w + 0.007 * Math.sin(Math.PI * t)]); }
      for (let k = 1; k <= 5; k++) { const a = (k / 5) * (Math.PI / 2); h.push([x, yb + rt - Math.sin(a) * rt, w - rt + Math.cos(a) * rt]); }
      h.push([x, yb, 0]);
      return mirrorSec(h);
    };
    const cabRows = stations(D.cabBack, 1.37, 0.06 * q, [], [-0.598, -0.595, -0.59, -0.58, -0.57, -0.56, -0.55]).map(cabSec);
    paint(skin(cabRows), [0.4, 1.0, 0], 'Body_Cab');
    paint(cap(cabRows[0], 0), [0.4, 1.0, 0], 'Body_CabBack');

    // --- greenhouse: sides lean in (tumblehome), rounded roof edges, raked windshield ---
    const yB = D.belt - 0.005, yS = 1.995, zB = W2C - 0.03, zS = 0.878, ghR = 0.065;
    const xf = (y) => 1.31 + ((0.87 - 1.31) * (y - 1.465)) / (2.035 - 1.465), xb = D.cabBack + 0.004;
    const zPl = (y) => zB + ((zS - zB) * (y - yB)) / (yS - yB);
    const ghHalf = (() => {
      const h = [];
      for (let k = 0; k <= 6; k++) { const y = yB + (yS - yB) * (k / 6); h.push([y, zPl(y)]); }
      const a0 = 0.2, cz = zS - ghR * Math.cos(a0), cy = yS - ghR * Math.sin(a0);
      for (let k = 1; k <= 6; k++) { const a = a0 + (Math.PI / 2 - a0) * (k / 6); h.push([cy + Math.sin(a) * ghR, cz + Math.cos(a) * ghR]); }
      const zr = h[h.length - 1][1], yr = h[h.length - 1][0];
      for (let k = 1; k <= 10; k++) { const z = zr * (1 - k / 10); h.push([yr + 0.016 * (1 - (z / zr) ** 2), z]); }
      return h;
    })();
    const ghRows = []; for (let i = 0; i <= 16; i++) { const s = i / 16; ghRows.push(mirrorSec(ghHalf.map(([y, z]) => [xb + s * (xf(y) - xb), y, z]))); }
    solid(body, skin(ghRows), [0.3, 1.7, 0], M.white, 'Body_Greenhouse');
    solid(body, cap(ghRows[0], 0), [0.3, 1.7, 0], M.white, 'Body_BackWall');
    { // windshield: black-out border with the glass set in it, in the raked plane
      const n = [0.79, 0.61], loop = ghRows[ghRows.length - 1], off = (p, d) => [p[0] + n[0] * d, p[1] + n[1] * d, p[2]];
      const wsCap = cap(loop.map((p) => off(p, 0.002)), 0); add(body, orient(wsCap, [0.3, 1.7, 0]), M.black, null, null, 'Windshield_Frame');
      const hw = (y) => zPl(y) - 0.075, g = [];
      const y0 = 1.505, y1 = 1.975, c = 0.035;
      for (const [y, z] of [[y0, hw(y0) - c], [y0 + c, hw(y0 + c)], [y1 - c, hw(y1 - c)], [y1, hw(y1) - c], [y1, -hw(y1) + c], [y1 - c, -hw(y1 - c)], [y0 + c, -hw(y0 + c)], [y0, -hw(y0) + c]]) g.push(off([xf(y), y, z], 0.006));
      add(body, orient(cap(g, 0), [0.3, 1.7, 0]), M.glass, null, null, 'Glass_Windshield');
    }
    // side glass on the leaning planes: a black-out band, the front door glass, the small rear door glass
    const onSide = (poly, s, d) => { const g = new THREE.ShapeGeometry(shapeOf(poly)); const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, s * (zPl(P.getY(i)) + d)); return orient(g, [0.3, 1.7, 0]); };
    const xA = (y) => xf(y) - 0.075;
    const band = [[-0.45, 1.475], [1.24, 1.475], [xA(1.56) + 0.03, 1.56], [xA(1.945) + 0.03, 1.955], ...arc(-0.39, 1.895, 0.06, Math.PI / 2, Math.PI, 5), [-0.45, 1.475]];
    band.pop();
    const winF = [[0.1, 1.5], [1.13, 1.5], [xA(1.58), 1.58], [xA(1.92), 1.92], [xA(1.92) - 0.04, 1.94], [0.13, 1.94], [0.1, 1.915]];
    const winR = rrect(-0.41, 1.525, 0.025, 1.935, 0.06, 5);
    side((s) => {
      add(body, onSide(band, s, 0.002), M.black, null, null, 'Blackout');
      add(body, onSide(winF, s, 0.005), M.glass, null, null, 'Glass_DoorF');
      add(body, onSide(winR, s, 0.005), M.glass, null, null, 'Glass_DoorR');
      // mirror sail: black triangle at the front corner of the door glass
      add(body, onSide([[1.13, 1.476], [1.31, 1.476], [xA(1.6) + 0.04, 1.6], [xA(1.58), 1.58], [1.13, 1.5]], s, 0.004), M.black);
    });
    // back window: black surround, slider glass in three panes
    { const bw = rrect(-0.67, 1.545, 0.67, 1.945, 0.07, 5), gl = rrect(-0.64, 1.565, 0.64, 1.925, 0.055, 5);
      const toBack = (poly, d) => { const g = new THREE.ShapeGeometry(shapeOf(poly)); g.rotateY(-Math.PI / 2); g.translate(xb - d, 0, 0); return orient(g, [0.3, 1.7, 0]); };
      add(body, toBack(bw, 0.002), M.black); add(body, toBack(gl, 0.005), M.glass, null, null, 'Glass_Back');
      side((s) => add(body, box(0.01, 0.36, 0.022), M.black, [xb - 0.008, 1.745, s * 0.215]));
    }
    // smoked visor over the windshield with five amber cab lights along its top
    { const vs = []; for (let i = 0; i <= 12; i++) { const z = -0.96 + (1.92 * i) / 12, k = 1 - (z / 1.05) ** 2 - 4.5 * sstep(0.7, 1.0, Math.abs(z)) * 0.016 / 0.012; vs.push([[0.62, D.roof + 0.004 + 0.012 * k, z], [0.9, D.roof + 0.008 + 0.01 * k, z * 0.995], [1.1, D.roof - 0.03 + 0.006 * k, z * 0.98], [1.11, D.roof - 0.04, z * 0.975], [1.0, D.roof - 0.018, z * 0.98], [0.62, D.roof - 0.012, z]]); }
      add(body, orient(skin(vs), [0.85, D.roof - 0.01, 0]), M.visor, null, null, 'Visor');
      for (let i = -2; i <= 2; i++) add(lights, box(0.06, 0.028, 0.1, 0.012), M.amber, [0.98, D.roof + 0.005, i * 0.3], [0, 0, -0.18], 'Lamp_Cab'); }
    add(lights, box(0.035, 0.045, 0.3, 0.01), M.brake, [xb - 0.012, 2.04, 0], null, 'Lamp_Brake3');

    // --- doors: gaps, handles, side moulding, badges, tow mirrors ---
    side((s) => {
      const z = s * (W2C + 0.0045);
      const vgap = (x, y0, y1) => add(body, gapLine([[x, y0, z], [x, (y0 + y1) / 2, z], [x, y1, z]], 0.0025, [0, 0, s]), M.black);
      vgap(1.345, D.rocker + 0.04, D.belt - 0.02); vgap(D.doorSeam, D.rocker + 0.04, D.belt - 0.02); vgap(D.doorR, D.rocker + 0.06, D.belt - 0.02);
      add(body, box(0.12, 0.045, 0.024, 0.012), M.black, [0.19, 1.315, s * (W2C + 0.008)], null, 'Handle');
      add(body, box(1.78, 0.045, 0.014, 0.007), M.tan, [(1.345 + D.doorR) / 2, D.brk - 0.022, s * (W2C + 0.008)], null, 'Moulding');
      add(body, box(1.78, 0.005, 0.004), M.chrome, [(1.345 + D.doorR) / 2, D.brk - 0.004, s * (W2C + 0.0155)]);
            add(body, box(0.2, 0.048, 0.008, 0.006), M.chrome, [1.53, 1.31, s * (W2F + 0.006)], null, 'Badge_Fender');
      add(body, box(0.24, 0.02, 0.006, 0.004), M.chrome, [1.18, 1.04, s * (W2C + 0.006)], null, 'Badge_Engine');
      // tow mirror: tall black head on two arms off the door
      const mz = s * 1.26, mx = 1.08;
      add(body, box(0.1, 0.12, 0.05, 0.02), M.black, [mx + 0.05, 1.53, s * (W2C + 0.02)]);
      for (const y of [1.53, 1.69]) add(body, cyl(0.014, 0.014, 0.25, 10), M.black, [mx + 0.03, y, s * 1.135], [Math.PI / 2, 0, 0]);
      add(body, box(0.1, 0.34, 0.23, 0.045), M.black, [mx, 1.61, mz], null, 'Mirror');
      add(body, box(0.01, 0.29, 0.19, 0.025), M.mirror, [mx - 0.052, 1.615, mz]);
      add(lights, box(0.05, 0.02, 0.13, 0.008), M.amber, [mx + 0.035, 1.785, mz], null, 'Lamp_MirrorTurn');
    });

    // ===== front end: grille, headlights, bumper, valance =====
    const front = G('FrontEnd', body); front.position.x = D.frontShift; // the whole front fascia sits on the shortened nose
    const zy = (poly, depth, bev, x, holes = []) => { const g = ext(poly, depth, bev, holes, 3); g.rotateY(-Math.PI / 2); g.translate(x, 0, 0); return g; };
    { // grille: heavy chrome surround, black mesh behind two broad bars, the blue oval in the middle
      const gx = 2.875, gw = 0.5, gy0 = 1.06, gy1 = 1.5;
      const inner = rrect(-gw + 0.07, gy0 + 0.06, gw - 0.07, gy1 - 0.065, 0.03, 4);
      add(front, zy(rrect(-gw, gy0, gw, gy1, 0.07, 6), 0.09, 0.03, gx, [inner.slice().reverse()]), M.chrome, null, null, 'Grille_Surround');
      add(front, box(0.006, gy1 - gy0 - 0.1, 2 * gw - 0.12), M.well, [2.852, (gy0 + gy1) / 2, 0]);
      // egg-crate insert: satin black bars set back inside the frame, a heavier centre bar carrying the oval
      const crate = new THREE.MeshStandardMaterial({ color: 0x0f1011, roughness: 0.55, metalness: 0.2 }), ym = (gy0 + gy1) / 2, ih = gy1 - gy0 - 0.13, iw = 2 * gw - 0.14;
      for (let i = 1; i < 6; i++) add(front, box(0.035, i === 3 ? 0.03 : 0.012, iw), crate, [2.868, gy0 + 0.065 + (ih * i) / 6, 0]);
      for (let i = 1; i < 8; i++) add(front, box(0.035, ih, 0.012), crate, [2.868, ym, -iw / 2 + (iw * i) / 8]);
      add(front, new THREE.CylinderGeometry(0.1, 0.1, 0.014, 48), M.chrome, [gx + 0.02, ym, 0], [0, 0, Math.PI / 2], 'Oval').scale.set(1, 1, 0.5);
      add(front, new THREE.CylinderGeometry(0.09, 0.09, 0.016, 48), M.oval, [gx + 0.021, ym, 0], [0, 0, Math.PI / 2]).scale.set(1, 1, 0.5);
    }
    side((s) => { // headlights: one composite lamp per side, flat clear lens running round the fender corner, chrome reflectors behind
      // plan path round the nose corner: across the front, round the corner radius, back along the fender side
      const rc = 0.07, e = 0.02, zi = 0.535, zc = W2F - rc, xc = D.nose - rc, P = [];
      for (let k = 0; k <= 10; k++) { const z = zi + ((zc - zi) * k) / 10; P.push({ x: D.nose, z, nx: 1, nz: 0, f: (z - zi) / (zc - zi), t: 0 }); }
      for (let k = 1; k <= 8; k++) { const a = (k / 8) * (Math.PI / 2); P.push({ x: xc + Math.cos(a) * rc, z: zc + Math.sin(a) * rc, nx: Math.cos(a), nz: Math.sin(a), f: 1, t: 0.12 * (k / 8) }); }
      for (let k = 1; k <= 8; k++) { const x = xc - 0.1 * (k / 8); P.push({ x, z: W2F, nx: 0, nz: 1, f: 1, t: 0.12 + 0.88 * (k / 8) }); }
      // lamp outline: the top follows the fender shoulder down and outward, the side piece tapers to a point at the back
      const yt = (p) => 1.405 - 0.035 * p.f - 0.2 * p.t ** 1.3, yb = (p) => 1.105 + 0.04 * p.t ** 2;
      const at = (p, d, y) => [p.x + p.nx * (e + d), y, s * (p.z + p.nz * (e + d))];
      const band = (d, y0, y1, keep = () => true, prof) => { const rows = P.filter(keep).map((p) => (prof || [[0, 0], [0, 1]]).map(([dd, f]) => at(p, d + dd, y0(p) + (y1(p) - y0(p)) * f))); return skin(rows); };
      const mid = [D.nose - 0.05, 1.25, s * 0.8];
      add(body, orient(band(-0.01, (p) => yb(p) + 0.004, (p) => yt(p) - 0.004), [D.nose - 0.3, 1.25, s * 0.5]), M.reflector, null, null, 'Headlight_Housing');
      // clear lens, with thin returns back to the body at top and bottom, and closed ends
      const lensProf = [[-0.02, 0], [0, 0.02], [0, 0.98], [-0.02, 1]];
      add(body, orient(band(0, yb, yt, () => true, lensProf), mid), M.lens, null, null, 'Headlight_Lens');
      add(body, band(0.0005, yb, (p) => yb(p) + 0.006, () => true), M.steelDark); // black seal line along the bottom
      // inside: divider, low beam (inboard) and high beam (outboard) reflector cups with their bulbs, the parking strip below
      add(body, orient(band(-0.008, () => 1.188, () => 1.203, (p) => p.t < 0.5), mid), M.steelDark);
      for (const [z0, z1, top, name] of [[0.56, 0.74, 1.385, 'Lamp_Head'], [0.76, 0.905, 1.37, 'Lamp_High']]) {
        const w = z1 - z0, h = top - 1.215, zm = (z0 + z1) / 2, cup = ext(rrect(-w / 2, -h / 2, w / 2, h / 2, 0.025, 4), 0.008, 0.003, [], 2);
        cup.rotateY(Math.PI / 2); add(body, cup, M.headRefl, [D.nose + 0.008, 1.215 + h / 2, s * zm]);
        const ring = new THREE.TorusGeometry(0.03, 0.006, 8, 28); ring.rotateY(Math.PI / 2);
        add(body, ring, M.steelDark, [D.nose + 0.015, 1.215 + h / 2, s * zm]);
        add(body, cyl(0.016, 0.02, 0.006, 20), M.head, [D.nose + 0.016, 1.215 + h / 2, s * zm], [0, 0, Math.PI / 2], name === 'Lamp_Head' ? name : 'Lamp_HeadHigh');
        for (const dy of [-0.3, 0.3]) add(body, box(0.003, 0.003, w - 0.04), M.silver, [D.nose + 0.0165, 1.215 + h / 2 + dy * h, s * zm]); // reflector facet breaks
      }
      add(body, box(0.006, 0.06, 0.2, 0.004), M.chrome, [D.nose + 0.011, 1.148, s * 0.65]); // parking lamp strip
      // amber turn lamp in the lower corner, wrapping onto the side
      add(body, orient(band(-0.006, (p) => yb(p) + 0.01, () => 1.182, (p) => p.f >= 0.6 && p.t < 0.8), mid), M.amberLens, null, null, 'Lamp_TurnF');
      add(body, orient(band(-0.007, () => 1.206, (p) => yt(p) - 0.012, (p) => p.t > 0.1 && p.t < 0.8), mid), M.chrome); // side chrome behind the wrap
      // ends of the lens
      const first = P[0], last = P[P.length - 1];
      add(body, orient(cap(lensProf.map(([d, f]) => at(first, d, yb(first) + (yt(first) - yb(first)) * f)), 2), mid), M.lens);
    });
    { // chrome bumper swept along its plan curve: rounded top, pressed crease, lower face tucking back
      const prof = [[-0.16, 1.055], [-0.05, 1.058], [-0.012, 1.05], [0.004, 1.03], [0.01, 0.99], [0.008, 0.95], [-0.006, 0.935], [-0.004, 0.92], [0.0, 0.9], [-0.008, 0.8], [-0.025, 0.74], [-0.05, 0.712], [-0.09, 0.702], [-0.16, 0.7]];
      const path = [], rc = 0.22, cz = 0.76, cx = 2.95 - rc;
      for (let k = 0; k <= 12; k++) { const a = -1.35 + (1.35 * k) / 12; path.push([cx + Math.cos(a) * rc, -cz + Math.sin(a) * rc, Math.cos(a), Math.sin(a)]); }
      for (let k = 1; k < 10; k++) { const z = -cz + (2 * cz * k) / 10; path.push([2.95, z, 1, 0]); }
      for (let k = 0; k <= 12; k++) { const a = (1.35 * k) / 12; path.push([cx + Math.cos(a) * rc, cz + Math.sin(a) * rc, Math.cos(a), Math.sin(a)]); }
      const bar = sweep(path, prof); add(front, orient(bar, [2.75, 0.88, 0]), M.chrome, null, null, 'Bumper_F');
      for (const e of [0, path.length - 1]) { const [x, z, nx, nz] = path[e]; add(front, orient(cap(prof.map(([d, y]) => [x + nx * d, y, z + nz * d]), 2), [x - nx, 0.88, z - nz]), M.chrome); }
      add(front, ext([[0, 0.52], [0.07, 0.5], [0.12, 0.55], [0.14, 0.705], [0, 0.705]], 1.86, 0.02, [], 2), M.tex, null, null, 'Valance').position.x = 2.76;
      side((s) => { add(front, cyl(0.056, 0.056, 0.03, 32), M.chrome, [2.895, 0.6, s * 0.64], [0, 0, Math.PI / 2]); add(front, cyl(0.046, 0.046, 0.034, 32), M.fog, [2.898, 0.6, s * 0.64], [0, 0, Math.PI / 2], 'Lamp_Fog'); });
      add(front, box(0.012, 0.15, 0.3, 0.01), M.plate, [2.962, 0.83, 0.5], null, 'Plate_F');
      add(front, box(0.02, 0.06, 0.06), M.steelDark, [2.97, 0.62, -0.42]); // tow hook
    }

    // ===== 8 ft bed with the dually fenders lofted into the bedsides =====
    const rA = R + 0.03;
    const fdrop = (y) => Math.pow(Math.min(1, Math.max(0, (1.43 - y) / 0.82)), 1.5);
    const xF = (y) => -1.0 - 0.36 * fdrop(y), xR = (y) => D.bodyR + 0.12 + 0.19 * fdrop(y);
    const fz = (x, y) => sstep(xF(y) + 0.02, xF(y) - 0.13, x) * sstep(xR(y) - 0.02, xR(y) + 0.11, x) * sstep(1.47, 1.37, y) * (1 - 0.12 * sstep(0.86, 0.6, y));
    const bulge = (x) => 0.215, fProf = (y, x) => fz(x, y);
    const bedBottom = (x) => { const base = 0.67 - 0.07 * sstep(xF(0.62) + 0.06, xF(0.62) - 0.04, x) * sstep(xR(0.62) - 0.06, xR(0.62) + 0.04, x), d = x - ra; return Math.abs(d) <= rA ? Math.max(base, archY + Math.sqrt(rA * rA - d * d)) : base; };
    const bedSec = (x) => {
      const b = bulge(x), yb = bedBottom(x), zo = 1.0, zi = 0.945, yr = D.rail, h = [[x, 1.0, zi], [x, yr - 0.02, zi], [x, yr, zi + 0.012]];
      const cz = zo - 0.025, cy = yr - 0.021;
      for (let k = 0; k <= 4; k++) { const a = (Math.PI / 2) * (1 - k / 4); h.push([x, cy + Math.sin(a) * 0.025, cz + Math.cos(a) * 0.025]); }
      for (let k = 1; k <= 26; k++) { const y = cy + (yb - cy) * (k / 26); h.push([x, y, zo + b * fProf(y, x)]); }
      const last = h[h.length - 1]; h.push([x, yb, last[2] - 0.035]);
      return h;
    };
    const bedX = stations(D.bodyR, D.bedF, 0.02 * q, [[ra, rA]]);
    side((s) => {
      const rows = bedX.map((x) => bedSec(x).map(([a, b, c]) => [a, b, s * c]));
      paint(skin(rows), [-1.9, 1.25, s * 0.97], 'Body_Bedside');
      paint(cap(rows[0], 0), [-1.9, 1.25, s * 0.97], 'Body_BedsideEnd');
      paint(cap(rows[rows.length - 1], 0), [-1.9, 1.25, s * 0.97], 'Body_BedsideFront');
      liner(ra, s * 0.48, s * 1.2, rA - 0.008);
      archLip(ra, rA + 0.004, (x, y) => 1.0 + 0.215 * fz(x, y), s, 'Body_ArchLipR');
      // fender markers: amber up front, red at the back, both on the bulge
      const mk = (x, mat, name) => { const z = 1.0 + bulge(x) * fProf(1.08, x); add(lights, box(0.075, 0.035, 0.012, 0.01), mat, [x, 1.08, s * (z + 0.004)], [0, s * (x > ra ? -0.5 : 0.5), 0], name); };
      mk(-1.36, M.amber, 'Lamp_MarkerF'); mk(-2.72, M.red, 'Lamp_MarkerR');
      add(body, box(0.012, 0.5, 0.36, 0.006), M.black, [ra - 0.62, 0.45, s * D.rOut], null, 'MudFlap');
      add(body, box(0.014, 0.09, 0.36, 0.004), M.silver, [ra - 0.62, 0.25, s * D.rOut]);
      if (s < 0) { add(body, cyl(0.086, 0.086, 0.004, 40), M.black, [-0.8, 1.17, s * 1.0015], [Math.PI / 2, 0, 0]); add(body, cyl(0.082, 0.082, 0.006, 40), M.white, [-0.8, 1.17, s * 1.003], [Math.PI / 2, 0, 0], 'FuelDoor'); }
      add(body, box(D.bedF - D.bodyR, 0.025, 0.075, 0.01), M.tex, [(D.bedF + D.bodyR) / 2, D.rail + 0.012, s * 0.968], null, 'BedrailCap');
      // tall taillights on the back corners
      add(body, box(0.03, 0.46, 0.13, 0.012), M.black, [D.bodyR + 0.004, 1.235, s * 0.93]);
      add(lights, box(0.04, 0.22, 0.12, 0.016), M.redLens, [D.bodyR - 0.01, 1.345, s * 0.93], null, 'Lamp_Tail');
      add(lights, box(0.042, 0.1, 0.12, 0.012), M.reverse, [D.bodyR - 0.011, 1.18, s * 0.93], null, 'Lamp_Reverse');
      add(lights, box(0.04, 0.1, 0.12, 0.016), M.redLens, [D.bodyR - 0.01, 1.067, s * 0.93], null, 'Lamp_TailLow');
    });
    add(body, box(D.bedF - D.bodyR - 0.06, 0.03, 1.9), M.liner, [(D.bedF + D.bodyR) / 2, 1.0, 0], null, 'BedFloor');
    add(body, box(0.05, D.rail - 1.0, 1.92), M.white, [D.bedF - 0.025, (D.rail + 1.0) / 2, 0], null, 'BedFront');
    add(body, box(0.09, 0.025, 2.0, 0.01), M.tex, [D.bedF - 0.03, D.rail + 0.012, 0]);
    side((s) => add(body, box(1.1, 0.27, 0.2, 0.06), M.white, [ra, 1.13, s * 0.85])); // wheelhouses inside the bed
    { // tailgate
      const tg = ext(rrect(-0.925, 0.69, 0.925, D.rail - 0.005, 0.03, 3), 0.06, 0.025, [], 3);
      twoTone(body, tg, [D.bodyR + 0.02, 0, 0], [0, Math.PI / 2, 0], 'Tailgate');
      add(body, box(0.02, 0.055, 0.26, 0.012), M.black, [D.bodyR - 0.012, 1.43, 0], null, 'TailgateHandle');
      add(body, box(0.075, 0.022, 1.86, 0.008), M.tex, [D.bodyR - 0.005, D.rail + 0.006, 0], null, 'TailgateCap'); // black protector cap on the gate top
      add(body, box(0.008, 0.045, 0.17, 0.006), M.chrome, [D.bodyR - 0.012, 1.15, 0.45], null, 'Badge_Tailgate');
      add(body, cyl(0.045, 0.045, 0.006, 32), M.oval, [D.bodyR - 0.012, 1.2, -0.8], [0, 0, Math.PI / 2]).scale.set(1, 1, 0.5);
    }
    { // chrome step bumper swept round its corners, black step pad, receiver, blank plate
      const prof = [[-0.13, 0.935], [-0.02, 0.938], [0.02, 0.928], [0.04, 0.9], [0.045, 0.75], [0.03, 0.7], [0.0, 0.68], [-0.13, 0.675]];
      const path = [], rc = 0.12, cz = 0.86, cx = D.bodyR - 0.045 + rc;
      for (let k = 0; k <= 8; k++) { const a = Math.PI + 1.2 * (1 - k / 8); path.push([cx + Math.cos(a) * rc, -cz + Math.sin(a) * rc, Math.cos(a), Math.sin(a)]); }
      for (let k = 1; k < 10; k++) path.push([cx - rc, -cz + (2 * cz * k) / 10, -1, 0]);
      for (let k = 0; k <= 8; k++) { const a = Math.PI - 1.2 * (k / 8); path.push([cx + Math.cos(a) * rc, cz + Math.sin(a) * rc, Math.cos(a), Math.sin(a)]); }
      add(body, orient(sweep(path, prof), [D.bodyR + 0.1, 0.8, 0]), M.chrome, null, null, 'Bumper_R');
      for (const e of [0, path.length - 1]) { const [x, z, nx, nz] = path[e]; add(body, orient(cap(prof.map(([d, y]) => [x + nx * d, y, z + nz * d]), 2), [x - nx, 0.8, z - nz]), M.chrome); }
      add(body, box(0.11, 0.008, 0.55), M.tex, [cx - rc - 0.03, 0.942, 0]);
      add(body, box(0.012, 0.15, 0.3, 0.01), M.plate, [cx - rc - 0.05, 0.8, 0], null, 'Plate_R');
      add(body, box(0.3, 0.07, 0.07), M.steelDark, [D.bodyR - 0.12, 0.6, 0], null, 'Receiver');
      add(body, box(0.01, 0.05, 0.05), M.black, [D.bodyR - 0.271, 0.6, 0]);
    }


    // ===== interior (seen through the tint) =====
    add(interior, box(1.9, 0.02, 1.9), M.cabFloor, [0.36, D.belt - 0.02, 0]);
    add(interior, ext([[0, 0], [0.32, 0], [0.32, 0.1], [0.12, 0.2], [0, 0.18]], 1.86, 0.03, [], 2), M.dash, [0.86, D.belt, 0], null, 'Dash');
    add(interior, new THREE.TorusGeometry(0.19, 0.018, 8, 32), M.dash, [0.82, 1.66, -0.42], [0, Math.PI / 2, -0.45], 'SteeringWheel');
    side((s) => { add(interior, box(0.12, 0.5, 0.52, 0.05), M.seat, [0.2, D.belt + 0.2, s * 0.42], [0, 0, 0.12]); add(interior, box(0.1, 0.16, 0.26, 0.04), M.seat, [0.15, D.belt + 0.52, s * 0.42], [0, 0, 0.12]); add(interior, box(0.1, 0.28, 0.46, 0.04), M.seat, [-0.45, D.belt + 0.08, s * 0.42], [0, 0, 0.05]); });

    // ===== chassis and running gear =====
    side((s) => {
      add(chassis, box(5.65, 0.2, 0.07), M.under, [-0.2, 0.66, s * 0.44], null, 'FrameRail');
      add(chassis, box(1.2, 0.08, 0.075), M.steelDark, [fa, 0.53, s * 0.44], null, 'LeafSpringF');
      add(chassis, box(1.5, 0.11, 0.075), M.steelDark, [ra, 0.52, s * 0.44], null, 'LeafSpringR');
      add(chassis, cyl(0.03, 0.03, 0.42, 12), M.under, [fa - 0.14, 0.62, s * 0.56], [0.25 * s, 0, 0], 'Shock');
      add(chassis, cyl(0.03, 0.03, 0.42, 12), M.under, [ra + 0.25, 0.62, s * 0.6], [-0.2 * s, 0, 0], 'Shock');
    });
    for (const x of [2.45, 1.5, 0.3, -1.0, -2.6]) add(chassis, box(0.08, 0.12, 0.86), M.under, [x, 0.66, 0]);
    add(chassis, cyl(0.06, 0.06, 1.7, 16), M.under, [fa, D.tyreR, 0], [Math.PI / 2, 0, 0], 'AxleF');
    add(chassis, new THREE.SphereGeometry(0.15, 20, 14), M.under, [fa, D.tyreR, 0.2], null, 'DiffF').scale.set(1, 0.9, 0.85);
    add(chassis, cyl(0.075, 0.075, 1.85, 16), M.under, [ra, D.tyreR, 0], [Math.PI / 2, 0, 0], 'AxleR');
    add(chassis, new THREE.SphereGeometry(0.19, 20, 14), M.under, [ra, D.tyreR, 0], null, 'DiffR').scale.set(1.05, 1, 0.9);
    // steering: tie rod, drag link, and the dual stabiliser shocks side by side in front of the axle
    add(chassis, cyl(0.022, 0.022, 1.55, 10), M.under, [fa + 0.16, 0.42, 0], [Math.PI / 2, 0, 0], 'TieRod');
    for (const dy of [-0.035, 0.035]) add(chassis, cyl(0.026, 0.026, 0.7, 12), M.silver, [fa + 0.22, 0.43 + dy, -0.05], [Math.PI / 2, 0, 0], 'SteeringStabiliser');
    add(chassis, cyl(0.02, 0.02, 0.85, 10), M.under, [fa + 0.05, 0.6, -0.1], [0.5, 0, Math.PI / 2], 'TrackBar').rotation.set(Math.PI / 2, 0, 0.25);
    // engine, transmission and transfer case from below; driveshafts to both axles
    add(chassis, box(1.1, 0.35, 0.6, 0.05), M.under, [2.05, 0.82, 0], null, 'Engine');
    add(chassis, box(0.9, 0.28, 0.4, 0.05), M.under, [1.15, 0.72, 0], null, 'Transmission');
    add(chassis, box(0.35, 0.25, 0.35, 0.04), M.under, [0.55, 0.62, 0.08], null, 'TransferCase');
    const shaft = (a, b, r = 0.04) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), m = add(chassis, cyl(r, r, A.distanceTo(B), 14), M.steelDark, A.clone().add(B).multiplyScalar(0.5)); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()); return m; };
    shaft([0.55, 0.6, 0.12], [fa - 0.1, 0.5, 0.18], 0.035);
    shaft([0.4, 0.6, 0.08], [-0.9, 0.55, 0.03]); shaft([-0.9, 0.55, 0.03], [ra + 0.1, 0.48, 0]);
    add(chassis, box(0.12, 0.08, 0.2), M.under, [-0.9, 0.62, 0.03]);
    // exhaust down the passenger side, turned out ahead of the duals
    shaft([1.6, 0.6, 0.3], [0.9, 0.5, 0.45], 0.045); shaft([0.9, 0.5, 0.45], [-1.15, 0.5, 0.62], 0.045);
    add(chassis, box(0.55, 0.22, 0.25, 0.06), M.under, [0.3, 0.5, 0.55], null, 'Muffler');
    // fuel tank between the axles (driver side) and the spare hung under the bed
    add(chassis, box(1.1, 0.32, 0.42, 0.05), M.tex, [-0.55, 0.6, -0.63], null, 'FuelTank');
    { const sp = add(chassis, lathe(tyreProfile(0.4, 0.27), 32), M.rubber, [-2.75, 0.6, 0], null, 'Spare'); sp.rotation.set(0, 0, 0); }

    // ===== wheels: steer > roll > tyre + wheel, pivots at the hub centres =====
    const tyreGeo = tyreGeometry(opt.lod || 0), wheelF = wheelGeometry('front'), wheelRO = wheelGeometry('rearOuter'), wheelRI = wheelGeometry('rearInner');
    const mk = (name, x, z, list) => {
      const st = G('Wheel_' + name, wheels); st.position.set(x, D.tyreR, z); st.userData.wheel = { r: D.tyreR, front: name[0] === 'F' };
      const rl = G('Roll_' + name, st);
      for (const [geo, dz, flip] of list) {
        const w = new THREE.Group(); w.position.z = dz; if (flip) w.rotation.y = Math.PI; rl.add(w);
        add(w, tyreGeo.tyre, M.rubber);
        for (const [g, mat] of geo) add(w, g, M[mat]);
      }
    };
    // a wheel's outer face points +Z; the left side (driver, -Z) is turned round
    const half = (D.rOut - D.rIn) / 2, hub = (D.rOut + D.rIn) / 2;
    mk('FR', D.fa, D.fTrack, [[wheelF, 0, false]]); mk('FL', D.fa, -D.fTrack, [[wheelF, 0, true]]);
    mk('RR', D.ra, hub, [[wheelRO, half, false], [wheelRI, -half, true]]); mk('RL', D.ra, -hub, [[wheelRO, -half, true], [wheelRI, half, false]]);
    // rock lights tucked up in every wheel well
    side((s) => { for (const x of [fa, ra]) add(lights, cyl(0.035, 0.035, 0.012, 16), M.rock, [x, archY + archR - 0.06, s * (x === fa ? 0.8 : 0.95)], null, 'Lamp_Rock'); });

    for (const g of [body, interior]) { g.scale.y = D.vfit; g.position.y = D.brk * (1 - D.vfit); }
    root.traverse((o) => { if (o.isMesh && (o.material === M.glass || o.material === M.lens)) o.castShadow = false; });
    root.userData.setLights = (st) => setLights(st);
    root.userData.dims = D;
    return root;
  }

  // lights: { head, fog, led, rock, brake, reverse, cab } booleans. Brake and reverse follow driving input.
  function setLights(st = {}) {
    const M = mats(), on = (m, v, lo, hi) => { m.emissiveIntensity = v ? hi : lo; };
    on(M.head, st.head, 0.15, 4.0); on(M.headRefl, st.head, 0, 1.4); on(M.fog, st.fog ?? st.head, 0, 2.5); on(M.led, st.led ?? st.head, 0, 3.0); on(M.rock, st.rock, 0, 4.0);
    on(M.amber, st.cab ?? st.head, 0.35, 2.4); on(M.red, st.head, 0.35, 1.6); on(M.redLens, st.brake ? true : st.head, 0.1, st.brake ? 3.2 : 1.3);
    on(M.brake, st.brake, 0.4, 3.5); on(M.reverse, st.reverse, 0.04, 3.0); on(M.amberLens, st.head, 0.25, 1.4);
  }

  // ---------- tyres and wheels ----------
  // tyre cross-section (radius, axial) for a lathe: bead > bulging sidewall > rounded shoulder > crowned tread
  function tyreProfile(R = 0.445, rim = 0.286, w = 0.31) {
    const h = w / 2, p = [[rim, -h * 0.82], [rim + 0.03, -h * 0.94], [rim + 0.08, -h * 1.0], [R - 0.06, -h * 1.0], [R - 0.025, -h * 0.94], [R - 0.006, -h * 0.8], [R, -h * 0.5], [R + 0.004, 0], [R, h * 0.5], [R - 0.006, h * 0.8], [R - 0.025, h * 0.94], [R - 0.06, h * 1.0], [rim + 0.08, h * 1.0], [rim + 0.03, h * 0.94], [rim, h * 0.82]];
    return p;
  }
  // tyre carcass as a displaced grid: crowned tread with staggered blocks, shoulder lugs that step down onto the sidewall
  function tyreGeometry(lod = 0) {
    const THREE = T(), R = D.tyreR, hw = D.tyreW / 2, NB = 46, N = NB * (lod ? 2 : 4), M = lod ? 16 : 26;
    // resample the cross-section evenly along its length, with outward normals
    const base = tyreProfile(R - 0.009, D.rimR, D.tyreW), len = [0];
    for (let i = 1; i < base.length; i++) len.push(len[i - 1] + Math.hypot(base[i][0] - base[i - 1][0], base[i][1] - base[i - 1][1]));
    const prof = [];
    for (let j = 0; j < M; j++) {
      const L = (len[len.length - 1] * j) / (M - 1); let i = 1; while (i < len.length - 1 && len[i] < L) i++;
      const t = (L - len[i - 1]) / (len[i] - len[i - 1] || 1), a = base[i - 1], b = base[i], r = a[0] + (b[0] - a[0]) * t, ax = a[1] + (b[1] - a[1]) * t;
      let nr = b[1] - a[1], na = -(b[0] - a[0]); const l = Math.hypot(nr, na) || 1; nr /= l; na /= l;
      if (nr * (r - (R - 0.16)) + na * ax < 0) { nr = -nr; na = -na; }
      prof.push([r, ax, nr, na]);
    }
    const fr = (v) => v - Math.floor(v);
    const tread = (u, ax, r) => {
      const aax = Math.abs(ax), so = ax > 0 ? 0 : 0.5;
      if (r > R - 0.036) {
        if (aax < 0.011 + 0.006 * Math.sin(u * Math.PI * 2)) return 0; // zig-zag centre groove
        if (aax < 0.074) return fr(u + so) < 0.2 ? 0 : 0.01; // centre blocks
        if (aax < 0.086) return 0; // circumferential groove
        return fr(u + so + 0.5) < 0.4 ? 0 : 0.008; // shoulder blocks, wide voids
      }
      if (r > R - 0.09 && aax > hw * 0.75) { const v = u + so + 0.5, long = Math.floor(v) % 2 === 0; if (fr(v) >= 0.4 && (r > R - 0.062 || long)) return 0.0035; }
      return 0;
    };
    const pos = [], idx = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, u = (i / N) * NB, c = Math.cos(a), s = Math.sin(a);
      for (const [r, ax, nr, na] of prof) { const h = tread(u, ax, r), rr = r + nr * h, zz = ax + na * h; pos.push(c * rr, s * rr, zz); }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) { const i2 = (i + 1) % N, a = i * M + j, b = i2 * M + j, cc = i2 * M + j + 1, d = i * M + j + 1; idx.push(a, b, d, b, cc, d); }
    const tyre = new THREE.BufferGeometry(); tyre.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tyre.setIndex(idx); tyre.computeVertexNormals();
    // check the winding on a crown vertex: its normal must point away from the axle
    const k = Math.floor(M / 2), nx = tyre.attributes.normal.getX(k), px = pos[k * 3];
    if (nx * px < 0) { const I = tyre.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } tyre.computeVertexNormals(); }
    return { tyre: smooth(tyre, 28) };
  }
  // 22.5" polished semi-style wheel: lip, face with ten round hand holes, ten lugs, hub cap. Outer face toward +Z.
  function wheelGeometry(kind) {
    const THREE = T(), rim = D.rimR, w = D.tyreW, h = w / 2, out = [];
    const dish = kind === 'rearOuter' ? 0.075 : kind === 'front' ? 0.03 : 0.04; // how far the face sits back from the lip
    // barrel and lip
    const barrel = lathe([[rim - 0.012, -h * 0.85], [rim - 0.01, h * 0.8], [rim + 0.012, h * 0.86], [rim + 0.014, h * 0.92], [rim - 0.004, h * 0.95], [rim - 0.02, h * 0.9]], 48); barrel.rotateX(Math.PI / 2);
    const mat = kind === 'rearInner' ? 'black' : 'alu';
    out.push([barrel, mat]);
    // the face: a disc with ten hand holes and a centre bore
    const holes = []; for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + Math.PI / 10; holes.push(arc(Math.cos(a) * 0.205, Math.sin(a) * 0.205, 0.037, Math.PI * 2, 0, 16)); }
    const face = ext(arc(0, 0, rim - 0.018, 0, Math.PI * 2, 64), 0.016, 0.006, holes, 2); face.translate(0, 0, h * 0.86 - dish);
    out.push([face, mat]);
    // dark wheel interior behind the hand holes
    const back = new THREE.CircleGeometry(rim - 0.02, 40); back.translate(0, 0, h * 0.86 - dish - 0.05); out.push([back, 'black']);
    // dish wall from face to lip (deep on the rear outer wheels)
    const dw = lathe([[rim - 0.022, h * 0.86 - dish], [rim - 0.016, h * 0.9]], 48); dw.rotateX(Math.PI / 2); out.push([dw, mat]);
    if (kind === 'rearInner') return out;
    const zf = h * 0.86 - dish + 0.008;
    if (kind === 'front') { // spiked lug covers around a pointed chrome hub cover
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, x = Math.cos(a) * 0.143, y = Math.sin(a) * 0.143;
        const base = new THREE.CylinderGeometry(0.018, 0.018, 0.03, 12); base.rotateX(Math.PI / 2); base.translate(x, y, zf + 0.015); out.push([base, 'chrome']);
        const spike = new THREE.ConeGeometry(0.018, 0.1, 12); spike.rotateX(Math.PI / 2); spike.translate(x, y, zf + 0.08); out.push([spike, 'chrome']);
      }
      const hubBase = new THREE.CylinderGeometry(0.1, 0.105, 0.04, 32); hubBase.rotateX(Math.PI / 2); hubBase.translate(0, 0, zf + 0.02); out.push([hubBase, 'chrome']);
      const cone = new THREE.ConeGeometry(0.095, 0.15, 32); cone.rotateX(Math.PI / 2); cone.translate(0, 0, zf + 0.115); out.push([cone, 'chrome']);
    } else { // rear outer: smooth chrome dome over the hub and lugs
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, g = new THREE.CylinderGeometry(0.014, 0.014, 0.025, 10); g.rotateX(Math.PI / 2); g.translate(Math.cos(a) * 0.143, Math.sin(a) * 0.143, zf + 0.012); out.push([g, 'chrome']); }
      const dome = new THREE.SphereGeometry(0.13, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 0.62, 1); dome.rotateX(Math.PI / 2); dome.translate(0, 0, zf + 0.01); out.push([dome, 'chrome']);
    }
    return out;
  }
  // merge plain BufferGeometries (non-indexed) into one
  function mergeGeos(list) {
    const THREE = T(), pos = [], nor = [];
    for (let g of list) { g = g.index ? g.toNonIndexed() : g; if (!g.attributes.normal) g.computeVertexNormals(); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
    const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    return out;
  }

  HC.F350 = { build, setLights, dims: D };
})();
