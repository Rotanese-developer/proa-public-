// Links that hand a task to another app, with the details already filled in.
// A link only opens the app. Nothing is sent until you tap, and nothing comes back to Proa.
// No screen code here, so every link can be tested.

import { ymd, parseYmd, addDays, toMin, fromMin, fmtTime } from './parse.js';

const q = encodeURIComponent;
const clip = (s, n) => String(s || '').slice(0, n);

/** The thing to look for: the title without words like "buy" or "watch". */
export const subject = (t) => clip(t.title.replace(/^(?:please\s+)?(?:buy|order|purchase|watch|get|find|look (?:up|for)|search(?: for)?|research|call|text|email|message|go to|visit|meet(?:ing)?(?: with| at)?)\s+/i, '').replace(/^(?:a|an|the|some)\s+/i, '').trim() || t.title, 120);
/** A phone number written in the task, or ''. Long ID, book and meeting numbers look similar, so the grouping has to fit. */
const PHONE = [/^\+\d[\d\s().-]{6,18}\d$/, /^(?:1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/, /^\d{3}[\s.-]?\d{4}$/];
export function phoneIn(t) {
  for (const s of [t.title, t.notes, t.cue]) {
    const m = (String(s || '').match(/[+(]?\d[\d\s().-]{5,}\d/g) || []).find((x) => PHONE.some((re) => re.test(x.trim())));
    if (m) return m.replace(/[^\d+]/g, '');
  }
  return '';
}
export const details = (t) => [t.firstStep && `First step: ${t.firstStep}`, ...(t.steps || []).filter((s) => !s.done).map((s) => `- ${s.t}`), t.notes, t.url].filter(Boolean).join('\n');
const full = (t) => [t.title, t.date && `When: ${parseYmd(t.date).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}${t.time ? ' at ' + fmtTime(t.time) : ''}`, details(t)].filter(Boolean).join('\n');

function googleCalendar(t, tz) {
  const day = (d) => d.replace(/-/g, '');
  let dates;
  if (t.time) {
    const end = toMin(t.time) + (t.est || 30), over = end >= 1440;
    dates = `${day(t.date)}T${t.time.replace(':', '')}00/${day(over ? ymd(addDays(parseYmd(t.date), 1)) : t.date)}T${fromMin(end % 1440).replace(':', '')}00`;
  } else dates = `${day(t.date)}/${day(ymd(addDays(parseYmd(t.date), 1)))}`;
  const rule = { daily: 'FREQ=DAILY', weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', weekly: 'FREQ=WEEKLY', monthly: 'FREQ=MONTHLY' }[t.repeat];
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${q(t.title)}&dates=${dates}${tz ? '&ctz=' + q(tz) : ''}${details(t) ? '&details=' + q(clip(details(t), 900)) : ''}${rule ? '&recur=' + q('RRULE:' + rule) : ''}`;
}

const is = (t, re) => re.test(t.title);
/**
 * Every app, with: when it is likely to help (`fits`), and how to open it (`url`, '' when it can't be used).
 * ctx: { iphone, windows, tz }
 */
export const APPS = [
  { id: 'gcal', name: 'Google Calendar', group: 'Calendar and mail', hint: 'A new event, filled in', fits: (t) => t.kind === 'event' || !!t.time, url: (t, c) => (t.date ? googleCalendar(t, c.tz) : ''), needs: 'Give it a day first' },
  { id: 'gmail', name: 'Gmail', group: 'Calendar and mail', hint: 'A new email draft', fits: (t) => is(t, /\b(?:e-?mail|send|submit|reply|write to)\b/i), url: (t, c) => (c.iphone ? `googlegmail:///co?subject=${q(t.title)}&body=${q(clip(full(t), 1200))}` : `https://mail.google.com/mail/?view=cm&fs=1&su=${q(t.title)}&body=${q(clip(full(t), 1200))}`), app: true },
  { id: 'gmaps', name: 'Google Maps', group: 'Places', hint: 'Looks for the place', fits: (t) => t.kind === 'event' || is(t, /\b(?:go to|visit|pick up|drop off|appointment|store|bank|library|office|clinic|school)\b/i), url: (t) => `https://www.google.com/maps/search/?api=1&query=${q(subject(t))}` },
  { id: 'amaps', name: 'Apple Maps', group: 'Places', hint: 'Looks for the place', fits: () => false, url: (t, c) => (c.windows ? '' : `https://maps.apple.com/?q=${q(subject(t))}`) },
  { id: 'youtube', name: 'YouTube', group: 'Watch and listen', hint: 'Searches for it', fits: (t) => t.kind === 'watch' || is(t, /\b(?:video|tutorial|learn|how to|lecture)\b/i), url: (t) => `https://www.youtube.com/results?search_query=${q(subject(t))}` },
  { id: 'spotify', name: 'Spotify', group: 'Watch and listen', hint: 'Searches for it', fits: (t) => is(t, /\b(?:podcast|playlist|song|album|listen|music)\b/i), url: (t) => `https://open.spotify.com/search/${q(subject(t))}` },
  { id: 'amazon', name: 'Amazon', group: 'Shopping', hint: 'Searches for it', fits: (t) => t.kind === 'buy', url: (t) => `https://www.amazon.com/s?k=${q(subject(t))}` },
  { id: 'ebay', name: 'eBay', group: 'Shopping', hint: 'Searches for it', fits: (t) => t.kind === 'buy', url: (t) => `https://www.ebay.com/sch/i.html?_nkw=${q(subject(t))}` },
  { id: 'scholar', name: 'Google Scholar', group: 'School', hint: 'Finds studies and sources', fits: (t) => is(t, /\b(?:essay|paper|research|references?|sources?|thesis|citations?|report)\b/i), url: (t) => `https://scholar.google.com/scholar?q=${q(subject(t))}` },
  { id: 'gdrive', name: 'Google Drive', group: 'School', hint: 'Looks for the file', fits: () => false, url: (t) => `https://drive.google.com/drive/search?q=${q(subject(t))}` },
  { id: 'google', name: 'Google search', group: 'School', hint: 'Searches the web', fits: (t) => is(t, /^(?:find|look up|look for|search|research)\b/i), url: (t) => `https://www.google.com/search?q=${q(subject(t))}` },
  { id: 'phone', name: 'Phone', group: 'Calls and chat', hint: 'Calls the number in the task', fits: (t) => !!phoneIn(t), url: (t) => (phoneIn(t) ? 'tel:' + phoneIn(t) : ''), needs: 'Write a phone number in the task or its notes' },
  { id: 'facetime', name: 'FaceTime', group: 'Calls and chat', hint: 'Video calls the number in the task', fits: () => false, url: (t, c) => (c.windows || !phoneIn(t) ? '' : 'facetime:' + phoneIn(t)), needs: 'Write a phone number in the task or its notes', apple: true },
  { id: 'whatsapp', name: 'WhatsApp', group: 'Calls and chat', hint: 'You pick who gets it', fits: (t) => is(t, /\b(?:whatsapp|message|text|tell|ask|remind)\b/i), url: (t) => `https://wa.me/?text=${q(clip(full(t), 1200))}` },
];
export const appsFor = (t, ctx) => {
  const all = APPS.filter((a) => !(ctx.windows && a.apple) && !(ctx.windows && a.id === 'amaps')).map((a) => ({ ...a, href: a.url(t, ctx), fit: a.fits(t) }));
  return { first: all.filter((a) => a.fit && a.href).sort((a, b) => (b.id === 'phone') - (a.id === 'phone')).slice(0, 4), all };
};
/** Mindloft's quick note, with the task in it. */
export const mindloftUrl = (t, home) => `${home}#/capture?text=${q(clip(full(t), 1500))}`;
