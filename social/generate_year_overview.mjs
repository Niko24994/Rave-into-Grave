/**
 * Rave into Grave — Jahresübersicht (Instagram-Karussell + Teaser-Reel)
 *
 * Usage:
 *   node social/generate_year_overview.mjs [JAHR]          (Default: nächstes/aktuelles Jahr laut Daten)
 *
 * Erzeugt in social/output/<JAHR>_jahresuebersicht/:
 *   - slide_01.png … slide_NN.png   Karussell, 1080×1350 (4:5), max. 20 Slides
 *   - <JAHR>_teaser_reel.mp4        15 s, 1080×1920, stumm (Audio in der Instagram-App ergänzen)
 *
 * Inhalt: Cover, Monats-Statistik, Terminlisten (chronologisch), Deutschlandkarte,
 * Orte mit mehreren Festivals, Schluss-Slide. Überall der Hinweis, dass es nur die
 * BISHER ANGEKÜNDIGTEN Termine sind. Vor dem Posten am besten kurz vorher neu
 * generieren, damit neu eingetragene Festivals enthalten sind.
 */

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WORK_DIR = path.join(__dirname, '.work');
const W = 1080;
const H_SLIDE = 1350;
const H_REEL = 1920;
const ROWS_PER_SLIDE = 10;
const MAX_SLIDES = 20;

// ─── Tools ───
function findChrome() {
  for (const p of ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Chrome nicht gefunden.');
}
function findFfmpeg() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(base)) {
    const pkg = fs.readdirSync(base).find(d => d.startsWith('Gyan.FFmpeg_'));
    if (pkg) {
      const bin = fs.readdirSync(path.join(base, pkg)).find(d => d.startsWith('ffmpeg-'));
      if (bin) return path.join(base, pkg, bin, 'bin', 'ffmpeg.exe');
    }
  }
  throw new Error('ffmpeg nicht gefunden.');
}

// ─── Daten ───
function loadFestivals(year) {
  const src = fs.readFileSync(path.join(ROOT, 'data', 'festivals.js'), 'utf-8');
  const all = JSON.parse(src.match(/const festivals = (\[[\s\S]*?\]);/)[1]);
  return all.filter(f => f.date.startsWith(String(year))).sort((a, b) => a.date.localeCompare(b.date));
}

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTH_ABBR = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const monthOf = f => parseInt(f.date.slice(5, 7), 10) - 1;
const shortName = (f, year) => (f.reelName || f.name).replace(new RegExp(`\\s*${year}$`), '');

// Kürzere Ortsangaben, wo die Originalangabe in der Zeile nicht passt
const LOC_SHORT = {
  'Geestland-Eventgelände am Schwimmbad, Kropp (Schleswig-Holstein)': 'Geestland-Eventgelände, Kropp (SH)',
  'Rappbodetalsperre, Wendefurth (Harz, Sachsen-Anhalt)': 'Rappbodetalsperre, Wendefurth (Harz)',
  'Bleilochtalsperre, Saalburg-Ebersdorf (Thüringen)': 'Bleilochtalsperre, Saalburg-Ebersdorf',
  'Willy-Brandt-Zeltlagerplatz, Thalmässing bei Nürnberg': 'Zeltlagerplatz, Thalmässing b. Nürnberg',
};
const shortLoc = f => LOC_SHORT[f.location] || f.location;

function shortDate(f, year) {
  let d = f.dateDisplay.replace(new RegExp(`\\s*${year}$`), '').replace(/\s*–\s*/, '–');
  const found = MONTHS.filter(m => d.includes(m));
  if (found.length >= 2) found.forEach(m => { d = d.replace(m, MONTH_ABBR[MONTHS.indexOf(m)]); });
  return d;
}

const HS_NAME = { 'TECHNO FREITAG – ARENA EDITION 2027': 'TECHNO FREITAG – ARENA', 'SPIRIT OF GOA 2027 – THE LAST DANCE': 'SPIRIT OF GOA – LAST DANCE' };
function shortDateAbbr(f, year) {
  let d = shortDate(f, year);
  MONTHS.forEach((m, i) => { d = d.replace(m, MONTH_ABBR[i]); });
  return d;
}

