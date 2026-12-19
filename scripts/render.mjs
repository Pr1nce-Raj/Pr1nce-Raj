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

// Deterministic organic topographic contour ring
function topoRing(cx, cy, rx, ry, level, totalLevels) {
  const samples = 44;
  const pts = [];
  const t = level / totalLevels;
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const warp =
      1 +
      0.13 * Math.sin(a * 2 + 0.6 + t * 0.9) +
      0.08 * Math.cos(a * 3 - 0.9 + t * 1.4) +
      0.05 * Math.sin(a * 4 + 2.1 - t * 0.7) +
      0.03 * Math.cos(a * 5 + 0.3);
    const x = cx + Math.cos(a) * rx * warp;
    const y = cy + Math.sin(a) * ry * warp;
    pts.push([x, y]);
  }
  return closedSpline(pts);
}

// Secondary ridge sub-peak for natural terrain character
function subPeakRings(cx, cy, baseRx, baseRy, count, t, zBase, zStep, midLift) {
  const paths = [];
  for (let i = count; i >= 1; i--) {
    const s = i / count;
    const isIdx = i === count;
    const delay = (i * 0.25).toFixed(2);
    const z = (zBase - (count - i) * zStep).toFixed(1);
    paths.push(
      `<g class="lift" style="--z:${z}px;--ml:${midLift}px"><g class="tilt"><g class="spin"><path class="rip" d="${topoRing(cx, cy, baseRx * s, baseRy * s, i + 4, 14)}" fill="${t.bg}" stroke="${isIdx ? t.topoIdx : t.topo}" stroke-width="${isIdx ? "1.05" : "0.75"}" vector-effect="non-scaling-stroke" style="--base:${isIdx ? t.topoIdx : t.topo};animation-delay:${delay}s"/></g></g></g>`
    );
  }
  return paths.join("");
}

