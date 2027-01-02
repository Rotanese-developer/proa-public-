# Proa

A personal follow-through assistant that lives on your iPhone's Home Screen. It opens and works with no internet, reminds you while it's closed, and asks one useful question when something keeps slipping.

There's no subscription, no tracking and no third-party code. Your tasks are **never** in this repository.

## How it fits together

```
 Your iPhone                         GitHub                             Your iPhone
┌────────────────┐  saves   ┌──────────────────────┐  sends alerts  ┌──────────────┐
│ Proa           │ ───────> │ private repository   │ ─────────────> │ notification │
│ works offline  │ <─────── │ your history + timer │   via Apple    └──────────────┘
└──────┬─────────┘  ideas   └──────────▲───────────┘
       │ no internet needed            │ inbox/ and coach/
       ▼                               │
 Apple Reminders, Calendar,      Claude, Shortcuts, email
 Notes, text messages
```

| Repository | Visibility | Holds |
|---|---|---|
| `proa` (this one) | Public | The app and the assistant's code. No personal data. |
| `proa-data-private-` | **Private** | Your tasks, history and alert settings |

## Set it up (about 15 minutes, once)

1. **Publish the app.** In this repository: **Settings → Pages → Source → GitHub Actions**. Then **Actions → Test and publish → Run workflow**. Your app appears at `https://YOUR-USERNAME.github.io/NAME-OF-THIS-REPOSITORY/`, for example `https://rotanese-developer.github.io/proa-public-/`.
2. **Put it on your iPhone.** Open that address in **Safari**, tap **Share → Add to Home Screen → Add**. Always use the icon from now on. Safari and the icon keep separate data.
3. **Connect your private backup.** In Proa: gear → **Private backup and sync**. It has a link that makes the token for you.
4. **Turn on alerts.** Gear → **Alerts when Proa is closed** → **Turn on**, then **Send a test alert**.
5. **Offline alerts (recommended).** Gear → **Alerts with no internet**. You build one Shortcut, about 5 minutes.
6. **Bring in your old tasks.** In the first Proa: gear → **Copy a backup**. In the new one: gear → **Backup and restore**, paste.

Both repositories must belong to the same account. You type the private one's name in Proa. The public one's name goes in `PROA_CODE` at the top of `assistant.yml` in the private one.

## With and without internet

| | No internet | Online |
|---|---|---|
| Open Proa, add, edit, plan, focus, review | Yes | Yes |
| Built-in coach, blocker questions | Yes | Yes |
| Apple Reminders, Calendar, Notes, AirDrop | Yes | Yes |
| Text message | Yes, with phone signal | Yes |
| Email | Waits in Mail's Outbox | Yes |
| Backup to GitHub | Waits, then sends when Proa is open and online | Yes |
| Alerts from the background assistant | No. Use Apple Reminders | Yes, but GitHub often starts it hours late. Use Apple Reminders for deadlines |
| Asking Claude (your Claude plan, no key) | The question waits | Yes |
| Claude's morning ideas | Shows the last ones | Yes, with the private backup connected |
| Themes, timeline, search, holidays already downloaded | Yes | Yes |
| Opening a task in Google, Mindloft, YouTube, Amazon and other apps | No | Yes |
| Bringing in Google Calendar and Gmail through Claude | The request waits | Yes, if they are connected to your Claude |
| Claude adding alerts to Apple Reminders | No. The alerts it added still ring | Yes, on the iPhone |

## Proa's rules

| Rule | Default |
|---|---|
| Alerts allowed | 6:00 AM to 9:00 PM |
| Deadline | The evening before (6 PM) and 2 hours before |
| Task with a time / event | 10 / 30 minutes before |
| Daily check-ins | At most 3: 6:30 AM list, 12:30 PM nudge, 8:00 PM wrap-up |
| Put off 2 times | One question about what's in the way, then one change |
| Put off 4 times | Today, a later day, keep quietly, or let it go |
| An event that is over | Leaves Due today. The next day it goes to the history, or to its next date if it repeats |
| Wrap-up | Every 2 days |
| Sunday check-up | 12:00 PM, with Claude or in Proa. One reminder at 5 PM if it was missed |
| Purchases and videos | After 14 days, then every 32 days |

A 10-minute snooze doesn't count as putting something off until you've done it 3 times. You can change all of this in Settings.

## Themes

Gear → **Theme**: Match my device, Light, Dark, Midnight, or your own. Your own theme is JSON with a `name`, a `mode` (`light` or `dark`) and hex `colors`. `bg`, `surface`, `text` and `accent` are needed, and Proa works out the rest. Mindloft themes work as they are. Only colors are accepted, so a pasted theme can't change how Proa works.

```json
{ "name": "Ocean", "mode": "dark", "colors": { "bg": "#001122", "surface": "#112233", "text": "#ffffff", "accent": "#ffd60a" } }
```

## The Sunday check-up

