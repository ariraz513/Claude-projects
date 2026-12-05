import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const SK = "/root/.claude/skills/anatomy";
const k = await import(SK + "/kit/iso-kit.mjs");
const G = await import(SK + "/kit/lathe.mjs");
const { kitScript } = await import(SK + "/scripts/inline-kit.mjs");
const { makeDyn } = await import("./dyn.mjs");

const HERE = dirname(fileURLToPath(import.meta.url));
const theme = process.argv.includes("--light") ? "light" : "dark";
const WIDTH = 580, HEIGHT = 520;

// ---- the model (millimetres, one unit each) ------------------------------------------
const C = {
  CX: -6, ZC: 34, L: 10,
  Y_BACK: -1.5, Y_FRONT: 43.5, Y_IN: 13.5, TRAVEL: 28,
  PINS_Y: [37.5, 32.3, 27.1, 21.9, 16.7],
  CUTS: [1.8, 0.6, 2.6, 1.2, 2.2],
  BLADE: 30, TOP: 4.2, SHEAR: 6.5,
};
const { CX, ZC, L } = C;
const CASE = { x: -34, y: -12, w: 64, d: 11, r: 1.2 }; // y -12 .. -1
const CASE_Z0 = 6, CASE_Z1 = 118, FACE_Z1 = 124, LZ = 98, HUB = [-4, 68];
const FACE_X = 33; // the face of the faceplate
const BASE = { x: -50, y: -26, w: 112, d: 128, r: 5 };

const P = k.fitProjection(
  [...k.boxCorners(BASE, -8, 0), [FACE_X, -12, FACE_Z1 + 2], [-34, -12, FACE_Z1 + 2], [52, -6, 30], [CX, 98, ZC + 14], [CX, 98, ZC - 14]],
  WIDTH, HEIGHT, { pad: 18, azimuth: 58, elevation: 28 },
);
const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const Ln = (d, style) => k.lineSvg(d, style);
const D = (pts, style) => k.dotsSvg(pts, style);
const box = (x0, x1, y0, y1, z0, z1, r = 0.6, steps = 2, bevel = 0.3) => k.slabOf({ x: x0, y: y0, w: x1 - x0, d: y1 - y0, r }, z0, z1 - z0, P, steps, bevel);
const poly = (pts) => k.pathOf(pts.map(at), true);
const yF = (y) => G.frameAlong([0, y, 0], [0, 1, 0]);
const discY = (x, z, y0, y1, r, opts = {}) => G.disc(0, y1 - y0, r, G.frameAlong([x, y0, z], [0, 1, 0]), P, { steps: 20, ...opts });

const dyn = makeDyn(k, G, P, C);

// ---- ground ----------------------------------------------------------------------------
function ground() {
  const out = [`<path class="iso-halo" d="${k.haloOf(BASE, -8, 8, P)}"/>`];
  out.push(S(k.slabOf(BASE, -8, 8, P, 6, 1.2), { tone: "lo" }));
  // paving joints in running bond, as in the photograph
  const rows = [];
  for (let y = BASE.y + 22, i = 0; y < BASE.y + BASE.d - 6; y += 22, i++) rows.push([y, i]);
  const joints = [], bond = [];
  rows.forEach(([y]) => joints.push(k.lineOnTop([BASE.x + 3, y], [BASE.x + BASE.w - 3, y], 0, P)));
  for (let i = 0; i <= rows.length; i++) {
    const y0 = i === 0 ? BASE.y + 3 : rows[i - 1][0];
    const y1 = i === rows.length ? BASE.y + BASE.d - 3 : rows[i][0];
    for (let x = BASE.x + 34 + (i % 2) * 24; x < BASE.x + BASE.w - 6; x += 48) bond.push(k.lineOnTop([x, y0], [x, y1], 0, P));
  }
  out.push(Ln(joints.join(""), { tone: "faint" }), Ln(bond.join(""), { tone: "faint" }));
  out.push(Ln(k.planOutline(k.insetPlan(BASE, 3), 0, P, 6), { tone: "lo" }));
  return out.join("");
}

