// astral-age-sprint-20261209 — video generator (run on my own machine).
// Renders a 64 s vertical (1080x1920) 80s New Age space-magic fantasy pilot
// as 8 shots x 8 s, every pixel drawn procedurally from code: nebula skies,
// chrome geometry, glowing sigils, a crystal phoenix, and one original
// hooded traveller who opens the pilot (shot 1, following a comet over a
// stardust dune) and returns to close it (shot 8, dawn ridge, the newborn
// star now burning in the staff's orb).
// Audio is synthesized too: a slow synth-pad chord progression (Dm9,
// Bbmaj7, Gm7, A7sus4) plus a D-minor pentatonic pluck arpeggio and a slow
// shimmer voice, written as a WAV by this script.
// No network, no borrowed assets, no randomness beyond a fixed seed:
// the same bytes come out on every run.
//
// Usage: node generate.mjs   (needs ffmpeg on PATH; writes video.mp4,
// audio.wav next to this file)
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const W = 540; // render width; ffmpeg upscales to 1080x1920
const H = 960;
const FPS_UNIQUE = 12; // unique frames per second (ffmpeg doubles to 24)
const DURATION = 64; // seconds
const SHOT = 8; // seconds per shot
const N_SHOTS = 8;
const TOTAL_FRAMES = DURATION * FPS_UNIQUE;

// ---- deterministic RNG -------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- small drawing helpers on an RGB24 buffer --------------------------
function newFrame() { return Buffer.alloc(W * H * 3); }

function vgrad(buf, top, mid, bot) {
  // vertical gradient: top -> mid at 42% -> bottom
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    let a, b, f;
    if (t < 0.42) { a = top; b = mid; f = t / 0.42; }
    else { a = mid; b = bot; f = (t - 0.42) / 0.58; }
    const r = Math.round(a[0] + (b[0] - a[0]) * f);
    const g = Math.round(a[1] + (b[1] - a[1]) * f);
    const bl = Math.round(a[2] + (b[2] - a[2]) * f);
    const off = y * W * 3;
    for (let x = 0; x < W; x++) {
      buf[off + x * 3] = r; buf[off + x * 3 + 1] = g; buf[off + x * 3 + 2] = bl;
    }
  }
}

// Additive radial glow sprite.
function glow(buf, cx, cy, rad, r, g, b, strength) {
  const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad));
  const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / rad;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rad;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 1) continue;
      const fall = (1 - d2) * (1 - d2) * strength;
      const o = (y * W + x) * 3;
      buf[o] = Math.min(255, buf[o] + r * fall);
      buf[o + 1] = Math.min(255, buf[o + 1] + g * fall);
      buf[o + 2] = Math.min(255, buf[o + 2] + b * fall);
    }
  }
}

// Soft filled disc (alpha blend over).
function disc(buf, cx, cy, rad, r, g, b, alpha) {
  const x0 = Math.max(0, Math.floor(cx - rad)), x1 = Math.min(W - 1, Math.ceil(cx + rad));
  const y0 = Math.max(0, Math.floor(cy - rad)), y1 = Math.min(H - 1, Math.ceil(cy + rad));
  for (let y = y0; y <= y1; y++) {
    const dy = (y - cy) / rad;
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / rad;
      const d2 = dx * dx + dy * dy;
      if (d2 >= 1) continue;
      const a = alpha * (1 - d2 * 0.6);
      const o = (y * W + x) * 3;
      buf[o] = Math.round(buf[o] * (1 - a) + r * a);
      buf[o + 1] = Math.round(buf[o + 1] * (1 - a) + g * a);
      buf[o + 2] = Math.round(buf[o + 2] * (1 - a) + b * a);
    }
  }
}

// Line segment with soft square falloff.
function line(buf, x0, y0, x1, y1, width, r, g, b, alpha) {
  const dx = x1 - x0, dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const steps = Math.ceil(len);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    disc(buf, x0 + dx * t, y0 + dy * t, width, r, g, b, alpha);
  }
}

// Filled polygon (scanline fill).
function poly(buf, pts, r, g, b, alpha) {
  let minY = H, maxY = 0;
  for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  minY = Math.max(0, Math.floor(minY)); maxY = Math.min(H - 1, Math.ceil(maxY));
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.floor(xs[k])), xb = Math.min(W - 1, Math.ceil(xs[k + 1]));
      for (let x = xa; x <= xb; x++) {
        const o = (y * W + x) * 3;
        buf[o] = Math.round(buf[o] * (1 - alpha) + r * alpha);
        buf[o + 1] = Math.round(buf[o + 1] * (1 - alpha) + g * alpha);
        buf[o + 2] = Math.round(buf[o + 2] * (1 - alpha) + b * alpha);
      }
    }
  }
}

