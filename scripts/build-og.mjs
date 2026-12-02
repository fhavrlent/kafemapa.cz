// Obrázky pro náhled odkazu (og:image, 1200×630) pro stránky kaváren a měst.
// Kavárna má jeden obrázek pro obě jazykové verze (jméno, adresa, mapka okolí; žádný český text),
// město má obrázek česky a anglicky. Kreslí se z SVG přes @resvg/resvg-js (jediná závislost buildu).
// Písma v scripts/og-fonts/ jsou statické řezy Fraunces a Inter z assets/fonts (OFL), převedené z woff2;
// metrics.json jsou šířky znaků pro zalamování textu (resvg text neměří).

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cityNameIn } from '../assets/slug.js';

// Načte se až při kreslení: cesty k obrázkům a zalamování textu (a jejich testy) ho nepotřebují.
/** @type {typeof import('@resvg/resvg-js').Resvg | undefined} */
let Resvg;

const FONT_DIR = join(dirname(fileURLToPath(import.meta.url)), 'og-fonts');
const FONTS = ['fraunces-600.ttf', 'inter-400.ttf', 'inter-600.ttf'].map((f) => join(FONT_DIR, f));
const METRICS = JSON.parse(await readFile(join(FONT_DIR, 'metrics.json'), 'utf8'));

export const W = 1200;
export const H = 630;

const C = { bg: '#221711', ink: '#f4e9df', ink2: '#c3b2a5', crema: '#e9b872', accent: '#e09a5c', espresso: '#3b2418' };

/** Adresa obrázku kavárny (stejná pro češtinu i angličtinu). */
export const cafeOgPath = (c) => `/og/${c.i}.png`;
/** Adresa obrázku města. */
export const cityOgPath = (city, lang) => `/og/mesto/${city.slug}${lang === 'en' ? '-en' : ''}.png`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Šířka textu v pixelech podle tabulky šířek znaků (bez kerningu, proto se počítá s rezervou). */
export function textWidth(text, font, size, letterSpacing = 0) {
  const m = METRICS[font];
  let w = 0;
  for (const ch of text) w += m.w[ch] ?? m.fallback;
  return (w * size) / 1000 + letterSpacing * [...text].length;
}

/** Zalomí text do řádků širokých nejvýš maxW; poslední řádek případně zkrátí výpustkou. */
export function wrap(text, font, size, maxW, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, font, size) <= maxW || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines && lines.every((l) => textWidth(l, font, size) <= maxW)) return { lines, fits: true };
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1] ?? '';
  // Přetékající poslední řádek (nebo jedno dlouhé slovo) zkrátit po znacích.
  if (lines.length > maxLines || textWidth(last, font, size) > maxW) {
    while (last && textWidth(`${last}…`, font, size) > maxW) last = last.slice(0, -1).trimEnd();
    kept[maxLines - 1] = `${last}…`;
  }
  return { lines: kept, fits: false };
}

/** Největší velikost písma z `sizes`, při které se text vejde; jinak nejmenší se zkrácením. */
function fit(text, font, sizes, maxW, maxLines) {
  for (const size of sizes) {
    const r = wrap(text, font, size, maxW, maxLines);
    if (r.fits) return { size, lines: r.lines };
  }
  const size = sizes[sizes.length - 1];
  return { size, lines: wrap(text, font, size, maxW, maxLines).lines };
}

const logo = (x, y) => `<g transform="translate(${x} ${y}) scale(1.6)">
    <rect width="40" height="40" rx="10" fill="${C.espresso}"/>
    <path d="M20 34s-10-8.6-10-16.2a10 10 0 0 1 20 0C30 25.4 20 34 20 34Z" fill="${C.crema}"/>
    <ellipse cx="20" cy="17.8" rx="4.6" ry="6.2" transform="rotate(28 20 17.8)" fill="${C.espresso}"/>
    <path d="M17.6 12.6c2.6 2.4 2.2 8-0.6 10.4" transform="rotate(28 20 17.8) translate(1.6 0)" stroke="${C.crema}" stroke-width="1.5" fill="none" stroke-linecap="round"/>
  </g>
  <text x="${x + 82}" y="${y + 45}" font-family="Fraunces" font-weight="600" font-size="40" fill="${C.ink}">kafe<tspan fill="${C.crema}">mapa</tspan></text>`;

const textLines = (lines, { x, y, size, lineHeight, font, weight, fill }) =>
  `<text font-family="${font}" font-weight="${weight}" font-size="${size}" fill="${fill}">${lines
    .map((l, i) => `<tspan x="${x}" y="${y + i * lineHeight}">${esc(l)}</tspan>`)
    .join('')}</text>`;

/**
 * Body na mapce: promítne [lat, lon] do obdélníku (x, y, w, h) kolem středu, poměr stran podle zeměpisné šířky.
 * `span` = výška výřezu v km. Vrací jen body uvnitř obdélníku.
 */
