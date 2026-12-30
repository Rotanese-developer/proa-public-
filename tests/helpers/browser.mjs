// Opens Proa in a phone-sized browser for the end-to-end tests.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { serve } from './serve.mjs';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(execSync('npm root -g').toString().trim() + '/playwright'); }

const opened = [];
/** Closes every browser a test left open, also after a failure. */
export const closeAll = async () => { for (const f of opened.splice(0)) await f(); };

export async function phone({ time = '2026-12-22T09:05:00+10:00', width = 390, height = 844, dark = false, github, onboard = true, sw = false, base = '/proa/', laptop = false } = {}) {
  const { server, url } = await serve(0, { base });
  opened.push(() => { server.close(); server.closeAllConnections(); });
  const browser = await pw.chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  opened.push(() => browser.close());
  const context = await browser.newContext({ viewport: { width, height }, ...(laptop ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0' } : { deviceScaleFactor: 2, isMobile: true, hasTouch: true }), timezoneId: 'Pacific/Guam', locale: 'en-US', colorScheme: dark ? 'dark' : 'light', serviceWorkers: sw ? 'allow' : 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  if (github) await github.attach(context);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push('page: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  if (time) await page.clock.install({ time: new Date(time) });
  await page.goto(url);
  const wait = (ms = 300) => (time ? page.clock.runFor(ms) : page.waitForTimeout(ms));
  if (onboard) { await page.fill('#n-n', 'Sam'); await page.click('#n-go'); }
  return {
    page, context, url, errors, wait,
    async add(text) { await page.fill('#capin', text); await page.click('#capf .btn'); await wait(100); },
    async connect(gh, token = gh.token) { await page.click('#b-set'); await page.click('[data-o=github]'); await page.fill('#g-o', 'me'); await page.fill('#g-t', token); await page.click('#g-go'); await until(async () => { await wait(50); return /Connected|public|token/.test(await page.locator('#toast').innerText()); }, 'an answer to Connect'); await wait(100); },
    async state(expr) { return page.evaluate(`(async () => { const { S } = await import(new URL('js/store.js', document.baseURI).href); return ${expr}; })()`); },
    async loaded(n = 1) { await until(async () => (await this.state('S.tasks.length')) >= n, 'tasks to load'); },
    close: closeAll,
  };
}
export const until = async (fn, what, tries = 60) => { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('Timed out waiting for: ' + what); };