// ---- the hooded traveller (one original character, drawn from code) -----
// Silhouette: hooded cloak, staff with a glowing orb. cx = feet centre,
// s = height in px, bob = vertical sway, rim = rim-light colour,
// orb = orb glow colour, orbLit = how bright the orb burns (0..1).
function traveller(buf, cx, feetY, s, bob, rim, orb, orbLit = 0.6) {
  const y0 = feetY - s + bob; // top of hood
  // cloak body
  poly(buf, [
    [cx - s * 0.16, feetY], [cx - s * 0.13, y0 + s * 0.42],
    [cx - s * 0.07, y0 + s * 0.30], [cx + s * 0.07, y0 + s * 0.30],
    [cx + s * 0.13, y0 + s * 0.42], [cx + s * 0.16, feetY],
  ], 8, 6, 18, 1);
  // hood
  disc(buf, cx, y0 + s * 0.10, s * 0.085, 10, 8, 22, 1);
  poly(buf, [
    [cx - s * 0.085, y0 + s * 0.16], [cx, y0 - s * 0.01], [cx + s * 0.085, y0 + s * 0.16],
    [cx + s * 0.05, y0 + s * 0.20], [cx - s * 0.05, y0 + s * 0.20],
  ], 10, 8, 22, 1);
  // face shadow with two faint glowing eyes
  disc(buf, cx - s * 0.028, y0 + s * 0.10, s * 0.008, 190, 220, 255, 0.9);
  disc(buf, cx + s * 0.028, y0 + s * 0.10, s * 0.008, 190, 220, 255, 0.9);
  // rim light on the cloak edge
  line(buf, cx - s * 0.15, feetY, cx - s * 0.125, y0 + s * 0.42, 2.5, rim[0], rim[1], rim[2], 0.85);
  line(buf, cx + s * 0.15, feetY, cx + s * 0.125, y0 + s * 0.42, 2.5, rim[0], rim[1], rim[2], 0.85);
  // staff with glowing orb
  const sx = cx + s * 0.20;
  line(buf, sx, feetY, sx, y0 + s * 0.05, 3, 60, 55, 80, 1);
  glow(buf, sx, y0 + s * 0.02, s * 0.07 * (0.6 + orbLit), orb[0], orb[1], orb[2], 0.4 + orbLit * 0.5);
  disc(buf, sx, y0 + s * 0.02, s * 0.028, 255, 250, 230, 1);
  // ground shadow glow under the traveller
  glow(buf, cx, feetY + 4, s * 0.22, rim[0], rim[1], rim[2], 0.35);
}

// ---- glowing sigil ring (rotating rune circle) --------------------------
function sigil(buf, cx, cy, rad, rot, col, alpha) {
  const [r, g, b] = col;
  for (let ring = 0; ring < 2; ring++) {
    const rr = rad * (ring === 0 ? 1 : 0.72);
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      disc(buf, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.2, r, g, b, alpha);
    }
  }
  for (let i = 0; i < 16; i++) {
    const a = rot * 1.7 + (i / 16) * Math.PI * 2;
    const l0 = rad * 0.78, l1 = rad * (i % 2 === 0 ? 0.98 : 0.88);
    line(buf, cx + Math.cos(a) * l0, cy + Math.sin(a) * l0,
      cx + Math.cos(a) * l1, cy + Math.sin(a) * l1, 2, r, g, b, alpha * 0.9);
  }
  for (let k = 0; k < 3; k++) {
    const a1 = rot + (k / 3) * Math.PI * 2, a2 = rot + ((k + 1) / 3) * Math.PI * 2;
    line(buf, cx + Math.cos(a1) * rad * 0.62, cy + Math.sin(a1) * rad * 0.62,
      cx + Math.cos(a2) * rad * 0.62, cy + Math.sin(a2) * rad * 0.62, 2, r, g, b, alpha * 0.8);
  }
  glow(buf, cx, cy, rad * 0.5, r, g, b, 0.35);
}

