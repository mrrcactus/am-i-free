import * as L from './logic.js';
import { shapes } from './shapes.js';

/* ---------- saved on this device ---------- */
const KEY = 'amifree.v1';
const blank = { feeds: [], bridge: null, sample: false, done: {}, spent: {}, logs: [], own: [], mail: {}, plans: [], timer: null, set: {} };
// The preview page runs on made-up data and never touches what's saved here.
const DEMO = document.documentElement.hasAttribute('data-demo');
let S = blank;
if (DEMO) S = { ...blank, sample: true }; else try { S = { ...blank, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { /* start fresh */ }
const save = () => DEMO || localStorage.setItem(KEY, JSON.stringify(S));
const tz = L.DEFAULTS.tz;
let live = { events: [], tasks: [], mail: [], trouble: [], at: 0 }, loading = false;
let view = { tab: 'free' }, drag = null;

const today = () => L.wall(Date.now(), tz).key;
const connected = () => S.sample || S.bridge || S.feeds.length;
const data = () => ({ now: Date.now(), tz, set: { ...L.DEFAULTS, ...S.set }, logs: S.logs, plans: S.plans, events: live.events,
  tasks: [...live.tasks, ...S.own].filter(t => !S.done[t.id]).map(t => ({ ...t, spent: S.spent[t.id] || 0 })) });

/* ---------- small helpers ---------- */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return el;
}
let noteTimer;
function note(msg) { const n = document.getElementById('note'); n.textContent = msg; clearTimeout(noteTimer); noteTimer = setTimeout(() => { n.textContent = ''; }, 6000); }
const link = (label, fn) => h('button', { class: 'link', type: 'button', onclick: fn }, label);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random());
const when = (a, b) => `${L.capital(L.dayLabel(L.wall(a, tz).key, today()))}, ${L.rangeText(a, b, tz)}`;