// ---- the lock case, cover off ------------------------------------------------------------
function feet() {
  return [-30, 10].map((x) => S(box(x, x + 20, -11, -1, 0, CASE_Z0, 0.8, 3, 0.4), { tone: "lo" })).join("");
}
function caseBack() {
  const out = [];
  out.push(S(box(-34, 30, -12, -9.5, CASE_Z0, CASE_Z1, 1.2, 3, 0.5), { tone: "mid" })); // back plate
  out.push(S(box(-34, -31.5, -12, -1, CASE_Z0, CASE_Z1, 0.8, 2, 0.4), { tone: "mid" })); // left wall
  out.push(S(box(-31.5, 27.5, -12, -1, CASE_Z0, CASE_Z0 + 2.5, 0.6, 2, 0.3), { tone: "mid" })); // bottom wall
  // ruled inner face of the back plate, screws and the euro-profile opening
  out.push(Ln(k.pathOf([[-28, -9.5, 14], [24, -9.5, 14], [24, -9.5, CASE_Z1 - 8], [-28, -9.5, CASE_Z1 - 8]].map(at), true), { tone: "faint" }));
  [[-27, 16], [23, 16], [-27, CASE_Z1 - 10], [23, CASE_Z1 - 10]].forEach(([x, z]) => {
    out.push(S(discY(x, z, -9.5, -2.5, 3.2), { tone: "mid" }));
    out.push(Ln(G.circleOf(G.frameAlong([x, -2.5, z], [0, 1, 0]), 0, 1.5, P, 14), { tone: "lo" }));
  });
  return out.join("");
}
function interior() {
  const out = [];
  // handle spindle follower: hub with a square hole, and the lever up to the latch
  out.push(S(discY(HUB[0], HUB[1], -9.5, -6.8, 8.5), { tone: "mid" }));
  out.push(Ln(G.circleOf(G.frameAlong([HUB[0], -6.8, HUB[1]], [0, 1, 0]), 0, 6.2, P, 24), { tone: "faint" }));
  out.push(S(box(HUB[0] - 2.2, HUB[0] + 2.2, -8, -4.5, HUB[1], LZ - 2, 0.5, 2, 0.2), { tone: "mid" })); // lever
  const sq = [[-3, 3], [3, 3], [3, -3], [-3, -3]].map(([x, z]) => at([HUB[0] + x, -6.8, HUB[1] + z]));
  out.push(Ln(k.pathOf(sq, true), { tone: "lo" }));
  // latch bolt behind the faceplate: spring and shaft
  const LY = -6.6;
  const spring = k.coil(2, 22, [LY, LZ], 3.2, 6, "x", P);
  out.push(Ln(spring.back, { tone: "lo" }));
  out.push(S(box(-8, 28, LY - 1.3, LY + 1.3, LZ - 1.1, LZ + 1.1, 0.4, 2, 0.1), { tone: "mid" }));
  out.push(S(box(-10, 2, LY - 4, LY + 4, LZ - 5, LZ + 5, 0.6, 2, 0.3), { tone: "mid" })); // spring seat
  out.push(Ln(spring.front, { tone: "lo" }));
  out.push(S(box(22, 29, LY - 4.5, LY + 4.5, LZ - 6, LZ + 6, 0.6, 2, 0.3), { tone: "mid" })); // latch head block
  // guides for the deadbolt: two pins in the back plate
  [[-24, ZC + 4], [22, ZC + 4]].forEach(([x, z]) => out.push(S(discY(x, z, -9.5, -8.6, 2.2), { tone: "lo" })));
  return out.join("");
}
function caseFront() {
  const out = [];
  out.push(S(box(27.5, 30, -12, -1, CASE_Z0, CASE_Z1, 0.6, 2, 0.3), { tone: "mid" })); // right wall
  out.push(S(box(-31.5, 27.5, -12, -1, CASE_Z1 - 2.5, CASE_Z1, 0.6, 2, 0.3), { tone: "mid" })); // top wall
  // faceplate
  out.push(S(k.slabOf({ x: 30, y: -13.5, w: FACE_X - 30, d: 15.5, r: 1 }, 0, FACE_Z1, P, 3, 0.4), { tone: "mid" }));
  // openings for the deadbolt and the latch, recessed
  const rec = (z0, z1) => `<path class="iso-fill" style="fill:var(--anatomy-lo);opacity:.55" d="${poly([[FACE_X, -9.5, z0], [FACE_X, -3.5, z0], [FACE_X, -3.5, z1], [FACE_X, -9.5, z1]])}"/>`;
  out.push(rec(ZC - 8, ZC + 2), rec(LZ - 6, LZ + 6));
  out.push(Ln(poly([[FACE_X, -10, ZC - 8.5], [FACE_X, -3, ZC - 8.5], [FACE_X, -3, ZC + 2.5], [FACE_X, -10, ZC + 2.5]]), { tone: "mid" }));
  out.push(Ln(poly([[FACE_X, -10, LZ - 6.5], [FACE_X, -3, LZ - 6.5], [FACE_X, -3, LZ + 6.5], [FACE_X, -10, LZ + 6.5]]), { tone: "mid" }));
  // faceplate screws and the maker's plate
  [[ -6.5, 12], [ -6.5, FACE_Z1 - 12]].forEach(([y, z]) => {
    out.push(Ln(k.pathOf(Array.from({ length: 20 }, (_, i) => { const a = (i / 20) * Math.PI * 2; return at([FACE_X, y + 2.4 * Math.cos(a), z + 2.4 * Math.sin(a)]); }), true), { tone: "lo" }));
    out.push(Ln(k.pathOf([at([FACE_X, y - 1.5, z]), at([FACE_X, y + 1.5, z])], false), { tone: "lo" }));
    out.push(D([at([FACE_X, y, z])], { size: 0.4 }));
  });
  out.push(Ln(k.pathOf([[FACE_X, -11, 44], [FACE_X, -2, 44], [FACE_X, -2, 62], [FACE_X, -11, 62]].map(at), true), { tone: "faint" }));
  [49, 53, 57].forEach((z) => out.push(Ln(k.pathOf([at([FACE_X, -9.5, z]), at([FACE_X, -3.5, z])], false), { tone: "faint", free: true })));
  // latch head, chamfered, pushed out by its spring
  const lh = [[FACE_X - 3, -9.5], [FACE_X + 5, -8], [FACE_X + 5, -5], [FACE_X - 3, -3.5]];
  out.push(S(k.extrude(lh, LZ - 5.5, 11, P, { bevel: 0.3 }), { tone: "mid" }));
  return out.join("");
}