// ---- comet: bright head + fading tail along a direction -----------------
function comet(buf, hx, hy, dx, dy, len, headCol, tailCol) {
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = hx - dx * u * len, y = hy - dy * u * len;
    const rad = 4.5 * (1 - u * 0.8);
    const a = 0.9 * (1 - u);
    disc(buf, x, y, rad, tailCol[0], tailCol[1], tailCol[2], a);
  }
  glow(buf, hx, hy, 46, headCol[0], headCol[1], headCol[2], 0.9);
  disc(buf, hx, hy, 9, 255, 255, 255, 1);
  disc(buf, hx, hy, 5, 255, 250, 220, 1);
}

// ---- crystal phoenix: a bird of light with crystal wings ----------------
// cx, cy = body centre, s = wingspan px, flap = wing angle 0..1, col = palette.
function phoenix(buf, cx, cy, s, flap, col) {
  const [r, g, b] = col;
  const wing = 0.35 + flap * 0.55; // wing lift
  // tail: three streaming crystal plumes
  for (let k = -1; k <= 1; k++) {
    const tx = cx - s * 0.42 + k * s * 0.06;
    const ty = cy + s * (0.16 + Math.abs(k) * 0.10);
    poly(buf, [[cx - s * 0.06, cy + s * 0.08], [tx, ty], [cx + s * 0.02, cy + s * 0.12]],
      r, g, b, 0.85);
    disc(buf, tx, ty, 3.5, 255, 240, 200, 0.9);
  }
  // wings: swept crystal shards, upper and lower
  for (const side of [-1, 1]) {
    const wy = cy - s * 0.16 * wing;
    poly(buf, [
      [cx, cy - s * 0.02],
      [cx + side * s * 0.52, wy - s * 0.10],
      [cx + side * s * 0.44, wy + s * 0.06],
      [cx + side * s * 0.20, cy + s * 0.06],
    ], r, g, b, 0.92);
    // bright wing edge
    line(buf, cx, cy - s * 0.02, cx + side * s * 0.52, wy - s * 0.10, 2, 255, 255, 255, 0.75);
    // lower wing shard
    poly(buf, [
      [cx, cy + s * 0.05],
      [cx + side * s * 0.34, cy + s * 0.20 * wing],
      [cx + side * s * 0.30, cy + s * 0.26],
      [cx + side * s * 0.12, cy + s * 0.10],
    ], 200, 120, 255, 0.8);
  }
  // body: slim crystal dart
  poly(buf, [[cx - s * 0.05, cy - s * 0.10], [cx + s * 0.10, cy], [cx - s * 0.05, cy + s * 0.10],
    [cx - s * 0.12, cy]], 255, 235, 210, 1);
  // head + beak + eye
  disc(buf, cx + s * 0.12, cy - s * 0.02, s * 0.045, 255, 245, 225, 1);
  line(buf, cx + s * 0.15, cy - s * 0.02, cx + s * 0.24, cy + s * 0.01, 2.5, 255, 210, 130, 1);
  disc(buf, cx + s * 0.135, cy - s * 0.035, s * 0.012, 40, 20, 60, 1);
  // crest plume
  line(buf, cx + s * 0.10, cy - s * 0.06, cx + s * 0.02, cy - s * 0.22, 2, 255, 200, 120, 0.9);
  glow(buf, cx, cy, s * 0.42, r, g, b, 0.45);
}

// ---- crystal cluster ----------------------------------------------------
function crystal(buf, x, baseY, h, wdt, col, glowCol) {
  const [r, g, b] = col;
  poly(buf, [[x - wdt / 2, baseY], [x - wdt * 0.18, baseY - h], [x + wdt * 0.12, baseY - h * 0.92], [x + wdt / 2, baseY]], r, g, b, 0.95);
  line(buf, x - wdt * 0.18, baseY - h, x + wdt * 0.12, baseY - h * 0.92, 2, 255, 255, 255, 0.7);
  line(buf, x - wdt * 0.18, baseY - h, x - wdt / 2, baseY, 2, 255, 255, 255, 0.35);
  glow(buf, x, baseY - h * 0.55, h * 0.5, glowCol[0], glowCol[1], glowCol[2], 0.25);
}