/* ---------- calendars ---------- */
async function bridge(action, more = {}) {
  // text/plain keeps this a simple request, which is what Google's script pages accept.
  const r = await fetch(S.bridge.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ key: S.bridge.key, action, ...more }) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'refused');
  return j;
}
async function readFeed(url) {
  if (S.bridge) return (await bridge('ics', { url })).text;
  const r = await fetch('feeds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
  if (!r.ok) throw new Error((await r.text()).slice(0, 120) || 'no answer');
  return r.text();
}
function sample() {
  const t = today(), e = (d, a, b, title, o = {}) => ({ id: `s${d}-${a}`, title, start: L.at(L.addDays(t, d), a * 60, tz), end: L.at(L.addDays(t, d), b * 60, tz), source: 'Sample', ...o });
  const k = (id, title, d, m = 1439) => L.toTask(id, title, L.at(L.addDays(t, d), m, tz));
  return { events: [e(0, 11, 12.25, 'Biology'), e(0, 18, 19, 'Volleyball'), e(1, 12.5, 13.75, 'Art history'), e(1, 17, 21, 'Lab session'), e(2, 10, 12, 'Study group'), e(3, 9.5, 21.5, 'Family day'), e(4, 13, 14, 'Call'), e(5, 18, 19.5, 'Volleyball')],
    tasks: [k('s1', 'Homework 7 [BIO_1000_1]', 1), k('s2', 'Lab 4 report [ART_1000_1]', 4), { ...k('s3', 'Pick up package', 0, 1020), type: 'reminder' }], mail: [{ id: 'm1', subject: 'RSVP for the design showcase', from: 'Design Club', preview: 'Please respond by Friday so we can plan seating.' }], trouble: [], at: Date.now() };
}
async function refresh(quiet) {
  if (loading) return; loading = true;
  if (S.sample) live = sample();
  else if (connected()) {
    const next = { events: [], tasks: [], mail: [], trouble: [], at: Date.now() };
    const add = r => { next.events.push(...r.events); next.tasks.push(...r.tasks); };
    const jobs = S.feeds.map(async f => {
      try { add(L.parseICS(await readFeed(f.url), { now: Date.now(), tz, kind: f.kind, source: f.name })); } catch { next.trouble.push(f.name); }
    });
    if (S.bridge) jobs.push((async () => {
      try {
        const r = await bridge('read', { plans: S.plans.filter(p => p.end > Date.now()).map(({ name, start, end, eventId, ignore, accepted }) => ({ name, start, end, eventId, ignore, accepted })), skipCanvas: S.feeds.some(f => f.kind === 'canvas') });
        add({ events: r.events, tasks: r.homework.map(t => L.toTask(t.id, t.title, t.due)) });
        next.mail = r.mail || [];
        next.trouble.push(...(r.trouble || []));
        // Follow plans that were moved or deleted in Google Calendar itself.
        S.plans = S.plans.filter(p => {
          if (!p.eventId || p.end < Date.now()) return true;
          const e = r.events.find(x => x.id.split('@')[0] === p.eventId.split('@')[0]);
          if (e) Object.assign(p, { start: e.start, end: e.end, eventId: e.id, ignore: [...new Set([...(p.ignore || []), e.id])] });
          return e;
        });
      } catch { next.trouble.push('Google Calendar'); }
    })());
    await Promise.all(jobs);
    live = next;
  }
  S.plans = S.plans.filter(p => p.end > Date.now() - 864e5);
  const old = Date.now() - 60 * 864e5;
  for (const m of [S.done, S.mail]) for (const k in m) if (m[k] < old) delete m[k];
  save();
  loading = false;
  if (!(quiet && document.activeElement?.matches('input,select'))) draw();
}

/* ---------- Free ---------- */
const tone = v => { document.body.dataset.tone = v; const m = document.querySelector('meta[name=theme-color]'); m.content = getComputedStyle(document.body).backgroundColor; };
function stage(key, full) {
  const old = document.querySelector('.stage svg'), list = shapes(full);
  let svg = old;
  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 400 360'); svg.setAttribute('preserveAspectRatio', 'xMaxYMid slice'); svg.setAttribute('aria-hidden', 'true');
    for (const s of list) { const p = document.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('d', s.d); p.style.fill = s.fill; p.style.transform = s.transform; svg.append(p); }
  } else requestAnimationFrame(() => requestAnimationFrame(() => list.forEach((s, i) => { svg.children[i].style.transform = s.transform; })));
  return h('div', { class: 'stage' }, svg, h('div', { class: 'when' }, h('span', { class: 'num' }, String(+key.slice(8))), h('span', {}, L.dayName(key), h('br'), L.monthName(key))));
}
// With a calendar missing, never give a confident yes.
const sure = a => live.trouble.length && a.verdict !== 'no' && a.verdict !== 'unknown' ? { ...a, verdict: 'partly', head: "I can't be sure", line: `From what I can see: ${a.line}` } : a;
function ask(q) {
  const r = L.readQuestion(q, Date.now(), tz); view = { tab: 'free', q };
  if (r.kind === 'unclear') view.say = { key: today(), busy: .1, verdict: 'unknown', head: 'Which day?', line: 'Try "dinner Friday", "Saturday after 3" or "when am I free next week".' };
  else if (r.kind === 'day') view.say = sure(L.answerDay(data(), r));
  else view.picks = { q: r, list: L.bestTimes(data(), r) };
  draw();
}
const caution = () => live.trouble.length ? h('p', {}, `I couldn't reach ${live.trouble.join(' or ')}, so double-check this one.`) : null;
function week(sel) {
  return h('div', { class: 'week', role: 'group', 'aria-label': 'Pick a day' }, [...Array(7)].map((_, i) => {
    const k = L.addDays(today(), i);
    return h('button', { type: 'button', 'aria-pressed': String(k === sel), 'aria-label': `${L.dayName(k)} ${+k.slice(8)}`, onclick: () => {
      view = { tab: 'free', say: sure(L.answerDay(data(), { kind: 'day', key: k, whole: true, start: 600, end: 1320, name: 'Plans' })) }; draw(); } }, L.dayName(k).slice(0, 3), h('b', {}, String(+k.slice(8))));
  }));
}
function askForm(short) {
  const box = h('input', { id: 'q', name: 'q', placeholder: 'Dinner Friday?', autocomplete: 'off', enterkeyhint: 'go', 'aria-label': 'Ask about a time', value: short ? '' : view.q || '' });
  return [h('form', { class: 'ask', onsubmit: e => { e.preventDefault(); if (box.value.trim()) { box.blur(); ask(box.value.trim()); } } }, box, h('button', { class: 'solid' }, 'Ask')),
    h('div', { class: 'any' }, !short && link('When am I free?', () => ask('When am I free?')))];
}
function confirmPlan() {
  const p = view.keep, key = L.wall(p.start, tz).key, hhmm = ms => { const m = L.wall(ms, tz).min; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const name = h('input', { id: 'pname', value: p.name === 'Plans' ? '' : p.name, placeholder: 'Dinner with friends', autocomplete: 'off' });
  const a = h('input', { id: 'pstart', type: 'time', value: hhmm(p.start), required: true }), b = h('input', { id: 'pend', type: 'time', value: hhmm(p.end), required: true });
  const err = h('p', { class: 'warn', role: 'alert' });
  tone('yes');
  return h('div', { class: 'free' }, stage(key, L.busyness(data(), key)), h('form', { class: 'say stack', onsubmit: e => {
    e.preventDefault();
    const m = x => { const [H, M] = x.value.split(':').map(Number); return H * 60 + M; };
    let end = m(b); if (end <= m(a)) end += 1440;
    if (end - m(a) > 720) { err.textContent = 'The end time looks earlier than the start.'; return; }
    keepPlan({ ...p, name: name.value.trim() || 'Plans', start: L.at(key, m(a), tz), end: L.at(key, end, tz) }, e.submitter);
  } }, h('label', { for: 'pname' }, 'What is it?', name), h('div', { class: 'two' }, h('label', { for: 'pstart' }, 'Starts', a), h('label', { for: 'pend' }, 'Ends', b)), err,
    h('button', { class: 'solid' }, p.old ? 'Move it in Google Calendar' : 'Add to Google Calendar'), link('Go back', () => { view = view.back; draw(); })));
}
async function keepPlan(p, btn) {
  const old = S.plans.find(x => x.id === p.old), plan = { id: old ? old.id : uid(), name: p.name, start: p.start, end: p.end };
  let msg = 'Saved (sample data, so nothing was sent to Google).';
  if (S.bridge && !S.sample) {
    btn.disabled = true; btn.textContent = 'Adding';
    try { const r = await bridge('add', { name: p.name, start: p.start, end: p.end, replaces: old && old.eventId }); plan.eventId = r.id; plan.ignore = [r.id]; msg = old ? 'Moved in Google Calendar.' : 'Added to Google Calendar.'; }
    catch { btn.disabled = false; btn.textContent = 'Try again'; note("Google Calendar didn't answer, so nothing was added."); return; }
  } else if (!S.sample) {
    const z = ms => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
    window.open(`https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(p.name)}&dates=${z(p.start)}/${z(p.end)}`, '_blank', 'noopener');
    msg = old ? 'Press Save in Google Calendar, then delete the old one there.' : 'Press Save in the Google Calendar page that opened.';
  }
  S.plans = [...S.plans.filter(x => x.id !== plan.id), plan]; save();
  view = { tab: 'free', say: { key: L.wall(p.start, tz).key, busy: L.busyness(data(), L.wall(p.start, tz).key), verdict: 'yes', head: "It's a plan", line: `${p.name}. ${when(p.start, p.end)}. I'll tell you if something gets in the way.` } };
  draw(); note(msg); if (S.bridge && !S.sample) refresh(true);
}
const hush = () => { document.getElementById('note').textContent = ''; };
const keep = (name, start, end, old) => { hush(); view = { tab: 'free', keep: { name, start, end, old }, back: view }; draw(); };
function alertView(a) {
  const key = L.wall(a.plan.start, tz).key;
  tone('partly');
  const accept = extra => { Object.assign(a.plan, extra); save(); draw(); };
  return h('div', { class: 'free' }, stage(key, .9), h('div', { class: 'say' }, h('h1', {}, a.head), h('p', {}, a.reason, a.move ? ` ${when(a.move.start, a.move.end)} is open instead.` : ''),
    h('div', { class: 'acts' }, a.move && link('Move it', () => keep(a.plan.name, a.move.start, a.move.end, a.plan.id)), link('Keep it anyway', () => accept({ accepted: [...(a.plan.accepted || []), a.sig] })),
      a.eventId && link("That's the same plan", () => accept({ ignore: [...(a.plan.ignore || []), a.eventId] })), link('Drop it', () => { S.plans = S.plans.filter(p => p !== a.plan); save(); draw(); note('Dropped here. Delete it from Google Calendar too if you added it.'); }))));
}
function free() {
  if (view.keep) return confirmPlan();
  if (!connected()) {
    tone('yes');
    return h('div', { class: 'free' }, stage(today(), .15), h('div', { class: 'say' }, h('h1', {}, "I can't see your calendar yet"), h('p', {}, 'Connect it once and I can answer "am I free?" without showing you a list.'),
      h('div', { class: 'acts' }, h('button', { class: 'solid', onclick: () => go('setup') }, 'Connect a calendar'), link('Try it with sample data', () => { S.sample = true; save(); refresh(); }))));
  }
  if (!live.at) { tone('yes'); return h('div', { class: 'free' }, stage(today(), .15), h('div', { class: 'say' }, h('h1', {}, 'Checking your calendar'))); }
  const alert = !view.say && !view.picks && L.checkPlans(data())[0];
  if (alert) return alertView(alert);
  if (view.picks) {
    tone('yes'); const { list, q } = view.picks;
    return h('div', { class: 'free picksview' }, h('div', { class: 'say' }, h('h1', {}, list.length ? 'Your best times' : 'Nothing good there'), !list.length && h('p', {}, 'That stretch is full once homework is counted. Try next week.'), caution()),
      h('ul', { class: 'picks' }, list.map(b => h('li', {}, h('button', { type: 'button', onclick: () => keep(q.name, b.start, b.end) }, h('span', { class: 'n' }, String(+b.key.slice(8))),
        h('span', {}, h('b', {}, L.capital(L.dayLabel(b.key, today()))), `Best at ${L.clock(L.wall(b.start, tz).min)}`, h('br'), `Open ${L.rangeText(b.open.start, b.open.end, tz)}`))))), askForm(true));
  }
  const s = view.say || { key: today(), busy: .15, verdict: 'yes', head: 'Am I free?', line: 'Tap a day, or ask about a time.' };
  tone(s.verdict === 'unknown' ? 'yes' : s.verdict);
  const why = view.why && s.why && h('p', {}, s.why.map(w => `${w.title}, ${w.when}`).join('. '));
  return h('div', { class: 'free' }, stage(s.key, s.busy), h('div', { class: 'say', 'aria-live': 'polite' }, h('h1', {}, s.head), h('p', {}, s.line), view.say && caution(), why,
    h('div', { class: 'acts' }, s.plan && link('Make a plan', () => keep(s.name, s.plan.start, s.plan.end)), s.why?.length > 0 && !view.why && link("What's there?", () => { view.why = true; draw(); }))), week(view.say && s.key), askForm());
}

/* ---------- Today ---------- */
const eventRow = e => h('li', { class: !e.allDay && e.start <= Date.now() && e.end > Date.now() ? 'now' : null }, h('time', {}, e.allDay ? 'All day' : e.from ? L.capital(e.from) : 'Earlier'),
  h('div', {}, h('b', {}, e.title), !e.allDay && h('small', {}, e.to ? `until ${e.to}` : 'into the next day')));
const missing = () => [!connected() && h('p', {}, 'Connect a calendar in Set up to fill this in.'), S.sample && h('p', {}, 'This is sample data.'), live.trouble.length > 0 && h('p', { class: 'bad' }, `Couldn't reach ${live.trouble.join(' or ')}. Something may be missing.`)];
function todayView() {
  tone('paper');
  const d = data(), t = today(), b = L.at(L.addDays(t, 1), 0, tz), now = Date.now();
  const ev = L.onDay(d, t);
  const late = d.tasks.filter(x => x.due <= now && x.due > now - 3 * 864e5), due = d.tasks.filter(x => x.due > now && x.due < b);
  const doToday = new Set(L.fitHomework(d).placed.filter(p => p.key === t).map(p => p.task.id));
  const ahead = d.tasks.filter(x => x.due >= b && doToday.has(x.id)).sort((x, y) => x.due - y.due).slice(0, 2);
  const task = x => {
    const est = L.estimate(x, S.logs), on = S.timer?.id === x.id, open = view.task === x.id;
    const spent = (S.spent[x.id] || 0) + (on ? (now - S.timer.at) / 6e4 : 0);
    const stop = () => { if (S.timer) { S.spent[S.timer.id] = (S.spent[S.timer.id] || 0) + Math.round((Date.now() - S.timer.at) / 6e4); S.timer = null; } };
    const finish = min => { stop(); S.done[x.id] = Date.now(); if (min && x.type !== 'reminder') S.logs.push({ type: x.type, course: x.course, min, at: Date.now() }); save(); view = { tab: 'today' }; draw(); note(min ? `Got it, ${L.hours(min)}. I'll use that next time.` : 'Done.'); };
    const dueText = L.wall(x.due, tz).key === t ? L.clock(L.wall(x.due, tz).min).replace('11:59 PM', 'Tonight') : L.capital(L.dayLabel(L.wall(x.due, tz).key, t));
    return h('li', { class: on ? 'now' : null }, h('time', {}, dueText), h('div', {}, h('b', {}, x.title), h('small', {}, x.type === 'reminder' ? 'Quick thing' : [x.course, on ? `${Math.floor(spent)} min so far` : `about ${L.hours(est.min)}`].filter(Boolean).join(', '))),
      h('div', { class: 'open' }, open ? [h('p', {}, 'How long did it take?'), h('div', { class: 'acts' }, spent >= 5 && link(`${Math.round(spent)} min`, () => finish(Math.round(spent))), [30, 60, 90, 120, 180, 240].map(m => link(L.hours(m), () => finish(m))), link('Not sure', () => finish(0)))]
        : h('div', { class: 'acts' }, link('Done', () => { if (x.type === 'reminder') finish(0); else { view.task = x.id; draw(); } }), x.type !== 'reminder' && link(on ? 'Pause' : 'Start timer', () => { if (on) stop(); else { stop(); S.timer = { id: x.id, at: Date.now() }; } save(); draw(); }))));
  };
  const mails = (live.mail || []).filter(m => !S.mail[m.id]).slice(0, 3);
  const mailRow = m => {
    const by = h('input', { type: 'date', 'aria-label': `When is "${m.subject}" due?`, value: L.mailDate(`${m.subject}. ${m.preview}`, now, tz) || t, min: t });
    const settle = add => { S.mail[m.id] = Date.now(); if (add) S.own.push({ ...L.toTask(`mail-${m.id}`, m.subject, L.at(by.value || t, 1439, tz)), type: 'reminder' }); save(); draw(); };
    return h('li', {}, h('time', {}, 'Email'), h('div', {}, h('b', {}, m.subject || 'No subject'), h('small', {}, m.from)), h('div', { class: 'open' }, by, h('div', { class: 'acts' }, link('Add it', () => settle(true)), link('Ignore', () => settle(false)))));
  };
  const title = h('input', { id: 'tt', required: true, autocomplete: 'off' }), day = h('input', { id: 'td', type: 'date', value: t, min: t, required: true });
  return h('div', { class: 'page' }, h('h1', {}, `${L.dayName(t)} ${+t.slice(8)}`), missing(),
    h('h2', {}, 'Happening'), ev.length ? h('ul', { class: 'rows' }, ev.map(e => h('li', { class: e.start <= now && e.end > now && !e.allDay ? 'now' : null }, h('time', {}, e.allDay ? 'All day' : L.capital(L.clock(L.wall(e.start, tz).min))), h('div', {}, h('b', {}, e.title), !e.allDay && h('small', {}, `until ${L.clock(L.wall(e.end, tz).min)}`))))) : h('p', {}, 'Nothing on the calendar.'),
    h('h2', {}, 'To do'), due.length ? h('ul', { class: 'rows' }, due.map(task)) : h('p', {}, 'Nothing is due today.'),
    ahead.length > 0 && [h('h2', {}, 'Good day to start'), h('ul', { class: 'rows' }, ahead.map(task))],
    mails.length > 0 && [h('h2', {}, 'From your email'), h('p', {}, 'These might need something from you.'), h('ul', { class: 'rows' }, mails.map(mailRow))],
    late.length > 0 && [h('h2', {}, 'Did you finish these?'), h('ul', { class: 'rows' }, late.map(task))],
    h('details', {}, h('summary', {}, 'Add something'), h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); S.own.push(L.toTask(uid(), title.value.trim(), L.at(day.value, 1439, tz))); save(); draw(); } }, h('label', { for: 'tt' }, 'What needs doing?', title), h('label', { for: 'td' }, 'By when?', day), h('button', { class: 'solid' }, 'Add'))));
}

