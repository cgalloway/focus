# Focus 4.0 parity and rollout

Focus 4.0 puts the daily iPhone timer in one native app. The production Live Sync project stays in place. Mac and web check a visible countdown about every 2 seconds so a pause from the phone is not stuck behind the idle 30 second poll. This branch does not deploy or publish.

## Daily features

| Feature | Native iPhone | Notes |
| --- | --- | --- |
| Sign in and create a Live Sync session | Yes | Same account as Mac and Watch |
| Start, pause, resume, reset, +5 | Yes | Owner is `focus-native` |
| Done, Skip, parked remainder | Yes | Next timer pauses unless iPhone auto-start is on |
| Todoist duration, then 10 minutes | Yes | A saved plan is kept |
| Task picker, search, Tomorrow, Weekly Planner | Yes | Assigned-elsewhere tasks stay hidden |
| Focus-only tasks | Yes | Title stays in `focusTitles` |
| Day rollover prompt | Yes | Load today or keep the session |
| Pomodoro breaks, auto-start, sound, haptics | Yes | iPhone applies these after its own completion |
| History and minute totals | Yes | Local archive plus Live Sync receipts |
| Todoist completion comment | Yes | `Focus: …` text, no task title in the session row |
| Live Activity, shortcut, local alert | Yes | Five-minute and time-up alerts. Watch schedules them when the Watch app is installed. No paid capability |
| Dark mode and smaller phone layout | Yes | Timer controls scroll above the tab bar |
| Watch session, Done, Skip, +5 | Yes | Watch installs from the iPhone app. Sign in on iPhone; WatchConnectivity sends credentials. Live Sync remains the shared session. |
| Mac 3.2 Live Sync fields | Yes | Revision writes keep optional state fields |

## Not in this native app

- The older Todoist `Focus Sync` / `focus-state` blob. Live Sync is the shared session.
- Web push.
- Mac compact bar and idle pause.
- A separate Focus goal chip. Duration on the timer sets the plan used for comments and History.
- The Focus Live queue-conflict chooser. A stale edit is rejected and the list reloads on the next refresh.
- Physical-device, Lock Screen, and seven-day Personal Team renewal checks. Those need the installed phone and Watch.
- WatchConnectivity while the Watch is unpaired or far away. Sign in on the Watch manually only when the phone cannot deliver credentials.

## Paid Apple capabilities

None required for the current Personal Team build. The app uses local Live Activities, local notifications, Keychain, and background fetch. It does not use push notifications, Sign in with Apple, or an App Group beyond what the existing Watch complication already uses.

Instant Lock Screen updates when a Mac or Watch changes the timer while the phone is asleep would need Apple Push (APNs) and ActivityKit remote updates. That requires a paid Apple Developer Program membership, an APNs auth key uploaded for the app, and code that requests a Live Activity with `pushType: .token` and sends content-state pushes from a server. This checkout intentionally keeps `pushType: nil` so Personal Team installs stay free.

## Migration

1. Leave the Home Screen web app installed until the native app has been used for a session.
2. Install Focus 4.0 over Focus Live. The bundle id is the same, so the existing Live Sync sign-in can remain.
3. Add the Todoist token if this phone does not already have one.
4. Confirm Settings shows Live Sync and the same task the Mac or Watch shows.
5. Install the paired Watch app from the iPhone Focus build (`FocusLive.app/Watch/FocusWatch.app`, bundle id `com.carlgalloway.focus.live.watchkitapp`). Sign in once on the phone; the Watch receives credentials when it is nearby. Remove any older `com.carlgalloway.focus.live.watch` or watch-only `com.cgalloway.focus.wrist` install before relying on WatchConnectivity.

## Rollback

1. Delete the 4.0 build only if a return to Focus Live is required. Reinstall the previous Focus Live build with the same bundle id.
2. Mac 3.2 can keep using the Live Sync row. A Mac build from before the faster countdown check still waits for its live notice or the 30 second poll.
3. Do not delete the Live Sync row or Todoist tasks as part of rollback. History stored only on the phone is local to that install.

## Test hosts

Run `node test/native-mock.js` and launch the simulator app with `FOCUS_MOCK_BASE=http://127.0.0.1:8791`. The mock accepts any email and password, serves fictional tasks, and sends a local Live Sync notice when the row changes. A launch without that variable uses production hosts.