// ---- the deadbolt (moves along x) ---------------------------------------------------------
function bolt() {
  const xs0 = CX - L, by0 = -8.5, by1 = -3.5;
  const out = [];
  out.push(S(box(xs0 - 6.2, xs0 + 6.2, by0, by1, ZC - 7, ZC - 1.5, 0.5, 2, 0.2), { tone: "hi" }));
  out.push(S(box(xs0 - 6.2, xs0 - 2.2, by0, by1, ZC - 1.5, ZC + 14, 0.5, 2, 0.2), { tone: "hi" }));
  out.push(S(box(xs0 + 2.2, xs0 + 6.2, by0, by1, ZC - 1.5, ZC + 14, 0.5, 2, 0.2), { tone: "hi" }));
  out.push(S(box(xs0 + 6.2, 27, by0, by1, ZC - 7, ZC + 1, 0.5, 2, 0.2), { tone: "hi" }));
  // two slots along the shank for the guide pins, and a line along the top
  out.push(Ln(k.pathOf([[xs0 + 8, by1, ZC - 3], [26, by1, ZC - 3]].map(at), false), { tone: "faint" }));
  // chamfered tip
  const tip = [[27, by0], [32.5, by0 + 1.2], [32.5, by1 - 1.2], [27, by1]];
  out.push(S(k.extrude(tip, ZC - 7, 8, P, { bevel: 0.2 }), { tone: "hi" }));
  return out.join("");
}

