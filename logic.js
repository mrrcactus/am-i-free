// All the thinking lives here: no screen code, no network, no hidden clock.
// Every function takes `now` (ms) and `tz`, so a server can run the same rules later.

const DAY = 864e5, MIN = 6e4;
export const DEFAULTS = { tz: 'America/New_York', dayStart: 540, dayEnd: 1380, hwMax: 240 };
export const HORIZON_DAYS = 120;

/* ---------- time ---------- */
const fmts = {};
const fmt = tz => fmts[tz] ||= new Intl.DateTimeFormat('en-US', {
  timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric' });
const pad = n => String(n).padStart(2, '0');
export const dn = key => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / DAY;
export const keyOf = n => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (key, n) => keyOf(dn(key) + n);
export const dow = key => (dn(key) + 4) % 7; // 0 = Sunday
export function wall(ms, tz) {
  const p = {};
  for (const x of fmt(tz).formatToParts(ms)) p[x.type] = +x.value;
  return { key: `${p.year}-${pad(p.month)}-${pad(p.day)}`, min: p.hour * 60 + p.minute, sec: p.second };
}
export function at(key, min, tz) {
  const guess = dn(key) * DAY + min * MIN;
  const off = t => { const w = wall(t, tz); return dn(w.key) * DAY + w.min * MIN - Math.floor(t / MIN) * MIN; };
  const first = guess - off(guess);
  return guess - off(first);
}

/* ---------- words ---------- */
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = key => MONTHS[+key.slice(5, 7) - 1];
export const dayName = key => DAYS[dow(key)];
export function clock(min) {
  min = Math.round(min);
  if (min % 1440 === 0) return 'midnight';
  if (min === 720) return 'noon';
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${h % 12 || 12}${m ? ':' + pad(m) : ''} ${h < 12 ? 'AM' : 'PM'}`;
}
export function dayLabel(key, today) {
  const d = dn(key) - dn(today);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d > 1 && d < 7) return dayName(key);
  return `${dayName(key).slice(0, 3)}, ${monthName(key).slice(0, 3)} ${+key.slice(8)}`;
}
export function hours(min) {
  if (min < 53) return `${Math.max(5, Math.round(min / 15) * 15 || 10)} minutes`;
  const h = Math.round(min / 30) / 2;
  return h === 1 ? '1 hour' : `${h} hours`;
}
export const capital = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- calendar feeds (iCalendar) ---------- */
const ZONES = { 'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago',
  'mountain standard time': 'America/Denver', 'pacific standard time': 'America/Los_Angeles', 'utc': 'UTC' };
function zone(id, fallback) {
  if (!id) return fallback;
  id = id.replace(/"/g, '');
  const mapped = ZONES[id.toLowerCase()] || id;
  try { fmt(mapped); return mapped; } catch { return fallback; }
}
function stamp(value, params, tz) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/.exec(value.trim());
  if (!m) return null;
  const key = `${m[1]}-${m[2]}-${m[3]}`;
  if (m[4] === undefined) return { key, min: 0, tz, allDay: true, ms: at(key, 0, tz) };
  const z = m[7] ? 'UTC' : zone(params.TZID, tz), min = +m[4] * 60 + +m[5];
  return { key, min, tz: z, allDay: false, ms: at(key, min, z) };
}
function length(v) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v || '');
  return m ? ((+m[1] || 0) * 10080 + (+m[2] || 0) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0)) * MIN : 0;
}
const text = v => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

function occurrences(ev, toMs, tz) {
  const r = Object.fromEntries(ev.rrule.toUpperCase().split(';').map(x => x.split('=')));
  const s = ev.start, s0 = dn(s.key), every = +r.INTERVAL || 1, out = [];
  const until = r.UNTIL && stamp(r.UNTIL, {}, s.tz);
  const last = Math.min(toMs, until ? (until.allDay ? at(until.key, 1439, s.tz) : until.ms) : Infinity);
  const by = r.BYDAY && r.BYDAY.split(',').map(x => {
    const m = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(x);
    return m && { n: +m[1] || 0, d: ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(m[2]) };
  }).filter(Boolean);
  const byMonth = r.BYMONTH && r.BYMONTH.split(',').map(Number);
  const byDate = r.BYMONTHDAY && r.BYMONTHDAY.split(',').map(Number);
  const week = n => Math.floor((n + 3) / 7); // weeks begin Monday
  const [y0, m0, d0] = s.key.split('-').map(Number);
  let left = +r.COUNT || Infinity;
  for (let n = s0; left > 0 && n - s0 < 9000; n++) {
    const key = keyOf(n), [y, m, d] = key.split('-').map(Number), wd = (n + 4) % 7;
    if (n * DAY > last + 2 * DAY) break;
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const nth = b => b.d === wd && (!b.n || (b.n > 0 ? Math.ceil(d / 7) === b.n : Math.ceil((dim - d + 1) / 7) === -b.n));
    const inMonth = () => by ? by.some(nth) && (!byDate || byDate.includes(d))
      : byDate ? byDate.some(x => x > 0 ? x === d : dim + 1 + x === d) : d === d0;
    let hit = false;
    if (r.FREQ === 'DAILY') hit = (n - s0) % every === 0 && (!by || by.some(b => b.d === wd));
    else if (r.FREQ === 'WEEKLY') hit = (week(n) - week(s0)) % every === 0 && (by ? by.some(b => b.d === wd) : wd === (s0 + 4) % 7);
    else if (r.FREQ === 'MONTHLY') hit = ((y - y0) * 12 + m - m0) % every === 0 && inMonth();
    else if (r.FREQ === 'YEARLY') hit = (y - y0) % every === 0 && (byMonth ? byMonth.includes(m) : m === m0) && inMonth();
    if (hit && byMonth && !byMonth.includes(m)) hit = false;
    if (!hit) continue;
    const ms = at(key, s.min, s.tz);
    if (ms > last) break;
    left--;
    out.push({ ms, key });
  }
  return out;
}

export function parseICS(raw, { now, tz, kind = 'calendar', source = '' }) {
  if (!/BEGIN:VCALENDAR/i.test(raw)) throw new Error('not a calendar');
  const from = now - 3 * DAY, to = now + HORIZON_DAYS * DAY, list = [];
  let ev = null, depth = 0;
  for (const line of raw.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const m = /^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*)(?:,"[^"]*")*)*):(.*)$/.exec(line);
    if (!m) continue;
    const name = m[1].toUpperCase(), v = m[3];
    if (name === 'BEGIN') { if (/^VEVENT$/i.test(v)) { ev = { ex: [] }; depth = 0; } else if (ev) depth++; continue; }
    if (name === 'END') { if (/^VEVENT$/i.test(v)) { if (ev && ev.start) list.push(ev); ev = null; } else if (ev) depth--; continue; }
    if (!ev || depth) continue;
    const params = {};
    for (const p of m[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:]*)/g)) params[p[1].toUpperCase()] = p[2];
    if (name === 'DTSTART') ev.start = stamp(v, params, tz);
    else if (name === 'DTEND') ev.end = stamp(v, params, tz);
    else if (name === 'DURATION') ev.dur = length(v);
    else if (name === 'UID') ev.uid = v;
    else if (name === 'SUMMARY') ev.title = text(v);
    else if (name === 'RRULE') ev.rrule = v;
    else if (name === 'RECURRENCE-ID') ev.recur = stamp(v, params, tz);
    else if (name === 'EXDATE') for (const x of v.split(',')) { const s = stamp(x, params, tz); if (s) ev.ex.push(s.ms); }
    else if (name === 'STATUS') ev.cancelled = /CANCELLED/i.test(v);
    else if (name === 'TRANSP' && /TRANSPARENT/i.test(v)) ev.soft = true;
    else if (name === 'X-MICROSOFT-CDO-BUSYSTATUS' && /FREE/i.test(v)) ev.soft = true;
  }
  const moved = {};
  for (const e of list) if (e.recur) (moved[e.uid] ||= new Set()).add(e.recur.ms);
  const events = [], tasks = [];
  for (const e of list) {
    if (e.cancelled) continue;
    const span = e.end ? e.end.ms - e.start.ms : e.dur || (e.start.allDay ? DAY : 0);
    const skip = new Set([...e.ex, ...(e.rrule && moved[e.uid] || [])]);
    const starts = e.rrule ? occurrences(e, to, tz) : [{ ms: e.start.ms, key: e.start.key }];
    for (const o of starts) {
      if (skip.has(o.ms) || o.ms + span < from || o.ms > to) continue;
      const title = e.title || 'Untitled';
      if (kind === 'canvas' && (e.start.allDay || span === 0)) {
        tasks.push(toTask(e.uid || title, title, e.start.allDay ? at(o.key, 1439, tz) : o.ms));
      } else if (span > 0 && !/^\s*\(academic dates\)/i.test(title)) {
        events.push({ id: `${e.uid || title}@${o.ms}`, title, start: o.ms, end: o.ms + span, allDay: e.start.allDay, soft: !!e.soft || e.start.allDay, noted: e.start.allDay && !e.soft, source });
      }
    }
  }
  return { events, tasks };
}

/* ---------- homework: what it is and how long it takes ---------- */
const TYPES = [
  ['reminder', /$^/, 15],
  ['lab report', /\blab\b|report/i, 180], ['exam', /\b(exam|test|midterm|final exam)\b/i, 180],
  ['quiz', /quiz/i, 45], ['project', /project|presentation|proposal|prototype/i, 240],
  ['essay', /essay|paper|draft/i, 180], ['problem set', /homework|\bhw\b|problem|pset|worksheet|assignment/i, 120],
  ['reading', /read|chapter/i, 45], ['discussion', /discussion|reflection|\bpost\b/i, 30],
  ['survey', /survey|spot|evaluation/i, 15], ['lecture', /lecture|\blec\b|video|module/i, 60]];
export function toTask(id, rawTitle, due) {
  const m = /\s*\[([^\]]+)\]\s*$/.exec(rawTitle), title = m ? rawTitle.slice(0, m.index) : rawTitle;
  const c = m && /^([A-Z]{2,5})[_ -]?(\d{4})/.exec(m[1]);
  return { id, title, course: c ? `${c[1]} ${c[2]}` : m ? m[1] : '', type: (TYPES.find(t => t[1].test(title)) || ['other'])[0], due };
}
export function estimate(task, logs) {
  const blend = (guess, xs) => (guess + xs.reduce((a, b) => a + b, 0)) / (1 + xs.length);
  const base = (TYPES.find(t => t[0] === task.type) || [0, 0, 60])[2];
  const kin = logs.filter(l => l.type === task.type), own = kin.filter(l => task.course && l.course === task.course);
  const min = blend(blend(base, kin.slice(-8).map(l => l.min)), own.slice(-8).map(l => l.min));
  const n = own.length || kin.length;
  // More padding while the guess is young.
  return { min, plan: Math.ceil(min * (n >= 5 ? 1.15 : 1.3) / 15) * 15, learned: n };
}

/* ---------- open time ---------- */
export function gaps(from, to, busy) {
  const out = []; let t = from;
  for (const b of busy.filter(b => b.end > from && b.start < to).sort((a, b) => a.start - b.start)) {
    if (b.start > t) out.push({ start: t, end: b.start });
    t = Math.max(t, b.end);
  }
  if (t < to) out.push({ start: t, end: to });
  return out;
}
// Fit unfinished homework into open time, earliest due date first.
export function fitHomework(data, extra = []) {
  const { now, tz, set } = data, today = wall(now, tz).key;
  const todo = data.tasks.filter(t => t.due > now && t.due < now + 14 * DAY).sort((a, b) => a.due - b.due);
  const busy = [...data.events.filter(e => !e.allDay), ...data.plans, ...extra], days = [], placed = [], short = [];
  for (let i = 0; i < 15 && todo.length; i++) {
    const key = addDays(today, i);
    const open = gaps(Math.max(now, at(key, set.dayStart, tz)), at(key, set.dayEnd, tz), busy).filter(g => g.end - g.start >= 30 * MIN);
    days.push({ key, open, left: set.hwMax });
  }
  for (const t of todo) {
    let need = Math.max(15, estimate(t, data.logs).plan - (t.spent || 0));
    for (const d of days) {
      for (const g of d.open) {
        const take = Math.floor(Math.min(need, d.left, (Math.min(g.end, t.due) - g.start) / MIN));
        if (take <= 0) continue;
        g.start += take * MIN; d.left -= take; need -= take;
        placed.push({ key: d.key, min: take, task: t });
      }
      if (need <= 0) break;
    }
    if (need > 0) short.push({ task: t, min: need });
  }
  return { placed, short, missing: short.reduce((a, s) => a + s.min, 0) };
}
function homeworkEffect(data, plan) {
  const before = fitHomework(data), after = fitHomework(data, [plan]);
  const squeezed = after.missing > before.missing + 5 && after.short.find(s => s.task.due > plan.start);
  const soon = after.placed.filter(p => p.task.due > plan.start && p.task.due < plan.end + 36 * 36e5);
  const byDay = {};
  for (const p of soon) byDay[p.key] = (byDay[p.key] || 0) + p.min;
  return { squeezed, days: Object.entries(byDay).map(([key, min]) => ({ key, min })) };
}
function homeworkLine(days, today) {
  if (!days.length) return '';
  const total = days.reduce((a, d) => a + d.min, 0);
  if (days.length > 2) return `Do about ${hours(total)} of homework between now and ${dayLabel(days[days.length - 1].key, today)}.`;
  return `Leave ${days.map(d => `about ${hours(d.min)} ${dayLabel(d.key, today)}`).join(' and ')} for homework.`;
}

/* ---------- understanding the question ---------- */
const PARTS = [[/breakfast/, 510, 600], [/brunch/, 630, 780], [/lunch/, 720, 810], [/dinner|supper/, 1080, 1230],
  [/morning/, 540, 720], [/afternoon/, 780, 1020], [/tonight|evening|night/, 1080, 1320]];
const nameOf = q => {
  const m = /\b(breakfast|brunch|lunch|dinner|supper|coffee|drinks|movies?|party|hike|gym|study|shopping|call|game|concert|date|hang ?out)\b/.exec(q);
  return m ? capital(m[1]) : 'Plans';
};
export function readQuestion(input, now, tz) {
  let q = ` ${input.toLowerCase().replace(/[?!.,](?=\s|$)/g, ' ').replace(/\b([ap])\.m\.?/g, '$1m')} `;
  const today = wall(now, tz).key, name = nameOf(q);
  let key = null, range = null, m;
  const cut = x => { q = q.replace(x, ' '); };
  const ahead = (mo, d) => {
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    let y = +today.slice(0, 4), k = `${y}-${pad(mo)}-${pad(d)}`;
    if (k < today) k = `${y + 1}-${pad(mo)}-${pad(d)}`;
    return keyOf(dn(k)) === k ? k : null;
  };
  if (m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/.exec(q)) {
    key = ahead(MONTHS.findIndex(x => x.toLowerCase().startsWith(m[1])) + 1, +m[2]); cut(m[0]);
  } else if (m = /\b(\d{1,2})\/(\d{1,2})\b/.exec(q)) { key = ahead(+m[1], +m[2]); cut(m[0]); }
  else if (m = /\bthe (\d{1,2})(?:st|nd|rd|th)\b/.exec(q)) {
    let [y, mo, d] = today.split('-').map(Number);
    if (+m[1] < d) mo = mo % 12 + 1;
    key = ahead(mo, +m[1]); cut(m[0]);
  }
  const monday = keyOf(dn(today) - (dow(today) + 6) % 7);
  if (/\bnext week\b/.test(q)) range = [addDays(monday, 7), addDays(monday, 13)];
  else if (/\bnext weekend\b/.test(q)) range = [addDays(monday, 12), addDays(monday, 13)];
  else if (/\bweekend\b/.test(q)) range = [addDays(monday, 5), addDays(monday, 6)];
  else if (/\bthis week\b/.test(q)) range = [today, addDays(monday, 6)];
  if (!key && /\b(today|tonight)\b/.test(q)) key = today;
  if (!key && /\b(tomorrow|tmrw|tmr)\b/.test(q)) key = addDays(today, 1);
  if (!key && !range && (m = /\b(next )?(sun|mon|tue|wed|thu|fri|sat)(?:s|r|rs|nes|ur)?(?:day)?\b/.exec(q))) {
    const d = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(m[2]);
    key = m[1] ? addDays(monday, 7 + (d + 6) % 7) : addDays(today, (d - dow(today) + 7) % 7);
  }
  let want = 120, start = null, end = null;
  if (m = /\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b/.exec(q)) { want = Math.max(15, Math.min(600, +m[1] * (m[2][0] === 'h' ? 60 : 1))); cut(m[0]); }
  const late = /dinner|evening|night/.test(q);
  const toMin = (h, mm, ap) => {
    h = +h; if (h > 23 || +mm > 59) return null;
    if (ap) h = h % 12 + (ap === 'pm' ? 12 : 0); else if (h >= 1 && h <= (late ? 11 : 8)) h += 12;
    return h * 60 + (+mm || 0);
  };
  if (m = /\b(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:-|–|to|until|till)\s*(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/.exec(q)) {
    end = toMin(m[4], m[5], m[6]); start = toMin(m[1], m[2], m[3] || (m[6] && +m[1] <= +m[4] && +m[1] !== 12 && +m[4] !== 12 ? m[6] : undefined));
    if (end !== null && start !== null && end <= start) end = end + 720 > start && end < 720 ? end + 720 : end + 1440;
  } else if (m = /\b(at|around|after|from|by|before)\s+(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b|\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b|\b(\d{1,2}):(\d\d)\b/.exec(q)) {
    const t = toMin(m[2] || m[5] || m[8], m[3] || m[6] || m[9], m[4] || m[7]);
    if (t !== null) {
      if (m[1] === 'before') { start = Math.max(600, t - 240); end = t; if (end <= start) start = t - want; }
      else { start = t; end = m[1] === 'after' ? Math.max(t + 60, 1320) : t + want; }
    }
  } else if (/\bnoon\b/.test(q)) { start = 720; end = 720 + want; }
  const part = PARTS.find(p => p[0].test(q));
  if (start === null && part) { start = part[1]; end = part[2]; }
  const timed = start !== null && end !== null;
  const asksWhen = /\bwhen\b|\bwhat (day|time|date)|\bwhich (day|time)|\bbest (day|time|date)/.test(q);
  if (key && !(asksWhen && timed)) return { kind: 'day', key, name, whole: !timed, start: timed ? start : 600, end: timed ? end : 1320 };
  if (key) range = [key, key];
  if (!range && !asksWhen && !timed && !/\bfree\b|\bavailable\b|\bopen\b/.test(q) && name === 'Plans') return { kind: 'unclear' };
  return { kind: 'when', name, range, want: part && timed ? Math.min(want, end - start) : want, start: timed ? start : 600, end: timed ? Math.max(end, start + want) : 1320, timed };
}

// A due date mentioned in an email, or null.
export function mailDate(body, now, tz) {
  const m = /\b(?:by|due|due on|before|deadline(?: is)?:?)\s+((?:\S+\s*){1,5})/i.exec(body.replace(/\b(by|due|before)\s+(by|on)\b/gi, '$1'));
  const q = m && readQuestion(m[1], now, tz);
  return q && q.kind === 'day' && dn(q.key) - dn(wall(now, tz).key) < 120 ? q.key : null;
}

/* ---------- answers ---------- */
// data = { now, tz, set, events, tasks, plans, logs }
const spanText = (a, b, tz) => {
  const x = clock(wall(a, tz).min), y = clock(wall(b, tz).min);
  return x.slice(-2) === y.slice(-2) && /[AP]M$/.test(x) ? `${x.slice(0, -3)} to ${y}` : `${x} to ${y}`;
};
export const rangeText = spanText;
// Everything on one day, all-day things first. A plan and its own calendar event count once.
export function onDay(data, key) {
  const { tz } = data, a = at(key, 0, tz), b = at(addDays(key, 1), 0, tz);
  const plans = data.plans.filter(p => !data.events.some(e => e.start === p.start && e.title === p.name)).map(p => ({ ...p, title: p.name }));
  return [...data.events, ...plans].filter(e => e.start < b && e.end > a)
    .map(e => ({ title: e.title, start: e.start, end: e.end, allDay: !!e.allDay || (e.start <= a && e.end >= b), from: e.start < a ? '' : clock(wall(e.start, tz).min), to: e.end > b ? '' : clock(wall(e.end, tz).min) }))
    .sort((x, y) => y.allDay - x.allDay || x.start - y.start);
}
export function busyness(data, key) {
  const { tz } = data, a = at(key, 600, tz), b = at(key, 1320, tz);
  const open = gaps(a, b, [...data.events.filter(e => !e.allDay), ...data.plans]).reduce((s, g) => s + g.end - g.start, 0);
  const hw = fitHomework(data).placed.filter(p => p.key === key).reduce((s, p) => s + p.min, 0);
  return Math.max(0, Math.min(1, 1 - (open - hw * MIN) / (b - a)));
}
export function answerDay(data, q) {
  const { now, tz } = data, today = wall(now, tz).key, out = { key: q.key, name: q.name, busy: busyness(data, q.key) };
  if (dn(q.key) - dn(today) > HORIZON_DAYS - 2) return { ...out, verdict: 'unknown', head: 'Too far off', line: 'I can see about four months ahead.' };
  const from = at(q.key, q.start, tz), to = at(q.key, q.end, tz), start = Math.max(from, now);
  if (to <= now + 15 * MIN) return { ...out, verdict: 'unknown', head: 'That time has passed', line: 'Try a later time or another day.' };
  const all = [...data.events, ...data.plans.filter(p => !data.events.some(e => e.start === p.start && e.title === p.name)).map(p => ({ ...p, title: p.name, plan: true }))].filter(e => e.start < to && e.end > start);
  const hard = all.filter(e => !e.soft), soft = all.filter(e => e.soft && !e.allDay), noted = all.filter(e => e.noted);
  const why = [...hard, ...soft, ...noted].map(e => ({ title: e.title, when: e.allDay ? 'all day' : spanText(e.start, e.end, tz) }));
  const open = gaps(start, to, [...hard, ...soft]).filter(g => g.end - g.start >= 90 * MIN);
  if (q.whole) {
    const big = [...open].sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
    if (!big) return { ...out, verdict: 'no', head: 'Not really', line: `${capital(dayLabel(q.key, today))} is pretty full.`, why };
    const block = { start: Math.max(big.start, big.end - 180 * MIN), end: big.end }, hw = homeworkEffect(data, block);
    if (hw.squeezed) return { ...out, verdict: 'tight', head: 'Better not', line: `You need that time for homework due ${dayLabel(wall(hw.squeezed.task.due, tz).key, today)}.`, why };
    const times = open.map(g => g.start <= start && g.end >= to ? '' : g.start <= start ? `until ${clock(wall(g.end, tz).min)}` : g.end >= to ? `after ${clock(wall(g.start, tz).min)}` : spanText(g.start, g.end, tz)).filter(Boolean);
    const plan = { start: block.start, end: Math.min(block.end, block.start + 120 * MIN) };
    return { ...out, verdict: times.length ? 'partly' : 'yes', head: times.length ? 'Partly' : 'Yes', plan, why,
      line: [times.length ? `You're free ${times.join(', and ')}.` : `${capital(dayLabel(q.key, today))} is open.`, homeworkLine(hw.days, today)].filter(Boolean).join(' ') };
  }
  const plan = { start, end: to };
  if (hard.length) {
    const s = Math.min(...hard.map(e => e.start)), e = Math.max(...hard.map(e => e.end));
    const near = gaps(Math.max(now, at(q.key, 600, tz)), at(q.key, 1320, tz), [...hard, ...soft, ...data.events.filter(x => !x.allDay), ...data.plans]).filter(g => g.end - g.start >= Math.min(120 * MIN, to - from));
    const next = near.find(g => g.start >= e) || near[near.length - 1];
    return { ...out, verdict: 'no', head: 'Not then', why,
      line: `You have ${hard.length > 1 ? 'things' : 'something'} from ${spanText(s, e, tz)}.${next ? ` You're free ${spanText(next.start, next.end, tz)} that day.` : ''}` };
  }
  const hw = homeworkEffect(data, plan);
  if (hw.squeezed) return { ...out, verdict: 'tight', head: 'Better not', plan, why, line: `You need that time for homework due ${dayLabel(wall(hw.squeezed.task.due, tz).key, today)}.` };
  if (soft.length) return { ...out, verdict: 'partly', head: 'Maybe', plan, why, line: `There's something from ${spanText(soft[0].start, soft[0].end, tz)} that your calendar marks as free time. Does it count?` };
  return { ...out, verdict: 'yes', head: 'Yes', plan, why, line: homeworkLine(hw.days, today) || `Nothing is in the way ${dayLabel(q.key, today)}.` };
}
export function bestTimes(data, q = {}) {
  const { now, tz } = data, today = wall(now, tz).key, want = (q.want || 120) * MIN;
  const first = q.range ? (q.range[0] < today ? today : q.range[0]) : today, last = q.range ? q.range[1] : addDays(today, 9);
  const busy = [...data.events.filter(e => !e.allDay), ...data.plans].map(e => ({ start: e.start - 15 * MIN, end: e.end + 15 * MIN }));
  const found = [];
  for (let key = first; key <= last; key = addDays(key, 1)) {
    const weekend = [0, 6].includes(dow(key)), aim = at(key, q.aim ?? (q.timed ? q.start : weekend ? 840 : 1080), tz);
    const a = Math.max(at(key, q.start ?? 600, tz), Math.ceil((now + 60 * MIN) / (30 * MIN)) * 30 * MIN), b = at(key, q.end ?? 1320, tz);
    let best = null;
    for (const g of gaps(a, b, busy)) {
      if (g.end - g.start < want) continue;
      let s = Math.ceil(g.start / (30 * MIN)) * 30 * MIN;
      s = Math.min(Math.max(s, aim), Math.floor((g.end - want) / (30 * MIN)) * 30 * MIN);
      if (s < g.start) continue;
      const miss = Math.abs(s - aim) / 36e5;
      if (!best || miss < best.miss) best = { key, start: s, end: s + want, open: g, miss };
    }
    if (!best) continue;
    const hw = homeworkEffect(data, best);
    if (hw.squeezed) continue;
    best.busy = busyness(data, key);
    best.score = -best.miss * .6 - best.busy * 3 - hw.days.reduce((x, d) => x + d.min, 0) / 120 - (dn(key) - dn(today)) * .12;
    found.push(best);
  }
  return found.sort((x, y) => y.score - x.score).slice(0, 3);
}

/* ---------- watching saved plans ---------- */
const words = s => new Set(s.toLowerCase().match(/[a-z]{4,}/g) || []);
export function checkPlans(data) {
  const { now, tz } = data, today = wall(now, tz).key, alerts = [];
  for (const p of data.plans) {
    if (p.end < now) continue;
    const others = { ...data, plans: data.plans.filter(x => x !== p) };
    const mine = words(p.name), same = e => (p.ignore || []).includes(e.id) || [...words(e.title)].some(w => mine.has(w) && w !== 'plans');
    const hit = data.events.find(e => !e.soft && !same(e) && e.start < p.end && e.end > p.start);
    let reason = '', sig = '';
    if (hit) { reason = `Something new is on your calendar from ${spanText(hit.start, hit.end, tz)}.`; sig = `e:${hit.id}:${hit.end}`; }
    else {
      const sq = homeworkEffect({ ...others, events: data.events.filter(e => !same(e)) }, p).squeezed;
      if (sq) { reason = `Homework due ${dayLabel(wall(sq.task.due, tz).key, today)} now needs that time.`; sig = `h:${sq.task.id}`; }
    }
    if (!sig || (p.accepted || []).includes(sig)) continue;
    const move = bestTimes({ ...others }, { want: Math.min(240, (p.end - p.start) / MIN), aim: wall(p.start, tz).min })[0];
    alerts.push({ plan: p, sig, eventId: hit && hit.id, reason, move, head: `${p.name} ${dayLabel(wall(p.start, tz).key, today)} may not work` });
  }
  return alerts;
}
