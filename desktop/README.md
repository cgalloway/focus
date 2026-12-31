# Focus macOS desktop app

The desktop app runs its bundled interface, including offline, at the original
app origin inside Electron. Existing settings, sessions and sync identity stay
in the same storage location. Packaged builds check GitHub’s `desktop-latest`
release on launch (and from **Focus → Check for Updates…**), download the zip,
and replace the app themselves. Website
changes still require a desktop rebuild/publish. Todoist and Focus Sync continue
to use their normal network APIs.

Run `npm ci`, then `npm start` to develop or `npm run dist` to build a DMG.
`copy-app.js` refreshes the bundled interface before each start/build.
Keep the bundle identifier and app name unchanged to preserve existing data.

## Focus workspace

The canonical interface is in the parent `focus/` directory. `workspace.css`
provides the visual design, `workspace.js` connects the workspace to the original
timer and sync functions, and `workspace-core.js` holds pure planning helpers.
The older sibling `focus-app/` is not the source for this desktop version.

Use **Plan a focus block** to choose work that fits your time. Suggestions use
per-task goals, Todoist duration estimates and a 10-minute fallback; breaks
are additional. Applying a block changes session order, retaining other tasks.

Press **Z** to hide the queue and progress card. Type a title and minutes in
**Add a Focus-only task** to queue work that stays in Focus and never goes to
Todoist. Use **Add Todoist tasks** beside
Your session, or press **A**, to add existing Todoist tasks. The picker offers
Today & overdue, All tasks, and In your session. Search covers names,
descriptions, projects and labels across all dates (or just the session when
that scope is selected). **Remove** takes a task out of Focus, keeping it open
in Todoist. Every Add entry point, including compact mode, opens this picker.

macOS automation can open the picker with a System Events click on the button
named `Add Todoist tasks`. The picker is an in-window dialog labelled
`Add Todoist tasks` (`role="dialog"`, `aria-modal="true"`), so
`entire contents of window 1` includes the search field `Search Todoist tasks`,
each result button `Add to session: <task>` (or `Remove from session: <task>`
once it is in the session), and `Done`. AXPress, Enter and Space all use the
same plain `click` handler on a native `<button>`. Session rows keep
`Reorder <task>; use up and down arrow keys`, `Move <task> up`,
`Move <task> down`, `Remove <task> from session`, and `Set duration for <task>`.

Automation is loopback-only on `http://127.0.0.1:47321` (GET query params or
POST JSON). Every mutating call returns the same session shape as
`GET /session` — `{"tasks":[{"id","content","minutes"}],"totalMinutes"}` —
plus `added` / `moved` / `removed` / `skipped` (with reasons
`already present`, `not found`, or `completed`). The UI updates live; the
timer is never started and Todoist tasks are never completed.

- `/add?ids=a,b,c` appends those Todoist ids (order preserved; already-queued
  ids are skipped). Optional position: `at=top`, `at=3` (0-based),
  `before=<taskId>`, or `after=<taskId>` — the ids stay together as a block.
  If an id is missing from the cached catalog, Focus refreshes Todoist and
  retries before reporting `not found`. The running timer, current task, and
  session order stay unchanged.
- `/add?q=<text>|<text>` (or `{"q":[…]}`) matches open tasks by content the
  same way as before; today/overdue wins when unique, ties go to `ambiguous`.
  A name that is not in the cache also refreshes Todoist before `notFound`.
- `/refresh` pulls the latest Todoist catalog without changing the session,
  current task, or timer. The Add Todoist tasks picker also refreshes on open.
- `/add-local?title=Shower&minutes=15` (also `/add?title=Shower&minutes=15`)
  creates a Focus-only task that never goes to Todoist. It accepts the same
  position params as `/add` (`at`, `before`, `after`, `to`, `up`, `down`) and
  returns a stable `focus:` id. `/move`, `/remove`, and `/set` work on that id.
  Minutes default to 10 when omitted.
- `/move?ids=a,b&to=top|bottom|<index>` (also `before`, `after`, `up=<n>`,
  `down=<n>`) moves ids already in the session as one block.