// ---- shot definitions ---------------------------------------------------
// Each shot: gradient colours, nebula blobs [x,y,radius,r,g,b,strength],
// star count, and a draw(t, frame, buf) that adds the moving layer.
// t = 0..1 within the shot.
const SHOTS = [
  { // 1 — OPENING: traveller on a stardust dune, following the comet
    grad: [[14, 6, 44], [110, 30, 120], [8, 4, 24]],
    blobs: [[130, 200, 260, 255, 70, 170, 0.5], [430, 150, 210, 80, 200, 255, 0.5], [270, 640, 300, 200, 60, 160, 0.35]],
    stars: 180, dune: true,
    draw(t, f, buf) {
      // comet sweeps across the sky, left to right
      const hx = 60 + t * 420, hy = 130 + t * 90 + Math.sin(t * 9) * 8;
      comet(buf, hx, hy, 0.94, 0.34, 210, [255, 220, 170], [255, 170, 120]);
      // ringed planet, lower left
      disc(buf, 120, 420, 54, 210, 215, 235, 1);
      disc(buf, 104, 406, 38, 160, 165, 200, 1);
      line(buf, 52, 456, 188, 384, 5, 200, 220, 255, 0.8);
      line(buf, 60, 464, 180, 394, 2, 200, 220, 255, 0.5);
      // traveller watches the comet, staff orb still dim
      traveller(buf, 330, 810, 240, Math.sin(t * Math.PI * 2) * 3, [255, 130, 190], [200, 160, 255], 0.35);
      sigil(buf, 330, 300, 54, t * 1.2, [255, 150, 200], 0.85);
    },
  },
  { // 2 — the comet's tail rains light over a chrome horizon
    grad: [[8, 10, 46], [40, 90, 150], [4, 6, 24]],
    blobs: [[270, 220, 300, 90, 160, 255, 0.5], [90, 620, 260, 255, 90, 160, 0.3], [460, 640, 260, 60, 120, 220, 0.35]],
    stars: 230, dune: false,
    draw(t, f, buf) {
      // falling light motes along the comet's old path
      for (let i = 0; i < 22; i++) {
        const u = (i / 22 + t * 0.12) % 1;
        const x = 40 + u * 460, y = 120 + u * 420 + Math.sin(i * 2.7) * 30;
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 6 + i));
        disc(buf, x, y, 2.5 + u * 2, 255, 210, 140, tw);
      }
      // chrome horizon: a long low dome reflecting the sky
      disc(buf, 270, 900, 260, 190, 195, 220, 1);
      disc(buf, 270, 880, 260, 90, 95, 130, 0.85);
      line(buf, 20, 830, 520, 830, 3, 220, 230, 255, 0.8);
      glow(buf, 270, 830, 200, 120, 180, 255, 0.4);
      // small traveller silhouette crossing the horizon, far away
      traveller(buf, 150 + t * 90, 830, 110, Math.sin(t * Math.PI * 4) * 2, [180, 200, 255], [200, 160, 255], 0.4);
    },
  },
  { // 3 — stairway of light: glowing steps climb into the nebula
    grad: [[10, 8, 40], [60, 30, 110], [6, 4, 22]],
    blobs: [[270, 260, 300, 180, 100, 255, 0.5], [80, 150, 200, 100, 160, 255, 0.4], [470, 720, 260, 255, 120, 170, 0.3]],
    stars: 160, dune: true,
    draw(t, f, buf) {
      // ascending light steps, alternating sides
      for (let i = 0; i < 7; i++) {
        const u = i / 7;
        const y = 820 - u * 520;
        const wdt = 150 - u * 60;
        const cx = 270 + (i % 2 === 0 ? -1 : 1) * (10 + u * 40);
        const lit = 0.45 + 0.55 * Math.max(0, Math.sin(t * 4 - i * 0.9));
        poly(buf, [[cx - wdt / 2, y], [cx + wdt / 2, y], [cx + wdt / 2 - 14, y + 14], [cx - wdt / 2 - 14, y + 14]],
          210, 180, 255, 0.85 * lit + 0.1);
        glow(buf, cx, y, 60, 190, 150, 255, 0.25 * lit);
      }
      // traveller climbing, halfway up, orb a little brighter
      const climb = 760 - t * 260;
      traveller(buf, 270 + Math.sin(t * Math.PI * 2) * 14, climb, 170, Math.sin(t * Math.PI * 4) * 2, [210, 170, 255], [220, 180, 255], 0.55);
      sigil(buf, 270, 180, 64, -t * 0.8, [200, 170, 255], 0.9);
    },
  },
  { // 4 — the crystal phoenix crosses a teal nebula
    grad: [[6, 24, 34], [20, 100, 100], [4, 12, 20]],
    blobs: [[270, 300, 300, 60, 230, 210, 0.5], [90, 700, 260, 255, 190, 90, 0.3], [470, 160, 220, 40, 170, 170, 0.4]],
    stars: 170, dune: false,
    draw(t, f, buf) {
      // phoenix glides left to right, wings flapping slowly
      const px = 60 + t * 420, py = 380 + Math.sin(t * Math.PI * 2) * 46;
      const flap = 0.5 + 0.5 * Math.sin(t * Math.PI * 4);
      phoenix(buf, px, py, 190, flap, [120, 240, 220]);
      // light trail behind the phoenix
      for (let i = 0; i < 14; i++) {
        const u = i / 14;
        const tx = px - u * 150, ty = py + Math.sin(t * Math.PI * 2 + u * 3) * 26 + u * 30;
        disc(buf, tx, ty, 3.5 * (1 - u * 0.7), 140, 240, 230, 0.8 * (1 - u));
      }
      // crystal ridge below
      crystal(buf, 110, 940, 200, 76, [30, 150, 140], [90, 255, 230]);
      crystal(buf, 200, 950, 140, 60, [40, 170, 160], [90, 255, 230]);
      crystal(buf, 430, 940, 220, 82, [150, 130, 50], [255, 210, 120]);
      crystal(buf, 500, 955, 130, 54, [170, 150, 60], [255, 210, 120]);
    },
  },
  { // 5 — mirror lake of stars: the traveller meets their own reflection
    grad: [[12, 8, 42], [130, 50, 130], [6, 6, 26]],
    blobs: [[140, 180, 260, 255, 90, 190, 0.45], [420, 200, 220, 130, 100, 255, 0.45], [270, 800, 300, 190, 70, 170, 0.3]],
    stars: 200, dune: false,
    draw(t, f, buf) {
      // lake: chrome water from y=560 down, with ripple lines
      poly(buf, [[0, 560], [W, 560], [W, H], [0, H]], 70, 60, 110, 0.9);
      for (let r = 0; r < 6; r++) {
        const y = 600 + r * 58;
        const wob = Math.sin(t * 3 + r * 1.7) * 8;
        line(buf, 30 + wob, y, 510 - wob, y, 2, 200, 220, 255, 0.5 - r * 0.05);
      }
      // star reflections in the water
      for (let i = 0; i < 40; i++) {
        const x = ((i * 137) % 520) + 10;
        const y = 580 + ((i * 89) % 360);
        const tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 2.4 + i * 1.3));
        disc(buf, x, y, 1.8, 220, 230, 255, tw * 0.8);
      }
      // traveller standing at the water's edge + mirrored reflection
      traveller(buf, 270, 560, 200, Math.sin(t * Math.PI * 2) * 2, [255, 160, 200], [220, 180, 255], 0.6);
      // reflection: flipped, dimmer, rippled
      const ry = 560;
      for (let k = 0; k < 3; k++) {
        const yy = ry + 40 + k * 55 + Math.sin(t * 3 + k) * 4;
        line(buf, 270 - 34 + k * 4, yy, 270 + 34 - k * 4, yy, 2, 150, 130, 200, 0.5 - k * 0.12);
      }
      // crescent moon over the lake
      disc(buf, 430, 150, 42, 225, 230, 245, 1);
      disc(buf, 446, 138, 36, 18, 10, 46, 1);
    },
  },
  { // 6 — sigil portal: the traveller steps through the ring of light
    grad: [[22, 8, 48], [100, 40, 120], [8, 4, 24]],
    blobs: [[270, 420, 320, 200, 110, 255, 0.5], [90, 150, 200, 90, 150, 255, 0.4], [460, 760, 260, 255, 130, 180, 0.3]],
    stars: 190, dune: true,
    draw(t, f, buf) {
      // huge portal: two counter-rotating sigil rings + bright core
      sigil(buf, 270, 420, 210 + Math.sin(t * 5) * 5, t * 0.6, [220, 160, 255], 0.95);
      sigil(buf, 270, 420, 150, -t * 0.9, [255, 190, 130], 0.9);
      glow(buf, 270, 420, 150, 240, 200, 255, 0.55 + t * 0.1);
      disc(buf, 270, 420, 96 - t * 12, 250, 240, 255, 0.85);
      // traveller walking into the portal, growing as they approach
      const s = 150 + t * 90;
      traveller(buf, 270, 800, s, Math.sin(t * Math.PI * 4) * 3, [230, 180, 255], [230, 190, 255], 0.7);
    },
  },
  { // 7 — the star forge: the traveller catches a newborn star
    grad: [[20, 6, 36], [110, 70, 40], [8, 6, 20]],
    blobs: [[270, 420, 340, 255, 180, 90, 0.5], [120, 180, 240, 100, 210, 230, 0.45], [430, 750, 260, 210, 90, 210, 0.4]],
    stars: 240, dune: false,
    draw(t, f, buf) {
      // spiral of sparks around the forge
      for (let arm = 0; arm < 3; arm++) {
        for (let i = 0; i < 50; i++) {
          const u = i / 50;
          const a = arm * (Math.PI * 2 / 3) + u * 4.6 + t * 0.8;
          const rr = 24 + u * 260;
          const x = 270 + Math.cos(a) * rr;
          const y = 430 + Math.sin(a) * rr * 0.85;
          const col = arm === 0 ? [255, 205, 120] : arm === 1 ? [130, 235, 255] : [240, 160, 255];
          disc(buf, x, y, 2.5 + u * 2, col[0], col[1], col[2], 0.85);
        }
      }
      // the newborn star: bright core between the traveller's hands
      const pulse = 1 + Math.sin(t * Math.PI * 2) * 0.12;
      glow(buf, 270, 430, 120 * pulse, 255, 215, 150, 0.85);
      disc(buf, 270, 430, 30 * pulse, 255, 248, 225, 1);
      // traveller below, arms raised toward the star
      traveller(buf, 270, 860, 190, Math.sin(t * Math.PI * 2) * 2, [255, 205, 140], [255, 215, 150], 0.9);
      // chrome anvil-stone under the star
      poly(buf, [[180, 900], [360, 900], [330, 960], [210, 960]], 150, 155, 185, 1);
      line(buf, 180, 900, 360, 900, 3, 240, 245, 255, 0.9);
    },
  },
  { // 8 — CLOSING: dawn ridge, the star now burns in the staff, comet returns
    grad: [[24, 10, 50], [170, 80, 120], [12, 6, 28]],
    blobs: [[270, 240, 300, 255, 150, 170, 0.5], [100, 140, 200, 130, 170, 255, 0.45], [450, 200, 220, 255, 210, 130, 0.4]],
    stars: 180, dune: true,
    draw(t, f, buf) {
      // the comet returns, far away, a promise of the next episode
      comet(buf, 420 - t * 120, 150 + t * 40, 0.94, 0.34, 130, [255, 225, 180], [255, 180, 130]);
      // twin moons
      disc(buf, 130, 180, 38, 240, 240, 250, 1);
      disc(buf, 118, 168, 26, 185, 190, 215, 1);
      disc(buf, 420, 130, 26, 255, 225, 175, 1);
      // same sigil ring as the opening, now golden
      sigil(buf, 270, 320, 84 + Math.sin(t * 6) * 4, t * 0.9, [255, 210, 135], 0.9);
      // same traveller, same dune, staff orb now blazing with the newborn star
      traveller(buf, 270, 810, 250, Math.sin(t * Math.PI * 2) * 3, [255, 205, 145], [255, 215, 150], 1);
      glow(buf, 270, 810, 210, 255, 195, 135, 0.3);
    },
  },
];

