/**
 * Rave into Grave — animiertes Jahres-Reel (1080×1920, 30 fps)
 *
 * Usage:
 *   node social/generate_year_reel.mjs [JAHR] [--musik "Datei.mp3" --ab 143.5] [--uebergang 20] [--frames 0,2.5,10]
 *
 * Ablauf: Aufhänger ("Ist dein Festival dabei?") → jedes Festival schlägt einzeln auf der
 * Karte ein, mit Name, Datum und Ort → Schluss mit Teilen-Aufruf.
 * Mit --musik wird das Tempo des Ausschnitts erkannt und die Schnitte liegen auf dem Beat.
 * Mit --uebergang springt die Musik nach ca. so vielen Sekunden per DJ-Blende zurück zum Anfang
 * (auf ganze 16-Beat-Phrasen gerundet).
 * --frames schreibt nur Einzelbilder (zum Prüfen) statt des Videos.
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
// Die Frage steht eine halbe Sekunde kürzer als die Zahl
const zahlDauer = onBeat(2 * (onBeat(2.6) * 0.52 + beat.period + 0.5)) / 2;
const tCut = zahlDauer - 0.5;
const tHook = tCut + zahlDauer;
// Einschlagzeiten: jedes Festival 0,22 s, jeder Monat mindestens 1 s
const times = [];
let cursor = tHook;
for (let m = 0; m < 12; m++) {
  const n = fests.filter(f => f.month === m).length;
  if (!n) continue;
  const dur = Math.max(1, n * 0.22);
  for (let i = 0; i < n; i++) times.push(cursor + i * dur / n);
  cursor += dur;
}
const tDrop = onBeat(cursor + 0.2);
const total = Math.round((tDrop + 4) * FPS) / FPS;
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
  const { fests, GERMANY, year, beat, times, tCut, tHook, tDrop, tLoop, logo, total, stand } = cfg;
  const W = 1080, H = 1920, N = fests.length;
  const cv = document.getElementById('c');
  const g = cv.getContext('2d');
  const MONTHS = ['JANUAR', 'FEBRUAR', 'MÄRZ', 'APRIL', 'MAI', 'JUNI', 'JULI', 'AUGUST', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DEZEMBER'];
  const ORANGE = '#ff9900', RED = '#ff2d00', YELLOW = '#ffd23f';
  const perMonth = Array(12).fill(0);
  fests.forEach(f => perMonth[f.month]++);
  const maxMonth = Math.max(...perMonth);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const out = t => 1 - Math.pow(1 - clamp(t), 3);
  const back = t => { t = clamp(t) - 1; return 1 + t * t * (2.7 * t + 1.7); };
  const dropAt = i => times[i];
  // Puls auf jedem Beat: 1 direkt auf dem Schlag, klingt schnell ab
  const pulse = t => { const p = ((t - beat.offset) % beat.period + beat.period) % beat.period; return Math.exp(-p * 11); };

  const latMin = 47.2, latMax = 55.1, lngMin = 5.8, lngMax = 15.1, K = Math.cos(51 * Math.PI / 180);
  const mapper = (x0, y0, h) => {
    const w = h * ((lngMax - lngMin) * K) / (latMax - latMin);
    return (lat, lng) => [x0 - w / 2 + (lng - lngMin) / (lngMax - lngMin) * w, y0 + (latMax - lat) / (latMax - latMin) * h];
  };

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

  function outline(P, alpha, p) {
    g.save();
    g.globalAlpha *= alpha;
    g.beginPath();
    GERMANY.forEach(([la, lo], i) => { const [x, y] = P(la, lo); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.closePath();
    g.fillStyle = 'rgba(255,70,30,0.10)';
    g.fill();
    g.shadowColor = RED;
    g.shadowBlur = 24 + 30 * p;
    g.strokeStyle = '#ff6a3d';
    g.lineWidth = 3 + 2 * p;
    g.lineJoin = 'round';
    g.stroke();
    g.restore();
  }

  function dot(x, y, r, color, glow) {
    g.save();
    g.shadowColor = color;
    g.shadowBlur = glow;
    g.fillStyle = color;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(x, y, r * 0.38, 0, 7); g.fill();
    g.restore();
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
      const a = clamp((max - 44) / 190);
      if (max) for (let c = 0; c < 3; c++) d.data[p + c] = d.data[p + c] * 255 / max;
      d.data[p + 3] = 255 * a;
    }
    m.putImageData(d, 0, 0);
  };
  img.src = logo;
  const drawLogo = (cy, w) => g.drawImage(mark, 540 - w / 2, cy - w * 480 / 880 / 2, w, w * 480 / 880);

  // ── 1) Aufhänger ──
  function hook(t) {
    const p = pulse(t);
    // Alle Punkte flackern im Hintergrund — sofort sichtbar, wie voll das Jahr ist
    const P = mapper(540, 420, 1120);
    outline(P, 0.5, p);
    fests.forEach((f, i) => {
      const [x, y] = P(f.lat, f.lng);
      const tw = 0.5 + 0.5 * Math.sin(t * 9 + i * 2.4);
      g.globalAlpha = 0.25 + 0.35 * tw;
      dot(x, y, 8 + 4 * p, i % 3 ? RED : ORANGE, 22);
      g.globalAlpha = 1;
    });
    g.fillStyle = 'rgba(6,4,4,0.45)';
    g.fillRect(0, 0, W, H);

    const half = tCut;
    if (t < half) {
      const s = 1 + 0.06 * p;
      text('IST DEIN', 540, 720, 108, { scale: s, glow: 30 });
      text('FESTIVAL', 540, 855, 132, { color: ORANGE, scale: s, glow: 36, max: 900 });
      text('DABEI?', 540, 995, 132, { scale: s, glow: 28, max: 900 });
    } else {
      const k = back((t - half) / 0.28);
      text(String(N), 540, 770, 250, { color: ORANGE, glow: 48, scale: k });
      text('FESTIVALS ' + year, 540, 970, 76, { scale: k, glow: 22, max: 900 });
      text('SCHAU GENAU HIN', 540, 1090, 46, { font: 'Share Tech Mono', color: YELLOW, alpha: out((t - half - 0.2) / 0.2) });
    }
  }

  // ── 2) Einschläge ──
  function drop(t) {
    const count = Math.max(1, times.filter(x => x <= t).length);
    const cur = fests[count - 1];
    const p = pulse(t);
    const P = mapper(540, 440, 790);

    text(MONTHS[cur.month], 540, 250, 118, { color: ORANGE, glow: 34, scale: 1 + 0.04 * p, max: 940 });
    text(String(count), 540, 362, 76, { align: 'right', color: '#fff' });
    text(' / ' + N, 548, 368, 46, { align: 'left', font: 'Share Tech Mono', color: '#aaa' });

    outline(P, 1, p * 0.6);
    for (let i = 0; i < count; i++) {
      const f = fests[i];
      const [x, y] = P(f.lat, f.lng);
      const age = t - dropAt(i);
      const now = f.month === cur.month;
      if (age < 0.45) {
        const a = out(age / 0.45);
        g.save();
        g.strokeStyle = `rgba(255,255,255,${0.9 * (1 - a)})`;
        g.lineWidth = 4;
        g.beginPath(); g.arc(x, y, 10 + 70 * a, 0, 7); g.stroke();
        g.restore();
      }
      const grow = age < 0.25 ? 3 - 2 * out(age / 0.25) : 1;
      dot(x, y, (now ? 9 : 7) * grow, now ? YELLOW : RED, now ? 24 : 14);
    }
    // Zielmarke + Linie zum neuesten Festival
    const [nx, ny] = P(cur.lat, cur.lng);
    g.save();
    g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.arc(nx, ny, 22 + 5 * p, 0, 7); g.stroke();
    g.restore();

    // Laufende Liste: neuestes oben, groß
    const age = t - dropAt(count - 1);
    const slide = 1 - out(age / 0.12);
    const rows = [1270, 1355, 1420, 1480, 1535];
    for (let r = 4; r >= 0; r--) {
      const f = fests[count - 1 - r];
      if (!f) continue;
      const y = rows[r] - (r ? slide * (rows[r] - rows[r - 1]) : slide * 30);
      if (r === 0) {
        text(f.name, 540, y, 62, { font: 'Rajdhani', weight: '700', max: 940, glow: 14 });
        text(f.day + '  ·  ' + f.city, 540, y + 48, 34, { font: 'Share Tech Mono', color: YELLOW, max: 940 });
      } else {
        text(f.day + '  ' + f.name, 540, y + 24, 40 - r * 3, { font: 'Rajdhani', weight: '700', max: 880, alpha: 0.75 - r * 0.15 });
      }
    }

    // Monatsbalken wachsen mit
    const seen = Array(12).fill(0);
    for (let i = 0; i < count; i++) seen[fests[i].month]++;
    for (let m = 0; m < 12; m++) {
      const x = 90 + m * 75, h = 80 * seen[m] / maxMonth;
      g.fillStyle = m === cur.month ? YELLOW : (seen[m] ? RED : 'rgba(255,255,255,0.15)');
      g.fillRect(x, 1690 - Math.max(h, 4), 60, Math.max(h, 4));
      text('JFMAMJJASOND'[m], x + 30, 1716, 26, { font: 'Share Tech Mono', color: m === cur.month ? YELLOW : '#999' });
    }
  }

  // ── 3) Schluss ──
  function end(t) {
    const a = t - tDrop;
    const p = pulse(t);
    const P = mapper(540, 470, 720);
    outline(P, 1, p);
    fests.forEach(f => { const [x, y] = P(f.lat, f.lng); dot(x, y, 7 + 3 * p, ORANGE, 18 + 16 * p); });

    const k = back(a / 0.3);
    text(N + ' FESTIVALS', 540, 250, 84, { color: ORANGE, glow: 34, scale: k, max: 960 });
    text('UND ES KOMMEN NOCH MEHR', 540, 365, 56, { font: 'Rajdhani', weight: '700', max: 940, alpha: out((a - 0.3) / 0.2) });

    const c = back((a - 0.9) / 0.3);
    if (a > 0.9) {
      text('SCHICK DAS', 540, 1280, 84, { scale: c, glow: 24 });
      text('DEINEN RAVE-BUDDYS', 540, 1385, 90, { color: YELLOW, scale: c * (1 + 0.04 * p), glow: 30, max: 960 });
    }
    text('ALLE INFOS AUF', 540, 1505, 34, { font: 'Share Tech Mono', color: '#fff', spacing: 4 });
    text('raveintograve.de', 540, 1580, 76, { color: ORANGE, glow: 30, max: 900 });
    text(`Stand ${stand} · nur bisher angekündigte Termine`, 540, 1675, 28, { font: 'Share Tech Mono', color: '#c9a06a', max: 940 });
  }

  const render = function (t) {
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(6,4,4,0.82)';
    g.fillRect(0, 0, W, H);
    g.save();
    // Kameraschlag bei den Szenenwechseln
    for (const c of [0, tCut, tHook, tDrop]) {
      const d = t - c;
      if (c && d >= 0 && d < 0.25) {
        const s = 1 + 0.09 * (1 - out(d / 0.25));
        g.translate(540, 960); g.scale(s, s); g.translate(-540, -960);
      }
    }
    if (t < tHook) hook(t); else if (t < tDrop) drop(t); else end(t);
    g.restore();
    for (const c of [tCut, tHook, tDrop]) {
      const d = t - c;
      if (d >= 0 && d < 0.18) { g.fillStyle = `rgba(255,120,60,${0.55 * (1 - d / 0.18)})`; g.fillRect(0, 0, W, H); }
    }
    if (t < tHook || t >= tDrop) {
      if (t < tHook) drawLogo(300, 620);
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
  console.log(`${fests.length} Festivals · ${beat.bpm} BPM · ${total.toFixed(1)} s · Seite 1 bis ${tCut.toFixed(2)} s, Seite 2 bis ${tHook.toFixed(2)} s`);
  const bg = ['-stream_loop', '-1', '-i', path.join(ROOT, 'bg.mp4')];
  const filter = '[0:v]scale=-2:1920,crop=1080:1920,fps=30,eq=saturation=0.9[bg];[bg][1:v]overlay[v]';

  if (stillsAt) {
    for (const t of stillsAt) {
      const png = Buffer.from(await page.evaluate(`render(${t})`), 'base64');
      execFileSync(FFMPEG, ['-v', 'error', '-y', ...bg, '-i', '-', '-filter_complex', filter, '-map', '[v]', '-frames:v', '1', path.join(outDir, `still_${t}.png`)], { input: png });
    }
    console.log('Einzelbilder in', outDir);
  } else {
    const silent = path.join(outDir, `${year}_hook_reel.mp4`);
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
