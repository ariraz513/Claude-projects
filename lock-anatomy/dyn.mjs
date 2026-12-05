// Dynamic parts of the lock figure. Pure: makeDyn(k, G, P, C) returns builders that
// the Node build and the page both call, so the first frame and every later frame agree.
export function makeDyn(k, G, P, C) {
  const { CX, ZC, PINS_Y, CUTS, L, Y_BACK, Y_FRONT, Y_IN, TRAVEL, BLADE, TOP, SHEAR } = C;
  const S = (paths, style) => k.solidSvg(paths, style);
  const Ln = (d, style) => k.lineSvg(d, style);
  const V = G.viewOf(P);
  const Lt = G.lightOf(P);
  const cl = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = (t) => t * t * (3 - 2 * t);
  const PIN_R = 1.5, PIN_REST = 0.5, DRIVER = 4.6, CEIL = 14.2;
  const at = (p) => k.iso(p, P);

  // key top profile (u from tip, h above the axis): flats under each pin, ramps between
  const full = PINS_Y.map((y) => y - Y_IN); // key coordinate of each pin when fully in
  const order = full.map((u, i) => i).sort((a, b) => full[a] - full[b]);
  const prof = [[0, 0.6]];
  order.forEach((i) => { const h = TOP - CUTS[i]; prof.push([full[i] - 1.3, h], [full[i] + 1.3, h]); });
  prof.push([full[order[order.length - 1]] + 3.6, TOP], [BLADE, TOP]);
  const hAt = (u) => {
    for (let i = 0; i < prof.length - 1; i++) {
      const [u0, h0] = prof[i], [u1, h1] = prof[i + 1];
      if (u >= u0 && u <= u1) return u1 === u0 ? h1 : h0 + ((h1 - h0) * (u - u0)) / (u1 - u0);
    }
    return TOP;
  };

  function state(t) {
    const s = ease(cl(t / 0.5, 0, 1));
    const turn = ease(cl((t - 0.5) / 0.5, 0, 1));
    const theta = turn * Math.PI;
    const yTip = Y_IN + (1 - s) * TRAVEL;
    const pins = PINS_Y.map((y, i) => {
      const u = y - yTip;
      const bottom = u < 0 ? PIN_REST : Math.max(PIN_REST, hAt(u));
      const len = SHEAR - (TOP - CUTS[i]);
      return { y, bottom, len, top: bottom + len };
    });
    const aligned = pins.filter((p) => Math.abs(p.top - SHEAR) < 0.02).length;
    return { t, s, theta, yTip, pins, aligned, throwMm: L * (1 - Math.cos(theta)) };
  }

  // frame of the plug turned by theta about the axis (axis along -y, s from Y_FRONT)
  const plugFrame = (theta, y0 = Y_FRONT) => {
    const r = -theta;
    return G.frameOf([CX, y0, ZC], [0, -1, 0], [Math.cos(r), 0, Math.sin(r)], [-Math.sin(r), 0, Math.cos(r)]);
  };
  const dirV = (theta) => [Math.sin(theta), 0, Math.cos(theta)]; // plug "up" in the world
  const dirN = (theta) => [Math.cos(theta), 0, -Math.sin(theta)]; // normal of the cut face
  const along = (theta, y, q) => { const v = dirV(theta); return [CX + v[0] * q, y, ZC + v[2] * q]; };

  // a flat plate of any simple outline (the key): side quads, then caps, back to front
  function plate(poly, F, s0, s1, opts = {}) {
    let ring = poly.slice();
    let area = 0;
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; area += p[0] * q[1] - q[0] * p[1]; });
    if (area < 0) ring.reverse();
    const n = ring.length;
    const w = (s, [x, y]) => [F.o[0] + F.a[0] * s + F.u[0] * x + F.v[0] * y, F.o[1] + F.a[1] * s + F.u[1] * x + F.v[1] * y, F.o[2] + F.a[2] * s + F.u[2] * x + F.v[2] * y];
    const lo = ring.map((p) => at(w(s0, p))), hi = ring.map((p) => at(w(s1, p)));
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const out = [];
    const tone = opts.tone || "hi";
    const piece = (d, band) => {
      out.push(`<path class="iso-fill" d="${d}"/>`);
      out.push(band >= 4 ? `<path class="iso-top" d="${d}"/>` : `<path class="iso-shade" data-shade="${band}" d="${d}"/>`);
      out.push(`<path class="iso-line iso-edge" data-tone="${tone}" d="${d}"/>`);
    };
    const quads = [];
    for (let j = 0; j < n; j++) {
      const [x0, y0] = ring[j], [x1, y1] = ring[(j + 1) % n];
      const nx = F.u[0] * (y1 - y0) - F.v[0] * (x1 - x0), ny = F.u[1] * (y1 - y0) - F.v[1] * (x1 - x0), nz = F.u[2] * (y1 - y0) - F.v[2] * (x1 - x0);
      const m = Math.hypot(nx, ny, nz) || 1, nn = [nx / m, ny / m, nz / m];
      if (dot(nn, V) > 1e-6) quads.push([k.pathOf([lo[j], lo[(j + 1) % n], hi[(j + 1) % n], hi[j]], true), G.bandOf(dot(nn, Lt))]);
    }
    const frontSeen = dot(F.a, V) > 0;
    const capPts = frontSeen ? hi : lo;
    const capBand = G.bandOf(dot(frontSeen ? F.a : F.a.map((c) => -c), Lt));
    quads.forEach(([d, b]) => piece(d, b));
    piece(k.pathOf(capPts, true), capBand);
    return `<g class="iso-solid"${opts.lit ? " data-lit" : ""}>${out.join("")}</g>`;
  }

  // ---- the key -------------------------------------------------------------------
  function keySvg(st) {
    const th = st.theta;
    const F = G.frameOf([CX, 0, ZC], dirN(th), [0, 1, 0], dirV(th));
    const y0 = st.yTip;
    const blade = [[y0, -4.5]];
    prof.forEach(([u, h]) => blade.push([y0 + u, h]));
    blade.push([y0 + BLADE, -4.5]);
    const bow = [];
    const bc = y0 + BLADE + 13, br = 11;
    for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; bow.push([bc + br * Math.cos(a), br * Math.sin(a)]); }
    const neck = [[y0 + BLADE - 0.2, -4.5], [y0 + BLADE - 0.2, 4.2], [bc - br + 1, 4.2], [bc - br + 1, -4.5]];
    const out = [];
    out.push(plate(blade, F, -1.1, 1.1, { tone: "hi", lit: true }));
    out.push(plate(neck, F, -1.1, 1.1, { tone: "hi", lit: true }));
    out.push(plate(bow, F, -1.5, 1.5, { tone: "hi", lit: true }));
    // hole and tag ring, drawn on the visible face of the bow
    const face = dot3(F.a, V) > 0 ? 1.5 : -1.5;
    const ring = [];
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; const q = 2.4 * Math.sin(a), p = bc + 2.4 * Math.cos(a); ring.push(at([CX + dirN(th)[0] * face + dirV(th)[0] * q, p, ZC + dirN(th)[2] * face + dirV(th)[2] * q])); }
    out.push(Ln(k.pathOf(ring, true), { tone: "hi" }));
    // shoulder line where the blade meets the bow
    out.push(Ln(k.pathOf([0, 1].map((e) => at([CX + dirN(th)[0] * face + dirV(th)[0] * (e ? 4.2 : -4.5), y0 + BLADE, ZC + dirN(th)[2] * face + dirV(th)[2] * (e ? 4.2 : -4.5)])), false), { tone: "lo" }));
    return out.join("");
  }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  // ---- the cylinder cutaway -------------------------------------------------------
  function helix(y, z0, z1, r, turns) {
    const pts = [];
    const n = Math.round(turns * 14);
    for (let i = 0; i <= n; i++) { const a = (i / 14) * Math.PI * 2; pts.push(at([CX + r * Math.cos(a), y + r * Math.sin(a), z0 + ((z1 - z0) * i) / n])); }
    return k.pathOf(pts, false);
  }
  const pinDisc = (frame, len, tone) => S(G.disc(0, len, PIN_R, frame, P, { steps: 14 }), { tone, crease: "lo" });

  function cylinderSvg(st, housing) {
    const th = st.theta;
    const out = [housing.back];
    // plug: a half disc turned by theta, its flat cut face carries the key and pins
    const half = [];
    for (let i = 0; i <= 14; i++) { const a = Math.PI / 2 + (i / 14) * Math.PI; half.push([6.5 * Math.cos(a), 6.5 * Math.sin(a)]); }
    const PF = plugFrame(th);
    const plug = S(G.prismOf(PF, half, 0, Y_FRONT - Y_BACK, P), { tone: "mid", crease: "faint" });
    const faceNear = dot3(dirN(th), V) > 0;
    const parts = [];
    // pin bores on the plug face, and the keyway
    const bore = [];
    PINS_Y.forEach((y) => { [-1.8, 1.8].forEach((dy) => bore.push(Ln(k.pathOf([along(th, y + dy, 0.4), along(th, y + dy, SHEAR)].map((p) => at([p[0] + dirN(th)[0] * 0.05, p[1], p[2] + dirN(th)[2] * 0.05])), false), { tone: "lo" }))); });
    parts.push(bore.join(""));
    st.pins.forEach((p) => {
      const o = along(th, p.y, p.bottom);
      parts.push(pinDisc(G.frameAlong(o, dirV(th)), p.len, "hi"));
    });
    parts.push(keySvg(st));
    const pinsAndKey = parts.join("");
    out.push(faceNear ? plug + pinsAndKey : pinsAndKey + plug);
    return out.join("");
  }
  // driver pins and springs live in the housing and never turn
  function driversSvg(st) {
    const out = [];
    st.pins.forEach((p) => {
      const z0 = ZC + p.top;
      out.push(pinDisc(G.frameAlong([CX, p.y, z0], [0, 0, 1]), DRIVER, "mid"));
      out.push(Ln(helix(p.y, z0 + DRIVER, ZC + CEIL, 1.2, 3.2 + (CEIL - p.top - DRIVER) * 0.35), { tone: "lo" }));
    });
    return out.join("");
  }

  // ---- the cam on the rear of the plug ------------------------------------------------
  function camSvg(st) {
    const th = st.theta;
    const F = plugFrame(th, -1.5);
    const F2 = G.frameOf([CX, -1.5, ZC], [0, -1, 0], F.u, F.v);
    const out = [];
    const circle = [];
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; circle.push([5.5 * Math.cos(a), 5.5 * Math.sin(a)]); }
    const arm = [[-L - 0.5, -2.1], [-L - 0.5, 2.1], [0, 2.9], [0, -2.9]];
    out.push(S(G.prismOf(F2, arm, 0, 2, P), { tone: "mid" }));
    const tip = [CX - L * Math.cos(th), -3.5, ZC + L * Math.sin(th)];
    out.push(S(G.prismOf(F2, circle, 0, 2, P), { tone: "mid" }));
    out.push(S(G.disc(0, 4.6, 1.9, G.frameAlong(tip, [0, -1, 0]), P, { steps: 14 }), { tone: "hi" }));
    out.push(S(G.disc(0, 2, 1.6, G.frameAlong([CX, -1.5, ZC], [0, -1, 0]), P, { steps: 12 }), { tone: "lo" }));
    return out.join("");
  }

  return { state, cylinderSvg, driversSvg, camSvg, plugFrame, hAt, prof, helix, plate };
}