// ---- the cylinder housing (static) ----------------------------------------------------------
const HOUSING = (() => {
  const x0 = CX - 8.5, y0 = C.Y_BACK, y1 = C.Y_FRONT;
  const back = [];
  back.push(S(box(x0, x0 + 2, y0, y1, ZC - 6.5, ZC + 6.5, 0.4, 2, 0.2), { tone: "mid" })); // wall behind the plug
  back.push(S(box(x0, CX, y0, y1, ZC - 10, ZC - 6.5, 0.5, 2, 0.3), { tone: "mid" })); // lower web
  back.push(S(box(x0, CX, y0, y1, ZC + 6.5, ZC + 16, 0.6, 2, 0.4), { tone: "mid" })); // upper housing
  // section hatching on the cut faces (plane x = CX)
  const hatch = (z0, z1) => {
    const segs = [];
    for (let c = y0 + z0 - 40; c < y1 + 40; c += 3.2) {
      // line z = z0 + (y - c); clip to the rectangle
      const ya = Math.max(y0 + 0.6, c), yb = Math.min(y1 - 0.6, c + (z1 - z0));
      if (yb - ya > 0.4) segs.push(k.pathOf([at([CX, ya, z0 + (ya - c)]), at([CX, yb, z0 + (yb - c)])]));
    }
    return segs.join("");
  };
  back.push(Ln(hatch(ZC - 10 + 0.5, ZC - 6.5 - 0.5), { tone: "faint", free: true }));
  back.push(Ln(hatch(ZC + 14.6, ZC + 15.6), { tone: "faint", free: true }));
  // pin chambers in the upper housing: recessed channels the driver pins and springs sit in
  C.PINS_Y.forEach((y) => {
    const d = poly([[CX, y - 1.9, ZC + 6.5], [CX, y + 1.9, ZC + 6.5], [CX, y + 1.9, ZC + 14.2], [CX, y - 1.9, ZC + 14.2]]);
    back.push(`<path class="iso-fill" style="fill:var(--anatomy-lo);opacity:.5" d="${d}"/>`);
    back.push(Ln(d, { tone: "mid" }));
  });
  // front face of the housing: shoulder line, and the retaining screw hole low on the web
  back.push(Ln(k.pathOf([[CX, y1 - 3, ZC - 6.5], [CX, y1 - 3, ZC + 16]].map(at), false), { tone: "faint", free: true }));
  return { back: back.join("") };
})();

// ---- assemble -------------------------------------------------------------------------------
const rest = dyn.state(0);
const label = "A mortise door lock with its cover off, a cutaway euro cylinder and a key. Slide the key in and each key pin lifts its driver pin until every split sits on the shear line; only then does the plug turn, swinging the cam, which pushes the deadbolt out of the faceplate.";
const body = [
  ground(),
  feet(),
  caseBack(),
  interior(),
  caseFront(),
  `<g data-part="bolt" transform="${k.translateAlong(P, [0, 0, 0])}">${bolt()}</g>`,
  `<g data-part="cam">${dyn.camSvg(rest)}</g>`,
  `<g data-part="cyl">${dyn.cylinderSvg(rest, HOUSING)}<g data-part="drivers">${dyn.driversSvg(rest)}</g></g>`,
];
const svg = k.figureSvg({ width: WIDTH, height: HEIGHT, label, body });

