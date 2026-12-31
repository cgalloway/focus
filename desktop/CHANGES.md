## 3.2.3 — Focus-only tasks from the API and a timed quick add

- `/add-local?title=Shower&minutes=15` and `/add?title=…&minutes=…` create a session task that never goes to Todoist. The response includes a stable `focus:` id for `/move`, `/remove`, and `/set`.
- `focus://add-local` and `focus://add?title=` do the same from a URL.
- The session form now takes a title and minutes. Focus-only rows stay unlabeled as Todoist links, survive a restart, and finish without a Todoist call.

## 3.2.2 — Add tasks mid-session without a restart

- `/add` and `/set` refresh Todoist when an id or name is missing from the cache, so a task created after launch can join the session on the first try.
- `/refresh` and `focus://refresh` pull the latest catalog without changing the session, current task, or running timer.
- Adding a task no longer pauses or re-arms the current countdown. The Add Todoist tasks picker refreshes when it opens.

## 3.2.1 — Faster pause sync from other devices

- While a countdown is on screen, Focus checks Live Sync about every 2 seconds and re-reads shortly if a live notice still shows the previous revision, so a pause from the phone is not stuck behind the idle 30 second poll.

## 3.1.4 — Tomorrow in the Todoist picker

- Choose Tomorrow in Add Todoist tasks to pick individual tasks for this session while keeping their original due dates.

## 3.1.3 — Session finish times

- See when each task and the full session should finish. Estimates follow your current timer, saved time, queue order and Pomodoro breaks.

## 3.1.2 — Live Sync settings on Mac

- Click anywhere on the Live Sync row to open the sign-in controls. The row no longer acts as a handle for dragging the Mac window.

## 3.1.1 — Focus-only tasks

- Type a task directly into the session queue. Use the timer and finish it in Focus without creating or closing a Todoist task. Live Sync shares the title with your other signed-in devices.

## 3.1.0 — Optional live sessions

- Sign in to Live Sync in Settings on both devices to share the queue, current task and timer. Todoist remains the source of task details.

## 3.0.27 — Faster task search and more consistent sessions

- Search shows the first 50 matches immediately. Select Show more tasks to see the next 50.
- Focus refreshes saved task titles on launch and skips unnecessary work when Todoist has no changes.
- The main view now reflects idle pauses and uses the same local due dates as the task picker.

## 3.0.26 — Time left matches the Focus timer

- The `~Xm` on the compact bar's session line now adds what is left on the current timer to the length each later task's timer will start at (Focus duration, then Todoist duration, then 10 minutes). It counts down live while you focus.
- During a break the current task counts at its full length; during overtime it counts as 0.
- The time is always shown, including on the last task.

## 3.0.25 — History uses Todoist durations as the plan

- When a task has no duration set in Focus, history and the Todoist comment now use its Todoist duration as the plan, so rows show `8m plan` instead of `no plan`. A Focus duration still wins, and the 10-minute default never counts as a plan.
- Records note where the plan came from (`plannedSource`: `focus` or `todoist`). Entries logged before this update keep `no plan`.
- Read the task type even when a note follows it, so `Name · DB4 ⚠️ no reply` counts as DB4 instead of Other.

## 3.0.24 — Actual vs planned history

- Track actual running time per Todoist task across sittings, with a 5-minute idle auto-pause (and pause on Mac sleep/lock) so idle time is not counted.
- Planned time is only a duration set in Focus; otherwise history logs actual alone.
- Completing a task writes a local history record and queues a Todoist comment such as `Focus: 12m actual vs 8m planned (+4m)`. Skip/remove does not log.
- Add a History screen from the header clock button, with per-type averages and a combined CS summary.

## 3.0.23 — Settings scroll, and a larger compact task title

- Unlock page scrolling while Settings (or first-run setup) is open, so the version line and update controls are reachable again.
- Tighten Settings spacing on short windows so more of the form fits before you need to scroll.
- Keep the focus workspace on its single session-queue scroller.
- Raise the compact task title from 13px to 16px (with a slightly heavier weight) so the name is easier to read without matching the 24px timer. The session line under it stays matched to the Ready label.

## 3.0.22 — Session progress on the compact bar

- Show a secondary line under the task name, in the same gray as the timer status: `Task N of M · K left · ~Xh Ym`.
- N is the current task’s place in the queue. K counts tasks after it. The time is the sum of those tasks’ Todoist durations, and it is left off when none of them have one.
- Hide the line when the session is empty or has a single task. It updates as tasks are completed, skipped, navigated, or added, including `focus://add` and the local automation API.