/* ---------- Week ---------- */
function weekView() {
  tone('paper');
  const d = data(), t = today();
  return h('div', { class: 'page' }, h('h1', {}, 'Your week'), missing(), [...Array(7)].map((_, i) => {
    const k = L.addDays(t, i), ev = L.onDay(d, k), due = d.tasks.filter(x => x.due > Date.now() && L.wall(x.due, tz).key === k).sort((x, y) => x.due - y.due);
    return h('section', { class: 'day' }, h('h2', {}, h('span', {}, String(+k.slice(8))), i ? L.dayName(k) : 'Today'),
      ev.length + due.length ? h('ul', { class: 'rows' }, ev.map(eventRow), due.map(x => h('li', {}, h('time', {}, 'Due'), h('div', {}, h('b', {}, x.title), x.course && h('small', {}, x.course))))) : h('p', {}, live.at || !connected() ? 'Nothing planned.' : 'Checking.'));
  }));
}

/* ---------- Set up ---------- */
function setup() {
  tone('paper');
  const url = h('input', { id: 'fu', type: 'url', inputmode: 'url', required: true, autocomplete: 'off', placeholder: 'https://' }), kind = h('select', { id: 'fk' }, h('option', { value: 'canvas' }, 'Canvas'), h('option', { value: 'calendar' }, 'Another calendar')), err = h('p', { class: 'bad', role: 'alert' });
  const bu = h('input', { id: 'bu', type: 'url', required: true, autocomplete: 'off', placeholder: 'https://script.google.com/macros/s/…/exec' }), bk = h('input', { id: 'bk', type: 'password', required: true, autocomplete: 'off' }), berr = h('p', { class: 'bad', role: 'alert' });
  const names = { canvas: 'Canvas', calendar: 'Calendar' };
  return h('div', { class: 'page' }, h('h1', {}, 'Set up'),
    S.sample && h('p', {}, 'You are looking at sample data. ', link('Stop using it', () => { S.sample = false; S.plans = []; S.done = {}; S.logs = []; S.spent = {}; S.timer = null; live = { events: [], tasks: [], mail: [], trouble: [], at: 0 }; save(); refresh(); draw(); })),
    h('h2', {}, 'Google Calendar'), S.bridge ? [h('p', {}, live.trouble.includes('Google Calendar') ? "Connected, but it isn't answering right now." : 'Connected. New plans go straight onto it.'), link('Disconnect', async () => { await bridge('bye').catch(() => {}); S.bridge = null; save(); refresh(); draw(); })]
      : [h('p', {}, 'Paste the two things from the Google script. The steps are in the README on your computer.'), h('form', { class: 'stack', onsubmit: async e => {
        e.preventDefault(); berr.textContent = '';
        if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(bu.value.trim())) { berr.textContent = 'That address should start with https://script.google.com and end with /exec.'; return; }
        S.bridge = { url: bu.value.trim() };
        try { S.bridge.key = (await bridge('pair', { code: bk.value.trim() })).key; bk.value = ''; S.sample = false; save(); await refresh(); note('Google Calendar is connected.'); } catch (x) { S.bridge = null; berr.textContent = x.message === 'bad code' ? 'That code is wrong or has expired. Run setup in the script again for a new one.' : "I couldn't reach that script. Check that access is set to Anyone."; }
      } }, h('label', { for: 'bu' }, 'Web app address', bu), h('label', { for: 'bk' }, 'One-time code', bk), h('button', { class: 'solid' }, 'Connect'), berr)],
    h('h2', {}, 'Canvas and other calendars'), S.feeds.length > 0 && h('ul', { class: 'rows' }, S.feeds.map(f => h('li', {}, h('time', {}, live.trouble.includes(f.name) ? 'Not working' : 'Working'), h('div', {}, h('b', {}, f.name), h('br'), link('Remove', () => { S.feeds = S.feeds.filter(x => x !== f); save(); refresh(); draw(); }))))),
    h('details', {}, h('summary', {}, 'Where do I find the address?'), h('ul', { class: 'plain' }, h('li', {}, 'Canvas on a computer: Calendar, then Calendar Feed at the bottom right.'), h('li', {}, "Google: the calendar's settings, then Secret address in iCal format."), h('li', {}, 'Outlook on the web: Settings, Calendar, Shared calendars, Publish, then the ICS link.')), h('p', {}, 'Treat these like passwords. Anyone who has one can read that calendar.')),
    h('form', { class: 'stack', onsubmit: async e => {
      e.preventDefault(); err.textContent = ''; if (!S.bridge && location.protocol === 'https:') { err.textContent = 'Connect Google first. Your script is what fetches this for the online version.'; return; } const f = { id: uid(), kind: kind.value, name: names[kind.value] + (S.feeds.some(x => x.kind === kind.value) ? ` ${S.feeds.length + 1}` : ''), url: url.value.trim().replace(/^webcal:/, 'https:') };
      try { L.parseICS(await readFeed(f.url), { now: Date.now(), tz, kind: f.kind }); S.feeds.push(f); S.sample = false; save(); await refresh(); note(`${f.name} is connected.`); } catch { err.textContent = "That address didn't return a calendar. Copy the whole link and try again."; }
    } }, h('label', { for: 'fk' }, 'Which calendar?', kind), h('label', { for: 'fu' }, 'Its private address', url), h('button', { class: 'solid' }, 'Connect'), err),
    h('h2', {}, 'Your privacy'), h('p', {}, 'Calendar events and emails are read straight from your own Google account and never saved here. This browser keeps your plans, homework times and its own key. Nothing is tracked.'), h('p', {}, 'On a shared or lost device, erase it here. If you lose a device, run signOutEverywhere in your Google script.'),
    view.erase ? h('div', { class: 'acts' }, h('button', { class: 'solid', onclick: async () => { if (S.bridge) await bridge('bye').catch(() => {}); if (!DEMO) localStorage.removeItem(KEY); location.reload(); } }, 'Yes, erase it all'), link('Never mind', () => { view.erase = false; draw(); }))
      : link('Erase everything on this device', () => { view.erase = true; draw(); }));
}