function project(points, center, span, box) {
  const kmPerDegY = 111.32;
  const kmPerDegX = 111.32 * Math.cos((center.y * Math.PI) / 180);
  const scale = box.h / span; // px na km
  return points
    .map((p) => ({ ...p, px: box.x + box.w / 2 + (p.x - center.x) * kmPerDegX * scale, py: box.y + box.h / 2 - (p.y - center.y) * kmPerDegY * scale }))
    .filter((p) => p.px >= box.x && p.px <= box.x + box.w && p.py >= box.y && p.py <= box.y + box.h);
}

const MAP_BOX = { x: 650, y: 60, w: 500, h: 510 };

const frame = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  ${body}
</svg>`;

/** Okolí kavárny: kavárny do ~1,5 km, výřez podle toho, jak hustě kolem jsou. */
export function cafeSvg(c, { town, nearby }) {
  // Výška výřezu: aby se vešlo ~25 nejbližších, ale aspoň 1,2 km a nejvýš 6 km.
  const kmTo = (n) => {
    const dy = (n.y - c.y) * 111.32, dx = (n.x - c.x) * 111.32 * Math.cos((c.y * Math.PI) / 180);
    return Math.hypot(dx, dy);
  };
  const dists = nearby.map(kmTo).sort((a, b) => a - b);
  const reach = dists[Math.min(24, dists.length - 1)] ?? 0.6;
  const span = Math.min(6, Math.max(1.2, reach * 2.3));
  const cx = MAP_BOX.x + MAP_BOX.w / 2, cy = MAP_BOX.y + MAP_BOX.h / 2;
  const R = MAP_BOX.h / 2 - 6;
  // Jen tečky uvnitř kruhu (kousek od okraje, ať nepřečnívají).
  const dots = project(nearby, c, span, MAP_BOX).filter((d) => Math.hypot(d.px - cx, d.py - cy) <= R - 10);

  const textW = 540;
  const eyebrow = town ? town.toUpperCase() : '';
  const name = fit(c.n, 'fraunces-600', [84, 76, 68, 60, 54, 48], textW, 3);
  const nameLH = Math.round(name.size * 1.1);
  const addrLines = c.a ? wrap(c.a, 'inter-400', 28, textW, 2).lines : [];
  // Blok jméno + adresa svisle uprostřed mezi logem a patičkou.
  const blockH = (eyebrow ? 44 : 0) + name.lines.length * nameLH + (addrLines.length ? 24 + addrLines.length * 38 : 0);
  let y = Math.max(190, Math.round(330 - blockH / 2));
  let body = '';
  if (eyebrow) {
    body += `<text x="72" y="${y + 20}" font-family="Inter" font-weight="600" font-size="22" letter-spacing="2.6" fill="${C.accent}">${esc(eyebrow)}</text>`;
    y += 44;
  }
  body += textLines(name.lines, { x: 72, y: y + Math.round(name.size * 0.8), size: name.size, lineHeight: nameLH, font: 'Fraunces', weight: 600, fill: C.ink });
  y += name.lines.length * nameLH;
  if (addrLines.length) body += textLines(addrLines, { x: 72, y: y + 24 + 28, size: 28, lineHeight: 38, font: 'Inter', weight: 400, fill: C.ink2 });

  const pin = `<g transform="translate(${cx - 32} ${cy - 54}) scale(1.6)">
    <path d="M20 34s-10-8.6-10-16.2a10 10 0 0 1 20 0C30 25.4 20 34 20 34Z" fill="${C.crema}" stroke="${C.bg}" stroke-width="1.5"/>
    <circle cx="20" cy="17.8" r="4" fill="${C.bg}"/>
  </g>`;

  return frame(`${logo(72, 64)}
  <circle cx="${cx}" cy="${cy}" r="${R}" fill="#2b1e17"/>
  ${dots.map((d) => `<circle cx="${d.px.toFixed(1)}" cy="${d.py.toFixed(1)}" r="6" fill="${C.crema}" fill-opacity=".55"/>`).join('')}
  <circle cx="${cx}" cy="${cy}" r="22" fill="${C.crema}" fill-opacity=".18"/>
  ${pin}
  ${body}
  <text x="72" y="566" font-family="Inter" font-weight="600" font-size="26" fill="${C.crema}">kafemapa.cz</text>`);
}

const CITY_T = {
  cs: {
    eyebrow: 'Kavárny ve městě',
    count: (n) => `${n.toLocaleString('cs-CZ')} ${n === 1 ? 'místo' : n >= 2 && n <= 4 ? 'místa' : 'míst'} s kávou`,
    perCapita: (v) => `${v.toLocaleString('cs-CZ', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} na 10 000 obyvatel`,
    openNow: 'Kde je teď otevřeno?',
  },
  en: {
    eyebrow: 'Cafés in',
    count: (n) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'place' : 'places'} for coffee`,
    perCapita: (v) => `${v.toLocaleString('en-GB', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} per 10,000 people`,
    openNow: 'Which ones are open right now?',
  },
};