## 3.0.21 — Insert, move, and replace session blocks

- `/add` accepts an optional position (`at`, `before`, `after`) so a block of ids stays together at the top, an index, or beside another task.
- New `/move`, `/set`, plus POST support on `/remove` and `/clear`. Responses include `skipped` reasons (`already present`, `not found`, `completed`).
- Matching `focus://add|move|remove|clear|set` deep links mutate the session without touching the clipboard.
- Automation never starts the timer and never completes Todoist tasks.

## 3.0.20 — Session automation by name, and one scrollbar

- Add `GET/POST /add?q=` so a bot can queue open Todoist tasks by content match, with `notFound` and `ambiguous` results when a query is missing or tied.
- Add `GET /remove`, `GET /clear`, and `GET /reorder` for full session control without the UI.
- Include each task’s Todoist `minutes` and a `totalMinutes` total on every automation `tasks` payload.
- Keep the desktop Focus window to one vertical scroller: the session queue, not the page and the queue together.

## 3.0.19 — Check for Updates can reach GitHub

- The update check called a missing `fetchImpl` and showed “fetchImpl is not a function” before any download. It now uses Electron’s network fetch.
- Focus 3.0.17 and 3.0.18 still have that broken check, so this build has to be installed from the DMG once. Later checks can update from the button.

## 3.0.18 — Picker stays in the window accessibility tree

- Draw **Add Todoist tasks** as an in-window dialog (`role="dialog"`, `aria-modal`, `aria-label="Add Todoist tasks"`). The native top-layer `<dialog>` was on screen and accepted typing, but System Events’ `entire contents of window 1` did not include its search field or buttons.
- Keep the names scripts look up: **Search Todoist tasks**, **Add to session: …** / **Remove from session: …**, **Done**, and the session-row labels for reorder, move up, move down, remove, and set duration. The opener button is named **Add Todoist tasks**.
- `focus://session` copies the current session to the clipboard as `{"tasks":[{"id","content"}]}`. `GET http://127.0.0.1:47321/session` returns that JSON, and `POST http://127.0.0.1:47321/add?ids=` adds tasks the same way `focus://add` does.

## 3.0.17 — Install unsigned updates without ShipIt

- Download the `desktop-latest` zip, verify its sha512, and replace Focus.app after quit.
- Clear the quarantine flag on the new app so later updates do not hit the “code object is not signed at all” installer error.
- The first install of an unsigned build still needs the one-time macOS allow.

## 3.0.16 — Clear stale Todoist tasks from the picker

- Store the Todoist sync token alongside the cached tasks and require them to match on restore; a mismatch forces a clean full sync, so completed or rescheduled tasks no longer linger as overdue.
- Make **Refresh** in **Add Todoist tasks** and **Sync now** run a full sync.
- Drop tasks from deleted or archived projects during incremental syncs.
- Read due times with UTC offsets in local time, so tasks due today are not shifted a day.
- Add a **Due today only** filter to the task picker.

## 3.0.15 — In-app auto-update

- Check GitHub’s `desktop-latest` release on launch and from **Focus → Check for Updates…** or Settings → **Check for updates**.
- Download in the background, then offer **Restart now** when ready (`electron-updater`).
- Publish zip + `latest-mac.yml` alongside the DMG so packaged apps can update without a manual download.

## 3.0.14 — Accessibility click and scriptable adds

- Enable Chromium’s full renderer accessibility tree so macOS AXPress / System Events clicks on **Add Todoist tasks** open the picker (plain `click` on a native `<button>`, no pointer-only or `isTrusted` gates).
- Keep picker accessible names: group **Add Todoist tasks**, search field **Search Todoist tasks**, result buttons **Add to session: …** / **Remove from session: …**, and **Done**.
- Add `focus://add?ids=<todoistId>,<todoistId>` (and `window.focusAddTasksByIds`) to append tasks without the UI.
- Make **Load today** / **Keep as is** dismissible via accessibility click; the prompt stays non-modal and does not block the picker.

## 3.0.13 — Compact controls stay put

- Order the miniature bar as timer, play/pause, Previous, Next, Remove, Complete, then the task title, so the controls no longer shift when the title length changes.
- Keep the pill's left edge where it was placed as it resizes; it no longer sticks to the right screen edge. A title too long for the screen moves it left only until a shorter one fits.
- Widen the timer slot so overtime does not push the controls.
- Smoke test: the controls hold the same screen position across a short and a long title.

