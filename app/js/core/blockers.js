// The "what's really in the way?" questions.
//
// After 2 postponements Proa asks ONE question. It is built from the task itself:
// its name, its first step, the times you gave it and what you answered before.
// Every answer changes something real (a new first step, a new time, a smaller task),
// so it is never just a survey.
//
// Where the ideas come from (the wording is Proa's own):
//   if-then plans ........ Gollwitzer & Sheeran 2006
//   boredom, frustration
//   and resentment ....... Blunt & Pychyl 2000
//   dislike and low
//   confidence ........... Steel 2007
//   going easy on
//   yourself afterwards .. Wohl, Pychyl & Bennett 2010
//   a plan quiets the
//   mind ................. Masicampo & Baumeister 2011

import { fmtTime, parseYmd } from './parse.js';
import { pushed, slots } from './rules.js';

const low = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const T = (t) => `“${t.title}”`;
const S = (t) => (t.firstStep ? low(t.firstStep) : 'start it');

/**
 * Each blocker has: k (key), l (what you tap), q (questions; the second is used if you
 * pick the same blocker again), ph (example answer), does (what Proa changes).
 */
export const BLOCKERS = [
  { k: 'unclear', l: "I don't know how to start", does: 'step',
    q: [(t) => `Picture yourself two minutes into ${T(t)}. What are your hands doing, and what is in front of you?`,
        (t) => `If a friend had to start ${T(t)} for you and could ask only one question first, what would they ask?`],
    ph: 'Opening the assignment page and reading the first instruction' },
  { k: 'big', l: "It's too big", does: 'step',
    q: [(t) => `Which 10-minute piece of ${T(t)} would make the rest feel lighter once it's done?`,
        (t) => `If ${T(t)} had to be finished tonight, what would you cut? What's left may be the real task. What is it?`],
    ph: 'Just the outline, three bullet points' },
  { k: 'perfect', l: "I'm worried I'll do it badly", does: 'step',
    q: [(t) => `What would a rough version of ${T(t)} look like, one that only you will ever see?`,
        (t) => `Whose opinion are you picturing when you think about ${T(t)}? What would “good enough” for them really include?`],
    ph: 'A messy first page with no fixing as I go' },
  { k: 'bored', l: "It's boring", does: 'cue',
    q: [(t) => `What makes ${T(t)} dull: the work, doing it alone, or not seeing the point? What could you add to the first 10 minutes to change that?`,
        (t) => `What do you already enjoy doing every day that ${T(t)} could sit right next to?`],
    ph: 'My playlist on, coffee next to me' },
  { k: 'annoyed', l: 'It annoys me', does: 'step',
    q: [(t) => `Which part of ${T(t)} annoys you most? Is that part really required, or just how you've been doing it?`,
        (t) => `If you could change one rule about ${T(t)}, which one? Who could you ask about that?`],
    ph: 'The form. I could ask if a photo of it is fine' },
  { k: 'need', l: "I'm missing something or someone", does: 'step',
    q: [(t) => `What exactly is ${T(t)} waiting on? Who or what has it, and when will you next be near them?`,
        (t) => `You were waiting on something for ${T(t)} before. What is the one message or errand that would unlock it?`],
    ph: 'The book. The library, Wednesday after class' },
  { k: 'energy', l: "I'm too tired when it comes up", does: 'time',
    q: [(t, h) => `${lateNote(h)}When this week did you have energy for something like ${T(t)}? What was different about that moment?`,
        (t) => `What usually drains you right before ${T(t)}? Could the two trade places?`],
    ph: 'Mornings, before I look at my phone' },
  { k: 'place', l: "It's never the right time or place", does: 'cue',
    q: [(t) => `Finish this for ${T(t)} with a real moment from your day: “When I'm ___, I'll ${S(t)}.”`,
        (t) => `Where were you the last time you got something like ${T(t)} done? How could you be there again this week?`],
    ph: 'at my desk after lunch' },
  { k: 'compete', l: 'Other things keep winning', does: 'time',
    q: [(t) => `What keeps winning over ${T(t)}? If that really is the better choice this week, which day does ${T(t)} get its turn?`,
        (t) => `If you could only finish one thing by Sunday, would it be ${T(t)}? What does your answer tell you?`],
    ph: 'Homework wins. Saturday morning is free' },
  { k: 'matter', l: "I'm not sure it matters anymore", does: 'decide',
    q: [(t) => `If ${T(t)} vanished tonight, what would actually happen next week? Would you be relieved, worried, or not notice?`,
        (t) => `When you first added ${T(t)}, what were you hoping it would do for you? Is that still true?`],
    ph: "Honestly, I'd be relieved" },
  { k: 'other', l: 'Something else', does: 'step',
    q: [(t) => `Say it in your own words: what happens in the moment you decide “not now” about ${T(t)}?`,
        (t) => `What would have to be true for ${T(t)} to feel easy to begin?`],
    ph: 'I sit down, then I open my phone' },
];
export const blocker = (k) => BLOCKERS.find((b) => b.k === k) || null;