// ---- per-shot static background (gradient + nebula + stars + dune) ------
function buildBackground(shot, idx) {
  const rng = mulberry32(2000 + idx * 91);
  const buf = newFrame();
  vgrad(buf, shot.grad[0], shot.grad[1], shot.grad[2]);
  for (const [x, y, rad, r, g, b, s] of shot.blobs) glow(buf, x, y, rad, r, g, b, s);
  // stars
  const stars = [];
  for (let i = 0; i < shot.stars; i++) {
    const x = rng() * W, y = rng() * (shot.dune ? H * 0.84 : H);
    const rad = 0.8 + rng() * 2.2;
    const bright = 0.5 + rng() * 0.5;
    const warm = rng() < 0.3;
    stars.push({ x, y, rad, bright, warm, phase: rng() * Math.PI * 2, speed: 0.5 + rng() * 2 });
    const c = warm ? [255, 220, 170] : [200, 220, 255];
    disc(buf, x, y, rad, c[0], c[1], c[2], bright);
    if (rad > 2.4) glow(buf, x, y, rad * 4, c[0], c[1], c[2], 0.35);
  }
  // stardust dune along the bottom (shots that have one)
  if (shot.dune) {
    const duneY = H * 0.86;
    for (let x = 0; x < W; x++) {
      const yTop = duneY + Math.sin(x * 0.018 + idx * 1.3) * 16 + Math.sin(x * 0.041 + idx * 2.1) * 8;
      for (let y = Math.floor(yTop); y < H; y++) {
        const o = (y * W + x) * 3;
        const shade = 24 + Math.max(0, (y - yTop)) * 0.05;
        buf[o] = Math.min(255, shade + 16); buf[o + 1] = Math.min(255, shade + 10); buf[o + 2] = Math.min(255, shade + 32);
      }
      // bright rim on the dune crest + scattered stardust
      const o = (Math.floor(yTop) * W + x) * 3;
      buf[o] = 200; buf[o + 1] = 170; buf[o + 2] = 230;
      if (x % 7 === 0) disc(buf, x, yTop + 6 + ((x * 13) % 30), 1.4, 255, 230, 190, 0.8);
    }
  }
  return { buf, stars };
}