You can do it with Claude, who can talk it through, or in Proa, which works offline. Both save the same kind of record to `checkups/` in your private repository, so each one knows what you told the other. After a check-up with Claude, Proa offers to update your list with one tap.

It asks what you promised, what really happened, and why. A real reason (illness, family, an emergency) is accepted at once. A vague one gets one question back, two at most per check-up.

## What each file does

```
app/                     the app that goes on your phone
  index.html             the page: every screen's empty frame
  css/app.css            colours, sizes, spacing
  sw.js                  keeps a copy of the app so it opens offline
  manifest.webmanifest   name and icon for the Home Screen
  js/main.js             start here: draws the main screens, handles taps
  js/store.js            the only place that changes your data
  js/db.js               saves to the phone's storage
  js/sync.js             saves to your private repository
  js/actions.js          complete, snooze, move, plan the load
  js/why.js              "What's in the way?" and "Should this stay active?"
  js/flows.js            edit, plan, wrap-up, Sunday check-up, history
  js/focus.js            the focus timer
  js/coach.js            built-in coach, asking Claude, and reading the answers
  js/handoff.js          copies text for the Claude app and brings the answer back
  js/send.js             Reminders, Calendar, Notes, messages, email
  js/push.js             turning alerts on and off
  js/settings.js         settings and setup guides
  js/ui.js               shared building blocks for screens
  js/core/               rules with no screen code, shared with the assistant
    parse.js             plain words → task
    log.js               the permanent history
    rules.js             what counts as postponing, when reviews are due
    blockers.js          the blocker questions
    alerts.js            which alerts exist, when, and what they say
    checkup.js           the Sunday check-up: questions, feedback, shared record
    inbox.js             files in inbox/ → tasks
    llm.js               talks to AI services with your own key (from Mindloft)
assistant/               runs on GitHub's computers on a timer
  run.mjs                decides what to send
  webpush.mjs            locks the message so only your phone can read it
private-repo/            the starting files for the private repository
tests/                   automatic checks
```

## Work on it in VS Code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install.

```bash
npm start        # open http://127.0.0.1:8080
npm test         # the rules (a second or two)
npm run stamp    # run this after changing anything in app/, before you push
npm run e2e      # the full app in a phone-sized browser (needs Playwright)
```

**A good first change:** open `app/js/core/blockers.js` and rewrite one question in your own words. Run `npm test`, then `npm run stamp`, then push. Your phone shows "A new version of Proa is ready".

**To see how it works:** set a breakpoint in `saveTask` in `store.js`, then check off a task. Everything Proa remembers passes through there.

## Why it's built this way

- **A Home Screen web app, not an App Store app.** It's free and needs no Mac. A native app would alert with no internet by itself, but a free Apple account makes you reinstall it every 7 days.
- **History that only grows.** Each change is a new line, never an edit. Nothing can be lost by a wrong tap, and two devices can't overwrite each other.
- **The AI suggests, you decide.** It can't change anything without your tap. An email or web page with hidden instructions can't change your list.
- **Two kinds of alerts.** The assistant is smart but needs internet and can run late. Apple Reminders is simple but exact and works offline. Use both for things you can't miss.

## What this application cannot tell you

- **Whether an alert was seen.** It knows Apple's service accepted it, not that you noticed it.
- **An exact alert time.** GitHub's timer often starts a few minutes late and can skip a run. Proa sends a little early to make up for it.
- **Why you're putting something off.** It asks and shows patterns. You're the one who knows.
- **Whether you finished in another app.** Checking something off in Apple Reminders doesn't check it off in Proa.
- **Anything medical.** Tiredness or low mood that keeps coming back is worth talking about with someone you trust or a professional.

## Privacy and safety

- Proa never signs in to Claude. It copies your question and task list, and you paste them into Claude yourself. Claude sees only what you paste.
- Your GitHub token, and an AI key if you add one, stay in the phone's storage. They're never uploaded or included in a backup.
- The token can only open your private repository. If you lose your phone, delete the token on GitHub and it stops working right away.
- Tasks in the private repository are private but not encrypted, because the assistant has to read them. Don't put passwords or ID numbers in tasks.
- Every page under `YOUR-USERNAME.github.io` counts as the same website to a browser. Don't add outside scripts to your other pages there.
- If GitHub started the assistant every time it is scheduled, it would use about 1,350 of the 2,000 free GitHub minutes a month. In December 2026 it started only 3 or 4 times a day, so it used far less.

## Checks

`npm test` covers the rules, history, alerts and message encryption, including the worked example from RFC 8291. `npm run e2e` covers the app itself: offline use, two phones syncing, saves that collide, hostile inbox text, and taking a question to Claude and back. Not covered: a real iPhone, the Claude app itself, Apple Reminders and Apple's push service. Test those yourself with **Send a test alert**.

MIT License. Proa is an original app. It isn't connected to Superlist, Apple or Anthropic, and it uses none of their code or artwork.
