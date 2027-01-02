// Turns plain words into a task: "read ch 5 tomorrow 7pm 45m #school" becomes a title,
// a day, a time, a length and a tag. Also holds the small date helpers used everywhere.

export const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const toMin = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
};
export const fromMin = (m) => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
export const fmtTime = (t) => {
  if (!t) return '';
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + (m ? ':' + pad(m) : '') + ' ' + ap;
};
export const fmtDur = (min) => {
  min = Math.max(0, Math.round(min));
  if (min < 60) return min + ' min';
  const h = Math.floor(min / 60),
    m = min % 60;
  return h + 'h' + (m ? ' ' + m + 'm' : '');
};
export const WDN = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const WDRE =
  '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)';
export const MONRE =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
export function nextWd(name, now) {
  const i = WDN.indexOf(name.slice(0, 3).toLowerCase());
  let diff = (i - now.getDay() + 7) % 7;
  return addDays(now, diff);
}
/**
 * The day of the month a monthly thing belongs to. February can push the 31st back to the 28th, so
 * `dom` remembers the real day. It only counts while the date is the last day of its month.
 */
export function monthDay(t) {
  const d = parseYmd(t.date), day = d.getDate(), last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return day === last && t.dom > day ? t.dom : day;
}
export function nextDate(t, now = new Date()) {
  const today = ymd(now);
  let d = t.date ? parseYmd(t.date) : new Date(now);
  const step = () => {
    if (t.repeat === 'daily') d = addDays(d, 1);
    else if (t.repeat === 'weekdays') {
      do {
        d = addDays(d, 1);
      } while (d.getDay() === 0 || d.getDay() === 6);
    } else if (t.repeat === 'weekly') d = addDays(d, 7);
    else if (t.repeat === 'monthly') {
      const day = monthDay({ dom: t.dom, date: t.date || today });
      const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
      const last = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
      d = new Date(n.getFullYear(), n.getMonth(), Math.min(day, last));
    } else d = addDays(d, 1);
  };
  step();
  while (ymd(d) <= today) step();
  return ymd(d);
}
/** `day`: the day you are looking at, used when the text has a time but no day. */
export function parseQuick(raw, now = new Date(), day = null) {
  let s = ' ' + String(raw).replace(/\s+/g, ' ').trim() + ' ';
  const o = { date: null, time: null, est: null, repeat: null, tags: [], deadline: false, urgent: false, url: null };
  let tonight = false;
  const take = (re, fn) => {
    const m = s.match(re);
    if (m) {
      if (/^\s(?:by|due)\s/i.test(m[0])) o.deadline = true; // "by Friday", "due tomorrow"
      fn(m);
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    }
    return m;
  };
  const setT = (h, mi) => {
    o.time = pad(h) + ':' + pad(mi || 0);
  };
  s = s.replace(/\s#([\w-]+)(?=\s)/g, (m, t) => {
    o.tags.push(t.toLowerCase());
    return ' ';
  });
  take(/\s(https?:\/\/\S+)(?=\s)/i, (m) => {
    o.url = m[1];
    if (/(?:youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)/i.test(m[1])) o.kind = 'watch';
    if (/(?:amazon\.|ebay\.|etsy\.com)/i.test(m[1])) o.kind = 'buy';
  });
  take(/\s(?:!+|urgent|asap)(?=\s)/i, () => {
    o.urgent = true;
  });
  take(/\s(?:every\s?day|daily)(?=\s)/i, () => {
    o.repeat = 'daily';
  });
  take(/\s(?:every\s?weekday|weekdays)(?=\s)/i, () => {
    o.repeat = 'weekdays';
  });
  take(new RegExp('\\severy\\s' + WDRE + '(?=\\s)', 'i'), (m) => {
    o.repeat = 'weekly';
    o.date = ymd(nextWd(m[1], now));
  });
  take(/\s(?:every\s?week|weekly)(?=\s)/i, () => {
    o.repeat = 'weekly';
  });
  take(/\s(?:every\s?month|monthly)(?=\s)/i, () => {
    o.repeat = 'monthly';
  });
  take(
    /\sin\s(\d+(?:\.\d+)?|an?|half an?)\s?(m|mins?|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?)(?=\s)/i,
    (m) => {
      let n = /^half/i.test(m[1]) ? 0.5 : /^an?$/i.test(m[1]) ? 1 : parseFloat(m[1]);
      const u = m[2].toLowerCase()[0];
      if (u === 'm' || u === 'h') {
        const dt = new Date(now.getTime() + n * (u === 'm' ? 60000 : 3600000));
        o.date = ymd(dt);
        setT(dt.getHours(), dt.getMinutes());
      } else o.date = ymd(addDays(now, Math.round(n * (u === 'w' ? 7 : 1))));
    },
  );
  take(
    /\s(?:for\s|~)?(\d+(?:\.\d+)?)\s?(?:h|hrs?|hours?)(?:\s?(\d+)\s?(?:m|mins?|minutes?))?(?=\s)/i,
    (m) => {
      o.est = Math.round(parseFloat(m[1]) * 60 + (m[2] ? +m[2] : 0));
    },
  );
  take(/\s(?:for\s|~)?(\d+)\s?(?:m|mins?|minutes?)(?=\s)/i, (m) => {
    o.est = +m[1];
  });
  const pre = '(?:on\\s|by\\s|due\\s)?';
  take(new RegExp('\\s' + pre + '(today|tonight)(?=\\s)', 'i'), (m) => {
    o.date = ymd(now);
    if (/tonight/i.test(m[1])) tonight = true;
  });
  take(new RegExp('\\s' + pre + '(tomorrow|tmrw|tmr)(?=\\s)', 'i'), () => {
    o.date = ymd(addDays(now, 1));
  });
  take(/\s(?:on\s|by\s)?(?:this\s)?weekend(?=\s)/i, () => {
    o.date = ymd(nextWd('sat', now));
  });
  take(/\s(?:by\s)?next\sweek(?=\s)/i, () => {
    o.date = ymd(addDays(nextWd('mon', addDays(now, 1)), 0));
  });
  take(new RegExp('\\s' + pre + 'next\\s' + WDRE + '(?=\\s)', 'i'), (m) => {
    o.date = ymd(addDays(nextWd(m[1], now), 7));
  });
  take(new RegExp('\\s' + pre + '(?:this\\s)?' + WDRE + '(?=\\s)', 'i'), (m) => {
    o.date = ymd(nextWd(m[1], now));
  });
  const md = (mo, dd, yy) => {
    let y = yy ? +(String(yy).length === 2 ? '20' + yy : yy) : now.getFullYear();
    let d = new Date(y, mo, dd);
    if (!yy && ymd(d) < ymd(now)) d = new Date(y + 1, mo, dd);
    if (d.getMonth() === mo) o.date = ymd(d);
  };
  take(new RegExp('\\s' + pre + MONRE + '\\s(\\d{1,2})(?:st|nd|rd|th)?(?=\\s)', 'i'), (m) =>
    md(MON.indexOf(m[1].slice(0, 3).toLowerCase()), +m[2]),
  );
  take(new RegExp('\\s' + pre + '(\\d{1,2})(?:st|nd|rd|th)?\\s' + MONRE + '(?=\\s)', 'i'), (m) =>
    md(MON.indexOf(m[2].slice(0, 3).toLowerCase()), +m[1]),
  );
  take(new RegExp('\\s' + pre + '(\\d{1,2})/(\\d{1,2})(?:/(\\d{2}|\\d{4}))?(?=\\s)', 'i'), (m) =>
    md(+m[1] - 1, +m[2], m[3]),
  );
  // A range, like "9:20-10:20am" or "9am to 11:30am", is a start and a length.
  const H = '(0?[1-9]|1[0-2])', to = '\\s?(?:-|–|—|to|until)\\s?', pre0 = '\\s(?:from\\s|at\\s|by\\s|due\\s)?';
  take(new RegExp(pre0 + H + '(?::([0-5]\\d))?\\s?(am|pm)?' + to + H + '(?::([0-5]\\d))?\\s?(am|pm)(?=\\s)', 'i'), (m) => {
    const of = (h, mi, ap) => (+h % 12) * 60 + +(mi || 0) + (/^p/i.test(ap) ? 720 : 0), b = of(m[4], m[5], m[6]);
    let a = of(m[1], m[2], m[3] || m[6]);
    if (!m[3] && a >= b) a = (a + 720) % 1440; // "11-1pm" starts in the morning
    setT(Math.floor(a / 60), a % 60);
    o.est = b > a ? b - a : b - a + 1440;
  });
  // "9:20-10:20" with no am or pm: 1 to 5 means the afternoon.
  if (!o.time) take(new RegExp(pre0 + H + ':([0-5]\\d)' + to + H + ':([0-5]\\d)(?=\\s)', 'i'), (m) => {
    const a = (+m[1] < 6 ? +m[1] + 12 : +m[1]) * 60 + +m[2], b = +m[3] * 60 + +m[4];
    setT(Math.floor(a / 60), a % 60);
    o.est = (b - a + 1440) % 720 || 720;
  });
  if (!o.time) take(/\s(?:at\s|@|by\s|due\s)?(\d{1,2})(?::([0-5]\d))?(?:\s?(am|pm|a\.m\.|p\.m\.)|([ap]))(?=\s)/i, (m) => {
    let h = +m[1] % 12;
    if (/^p/i.test(m[3] || m[4])) h += 12;
    if (+m[1] <= 12 && +m[1] > 0) setT(h, +(m[2] || 0));
  });
  if (!o.time) take(/\s(?:at\s|@|by\s|due\s)?([01]?\d|2[0-3]):([0-5]\d)(?=\s)/i, (m) => setT(+m[1], +m[2]));
  if (!o.time)
    take(/\s(?:at|@)\s?(\d{1,2})\s*$/i, (m) => {
      let h = +m[1];
      if (h >= 1 && h <= 6) h += 12;
      if (h >= 1 && h <= 23) setT(h, 0);
    });
  if (!o.time) take(/\s(?:at\s)?noon(?=\s)/i, () => setT(12, 0));
  if (!o.time) take(/\s(?:at\s)?midnight(?=\s)/i, () => setT(23, 59));
  if (!o.time) take(/\s(?:in\sthe\s|this\s)?morning(?=\s)/i, () => setT(9, 0));
  if (!o.time) take(/\s(?:in\sthe\s|this\s)?afternoon(?=\s)/i, () => setT(14, 0));
  if (!o.time) take(/\s(?:in\sthe\s|this\s)?evening(?=\s)/i, () => setT(19, 0));
  if (tonight && !o.time) setT(20, 0);
  if (o.time && !o.date) {
    const nm = now.getHours() * 60 + now.getMinutes();
    o.date = day || ymd(toMin(o.time) > nm ? now : addDays(now, 1));
  }
  if (o.repeat && !o.date) o.date = ymd(now);
  if (o.repeat === 'weekdays' && o.date) {
    let d = parseYmd(o.date);
    while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, 1);
    o.date = ymd(d);
  }
  let title = s.replace(/\s+/g, ' ').trim();
  if (
    o.time &&
    /^(class|lecture|meeting|appointment|appt|shift|interview|dentist|doctor|church|flight)\b/i.test(title)
  )
    o.kind = 'event';
  if (!o.kind && /^(?:buy|order|purchase)\b/i.test(title)) o.kind = 'buy';
  if (!o.kind && /^watch\b/i.test(title)) o.kind = 'watch';
  for (let i = 0; i < 3; i++)
    title = title.replace(/\s+(by|on|at|for|due|from|in|every)$/i, '').replace(/^(on|at|by)\s+/i, '');
  if (!title && o.url) title = (o.kind === 'watch' ? 'Watch: ' : o.kind === 'buy' ? 'Look at: ' : 'Read: ') + o.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60);
  o.title = title;
  return o;
}