## 3.0.12 — Housekeeping

- Keep one shared list of bundled interface files, with a test that the service worker and index.html stay in step with it.
- Remove an unused loading spinner and two settings that were saved but never read.
- Drop the obsolete cross-origin font cache from the service worker.
- No change to timer, session, sync or Todoist behavior.

## 3.0.11 — Manage the session in place

- Reorder directly in the expanded session list by dragging, move-up/down buttons, or arrow keys on the handle. Preserve the current task and its countdown, overtime, or break.
- Remove tasks from either the main list or the Todoist picker without completing or deleting them in Todoist. The picker includes an In your session filter and protects against accidental double clicks.
- Remove the distraction inbox, capture controls, and D shortcut; retain stored notes. Extend the session beside both the focus and momentum cards, with Today/Weekly Planner/Clear under Session options.
- Route compact Add controls to the same picker. Align duration presets, button labels, dialog appearance, dark colors, keyboard focus and Escape behavior.
- Preserve timers when saving settings, adding tasks, and removing other tasks. Keep work controls safe while a completion is pending.

## 3.0.10 — Add existing Todoist tasks

- Add a labeled Add Todoist tasks button beside the session heading and an A keyboard shortcut.
- Pick today's and overdue tasks, browse all tasks, or search names, descriptions, projects and labels in a dedicated dialog.
- Append tasks once while preserving the current task and running timer; show Added feedback and retain saved tasks when refresh fails.
- Keep session arranging separate, improve text contrast and button sizes, and prevent overlapping status notices.

## 3.0.9 — Direct miniature task controls

- Keep Previous, Next, and Remove from session visible in both miniature layouts, with accessible labels and hover hints.
- Fit the bar around all controls, including older saved window sizes and long task titles.
- Reuse the existing task navigation and session removal behavior: switching preserves countdowns, and removal leaves the task open in Todoist.
- Disable navigation for a single task and removal for an empty session or while a Todoist completion is pending.

## 3.0.8 — Every task continues into overtime

- Continue counting up past zero for Todoist estimates and the ten-minute default, as well as manually chosen durations.
- Keep overtime tied to the focused task; Pomodoro breaks wait until the task is completed, while break timers still finish normally.
- Make expiry notifications accurately describe counting overtime.
- Verify countdown expiry, increasing overtime in both displays, task switching, and break behavior in the isolated desktop tests.

## 3.0.7 — Confirm Todoist completion

- Keep tasks in the session until Todoist acknowledges completion, including the compact checkmark.
- Show saving, failure, and confirmed-completion feedback; explain that recurring tasks schedule their next occurrence.
- Bound requests to 15 seconds and retain command IDs so retries after interruptions do not repeat a recurring completion.
- Resolve older cached task IDs, handle command-level errors, and prevent older sync responses from restoring a just-completed task.
- Exercise completion, offline/auth/timeout failures, repeated clicks, navigation, sync races, and local tracking errors in isolated tests.

## 3.0.6 — Automatic compact sizing and readable menu

- Fit the task pill to its task name, reserving room for controls even on hover.
- Keep the bar on the current screen; wrap exceptionally long names and grow vertically as needed.
- Replace the clipped macOS popup with a separate opaque menu panel, supporting keyboard navigation and Escape.
- Verify growing/shrinking titles, wrapping, screen bounds, and menu selection from the timer-only layout.

## 3.0.5 — Compact timer redesign

- A tighter task pill and a timer-only option, each with its own saved window size.
- Visible play/pause and completion controls; native menu for navigation, Do later, removal, layout, optional edge snapping, and expanding.
- Add five minutes to the current countdown without changing the task estimate; preserve the extension across task switches.
- Move tasks to the end of the session while retaining remaining time.
- Show paused/break/overtime state, a bottom progress line, a drag grip, and an Add a task empty state.
- Keep compact notifications from covering the controls.
- Includes the Todoist-duration and ten-minute-default behavior from 3.0.4.

## 3.0.4 — Todoist task durations and ten-minute default

- Use a saved Focus task duration first, then the Todoist duration, then 10 minutes.
- Apply the same duration policy to countdowns, session estimates, planning, and duration-editor defaults.
- Ignore legacy work-length and estimate-toggle settings; replace conflicting controls with an explanation in Settings.
- Preserve valid paused countdowns and explicit per-task durations.

