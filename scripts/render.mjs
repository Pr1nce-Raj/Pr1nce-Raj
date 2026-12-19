import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
const CONFIG_PATH = path.join(ROOT, "data", "config.json");
const STATS_PATH = path.join(ROOT, "data", "stats.json");
const ASSETS_DIR = path.join(ROOT, "assets");
const README_PATH = path.join(ROOT, "README.md");

const PIN = process.argv.includes("--pin");

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
const stats = JSON.parse(fs.readFileSync(STATS_PATH, "utf8"));

fs.mkdirSync(ASSETS_DIR, { recursive: true });

// ─── Palettes (Amber theme matching Portfolio Website: Tailwind amber-500 / amber-400) ───
const THEMES = {
  dark: {
    bg: "#0d1117",
    ink: "#e6edf3",
    muted: "#9da7b3",
    faint: "#6e7681",
    hair: "#2a3038",
    accent: "#f59e0b",      // amber-500
    accentBright: "#fbbf24", // amber-400
    accentSoft: "#b45309",   // amber-700
    topo: "#352611",
    topoIdx: "#5a3f18",
    river: "#fb923c",        // warm orange-400 secondary flow line
    bar: "#3b2a14",
    cardBg: "#0d1117",
    labelBg: "#0d1117",
    gold: "#fbbf24",
  },
  light: {
    bg: "#ffffff",
    ink: "#1f2328",
    muted: "#57606a",
    faint: "#8c959f",
    hair: "#d0d7de",
    accent: "#d97706",      // amber-600 for crisp contrast on white
    accentBright: "#f59e0b", // amber-500
    accentSoft: "#92400e",
    topo: "#f3e2c3",
    topoIdx: "#e2be82",
    river: "#ea580c",
    bar: "#f5dfb8",
    cardBg: "#ffffff",
    labelBg: "#ffffff",
    gold: "#b45309",
  },
};

const FONT_SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

function esc(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("en-US");
}

// Smooth closed curve helper using quadratic midpoints
function closedSpline(pts) {
  const n = pts.length;
  if (n < 3) return "";
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let m0 = mid(pts[n - 1], pts[0]);
  let d = `M${m0[0].toFixed(1)} ${m0[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const next = pts[(i + 1) % n];
    const m = mid(p, next);
    d += `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  return d + "Z";
}

// Smooth open polyline curve
function openSpline(pts) {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += `Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
}

// ─── Shared Helpers: Width Estimation, Decode Refresh Animation, Terrain ─────
const MONO_ADVANCE = 0.602;

function estimateSansWidth(str, fontSize, letterSpacing = 0) {
  let w = 0;
  for (const ch of String(str)) {
    if ("ilIj!|.,:;'".includes(ch)) w += 0.26;
    else if ("rtfj()[]-".includes(ch)) w += 0.34;
    else if ("mwMW@%".includes(ch)) w += 0.80;
    else if ("QOGCD".includes(ch)) w += 0.70;
    else if ("ABCDEFGHIJKLMNOPQRSTUVWXYZ".includes(ch)) w += 0.64;
    else if (" ".includes(ch)) w += 0.26;
    else if ("_".includes(ch)) w += 0.44;
    else if ("0123456789".includes(ch)) w += 0.54;
    else if ("akecso".includes(ch)) w += 0.52;
    else w += 0.53;
  }
  const len = String(str).length;
  return w * fontSize + Math.max(0, len - 1) * letterSpacing;
}

const DECODE_CSS = `
  .dc text:nth-child(1){animation:dA 12s var(--d) infinite both}
  .dc text:nth-child(2){animation:dB 12s var(--d) infinite both}
  .dc text:nth-child(3){animation:dR 12s var(--d) infinite both}
  @keyframes dA{0%,1.2%{opacity:1}1.3%,100%{opacity:0}}
  @keyframes dB{0%,1.2%{opacity:0}1.3%,2.4%{opacity:1}2.5%,100%{opacity:0}}
  @keyframes dR{0%,2.4%{opacity:0}2.5%,100%{opacity:1}}
`;

// Nwflower-style binary decode/refresh text (each monospace char flips 0 -> 1 -> glyph every 12s)
function decodeText(str, { x, y, fontSize, fill, letterSpacing = 0.6, fontWeight = "600", at = 0.6, step = 0.045, anchor = "start" }) {
  const s = String(str);
  const charW = fontSize * MONO_ADVANCE + letterSpacing;
  const totalW = s.length ? s.length * charW - letterSpacing : 0;
  let x0 = x;
  if (anchor === "middle") x0 -= totalW / 2;
  if (anchor === "end") x0 -= totalW;

  const out = [];
  let idx = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === " ") continue;
    const cx = x0 + i * charW + (fontSize * MONO_ADVANCE) / 2;
    const bit = (idx * 7 + s.length) % 3 === 0 ? "1" : "0";
    const bit2 = bit === "1" ? "0" : "1";
    const delay = (at + idx * step).toFixed(2);
    out.push(
      `<g class="dc" style="--d:${delay}s">` +
        `<text x="${cx.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}">${bit}</text>` +
        `<text x="${cx.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}">${bit2}</text>` +
        `<text x="${cx.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-family="${FONT_MONO}" font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}">${esc(ch)}</text>` +
      `</g>`
    );
    idx++;
  }
  return out.join("");
}

// Deterministic PRNG for repeatable terrain shape
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smoothstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Gaussian multi-peak heightfield (shared mountain massif!)
function terrain({ w, h, peaks, seed = 11 }) {
  const rand = rng(seed);
  const waves = Array.from({ length: 5 }, () => ({
    fx: ((0.6 + rand() * 1.8) / w) * Math.PI * 2,
    fy: ((0.6 + rand() * 1.8) / h) * Math.PI * 2,
    p: rand() * Math.PI * 2,
    q: rand() * Math.PI * 2,
    a: 0.022 + rand() * 0.025,
  }));
  const shaped = peaks.map((p) => ({
    ...p,
    rot: rand() * Math.PI,
    ax: 0.9 + rand() * 0.22,
  }));
  return (x, y) => {
    let v = 0;
    for (const p of shaped) {
      const dx = x - p.x;
      const dy = y - p.y;
      const u = (dx * Math.cos(p.rot) + dy * Math.sin(p.rot)) / (p.r * p.ax);
      const t = (-dx * Math.sin(p.rot) + dy * Math.cos(p.rot)) / (p.r / p.ax);
      v += p.h * Math.exp(-(u * u + t * t) / 2);
    }
    for (const s of waves) v += s.a * Math.sin(x * s.fx + s.p) * Math.cos(y * s.fy + s.q);
    return v;
  };
}

function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let worst = 0;
  let at = 0;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  for (let k = 1; k < pts.length - 1; k++) {
    const p = pts[k];
    const dist = Math.abs(dx * (a[1] - p[1]) - (a[0] - p[0]) * dy) / len;
    if (dist > worst) {
      worst = dist;
      at = k;
    }
  }
  if (worst <= eps) return [a, b];
  return [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
}

function smoothPath(pts, closed = false) {
  if (pts.length < 3) {
    if (pts.length < 2) return "";
    return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}L${pts[1][0].toFixed(1)} ${pts[1][1].toFixed(1)}`;
  }
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  if (closed) {
    const m0 = mid(pts[pts.length - 1], pts[0]);
    let d = `M${m0[0].toFixed(1)} ${m0[1].toFixed(1)}`;
    for (let k = 0; k < pts.length; k++) {
      const m = mid(pts[k], pts[(k + 1) % pts.length]);
      d += `Q${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
    }
    return d + "Z";
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let k = 1; k < pts.length - 1; k++) {
    const m = mid(pts[k], pts[k + 1]);
    d += `Q${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
}

// Marching squares contour extractor
function contours(field, { x0 = 0, y0 = 0, w, h, cell = 3, levels }) {
  const nx = Math.ceil(w / cell);
  const ny = Math.ceil(h / cell);
  const v = [];
  for (let j = 0; j <= ny; j++) {
    const row = [];
    for (let i = 0; i <= nx; i++) row.push(field(x0 + i * cell, y0 + j * cell));
    v.push(row);
  }
  return levels.map((level) => {
    const pt = (id) => {
      const [kind, si, sj] = id.split(":");
      const i = +si;
      const j = +sj;
      const a = v[j][i];
      const b = kind === "h" ? v[j][i + 1] : v[j + 1][i];
      const t = (b - a) === 0 ? 0.5 : (level - a) / (b - a);
      return kind === "h" ? [x0 + (i + t) * cell, y0 + j * cell] : [x0 + i * cell, y0 + (j + t) * cell];
    };
    const links = new Map();
    const link = (a, b) => {
      if (!links.has(a)) links.set(a, []);
      if (!links.has(b)) links.set(b, []);
      links.get(a).push(b);
      links.get(b).push(a);
    };
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const tl = v[j][i] > level;
        const tr = v[j][i + 1] > level;
        const br = v[j + 1][i + 1] > level;
        const bl = v[j + 1][i] > level;
        const code = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
        const T = `h:${i}:${j}`;
        const B = `h:${i}:${j + 1}`;
        const L = `v:${i}:${j}`;
        const R = `v:${i + 1}:${j}`;
        const centre = (v[j][i] + v[j][i + 1] + v[j + 1][i] + v[j + 1][i + 1]) / 4 > level;
        switch (code) {
          case 1: case 14: link(L, B); break;
          case 2: case 13: link(B, R); break;
          case 3: case 12: link(L, R); break;
          case 4: case 11: link(T, R); break;
          case 6: case 9: link(T, B); break;
          case 7: case 8: link(L, T); break;
          case 5:
            if (centre) { link(L, T); link(B, R); }
            else { link(L, B); link(T, R); }
            break;
          case 10:
            if (centre) { link(L, B); link(T, R); }
            else { link(L, T); link(B, R); }
            break;
          default: break;
        }
      }
    }
    const seen = new Set();
    const lines = [];
    const walk = (start) => {
      const line = [start];
      seen.add(start);
      let cur = start;
      for (;;) {
        const next = links.get(cur).find((n) => !seen.has(n));
        if (!next) break;
        seen.add(next);
        line.push(next);
        cur = next;
      }
      const closed = line.length > 2 && links.get(cur).includes(start);
      lines.push({ pts: line.map(pt), closed });
    };
    for (const [id, ns] of links) if (ns.length === 1 && !seen.has(id)) walk(id);
    for (const id of links.keys()) if (!seen.has(id)) walk(id);
    const d = lines
      .filter((l) => l.pts.length > 3)
      .map((l) => smoothPath(simplify(l.pts, 0.38), l.closed))
      .join("");
    return { level, d };
  });
}