- `/remove?ids=…` drops tasks from the session only.
- `/clear` empties the session.
- `/set?ids=a,b,c` replaces the whole session with exactly those tasks.
- `/reorder?ids=…` remains available for reordering existing session ids.

Matching deep links: `focus://add`, `focus://add-local`, `focus://move`, `focus://remove`,
`focus://clear`, `focus://set`, and `focus://refresh` with the same parameters. They do **not**
touch the clipboard. `focus://session` still copies the session JSON to the
clipboard. If 47321 is taken, Focus writes the bound URL to `automation.json`
in its user-data folder. The day-rollover **Load today** / **Keep as is**
prompt is a non-modal pill that accessibility can dismiss; it does not block
the picker.

Drag a handle in the main session list to reorder, use the visible up/down
buttons, or focus the handle and press the arrow keys. Moving tasks preserves
the currently focused task and timer. The × removes a task from the session.
**Session options** holds bulk Today/Weekly Planner additions and Clear session.
The list extends alongside the focus and momentum cards. The distraction inbox
and its shortcut have been retired; existing stored notes are not deleted.
The daily goal is local to this device. The progress card uses the existing
synced totals for completed focus intervals.
Timer presets and custom durations save a per-task time goal without editing Todoist estimates. Click a duration in the queue to set that task’s time; the countdown loads it on arrival. A partially worked task resumes its remaining time when revisited.

Validation: `npm test`, then `node copy-app.js` and
`node_modules/.bin/electron test/smoke.cjs`. The smoke test uses an isolated
profile, blocks external API calls, and captures previews in the OS temp folder.
It never reads the production profile or completes a real Todoist task.

### Everyday convenience (3.0.3)

Both window layouts remember their size and position. Saved windows are moved
inside the available display when a monitor is disconnected. The workspace
footer reports the latest successful task sync or a sync failure, and **Sync
now** / **Retry sync** refreshes tasks and device state. Background refreshes
preserve search selection and reuse unchanged search rows. The focus workspace
keeps one vertical scroller on the session queue. Settings and first-run setup
scroll the page instead, so the version footer stays reachable on short windows.

### Actual vs planned history (3.0.24, plan fallback 3.0.25)

The header clock opens **Focus history**. Completing a task logs actual running
time versus the planned duration: the one you set in Focus, or the task's
Todoist duration when you did not set one (the ten-minute default is never
treated as planned). Idle auto-pause after five minutes without
input, and pause on Mac sleep/lock, keep idle time out of the total. History is
stored on this Mac at `~/Library/Application Support/Focus/focus-history.json`
(Electron `userData`). A Todoist comment is queued on complete and retried if
the network fails; skip/remove never writes a history row.

### Task duration policy (3.0.4)

A duration explicitly selected in Focus takes priority. Otherwise, Focus reads
Todoist's task duration and uses 10 minutes when none is available or valid.
Legacy work-session settings and estimate toggles no longer override this rule.
The existing 999-minute timer limit applies. Paused work resumes when its saved
starting duration still matches the task's duration.

### Compact timer (3.0.5)

The three-dot menu switches between Timer only and Timer and task, opens the
full window, adds tasks, navigates, moves the current task to the end, or removes
it from the session. Enable Snap to screen edges there if desired. Drag the grip
to move the pill. The +5 control appears on hover or keyboard focus and is also
in the menu; it extends only the current countdown, preserving the task estimate.
It is unavailable during breaks, overtime, or without a task. With two or more
tasks, a line under the task name reads `Task N of M · K left · ~Xh Ym`: N is
the current place in the queue, K is how many tasks come after it, and the time
is what the timer will run: the time left on the current countdown plus each
later task’s timer length (Focus duration, then Todoist duration, then 10
minutes). During a break the current task counts in full. The
line stays in step as the queue changes, including adds from `focus://add` and
the automation API.

### Miniature task controls (3.0.9)

Previous (‹), Next (›), and Remove from session (×) are always visible in both
miniature layouts. Navigation wraps around the queue and preserves each task's
remaining countdown. Removing a task leaves it open in Todoist. The bar fits
these controls automatically; navigation is disabled when fewer than two tasks
remain, and removal is disabled when empty or while completion is saving.