/** Město: všechna jeho místa jako tečky, výřez podle 3.–97. percentilu, aby odlehlé body nezmenšily město. */
export function citySvg(city, cafes, lang) {
  const L = CITY_T[lang];
  const q = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(p * (arr.length - 1))))];
  const ys = cafes.map((c) => c.y).sort((a, b) => a - b), xs = cafes.map((c) => c.x).sort((a, b) => a - b);
  const center = { y: (q(ys, 0.03) + q(ys, 0.97)) / 2, x: (q(xs, 0.03) + q(xs, 0.97)) / 2 };
  const hKm = (q(ys, 0.97) - q(ys, 0.03)) * 111.32;
  const wKm = (q(xs, 0.97) - q(xs, 0.03)) * 111.32 * Math.cos((center.y * Math.PI) / 180);
  // Výška výřezu v km tak, aby se vešla šířka i výška (obdélník je skoro čtverec).
  const span = Math.max(1.5, hKm * 1.15, (wKm * 1.15 * MAP_BOX.h) / MAP_BOX.w);
  const dots = project(cafes, center, span, MAP_BOX);
  const r = cafes.length > 300 ? 3.2 : cafes.length > 80 ? 4.5 : 6;

  const textW = 540;
  const name = fit(lang === 'en' ? cityNameIn(city.n, 'en') : city.n, 'fraunces-600', [96, 84, 72, 60, 52], textW, 2);
  const nameLH = Math.round(name.size * 1.08);
  const facts = [L.count(cafes.length), city.pop >= 10000 ? L.perCapita((cafes.length / city.pop) * 10000) : null, L.openNow].filter(Boolean);
  const blockH = 44 + name.lines.length * nameLH + 28 + facts.length * 42;
  let y = Math.max(190, Math.round(330 - blockH / 2));
  let body = `<text x="72" y="${y + 20}" font-family="Inter" font-weight="600" font-size="22" letter-spacing="2.6" fill="${C.accent}">${esc(L.eyebrow.toUpperCase())}</text>`;
  y += 44;
  body += textLines(name.lines, { x: 72, y: y + Math.round(name.size * 0.8), size: name.size, lineHeight: nameLH, font: 'Fraunces', weight: 600, fill: C.ink });
  y += name.lines.length * nameLH + 28;
  body += facts
    .map((f, i) => `<text x="72" y="${y + 30 + i * 42}" font-family="Inter" font-weight="${i === 0 ? 600 : 400}" font-size="30" fill="${i === 0 ? C.ink : C.ink2}">${esc(f)}</text>`)
    .join('');

  return frame(`${logo(72, 64)}
  ${dots.map((d) => `<circle cx="${d.px.toFixed(1)}" cy="${d.py.toFixed(1)}" r="${r}" fill="${C.crema}" fill-opacity=".7"/>`).join('')}
  ${body}
  <text x="72" y="566" font-family="Inter" font-weight="600" font-size="26" fill="${C.crema}">kafemapa.cz</text>`);
}

export async function renderPng(svg) {
  Resvg ??= (await import('@resvg/resvg-js')).Resvg;
  return new Resvg(svg,{ font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Inter' } }).render().asPng();
}

/**
 * Vykreslí obrázky do outDir/og/. `cafes` = kavárny se stránkou ({ c, city }), `towns` = města se stránkou ({ city, cafes }).
 * Vrací počet obrázků.
 */
export async function buildOg(outDir, { cafes, towns, all }) {
  await mkdir(join(outDir, 'og', 'mesto'), { recursive: true });
  // Mřížka po ~0,05° pro okolí kavárny (stejně jako sousedé ve build-cafes.mjs).
  const cell = (y, x) => `${Math.floor(y / 0.05)}:${Math.floor(x / 0.05)}`;
  const grid = new Map();
  for (const c of all) {
    const k = cell(c.y, c.x);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(c);
  }
  const around = (c) => {
    const gy = Math.floor(c.y / 0.05), gx = Math.floor(c.x / 0.05);
    const out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push(...(grid.get(`${gy + dy}:${gx + dx}`) || []));
    return out.filter((n) => n !== c);
  };

  let n = 0;
  for (const { c, city } of cafes) {
    await writeFile(join(outDir, cafeOgPath(c)), await renderPng(cafeSvg(c, { town: city?.n, nearby: around(c) })));
    n++;
  }
  for (const { city, cafes: list } of towns) {
    for (const lang of ['cs', 'en']) {
      await writeFile(join(outDir, cityOgPath(city, lang)), await renderPng(citySvg(city, list, lang)));
      n++;
    }
  }
  return n;
}