// Gradient-descent stream from a summit slope off the island
function stream(field, [sx, sy], { x0, y0, w, h, step = 2.4, max = 500 }) {
  const pts = [[sx, sy]];
  let [x, y] = [sx, sy];
  let [px, py] = [0, 0];
  for (let k = 0; k < max; k++) {
    const e = 1.5;
    let gx = (field(x + e, y) - field(x - e, y)) / (2 * e);
    let gy = (field(x, y + e) - field(x, y - e)) / (2 * e);
    const g = Math.hypot(gx, gy);
    if (g < 1e-6) break;
    gx = (-gx / g) * 0.7 + px * 0.3;
    gy = (-gy / g) * 0.7 + py * 0.3;
    const n = Math.hypot(gx, gy) || 1;
    [px, py] = [gx / n, gy / n];
    x += px * step;
    y += py * step;
    pts.push([x, y]);
    if (x < x0 || x > x0 + w || y < y0 || y > y0 + h) break;
  }
  return smoothPath(simplify(pts, 0.6), false);
}

// ─── Unified Singular Mountain Map (elevation driven by repo commit counts!) ─
function buildTopoMap(mapX, mapY, mapW, mapH, t, isNarrow = false) {
  const cx = mapX + mapW * 0.52;
  const cy = mapY + mapH * 0.50;
  const rx = mapW * 0.45;
  const ry = mapH * 0.45;
  const totalLift = isNarrow ? 54 : 82;
  const midLift = (totalLift * 0.42).toFixed(1);

  const rawPeaks = config.peaks || [];
  const commitsOf = (repo) => Math.max(0, stats.repos?.[repo]?.commits ?? 0);
  const maxCommits = Math.max(1, ...rawPeaks.map((p) => commitsOf(p.repo)));

  // Tighter Gaussian radii so all 4 peaks rise clearly out of ONE shared mountain base!
  // Heights follow commit order strictly: log10(commits + 1) / log10(maxCommits + 1)
  const size = Math.min(mapW, mapH * 1.9);
  const peaks = rawPeaks.map((p) => {
    const commits = commitsOf(p.repo);
    const ratio = Math.log10(commits + 1) / Math.log10(maxCommits + 1);
    return {
      ...p,
      commits,
      x: mapX + p.x * mapW,
      y: mapY + p.y * mapH,
      h: 0.42 + 0.58 * Math.pow(ratio, 1.8),
      r: size * (0.044 + 0.036 * ratio),
    };
  });

  // Sort tallest first so summit #1 drives rivers & primary pulse ring
  const rankedPeaks = [...peaks].sort((a, b) => b.commits - a.commits);

  const land = terrain({ w: mapW, h: mapH, peaks, seed: 11 });
  const dist = (x, y) => Math.hypot((x - cx) / rx, (y - cy) / ry);
  // Broad shared base (+0.19, smoothstep 0.68..1.04) so lower contours form ONE unified mountain,
  // while tighter peak radii let all 4 distinct summits stand out sharply above the saddles!
  const field = (x, y) => (land(x, y) + 0.19) * (1 - smoothstep(0.68, 1.04, dist(x, y))) - 0.01;

  let top = 0;
  for (let y = mapY; y <= mapY + mapH; y += 4) {
    for (let x = mapX; x <= mapX + mapW; x += 4) {
      const val = field(x, y);
      if (val > top) top = val;
    }
  }
  const levelCount = isNarrow ? 12 : 15;
  const levels = Array.from(
    { length: levelCount },
    (_, k) => 0.06 + (k * (Math.max(0.12, top * 0.96) - 0.06)) / (levelCount - 1)
  );
  const lines = contours(field, { x0: mapX, y0: mapY, w: mapW, h: mapH, cell: 3, levels });

  // Snap marker to true local gradient summit
  const findSummit = (p) => {
    let [x, y] = [p.x, p.y];
    for (let k = 0; k < 20; k++) {
      const gx = field(x + 1, y) - field(x - 1, y);
      const gy = field(x, y + 1) - field(x, y - 1);
      const g = Math.hypot(gx, gy);
      if (g < 1e-5) break;
      x += (gx / g) * 0.8;
      y += (gy / g) * 0.8;
    }
    return [x, y];
  };

  const box = { x0: mapX, y0: mapY, w: mapW, h: mapH };
  const riverPaths = [];
  if (rankedPeaks[0]) {
    const m = findSummit(rankedPeaks[0]);
    riverPaths.push(stream(field, [m[0] + 13, m[1] + 12], box));
    riverPaths.push(stream(field, [m[0] - 14, m[1] + 9], box));
  }
  if (rankedPeaks[1]) {
    const s = findSummit(rankedPeaks[1]);
    riverPaths.push(stream(field, [s[0] + 10, s[1] + 10], box));
  }

  // Outer surf ellipses that wobble slightly around the unified shoreline
  const surfPaths = [1.02, 1.1].map((r0, i) => {
    const pts = [];
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 54) {
      const r = r0 + 0.018 * Math.sin(a * 5 + i * 2) + 0.012 * Math.sin(a * 9 + i);
      pts.push([cx + rx * r * Math.cos(a), cy + ry * r * Math.sin(a)]);
    }
    return smoothPath(pts, true);
  });

  const stack = (inner, z) =>
    `<g class="lift" style="--z:${(-z).toFixed(1)}px;--ml:${midLift}px"><g class="tilt"><g class="spin">${inner}</g></g></g>`;

  let rings = `<g fill="none" stroke-linecap="round" stroke-linejoin="round">`;
  for (const d of surfPaths) {
    rings += stack(
      `<path class="flow" stroke="${t.river}" vector-effect="non-scaling-stroke" stroke-width="0.95" stroke-dasharray="4 8" opacity="0.45" d="${d}"/>`,
      0
    );
  }
  lines.forEach((l, k) => {
    if (!l.d) return;
    const isIdx = k % 5 === 4 || k === 0;
    const base = isIdx ? t.topoIdx : t.topo;
    const sw = isIdx ? "1.1" : "0.75";
    const delay = ((lines.length - 1 - k) * 0.2).toFixed(2);
    const z = ((k + 1) / lines.length) * totalLift;
    rings += stack(
      `<path class="rip" fill="${t.bg}" fill-rule="evenodd" stroke="${base}" vector-effect="non-scaling-stroke" style="--base:${base};animation-delay:${delay}s" stroke-width="${sw}" d="${l.d}"/>`,
      z
    );
  });
  rings += `</g>`;

  // Steepest-descent flowing rivers
  const rivers = riverPaths
    .filter(Boolean)
    .map(
      (d) =>
        `<path d="${d}" fill="none" stroke="${t.river}" stroke-width="1.15" opacity="0.38" stroke-linecap="round"/>` +
        `<path d="${d}" fill="none" stroke="${t.river}" stroke-width="1.25" stroke-dasharray="4 8" opacity="0.82" stroke-linecap="round" class="flow"/>`
    )
    .join("");

  // Radar scan sweep clipped to map box
  const scanId = isNarrow ? "scanClipN" : "scanClip";
  const scanGradId = isNarrow ? "scanGradN" : "scanGrad";
  const scanSweep = `
    <g class="scan" style="--scan:${mapW + 70}px">
      <rect x="${mapX - 60}" y="${mapY}" width="60" height="${mapH}" fill="url(#${scanGradId})"/>
      <line x1="${mapX}" y1="${mapY}" x2="${mapX}" y2="${mapY + mapH}" stroke="${t.accent}" stroke-width="1.1" opacity="0.6"/>
    </g>
  `;

  // Corner reticle brackets + edge ticks + North arrow + ELEV · COMMITS legend
  const ticks = [];
  for (let x = mapX + 40; x < mapX + mapW - 10; x += 40) {
    ticks.push(`M${x} ${mapY}v3.5M${x} ${mapY + mapH}v-3.5`);
  }
  for (let y = mapY + 36; y < mapY + mapH - 10; y += 36) {
    ticks.push(`M${mapX + mapW} ${y}h-3.5`);
  }
  const nx = mapX + mapW - 18;
  const ny = mapY + 18;
  const frame = `
    <g fill="none" stroke="${t.faint}" stroke-width="1" opacity="0.72">
      <path d="M${mapX} ${mapY + 9}V${mapY}H${mapX + 9}M${mapX + mapW - 9} ${mapY}H${mapX + mapW}V${mapY + 9}M${mapX + mapW} ${mapY + mapH - 9}V${mapY + mapH}H${mapX + mapW - 9}M${mapX + 9} ${mapY + mapH}H${mapX}V${mapY + mapH - 9}"/>
      <path d="${ticks.join("")}" opacity="0.65"/>
      <path d="M${nx} ${ny + 13}V${ny}m-3 4 3-4 3 4" stroke="${t.accent}" opacity="0.88"/>
    </g>
    <text x="${nx}" y="${ny + 24}" text-anchor="middle" font-family="${FONT_MONO}" font-size="8" font-weight="600" fill="${t.faint}" letter-spacing="0.5">N</text>
    <text x="${mapX + 8}" y="${mapY + mapH - 7}" font-family="${FONT_MONO}" font-size="7.2" font-weight="500" fill="${t.faint}" letter-spacing="0.9" opacity="0.8">ELEV · COMMITS</text>
  `;

  // Smart non-overlapping peak markers showing repo name + refreshing yellow commit count!
  let markers = "";
  const taken = [];
  const overlaps = (b) =>
    taken.some((u) => b.x < u.x + u.w && u.x < b.x + b.w && b.y < u.y + u.h && u.y < b.y + b.h);

  rankedPeaks.forEach((p, idx) => {
    const [sx, sy] = findSummit(p);
    const label = (p.label || p.repo.split("/")[1] || p.repo).toUpperCase();
    const numStr = fmtNum(p.commits);
    const fontSize = isNarrow ? 7.6 : 8.5;
    const ls = 0.45;
    const charW = fontSize * MONO_ADVANCE + ls;
    const fullText = `${label}  ${numStr}`;
    const lw = fullText.length * charW - ls;
    const isPrimary = idx === 0;
    const triFill = isPrimary ? t.accent : t.muted;
    const triSize = isPrimary ? 4.5 : 3.5;

    const tries = [
      [sx + 10, sy + 2.5],
      [sx - 10 - lw, sy + 2.5],
      [sx - lw / 2, sy + 18],
      [sx - lw / 2, sy - 11],
    ];
    const fits = ([lx, ly]) =>
      lx > mapX + 5 && lx + lw < mapX + mapW - 5 && ly - 10 > mapY + 3 && ly + 3 < mapY + mapH - 12;
    const [lx, ly] =
      tries.find((tr) => fits(tr) && !overlaps({ x: tr[0] - 3, y: tr[1] - 10, w: lw + 6, h: 14 })) ?? tries[0];
    taken.push({ x: lx - 3, y: ly - 10, w: lw + 6, h: 14 }, { x: sx - 7, y: sy - 7, w: 14, h: 14 });

    const delay = (0.5 + idx * 0.25).toFixed(2);
    const numX = lx + (label.length + 2) * charW;

    markers += `<g class="in" style="animation-delay:${delay}s">`;
    if (isPrimary) {
      markers += `<circle class="ping" cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="14" fill="none" stroke="${t.accent}" stroke-width="1"/>`;
    }
    markers += `<circle cx="${sx.toFixed(1)}" cy="${(sy - 0.5).toFixed(1)}" r="${triSize + 2.8}" fill="${t.bg}" opacity="0.88"/>`;
    markers += `<path d="M${sx.toFixed(1)} ${(sy - triSize).toFixed(1)}L${(sx + triSize).toFixed(1)} ${(sy + triSize * 0.85).toFixed(1)}H${(sx - triSize).toFixed(1)}Z" fill="${triFill}"/>`;
    markers += `<rect x="${(lx - 3).toFixed(1)}" y="${(ly - 9.5).toFixed(1)}" width="${(lw + 6).toFixed(1)}" height="13.5" rx="2" fill="${t.bg}" opacity="0.82"/>`;
    markers += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-family="${FONT_MONO}" font-size="${fontSize}" font-weight="${isPrimary ? "700" : "500"}" letter-spacing="${ls}" fill="${isPrimary ? t.ink : t.muted}">${esc(label)}</text>`;
    // Yellow commit count with refreshing binary decode animation every 12s!
    markers += decodeText(numStr, {
      x: numX,
      y: ly,
      fontSize,
      fill: t.gold,
      letterSpacing: ls,
      fontWeight: "700",
      at: 0.75 + idx * 0.35,
      step: 0.08,
    });
    markers += `</g>`;
  });

  return {
    cx,
    cy,
    defs: `
      <clipPath id="${scanId}"><rect x="${mapX}" y="${mapY}" width="${mapW}" height="${mapH}"/></clipPath>
      <linearGradient id="${scanGradId}" x1="0" x2="1">
        <stop offset="0" stop-color="${t.accent}" stop-opacity="0"/>
        <stop offset="1" stop-color="${t.accent}" stop-opacity="0.18"/>
      </linearGradient>
    `,
    body: `
      ${rings}
      <g clip-path="url(#${scanId})">
        <g class="ov">
          ${rivers}
          ${scanSweep}
          ${markers}
        </g>
      </g>
      ${frame}
    `,
  };
}

// ─── 1. Hero SVG ──────────────────────────────────────────────────────────────
function renderHero(themeName, narrow = false) {
  const t = THEMES[themeName];
  const W = narrow ? 420 : 900;
  const H = narrow ? 378 : 250;

  const stars = fmtNum(stats.totalStars);
  const repos = fmtNum(stats.publicRepos);
  const contribs = fmtNum(stats.contributions?.total || 0);

  const topo = narrow
    ? buildTopoMap(12, 188, 396, 178, t, true)
    : buildTopoMap(448, 10, 442, 230, t, false);

  const nameX = narrow ? 18 : 16;
  const nameY = narrow ? 56 : 78;
  const nameSize = narrow ? 40 : 48;
  const handleText = config.user;
  const handleX = narrow ? 18 : 18;
  const handleY = narrow ? 82 : 106;
  const handleSize = narrow ? 13 : 14;
  const tagY = narrow ? 112 : 140;
  const statY = narrow ? 162 : 212;

  const metrics = [
    { val: stars, lbl: config.stats.stars, color: t.gold },
    { val: repos, lbl: config.stats.repos, color: t.ink },
    { val: contribs, lbl: config.stats.contributions, color: t.ink },
  ];

  let metricsSvg = "";
  let mx = nameX;
  metrics.forEach((m, i) => {
    const delay = (0.35 + i * 0.14).toFixed(2);
    const valW = m.val.length * (narrow ? 10 : 12);
    const lblX = mx + valW + 6;
    metricsSvg += `
      <g class="in" style="animation-delay:${delay}s">
        <text x="${mx}" y="${statY}" font-family="${FONT_MONO}" font-size="${narrow ? 16 : 19}" font-weight="600" fill="${m.color}" letter-spacing="-0.3">${esc(m.val)}</text>
        <text x="${lblX}" y="${statY - 1}" font-family="${FONT_MONO}" font-size="${narrow ? 8.5 : 9.5}" font-weight="500" fill="${t.faint}" letter-spacing="0.9">${esc(m.lbl)}</text>
      </g>
    `;
    mx += valW + m.lbl.length * (narrow ? 5.6 : 6.4) + (narrow ? 24 : 36);
  });

  // Blinking cursor position right after handle
  const cursorX = handleX + handleText.length * (handleSize * 0.615) + 4;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(config.name)} · ${esc(config.user)} — ${esc(config.tagline.join(" "))}">
<style>
  @keyframes rise{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
  .in{animation:rise .75s cubic-bezier(.2,.7,.2,1) both}
  @keyframes rip{0%,22%,100%{stroke:var(--base)}6%{stroke:${t.accent}}}
  .rip{animation:rip 7s ease-in-out infinite}
  @keyframes flow{to{stroke-dashoffset:-48}}
  .flow{animation:flow 3.2s linear infinite}
  @keyframes scan{0%{transform:translateX(0);opacity:0}8%,88%{opacity:1}100%{transform:translateX(var(--scan));opacity:0}}
  .scan{animation:scan 9s cubic-bezier(.45,0,.55,1) infinite}
  @keyframes ping{0%{transform:scale(.15);opacity:.9}70%,100%{transform:scale(1);opacity:0}}
  .ping{transform-box:fill-box;transform-origin:center;animation:ping 3.4s ease-out infinite}
  @keyframes caret{0%,49%{opacity:1}50%,100%{opacity:0}}
  .caret{animation:caret 1.1s steps(1) infinite}
  @keyframes sheen{0%,62%{transform:translateX(0)}82%,100%{transform:translateX(360px)}}
  .sheen{animation:sheen 8s cubic-bezier(.5,0,.5,1) 1.2s infinite}
  .tilt,.spin{transform-origin:${topo.cx.toFixed(1)}px ${topo.cy.toFixed(1)}px}
  @keyframes lift{0%,20%{transform:translateY(0)}34%,68%{transform:translateY(calc(var(--z) + var(--ml)))}82%,100%{transform:translateY(0)}}
  .lift{animation:lift 20s cubic-bezier(.65,0,.35,1) infinite}
  @keyframes tilt{0%,18%{transform:scaleY(1)}32%,70%{transform:scaleY(.42)}84%,100%{transform:scaleY(1)}}
  .tilt{animation:tilt 20s cubic-bezier(.65,0,.35,1) infinite}
  @keyframes spin{0%,22%{transform:rotate(0)}80%,100%{transform:rotate(360deg)}}
  .spin{animation:spin 20s cubic-bezier(.5,0,.5,1) infinite}
  @keyframes ov{0%,16%{opacity:1}22%,80%{opacity:0}88%,100%{opacity:1}}
  .ov{animation:ov 20s ease-in-out infinite}
  ${DECODE_CSS}
</style>
<defs>
  ${topo.defs}
  <linearGradient id="nameSheen" gradientUnits="userSpaceOnUse" x1="-80" x2="0">
    <stop offset="0" stop-color="${t.accent}" stop-opacity="0"/>
    <stop offset="0.5" stop-color="${t.accentBright}" stop-opacity="0.9"/>
    <stop offset="1" stop-color="${t.accent}" stop-opacity="0"/>
  </linearGradient>
  <clipPath id="nameClip">
    <text x="${nameX}" y="${nameY}" font-family="${FONT_SANS}" font-size="${nameSize}" font-weight="700" letter-spacing="-1.2">${esc(config.name)}</text>
  </clipPath>
</defs>
<rect width="${W}" height="${H}" fill="${t.bg}"/>

<!-- Display Name + Handle + Cursor -->
<g class="in" style="animation-delay:0.05s">
  <text x="${nameX}" y="${nameY}" font-family="${FONT_SANS}" font-size="${nameSize}" font-weight="700" letter-spacing="-1.2" fill="${t.ink}">${esc(config.name)}</text>
  <g clip-path="url(#nameClip)">
    <rect class="sheen" x="-80" y="${nameY - nameSize}" width="80" height="${nameSize + 14}" fill="url(#nameSheen)"/>
  </g>
</g>

<g class="in" style="animation-delay:0.20s">
  <text x="${handleX}" y="${handleY}" font-family="${FONT_MONO}" font-size="${handleSize}" font-weight="500" fill="${t.accent}" letter-spacing="0.2">${esc(handleText)}</text>
  <rect class="caret" x="${cursorX.toFixed(1)}" y="${handleY - 11}" width="6.5" height="12.5" fill="${t.accent}"/>
</g>

<!-- Tagline -->
<g class="in" style="animation-delay:0.30s" font-family="${FONT_SANS}" font-size="${narrow ? 12.5 : 14}" fill="${t.muted}">
  <text x="${nameX}" y="${tagY}">${esc(config.tagline[0])}</text>
  <text x="${nameX}" y="${tagY + (narrow ? 19 : 22)}">${esc(config.tagline[1])}</text>
</g>

<!-- Inline Metrics Strip -->
${metricsSvg}

<!-- Topographic Map -->
${topo.body}
</svg>`;

  const file = narrow ? "hero-narrow.svg" : `hero-${themeName}.svg`;
  fs.writeFileSync(path.join(ASSETS_DIR, file), svg, "utf8");
}

// ─── 2. Section Label Divider SVG (with Nwflower-style laser pulse!) ─────────
function renderLabel(id, no, title, themeName, narrow = false) {
  const t = THEMES[themeName];
  const W = narrow ? 420 : 900;
  const H = 36;
  const titleX = 36;
  const ruleStart = titleX + title.length * 7.6 + 18;
  const ruleEnd = W - 2;
  const delays = { featured: "0.2s", more: "0.7s", stack: "1.2s", year: "1.7s" };
  const delay = delays[id] || "0.5s";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(no)} ${esc(title)}">
<style>
  .pk{stroke-dasharray:.05 1.2;stroke-dashoffset:.1;animation:pk 6s cubic-bezier(.6,0,.35,1) infinite}
  @keyframes pk{0%{stroke-dashoffset:.1}55%,100%{stroke-dashoffset:-1.1}}
</style>
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<text x="2" y="23" font-family="${FONT_MONO}" font-size="11.5" font-weight="600" fill="${t.accent}" letter-spacing="0.8">${esc(no)}</text>
<text x="${titleX}" y="23" font-family="${FONT_MONO}" font-size="11.5" font-weight="600" fill="${t.ink}" letter-spacing="1.8">${esc(title)}</text>
<path d="M${ruleStart.toFixed(1)} 19H${ruleEnd}" stroke="${t.hair}" stroke-width="1" fill="none"/>
<path class="pk" pathLength="1" d="M${ruleStart.toFixed(1)} 19H${ruleEnd}" stroke="${t.accent}" stroke-width="1.6" stroke-linecap="round" fill="none" style="animation-delay:${delay}"/>
</svg>`;

  const file = narrow ? `label-${id}-narrow.svg` : `label-${id}-${themeName}.svg`;
  fs.writeFileSync(path.join(ASSETS_DIR, file), svg, "utf8");
}

// ─── 3. Contribution Year Spline Chart SVG ───────────────────────────────────
function renderYear(themeName, narrow = false) {
  const t = THEMES[themeName];
  const W = narrow ? 420 : 900;
  const H = narrow ? 195 : 210;

  const days = stats.contributions?.days || [];
  const total = stats.contributions?.total || 0;
  const longestStreak = stats.contributions?.longestStreak || 0;
  const peakWeekTotal = stats.contributions?.peakWeekTotal || 0;

  const chartTop = narrow ? 62 : 66;
  const chartBottom = narrow ? 168 : 180;
  const chartH = chartBottom - chartTop;
  const leftPad = 2;
  const rightPad = 2;
  const chartW = W - leftPad - rightPad;

  // Build weekly buckets (53 weeks across the year)
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    const slice = days.slice(i, i + 7);
    weeks.push({
      date: slice[0]?.date || "",
      total: slice.reduce((a, d) => a + d.count, 0),
    });
  }
  const maxWeek = Math.max(1, ...weeks.map((w) => w.total));

  // Daily/3-day bar path for Nwflower-style fine vertical texture
  const barStep = chartW / Math.max(1, days.length - 1);
  const maxDay = Math.max(1, ...days.map((d) => d.count));
  const barCmds = [];
  // Use smoothed height so bars look crisp and cohesive with the spline
  const smoothed = days.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let k = -3; k <= 3; k++) {
      const idx = i + k;
      if (idx >= 0 && idx < days.length) {
        s += days[idx].count;
        c++;
      }
    }
    return s / c;
  });
  const maxSmooth = Math.max(0.5, ...smoothed);

  const stride = narrow ? 2 : 1;
  for (let i = 0; i < days.length; i += stride) {
    const v = smoothed[i];
    if (v <= 0.02 && days[i].count === 0) continue;
    const h = Math.max(3, (v / maxSmooth) * (chartH * 0.84));
    const x = leftPad + i * barStep;
    const y = chartBottom - h;
    barCmds.push(`M${x.toFixed(1)} ${chartBottom}V${y.toFixed(1)}`);
  }

  // Smooth spline points sampled across smoothed curve
  const splinePts = [];
  const sampleEvery = Math.max(1, Math.floor(days.length / 80));
  for (let i = 0; i < days.length; i += sampleEvery) {
    const x = leftPad + i * barStep;
    const h = (smoothed[i] / maxSmooth) * (chartH * 0.84);
    const y = chartBottom - h;
    splinePts.push([x, y]);
  }
  const lastIdx = days.length - 1;
  if (lastIdx >= 0) {
    splinePts.push([
      leftPad + lastIdx * barStep,
      chartBottom - (smoothed[lastIdx] / maxSmooth) * (chartH * 0.84),
    ]);
  }
  const splinePath = openSpline(splinePts);

  // Peak week marker (positioned at peak smoothed index)
  let peakDayIdx = 0;
  for (let i = 1; i < smoothed.length; i++) {
    if (smoothed[i] > smoothed[peakDayIdx]) peakDayIdx = i;
  }
  const peakX = leftPad + peakDayIdx * barStep;
  const peakY = chartBottom - (smoothed[peakDayIdx] / maxSmooth) * (chartH * 0.84);
  const peakAnchorRight = peakX > W * 0.65;
  const peakTextX = peakAnchorRight ? peakX - 10 : peakX + 10;
  const peakTextAnchor = peakAnchorRight ? "end" : "start";

  // Month labels along bottom axis
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  const seenMonths = new Set();
  const monthSvg = [];
  for (let i = 0; i < days.length; i++) {
    const d = days[i].date;
    if (!d) continue;
    const ym = d.slice(0, 7);
    const dayNum = parseInt(d.slice(8, 10), 10);
    if (dayNum <= 7 && !seenMonths.has(ym)) {
      seenMonths.add(ym);
      const mIdx = parseInt(d.slice(5, 7), 10) - 1;
      const x = leftPad + i * barStep;
      if (x < W - 26 && (narrow ? seenMonths.size % 2 === 1 : true)) {
        monthSvg.push(
          `<line x1="${x.toFixed(1)}" y1="${chartBottom}" x2="${x.toFixed(1)}" y2="${chartBottom + 5}" stroke="${t.faint}" stroke-width="1"/>`,
          `<text x="${(x + 4).toFixed(1)}" y="${chartBottom + 18}" font-family="${FONT_MONO}" font-size="${narrow ? 8.5 : 9.5}" fill="${t.faint}" letter-spacing="0.6">${months[mIdx]}</text>`
        );
      }
    }
  }

  const totalStr = fmtNum(total);
  const streakLabel = `LONGEST STREAK`;
  const streakVal = `${longestStreak} DAYS`;
  const peakLabel = `PEAK WEEK · ${peakWeekTotal}`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(totalStr)} contributions in the past year">
<style>
  @keyframes rise{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  .in{animation:rise .75s cubic-bezier(.2,.7,.2,1) both}
  @keyframes draw{to{stroke-dashoffset:0}}
  .draw{stroke-dasharray:1;stroke-dashoffset:1;animation:draw 2.2s cubic-bezier(.4,.1,.2,1) .15s forwards}
  @keyframes grow{from{transform:scaleY(0)}to{transform:none}}
  .grow{transform-box:fill-box;transform-origin:50% 100%;animation:grow 1.4s cubic-bezier(.2,.7,.2,1) both}
  @keyframes run{from{stroke-dashoffset:.04}to{stroke-dashoffset:-1}}
  .run{stroke-dasharray:.035 2;stroke-dashoffset:.04;animation:run 6s cubic-bezier(.45,0,.55,1) 2.4s infinite}
</style>
<rect width="${W}" height="${H}" fill="${t.bg}"/>

<!-- Header Metrics -->
<g class="in">
  <text x="2" y="42" font-family="${FONT_SANS}" font-size="${narrow ? 30 : 38}" font-weight="300" fill="${t.ink}" letter-spacing="-1">${esc(totalStr)}</text>
  <text x="${totalStr.length * (narrow ? 17 : 21) + 12}" y="40" font-family="${FONT_MONO}" font-size="${narrow ? 10 : 11}" font-weight="500" fill="${t.muted}" letter-spacing="1.2">CONTRIBUTIONS</text>
  <text x="${W - 2}" y="40" text-anchor="end" font-family="${FONT_MONO}" font-size="${narrow ? 9.5 : 10.5}" fill="${t.muted}" letter-spacing="0.8">${streakLabel} <tspan fill="${t.accent}" font-weight="700">${esc(streakVal)}</tspan></text>
</g>

<!-- Daily Smoothed Vertical Bars -->
<path class="grow" d="${barCmds.join("")}" stroke="${t.bar}" stroke-width="${narrow ? "1.6" : "1.2"}" fill="none"/>

<!-- Subtle gradient area glow -->
<path d="${splinePath}L${(leftPad + Math.max(0, days.length - 1) * barStep).toFixed(1)} ${chartBottom}L${leftPad} ${chartBottom}Z" fill="${t.accent}" opacity="0.06"/>

<!-- Main Amber Spline Curve + Glowing Pulse Runner -->
<path class="draw" pathLength="1" d="${splinePath}" fill="none" stroke="${t.accent}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
<path class="run" pathLength="1" d="${splinePath}" fill="none" stroke="${t.accentBright}" stroke-width="3.4" stroke-linecap="round" opacity="0.95"/>

<!-- Peak Week Annotation -->
<g class="in" style="animation-delay:0.85s">
  <path d="M${peakX.toFixed(1)} ${(peakY - 12).toFixed(1)}L${(peakX + 4.5).toFixed(1)} ${(peakY - 5).toFixed(1)}H${(peakX - 4.5).toFixed(1)}Z" fill="${t.accent}"/>
  <text x="${peakTextX.toFixed(1)}" y="${(peakY - 5).toFixed(1)}" text-anchor="${peakTextAnchor}" font-family="${FONT_MONO}" font-size="${narrow ? 8.5 : 9.5}" font-weight="600" fill="${t.muted}" letter-spacing="0.6">${esc(peakLabel)}</text>
</g>

<!-- Axis Baseline & Months -->
<line x1="0" y1="${chartBottom + 0.5}" x2="${W}" y2="${chartBottom + 0.5}" stroke="${t.hair}" stroke-width="1"/>
${monthSvg.join("")}
</svg>`;

  const file = narrow ? "year-narrow.svg" : `year-${themeName}.svg`;
  fs.writeFileSync(path.join(ASSETS_DIR, file), svg, "utf8");
}

