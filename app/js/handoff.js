// Taking something to the Claude app and bringing the answer back.
//
// Proa never signs in to Claude, because Claude plans don't allow that in other apps. Instead it
// copies the text and opens Claude, and you paste. So it runs on your own Claude plan, there is no
// key to buy, and nothing leaves this device until you paste it yourself.

import { openSheet, closeSheet, esc, isWindows, isIPhone } from './ui.js';

const CLAUDE = 'https://claude.ai/new';
export const MODEL = 'Sonnet 5.6'; // the model suggested for the coach; it is only named on the screens

/** Copies during the tap itself. The iPhone only allows it then, and Claude opens straight after. */
export function copyNow(text) {
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true;
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* the full text is also on the sheet */ }
  box.remove();
  if (!ok) navigator.clipboard?.writeText(text).catch(() => {});
}

/**
 * The two-step sheet.
 *   text      what gets copied for Claude
 *   onAnswer  gets what you bring back; return a sentence to say what is wrong with it, or nothing if it is fine
 *   back      open at step 2, because the question is already in Claude
 *   note      one more sentence for step 1
 *   onDone    used instead of onAnswer when there is nothing to bring back
 */
export function openHandoff({ title, quote = '', text, onAnswer, onDone, done = 'Done', back = false, note = '' }) {
  const paste = isWindows() ? 'Click the message box, press <b>Ctrl + V</b>, then Enter.' : 'Hold your finger on the message box, tap <b>Paste</b>, then send it.';
  const b = openSheet(title, `<p>Uses your Claude plan. No key to buy, and Claude only sees what you paste.</p>
    ${navigator.onLine ? '' : '<div class="banner"><p>There is no internet right now, so Claude can’t answer yet. Your question is saved. Come back to it when you’re online.</p></div>'}
    ${quote ? `<p class="said">${esc(quote)}</p>` : ''}
    <h3 class="sec">1. Take it to Claude</h3>
    <div class="foot"><a class="btn" id="h-go" href="${CLAUDE}" target="_blank" rel="noopener">Copy and open Claude</a></div>
    <p class="hint">${paste} Choose <b>${MODEL}</b> as the model. If Claude doesn’t open by itself, open it from its icon.${note ? ' ' + note : ''}</p>
    <details><summary>See exactly what gets copied</summary><span class="code" style="max-height:240px;overflow:auto">${esc(text)}</span></details>
    ${onAnswer ? `<h3 class="sec">2. Bring the answer back</h3>
    <p class="hint">In Claude, tap the copy button under the whole answer. Then come back here and tap the button.${isIPhone() ? ' If a small Paste bubble appears, tap that too.' : ''}</p>
    <div class="foot"><button class="btn" id="h-p">Paste Claude’s answer</button></div>
    <div class="field"><label for="h-t">Or paste it in this box, then tap the button</label><textarea id="h-t" rows="3"></textarea></div>
    <p class="hint" id="h-s2" role="status"></p>` : `<h3 class="sec">2. Check that it worked</h3><p class="hint">Claude says how many it added. The iPhone may ask for permission the first time.</p><div class="foot"><button class="btn" id="h-d">${esc(done)}</button></div>`}`, 'handoff');
  b.querySelector('#h-go').addEventListener('click', () => copyNow(text));
  if (!onAnswer) { b.querySelector('#h-d').onclick = () => { closeSheet(); onDone(); }; return; }
  if (back) b.querySelector('#h-p').scrollIntoView({ block: 'center' });
  const say = (x) => { b.querySelector('#h-s2').textContent = x; };
  b.querySelector('#h-p').onclick = async () => {
    const box = b.querySelector('#h-t');
    let answer = box.value;
    if (!answer.trim()) {
      try { answer = await navigator.clipboard.readText(); }
      catch { say('Reading the copied text was not allowed. Paste it into the box above, then tap the button again.'); box.focus(); return; }
    }
    if (!answer.trim()) { say('There is nothing copied yet. Copy Claude’s answer first.'); return; }
    const wrong = onAnswer(answer.trim());
    if (wrong) say(wrong);
  };
}
