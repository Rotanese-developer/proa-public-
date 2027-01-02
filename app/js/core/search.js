// Finds anything you ever wrote in Proa. Works offline, because it only looks on this device.

const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[‘’ʼ]/g, "'").toLowerCase();

/** One searchable line per thing: tasks (open, finished, let go), answers, chats, check-ups and day notes. */
export function items(S) {
  const out = [];
  for (const t of S.tasks) {
    const answers = (S.history.get(t.id) || []).filter((e) => e.a === 'answered').map((e) => e.note?.answer).filter(Boolean);
    out.push({ kind: 'task', id: t.id, title: t.title, text: [t.firstStep, t.cue, t.notes, t.url, (t.tags || []).map((x) => '#' + x).join(' '), ...(t.steps || []).map((s) => s.t), ...answers].filter(Boolean).join(' · '), at: t.doneAt || t.created || 0, state: t.gone ? 'let go' : t.done ? 'finished' : 'open', date: t.date });
  }
  for (const c of S.chat) if (c.r !== 'n') out.push({ kind: 'chat', title: c.r === 'u' ? 'You asked' : 'Coach said', text: c.c.replace(/```[\s\S]*?```/g, '').trim(), at: c.at || 0 });
  for (const w of S.weekly) out.push({ kind: 'checkup', title: 'Sunday check-up, ' + w.id, text: [w.feedback, w.note, ...(w.items || []).flatMap((i) => [i.title, i.said]), ...(w.promises || []).map((p) => p.title || p)].filter((x) => typeof x === 'string').join(' · '), at: Date.parse(w.id) || 0 });
  for (const d of Object.values(S.days)) if (d.park) out.push({ kind: 'day', title: 'Note from ' + d.date, text: String(d.park), at: Date.parse(d.date) || 0, date: d.date });
  return out;
}

/** Every word must appear. Title matches come first, then open tasks, then the newest. */
export function find(S, query, max = 60) {
  const words = plain(query).match(/[\p{L}\p{N}#@'-]+|\p{Extended_Pictographic}/gu) || [];
  if (!words.length) return [];
  return items(S).map((x) => {
    const title = plain(x.title), all = title + ' ' + plain(x.text);
    if (!words.every((w) => all.includes(w))) return null;
    return { ...x, score: words.filter((w) => title.includes(w)).length * 4 + (words.every((w) => new RegExp('(^|[^\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'u').test(title)) ? 3 : 0) + (x.state === 'open' ? 2 : x.kind === 'task' ? 1 : 0), part: snippet(x.text, words) };
  }).filter(Boolean).sort((a, b) => b.score - a.score || b.at - a.at).slice(0, max);
}
/** The piece of text around the first match. */
function snippet(text, words) {
  const s = String(text || '').replace(/\s+/g, ' '), p = plain(s), i = Math.min(...words.map((w) => { const n = p.indexOf(w); return n < 0 ? Infinity : n; }));
  if (!Number.isFinite(i)) return s.slice(0, 110);
  const from = Math.max(0, i - 35);
  return (from ? '…' : '') + s.slice(from, from + 120) + (from + 120 < s.length ? '…' : '');
}