// ─── 4. Minimal Wave Footer SVG ───────────────────────────────────────────────
function renderFooter(themeName, narrow = false) {
  const t = THEMES[themeName];
  const W = narrow ? 420 : 900;
  const H = 48;
  const midY = 24;
  const label = `${config.footer} · ${new Date().getFullYear()}`;
  const halfTextW = (label.length * 6.8) / 2 + 16;
  const cx = W / 2;

  function wave(x0, x1) {
    let d = `M${x0.toFixed(1)} ${midY}`;
    const step = 16;
    for (let x = x0 + step; x <= x1; x += step) {
      const prev = x - step;
      const mid = (prev + x) / 2;
      const dir = Math.floor((x - x0) / step) % 2 === 0 ? -3.2 : 3.2;
      d += `Q${mid.toFixed(1)} ${(midY + dir).toFixed(1)} ${Math.min(x, x1).toFixed(1)} ${midY}`;
    }
    return d;
  }

  const leftWave = wave(8, Math.max(12, cx - halfTextW));
  const rightWave = wave(Math.min(W - 12, cx + halfTextW), W - 8);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<path d="${leftWave}" fill="none" stroke="${t.accent}" stroke-width="1.1" stroke-dasharray="2 5" opacity="0.45"/>
<path d="${rightWave}" fill="none" stroke="${t.accent}" stroke-width="1.1" stroke-dasharray="2 5" opacity="0.45"/>
<text x="${cx}" y="${midY + 3.5}" text-anchor="middle" font-family="${FONT_MONO}" font-size="10" font-weight="500" fill="${t.faint}" letter-spacing="1.8">${esc(label)}</text>
</svg>`;

  const file = narrow ? "footer-narrow.svg" : `footer-${themeName}.svg`;
  fs.writeFileSync(path.join(ASSETS_DIR, file), svg, "utf8");
}

// ─── 5. Clickable Featured & Work Cards (No table boxes, no blue links!) ────
function renderFeaturedCard(item, themeName, narrow = false) {
  const t = THEMES[themeName];
  const W = narrow ? 420 : 900;
  const H = narrow ? 280 : 150;
  const repoInfo = stats.repos?.[item.repo] || {};
  const stars = item.starsOverride ?? repoInfo.stars ?? 0;
  const forks = item.forksOverride ?? repoInfo.forks ?? 0;
  const lang = item.lang || repoInfo.language || "";
  const metaParts = [];
  if (stars > 0) metaParts.push({ text: `★ ${stars}`, color: t.gold });
  if (forks > 0) metaParts.push({ text: `⑂ ${forks}`, color: t.muted });
  if (lang) metaParts.push({ text: lang, color: t.muted });
  if (item.badge) metaParts.push({ text: item.badge, color: t.accent });

  // ClassroomAI-Monitor wireframe illustration:
  // Outer window = classroom feed with 3 seated students + AI focus brackets
  // Overlapping inner window = live stats dashboard (same nested-window footprint as Nwflower!)
  function classroomArt(tx, ty, scale) {
    // Base coordinate box: 262 x 124
    const brackets = (x, y, w, h, color, cls = "") => {
      const c = 4.5;
      return `<path class="${cls}" d="M${x} ${y + c}V${y}H${x + c}M${x + w - c} ${y}H${x + w}V${y + c}M${x + w} ${y + h - c}V${y + h}H${x + w - c}M${x + c} ${y + h}H${x}V${y + h - c}" fill="none" stroke="${color}" stroke-width="0.95" stroke-linecap="round"/>`;
    };
    const student = (cx, cy, s, stroke, fill = t.bg) => {
      const hr = 6.2 * s;
      const sy = cy + hr + 2.5 * s;
      const sw = 13.5 * s;
      const sh = 12 * s;
      const dw = 20 * s;
      const dy = sy + sh - 1.5 * s;
      return (
        `<circle cx="${cx}" cy="${cy}" r="${hr.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>` +
        `<path d="M${(cx - sw).toFixed(1)} ${(sy + sh).toFixed(1)}Q${(cx - sw).toFixed(1)} ${sy.toFixed(1)} ${cx.toFixed(1)} ${sy.toFixed(1)}Q${(cx + sw).toFixed(1)} ${sy.toFixed(1)} ${(cx + sw).toFixed(1)} ${(sy + sh).toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>` +
        `<path d="M${(cx - dw).toFixed(1)} ${dy.toFixed(1)}H${(cx + dw).toFixed(1)}M${(cx - dw + 2.5).toFixed(1)} ${dy.toFixed(1)}L${(cx - dw + 2.5).toFixed(1)} ${(dy + 8 * s).toFixed(1)}M${(cx + dw - 2.5).toFixed(1)} ${dy.toFixed(1)}L${(cx + dw - 2.5).toFixed(1)} ${(dy + 8 * s).toFixed(1)}" fill="none" stroke="${t.hair}" stroke-width="1" stroke-linecap="round"/>`
      );
    };

    const trend = "M10 67Q24 63 34 56T58 58T84 47T108 51T124 44";
    const arrow = "M0 0l0 11 3-2.8 4.4 0z";

    return `
      <g transform="translate(${tx} ${ty}) scale(${scale})" font-family="${FONT_MONO}">
        <!-- Outer window: classroom camera feed -->
        <rect x="0" y="0" width="262" height="124" rx="3.5" fill="${t.bg}" stroke="${t.hair}" stroke-width="1"/>
        <path d="M0 17H262" stroke="${t.hair}" stroke-width="1"/>
        <circle class="rec" cx="10" cy="8.5" r="2.1" fill="${t.accent}"/>
        <text x="16" y="11" font-size="6.2" fill="${t.faint}" letter-spacing="0.8">CAM-01 · LIVE</text>
        <path d="M226 8.5h6M239 6h5.5v5h-5.5zM251 6l5.5 5m0-5l-5.5 5" fill="none" stroke="${t.faint}" stroke-width="0.9" opacity="0.7"/>

        <!-- Subtle classroom depth/grid floor lines -->
        <path d="M8 76H130M18 112H128M12 40L28 24H126" fill="none" stroke="${t.topo}" stroke-width="0.7" opacity="0.65"/>

        <!-- Back row students (2 seated figures) -->
        ${student(42, 38, 0.86, t.muted)}
        ${student(92, 38, 0.86, t.muted)}
        ${brackets(22, 27, 40, 36, t.accent, "lockA")}

        <!-- Front row student (primary tracked subject) -->
        ${student(66, 80, 1.04, t.ink)}
        ${brackets(41, 67, 50, 46, t.accentBright, "lockB")}
        <rect x="14" y="69" width="22" height="8.5" rx="1.4" fill="${t.bg}" stroke="${t.accent}" stroke-width="0.7" opacity="0.95"/>
        <text x="25" y="75.3" text-anchor="middle" font-size="5.2" font-weight="600" fill="${t.accentBright}">94%</text>

        <!-- Faint tracking connector from student reticle to dashboard -->
        <path class="flow" d="M91 80Q108 80 122 68" fill="none" stroke="${t.accent}" stroke-width="0.8" stroke-dasharray="2.5 3.5" opacity="0.55"/>

        <!-- Inner overlapping window: live stats dashboard -->
        <g transform="translate(120 31)">
          <rect x="0" y="0" width="134" height="86" rx="5.5" fill="${t.bg}"/>
          <rect class="draw" pathLength="1" x="0" y="0" width="134" height="86" rx="5.5" fill="none" stroke="${t.accent}" stroke-width="1.15"/>
          <path d="M0 14H134" stroke="${t.accent}" stroke-width="0.75" opacity="0.4"/>
          <circle cx="9" cy="7" r="1.9" fill="${t.accent}" opacity="0.95"/>
          <circle cx="16.5" cy="7" r="1.9" fill="${t.faint}" opacity="0.55"/>
          <circle cx="24" cy="7" r="1.9" fill="${t.faint}" opacity="0.55"/>
          <text x="125" y="9.2" text-anchor="end" font-size="5.5" fill="${t.faint}" letter-spacing="0.7">STATS</text>

          <!-- Top KPI + mini live bar histogram -->
          <text x="10" y="30" font-size="12.5" font-weight="700" fill="${t.accentBright}" letter-spacing="-0.3">92%</text>
          <text x="10" y="39" font-size="5.1" fill="${t.faint}" letter-spacing="0.8">AVG FOCUS</text>

          <g fill="${t.accent}">
            <rect class="b1" x="78" y="24" width="7" height="11" rx="1" opacity="0.45"/>
            <rect class="b2" x="89" y="20" width="7" height="15" rx="1" opacity="0.7"/>
            <rect class="b3" x="100" y="23" width="7" height="12" rx="1" opacity="0.55"/>
            <rect class="b4" x="111" y="18" width="7" height="17" rx="1" opacity="0.95"/>
          </g>
          <line x1="74" y1="35.5" x2="124" y2="35.5" stroke="${t.hair}" stroke-width="0.7"/>

          <!-- Live focus trend sparkline + travelling pulse -->
          <line x1="10" y1="68" x2="124" y2="68" stroke="${t.hair}" stroke-width="0.75"/>
          <path d="${trend}L124 68L10 68Z" fill="${t.accent}" opacity="0.08"/>
          <path class="draw" pathLength="1" d="${trend}" fill="none" stroke="${t.accent}" stroke-width="1.25" stroke-linecap="round"/>
          <path class="run" pathLength="1" d="${trend}" fill="none" stroke="${t.accentBright}" stroke-width="2.5" stroke-linecap="round"/>

          <!-- Micro status bars -->
          <rect x="10" y="74" width="44" height="3" rx="1.5" fill="${t.hair}"/>
          <rect x="10" y="74" width="37" height="3" rx="1.5" fill="${t.accent}" opacity="0.85"/>
          <rect x="64" y="74" width="44" height="3" rx="1.5" fill="${t.hair}"/>
          <rect x="64" y="74" width="29" height="3" rx="1.5" fill="${t.gold}" opacity="0.8"/>
          <text x="124" y="77.2" text-anchor="end" font-size="4.8" fill="${t.muted}">3/3</text>
        </g>

        <!-- Pointer cursor moving between student feed and stats dashboard -->
        <g class="cur">
          <circle class="click" cx="204" cy="73" r="7.5" fill="none" stroke="${t.accent}" stroke-width="0.9"/>
          <g transform="translate(204 73)">
            <path d="${arrow}" fill="${t.bg}" stroke="${t.ink}" stroke-width="1" stroke-linejoin="round"/>
          </g>
        </g>
      </g>
    `;
  }

  const textY = narrow ? 156 : 0;
  const miniPreview = narrow ? classroomArt(79, 8, 1.0) : classroomArt(632, 12, 1.0);

  let metaSvg = "";
  let mx = 4;
  metaParts.forEach((p) => {
    metaSvg += `<text x="${mx}" y="${H - 22}" font-family="${FONT_MONO}" font-size="11" font-weight="${p.color === t.gold || p.color === t.accent ? "600" : "400"}" fill="${p.color}">${esc(p.text)}</text>`;
    mx += p.text.length * 6.9 + 18;
  });

  const desc1 = item.desc[0] || "";
  const desc2 = item.desc[1] || "";

  const kickerSvg = decodeText(item.kicker, {
    x: 4,
    y: textY + 24,
    fontSize: 10.5,
    fill: t.accent,
    letterSpacing: 1.2,
    fontWeight: "600",
    at: 0.6,
    step: 0.045,
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(item.title)}">
<style>
  @keyframes draw{to{stroke-dashoffset:0}}
  .draw{stroke-dasharray:1;stroke-dashoffset:1;animation:draw 2s cubic-bezier(.4,.1,.2,1) .15s forwards}
  @keyframes flow{to{stroke-dashoffset:-12}}
  .flow{animation:flow 2.4s linear infinite}
  @keyframes run{from{stroke-dashoffset:.06}to{stroke-dashoffset:-1}}
  .run{stroke-dasharray:.045 2;stroke-dashoffset:.06;animation:run 5.5s cubic-bezier(.45,0,.55,1) 2.1s infinite}
  @keyframes rec{0%,45%,100%{opacity:1}55%,85%{opacity:.25}}
  .rec{animation:rec 2s ease-in-out infinite}
  @keyframes lockA{0%,100%{opacity:.35}50%{opacity:.9}}
  .lockA{animation:lockA 4s ease-in-out 1.2s infinite}
  @keyframes lockB{0%,100%{opacity:.75}50%{opacity:1}}
  .lockB{animation:lockB 3.2s ease-in-out infinite}
  @keyframes bPulse{0%,100%{transform:scaleY(1)}50%{transform:scaleY(.62)}}
  .b1{transform-box:fill-box;transform-origin:50% 100%;animation:bPulse 3.6s ease-in-out infinite}
  .b2{transform-box:fill-box;transform-origin:50% 100%;animation:bPulse 3.1s ease-in-out .5s infinite}
  .b3{transform-box:fill-box;transform-origin:50% 100%;animation:bPulse 4.0s ease-in-out 1.0s infinite}
  .b4{transform-box:fill-box;transform-origin:50% 100%;animation:bPulse 2.8s ease-in-out 1.4s infinite}
  @keyframes cur{0%,10%{transform:translate(0,0)}24%,36%{transform:translate(-138px,10px)}50%,64%{transform:translate(-34px,-16px)}78%,90%{transform:translate(8px,-2px)}100%{transform:translate(0,0)}}
  .cur{animation:cur 10s cubic-bezier(.65,0,.35,1) infinite}
  @keyframes click{0%,22%,38%,48%,66%,76%,92%,100%{opacity:0;transform:scale(.2)}25%,52%,80%{opacity:.9;transform:scale(.28)}32%,60%,88%{opacity:0;transform:scale(1)}}
  .click{transform-box:fill-box;transform-origin:center;animation:click 10s linear infinite}
  ${DECODE_CSS}
</style>
<rect width="${W}" height="${H}" fill="${t.bg}"/>
${kickerSvg}
<text x="4" y="${textY + 62}" font-family="${FONT_SANS}" font-size="${narrow ? 28 : 34}" font-weight="700" fill="${t.ink}" letter-spacing="-0.8">${esc(item.title)}</text>
<text x="4" y="${textY + 88}" font-family="${FONT_SANS}" font-size="${narrow ? 12.2 : 13.5}" fill="${t.muted}">${esc(desc1)}</text>
${desc2 ? `<text x="4" y="${textY + 106}" font-family="${FONT_SANS}" font-size="${narrow ? 12.2 : 13.5}" fill="${t.muted}">${esc(desc2)}</text>` : ""}
${metaSvg}
${miniPreview}
<line x1="2" y1="${H - 1}" x2="${W - 2}" y2="${H - 1}" stroke="${t.hair}" stroke-width="1"/>
</svg>`;

  const file = narrow ? `work-${item.id}-narrow.svg` : `work-${item.id}-${themeName}.svg`;
  fs.writeFileSync(path.join(ASSETS_DIR, file), svg, "utf8");
}

function renderWorkRow(item, themeName, narrow = false) {
  const t = THEMES[themeName];
  const W = narrow ? 420 : 900;
  const H = narrow ? 82 : 66;
  const repoInfo = stats.repos?.[item.repo] || {};
  const stars = item.starsOverride ?? repoInfo.stars ?? 0;
  const lang = item.lang || repoInfo.language || "";
  const titleSize = narrow ? 15.5 : 18;
  const titleW = estimateSansWidth(item.title, titleSize, -0.3);

  const rightTop = stars > 0 ? `★ ${stars}` : item.badge || "";
  const rightTopColor = stars > 0 ? t.gold : t.accent;
  const rightBot = lang || "";

  // Stable deterministic delay per row so kickers cascade cleanly every 12s
  const seedDelay = 0.75 + ((item.id.charCodeAt(0) + item.id.length) % 6) * 0.15;
  const kickerSvg = decodeText(item.kicker, {
    x: narrow ? 4 : 4 + titleW + 12,
    y: narrow ? 41 : 24,
    fontSize: narrow ? 8.5 : 9.5,
    fill: t.accent,
    letterSpacing: 1.0,
    fontWeight: "600",
    at: seedDelay,
    step: 0.045,
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(item.title)} — ${esc(item.desc)}">
<style>
  ${DECODE_CSS}
</style>
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<text x="4" y="25" font-family="${FONT_SANS}" font-size="${titleSize}" font-weight="600" fill="${t.ink}" letter-spacing="-0.3">${esc(item.title)}</text>
${kickerSvg}
<text x="4" y="${narrow ? 60 : 48}" font-family="${FONT_SANS}" font-size="${narrow ? 11.2 : 13}" fill="${t.muted}">${esc(item.desc)}</text>
${rightTop ? `<text x="${W - 4}" y="24" text-anchor="end" font-family="${FONT_MONO}" font-size="11" font-weight="600" fill="${rightTopColor}">${esc(rightTop)}</text>` : ""}
${rightBot ? `<text x="${W - 4}" y="${narrow ? 60 : 48}" text-anchor="end" font-family="${FONT_MONO}" font-size="10.5" fill="${t.faint}">${esc(rightBot)}</text>` : ""}
<line x1="2" y1="${H - 1}" x2="${W - 2}" y2="${H - 1}" stroke="${t.hair}" stroke-width="1"/>
</svg>`;

  const file = narrow ? `work-${item.id}-narrow.svg` : `work-${item.id}-${themeName}.svg`;
  fs.writeFileSync(path.join(ASSETS_DIR, file), svg, "utf8");
}

