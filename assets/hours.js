// Lehký parser OSM tagu opening_hours pro nejčastější zápisy
// („Mo-Fr 08:00-18:00; Sa,Su 09:00-14:00; PH off“, „24/7“, přes půlnoc, …).
// Co neumí spolehlivě přečíst (měsíce, data, východ slunce…), vrací null
// a web pak ukáže otevírací dobu jen jako text.

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY_RE = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
// Jen celé měsíce („May-Sep“); s konkrétním dnem („Jan 1 - May 31“) pravidlu nerozumíme → null, ne „zavřeno“.
const MONTH_SEL_RE = new RegExp(`^(${MON}(?:\\s*-\\s*${MON})?(?:\\s*,\\s*${MON}(?:\\s*-\\s*${MON})?)*)\\s*:?\\s+(?!\\d{1,2}(?![\\d:.]))`);

function monthMatches(sel, month) {
  for (const part of sel.split(',')) {
    const [a, b] = part.split('-').map((x) => MONTHS.indexOf(x.trim()));
    const end = b >= 0 ? b : a;
    if (a <= end ? month >= a && month <= end : month >= a || month <= end) return true;
  }
  return false;
}

// Státní svátky v Česku (zákon č. 245/2000 Sb.), včetně Velkého pátku a Velikonočního pondělí.
const FIXED_HOLIDAYS = {
  '1-1': 'Den obnovy samostatného českého státu, Nový rok',
  '5-1': 'Svátek práce',
  '5-8': 'Den vítězství',
  '7-5': 'Den slovanských věrozvěstů Cyrila a Metoděje',
  '7-6': 'Den upálení mistra Jana Husa',
  '9-28': 'Den české státnosti',
  '10-28': 'Den vzniku samostatného československého státu',
  '11-17': 'Den boje za svobodu a demokracii',
  '12-24': 'Štědrý den',
  '12-25': '1. svátek vánoční',
  '12-26': '2. svátek vánoční',
};

/** Velikonoční neděle (gregoriánský kalendář, anonymní algoritmus). @returns {[number, number]} [měsíc 1–12, den] */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return [month, ((h + l - 7 * m + 114) % 31) + 1];
}

const PRAGUE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Prague', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/**
 * Pražský čas jako Date, jehož místní složky (getHours, getDay…) odpovídají hodinám v Česku.
 * Otevírací doby jsou v místním čase kavárny, ne návštěvníka (třeba z Londýna nebo z letadla).
 */
