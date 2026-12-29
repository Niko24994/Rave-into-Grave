/**
 * Rave into Grave — Jahres-Reel, Version 2 "Tunnel + Lineup-Plakat" (1080×1920, 30 fps)
 *
 * Usage:
 *   node social/generate_year_reel_v2.mjs [JAHR] [--musik "Datei.mp3" --ab 77.5] [--uebergang 20] [--frames 0,5,30]
 *
 * Ablauf: Aufhänger → Flug durch einen Neon-Tunnel, die Festivals kommen Monat für Monat
 * entgegen → Lineup-Plakat mit allen Festivals zum Abspeichern.
 * Version 1 (Karte) bleibt in generate_year_reel.mjs.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import { GERMANY } from './germany_outline.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FPS = 30;
const SOUNDS = path.join(ROOT, 'Bilder und Videos', 'Nachweis Nutzung Sounds', 'Suno-Eigene Sounds');

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf('--' + name); return i < 0 ? null : args[i + 1]; };
const year = /^\d{4}$/.test(args[0] || '') ? args[0] : String(new Date().getFullYear() + 1);
const musicFile = opt('musik');
const musicFrom = Number(opt('ab') || 0);
const stillsAt = opt('frames') ? opt('frames').split(',').map(Number) : null;

// ─── Tools ───
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'].find(p => fs.existsSync(p));
function findFfmpeg() {
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  const pkg = fs.readdirSync(base).find(d => d.startsWith('Gyan.FFmpeg_'));
  const bin = fs.readdirSync(path.join(base, pkg)).find(d => d.startsWith('ffmpeg-'));
  return path.join(base, pkg, bin, 'bin', 'ffmpeg.exe');
}
const FFMPEG = findFfmpeg();

// ─── Daten ───
const REGIONS = ['Rheinland-Pfalz', 'Schleswig-Holstein', 'Bayern', 'Westerwald', 'Brandenburg', 'Sachsen-Anhalt', 'Mecklenburg', 'Altmark'];
const CITY_FIX = {
  'Lokschuppen Bielefeld': 'Bielefeld', 'Messepark Trier': 'Trier', 'Flughafen Memmingen': 'Memmingen',
  'Flughafen Neustadt-Glewe': 'Neustadt-Glewe', 'Seeflughafen Cuxhaven/Nordholz': 'Nordholz',
  'Bungalowdorf Olganitz': 'Olganitz', 'Hamburg-Wilhelmsburg': 'Hamburg', 'Bergheider See': 'Lichterfeld',
  'Stausee Kelbra': 'Kelbra', 'Flugplatz Speichersdorf': 'Speichersdorf', 'Flugplatz Ludwigslust': 'Ludwigslust',
  'Freizeitanlage Dreisbach': 'Dreisbach', 'Gallin bei Lübz': 'Gallin', 'Kragelund bei Viöl': 'Viöl',
  'Thalmässing bei Nürnberg': 'Thalmässing', 'Grünefeld bei Berlin': 'Grünefeld',
};
function cityOf(location) {
  const parts = location.replace(/\([^)]*\)/g, '').split(',').map(s => s.trim()).filter(Boolean);
  while (parts.length > 1 && REGIONS.includes(parts[parts.length - 1])) parts.pop();
  const last = parts[parts.length - 1];
  return CITY_FIX[last] || last;
}
const src = fs.readFileSync(path.join(ROOT, 'data', 'festivals.js'), 'utf-8');
const fests = JSON.parse(src.match(/const festivals = (\[[\s\S]*?\]);\s*export default/)[1])
  .filter(f => f.date.startsWith(year))
  .sort((a, b) => a.date.localeCompare(b.date))
  .map(f => ({
    name: (f.reelName || f.name).replace(new RegExp(`\\s+${year}\\b`), '').trim(),
    city: cityOf(f.location),
    month: Number(f.date.slice(5, 7)) - 1,
    day: `${f.date.slice(8, 10)}.${f.date.slice(5, 7)}.`,
    lat: f.lat, lng: f.lng,
  }));
if (!fests.length) throw new Error('Keine Festivals für ' + year);
// Festivals am selben Ort (z.B. Maimarkthalle) nur für die Karte leicht auffächern
const placed = [];
const K = Math.cos(51 * Math.PI / 180), MIN_GAP = 0.13;
for (const f of fests) {
  let lat = f.lat, lng = f.lng;
  for (let i = 1; placed.some(p => Math.hypot(p.lat - lat, (p.lng - lng) * K) < MIN_GAP) && i < 300; i++) {
    const r = MIN_GAP * 0.75 * Math.sqrt(i), a = i * 2.4;
    lat = f.lat + r * Math.sin(a);
    lng = f.lng + r * Math.cos(a) / K;
  }
  f.lat = lat; f.lng = lng;
  placed.push(f);
}
const stand = new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

// ─── Takt aus der Musik ───
function detectBeat(file, from) {
  const rate = 11025, hop = 256;
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-ss', String(from), '-t', '24', '-i', file, '-af', 'lowpass=f=160', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 64 * 1024 * 1024 });
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
  const env = [];
  for (let i = 0; i + hop <= pcm.length; i += hop) {
    let e = 0;
    for (let j = i; j < i + hop; j++) e += pcm[j] * pcm[j];
    env.push(Math.sqrt(e / hop));
  }
  const onset = env.map((v, i) => Math.max(0, v - (env[i - 1] || 0)));
  const at = x => { const i = Math.floor(x), t = x - i; return (onset[i] || 0) * (1 - t) + (onset[i + 1] || 0) * t; };
  const fr = rate / hop;
  let best = { score: -1 };
  for (let bpm = 110; bpm <= 175; bpm += 0.25) {
    const lag = fr * 60 / bpm;
    for (let off = 0; off < lag; off += 1) {
      let s = 0, n = 0;
      for (let x = off; x < onset.length; x += lag) { s += at(x); n++; }
      if (s / n > best.score) best = { score: s / n, bpm, period: 60 / bpm, offset: off / fr };
    }
  }
  const coarse = best.bpm;
  for (let bpm = coarse - 0.25; bpm <= coarse + 0.25; bpm += 0.01) {
    const lag = fr * 60 / bpm;
    for (let off = 0; off < lag; off += 0.5) {
      let s = 0, n = 0;
      for (let x = off; x < onset.length; x += lag) { s += at(x); n++; }
      if (s / n > best.score) best = { score: s / n, bpm, period: 60 / bpm, offset: off / fr };
    }
  }
  return best;
}
const track = musicFile ? path.join(SOUNDS, musicFile) : null;
const beat = track ? detectBeat(track, musicFrom) : { bpm: 140, period: 60 / 140, offset: 0 };
const onBeat = t => beat.offset + Math.round((t - beat.offset) / beat.period) * beat.period;
const tCut = onBeat(1.5);
const tHook = onBeat(3.0);
// Einschlagzeiten: jedes Festival 0,22 s, jeder Monat mindestens 1 s
const times = [];
let cursor = tHook;
for (let m = 0; m < 12; m++) {
  const n = fests.filter(f => f.month === m).length;
  if (!n) continue;
  const dur = Math.max(0.9, n * 0.17);
  for (let i = 0; i < n; i++) times.push(cursor + i * dur / n);
  cursor += dur;
}
const tDrop = onBeat(cursor + 0.2);
const total = Math.round((tDrop + 9) * FPS) / FPS;
const jumpAfter = Number(opt('uebergang') || 0);
const tLoop = jumpAfter ? beat.offset + Math.max(1, Math.round((jumpAfter - beat.offset) / (16 * beat.period))) * 16 * beat.period : null;

// ─── Musikmix mit Übergang zurück zum Anfang ───
function buildMix() {
  // DJ-Blende: der Anfang läuft ab 16 Beats vor dem Übergang schon mit (Takt auf Takt),
  // das auslaufende Stück verliert Bass und wird ausgeblendet. Der Beat reißt nie ab.
  const rate = 44100, P = beat.period, L = tLoop;
  const blendFrom = L - 16 * P;
  const lead = Math.min(musicFrom, 16 * P + 1); // Vorlauf vor der Startstelle
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-ss', String(musicFrom - lead), '-t', String(total + lead + 1), '-i', track, '-ac', '2', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const src = new Float32Array(raw.buffer, raw.byteOffset, raw.length >> 2);
  const len = Math.round(total * rate);
  const out = new Float32Array(len * 2);
  const a0n = Math.round(lead * rate);                          // Quelle bei t=0
  const b0n = Math.round((lead + beat.offset - L) * rate);      // Quelle für den Rücksprung bei t=0
  const biquad = () => ({ x1: 0, x2: 0, y1: 0, y2: 0 });
  const highpass = (st, x, f) => {
    const w = 2 * Math.PI * f / rate, c = Math.cos(w), al = Math.sin(w) / (2 * 0.707), d = 1 + al;
    const y = ((1 + c) / 2 * x - (1 + c) * st.x1 + (1 + c) / 2 * st.x2 + 2 * c * st.y1 - (1 - al) * st.y2) / d;
    st.x2 = st.x1; st.x1 = x; st.y2 = st.y1; st.y1 = y;
    return y;
  };
  const hp = [biquad(), biquad()];
  const clamp01 = v => Math.min(1, Math.max(0, v));
  for (let n = 0; n < len; n++) {
    const t = n / rate;
    const x = clamp01((t - blendFrom) / (L - blendFrom));       // 0 → 1 über die Blende
    const gainA = Math.cos(x * Math.PI / 2);
    const gainB = Math.sin(clamp01(x * 1.6) * Math.PI / 2);     // neuer Teil ist früher da
    const f = 20 * Math.pow(350 / 20, clamp01(x * 3));          // Bass raus beim alten Teil
    const fade = Math.min(1, (total - t) / 0.6);
    for (let c = 0; c < 2; c++) {
      let v = 0;
      if (t < L) {
        const a = src[(a0n + n) * 2 + c] || 0;
        const filtered = highpass(hp[c], a, f);
        v += (x > 0 ? filtered : a) * gainA;
      }
      if (x > 0) v += (src[(b0n + n) * 2 + c] || 0) * gainB;
      out[n * 2 + c] = v * fade;
    }
  }
  return Buffer.from(out.buffer);
}

// ─── Szene (läuft im Browser) ───
function scene(cfg) {
  const { fests, year, beat, times, tCut, tHook, tDrop, logo, total, stand } = cfg;
  const W = 1080, H = 1920, N = fests.length;
  const cv = document.getElementById('c');
  const g = cv.getContext('2d');
  const MONTHS = ['JANUAR', 'FEBRUAR', 'MÄRZ', 'APRIL', 'MAI', 'JUNI', 'JULI', 'AUGUST', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DEZEMBER'];
  const ORANGE = '#ff9900', RED = '#ff2d00', YELLOW = '#ffd23f';
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const out = t => 1 - Math.pow(1 - clamp(t), 3);
  const back = t => { t = clamp(t) - 1; return 1 + t * t * (2.7 * t + 1.7); };
  const pulse = t => { const p = ((t - beat.offset) % beat.period + beat.period) % beat.period; return Math.exp(-p * 11); };
  const rnd = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  function text(str, x, y, size, { font = 'Archivo Black', color = '#fff', align = 'center', glow = 0, glowColor = RED, alpha = 1, scale = 1, spacing = 0, weight = '', max = 0 } = {}) {
    g.save();
    g.globalAlpha *= alpha;
    g.font = `${weight} ${size}px '${font}'`;
    g.letterSpacing = spacing + 'px';
    if (max) {
      const w = g.measureText(str).width;
      if (w > max) { size *= max / w; g.font = `${weight} ${size}px '${font}'`; }
    }
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.translate(x, y);
    g.scale(scale, scale);
    if (glow) { g.shadowColor = glowColor; g.shadowBlur = glow; }
    g.fillStyle = color;
    g.fillText(str, 0, 0);
    g.restore();
  }

  // ── Tunnel: Achtecke und Lichtstreifen, die auf die Kamera zukommen ──
  function tunnel(t, strength) {
    const p = pulse(t);
    g.save();
    g.translate(540, 960);
    for (let k = 0; k < 14; k++) {
      const d = ((k / 14 + t * 0.22) % 1);
      const r = 40 * Math.pow(38, d);
      g.save();
      g.rotate(d * 0.5 + t * 0.08);
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + Math.PI / 8;
        const x = Math.cos(a) * r, y = Math.sin(a) * r * 1.45;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath();
      g.globalAlpha = strength * Math.min(1, d * 2.2) * (1 - Math.pow(d, 4)) * (0.45 + 0.4 * p);
      g.strokeStyle = k % 2 ? RED : '#ff6a00';
      g.lineWidth = 1.5 + d * 7;
      g.shadowColor = RED;
      g.shadowBlur = 22;
      g.stroke();
      g.restore();
    }
    for (let i = 0; i < 90; i++) {
      const d = (rnd(i) + t * (0.35 + rnd(i + 7) * 0.4)) % 1;
      const a = rnd(i + 3) * Math.PI * 2;
      const r1 = 30 + d * d * 1300, r2 = r1 + 10 + d * 110;
      g.globalAlpha = strength * d * 0.7;
      g.strokeStyle = i % 4 ? '#ff8a4c' : '#fff';
      g.lineWidth = 1 + d * 2.5;
      g.beginPath();
      g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
      g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
      g.stroke();
    }
    g.restore();
  }

  // ── Eine Festival-Karte im Flug ──
  const SLOTS = [-450, 90, -270, 270, -90, 450];
  const LIFE = 1.2;
  function card(i, age) {
    const f = fests[i];
    let s, alpha = 1;
    if (age < 0.22) { s = 0.18 + 0.74 * out(age / 0.22); alpha = out(age / 0.15); }
    else if (age < 1.0) s = 0.92 + 0.16 * (age - 0.22) / 0.78;
    else { const q = (age - 1.0) / (LIFE - 1.0); s = 1.08 + 0.7 * q * q; alpha = (1 - q) * (1 - q) * 0.8; }
    const ox = (i % 2 ? 1 : -1) * 150, oy = SLOTS[i % 6];
    g.save();
    g.globalAlpha = alpha;
    g.translate(540 + ox * s, 990 + oy * s);
    g.scale(s, s);
    g.font = "700 62px 'Rajdhani'";
    let size = 62, w = g.measureText(f.name).width;
    if (w > 600) { size *= 600 / w; w = 600; }
    const bw = Math.max(w, 340) + 60;
    g.fillStyle = 'rgba(10,5,5,0.88)';
    g.strokeStyle = age < 0.45 ? YELLOW : ORANGE;
    g.lineWidth = age < 0.45 ? 5 : 2.5;
    g.shadowColor = RED;
    g.shadowBlur = 26;
    g.beginPath(); g.roundRect(-bw / 2, -68, bw, 136, 14); g.fill(); g.stroke();
    g.shadowBlur = 0;
    text(f.name, 0, -18, size, { font: 'Rajdhani', weight: '700' });
    text(f.day + '  ·  ' + f.city, 0, 36, 32, { font: 'Share Tech Mono', color: YELLOW, max: bw - 30 });
    g.restore();
  }

  function hook(t) {
    const p = pulse(t);
    tunnel(t, 0.85);
    const s = 1 + 0.06 * p;
    if (t < tCut) {
      const k = back(t / 0.25);
      text('WO BIST', 540, 840, 140, { scale: s * (0.85 + 0.15 * k), glow: 34 });
      text(year + '?', 540, 1050, 230, { color: ORANGE, scale: s * (0.85 + 0.15 * k), glow: 48, max: 960 });
    } else {
      const k = back((t - tCut) / 0.28);
      text(String(N), 540, 780, 260, { color: ORANGE, scale: k, glow: 50 });
      text('MÖGLICHKEITEN', 540, 990, 100, { scale: k * s, glow: 26, max: 900 });
      text('SUCH DIR DEINE AUS', 540, 1130, 46, { font: 'Share Tech Mono', color: YELLOW, alpha: out((t - tCut - 0.2) / 0.2) });
    }
  }

  function flight(t) {
    const count = times.filter(x => x <= t).length;
    const cur = fests[Math.max(0, count - 1)];
    const p = pulse(t);
    tunnel(t, 0.75);
    // hinten zuerst zeichnen, damit nahe Karten vorne liegen
    for (let i = count - 1; i >= 0; i--) {
      const age = t - times[i];
      if (age >= LIFE) break;
      card(i, age);
    }
    const shade = g.createLinearGradient(0, 0, 0, 450);
    shade.addColorStop(0, 'rgba(8,3,3,0.98)');
    shade.addColorStop(0.82, 'rgba(8,3,3,0.92)');
    shade.addColorStop(1, 'rgba(8,3,3,0)');
    g.fillStyle = shade;
    g.fillRect(0, 0, W, 450);
    const first = times[fests.findIndex(f => f.month === cur.month)];
    const punch = 1 + 0.35 * (1 - out((t - first) / 0.3));
    text(MONTHS[cur.month], 540, 250, 118, { color: ORANGE, glow: 40, scale: punch * (1 + 0.04 * p), max: 700 });
    text(count + ' / ' + N, 540, 355, 48, { font: 'Share Tech Mono', color: '#fff', glow: 12 });
    // Fortschritt durchs Jahr
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(90, 1700, 900, 8);
    g.fillStyle = ORANGE;
    g.fillRect(90, 1700, 900 * count / N, 8);
    const since = t - first;
    if (first > tHook && since >= 0 && since < 0.2) { g.fillStyle = `rgba(255,120,60,${0.4 * (1 - since / 0.2)})`; g.fillRect(0, 0, W, H); }
  }

  // ── Lineup-Plakat ──
  const poster = [];
  function layoutPoster() {
    const top = 385, bottom = 1500, left = 150, width = 880;
    for (let size = 36; size > 14; size--) {
      const items = [];
      let y = top;
      const lh = size * 1.12;
      for (let m = 0; m < 12; m++) {
        const names = fests.filter(f => f.month === m).map(f => f.name.replace(/ FESTIVAL$/, ''));
        if (!names.length) continue;
        items.push({ head: true, str: MONTHS[m].slice(0, 3), x: 55, y: y + lh / 2 });
        g.font = `700 ${size}px 'Rajdhani'`;
        const sep = g.measureText(' • ').width;
        let x = left;
        names.forEach((n, k) => {
          const nw = g.measureText(n).width;
          if (x > left && x + sep + nw > left + width) { y += lh; x = left; }
          if (x > left) { items.push({ dot: true, str: ' • ', x, y: y + lh / 2 }); x += sep; }
          items.push({ str: n, x, y: y + lh / 2, alt: k % 2 });
          x += nw;
        });
        y += lh + size * 0.34;
      }
      if (y <= bottom) {
        const shift = (bottom - y) / 2;
        items.forEach(it => { it.y += shift; poster.push(it); });
        return size;
      }
    }
    throw new Error('Plakat passt nicht');
  }
  let posterSize = 0;

  function end(t) {
    const a = t - tDrop;
    const p = pulse(t);
    if (!posterSize) posterSize = layoutPoster();
    tunnel(t, 0.22);
    g.fillStyle = 'rgba(8,3,3,0.55)';
    g.fillRect(0, 0, W, H);
    const k = back(a / 0.35);
    g.drawImage(mark, 540 - 150, 55, 300, 300 * 480 / 880);
    text(N + ' FESTIVALS ' + year, 540, 290, 66, { color: ORANGE, glow: 30, scale: k, max: 960 });
    const shown = Math.ceil(poster.length * clamp(a / 1.6));
    for (let i = 0; i < shown; i++) {
      const it = poster[i];
      if (it.head) text(it.str, it.x, it.y, posterSize, { align: 'left', color: ORANGE });
      else text(it.str, it.x, it.y, posterSize, { font: 'Rajdhani', weight: '700', align: 'left', color: it.dot ? ORANGE : (it.alt ? '#ffd9a0' : '#fff') });
    }
    if (a > 1.8) {
      const c = back((a - 1.8) / 0.3);
      text('SPEICHERN & SCHICK ES', 540, 1545, 46, { scale: c, glow: 18 });
      text('DEINEN RAVE-BUDDYS', 540, 1603, 58, { color: YELLOW, scale: c * (1 + 0.03 * p), glow: 24, max: 940 });
      text('raveintograve.de', 540, 1680, 56, { color: ORANGE, glow: 24, scale: c });
      text(`Stand ${stand} · nur bisher angekündigte Termine`, 540, 1742, 26, { font: 'Share Tech Mono', color: '#c9a06a', max: 940 });
    }
  }

  const mark = document.createElement('canvas');
  mark.width = 880; mark.height = 480;
  const img = new Image();
  img.onload = () => {
    const m = mark.getContext('2d');
    m.drawImage(img, 100, 300, 880, 480, 0, 0, 880, 480);
    const d = m.getImageData(0, 0, 880, 480);
    for (let p = 0; p < d.data.length; p += 4) {
      const max = Math.max(d.data[p], d.data[p + 1], d.data[p + 2]);
      const al = clamp((max - 44) / 190);
      if (max) for (let c = 0; c < 3; c++) d.data[p + c] = d.data[p + c] * 255 / max;
      d.data[p + 3] = 255 * al;
    }
    m.putImageData(d, 0, 0);
  };
  img.src = logo;

  const render = function (t) {
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(6,3,3,0.9)';
    g.fillRect(0, 0, W, H);
    if (t < tHook) hook(t); else if (t < tDrop) flight(t); else end(t);
    if (t < tHook) g.drawImage(mark, 540 - 290, 170, 580, 580 * 480 / 880);
    for (const c of [tCut, tHook, tDrop]) {
      const d = t - c;
      if (d >= 0 && d < 0.2) { g.fillStyle = `rgba(255,120,60,${0.6 * (1 - d / 0.2)})`; g.fillRect(0, 0, W, H); }
    }
    return cv.toDataURL('image/png').slice(22);
  };
  return img.decode().then(() => new Promise(r => setTimeout(r, 50))).then(() => render);
}

// ─── Browser-Steuerung ───
const b64 = f => fs.readFileSync(path.join(__dirname, 'fonts', f)).toString('base64');
const face = (family, weight, file) => `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${b64(file)}) format('woff2')}`;
const html = `<!DOCTYPE html><meta charset="utf-8"><style>
${face('Rajdhani', 700, 'rajdhani-700.woff2')}
${face('Share Tech Mono', 400, 'sharetechmono-400.woff2')}
${face('Archivo Black', 400, 'archivo-black.woff2')}
</style><canvas id="c" width="1080" height="1920"></canvas>`;

async function openPage() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-reel-'));
  const file = path.join(dir, 'reel.html');
  fs.writeFileSync(file, html);
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${path.join(dir, 'profile')}`, '--hide-scrollbars', '--no-first-run', 'file:///' + file.replace(/\\/g, '/')], { stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await new Promise((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Chrome antwortet nicht')), 30000);
    chrome.stderr.on('data', d => {
      log += d;
      const m = log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
  });
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === 'page' && x.url.startsWith('file:'));
    if (!target) await new Promise(r => setTimeout(r, 100));
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id); };
  const evaluate = expression => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, m => {
      const err = m.error || m.result.exceptionDetails;
      if (err) reject(new Error(JSON.stringify(err).slice(0, 600))); else resolve(m.result.result.value);
    });
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
  });
  const close = () => { ws.close(); chrome.kill(); };
  return { evaluate, close };
}

// ─── Rendern ───
const outDir = path.join(__dirname, 'output', `${year}_jahresuebersicht`);
fs.mkdirSync(outDir, { recursive: true });
const page = await openPage();
try {
  const logo = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'Bilder und Videos', 'Logo', 'RaveIntoGrave_ProfilBild.png')).toString('base64');
  const cfg = { fests, GERMANY, year, beat, times, tCut, tHook, tDrop, tLoop, logo, total, stand };
  await page.evaluate(`(async () => {
    while (!document.getElementById('c')) await new Promise(r => setTimeout(r, 50));
    await Promise.all(["700 40px 'Rajdhani'", "40px 'Share Tech Mono'", "40px 'Archivo Black'"].map(f => document.fonts.load(f)));
    window.render = await (${scene.toString()})(${JSON.stringify(cfg)});
    return true;
  })()`);
  console.log(`${fests.length} Festivals · ${beat.bpm} BPM · ${total.toFixed(1)} s`);
  const bg = ['-stream_loop', '-1', '-i', path.join(ROOT, 'bg.mp4')];
  const filter = '[0:v]scale=-2:1920,crop=1080:1920,fps=30,eq=saturation=0.9[bg];[bg][1:v]overlay[v]';

  if (stillsAt) {
    for (const t of stillsAt) {
      const png = Buffer.from(await page.evaluate(`render(${t})`), 'base64');
      execFileSync(FFMPEG, ['-v', 'error', '-y', ...bg, '-i', '-', '-filter_complex', filter, '-map', '[v]', '-frames:v', '1', path.join(outDir, `still_${t}.png`)], { input: png });
    }
    console.log('Einzelbilder in', outDir);
  } else {
    const silent = path.join(outDir, `${year}_reel_v2.mp4`);
    const enc = spawn(FFMPEG, ['-v', 'error', '-y', ...bg, '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-filter_complex', filter, '-map', '[v]', '-t', String(total), '-c:v', 'libx264', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((r, j) => enc.on('close', c => (c === 0 ? r() : j(new Error('ffmpeg ' + c)))));
    const frames = Math.round(total * FPS);
    for (let i = 0; i < frames; i++) {
      const png = Buffer.from(await page.evaluate(`render(${i / FPS})`), 'base64');
      if (!enc.stdin.write(png)) await new Promise(r => enc.stdin.once('drain', r));
    }
    enc.stdin.end();
    await done;
    console.log('Fertig:', silent);
    if (track) {
      const withMusic = silent.replace('.mp4', '_MIT_MUSIK.mp4');
      const audio = tLoop && tLoop + 4 < total
        ? { input: ['-f', 'f32le', '-ar', '44100', '-ac', '2', '-i', '-'], data: buildMix(), af: 'alimiter=limit=0.97:level=false' }
        : { input: ['-ss', String(musicFrom), '-t', String(total), '-i', track], af: `afade=t=out:st=${(total - 0.6).toFixed(2)}:d=0.6` };
      execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', silent, ...audio.input, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-af', audio.af, '-shortest', '-movflags', '+faststart', withMusic], { input: audio.data, maxBuffer: 1 << 28 });
      if (tLoop) console.log(`Übergang bei ${tLoop.toFixed(2)} s`);
      console.log('Fertig:', withMusic);
    }
  }
} finally {
  page.close();
}