function renderChip(id, label, themeName) {
  const t = THEMES[themeName];
  const W = Math.round(label.length * 7.6 + 34);
  const H = 32;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
<rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="15" fill="${t.bg}" stroke="${t.accent}" stroke-width="1" stroke-opacity="0.75"/>
<text x="${W / 2}" y="20" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" font-weight="600" fill="${t.accent}" letter-spacing="0.4">${esc(label)}</text>
</svg>`;
  fs.writeFileSync(path.join(ASSETS_DIR, `chip-${id}-${themeName}.svg`), svg, "utf8");
}

const FEATURED_ITEM = {
  id: "classroom-ai",
  repo: "Pr1nce-Raj/ClassroomAI-Monitor",
  url: "https://github.com/Pr1nce-Raj/ClassroomAI-Monitor",
  kicker: "BYTEHACK WINNER · AI MONITORING",
  title: "ClassroomAI-Monitor",
  desc: [
    "AI-powered classroom engagement monitoring with live focus scoring,",
    "behavior detection, teacher transcription, and session analysis."
  ],
  lang: "Python · React",
  badge: "1ST PLACE",
};

const FEATURED_ROWS = [
  {
    id: "campus-gigs",
    repo: "Adnan9-63/CampusGigs",
    url: "https://github.com/Adnan9-63/CampusGigs",
    kicker: "SCIENCE MELA WINNER",
    title: "CampusGigs",
    desc: "Decentralized student gig platform with Gemini AI pricing, simulated UPI wallet, and real-time chat.",
    badge: "1ST PLACE",
    lang: "Full-Stack · AI",
  },
  {
    id: "threat-monitor",
    repo: "Pr1nce-Raj/Threat_monitor",
    url: "https://github.com/Pr1nce-Raj/Threat_monitor",
    kicker: "SECURITY TOOL",
    title: "Threat_monitor",
    desc: "Sweeps local Wi-Fi and Bluetooth spectrums to detect and alert on unknown devices.",
    lang: "Python",
  },
];

const MORE_ROWS = [
  {
    id: "study-tracker",
    repo: "Pr1nce-Raj/Study-roadmap-tracker",
    url: "https://github.com/Pr1nce-Raj/Study-roadmap-tracker",
    kicker: "WEB APP · LIVE",
    title: "Study-roadmap-tracker",
    desc: "Multi-user study progress tracker with Google Auth, Firestore real-time sync, and offline fallback.",
    lang: "JS · Firebase",
  },
  {
    id: "loq-backlit",
    repo: "Pr1nce-Raj/LOQ_Backlit_Customizer",
    url: "https://github.com/Pr1nce-Raj/LOQ_Backlit_Customizer",
    kicker: "UTILITY",
    title: "LOQ_Backlit_Customizer",
    desc: "Keyboard backlight customizer utility for Lenovo LOQ laptops.",
    lang: "Python",
  },
  {
    id: "portfolio",
    repo: "Pr1nce-Raj/portfolio",
    url: "https://github.com/Pr1nce-Raj/portfolio",
    kicker: "PORTFOLIO",
    title: "portfolio",
    desc: "Interactive developer portfolio website built with a dark tactical amber UI.",
    lang: "TypeScript · React",
  },
  {
    id: "byteshop",
    repo: "Pr1nce-Raj/ByteShop",
    url: "https://github.com/Pr1nce-Raj/ByteShop",
    kicker: "OPEN SOURCE",
    title: "ByteShop",
    desc: "Beginner-friendly open-source storefront repo built with React and Vite.",
    lang: "JS · React",
  },
];

const CHIPS = [
  { id: "portfolio", label: "Portfolio ↗", url: "https://pr1nce-raj.vercel.app" },
  { id: "linkedin", label: "LinkedIn ↗", url: "https://www.linkedin.com/in/pr1nceraj/" },
  { id: "leetcode", label: "LeetCode ↗", url: "https://leetcode.com/u/Prince-RaJ/" },
  { id: "credly", label: "Credly Badges ↗", url: "https://www.credly.com/users/prince-raj.9d709f94/badges" },
];

// ─── Generate All Assets ──────────────────────────────────────────────────────
for (const theme of ["dark", "light"]) {
  renderHero(theme, false);
  renderYear(theme, false);
  renderFooter(theme, false);
  renderFeaturedCard(FEATURED_ITEM, theme, false);
  for (const row of [...FEATURED_ROWS, ...MORE_ROWS]) {
    renderWorkRow(row, theme, false);
  }
  for (const chip of CHIPS) {
    renderChip(chip.id, chip.label, theme);
  }
  for (const [id, sec] of Object.entries(config.sections)) {
    renderLabel(id, sec.no, sec.en, theme, false);
  }
}
renderHero("dark", true);
renderYear("dark", true);
renderFooter("dark", true);
renderFeaturedCard(FEATURED_ITEM, "dark", true);
for (const row of [...FEATURED_ROWS, ...MORE_ROWS]) {
  renderWorkRow(row, "dark", true);
}
for (const [id, sec] of Object.entries(config.sections)) {
  renderLabel(id, sec.no, sec.en, "dark", true);
}

// ─── Build README.md with Responsive Themed <picture> Elements ────────────────
let prefix = "assets/";
if (PIN) {
  try {
    const sha = execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
    if (/^[0-9a-f]{40}$/.test(sha)) {
      prefix = `https://raw.githubusercontent.com/${config.user}/${config.user}/${sha}/assets/`;
    }
  } catch {
    console.warn("Could not read HEAD sha; keeping relative assets/ paths.");
  }
}

