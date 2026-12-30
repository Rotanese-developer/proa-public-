# Proa data (private)

This repository holds your Proa data. **Keep it private.**

| Folder | What it is | Who writes it |
|---|---|---|
| `events/` | Your permanent history: every task, change and "what's blocking me" answer. It only ever grows. | Proa on your phone |
| `state/open-tasks.json` | A readable copy of what is open right now | Proa on your phone |
| `inbox/` | Drop a file here and it becomes a task in Proa | You, a Shortcut, or Claude |
| `checkups/` | Your Sunday check-ups: what you promised, what happened and why. Kept for good. | Claude or Proa |
| `coach/suggestions.json` | Ideas from Claude each morning. Proa shows them; nothing changes until you tap. | Claude |
| `coach/holidays.json` | CNMI and US holidays for 2027, so the ideas plan around them | Claude |
| `push/` | What the background assistant needs to reach your phone | Proa and the assistant |
| `reports/` | A short report every Sunday before noon | The background assistant |

## Send Proa a task from anywhere

Add a file to `inbox/`. Plain text works, one task per line, in the words you'd type in Proa:

```
Return library book fri 3pm
Buy printer ink
```

## If something looks wrong

- **Alerts stopped:** open the **Actions** tab. The newest "Proa assistant" run says why.
- **Something changed by mistake:** nothing is really gone. In Proa, open Settings → History.
