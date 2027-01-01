# Focus for iPhone

Focus 4.1.0 is the native iPhone app. It replaces the Focus Live companion for daily use and talks to the same Live Sync session as Focus 3.2 on Mac and the Apple Watch app. The web app stays available. Bundle identifier `com.carlgalloway.focus.live` is unchanged, so an installed Focus Live build updates in place and keeps its Keychain sign-in.

Requires iOS 17+. The Mac app does not need to be open.

## What the phone does

Four tabs: Focus, Tasks, History, and Settings.

- Focus starts, pauses, resumes, resets, and adds five minutes. Done completes the current task, including in Todoist when a token is saved. Skip parks any remaining time and moves that task to the end. After Done, the next task starts when Auto-start next task is on, which is the default.
- Duration uses a saved Focus plan, then the Todoist duration, otherwise 10 minutes. Plans are not given the 10-minute fallback when they are already set.
- Tasks can add Todoist tasks by Today & overdue, Today, Overdue, Tomorrow, or All tasks, search, add today’s tasks, add the Weekly Planner filter, and add a Focus-only task. The current task can be changed from the session list. Swipe to remove and Edit to reorder.
- When the saved session day is earlier than today, Focus asks whether to load today’s tasks or keep the current session.
- History keeps completions on this phone and imports recent Live Sync receipts. Today and the last 7 days are minute totals.
- Settings holds Live Sync, the Todoist token, Pomodoro breaks, auto-start, sound, haptics, Lock Screen display, timer alerts, and appearance.
- Live Activities, the Show Focus Timer shortcut, and deadline alerts remain. They do not need a paid Apple Developer capability.

The paired Watch app receives Live Sync credentials from the phone over WatchConnectivity. Live Sync remains the source of truth for the shared session. Watch actions still leave the next timer paused. Auto-start and Pomodoro run on the iPhone after a phone completion.

## Install from a Git checkout

1. Keep the `iphone` and `watch` folders together. The iPhone project embeds the Watch app and watch-face complication.
2. Install XcodeGen and run `cd iphone && xcodegen generate`.
3. Open `iphone/FocusLive.xcodeproj`. Select FocusLive, FocusWidget, FocusWatch, and FocusLauncher, choose automatic signing and your Personal Team. Keep `com.carlgalloway.focus.live`, `.widget`, `.watchkitapp`, and `.watchkitapp.launcher` when updating. Delete any older `com.carlgalloway.focus.live.watch` install from the Watch before the first Command-R.
4. Select the FocusLive scheme and your unlocked iPhone. Enable Developer Mode if asked and press Command-R. The Watch app embeds at `FocusLive.app/Watch/FocusWatch.app` and installs with the phone. A free Personal Team install typically needs renewal every seven days.
5. Sign in with the Focus Live Sync email and password, then add the Todoist API token. Create a session if this account does not have one yet, and add tasks. Keep the unlocked Watch nearby so it can receive the sign-in.

## Test builds

A normal install uses the production Live Sync and Todoist hosts. Simulator checks in this change set `FOCUS_MOCK_BASE` and run `node test/native-mock.js`, which listens on `127.0.0.1:8791`. Those launches show `TEST BUILD · mock data only`. If the mock is unset, the app uses the production hosts. Do not point a test launch at a real account.

iOS Simulator HTTP to the mock needs App Transport Security relaxed on the built test app only. That exception is not part of the source Info.plist.

## Lock Screen and Shortcuts

- Show on Lock Screen starts a Live Activity for the current deadline. Show automatically while open does the same while Focus is active.
- Timer alerts schedule a local notification five minutes before the current task ends, and again when time is up. A task of five minutes or shorter skips the first alert. Pause, stop, or moving to the next task cancels and reschedules. Allow notifications on the iPhone and Apple Watch the first time Focus asks. When the Watch app is installed, the Watch schedules those alerts so they fire even if Focus is not in the foreground. The iPhone does not also schedule them, so the Watch is not notified twice.
- Shortcuts lists Show Focus Timer. The phrase is “Show my Focus timer” after the display name change. The action still requires the phone to be unlocked when iOS asks.

## Limits

The phone and Watch listen for the existing Live Sync notice, then re-read the shared row. While that notice is connected, a countdown still gets a backup check every five seconds and an idle session waits 30 seconds. If the notice is unavailable, a visible countdown is checked every two seconds. Mac and web keep counting from the shared deadline, and while that countdown is on screen they check the session about every 2 seconds so a pause from the phone shows up promptly. Credentials stay in the device-only Keychain. No push entitlement is used.

After you leave Focus, the phone keeps Live Sync for the short background execution window iOS grants, updates any Live Activity from that read, and asks for a background refresh again soon (about a minute while a Live Activity is showing). Once the phone is fully asleep, iOS only runs that refresh when it chooses to. A Mac or Watch change does not get an Apple Push wake on this Personal Team build, so a sleeping phone can still show a stale Lock Screen countdown until Focus opens again or a background refresh runs. Instant remote Live Activity updates would need a paid Apple Developer account, an APNs key, and Live Activity push tokens. Reopen Focus or use the shortcut to force a refresh. Native completions write Live Sync receipts and, for Todoist tasks, a comment in the same form as Mac History. They do not write the older Todoist Focus Sync blob. Mac 3.2 continues to use the Live Sync row.

While a completion is reserved, other devices wait. Todoist and Live Sync cannot commit together. If a completion is interrupted, check Todoist and refresh before trying again.