// Render one unique frame: background with a slow zoom + twinkle + shot layer.
function renderFrame(shotIdx, tInShot, frameIdx, bgs) {
  const shot = SHOTS[shotIdx];
  const { buf: bg, stars } = bgs[shotIdx];
  const out = newFrame();
  // slow zoom 1.00 -> 1.06 across the shot, centred slightly above middle
  const zoom = 1 + tInShot * 0.06;
  const cx = W / 2, cy = H * 0.46;
  for (let y = 0; y < H; y++) {
    const sy = Math.min(H - 1, Math.max(0, Math.round(cy + (y - cy) / zoom)));
    for (let x = 0; x < W; x++) {
      const sx = Math.min(W - 1, Math.max(0, Math.round(cx + (x - cx) / zoom)));
      const si = (sy * W + sx) * 3, di = (y * W + x) * 3;
      out[di] = bg[si]; out[di + 1] = bg[si + 1]; out[di + 2] = bg[si + 2];
    }
  }
  // twinkling stars (a few bright ones pulse)
  for (let i = 0; i < stars.length; i += 7) {
    const s = stars[i];
    const a = 0.35 + 0.65 * Math.abs(Math.sin(s.phase + frameIdx * 0.12 * s.speed));
    const c = s.warm ? [255, 220, 170] : [200, 220, 255];
    disc(out, s.x, s.y, s.rad, c[0], c[1], c[2], a * s.bright);
  }
  shot.draw(tInShot, frameIdx, out);
  return out;
}