// ---- page --------------------------------------------------------------------------------------
const latheSrc = readFileSync(SK + "/kit/lathe.mjs", "utf8").replace(/^import .*$/m, "").replace(/^export /gm, "");
const latheScript = `const G = (() => {${latheSrc}\nreturn { viewOf, scaleOf, frameAlong, frameOf, disc, prismOf, circleOf, bandOf, lightOf };})();\n`;
const dynSrc = readFileSync(join(HERE, "dyn.mjs"), "utf8").replace(/^export /gm, "");
const live = `
const P = ${JSON.stringify(P)};
const C = ${JSON.stringify(C)};
const HOUSING = ${JSON.stringify(HOUSING)};
const kk = { iso, pathOf, solidSvg, lineSvg };
${dynSrc}
const dyn = makeDyn(kk, G, P, C);
const stage = document.querySelector(".iso-stage");
const svg = stage.querySelector("svg");
const gBolt = svg.querySelector('[data-part="bolt"]');
const gCam = svg.querySelector('[data-part="cam"]');
const gCyl = svg.querySelector('[data-part="cyl"]');
const readout = document.querySelector("[data-readout]");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let t = 0, target = 0, touring = !still.matches, clock = 0, frame = 0, last = 0, visible = false, idle = 0, drawn = -1;
const tour = (c) => { const p = c % 14; if (p < 1) return 0; if (p < 5) return (p - 1) / 4 * 0.5; if (p < 6) return 0.5; if (p < 9) return 0.5 + (p - 6) / 3 * 0.5; if (p < 10) return 1; if (p < 13) return 1 - (p - 10) / 3; return 0; };
function draw() {
  if (Math.abs(t - drawn) < 1e-5) return;
  drawn = t;
  const st = dyn.state(t);
  gBolt.setAttribute("transform", translateAlong(P, [st.throwMm, 0, 0]));
  gCam.innerHTML = dyn.camSvg(st);
  gCyl.innerHTML = dyn.cylinderSvg(st, HOUSING) + '<g data-part="drivers">' + dyn.driversSvg(st) + '</g>';
  const turn = Math.round(st.theta * 180 / Math.PI);
  const text = st.s < 1 ? "key " + Math.round(st.s * 100) + "% in · " + st.aligned + " of 5 pins on the shear line" : turn === 0 ? "key in · 5 of 5 pins on the shear line" : "plug turned " + turn + "° · bolt thrown " + st.throwMm.toFixed(1) + " mm";
  if (readout.textContent !== text) readout.textContent = text;
  stage.setAttribute("aria-valuenow", String(Math.round(t * 100)));
  stage.setAttribute("aria-valuetext", text);
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
  last = now;
  if (touring) { clock += dt; target = tour(clock); }
  t = still.matches ? target : t + (target - t) * (1 - Math.exp(-dt / (touring ? 0.05 : 0.16)));
  if (Math.abs(target - t) < 1e-4) t = target;
  draw();
  frame = visible && (touring || t !== target) ? requestAnimationFrame(tick) : 0;
}
const run = () => { if (!frame && visible) { last = 0; frame = requestAnimationFrame(tick); } };
let steer = (v) => { touring = false; target = clamp(v, 0, 1); clearTimeout(idle); idle = setTimeout(() => { touring = !still.matches; clock = 0; run(); }, 4200); run(); };
new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; if (visible) run(); }, { rootMargin: "120px 0px" }).observe(stage);
stage.addEventListener("pointermove", (e) => { const b = svg.getBoundingClientRect(); steer(clamp(((e.clientX - b.left) / b.width - 0.1) / 0.8, 0, 1)); });
stage.addEventListener("pointerleave", () => steer(target));
stage.addEventListener("keydown", (e) => {
  const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 0.1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -0.1 : e.key === "Home" ? -2 : e.key === "End" ? 2 : 0;
  if (!d) return; e.preventDefault(); steer(target + d);
});
const fix = /[#&]t=([0-9.]+)/.exec(location.hash);
if (fix) { touring = false; t = target = +fix[1]; steer = () => {}; }
draw();
`;

const pageBody = k.plateHtml({
  fig: "Fig 1",
  title: "Mortise lock and euro cylinder",
  hint: "Hover left to right: key in, then turn",
  readout: "key 0% in · 0 of 5 pins on the shear line",
  keys: [
    { mark: "lit", label: "The key: its five cuts set the pin heights" },
    { mark: "raised", label: "Deadbolt: pushed out 20 mm by the cam in half a turn" },
    { mark: "edge", label: "Cylinder cut along its axis: driver pins and springs above, key pins below" },
  ],
  caption:
    "A mortise lock with its cover off and a euro cylinder cut in half along its axis. Each key cut sets how far a key pin rides up, and the key pin lifts its driver pin by the same amount; when all five splits sit on the shear line the plug is free. Turning it swings the cam 180°, and its pin, riding in the slot of the deadbolt, drives the bolt L(1 − cos θ) = 20 mm out of the faceplate.",
  body: `<div class="iso-stage" tabindex="0" role="slider" aria-label="Lock: arrow keys push the key in, then turn it" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">${svg}</div>`,
});
const out = theme === "light" ? "lock-light.html" : "lock.html";
writeFileSync(join(HERE, out), k.pageHtml({ title: "Mortise lock and euro cylinder", theme, body: pageBody, script: kitScript() + latheScript + live }));
console.log("wrote", out);