// ─── Statistik ───
function computeStats(fests) {
  const perMonth = Array(12).fill(0);
  fests.forEach(f => perMonth[monthOf(f)]++);
  const maxMonth = perMonth.indexOf(Math.max(...perMonth));

  const byDay = {};
  fests.forEach(f => { (byDay[f.date] = byDay[f.date] || []).push(f); });
  const [busyDate, busyList] = Object.entries(byDay).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0];
  const bd = new Date(busyDate + 'T12:00:00');

  const genreCount = {};
  fests.forEach(f => f.genre.forEach(g => { genreCount[g] = (genreCount[g] || 0) + 1; }));
  const genres = ['Techno', 'Hard Techno', 'Trance', 'Psytrance', 'House', 'Schranz', 'Hardstyle', 'Hardcore']
    .filter(g => genreCount[g]).map(g => [g, genreCount[g]]).sort((a, b) => b[1] - a[1]).slice(0, 4);

  const multiDay = fests.filter(f => f.endDate && f.endDate !== f.date).length;
  const first = new Date(fests[0].date + 'T12:00:00');
  const last = new Date(fests[fests.length - 1].date + 'T12:00:00');
  const fmt = d => `${d.getDate()}. ${MONTHS[d.getMonth()]}`;

  return {
    total: fests.length, perMonth, maxMonth, genres, multiDay,
    busy: { label: `${WEEKDAYS[bd.getDay()]}, ${bd.getDate()}. ${MONTHS[bd.getMonth()]}`, count: busyList.length },
    span: `${fmt(first)} bis ${fmt(last)}`,
  };
}

// ─── Orte mit mehreren Festivals ───
const CITIES = [
  ['Hamburg', 53.55, 9.99], ['Berlin', 52.52, 13.40], ['München', 48.14, 11.58], ['Köln', 50.94, 6.96],
  ['Frankfurt', 50.11, 8.68], ['Mannheim', 49.49, 8.47], ['Karlsruhe', 49.01, 8.40], ['Ruhrgebiet', 51.45, 7.20],
  ['Leipzig', 51.34, 12.37], ['Hannover', 52.37, 9.74], ['Gießen', 50.58, 8.67], ['Ferropolis', 51.76, 12.45],
  ['Weeze', 51.60, 6.20], ['Pforzheim', 48.89, 8.70], ['Kiel', 54.32, 10.14], ['Dresden', 51.05, 13.74],
  ['Nürnberg', 49.45, 11.08], ['Freiburg', 47.99, 7.85], ['Stuttgart', 48.78, 9.18], ['Potsdam', 52.40, 13.06],
  ['Saarland', 49.30, 7.00], ['Niedergörsdorf', 51.98, 13.17], ['Stendal', 52.60, 11.86], ['Halle', 51.48, 11.97],
  ['Münster', 51.96, 7.63], ['Kassel', 51.31, 9.49], ['Düsseldorf', 51.23, 6.78], ['Rostock', 54.09, 12.10],
];
const km = (a, b) => {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
function hotspots(fests) {
  // Single-Linkage-Clustering mit 18 km Radius
  const parent = fests.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < fests.length; i++) {
    for (let j = i + 1; j < fests.length; j++) {
      if (km(fests[i], fests[j]) <= 18) parent[find(i)] = find(j);
    }
  }
  const groups = {};
  fests.forEach((f, i) => { (groups[find(i)] = groups[find(i)] || []).push(f); });
  const byLabel = {};
  Object.values(groups).filter(g => g.length >= 2).forEach(g => {
    const c = { lat: g.reduce((s, f) => s + f.lat, 0) / g.length, lng: g.reduce((s, f) => s + f.lng, 0) / g.length };
    const near = CITIES.map(([n, lat, lng]) => ({ n, d: km(c, { lat, lng }) })).sort((a, b) => a.d - b.d)[0];
    const label = near.d <= 45 ? near.n : (g[0].location.split(',').pop().replace(/\(.*\)/, '').trim());
    (byLabel[label] = byLabel[label] || []).push(...g);
  });
  return Object.entries(byLabel)
    .map(([label, list]) => ({ label, list: list.sort((a, b) => a.date.localeCompare(b.date)) }))
    .sort((a, b) => b.list.length - a.list.length || a.label.localeCompare(b.label));
}

// ─── Deutschlandkarte (stilisierter Umriss + Festival-Punkte) ───
const GERMANY = [
  [54.90, 8.63], [54.80, 9.45], [54.45, 10.20], [54.45, 11.10], [53.95, 10.85], [53.90, 11.45], [54.20, 12.10],
  [54.45, 12.60], [54.65, 13.40], [53.93, 14.25], [53.50, 14.20], [52.90, 14.45], [52.35, 14.60], [51.80, 14.70],
  [51.45, 14.95], [51.05, 14.85], [50.85, 14.30], [50.40, 12.10], [50.25, 12.10], [49.90, 12.70], [49.00, 13.80],
  [48.55, 13.80], [48.30, 13.00], [47.55, 13.00], [47.55, 12.20], [47.30, 10.40], [47.55, 9.70], [47.60, 8.50],
  [47.55, 7.60], [48.00, 7.55], [48.58, 7.80], [49.02, 8.20], [49.10, 7.00], [49.15, 6.55], [49.45, 6.37], [49.80, 6.35], [50.15, 6.20],
  [50.40, 6.30], [50.80, 6.05], [51.00, 5.90], [51.50, 5.98], [51.85, 6.05], [52.20, 7.00], [52.60, 7.10],
  [53.20, 7.20], [53.35, 7.20], [53.55, 8.10], [53.90, 8.70], [54.20, 8.85], [54.50, 8.70],
];
const MAP_CITIES = [['Hamburg', 53.55, 9.99, 'l'], ['Berlin', 52.52, 13.40, 'r'], ['Köln', 50.94, 6.96, 'r'], ['Frankfurt', 50.11, 8.68, 'r'], ['München', 48.14, 11.58, 'r']];
const SEASONS = [
  { name: 'Jan–Mär', color: '#4fc3ff', test: m => m <= 2 },
  { name: 'Apr–Jun', color: '#ffd23f', test: m => m >= 3 && m <= 5 },
  { name: 'Jul–Aug', color: '#ff2d00', test: m => m === 6 || m === 7 },
  { name: 'Sep–Dez', color: '#b87bff', test: m => m >= 8 },
];