// ---- audio: synth pad + pluck arpeggio + shimmer (44.1 kHz stereo WAV) --
const SR = 44100;
function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }
// Chords (MIDI): Dm9, Bbmaj7, Gm7, A7sus4 — 16 s each, dreamy New Age pad.
const CHORDS = [
  [50, 57, 60, 64, 69], // Dm9
  [46, 53, 57, 60, 65], // Bbmaj7
  [43, 55, 58, 62, 65], // Gm7 (low G, D, Bb, F, A)
  [45, 57, 60, 64, 69], // A7sus4 (A, E, A, D, E)
];
const PENTA = [62, 65, 67, 69, 72, 74, 77]; // D minor pentatonic, plucks

function synthAudio() {
  const n = SR * DURATION;
  const left = new Float32Array(n), right = new Float32Array(n);
  // Pad: each chord crossfades over 16 s; 3 detuned triangle-ish voices/note.
  for (let c = 0; c < CHORDS.length; c++) {
    const start = c * 16 * SR, end = Math.min(n, (c + 1) * 16 * SR);
    for (const m of CHORDS[c]) {
      const f = midi(m);
      for (let v = -1; v <= 1; v++) {
        const fv = f * (1 + v * 0.0012);
        const phase0 = (v + 1) * 1.7 + m * 0.3;
        for (let i = start; i < end; i++) {
          const tt = (i - start) / SR;
          // slow attack (2.5 s) + release (2.5 s) envelope
          const env = Math.min(1, tt / 2.5) * Math.min(1, (end - i) / SR / 2.5);
          const ph = phase0 + 2 * Math.PI * fv * (i / SR);
          const s = Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.18 * Math.sin(3 * ph);
          const val = s * env * 0.026;
          left[i] += val; right[i] += val * 0.92;
        }
      }
    }
    // soft sub root
    const sub = midi(CHORDS[c][0] - 12);
    for (let i = start; i < end; i++) {
      const tt = (i - start) / SR;
      const env = Math.min(1, tt / 3) * Math.min(1, (end - i) / SR / 3);
      const val = Math.sin(2 * Math.PI * sub * (i / SR)) * env * 0.05;
      left[i] += val; right[i] += val;
    }
  }
  // Shimmer voice: a high sine pair with a slow tremolo, one per chord.
  for (let c = 0; c < CHORDS.length; c++) {
    const start = c * 16 * SR, end = Math.min(n, (c + 1) * 16 * SR);
    const f = midi(CHORDS[c][4] + 12);
    for (let i = start; i < end; i++) {
      const tt = (i - start) / SR;
      const trem = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.11 * (i / SR));
      const env = Math.min(1, tt / 3) * Math.min(1, (end - i) / SR / 3) * trem;
      const val = Math.sin(2 * Math.PI * f * (i / SR)) * env * 0.02;
      left[i] += val * 0.8; right[i] += val;
    }
  }
  // Pluck arpeggio: one note every 0.5 s, exponential decay, alternating pan.
  const rng = mulberry32(9871);
  let noteIdx = 0;
  for (let t0 = 0.7; t0 < DURATION - 1; t0 += 0.5) {
    const m = PENTA[Math.floor(rng() * PENTA.length)];
    const f = midi(m);
    const start = Math.floor(t0 * SR), len = Math.floor(1.8 * SR);
    const pan = (noteIdx % 2 === 0) ? 0.75 : 0.25;
    noteIdx++;
    for (let i = 0; i < len && start + i < n; i++) {
      const tt = i / SR;
      const env = Math.exp(-tt * 3.0);
      const ph = 2 * Math.PI * f * tt;
      const s = (Math.sin(ph) + 0.5 * Math.sin(2 * ph)) * env * 0.10;
      left[start + i] += s * pan;
      right[start + i] += s * (1 - pan);
    }
  }
  // Gentle master fade in/out + soft clip.
  const wav = Buffer.alloc(44 + n * 4);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 4, 4); wav.write("WAVE", 8);
  wav.write("fmt ", 12); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 4, 28);
  wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, (i / SR) / 1.5) * Math.min(1, (n - i) / SR / 2);
    const clamp = (v) => Math.max(-1, Math.min(1, v * fade));
    wav.writeInt16LE(Math.round(clamp(left[i]) * 32767), 44 + i * 4);
    wav.writeInt16LE(Math.round(clamp(right[i]) * 32767), 44 + i * 4 + 2);
  }
  return wav;
}

