# Focus Watch

The daily Watch client ships inside the iPhone Focus app (`iphone/FocusLive.xcodeproj`). Bundle identifiers are `com.carlgalloway.focus.live.watchkitapp` and `com.carlgalloway.focus.live.watchkitapp.launcher` (Apple requires the `.watchkitapp` suffix for companion Watch apps). Sign in on the phone; WatchConnectivity delivers credentials when the Watch is nearby. Live Sync remains the shared session.

The older watch-only project in this folder (`FocusWatch.xcodeproj`, `com.cgalloway.focus.wrist`) is kept for transitional Personal Team installs and CI. Prefer the combined iPhone build for new installs.

## Install with the iPhone app

1. Confirm **Settings → Live Sync** says **Live** in Focus on your phone. Start with a Focus-only task and a second task for testing.
2. On your Mac, install an Xcode version that supports the watchOS version on the watch. Install watchOS support under **Xcode → Settings → Components**. Add your Apple Account under **Settings → Accounts**.
3. Connect your unlocked iPhone to your Mac, trust the Mac and allow pairing. Enable Developer Mode in **Settings → Privacy & Security** on both phone and watch when prompted. Keep the unlocked watch near the paired iPhone.
4. From the repo root, run `cd iphone && xcodegen generate`, then open `iphone/FocusLive.xcodeproj`. Under FocusLive, FocusWidget, FocusWatch, and FocusLauncher, choose **Signing & Capabilities**, automatic signing and your Personal Team.
5. Choose the FocusLive scheme and the unlocked iPhone as the destination. Press **⌘R**. A free Personal Team typically requires another build every seven days. The Watch app and complication install with the phone.
6. Sign in on the phone. Keep the Watch nearby so it can receive credentials. Settings → Account can send the sign-in again. Manual Watch sign-in remains under **Sign in on Watch** if the phone is unavailable.

## Behavior

The watch listens for the same Live Sync notice Mac and web already use, then re-reads the shared row. While that notice is connected, a countdown still gets a backup check every five seconds and an idle session waits 30 seconds. If the notice is unavailable, a visible countdown is checked every two seconds. The first failed read retries after one second, then later failures back off up to 30 seconds. Refresh checks immediately. A Todoist title miss leaves the timer on screen. The countdown uses the shared end timestamp. Wrist-down refresh is controlled by watchOS. A GPS watch needs its paired phone or Wi-Fi for network operations. There is no always-on network connection or guaranteed background polling.

Skip puts the active task last and parks positive remaining time. Done removes a Focus-only task or asks Todoist to close the current occurrence before advancing. A saved timer is restored for the next task, otherwise the app uses a known Todoist duration or ten minutes. The next timer stays ready or paused. Tap the timer to start, pause or resume. Use the gear for +5 minutes and timer alerts. Alerts buzz five minutes before the current task ends, and again when time is up. A task of five minutes or shorter skips the first buzz. Pause, stop, extend, or a new current task cancels and reschedules. The iPhone wakes the Watch over WatchConnectivity when Live Sync changes, including a timer started on the Mac, so the Watch can reschedule even if Focus is not in the foreground. Allow notifications on the Watch the first time Focus asks. Native completions sync through Recent History. They do not post comments, schedule web push or trigger automatic breaks. Actions are disabled during breaks. Projected times assume immediate work.

Only the signed-in user's row can be updated. Writes match the displayed revision. A stale command requires a refresh. Todoist completions first reserve the revision for 90 seconds, with a retry UUID. If the network drops, check Todoist and refresh Focus before retrying. Todoist and Supabase cannot commit atomically. A disconnected client can lag. Without the optional token, Todoist titles and Done/Skip are unavailable. The token and Supabase session are held in device-only Keychain storage. Passwords are never saved. Signing out on the phone clears Watch credentials when the Watch is reachable.

## Check before daily use

With both screens visible, start a test countdown on the phone, confirm the watch shows the same title and time, tap Skip, and verify the phone advances and preserves the skipped row. Finish a disposable Focus-only task on the watch. Check Todoist completion separately on a disposable task. Test with the phone offline and the watch off Wi-Fi before relying on reconnect behavior.

## Watch face

Run Focus on the paired Watch. Hold the watch face, choose Edit, swipe to Complications, tap a supported slot and choose Focus. Circular shows an orange progress ring and the countdown. Corner shows a curved orange gauge, the countdown, and the task name. Inline shows `Task name · 8:42`. Rectangular shows the task, a large orange countdown, a progress bar, and `Next: <next task>`. The rectangular complication can also appear in the Smart Stack. Tapping opens Focus. The Watch app writes the current task, end date, duration, and next task into the App Group `group.com.carlgalloway.focus.live` whenever the session or timer changes, then reloads widget timelines. Paused faces keep the task name and remaining time. Idle faces show Focus. Keep both Watch targets on the same team and retain the App Group in both entitlement files. Open Focus on the Watch to pick up remote changes. watchOS controls refresh timing.

Tap the task heading to read long titles. Test a paused 09:42 timer, a long title, overtime, a break, and reconnecting Todoist while staying signed in. Check that the name updates without a session edit.

## Standalone watch-only project

`watch/FocusWatch.xcodeproj` still builds `com.cgalloway.focus.wrist` for the previous Personal Team install path. Use it only while migrating. New installs should come from the combined iPhone project.