function pic(baseName, alt) {
  return `<picture><source media="(max-width: 600px)" srcset="${prefix}${baseName}-narrow.svg"><source media="(prefers-color-scheme: dark)" srcset="${prefix}${baseName}-dark.svg"><img src="${prefix}${baseName}-light.svg" alt="${esc(alt)}" width="100%"></picture>`;
}

function chipPic(id, alt) {
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${prefix}chip-${id}-dark.svg"><img src="${prefix}chip-${id}-light.svg" alt="${esc(alt)}" height="32"></picture>`;
}

const readme = `<!-- Generated by scripts/render.mjs from data/config.json. Your previous README is backed up in README.backup.md. -->

<p>
  ${pic("hero", `${config.name} · ${config.user} — ${config.tagline.join(" ")}`)}
</p>

<p>
  ${pic("label-featured", "01 FEATURED & WINS")}
  <a href="${FEATURED_ITEM.url}">${pic(`work-${FEATURED_ITEM.id}`, FEATURED_ITEM.title)}</a>
  ${FEATURED_ROWS.map((r) => `<a href="${r.url}">${pic(`work-${r.id}`, r.title)}</a>`).join("\n  ")}
</p>

<p>
  ${pic("label-more", "02 MORE WORK")}
  ${MORE_ROWS.map((r) => `<a href="${r.url}">${pic(`work-${r.id}`, r.title)}</a>`).join("\n  ")}
</p>

<p>
  ${pic("label-stack", "03 STACK & PROFILES")}
</p>

<p>
  <strong>Core:</strong> <code>Python</code> · <code>JavaScript</code> · <code>TypeScript</code> · <code>React</code> · <code>HTML/CSS</code> · <code>DSA</code> · <code>OOP</code><br/>
  <strong>Tools:</strong> <code>Git</code> · <code>GitHub Actions</code> · <code>Linux</code> · <code>Firebase</code> · <code>PowerShell</code> · <code>Network Scanning</code> · <code>Gemini API</code>
</p>

<p>
  ${CHIPS.map((c) => `<a href="${c.url}">${chipPic(c.id, c.label)}</a>`).join(" ")}
</p>

<p>
  ${pic("label-year", "04 THE PAST YEAR")}
  ${pic("year", `${fmtNum(stats.contributions?.total || 0)} contributions in the past year`)}
</p>

<p>
  ${pic("footer", `${config.footer} · ${new Date().getFullYear()}`)}
</p>
`;

fs.writeFileSync(README_PATH, readme, "utf8");
console.log(`Rendered SVGs to assets/ and updated README.md (prefix: ${prefix})`);