// ---- main: render frames -> ffmpeg (streamed) -> video.mp4 -------------
async function main() {
  const bgs = SHOTS.map((s, i) => buildBackground(s, i));
  const wavPath = join(HERE, "audio.wav");
  writeFileSync(wavPath, synthAudio());
  console.log("audio.wav written");

  const ff = spawn("ffmpeg", [
    "-v", "error",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${W}x${H}`, "-r", String(FPS_UNIQUE),
    "-i", "pipe:0",
    "-i", wavPath,
    "-vf", "scale=1080:1920:flags=lanczos,unsharp=5:5:0.6:5:5:0.0",
    "-r", "24",
    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
    "-threads", "1",
    "-c:a", "aac", "-b:a", "128k",
    "-metadata", "creation_time=2026-12-09T00:00:00.000000Z",
    "-movflags", "+faststart",
    "-t", String(DURATION),
    "-y", join(HERE, "video.mp4"),
  ], { stdio: ["pipe", "inherit", "inherit"] });

  const done = new Promise((resolve, reject) => {
    ff.on("error", reject);
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`))));
  });

  for (let f = 0; f < TOTAL_FRAMES; f++) {
    const shotIdx = Math.min(N_SHOTS - 1, Math.floor(f / (FPS_UNIQUE * SHOT)));
    const tInShot = (f - shotIdx * FPS_UNIQUE * SHOT) / (FPS_UNIQUE * SHOT);
    const frame = renderFrame(shotIdx, tInShot, f, bgs);
    if (!ff.stdin.write(frame)) await new Promise((r) => ff.stdin.once("drain", r));
    if (f % 128 === 0) console.log(`frame ${f}/${TOTAL_FRAMES} (shot ${shotIdx + 1})`);
  }
  ff.stdin.end();
  await done;
  console.log("video.mp4 written");
}

await main();