function lateNote(h = []) {
  const late = h.filter((x) => x.time && x.time >= '18:00').length;
  return late >= 2 ? 'It keeps landing in the evening. ' : '';
}

/** The blockers most likely to fit come first, based on facts about the task. */
export function suggestOrder(t, hist = []) {
  const h = slots(hist);
  const score = { unclear: 5, big: 4.5, energy: 4, bored: 3.5, compete: 3, perfect: 2.8, place: 2.5, need: 2.4, annoyed: 2, matter: 1.5, other: -9 };
  if (!t.firstStep) score.unclear += 3;
  if ((t.est || 0) >= 60) score.big += 4;
  if (h.filter((x) => x.time && x.time >= '18:00').length >= 2) score.energy += 4;
  if (!t.time && !t.cue) score.place += 3;
  if ((t.actual || 0) > 0) { score.unclear -= 3; score.perfect += 2; score.compete += 1; } // already started once
  if (pushed(t) >= 5) score.matter += 4;
  return [...BLOCKERS].sort((a, b) => score[b.k] - score[a.k]);
}

/** One line that shows the pattern, stated as a fact and without blame. */
export function patternLine(t, hist = []) {
  const h = slots(hist).slice(-4);
  const n = pushed(t);
  const times = n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times';
  const day = (d) => parseYmd(d).toLocaleDateString('en-US', { weekday: 'short' });
  if (h.length >= 2) {
    const list = h.map((x) => day(x.date) + (x.time ? ' ' + fmtTime(x.time) : ''));
    return `You've moved this ${times}: ${list.join(' → ')}. That happens. Let's find out why.`;
  }
  return `You've put this off ${times}. That happens. Let's find out why.`;
}

/** The one question to ask for a blocker, using the task's own details and history. */
export function question(t, k, hist = []) {
  const b = blocker(k) || blocker('other');
  const before = hist.filter((e) => e.a === 'answered' && e.note?.blocker === b.k);
  const text = b.q[Math.min(before.length, b.q.length - 1)](t, slots(hist));
  const last = before[before.length - 1]?.note?.answer;
  return { text, last: last || null, ph: b.ph, does: b.does };
}

/** A tip shown when the same blocker keeps coming up across different tasks. */
export const TIPS = {
  unclear: 'Write the very next physical action as the first step: open, write, read, text.',
  big: 'Shrink the first step to something you can finish in 5 to 10 minutes.',
  perfect: 'Label the first try “rough draft” so it is allowed to be bad.',
  bored: 'Pair dull tasks with something you like, only while you do them.',
  annoyed: 'Ask whether the annoying part is really required before you do it.',
  need: 'Make getting the missing thing its own small task with a day.',
  energy: 'Put hard tasks in your high-energy hours and keep easy ones for later in the day.',
  place: 'Tie the task to something you already do every day.',
  compete: 'Plan fewer must-dos. Three is a ceiling, not a target.',
  matter: 'Let things go on purpose. It clears space for what counts.',
  // from the Sunday check-up
  forgot: 'Tie it to something you already do every day, and give it a time so you get an alert.',
  notime: 'Shrink it to ten minutes, then give those ten minutes a day and a time.',
  // from the wrap-up
  phone: 'Put the phone across the room during focus blocks; the timer keeps count for you.',
  tired: 'Put hard tasks in your high-energy hours and keep easy ones for later in the day.',
  interrupt: 'Leave a buffer in the plan. Do not fill every hour.',
  mood: 'Use a 5-minute “just start” sprint. Starting is usually the worst part.',
  toomuch: 'Plan fewer must-dos. Three is a ceiling, not a target.',
  other: 'Notice what happens right before you put things off, and change that one moment.',
};
export const WRAP_BLOCKS = [
  { k: 'big', l: 'Too big' }, { k: 'unclear', l: 'Not sure what to do' }, { k: 'phone', l: 'Phone or distractions' },
  { k: 'tired', l: 'Low energy' }, { k: 'interrupt', l: 'Interruptions' }, { k: 'mood', l: "Didn't feel like it" }, { k: 'toomuch', l: 'Planned too much' },
];
const CHECKUP = { forgot: 'I forgot', notime: "I didn't have time" };
export const blockerLabel = (k) => CHECKUP[k] || (WRAP_BLOCKS.find((b) => b.k === k) || blocker(k) || { l: k }).l;