function buildTopoMap(mapX, mapY, mapW, mapH, t, isNarrow = false) {
  const cx = mapX + mapW * 0.50;
  const cy = mapY + mapH * 0.48;
  const maxRx = mapW * 0.44;
  const maxRy = mapH * 0.42;
  const levels = isNarrow ? 9 : 12;
  const totalLift = isNarrow ? 42 : 66;
  const midLift = (totalLift * 0.48).toFixed(1);

  let rings = "";
  // Two faint outer orbital dashed ellipses (tilt & spin at base elevation)
  rings += `<g class="lift" style="--z:0px;--ml:${midLift}px"><g class="tilt"><g class="spin"><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(maxRx * 1.12).toFixed(1)}" ry="${(maxRy * 1.08).toFixed(1)}" fill="none" stroke="${t.river}" stroke-width="0.9" stroke-dasharray="4 8" vector-effect="non-scaling-stroke" opacity="0.38" class="flow"/></g></g></g>`;
  rings += `<g class="lift" style="--z:0px;--ml:${midLift}px"><g class="tilt"><g class="spin"><ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${(maxRx * 1.24).toFixed(1)}" ry="${(maxRy * 1.19).toFixed(1)}" fill="none" stroke="${t.river}" stroke-width="0.8" stroke-dasharray="3 9" vector-effect="non-scaling-stroke" opacity="0.24" class="flow-rev"/></g></g></g>`;

  // Main concentric contour rings (each lifts to its own elevation and spins 360° in 3D side view!)
  for (let i = levels; i >= 1; i--) {
    const s = Math.pow(i / levels, 0.92);
    const shiftX = (1 - s) * (mapW * 0.03);
    const shiftY = (1 - s) * (-mapH * 0.04);
    const isIdx = i % 4 === 0 || i === 1;
    const base = isIdx ? t.topoIdx : t.topo;
    const sw = isIdx ? "1.15" : "0.75";
    const delay = ((levels - i) * 0.22).toFixed(2);
    const z = (-((levels - i) / Math.max(1, levels - 1)) * totalLift).toFixed(1);
    rings += `<g class="lift" style="--z:${z}px;--ml:${midLift}px"><g class="tilt"><g class="spin"><path class="rip" d="${topoRing(cx + shiftX, cy + shiftY, maxRx * s, maxRy * s, i, levels)}" fill="${t.bg}" stroke="${base}" stroke-width="${sw}" vector-effect="non-scaling-stroke" style="--base:${base};animation-delay:${delay}s"/></g></g></g>`;
  }

  // Secondary terrain ridge (lower left) lifted gently off the base
  rings += subPeakRings(mapX + mapW * 0.28, mapY + mapH * 0.70, mapW * 0.14, mapH * 0.13, 3, t, -6, isNarrow ? 5 : 7, midLift);

  // Subtle flowing river/signal paths
  const river1 = `M${(cx + 8).toFixed(1)} ${(cy - 4).toFixed(1)}Q${(cx + 26).toFixed(1)} ${(cy + 28).toFixed(1)} ${(cx + 34).toFixed(1)} ${(cy + 58).toFixed(1)}T${(cx + 42).toFixed(1)} ${(mapY + mapH - 6).toFixed(1)}`;
  const river2 = `M${(cx - 12).toFixed(1)} ${(cy + 6).toFixed(1)}Q${(cx - 32).toFixed(1)} ${(cy + 36).toFixed(1)} ${(cx - 26).toFixed(1)} ${(cy + 66).toFixed(1)}T${(cx - 18).toFixed(1)} ${(mapY + mapH - 6).toFixed(1)}`;
  const rivers = `
    <path d="${river1}" fill="none" stroke="${t.river}" stroke-width="1.15" opacity="0.32"/>
    <path d="${river1}" fill="none" stroke="${t.river}" stroke-width="1.25" stroke-dasharray="4 8" opacity="0.72" class="flow"/>
    <path d="${river2}" fill="none" stroke="${t.river}" stroke-width="1.1" opacity="0.28"/>
    <path d="${river2}" fill="none" stroke="${t.river}" stroke-width="1.2" stroke-dasharray="4 8" opacity="0.65" class="flow"/>
  `;

  // Radar scan sweep clipped to map box
  const scanId = isNarrow ? "scanClipN" : "scanClip";
  const scanGradId = isNarrow ? "scanGradN" : "scanGrad";
  const scanSweep = `
    <g class="scan" style="--scan:${mapW + 70}px">
      <rect x="${mapX - 60}" y="${mapY}" width="60" height="${mapH}" fill="url(#${scanGradId})"/>
      <line x1="${mapX}" y1="${mapY}" x2="${mapX}" y2="${mapY + mapH}" stroke="${t.accent}" stroke-width="1.1" opacity="0.6"/>
    </g>
  `;

  // Corner reticle brackets + edge ticks + North arrow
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
    <g fill="none" stroke="${t.faint}" stroke-width="1" opacity="0.75">
      <path d="M${mapX} ${mapY + 9}V${mapY}H${mapX + 9}M${mapX + mapW - 9} ${mapY}H${mapX + mapW}V${mapY + 9}M${mapX + mapW} ${mapY + mapH - 9}V${mapY + mapH}H${mapX + mapW - 9}M${mapX + 9} ${mapY + mapH}H${mapX}V${mapY + mapH - 9}"/>
      <path d="${ticks.join("")}" opacity="0.65"/>
      <path d="M${nx} ${ny + 13}V${ny}m-3 4 3-4 3 4" stroke="${t.accent}" opacity="0.85"/>
    </g>
    <text x="${nx}" y="${ny + 24}" text-anchor="middle" font-family="${FONT_MONO}" font-size="8" font-weight="600" fill="${t.faint}" letter-spacing="0.5">N</text>
  `;

  // Peak markers for flagship repos
  let markers = "";
  const peaks = config.peaks || [];
  peaks.forEach((p, idx) => {
    const repoInfo = stats.repos?.[p.repo] || {};
    const stars = repoInfo.stars ?? 0;
    const px = mapX + p.x * mapW;
    const py = mapY + p.y * mapH;
    const label = esc(p.label || p.repo.split("/")[1] || p.repo);
    const delay = (0.5 + idx * 0.25).toFixed(2);
    const fontSize = isNarrow ? 7.8 : 8.5;
    const isPrimary = Boolean(p.primary);
    const triFill = isPrimary ? t.accent : t.muted;
    const triSize = isPrimary ? 4.4 : 3.4;

    // Position label left if too close to right edge
    const placeLeft = p.x > 0.64;
    const lx = placeLeft ? px - 9 : px + 9;
    const anchor = placeLeft ? "end" : "start";
    const starText = `★ ${stars}`;
    const bgW = (label.length + starText.length + 2) * (fontSize * 0.62) + 8;
    const bgX = placeLeft ? lx - bgW + 3 : lx - 3;

    markers += `<g class="in" style="animation-delay:${delay}s">`;
    if (isPrimary) {
      markers += `<circle class="ping" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="15" fill="none" stroke="${t.accent}" stroke-width="1"/>`;
    }
    markers += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${triSize + 2.8}" fill="${t.bg}" opacity="0.88"/>`;
    markers += `<path d="M${px.toFixed(1)} ${(py - triSize).toFixed(1)}L${(px + triSize).toFixed(1)} ${(py + triSize * 0.85).toFixed(1)}H${(px - triSize).toFixed(1)}Z" fill="${triFill}"/>`;
    markers += `<rect x="${bgX.toFixed(1)}" y="${(py - 8.5).toFixed(1)}" width="${bgW.toFixed(1)}" height="14" rx="2" fill="${t.bg}" opacity="0.82"/>`;
    markers += `<text x="${lx.toFixed(1)}" y="${(py + 1.5).toFixed(1)}" text-anchor="${anchor}" font-family="${FONT_MONO}" font-size="${fontSize}" font-weight="${isPrimary ? "700" : "500"}" letter-spacing="0.4" fill="${isPrimary ? t.ink : t.muted}">${label} <tspan fill="${t.gold}" font-weight="600">${esc(starText)}</tspan></text>`;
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
  const H = narrow ? 355 : 244;

  const stars = fmtNum(stats.totalStars);
  const repos = fmtNum(stats.publicRepos);
  const contribs = fmtNum(stats.contributions?.total || 0);

  const topo = narrow
    ? buildTopoMap(12, 188, 396, 155, t, true)
    : buildTopoMap(448, 12, 440, 220, t, false);

  const nameX = narrow ? 18 : 16;
  const nameY = narrow ? 56 : 78;
  const nameSize = narrow ? 40 : 48;
  const handleText = config.user;
  const handleX = narrow ? 18 : 18;
  const handleY = narrow ? 82 : 106;
  const handleSize = narrow ? 13 : 14;
  const tagY = narrow ? 112 : 140;
  const statY = narrow ? 162 : 210;
  const statGap = narrow ? 78 : 108;

  const metrics = [
    { val: stars, lbl: config.stats.stars, color: t.gold },
    { val: repos, lbl: config.stats.repos, color: t.ink },
    { val: contribs, lbl: config.stats.contributions, color: t.ink },
  ];

  let metricsSvg = "";
  let mx = nameX;
  metrics.forEach((m, i) => {
    const delay = (0.35 + i * 0.14).toFixed(2);
    const valW = m.val.length * 12;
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
  @keyframes flowRev{to{stroke-dashoffset:48}}
  .flow-rev{animation:flowRev 4.4s linear infinite}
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
  const H = narrow ? 156 : 150;
  const repoInfo = stats.repos?.[item.repo] || {};
  const stars = item.starsOverride ?? repoInfo.stars ?? 0;
  const forks = item.forksOverride ?? repoInfo.forks ?? 0;
  const lang = item.lang || repoInfo.language || "";
  const metaParts = [];
  if (stars > 0) metaParts.push({ text: `★ ${stars}`, color: t.gold });
  if (forks > 0) metaParts.push({ text: `⑂ ${forks}`, color: t.muted });
  if (lang) metaParts.push({ text: lang, color: t.muted });
  if (item.badge) metaParts.push({ text: item.badge, color: t.accent });

  // Mini wireframe window preview (Nwflower Reims-Go style, amber themed)
  const winW = 216;
  const winH = 104;
  const winX = W - winW - 6;
  const winY = 20;
  const miniPreview = narrow
    ? ""
    : `
      <g>
        <rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="4" fill="${t.bg}" stroke="${t.hair}" stroke-width="1"/>
        <line x1="${winX}" y1="${winY + 18}" x2="${winX + winW}" y2="${winY + 18}" stroke="${t.hair}" stroke-width="1"/>
        <circle cx="${winX + 12}" cy="${winY + 9}" r="2.2" fill="${t.accent}" opacity="0.9"/>
        <circle cx="${winX + 21}" cy="${winY + 9}" r="2.2" fill="${t.faint}" opacity="0.5"/>
        <circle cx="${winX + 30}" cy="${winY + 9}" r="2.2" fill="${t.faint}" opacity="0.5"/>
        <rect x="${winX + 14}" y="${winY + 30}" width="${winW - 28}" height="62" rx="2" fill="none" stroke="${t.accent}" stroke-width="0.9" opacity="0.55"/>
        <path d="${topoRing(winX + winW * 0.52, winY + 62, 54, 22, 2, 4)}" fill="none" stroke="${t.topoIdx}" stroke-width="0.9"/>
        <path d="${topoRing(winX + winW * 0.52, winY + 62, 36, 14, 3, 4)}" fill="none" stroke="${t.accent}" stroke-width="0.8" opacity="0.55"/>
        <path d="${topoRing(winX + winW * 0.52, winY + 62, 18, 7, 4, 4)}" fill="none" stroke="${t.accentBright}" stroke-width="0.8" opacity="0.75"/>
        <path d="M${winX + winW - 44} ${winY + 64}l2 12 4-4 5 5 2-2-5-5 5-2z" fill="${t.bg}" stroke="${t.ink}" stroke-width="0.9" stroke-linejoin="round"/>
      </g>
    `;

  let metaSvg = "";
  let mx = 4;
  metaParts.forEach((p) => {
    metaSvg += `<text x="${mx}" y="${H - 22}" font-family="${FONT_MONO}" font-size="11" font-weight="${p.color === t.gold || p.color === t.accent ? "600" : "400"}" fill="${p.color}">${esc(p.text)}</text>`;
    mx += p.text.length * 6.9 + 18;
  });

  const desc1 = item.desc[0] || "";
  const desc2 = item.desc[1] || "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(item.title)}">
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<text x="4" y="24" font-family="${FONT_MONO}" font-size="10.5" font-weight="600" fill="${t.accent}" letter-spacing="1.4">${esc(item.kicker)}</text>
<text x="4" y="62" font-family="${FONT_SANS}" font-size="${narrow ? 28 : 34}" font-weight="700" fill="${t.ink}" letter-spacing="-0.8">${esc(item.title)}</text>
<text x="4" y="88" font-family="${FONT_SANS}" font-size="${narrow ? 12.5 : 13.5}" fill="${t.muted}">${esc(desc1)}</text>
${desc2 ? `<text x="4" y="106" font-family="${FONT_SANS}" font-size="${narrow ? 12.5 : 13.5}" fill="${t.muted}">${esc(desc2)}</text>` : ""}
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
  const H = narrow ? 78 : 66;
  const repoInfo = stats.repos?.[item.repo] || {};
  const stars = item.starsOverride ?? repoInfo.stars ?? 0;
  const lang = item.lang || repoInfo.language || "";
  const titleW = item.title.length * (narrow ? 9.2 : 10.6);

  const rightTop = stars > 0 ? `★ ${stars}` : item.badge || "";
  const rightTopColor = stars > 0 ? t.gold : t.accent;
  const rightBot = lang || "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(item.title)} — ${esc(item.desc)}">
<rect width="${W}" height="${H}" fill="${t.bg}"/>
<text x="4" y="25" font-family="${FONT_SANS}" font-size="${narrow ? 15.5 : 18}" font-weight="600" fill="${t.ink}" letter-spacing="-0.3">${esc(item.title)}</text>
<text x="${(4 + titleW + 10).toFixed(1)}" y="24" font-family="${FONT_MONO}" font-size="${narrow ? 8.5 : 9.5}" font-weight="600" fill="${t.accent}" letter-spacing="1.1">${esc(item.kicker)}</text>
<text x="4" y="${narrow ? 47 : 48}" font-family="${FONT_SANS}" font-size="${narrow ? 11.5 : 13}" fill="${t.muted}">${esc(item.desc)}</text>
${rightTop ? `<text x="${W - 4}" y="24" text-anchor="end" font-family="${FONT_MONO}" font-size="11" font-weight="600" fill="${rightTopColor}">${esc(rightTop)}</text>` : ""}
${rightBot ? `<text x="${W - 4}" y="${narrow ? 47 : 48}" text-anchor="end" font-family="${FONT_MONO}" font-size="10.5" fill="${t.faint}">${esc(rightBot)}</text>` : ""}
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
  <strong>Tools:</strong> <code>Git</code> · <code>GitHub Actions</code> · <code>Linux</code> · <code>Firebase</code> · <code>PowerShell</code> · <code>Wi-Fi/BT Scanning</code> · <code>Gemini API</code>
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