function mapSvg(fests, mapH, opts = {}) {
  const latMin = 47.1, latMax = 55.15, lngMin = 5.6, lngMax = 15.2;
  const k = Math.cos(51 * Math.PI / 180);
  const mapW = Math.round(mapH * ((lngMax - lngMin) * k) / (latMax - latMin));
  const px = lng => ((lng - lngMin) / (lngMax - lngMin)) * mapW;
  const py = lat => ((latMax - lat) / (latMax - latMin)) * mapH;
  const outline = GERMANY.map(([la, lo]) => `${px(lo).toFixed(1)},${py(la).toFixed(1)}`).join(' ');
  const r = Math.round(mapH / 100);
  const shown = opts.upTo == null ? fests : fests.filter(f => monthOf(f) <= opts.upTo);
  const dot = (f, hl) => {
    const s = SEASONS.find(s => s.test(monthOf(f)));
    const x = px(f.lng).toFixed(1), y = py(f.lat).toFixed(1);
    if (!hl) return `<circle cx="${x}" cy="${y}" r="${r}" fill="${s.color}" fill-opacity="0.82" stroke="#0a0606" stroke-width="1.6"/>`;
    return `<circle cx="${x}" cy="${y}" r="${(r * 3.2).toFixed(1)}" fill="${s.color}" fill-opacity="0.25"/>`
      + `<circle cx="${x}" cy="${y}" r="${(r * 1.7).toFixed(1)}" fill="${s.color}" stroke="#fff" stroke-width="3"/>`;
  };
  const dots = shown.filter(f => monthOf(f) !== opts.hl).map(f => dot(f, false)).join('')
    + shown.filter(f => monthOf(f) === opts.hl).map(f => dot(f, true)).join('');
  const labels = MAP_CITIES.map(([n, la, lo, side]) => {
    const left = side === 'l';
    return `<text x="${(px(lo) + (left ? -(r + 12) : r + 12)).toFixed(1)}" y="${(py(la) + 7).toFixed(1)}" text-anchor="${left ? 'end' : 'start'}" font-family="'Share Tech Mono',monospace" font-size="${Math.round(mapH / 34)}" fill="#cfcfcf" stroke="#0a0606" stroke-width="5" paint-order="stroke">${n}</text>`;
  }).join('');
  return `<svg width="${mapW}" height="${mapH}" viewBox="0 0 ${mapW} ${mapH}" xmlns="http://www.w3.org/2000/svg">
    <polygon points="${outline}" fill="rgba(255,255,255,0.05)" stroke="#ff2d00" stroke-opacity="0.55" stroke-width="2.5" stroke-linejoin="round"/>
    ${labels}${dots}</svg>`;
}

// ─── Fonts, Logo ───
const FONTS_DIR = path.join(__dirname, 'fonts');
const b64 = f => fs.readFileSync(path.join(FONTS_DIR, f)).toString('base64');
const FONT_CSS = `
  @font-face { font-family:'Rajdhani'; font-weight:600; font-display:block; src:url(data:font/woff2;base64,${b64('rajdhani-600.woff2')}) format('woff2'); }
  @font-face { font-family:'Rajdhani'; font-weight:700; font-display:block; src:url(data:font/woff2;base64,${b64('rajdhani-700.woff2')}) format('woff2'); }
  @font-face { font-family:'Rajdhani'; font-weight:800; font-display:block; src:url(data:font/woff2;base64,${b64('rajdhani-700.woff2')}) format('woff2'); }
  @font-face { font-family:'Share Tech Mono'; font-weight:400; font-display:block; src:url(data:font/woff2;base64,${b64('sharetechmono-400.woff2')}) format('woff2'); }
  @font-face { font-family:'Archivo Black'; font-weight:400; font-display:block; src:url(data:font/woff2;base64,${b64('archivo-black.woff2')}) format('woff2'); }`;