/* ---------- running ---------- */
// Never run inside another site's page.
if (window.top !== window.self) { document.body.textContent = ''; throw new Error('framed'); }
function draw() {
  if (drag) { drag.stale = true; return; } // wait until the finger lifts
  for (const b of document.querySelectorAll('nav button')) b.dataset.go === view.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  document.getElementById('main').replaceChildren(({ free, today: todayView, week: weekView, setup })[view.tab]());
}
function go(tab) { hush(); view = { tab }; draw(); scrollTo(0, 0); }
/* Swipe left or right to change section. Up and down still scrolls. */
const TABS = ['free', 'today', 'week', 'setup'], main = document.getElementById('main'), calm = matchMedia('(prefers-reduced-motion:reduce)');
// The timer matters: a paused animation must never leave a page stuck off screen.
async function slide(from, to, ms) {
  if (calm.matches) return;
  const a = main.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
  await Promise.race([a.finished.catch(() => {}), new Promise(r => setTimeout(r, ms + 60))]);
  return a;
}
// Half-typed answers would be lost by leaving the page.
const typing = () => view.keep || document.activeElement?.matches('input:not([type=date]):not([type=time])') || [...main.querySelectorAll('form.stack input:not([type=date])')].some(x => x.value);
let sliding = false;
document.addEventListener('touchstart', e => {
  if (e.touches.length > 1) { if (drag) finish(true); return; }
  // Safari keeps the very edge of the screen for its own back and forward swipes.
  const x = e.touches[0].clientX, edge = !navigator.standalone && (x < 20 || x > innerWidth - 20);
  if (!sliding && !edge && !typing()) drag = { x, y: e.touches[0].clientY, at: e.timeStamp, dx: 0, axis: '' };
}, { passive: true });
// Each touch either scrolls or swipes, never both. The first move decides, because once a phone starts scrolling it can't be stopped.
document.addEventListener('touchmove', e => {
  if (sliding && e.cancelable) e.preventDefault();
  if (!drag || drag.axis === 'y') return;
  const dx = e.touches[0].clientX - drag.x, dy = e.touches[0].clientY - drag.y;
  if (!drag.axis) { if (!dx && !dy) return; drag.axis = e.cancelable && Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; if (drag.axis === 'y') return; }
  if (e.cancelable) e.preventDefault();
  // Ignore the first few pixels, so a slightly crooked tap doesn't nudge the page.
  const by = Math.sign(dx) * Math.max(0, Math.abs(dx) - 10);
  drag.next = TABS[TABS.indexOf(view.tab) + (dx < 0 ? 1 : -1)];
  drag.dx = drag.next ? by : by / 4;
  if (!calm.matches) main.style.transform = `translateX(${drag.dx}px)`;
}, { passive: false });
async function finish(cancelled, at = 0) {
  const d = drag; drag = null; if (!d) return;
  main.style.transform = '';
  const w = innerWidth, far = Math.abs(d.dx) > w * .28 || (Math.abs(d.dx) > 40 && Math.abs(d.dx) / (at - d.at) > .45);
  if (d.axis !== 'x' || !d.dx) { if (d.stale) draw(); return; }
  sliding = true;
  try {
    if (!cancelled && d.next && far) {
      const way = Math.sign(d.dx);
      const out = await slide(d.dx, way * w, 130);
      go(d.next);
      const come = slide(-way * w, 0, 220); out?.cancel(); (await come)?.cancel();
    } else { (await slide(d.dx, 0, 160))?.cancel(); if (d.stale) draw(); }
  } finally { sliding = false; }
}
document.addEventListener('touchend', e => finish(false, e.timeStamp));
document.addEventListener('touchcancel', () => finish(true));
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => go(b.dataset.go));
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - live.at > 6e4) refresh(true); });
setInterval(() => { if (!document.hidden && Date.now() - live.at > 3e5) refresh(true); }, 6e4);
if (DEMO) document.addEventListener('demo-clash', () => {
  const p = S.plans[0]; if (!p) return;
  live.events.push({ id: 'surprise', title: 'Interview', start: p.start + 18e5, end: p.end, source: 'Sample' }); hush(); view = { tab: 'free' }; draw();
});
draw(); refresh();
