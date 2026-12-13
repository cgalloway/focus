# Focus Live for iPhone

This iOS 17+ companion reads the existing Focus Live Sync session. It leaves the queue and timer controls in Focus. No push server or new database tables are required.

## Install from the source archive

1. Unzip on your Mac. Keep the iphone and watch folders together. The iPhone target shares the Watch client's sign-in and session code. You can install the iPhone app alone.
2. Open iphone/FocusLive.xcodeproj in Xcode. If using a Git checkout instead of the archive, first install XcodeGen and run `cd iphone && xcodegen generate`.
3. Select both targets in turn under Signing & Capabilities. Choose automatic signing and your Apple team. If needed, give the app a unique bundle identifier and append .widget to that identifier for the extension.
4. Select the FocusLive scheme and your unlocked iPhone. Trust the Mac, enable Developer Mode when prompted and press Command-R. Free Personal Team installations typically need renewal every seven days.

## Try a one-minute timer

1. Sign in to Focus Live with the same Focus login used on your Mac. The optional Todoist API token enables Todoist titles. Without it you see “Todoist task”. Focus-only titles need no token.
2. Start a one-minute Focus-only task in Focus with Live Sync on. Open Focus Live. Tap **Show on Lock Screen & Dynamic Island**. Allow Live Activities if prompted. Task titles can appear on your locked phone.
3. Turn on **Alert when time runs out** and allow notifications. Check the scheduled time. Lock the phone. Check the countdown, then the notification at zero. Long-press the Island on supported phones for the title and end time. Sound depends on notification, silent mode and iOS Focus settings. A paired Watch may receive the alert instead. Avoid also scheduling web push for the same timer.
4. Try another timer. Pause it in Focus and reopen Focus Live. Verify the activity and scheduled time disappear and no alert fires. Repeat with a duration change and confirm only the replacement alert arrives.

## Limits

The app checks the session every five seconds in the foreground. iOS counts down and schedules a local notification using the last known deadline. Reopen Focus Live after changing, skipping, completing or pausing elsewhere. During suspension or an outage the old alert may still fire. The display can remain at zero until iOS removes it or you reopen Focus Live. Automatic remote updates while locked would require an ActivityKit push service.

Hiding the activity leaves alerts enabled. Turn the alert switch off to cancel. Sign-out removes both. A paused or finished timer needs a new activity when you resume. The app does not change your Focus session.
