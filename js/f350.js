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
    bumperF: 4.013 / 2 + 0.94, bodyR: -4.013 / 2 - 1.22, bumperR: -4.013 / 2 - 1.22 - 0.12,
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
      rubber: new Std({ color: 0x1c1c1c, roughness: 0.92, metalness: 0 }),
      wall: new Std({ color: 0x232323, roughness: 0.85, metalness: 0 }),
      under: new Std({ color: 0x202020, roughness: 0.7, metalness: 0.3 }),
      steelDark: new Std({ color: 0x2e2f31, roughness: 0.55, metalness: 0.6 }),
      silver: new Std({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.9 }),
      glass: new Phys({ color: 0x05070a, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.84, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false }),
      lens: new Phys({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.22, clearcoat: 1, depthWrite: false }),
      mirror: new Std({ color: 0xcfd6dc, roughness: 0.02, metalness: 1 }),
      seat: new Std({ color: 0x6e6658, roughness: 0.85 }), dash: new Std({ color: 0x2b2b2a, roughness: 0.75 }), cabFloor: new Std({ color: 0x1d1c1b, roughness: 0.9 }),
      liner: new Std({ color: 0x161616, roughness: 0.95 }), well: new Std({ color: 0x0e0e0e, roughness: 0.95, side: THREE.DoubleSide }),
      visor: new Phys({ color: 0x24282c, roughness: 0.18, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
      plate: new Std({ color: 0xf0a020, roughness: 0.45 }), oval: new Std({ color: 0x17357a, roughness: 0.25, metalness: 0.2 }),
      // lamps: emissive, so they glow under bloom at night but don't wash out in daylight
      head: em(0xfff6e6, 0.15), led: em(0xffffff, 0), fog: em(0xfff3dc, 0), rock: em(0xffffff, 0),
      amber: em(0xffa21a, 0.35), amberLens: new Std({ color: 0xd88a1e, emissive: 0xff9a10, emissiveIntensity: 0.25, roughness: 0.2, transparent: true, opacity: 0.92 }),
      red: em(0xd0141a, 0.35), redLens: new Std({ color: 0xa0141a, emissive: 0xd0141a, emissiveIntensity: 0.25, roughness: 0.2 }),
      reverse: em(0xffffff, 0.04), brake: em(0xff1a1a, 0.4),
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

    // ===== front clip: fenders and hood in one rounded piece, with the front wheel opening cut out =====
    const fArch = arc(fa, archY, archR, Math.PI, 0, 40);
    const clip = [[D.doorF, D.rocker], [fa - archR, D.rocker + 0.02], ...fArch, [2.86, 0.72], [2.87, 1.37], [2.84, 1.43], [2.74, 1.468], [2.2, 1.53], [1.6, 1.6], [1.42, 1.62], [1.35, 1.6], [D.doorF, 1.56]];
    twoTone(body, ext(clip, 2.02, 0.065, [], 5), null, null, 'Body_FrontClip');
    // power dome: the raised centre of the hood
    add(body, ext([[1.42, 0.0], [2.66, -0.128], [2.7, -0.118], [2.66, -0.1], [1.44, 0.024]], 1.0, 0.012, [], 3), M.white, [0, 1.6, 0], null, 'Body_HoodDome');
    // fender flare lips around the openings
    const lip = (cx, z, r) => { const pts = []; for (let i = 0; i <= 40; i++) { const a = Math.PI - (i / 40) * Math.PI; pts.push(new THREE.Vector3(cx + Math.cos(a) * r, archY + Math.sin(a) * r, z)); } return smooth(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.022, 8, false), 60); };
    side((s) => twoTone(body, lip(fa, s * 0.995, archR + 0.006), null, null, 'Body_FlareF'));
    const liner = (cx, z0, z1, r) => { const g = new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), 32, 1, true, Math.PI / 2, Math.PI); g.rotateX(Math.PI / 2); return add(body, g, M.well, [cx, archY, (z0 + z1) / 2], null, 'WheelWell'); };
    side((s) => liner(fa, s * 0.62, s * 1.0, archR - 0.004));
    // cowl panel and wipers
    add(body, box(0.1, 0.03, 1.86), M.tex, [1.31, 1.615, 0]);
    side((s) => add(body, box(0.02, 0.018, 0.62), M.black, [1.27, 1.645, s * 0.36], [0, s * 0.12, 0.9]));

    // ===== cab: lower body, greenhouse, roof, visor =====
    const cabLow = [[D.doorF, D.rocker], [D.cabBack + 0.04, D.rocker], [D.cabBack, D.rocker + 0.05], [D.cabBack, D.belt], [D.doorF, D.belt]];
    twoTone(body, ext(cabLow, W, 0.055, [], 4), null, null, 'Body_Cab');
    // greenhouse sides: pillars and frames, the windows cut out
    const winF = [[1.16, D.belt + 0.02], [0.86, 1.99], [D.doorSeam - 0.02, 1.99], [D.doorSeam - 0.02, D.belt + 0.02]].reverse();
    const winR = rrect(-0.37, 1.52, D.doorSeam - 0.1, 1.99, 0.07, 5).reverse();
    const gh = [[1.32, D.belt - 0.01], [D.cabBack, D.belt - 0.01], [D.cabBack, 2.0], [D.cabBack + 0.05, 2.05], [0.87, 2.05], [0.83, 2.02]];
    side((s) => add(body, ext(gh, 0.05, 0.015, [winF, winR], 3), M.white, [0, 0, s * 0.975], null, 'Body_Greenhouse'));
    // black door-window frames and the pillar between the doors
    const frame = (outer, inner, z) => add(body, ext(outer, 0.012, 0, [inner]), M.black, [0, 0, z]);
    side((s) => {
      const oF = [[1.2, D.belt], [0.885, 2.02], [D.doorSeam - 0.0, 2.02], [D.doorSeam, D.belt]];
      frame(oF, winF.slice().reverse().reverse(), s * 1.004);
      frame(rrect(-0.4, 1.495, D.doorSeam - 0.07, 2.02, 0.09, 5), winR, s * 1.004);
      add(body, box(0.05, 0.53, 0.012), M.black, [D.doorSeam - 0.045, 1.755, s * 1.004]);
      add(body, box(1.95, 0.022, 0.016), M.black, [0.37, D.belt + 0.005, s * 1.012]); // belt moulding
      // the window drops at the front corner to the mirror sail
      add(body, ext([[1.33, D.belt - 0.09], [1.33, D.belt + 0.02], [1.1, D.belt + 0.02]], 0.02, 0), M.black, [0, 0, s * 1.012]);
    });
    // roof with rounded edges, and the back wall with its sliding rear window
    add(body, ext([[0.9, 2.0], [0.86, D.roof], [D.cabBack + 0.07, D.roof], [D.cabBack, 2.03], [D.cabBack, 2.0]], 2.0, 0.04, [], 4), M.white, null, null, 'Body_Roof');
    const backWin = rrect(-0.63, 1.56, 0.63, 1.93, 0.07, 5).reverse();
    add(body, ext(rrect(-0.99, D.belt - 0.01, 0.99, 2.03, 0.08, 4), 0.05, 0.015, [backWin], 3), M.white, [D.cabBack + 0.02, 0, 0], [0, Math.PI / 2, 0], 'Body_BackWall');
    add(body, ext(rrect(-0.66, 1.535, 0.66, 1.955, 0.09, 5), 0.012, 0, [backWin]), M.black, [D.cabBack - 0.006, 0, 0], [0, Math.PI / 2, 0]);
    side((s) => add(body, box(0.012, 0.37, 0.025), M.black, [D.cabBack - 0.008, 1.745, s * 0.21]));
    // glass
    const glassF = new THREE.ShapeGeometry(shapeOf(winF)), glassR = new THREE.ShapeGeometry(shapeOf(winR));
    side((s) => { add(body, glassF, M.glass, [0, 0, s * 0.99], null, 'Glass'); add(body, glassR, M.glass, [0, 0, s * 0.99], null, 'Glass'); });
    add(body, new THREE.ShapeGeometry(shapeOf(backWin)), M.glass, [D.cabBack - 0.005, 0, 0], [0, Math.PI / 2, 0], 'Glass');
    { // windshield: frame and glass in the raked plane between cowl and roof
      const b0 = [1.31, D.belt + 0.03], b1 = [0.87, 2.035], len = Math.hypot(b0[0] - b1[0], b0[1] - b1[1]), ang = Math.atan2(b1[1] - b0[1], b1[0] - b0[0]);
      const ws = new THREE.Group(); ws.position.set(b0[0], b0[1], 0); ws.rotation.z = ang; body.add(ws);
      add(ws, ext(rrect(0, -0.99, len, 0.99, 0.05, 4), 0.03, 0.01, [rrect(0.05, -0.91, len - 0.04, 0.91, 0.05, 4).reverse()], 2), M.black, [0, 0, 0], [Math.PI / 2, 0, 0]);
      add(ws, new THREE.ShapeGeometry(shapeOf(rrect(0.05, -0.91, len - 0.04, 0.91, 0.05, 4))), M.glass, [0, -0.005, 0], [Math.PI / 2, 0, 0], 'Glass');
    }
    // A-pillars: body colour, along the windshield edges
    side((s) => { const a = new THREE.Vector3(1.31, D.belt + 0.03, s * 0.965), b = new THREE.Vector3(0.87, 2.04, s * 0.95); add(body, smooth(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 4, 0.045, 10, false), 60), M.white); });
    // exterior sun visor on the roof, with five amber cab lights
    add(body, ext([[0.45, 0], [1.02, -0.045], [1.05, -0.03], [1.02, 0.005], [0.45, 0.04]], 2.0, 0.015, [], 2), M.visor, [0, D.roof + 0.005, 0], null, 'Visor_CabLights');
    for (let i = -2; i <= 2; i++) add(lights, ext(rrect(-0.035, 0, 0.035, 0.03, 0.012, 3), 0.11, 0.012, [], 2), M.amber, [0.88, D.roof + 0.045, i * 0.3], [0, Math.PI / 2, 0], 'Lamp_Cab');
    // third brake light
    add(lights, box(0.04, 0.05, 0.3, 0.01), M.brake, [D.cabBack - 0.01, 2.04, 0], null, 'Lamp_Brake3');
    // door gaps, handles, keyholes
    side((s) => {
      const z = s * (W / 2 + 0.0015);
      add(body, box(0.006, D.belt - D.rocker - 0.04, 0.004), M.black, [D.doorF - 0.012, (D.belt + D.rocker) / 2, z]);
      add(body, box(0.006, D.belt - D.rocker - 0.04, 0.004), M.black, [D.doorSeam, (D.belt + D.rocker) / 2, z]);
      add(body, box(0.006, D.belt - D.rocker - 0.08, 0.004), M.black, [D.doorR, (D.belt + D.rocker) / 2 + 0.02, z]);
      add(body, box(0.11, 0.045, 0.02, 0.01), M.black, [0.19, 1.31, s * (W / 2 + 0.006)], null, 'Handle');
      add(body, cyl(0.009, 0.009, 0.012, 12), M.chrome, [0.27, 1.31, s * (W / 2 + 0.006)], [Math.PI / 2, 0, 0]);
      // body-side moulding on both doors: a raised tan strip with a bright line
      add(body, box(1.74, 0.05, 0.016, 0.008), M.tan, [(D.doorF + D.doorR) / 2 - 0.02, 0.915, s * (W / 2 + 0.006)]);
      add(body, box(1.74, 0.006, 0.006), M.chrome, [(D.doorF + D.doorR) / 2 - 0.02, 0.918, s * (W / 2 + 0.014)]);
      // badges: plain chrome plates, no lettering
      add(body, box(0.2, 0.05, 0.008, 0.006), M.chrome, [1.51, 1.32, s * (1.01 + 0.004)], null, 'Badge_Fender');
      add(body, box(0.24, 0.022, 0.008, 0.004), M.black, [1.17, 1.03, s * (W / 2 + 0.004)], null, 'Badge_Engine');
      add(body, box(0.24, 0.006, 0.009), M.chrome, [1.17, 1.03, s * (W / 2 + 0.007)]);
      // tow mirrors: black, tall heads on two arms
      const mz = s * 1.27, mx = 1.1;
      add(body, cyl(0.014, 0.014, 0.27, 10), M.black, [mx + 0.02, 1.55, s * 1.14], [Math.PI / 2, 0, 0]);
      add(body, cyl(0.014, 0.014, 0.27, 10), M.black, [mx + 0.02, 1.72, s * 1.14], [Math.PI / 2, 0, 0]);
      add(body, box(0.11, 0.08, 0.06, 0.02), M.black, [mx + 0.03, 1.63, s * 1.02]);
      add(body, box(0.1, 0.4, 0.24, 0.035), M.black, [mx, 1.64, mz], null, 'Mirror');
      add(body, box(0.01, 0.34, 0.2, 0.02), M.mirror, [mx - 0.052, 1.65, mz]);
      add(lights, box(0.06, 0.02, 0.12, 0.008), M.amber, [mx + 0.04, 1.85, mz], null, 'Lamp_MirrorTurn');
    });

    // ===== front end: grille, headlights, bumper, valance =====
    const front = G('FrontEnd', body);
    { // grille: chrome surround, black bars, the blue oval
      const gx = 2.875, gw = 0.5, gy0 = 1.045, gy1 = 1.43;
      add(front, ext(rrect(-gw, gy0, gw, gy1, 0.06, 5), 0.08, 0.025, [rrect(-gw + 0.065, gy0 + 0.055, gw - 0.065, gy1 - 0.06, 0.025, 4).reverse()], 4), M.chrome, [gx, 0, 0], [0, Math.PI / 2, 0], 'Grille_Surround');
      add(front, box(0.02, gy1 - gy0 - 0.08, 2 * gw - 0.1), M.black, [gx - 0.03, (gy0 + gy1) / 2, 0]);
      const n = 4, step = (gy1 - gy0 - 0.115) / n;
      for (let i = 0; i < n; i++) { const y = gy0 + 0.055 + step * (i + 0.5); add(front, box(0.04, step * 0.62, 2 * gw - 0.11, 0.008), new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.35 }), [gx - 0.005, y, 0]); add(lights, box(0.004, 0.008, 2 * gw - 0.16), M.led, [gx - 0.018, y - step * 0.42, 0], null, 'Lamp_GrilleLED'); }
      add(front, new THREE.CylinderGeometry(0.1, 0.1, 0.012, 40), M.chrome, [gx + 0.022, 1.255, 0], [0, 0, Math.PI / 2], 'Oval').scale.set(1, 1, 0.5);
      add(front, new THREE.CylinderGeometry(0.088, 0.088, 0.014, 40), M.oval, [gx + 0.024, 1.255, 0], [0, 0, Math.PI / 2]).scale.set(1, 1, 0.5);
    }
    side((s) => { // headlights: chrome housing, clear lens, amber corner lamp low and outboard
      const z0 = s * 0.53, z1 = s * 0.925, cz = (z0 + z1) / 2, hy = 1.235, hh = 0.36;
      add(front, box(0.08, hh, Math.abs(z1 - z0), 0.03), M.chrome, [2.83, hy, cz]);
      add(front, box(0.03, hh - 0.03, Math.abs(z1 - z0) - 0.03, 0.02), M.chrome, [2.852, hy, cz]);
      add(front, box(0.034, 0.012, Math.abs(z1 - z0) - 0.03), M.silver, [2.856, 1.15, cz]);
      for (const [zz, rr] of [[0.625, 0.082], [0.81, 0.074]]) { const bowl = new THREE.SphereGeometry(rr, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2); bowl.rotateZ(-Math.PI / 2); add(front, bowl, M.chrome, [2.84, 1.28, s * zz]).scale.set(0.6, 1, 1); add(front, new THREE.CircleGeometry(rr * 0.42, 20), M.head, [2.874, 1.28, s * zz], [0, Math.PI / 2, 0], 'Lamp_Head'); }
      add(front, box(0.03, 0.08, 0.12, 0.01), M.amberLens, [2.86, 1.11, s * 0.85], null, 'Lamp_TurnF');
      add(front, box(0.03, hh - 0.02, Math.abs(z1 - z0) - 0.01, 0.025), M.lens, [2.88, hy, cz]);
      // wrap-around corner: amber side lamp angled back into the fender
      add(front, box(0.15, 0.1, 0.03, 0.012), M.amberLens, [2.79, 1.13, s * 0.985], [0, s * 0.25, 0], 'Lamp_SideF');
    });
    { // chrome bumper: tall face, flat top, ends wrapping back
      // one piece in plan view, extruded up: a flat face with big rounded corners that wrap back to the fenders
      const plan = [[2.7, -0.985], ...arc(2.75, -0.785, 0.2, -Math.PI / 2, 0, 14), ...arc(2.75, 0.785, 0.2, 0, Math.PI / 2, 14), [2.7, 0.985]];
      const bar = ext(plan, 0.355, 0.04, [], 5); bar.rotateX(-Math.PI / 2); bar.translate(0, 0.8775, 0);
      add(front, bar, M.chrome, null, null, 'Bumper_F');
      add(front, box(0.012, 0.03, 1.5), M.steelDark, [2.951, 0.95, 0]); // the crease pressed into the face
      // black textured valance with round fog lamps
      add(front, ext([[0, 0.52], [0.08, 0.5], [0.13, 0.56], [0.14, 0.71], [0, 0.71]], 1.9, 0.02, [], 2), M.tex, [2.75, 0, 0], null, 'Valance');
      side((s) => { add(front, cyl(0.055, 0.055, 0.03, 28), M.chrome, [2.89, 0.61, s * 0.66], [0, 0, Math.PI / 2]); add(front, cyl(0.046, 0.046, 0.034, 28), M.fog, [2.892, 0.61, s * 0.66], [0, 0, Math.PI / 2], 'Lamp_Fog'); });
      add(front, box(0.01, 0.15, 0.3, 0.008), M.plate, [2.957, 0.86, 0.55], null, 'Plate_F'); // blank orange plate, passenger side as on the truck
    }

    // ===== 8 ft bed and the dually fenders =====
    const rArch = arc(ra, archY, archR, Math.PI, 0, 40);
    const bedOutline = [[D.bedF, 0.7], [D.bedF + 0.03, 0.67], [ra + archR + 0.02, 0.67], ...arc(ra, archY, archR + 0.02, 0, Math.PI, 40), [D.bodyR + 0.03, 0.67], [D.bodyR, 0.7], [D.bodyR, D.rail], [D.bedF, D.rail]];
    side((s) => twoTone(body, ext(bedOutline, 0.08, 0.03, [], 3), [0, 0, s * (W / 2 - 0.04)], null, 'Body_Bedside'));
    // dually fender: a long, deep bulge over the duals, blending into the bedside at the top
    const fenPts = [[-1.0, D.rail - 0.1], [-1.06, 1.25], [-1.2, 1.0], [-1.33, 0.76], [-1.4, 0.6], [ra + archR + 0.02, 0.58], ...arc(ra, archY, archR + 0.02, 0, Math.PI, 40), [ra - archR - 0.02, 0.58], [-2.78, 0.6], [-2.9, 0.8], [-2.96, 1.05], [-2.99, 1.3], [-2.98, D.rail - 0.1], [-2.6, D.rail - 0.06], [-1.4, D.rail - 0.06]];
    side((s) => twoTone(body, ext(fenPts, 0.34, 0.11, [], 6, 0.045), [0, 0, s * (D.fenderW / 2 - 0.17)], null, 'Body_DuallyFender'));
    side((s) => liner(ra, s * 0.5, s * (D.fenderW / 2 - 0.02), archR + 0.014));
    side((s) => { // fender markers: amber front, red rear; mud flaps behind the duals
      add(lights, box(0.07, 0.035, 0.012, 0.01), M.amber, [-1.37, 1.075, s * (D.fenderW / 2 - 0.0)], [0, s * -0.35, 0], 'Lamp_MarkerF');
      add(lights, box(0.07, 0.035, 0.012, 0.01), M.red, [-2.66, 1.07, s * (D.fenderW / 2 - 0.0)], [0, s * 0.35, 0], 'Lamp_MarkerR');
      add(body, box(0.012, 0.5, 0.36, 0.006), M.black, [ra - 0.6, 0.47, s * D.rOut], null, 'MudFlap');
      add(body, box(0.014, 0.1, 0.36, 0.004), M.silver, [ra - 0.6, 0.27, s * D.rOut]);
      // round fuel door on the driver-side bedside
      if (s < 0) { add(body, cyl(0.085, 0.085, 0.006, 40), M.black, [-0.78, 1.17, s * (W / 2 + 0.001)], [Math.PI / 2, 0, 0]); add(body, cyl(0.081, 0.081, 0.008, 40), M.white, [-0.78, 1.17, s * (W / 2 + 0.003)], [Math.PI / 2, 0, 0], 'FuelDoor'); }
      // bedrail caps
      add(body, box(D.bedF - D.bodyR, 0.03, 0.11, 0.012), M.tex, [(D.bedF + D.bodyR) / 2, D.rail + 0.012, s * (W / 2 - 0.05)], null, 'BedrailCap');
      // tall taillights at the back corners
      add(lights, box(0.04, 0.26, 0.12, 0.015), M.redLens, [D.bodyR - 0.01, 1.26, s * 0.935], null, 'Lamp_Tail');
      add(lights, box(0.042, 0.08, 0.12, 0.012), M.reverse, [D.bodyR - 0.011, 1.085, s * 0.935], null, 'Lamp_Reverse');
      add(body, box(0.03, 0.36, 0.14, 0.012), M.black, [D.bodyR + 0.005, 1.215, s * 0.935]);
    });
    add(body, box(D.bedF - D.bodyR - 0.1, 0.04, W - 0.16), M.liner, [(D.bedF + D.bodyR) / 2, 1.0, 0], null, 'BedFloor');
    add(body, box(0.07, D.rail - 1.0, W - 0.08), M.white, [D.bedF - 0.035, (D.rail + 1.0) / 2, 0], null, 'BedFront');
    add(body, box(0.11, 0.03, W - 0.02, 0.012), M.tex, [D.bedF - 0.04, D.rail + 0.012, 0]);
    side((s) => add(body, box(1.05, 0.26, 0.24, 0.05), M.white, [ra, 1.13, s * 0.66])); // wheel wells inside the bed
    { // tailgate: flat, black handle on top centre, tan below the break, plain badges
      const tg = ext(rrect(-0.94, 0.7, 0.94, D.rail - 0.01, 0.03, 3), 0.06, 0.02, [], 3);
      twoTone(body, tg, [D.bodyR + 0.03, 0, 0], [0, Math.PI / 2, 0], 'Tailgate');
      add(body, box(0.02, 0.06, 0.24, 0.01), M.black, [D.bodyR - 0.002, 1.42, 0], null, 'TailgateHandle');
      add(body, box(0.008, 0.045, 0.17, 0.006), M.chrome, [D.bodyR - 0.003, 1.18, -0.42], null, 'Badge_Tailgate');
      add(body, cyl(0.04, 0.04, 0.006, 32), M.oval, [D.bodyR - 0.003, 1.2, 0.8], [0, 0, Math.PI / 2]).scale.set(1, 1, 0.5);
      side((s) => add(body, box(0.006, 0.8, 0.006), M.black, [D.bodyR, 1.1, s * 0.945]));
    }
    { // chrome step bumper, black step pad, receiver hitch, blank plate
      const sec = [[0, 0.66], [-0.1, 0.66], [-0.13, 0.69], [-0.135, 0.9], [-0.1, 0.93], [0, 0.93]];
      add(body, ext(sec, 1.96, 0.02, [], 3), M.chrome, [D.bodyR - 0.005, 0, 0], null, 'Bumper_R');
      add(body, box(0.1, 0.012, 0.5), M.tex, [D.bodyR - 0.07, 0.937, 0]);
      add(body, box(0.01, 0.15, 0.3, 0.008), M.plate, [D.bodyR - 0.142, 0.79, -0.0], null, 'Plate_R');
      add(body, box(0.25, 0.07, 0.07), M.steelDark, [D.bodyR - 0.1, 0.6, 0], null, 'Receiver');
      add(body, box(0.01, 0.05, 0.05), M.black, [D.bodyR - 0.226, 0.6, 0]);
    }

    // ===== interior (seen through the tint) =====
    add(interior, box(1.9, 0.02, 1.9), M.cabFloor, [0.36, D.belt - 0.02, 0]);
    add(interior, ext([[0, 0], [0.32, 0], [0.32, 0.1], [0.12, 0.2], [0, 0.18]], 1.86, 0.03, [], 2), M.dash, [0.86, D.belt, 0], null, 'Dash');
    add(interior, new THREE.TorusGeometry(0.19, 0.018, 8, 32), M.dash, [0.82, 1.66, -0.42], [0, Math.PI / 2, -0.45], 'SteeringWheel');
    side((s) => { add(interior, box(0.12, 0.5, 0.52, 0.05), M.seat, [0.2, D.belt + 0.2, s * 0.42], [0, 0, 0.12]); add(interior, box(0.1, 0.16, 0.26, 0.04), M.seat, [0.15, D.belt + 0.52, s * 0.42], [0, 0, 0.12]); add(interior, box(0.1, 0.28, 0.46, 0.04), M.seat, [-0.45, D.belt + 0.08, s * 0.42], [0, 0, 0.05]); });

    // ===== chassis and running gear =====
    side((s) => {
      add(chassis, box(5.9, 0.2, 0.07), M.under, [-0.25, 0.66, s * 0.44], null, 'FrameRail');
      add(chassis, box(1.2, 0.08, 0.075), M.steelDark, [fa, 0.53, s * 0.44], null, 'LeafSpringF');
      add(chassis, box(1.5, 0.11, 0.075), M.steelDark, [ra, 0.52, s * 0.44], null, 'LeafSpringR');
      add(chassis, cyl(0.03, 0.03, 0.42, 12), M.under, [fa - 0.14, 0.62, s * 0.56], [0.25 * s, 0, 0], 'Shock');
      add(chassis, cyl(0.03, 0.03, 0.42, 12), M.under, [ra + 0.25, 0.62, s * 0.6], [-0.2 * s, 0, 0], 'Shock');
    });
    for (const x of [2.55, 1.5, 0.3, -1.0, -2.6]) add(chassis, box(0.08, 0.12, 0.86), M.under, [x, 0.66, 0]);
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
    const tyreGeo = tyreGeometry(), wheelF = wheelGeometry('front'), wheelRO = wheelGeometry('rearOuter'), wheelRI = wheelGeometry('rearInner');
    const mk = (name, x, z, list) => {
      const st = G('Wheel_' + name, wheels); st.position.set(x, D.tyreR, z); st.userData.wheel = { r: D.tyreR, front: name[0] === 'F' };
      const rl = G('Roll_' + name, st);
      for (const [geo, dz, flip] of list) {
        const w = new THREE.Group(); w.position.z = dz; if (flip) w.rotation.y = Math.PI; rl.add(w);
        add(w, tyreGeo.tyre, M.rubber); add(w, tyreGeo.tread, M.rubber); add(w, tyreGeo.wall, M.wall);
        for (const [g, mat] of geo) add(w, g, M[mat]);
      }
    };
    // a wheel's outer face points +Z; the left side (driver, -Z) is turned round
    const half = (D.rOut - D.rIn) / 2, hub = (D.rOut + D.rIn) / 2;
    mk('FR', D.fa, D.fTrack, [[wheelF, 0, false]]); mk('FL', D.fa, -D.fTrack, [[wheelF, 0, true]]);
    mk('RR', D.ra, hub, [[wheelRO, half, false], [wheelRI, -half, true]]); mk('RL', D.ra, -hub, [[wheelRO, -half, true], [wheelRI, half, false]]);
    // rock lights tucked up in every wheel well
    side((s) => { for (const x of [fa, ra]) add(lights, cyl(0.035, 0.035, 0.012, 16), M.rock, [x, archY + archR - 0.06, s * (x === fa ? 0.8 : 0.95)], null, 'Lamp_Rock'); });

    root.traverse((o) => { if (o.isMesh && (o.material === M.glass || o.material === M.lens)) o.castShadow = false; });
    root.userData.setLights = (st) => setLights(st);
    root.userData.dims = D;
    return root;
  }

  // lights: { head, fog, led, rock, brake, reverse, cab } booleans. Brake and reverse follow driving input.
  function setLights(st = {}) {
    const M = mats(), on = (m, v, lo, hi) => { m.emissiveIntensity = v ? hi : lo; };
    on(M.head, st.head, 0.15, 4.0); on(M.fog, st.fog ?? st.head, 0, 2.5); on(M.led, st.led ?? st.head, 0, 3.0); on(M.rock, st.rock, 0, 4.0);
    on(M.amber, st.cab ?? st.head, 0.35, 2.4); on(M.red, st.head, 0.35, 1.6); on(M.redLens, st.brake ? true : st.head, 0.25, st.brake ? 3.2 : 1.3);
    on(M.brake, st.brake, 0.4, 3.5); on(M.reverse, st.reverse, 0.04, 3.0); on(M.amberLens, st.head, 0.25, 1.4);
  }

  // ---------- tyres and wheels ----------
  // tyre cross-section (radius, axial) for a lathe: bead > bulging sidewall > rounded shoulder > crowned tread
  function tyreProfile(R = 0.445, rim = 0.286, w = 0.31) {
    const h = w / 2, p = [[rim, -h * 0.82], [rim + 0.03, -h * 0.94], [rim + 0.08, -h * 1.0], [R - 0.06, -h * 1.0], [R - 0.025, -h * 0.94], [R - 0.006, -h * 0.8], [R, -h * 0.5], [R + 0.004, 0], [R, h * 0.5], [R - 0.006, h * 0.8], [R - 0.025, h * 0.94], [R - 0.06, h * 1.0], [rim + 0.08, h * 1.0], [rim + 0.03, h * 0.94], [rim, h * 0.82]];
    return p;
  }
  function tyreGeometry() {
    const THREE = T(), R = D.tyreR, w = D.tyreW;
    const tyre = lathe(tyreProfile(R, D.rimR, w), 64); tyre.rotateX(Math.PI / 2); // lathe runs round Y: turn it so the axle is Z
    // tread: big staggered centre blocks, deep grooves, chunky shoulder lugs that wrap onto the sidewall
    const parts = [], n = 42;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, st = i % 2 ? 1 : -1;
      const put = (r, z, sx, sy, sz, rot = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(0, 0, 0); g.rotateZ(rot); const m = new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(r, 0, z)); g.applyMatrix4(m); parts.push(g); };
      put(R + 0.001, st * 0.038, 0.014, 0.056, 0.08);
      put(R + 0.001, -st * 0.048, 0.014, 0.05, 0.06);
      put(R - 0.006, st * 0.115, 0.02, 0.06, 0.06); // shoulder lug
      put(R - 0.03, st * 0.148, 0.04, 0.052, 0.012); // wrapping onto the sidewall
    }
    const tread = mergeGeos(parts);
    // sidewall: raised blocks and a lettering band (no text)
    const wp = [];
    for (const s of [1, -1]) for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2; const g = new THREE.BoxGeometry(0.03, 0.012, 0.006); g.applyMatrix4(new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeTranslation(R - 0.085, 0, s * (w / 2 + 0.001)))); wp.push(g); }
    const wall = mergeGeos(wp);
    return { tyre, tread, wall };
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