export function pragueNow(date = new Date()) {
  const p = Object.fromEntries(PRAGUE.formatToParts(date).map(({ type, value }) => [type, +value]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

const dateKey = (date) => `${date.getMonth() + 1}-${date.getDate()}`;

/** Název státního svátku v daný den (místní čas), jinak null. */
export function holidayName(date) {
  const fixed = FIXED_HOLIDAYS[dateKey(date)];
  if (fixed) return fixed;
  const [m, d] = easter(date.getFullYear());
  const sunday = new Date(date.getFullYear(), m - 1, d);
  const diff = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() - sunday.getTime()) / 86_400_000);
  if (diff === -2) return 'Velký pátek';
  if (diff === 1) return 'Velikonoční pondělí';
  return null;
}

function parseTime(s) {
  // „9:30“, ale i jen hodina („Fr 09-20“): v OSM nesprávně, ale často
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(s);
  if (!m) return null;
  const h = +m[1];
  const min = +(m[2] ?? 0);
  if (h > 48 || min > 59) return null;
  return h * 60 + min;
}

function parseDays(sel) {
  const days = new Set();
  let onlyHolidays = true;
  for (let part of sel.split(',')) {
    part = part.trim();
    if (!part) continue;
    if (part === 'PH' || part === 'SH') continue;
    onlyHolidays = false;
    const range = /^(Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(Mo|Tu|We|Th|Fr|Sa|Su))?$/.exec(part);
    if (!range) return null;
    const a = DAYS.indexOf(range[1]);
    const b = range[2] ? DAYS.indexOf(range[2]) : a;
    for (let d = a, guard = 0; guard < 7; d = (d + 1) % 7, guard++) {
      days.add(d);
      if (d === b) break;
    }
  }
  return { days, onlyHolidays };
}

function parseTimes(s) {
  const out = [];
  for (let part of s.split(',')) {
    part = part.trim();
    if (!part) continue;
    const m = /^(\d{1,2}(?::\d{2})?)\s*-\s*(\d{1,2}(?::\d{2})?)\+?$/.exec(part);
    if (!m) return null;
    const start = parseTime(m[1]);
    let end = parseTime(m[2]);
    if (start == null || end == null) return null;
    if (end <= start) end += 1440;
    out.push([start, end]);
  }
  return out.length ? out : null;
}

// Konkrétní data: „Dec 24 off“, „Dec 24-26 off“, „Dec 24,31 10:00-14:00“, „Dec 31 - Jan 1 off“.
const DATE_ITEM = `${MON}?\\s*\\d{1,2}(?:\\s*-\\s*${MON}?\\s*\\d{1,2})?`;
const DATE_SEL_RE = new RegExp(`^(${MON}\\s*\\d{1,2}(?:\\s*-\\s*${MON}?\\s*\\d{1,2})?(?:\\s*,\\s*${DATE_ITEM})*)(?![\\d:.])\\s*:?\\s*(.*)$`);

/** Rozbalí výběr dat na klíče „měsíc-den“, nebo null, když mu nerozumíme. */
function expandDates(sel) {
  const keys = [];
  let month = -1;
  for (const item of sel.split(',')) {
    const m = new RegExp(`^\\s*(${MON})?\\s*(\\d{1,2})\\s*(?:-\\s*(${MON})?\\s*(\\d{1,2}))?\\s*$`).exec(item);
    if (!m) return null;
    if (m[1]) month = MONTHS.indexOf(m[1]);
    if (month < 0) return null;
    // Přestupný rok, aby prošel i 29. únor; rozsah přes konec roku pokračuje lednem.
    const from = new Date(2024, month, +m[2]);
    if (from.getMonth() !== month) return null;
    let to = from;
    if (m[4]) {
      const toMonth = m[3] ? MONTHS.indexOf(m[3]) : month;
      to = new Date(toMonth < month ? 2025 : 2024, toMonth, +m[4]);
      if (to < from) return null;
      month = toMonth;
    }
    for (let d = new Date(from), guard = 0; d <= to && guard < 366; d.setDate(d.getDate() + 1), guard++) keys.push(dateKey(d));
  }
  return keys;
}

/**
 * @typedef {number[][][] & { ph?: number[][], dates?: Map<string, number[][]> }} Week
 *   pro každý den (Po=0) seznam intervalů v minutách; ph = státní svátky, dates = konkrétní data („12-24“), jen když jsou v OSM zapsané
 */

/**
 * @param {string} str hodnota opening_hours
 * @param {Date} [date] pro pravidla omezená na měsíce („May-Sep: …“)
 * @returns {Week | null}
 */
export function parseHours(str, date = new Date()) {
  if (!str) return null;
  let s = str
    .replace(/"[^"]*"/g, '') // komentáře
    .replace(/\s+/g, ' ')
    .replace(/[–—]/g, '-')
    .replace(/(\d)\s*h\b/g, '$1')
    // Častá odchylka od normy: anglické zkratky dnů („Mon-Thu: 7-20“), tečka v čase („08.00“)
    .replace(/\b(Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat|Sun)\b/g, (d) => d.slice(0, 2))
    .replace(new RegExp(`(${DAY_RE})\\s*:\\s+`, 'g'), '$1 ')
    .replace(/(^|[\s-])(\d{1,2})\.(\d{2})(?=$|[\s,;-])/g, '$1$2:$3')
    .trim();
  if (/^24\/7$/.test(s)) return Object.assign(DAYS.map(() => [[0, 1440]]), { ph: [[0, 1440]] });

  // Chybějící středník mezi pravidly: „…19:00, Sa-Su …“ nebo „…19:00 Sa-Su …“
  s = s.replace(new RegExp(`(\\d|off|closed)\\s*,?\\s+(?=(?:${DAY_RE}|${MON})\\b)`, 'g'), '$1; ');
  s = s.replace(new RegExp(`(\\d)\\s*,\\s*(?=(?:${DAY_RE}|${MON})\\b)`, 'g'), '$1; ');

  /** @type {Week} */
  const week = DAYS.map(() => []);
  let any = false;
  /** @param {string} body */
  const bodyTimes = (body) => {
    if (/^(off|closed)$/i.test(body)) return [];
    if (body === '24/7' || body === '00:00-24:00') return [[0, 1440]];
    return parseTimes(body);
  };
  for (let rule of s.split(';')) {
    rule = rule.trim();
    if (!rule) continue;
    // Pravidlo s konkrétním datem: výjimku („Dec 24 off“, „Dec 31 10:00-14:00“) zapamatujeme,
    // datovaný rozvrh („Jun 1 - Dec 31: Mo-Fr …“) neumíme, a hádat nebudeme.
    if (new RegExp(`^${MON}\\s*\\d{1,2}(?![\\d:.])`).test(rule)) {
      const dm = DATE_SEL_RE.exec(rule);
      const keys = dm && expandDates(dm[1]);
      const times = dm && keys && keys.length <= 31 ? bodyTimes(dm[2].trim()) : null;
      if (times) {
        week.dates ??= new Map();
        for (const k of keys) week.dates.set(k, times);
        continue;
      }
      if (/(?:^|\s)(off|closed)$/i.test(rule)) continue;
      return null;
    }
    const ms = MONTH_SEL_RE.exec(rule + ' ');
    if (ms) {
      any = true; // sezónní pravidlo mimo sezónu = zavřeno
      if (!monthMatches(ms[1].replace(/\s+/g, ''), date.getMonth())) continue;
      rule = rule.slice(ms[0].length).trim();
    }
    const m = new RegExp(`^(${DAY_RE}(?:\\s*[-,]\\s*${DAY_RE})*)?\\s*(.*)$`).exec(rule);
    if (!m) return null;
    const [, sel, rest] = m;
    let days;
    let holidays = false;
    if (sel) {
      const parsed = parseDays(sel);
      if (!parsed) return null;
      days = parsed.days;
      holidays = /\bPH\b/.test(sel);
    } else {
      days = new Set(DAYS.map((_, i) => i));
    }
    const times = bodyTimes(rest.trim());
    if (!times) return null;
    for (const d of days) week[d] = times; // pozdější pravidlo přebíjí dřívější
    if (holidays) week.ph = times;
    if (days.size) any = true;
  }
  if (s === '24/7') week.ph = [[0, 1440]];
  return any ? week : null;
}

const dayIndex = (date) => (date.getDay() + 6) % 7; // Po=0
const minutesOf = (date) => date.getHours() * 60 + date.getMinutes();

export const fmtMin = (m) => {
  m = ((m % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n, 12);

/**
 * Intervaly pro konkrétní den: zapsaná výjimka pro datum, pak svátek (jen když je v OSM „PH“), jinak den v týdnu.
 * @param {Week} week @param {Date} date
 */
export function timesOn(week, date) {
  const exc = week.dates?.get(dateKey(date));
  if (exc) return exc;
  if (week.ph && holidayName(date)) return week.ph;
  return week[dayIndex(date)];
}

/**
 * Je dnes svátek, a přitom pro něj podnik v OSM nic zapsané nemá? Pak platí běžný den v týdnu
 * (tak to říká specifikace opening_hours), ale ve skutečnosti to může být jinak.
 * @param {Week | null} week @returns {string | null} název svátku
 */
export function unlistedHoliday(week, date = new Date()) {
  const name = holidayName(date);
  if (!week || !name || week.ph || week.dates?.has(dateKey(date))) return null;
  return name;
}

/**
 * @param {Week | null} week
 * @returns {{open: boolean, soon?: boolean, until?: number, next?: {day: number, at: number}} | null}
 */
export function statusAt(week, date = new Date()) {
  if (!week) return null;
  const now = minutesOf(date);
  // dnešní intervaly + přesah z včerejška
  for (const [, b] of timesOn(week, addDays(date, -1))) {
    if (b > 1440 && now < b - 1440) return { open: true, until: b - 1440, soon: b - 1440 - now <= 30 };
  }
  for (const [a, b] of timesOn(week, date)) {
    if (now >= a && now < b) return { open: true, until: b, soon: b - now <= 30 };
  }
  // kdy se otevře příště
  for (let off = 0; off < 8; off++) {
    const starts = timesOn(week, addDays(date, off)).map(([a]) => a).filter((a) => off > 0 || a > now).sort((x, y) => x - y);
    if (starts.length) return { open: false, next: { day: off, at: starts[0] } };
  }
  return { open: false };
}

// Texty pro formatWeek / statusLabel v obou jazycích webu.
const TXT = {
  cs: {
    days: ['po', 'út', 'st', 'čt', 'pá', 'so', 'ne'],
    closed: 'zavřeno', nonstop: 'nonstop', daily: 'denně', pair: ', ',
    open247: 'Nonstop', closesAt: (t) => `Zavírá v ${t}`, openUntil: (t) => `Otevřeno do ${t}`, midnight: 'půlnoci',
    closedNow: 'Zavřeno', opens: (w) => `Zavřeno · otevře ${w}`, at: (t) => `v ${t}`, tomorrow: (t) => `zítra v ${t}`, dayAt: (d, t) => `${d} v ${t}`,
    publicHolidays: 'Státní svátky', monthsShort: [],
  },
  en: {
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    closed: 'closed', nonstop: 'open 24/7', daily: 'daily', pair: ', ',
    open247: 'Open 24/7', closesAt: (t) => `Closes at ${t}`, openUntil: (t) => `Open until ${t}`, midnight: 'midnight',
    closedNow: 'Closed', opens: (w) => `Closed · opens ${w}`, at: (t) => `at ${t}`, tomorrow: (t) => `tomorrow at ${t}`, dayAt: (d, t) => `${d} at ${t}`,
    publicHolidays: 'Public holidays', monthsShort: MONTHS,
  },
};

/**
 * Lidsky čitelný týden: „po–pá 8:00–18:00 · so 9:00–14:00 · ne zavřeno“ (en: „Mon–Fri 8:00–18:00 · …“).
 * Stejné po sobě jdoucí dny slučuje, celý týden stejně = „denně …“.
 */
export function formatWeek(week, lang = 'cs') {
  if (!week) return null;
  const T = TXT[lang] || TXT.cs;
  const txt = week.map((iv) =>
    !iv.length ? T.closed : iv.map(([a, b]) => (a === 0 && b >= 1440 ? T.nonstop : `${fmtMin(a)}–${fmtMin(b)}`)).join(', ')
  );
  if (txt.every((t) => t === txt[0])) return txt[0] === T.nonstop ? T.nonstop : `${T.daily} ${txt[0]}`;
  const parts = [];
  for (let i = 0; i < 7; ) {
    let j = i;
    while (j + 1 < 7 && txt[j + 1] === txt[i]) j++;
    const days = i === j ? T.days[i] : `${T.days[i]}${j === i + 1 ? T.pair : '–'}${T.days[j]}`;
    parts.push(`${days} ${txt[i]}`);
    i = j + 1;
  }
  return parts.join(' · ');
}

/**
 * Stav pro zobrazení: { cls: 'open' | 'soon' | 'closed', text }, nebo null, když doba není známa.
 */
export function statusLabel(week, now = new Date(), lang = 'cs') {
  if (!week) return null;
  const T = TXT[lang] || TXT.cs;
  const always = (d) => d.length === 1 && d[0][0] === 0 && d[0][1] >= 1440;
  if (week.every(always) && (!week.ph || always(week.ph)) && ![...(week.dates?.values() ?? [])].some((d) => !always(d))) return { cls: 'open', text: T.open247 };
  const s = statusAt(week, now);
  if (s.open) {
    if (s.soon) return { cls: 'soon', text: T.closesAt(fmtMin(s.until)) };
    return { cls: 'open', text: T.openUntil(s.until % 1440 === 0 ? T.midnight : fmtMin(s.until)) };
  }
  if (!s.next) return { cls: 'closed', text: T.closedNow };
  const at = fmtMin(s.next.at);
  const day = (dayIndex(now) + s.next.day) % 7;
  const when = s.next.day === 0 ? T.at(at) : s.next.day === 1 ? T.tomorrow(at) : T.dayAt(T.days[day], at);
  return { cls: 'closed', text: T.opens(when) };
}

/**
 * Výjimky zapsané v OSM jako řádky pod týdenní tabulku: státní svátky a konkrétní data.
 * @param {Week} week @returns {string[][]} [popisek, doba]
 */
export function exceptionRows(week, lang = 'cs') {
  const T = TXT[lang] || TXT.cs;
  const txt = (iv) => (!iv.length ? T.closed : iv.map(([a, b]) => (a === 0 && b >= 1440 ? T.nonstop : `${fmtMin(a)}–${fmtMin(b)}`)).join(', '));
  const rows = [];
  if (week.ph) rows.push([T.publicHolidays, txt(week.ph)]);
  const keys = [...(week.dates?.keys() ?? [])].map((k) => k.split('-').map(Number)).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  for (const [m, d] of keys) rows.push([lang === 'en' ? `${T.monthsShort[m - 1]} ${d}` : `${d}. ${m}.`, txt(week.dates.get(`${m}-${d}`))]);
  return rows;
}

// Zápis, kterému parser nerozumí, aspoň čitelně: místo „Mo-Fr 07:30-18:00; Su "dle domluvy"“
// řádky „po–pá 07:30–18:00“, „ne dle domluvy“. Obsah se nemění, jen se překládají zkratky OSM.
const RAW_DAYS = {
  cs: { Mo: 'po', Tu: 'út', We: 'st', Th: 'čt', Fr: 'pá', Sa: 'so', Su: 'ne', PH: 'svátky', SH: 'prázdniny' },
  en: { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'public holidays', SH: 'school holidays' },
};
const RAW_MONTHS_CS = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];

/** @returns {string[]} řádky k zobrazení */
export function humanizeHours(str, lang = 'cs') {
  const D = RAW_DAYS[lang] || RAW_DAYS.cs;
  return String(str)
    .split(/\s*(?:\|\||;)\s*/)
    .map((rule) =>
      rule
        .replace(/"([^"]*)"/g, '$1')
        .replace(/\b(Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat|Sun)\b/g, (d) => d.slice(0, 2))
        .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)\b/g, (d) => D[d])
        .replace(new RegExp(`\\b${MON}\\b`, 'g'), (m) => (lang === 'en' ? m : RAW_MONTHS_CS[MONTHS.indexOf(m)]))
        .replace(/\b(off|closed)\b/gi, lang === 'en' ? 'closed' : 'zavřeno')
        .replace(/\bopen\b/gi, lang === 'en' ? 'open' : 'otevřeno')
        .replace(/\s*-\s*/g, '–')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);
}