## 3.0.3 — Everyday performance and convenience

- Keep unchanged Manage Tasks rows and preserve search selection during refreshes.
- Coordinate background task and device syncing on one schedule.
- Skip unchanged timer control and visual-state updates.
- Restore main-window size and position; recover windows from disconnected monitors.
- Show task sync success time, task/device sync failures, and a manual retry button.
- Verified with unit tests and the isolated desktop smoke test, including search row reuse and timer control mutation checks.

# Focus 3.0.2

- Fix saved task durations being ignored when their legacy Challenge timer switch was off. Any saved task duration now controls the countdown and planner regardless of that old flag.
- Remove the on/off switches from the duration chip and editor. A selected duration is always active; “Use default duration” removes the custom value explicitly.
- Add a five-minute main preset. Label historical elapsed time as “spent total” to distinguish it from the selected countdown length.
- Regression: restore a disabled five-minute goal with an obsolete 24:47 remainder from a 25-minute interval; verify a 5:00 countdown, five-minute estimate, and five-minute selection from the editor after reload.

# Focus 3.0.1

- Save timer presets and custom durations to the selected task, including a new 10-minute preset. Each new task loads its chosen duration; revisiting partially worked tasks resumes their remaining time.
- Edit any task’s duration directly from the session queue. New selections replace stale parked countdowns, and editing the running task re-arms its timer to the new length.
- Enable Todoist time estimates once for existing installations, so tasks with estimates start with those lengths. Tasks without a selected duration or estimate use the default work interval.
- Verify custom 10-minute and queued 20-minute durations, switching before first start, paused resumption, duration changes during a running interval, persistence, and a simulated completion advancing to the next 20-minute countdown. External API traffic is blocked during tests.

# Focus 3.0.0

- Rebuild the main workspace with a responsive session queue, warm light/dark themes, clearer timer controls and a wider default desktop window. Compact mode and the original storage origin are preserved.
- Plan a focus block against a 30–180 minute budget. Suggestions favor overdue work, today, then priority; applying brings those tasks to the front without removing the rest. Planning uses whole-task estimates, excludes breaks, and requires pausing or finishing the active interval.
- Capture distractions with D, review or dismiss them later, and keep the timer running. Notes and the daily goal are saved on this device only.
- Add a daily focus goal and seven-day chart using existing combined sync statistics. Focus minutes reflect completed intervals, matching the existing statistics model.
- Add 15/25/50-minute presets, keyboard-accessible timer editing, and a focused view (Z) that hides the surrounding workspace.
- Remove remote font requests, reuse unchanged timer digits/icons, and batch workspace updates with animation frames. Task rows and the chart rebuild only when their underlying data changes.
- Fix global shortcuts intercepting typing and focused-button activation. New dialogs trap focus and isolate keyboard events from task completion.

Validation: eight unit/regression tests plus an isolated Electron smoke test with external API access blocked. Covers planner ordering and budget, note escaping and persistence across reload, timer controls, focus view, narrow layout, compact restore, and DOM reuse over 100 identical timer updates. Desktop screenshots inspected in light and dark themes; narrow-window layout checked. No live Todoist tasks were completed during testing.

# Focus 2.0.1

- Serve the tested, bundled interface at the existing HTTPS origin inside Electron. This removes website availability from startup and keeps existing local storage. Desktop interface updates now require a rebuild.
- Compare merged sync state with the freshly fetched remote state to avoid unchanged uploads and repair remote regressions.
- Capture local changes after network reads; queue a follow-up when a sync request arrives during another request.
- Bound sync requests to 20 seconds and report oversized sync payloads as failures.
- Skip hidden-window task polling and redundant main timer digit rendering.
- Escape quotation marks in task/project markup.
- Restrict native IPC to the app's main frame and route outside navigation to the browser.
- Preserve normal window bounds on repeated compact requests and save pending compact bounds on close.
- Update Electron to 44.2.0 and electron-builder to 26.15.3; add a reproducible dependency lockfile.

Validation: five sync regression tests, isolated Electron launch/renderer checks,
original storage origin, text escaping, repeated compact toggle and restore.
The isolated smoke test blocks external APIs and does not complete real tasks.
Run `npm test` and `node_modules/.bin/electron test/smoke.cjs` from this directory
(after `node copy-app.js`).