const logoSvg = (width) => `<svg class="wordmark-logo" style="width:${width}px" viewBox="0 0 400 260" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Rave into Grave">
  <text x="202" y="112" text-anchor="middle" font-family="'Archivo Black',Impact,Arial,sans-serif" font-size="78" font-weight="900" letter-spacing="12" fill="#ff2200" opacity="0.18">RAVE</text>
  <rect x="74" y="36" width="3" height="188" fill="#ff2200" opacity="0.9"/><rect x="79" y="36" width="1" height="188" fill="#ff2200" opacity="0.4"/>
  <rect x="320" y="36" width="3" height="188" fill="#ff2200" opacity="0.9"/><rect x="325" y="36" width="1" height="188" fill="#ff2200" opacity="0.4"/>
  <text x="200" y="114" text-anchor="middle" font-family="'Archivo Black',Impact,Arial,sans-serif" font-size="78" font-weight="900" letter-spacing="12" fill="#ffffff">RAVE</text>
  <text x="200" y="142" text-anchor="middle" font-family="'Arial Narrow',Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="12" fill="#ff5c33">I N T O</text>
  <text x="198" y="208" text-anchor="middle" font-family="'Archivo Black',Impact,Arial,sans-serif" font-size="78" font-weight="900" letter-spacing="8" fill="#ffffff" opacity="0.15">GRAVE</text>
  <text x="200" y="210" text-anchor="middle" font-family="'Archivo Black',Impact,Arial,sans-serif" font-size="78" font-weight="900" letter-spacing="8" fill="#ffffff">GRAVE</text></svg>`;

