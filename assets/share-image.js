// Obrázek kavárny na sdílení (1080×1920, formát příběhu na Instagramu): jméno, adresa,
// dnešní otevírací doba a mapka okolí. Kreslí ho prohlížeč do canvasu, nic se neposílá na server.
// Načítá se až po kliknutí na tlačítko „Obrázek“ (assets/app.js).

import { fmtMin, timesOn, pragueNow } from './hours.js';
import { t } from './i18n.js';

const W = 1080;
const H = 1920;
const C = { bg: '#221711', disc: '#2b1e17', ink: '#f4e9df', ink2: '#c3b2a5', crema: '#e9b872', accent: '#e09a5c', espresso: '#3b2418' };
const PIN = 'M20 34s-10-8.6-10-16.2a10 10 0 0 1 20 0C30 25.4 20 34 20 34Z';
const DISPLAY = "'Fraunces', Georgia, serif";
const TEXT = "'Inter', system-ui, sans-serif";

/**
 * @typedef {{ i: string, n: string, a?: string, y: number, x: number, week?: import('./hours.js').Week | null, city?: { n: string } | null }} Cafe
 */

/**
 * Zalomí text do nejvýš maxLines řádků širokých maxW; poslední případně zkrátí výpustkou.
 * @param {CanvasRenderingContext2D} ctx @param {string} text @param {number} maxW @param {number} maxLines
 */
function wrap(ctx, text, maxW, maxLines) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxW || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const fits = lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW);
  if (fits) return { lines, fits };
  const kept = lines.slice(0, maxLines);
  let last = kept[kept.length - 1];
  while (last && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1).trimEnd();
  kept[kept.length - 1] = `${last}…`;
  return { lines: kept, fits };
}

/** Logo: značka a „kafemapa“. @param {CanvasRenderingContext2D} ctx */
function drawLogo(ctx, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s / 40, s / 40);
  ctx.fillStyle = C.espresso;
  ctx.beginPath();
  ctx.roundRect(0, 0, 40, 40, 10);
  ctx.fill();
  ctx.fillStyle = C.crema;
  ctx.fill(new Path2D(PIN));
  ctx.translate(20, 17.8);
  ctx.rotate((28 * Math.PI) / 180);
  ctx.fillStyle = C.espresso;
  ctx.beginPath();
  ctx.ellipse(0, 0, 4.6, 6.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.font = `600 ${s * 0.62}px ${DISPLAY}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.ink;
  const tx = x + s * 1.28, ty = y + s * 0.7;
  ctx.fillText('kafe', tx, ty);
  ctx.fillStyle = C.crema;
  ctx.fillText('mapa', tx + ctx.measureText('kafe').width, ty);
}

/** Dnešní otevírací doba jako text, nebo null, když ji neznáme. @param {Cafe} c */
function today(c) {
  if (!c.week) return null;
  const iv = timesOn(c.week, pragueNow());
  if (!iv.length) return t.storyClosedToday;
  return t.storyToday(iv.map(([a, b]) => (a === 0 && b >= 1440 ? t.nonstop : `${fmtMin(a)}–${fmtMin(b)}`)).join(', '));
}

/**
 * Nakreslí obrázek a vrátí ho jako PNG.
 * @param {Cafe} c @param {Cafe[]} all všechna místa (pro tečky v okolí) @param {string} kind „Kavárna“ apod. @param {string} town
 * @returns {Promise<Blob>}
 */
export async function storyImage(c, all, kind, town) {
  // Písma webu: bez nich by canvas kreslil náhradní písmo.
  await Promise.all([
    document.fonts.load(`600 80px Fraunces`, c.n),
    document.fonts.load(`400 40px Inter`, c.a || 'a'),
    document.fonts.load(`600 40px Inter`, 'kafemapa.cz'),
  ]).catch(() => {});

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  drawLogo(ctx, 96, 120, 84);

  // Mapka okolí: kruh, tečky ostatních míst, špendlík uprostřed. Výřez podle hustoty okolí.
  const cx = W / 2, cy = 690, R = 400;
  const kmX = 111.32 * Math.cos((c.y * Math.PI) / 180);
  const near = all
    .filter((n) => n !== c && Math.abs(n.y - c.y) < 0.06 && Math.abs(n.x - c.x) < 0.09)
    .map((n) => ({ n, dx: (n.x - c.x) * kmX, dy: (n.y - c.y) * 111.32 }))
    .map((p) => ({ ...p, d: Math.hypot(p.dx, p.dy) }))
    .sort((a, b) => a.d - b.d);
  const reach = near[Math.min(24, near.length - 1)]?.d ?? 0.6;
  const radiusKm = Math.min(3, Math.max(0.6, reach * 1.15));
  const scale = (R - 16) / radiusKm;
  ctx.fillStyle = C.disc;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.crema;
  ctx.globalAlpha = 0.55;
  for (const p of near) {
    if (p.d > radiusKm) break;
    ctx.beginPath();
    ctx.arc(cx + p.dx * scale, cy - p.dy * scale, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.18;
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.translate(cx - 50, cy - 85);
  ctx.scale(2.5, 2.5);
  ctx.fillStyle = C.crema;
  ctx.strokeStyle = C.bg;
  ctx.lineWidth = 1.5;
  const pin = new Path2D(PIN);
  ctx.fill(pin);
  ctx.stroke(pin);
  ctx.fillStyle = C.bg;
  ctx.beginPath();
  ctx.arc(20, 17.8, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Texty pod mapkou.
  const x = 96, maxW = W - 2 * x;
  let y = 1210;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.accent;
  ctx.font = `600 34px ${TEXT}`;
  ctx.letterSpacing = '4px';
  ctx.fillText([kind, town].filter(Boolean).join(' · ').toUpperCase(), x, y);
  ctx.letterSpacing = '0px';
  y += 40;

  let size = 112, name;
  for (; size >= 64; size -= 8) {
    ctx.font = `600 ${size}px ${DISPLAY}`;
    name = wrap(ctx, c.n, maxW, 3);
    if (name.fits) break;
  }
  size = Math.max(size, 64);
  ctx.font = `600 ${size}px ${DISPLAY}`;
  ctx.fillStyle = C.ink;
  for (const l of name.lines) {
    y += Math.round(size * 1.08);
    ctx.fillText(l, x, y);
  }

  ctx.font = `400 42px ${TEXT}`;
  ctx.fillStyle = C.ink2;
  y += 24;
  for (const l of [c.a ? wrap(ctx, c.a, maxW, 2).lines : [], today(c) ? [today(c)] : []].flat()) {
    y += 58;
    ctx.fillText(l, x, y);
  }

  ctx.font = `600 44px ${TEXT}`;
  ctx.fillStyle = C.crema;
  ctx.fillText('kafemapa.cz', x, H - 140);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png'));
}

/**
 * Obrázek nabídne ke sdílení (mobil: Instagram, WhatsApp…), jinak ho stáhne.
 * @returns {Promise<'shared' | 'downloaded' | 'cancelled'>}
 */
export async function shareStory(c, all, kind, town, slug) {
  const blob = await storyImage(c, all, kind, town);
  const file = new File([blob], `kafemapa-${slug}.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: c.n });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return 'cancelled';
      // Jiná chyba (např. sdílení souborů zakázané): obrázek aspoň stáhnout.
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'downloaded';
}