// ─── Seitenrahmen ───
// mode 'slide': Hintergrundbild + Overlay, kleine Fußzeile mit Seitenzahl
// mode 'reel' : transparent (Overlay über bg.mp4), große Fußzeile
function frame({ mode, h, title, subtitle, body, bgUrl, pageLabel, logoW: logoOverride }) {
  const reel = mode === 'reel';
  const logoW = logoOverride || (reel ? 330 : 190);
  const titleSize = reel ? 76 : 56;
  const headPad = reel ? 130 : 56;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    ${FONT_CSS}
    * { margin:0; padding:0; box-sizing:border-box; }
    html,body { width:${W}px; height:${h}px; overflow:hidden; font-family:'Rajdhani',sans-serif; background:${reel ? 'transparent' : '#0a0606'}; }
    ${reel ? '' : `body { background:#0a0606 url('${bgUrl}') center/cover no-repeat; }`}
    .overlay { position:absolute; inset:0; background:rgba(6,4,4,0.82); z-index:0; }
    .wrap { position:relative; z-index:1; height:100%; display:flex; flex-direction:column; }
    .header { flex-shrink:0; padding:${headPad}px 60px ${reel ? 24 : 14}px; text-align:center; }
    .wordmark-logo { display:block; margin:0 auto ${reel ? 24 : 6}px; filter:drop-shadow(0 0 16px rgba(255,34,0,0.45)); }
    .title { font-weight:800; font-size:${titleSize}px; color:#fff; text-transform:uppercase; line-height:1.05; text-shadow:0 0 20px rgba(255,45,0,0.4); }
    .title .accent { color:#ff9900; }
    .subtitle { margin-top:${reel ? 14 : 8}px; font-family:'Share Tech Mono',monospace; font-size:${reel ? 32 : 24}px; letter-spacing:${reel ? 3 : 2}px; color:#ff9900; white-space:nowrap; }
    .body { flex:1; min-height:0; display:flex; flex-direction:column; justify-content:center; padding:0 ${reel ? 70 : 60}px; }
    .footer { flex-shrink:0; text-align:center; font-family:'Share Tech Mono',monospace; font-size:${reel ? 28 : 22}px; letter-spacing:2px; color:#ff2d00; padding-bottom:${reel ? 150 : 34}px; padding-top:10px; }
    .footer .pg { color:#777; margin-left:18px; }
    .note { font-family:'Share Tech Mono',monospace; color:#ffb347; border:2px solid #ff9900; border-radius:6px; background:rgba(255,153,0,0.08); text-align:center; line-height:1.35; padding:${reel ? '22px 28px' : '16px 22px'}; font-size:${reel ? 30 : 24}px; }
    ${EXTRA_CSS(reel)}
  </style></head><body>
    ${reel ? '<div class="overlay"></div>' : '<div class="overlay"></div>'}
    <div class="wrap">
      <div class="header">${logoSvg(logoW)}${title ? `<div class="title">${title}</div>` : ''}${subtitle ? `<div class="subtitle">${subtitle}</div>` : ''}</div>
      <div class="body">${body}</div>
      <div class="footer">mehr auf raveintograve.de${pageLabel ? `<span class="pg">${pageLabel}</span>` : ''}</div>
    </div>
    <script>
      document.fonts.ready.then(() => {
        document.querySelectorAll('.row-name,.row-loc,.hs-n').forEach(el => { if (el.scrollWidth > el.clientWidth + 1) el.setAttribute('data-trunc', el.textContent); });
      });
    </script>
  </body></html>`;
}

const EXTRA_CSS = reel => `
  .row { display:flex; align-items:center; gap:20px; border:2px solid #ff2d00; border-radius:6px; background:rgba(255,45,0,0.06); padding:8px 22px; }
  .row-date { font-family:'Share Tech Mono',monospace; font-size:24px; color:#ff9900; font-weight:700; white-space:nowrap; width:15ch; flex-shrink:0; }
  .row-main { flex:1; min-width:0; }
  .row-name { font-weight:700; font-size:31px; color:#fff; text-transform:uppercase; line-height:1.1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .row-loc { font-family:'Share Tech Mono',monospace; font-size:20px; color:#aaa; margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .big { font-family:'Archivo Black',Impact,sans-serif; color:#ff9900; line-height:1; text-shadow:0 0 30px rgba(255,153,0,0.35); }
  .center { text-align:center; }
  .chips { display:flex; flex-wrap:wrap; gap:12px; justify-content:center; }
  .chip { font-family:'Share Tech Mono',monospace; font-size:${reel ? 30 : 24}px; color:#fff; border:2px solid #ff2d00; border-radius:40px; padding:6px 20px; background:rgba(255,45,0,0.1); }
  .chip b { color:#ff9900; margin-left:8px; }
  .fact { font-family:'Share Tech Mono',monospace; color:#ccc; font-size:${reel ? 30 : 24}px; line-height:1.5; }
  .fact b { color:#ff9900; font-weight:400; }
  .legend { display:flex; gap:${reel ? 30 : 22}px; justify-content:center; font-family:'Share Tech Mono',monospace; font-size:${reel ? 28 : 22}px; color:#ccc; margin-top:${reel ? 26 : 14}px; }
  .legend i { display:inline-block; width:${reel ? 22 : 16}px; height:${reel ? 22 : 16}px; border-radius:50%; margin-right:8px; vertical-align:-2px; }
  .cal { display:grid; grid-template-columns:repeat(3, 1fr); gap:18px 18px; margin:0 auto; width:800px; }
  .cm { border:2px solid rgba(255,45,0,0.0); border-radius:8px; padding:6px 6px 8px; }
  .cm.cur { border-color:#ff9900; background:rgba(255,153,0,0.08); }
  .cm-h { display:flex; justify-content:space-between; align-items:baseline; font-family:'Archivo Black',Impact,sans-serif; font-size:24px; color:#fff; padding:0 4px 6px; }
  .cm-h b { font-family:'Share Tech Mono',monospace; font-weight:400; font-size:22px; color:#ff9900; }
  .cg { display:grid; grid-template-columns:repeat(7, 1fr); gap:3px; }
  .cd { display:block; aspect-ratio:1; border-radius:4px; }
  .cd.e { background:transparent; }
  .hs { border:2px solid #ff2d00; border-radius:6px; background:rgba(255,45,0,0.06); padding:10px 20px 12px; }
  .hs-h { display:flex; align-items:baseline; gap:14px; }
  .hs-city { font-weight:800; font-size:34px; color:#ff9900; text-transform:uppercase; }
  .hs-count { font-family:'Share Tech Mono',monospace; font-size:22px; color:#888; }
  .hs { min-width:0; }
  .hs-l { display:flex; gap:10px; align-items:baseline; line-height:1.45; }
  .hs-d { font-family:'Share Tech Mono',monospace; font-size:19px; color:#ff9900; width:120px; flex-shrink:0; white-space:nowrap; }
  .hs-n { font-weight:600; font-size:23px; color:#eee; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
  .hs-more { font-family:'Share Tech Mono',monospace; font-size:19px; color:#888; }
`;

// ─── Seiten-Inhalte ───
function coverBody(st, reel, year) {
  return `<div class="center">
    <div class="fact" style="letter-spacing:6px;color:#ff9900;font-size:${reel ? 34 : 26}px">DIE JAHRESÜBERSICHT</div>
    <div style="font-family:'Archivo Black',Impact,sans-serif;color:#fff;font-size:${reel ? 250 : 190}px;line-height:1;margin-top:${reel ? 10 : 4}px;text-shadow:0 0 30px rgba(255,45,0,0.35)">${year}</div>
    <div style="width:140px;height:4px;background:#ff2d00;margin:${reel ? 40 : 24}px auto ${reel ? 34 : 20}px"></div>
    <div class="big" style="font-size:${reel ? 200 : 150}px">${st.total}</div>
    <div style="font-weight:800;font-size:${reel ? 62 : 48}px;color:#fff;text-transform:uppercase;margin-top:${reel ? 8 : 4}px">Festivals angekündigt</div>
    <div class="fact" style="margin-top:${reel ? 28 : 18}px">Vom ${esc(st.span)}<br>in ganz Deutschland</div>
    <div class="note" style="margin-top:${reel ? 50 : 30}px">Nur die <b>bisher bekannten Termine</b> —<br>im Laufe des Jahres kommen laufend neue dazu.</div>
  </div>`;
}
function statsBody(st, year, reel) {
  const maxV = Math.max(...st.perMonth);
  const bw = reel ? 66 : 62, gap = reel ? 14 : 14, chartH = reel ? 520 : 400;
  const total = 12 * bw + 11 * gap;
  const bars = st.perMonth.map((v, i) => {
    const h = Math.max(4, Math.round((v / maxV) * chartH));
    const x = i * (bw + gap);
    const top = i === st.maxMonth;
    return `<rect x="${x}" y="${chartH - h + 50}" width="${bw}" height="${h}" fill="${top ? '#ff9900' : '#ff2d00'}" fill-opacity="${top ? 1 : 0.85}" rx="3"/>
      <text x="${x + bw / 2}" y="${chartH - h + 38}" text-anchor="middle" font-family="'Share Tech Mono',monospace" font-size="${reel ? 30 : 26}" fill="${top ? '#ff9900' : '#fff'}">${v}</text>
      <text x="${x + bw / 2}" y="${chartH + 90}" text-anchor="middle" font-family="'Share Tech Mono',monospace" font-size="${reel ? 24 : 21}" fill="#999">${MONTH_ABBR[i]}</text>`;
  }).join('');
  return `<div class="center">
    <svg width="${total}" height="${chartH + 110}" viewBox="0 0 ${total} ${chartH + 110}" xmlns="http://www.w3.org/2000/svg">${bars}</svg>
    <div class="fact" style="margin-top:${reel ? 40 : 24}px">
      Stärkster Monat: <b>${MONTHS[st.maxMonth]}</b> mit ${st.perMonth[st.maxMonth]} Festivals<br>
      Mehrtägige Festivals: <b>${st.multiDay}</b>
    </div>
    <div class="note" style="margin-top:${reel ? 40 : 22}px;font-size:${reel ? 26 : 21}px">Stand: bisher angekündigte Termine — es kommen laufend neue dazu.</div>
  </div>`;
}
function mapBody(fests, reel) {
  return `<div class="center">${mapSvg(fests, reel ? 1060 : 890)}
    <div class="legend">${SEASONS.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>
  </div>`;
}
function calendarBody(fests, year, upTo) {
  const counts = {};
  fests.forEach(f => {
    const a = new Date(f.date + 'T12:00:00Z'), b = new Date((f.endDate || f.date) + 'T12:00:00Z');
    for (const d = new Date(a); d <= b; d.setUTCDate(d.getUTCDate() + 1)) {
      const k = d.toISOString().slice(0, 10);
      counts[k] = (counts[k] || 0) + 1;
    }
  });
  const color = n => (n >= 4 ? '#ffd23f' : n === 3 ? '#ff9900' : n === 2 ? '#ff6a00' : n === 1 ? '#ff2d00' : null);
  const perMonth = Array(12).fill(0);
  fests.forEach(f => perMonth[monthOf(f)]++);
  const blocks = Array.from({ length: 12 }, (_, m) => {
    const first = new Date(Date.UTC(year, m, 1));
    const offset = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    const shown = upTo == null || m <= upTo;
    const cur = upTo != null && m === upTo;
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const day = i - offset + 1;
      if (day < 1 || day > days) { cells += '<i class="cd e"></i>'; continue; }
      const key = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      const c = shown ? color(counts[key] || 0) : null;
      const wk = i % 7 >= 5;
      cells += c ? `<i class="cd" style="background:${c};box-shadow:0 0 8px ${c}99"></i>` : `<i class="cd" style="background:rgba(255,255,255,${wk ? 0.10 : 0.05})"></i>`;
    }
    return `<div class="cm${cur ? ' cur' : ''}"><div class="cm-h"><span>${MONTH_ABBR[m].toUpperCase()}</span><b>${shown ? perMonth[m] : ''}</b></div><div class="cg">${cells}</div></div>`;
  }).join('');
  const lg = [['#ff2d00', '1'], ['#ff6a00', '2'], ['#ff9900', '3'], ['#ffd23f', '4+']];
  return `<div class="center">
    <div class="cal">${blocks}</div>
    <div class="legend" style="gap:18px;align-items:center">Festivals am selben Tag: ${lg.map(([c, t]) => `<span><i style="background:${c};border-radius:4px"></i>${t}</span>`).join('')}</div>
  </div>`;
}
function listBody(group, year) {
  const gap = Math.min(18, 8 + Math.max(0, ROWS_PER_SLIDE - group.length) * 3);
  return `<div style="display:flex;flex-direction:column;gap:${gap}px">${group.map(f => `
    <div class="row">
      <div class="row-date">${esc(shortDate(f, year))}</div>
      <div class="row-main"><div class="row-name">${esc(shortName(f, year))}</div><div class="row-loc">${esc(shortLoc(f))}</div></div>
    </div>`).join('')}</div>`;
}
function hotspotBody(spots, year) {
  return `<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px">${spots.map(s => {
    const lines = s.list.slice(0, 4).map(f => `<div class="hs-l"><span class="hs-d">${esc(shortDateAbbr(f, year))}</span><span class="hs-n">${esc(HS_NAME[f.name] || shortName(f, year))}</span></div>`).join('');
    const more = s.list.length > 4 ? `<div class="hs-more">+ ${s.list.length - 4} weitere</div>` : '';
    return `<div class="hs"><div class="hs-h"><div class="hs-city">${esc(s.label)}</div><div class="hs-count">${s.list.length} Festivals</div></div>${lines}${more}</div>`;
  }).join('')}</div>`;
}
function outroBody(st, reel) {
  return `<div class="center">
    <div style="font-weight:800;font-size:${reel ? 64 : 52}px;color:#fff;text-transform:uppercase;line-height:1.1">Alle ${st.total} Festivals<br>mit <span style="color:#ff9900">Infos, Anfahrt &amp; Tickets</span></div>
    <div class="big" style="font-size:${reel ? 70 : 56}px;margin-top:40px;color:#ff2d00;text-shadow:none">raveintograve.de</div>
    <div class="note" style="margin-top:44px">Diese Übersicht zeigt nur die bisher angekündigten Termine.<br>Neue Festivals tragen wir laufend nach —<br><b>folge uns, damit du nichts verpasst.</b></div>
    <div class="fact" style="margin-top:34px">Speichern &amp; teilen, wenn du 2027 planst.</div>
  </div>`;
}

// ─── Rendering ───
function render(chrome, html, outFile, h, check = false) {
  const htmlFile = path.join(WORK_DIR, 'year_page.html');
  fs.writeFileSync(htmlFile, html, 'utf-8');
  const url = `file:///${htmlFile.replace(/\\/g, '/')}`;
  if (check) {
    const dom = execFileSync(chrome, ['--headless', '--disable-gpu', '--virtual-time-budget=4000', '--dump-dom', `--window-size=${W},${h}`, url], { encoding: 'utf-8', timeout: 30000, maxBuffer: 1e8 });
    return [...dom.matchAll(/data-trunc="([^"]*)"/g)].map(m => m[1]);
  }
  execFileSync(chrome, ['--headless', '--disable-gpu', '--hide-scrollbars', `--screenshot=${outFile}`, `--window-size=${W},${h}`, '--default-background-color=00000000', '--virtual-time-budget=3000', url], { stdio: 'ignore', timeout: 30000 });
  return [];
}

async function main() {
  const year = parseInt(process.argv[2], 10) || new Date().getFullYear() + (new Date().getMonth() >= 11 ? 1 : 0);
  const fests = loadFestivals(year);
  if (!fests.length) { console.log(`Keine Festivals für ${year}.`); return; }
  const st = computeStats(fests);
  const spots = hotspots(fests).slice(0, 8);
  const chrome = findChrome(), ffmpeg = findFfmpeg();

  const outDir = path.join(__dirname, 'output', `${year}_jahresuebersicht`);
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });

  // Hintergrund-Standbild aus bg.mp4 (1080×1350)
  const bgPng = path.join(WORK_DIR, 'year_bg.png');
  execFileSync(ffmpeg, ['-y', '-ss', '2', '-i', path.join(ROOT, 'bg.mp4'), '-vframes', '1',
    '-vf', `scale=-2:${H_SLIDE},crop=${W}:${H_SLIDE},eq=brightness=-0.06:saturation=0.9`, bgPng], { stdio: 'ignore' });
  const bgUrl = `file:///${bgPng.replace(/\\/g, '/')}`;

  // Listen-Seiten: gleichmäßig verteilen
  const listPages = Math.ceil(fests.length / ROWS_PER_SLIDE);
  const per = Math.ceil(fests.length / listPages);
  const groups = Array.from({ length: listPages }, (_, i) => fests.slice(i * per, (i + 1) * per)).filter(g => g.length);

  const slides = [];
  slides.push({ title: '', subtitle: '', body: coverBody(st, false, year), logoW: 260 });
  slides.push({ title: `${year} IN <span class="accent">ZAHLEN</span>`, subtitle: 'FESTIVALS PRO MONAT', body: statsBody(st, year, false) });
  groups.forEach((g, i) => {
    const m1 = monthOf(g[0]), m2 = monthOf(g[g.length - 1]);
    const label = m1 === m2 ? MONTHS[m1] : `${MONTHS[m1]} – ${MONTHS[m2]}`;
    slides.push({ title: `<span class="accent">${esc(label.toUpperCase())}</span> ${year}`, subtitle: `TERMINE ${i + 1}/${groups.length} · NUR BISHER ANGEKÜNDIGTE`, body: listBody(g, year), list: true });
  });
  slides.push({ title: `DEUTSCHLAND <span class="accent">${year}</span>`, subtitle: 'ALLE FESTIVALS AUF DER KARTE', body: mapBody(fests, false) });
  if (spots.length) slides.push({ title: `GLEICHER ORT, <span class="accent">MEHRERE TERMINE</span>`, subtitle: 'DIE FESTIVAL-HOTSPOTS', body: hotspotBody(spots, year), list: true });
  slides.push({ title: `DEIN FESTIVALJAHR <span class="accent">${year}</span>`, subtitle: '', body: outroBody(st, false) });

  if (slides.length > MAX_SLIDES) console.warn(`⚠️  ${slides.length} Slides — Instagram erlaubt max. ${MAX_SLIDES}!`);

  // Karussell
  const truncs = [];
  slides.forEach((s, i) => {
    const html = frame({ mode: 'slide', h: H_SLIDE, title: s.title, subtitle: s.subtitle, body: s.body, logoW: s.logoW, bgUrl, pageLabel: `${i + 1}/${slides.length}` });
    if (s.list) truncs.push(...render(chrome, html, null, H_SLIDE, true));
    render(chrome, html, path.join(outDir, `slide_${String(i + 1).padStart(2, '0')}.png`), H_SLIDE);
    console.log(`Slide ${i + 1}/${slides.length} gerendert`);
  });
  if (truncs.length) console.warn('⚠️  Abgeschnittene Texte (bitte kürzen):\n  - ' + truncs.join('\n  - '));

  // Teaser-Reel: Cover, Zahlen, Karte (Monat für Monat aufgebaut)
  const COVER_S = 4, STATS_S = 4.5, MONTH_S = 0.45, HOLD_S = 2.5;
  const reelRender = (name, title, subtitle, body, logoW) => {
    const f = path.join(WORK_DIR, `year_reel_${name}.png`);
    render(chrome, frame({ mode: 'reel', h: H_REEL, title, subtitle, body, logoW }), f, H_REEL);
    return f;
  };
  const calTitle = `FESTIVAL<span class="accent">KALENDER</span> ${year}`;
  const segs = [];
  let t = 0;
  segs.push({ file: reelRender('cover', '', '', coverBody(st, true, year), 400), s: t, e: (t += COVER_S) });
  segs.push({ file: reelRender('stats', `${year} IN <span class="accent">ZAHLEN</span>`, 'FESTIVALS PRO MONAT', statsBody(st, year, true)), s: t, e: (t += STATS_S) });
  for (let m = 0; m < 12; m++) {
    if (!st.perMonth[m]) continue;
    segs.push({ file: reelRender(`cal_${m}`, calTitle, `${MONTHS[m].toUpperCase()} · +${st.perMonth[m]}`, calendarBody(fests, year, m)), s: t, e: (t += MONTH_S) });
  }
  segs.push({ file: reelRender('cal_final', calTitle, `ALLE ${st.total} FESTIVALS AUF EINEN BLICK`, calendarBody(fests, year, null)), s: t, e: (t += HOLD_S) });
  const total = Math.round(t * 100) / 100;
  const outVideo = path.join(outDir, `${year}_teaser_reel.mp4`);
  const inputs = ['-stream_loop', '-1', '-i', path.join(ROOT, 'bg.mp4')];
  segs.forEach(g => inputs.push('-loop', '1', '-t', String(total), '-i', g.file));
  let filter = `[0:v]scale=-2:${H_REEL},crop=${W}:${H_REEL},eq=brightness=-0.06:saturation=0.9[bg];`;
  let prev = 'bg';
  segs.forEach((g, i) => {
    filter += `[${prev}][${i + 1}:v]overlay=enable='between(t,${g.s},${g.e})'[v${i + 1}];`;
    prev = `v${i + 1}`;
  });
  filter = filter.replace(/;$/, '');
  execFileSync(ffmpeg, ['-y', ...inputs, '-filter_complex', filter, '-map', `[${prev}]`, '-t', String(total), '-r', '30', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', '18', '-movflags', '+faststart', outVideo], { stdio: 'ignore' });

  console.log(`\n✅ Fertig: ${outDir}`);
  console.log(`   ${slides.length} Slides (Karussell) + Teaser-Reel (${total} s, stumm).`);
  if (spots.length) console.log('   Hotspots: ' + spots.map(s => `${s.label} (${s.list.length})`).join(', '));
}

main().catch(err => { console.error('❌ Fehler:', err.message); process.exit(1); });
