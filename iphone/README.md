# Focus Live for iPhone

Focus Live requires iOS 17+ and an existing Live Sync session. Tap **Add tasks** or **Manage tasks**, choose Todoist tasks by date or search, or add a Focus-only task. Swipe to remove, tap Edit to reorder, then Save. Changes from another device merge into your unsaved edits. If both devices reordered the queue, choose which order to keep. Connect Todoist in Settings to browse your account. No new database tables are required.

Task and session end times are estimates assuming immediate work. Settings → Recent History shows up to 100 synced completions. Use Focus 3.2 on Mac or web for the durable local archive.

## Install from the source archive

1. Unzip on your Mac. Keep the iphone and watch folders together. The iPhone target shares the Watch client's sign-in and session code. You can install the iPhone app alone.
2. Open iphone/FocusLive.xcodeproj in Xcode. If using a Git checkout instead of the archive, first install XcodeGen and run `cd iphone && xcodegen generate`.
3. Select both targets in turn under Signing & Capabilities. Choose automatic signing and your Apple team. If needed, give the app a unique bundle identifier and append .widget to that identifier for the extension.
4. Select the FocusLive scheme and your unlocked iPhone. Trust the Mac, enable Developer Mode when prompted and press Command-R. Free Personal Team installations typically need renewal every seven days.

## Try a one-minute timer

1. Sign in to Focus Live with the same Focus login used on your Mac. The optional Todoist API token enables Todoist titles. Without it you see “Todoist task”. Focus-only titles need no token.
2. Start a one-minute Focus-only task in Focus with Live Sync on. Open Focus Live. Tap **Show on Lock Screen & Dynamic Island**. Allow Live Activities if prompted. Task titles can appear on your locked phone.
3. Turn on **Alert when time runs out** and allow notifications. Check the scheduled time. Lock the phone. Check the countdown, then the notification at zero. Long-press the Island on supported phones for the title and end time. Sound depends on notification, silent mode and iOS Focus settings. A paired Watch may receive the alert instead. Avoid also scheduling web push for the same timer.
4. Try another timer. Pause it in Focus and reopen Focus Live. Verify the activity pauses, the scheduled time disappears and no alert fires. Repeat with a duration change and confirm only the replacement alert arrives.

## Quick access

- Enable **Show automatically while open** for hands-free display while Focus Live is active. Hide turns off automatic display. Alert preferences are independent.
- In Shortcuts, find **Show Focus Timer** under Focus Live. Run it with a timer active, or assign a shortcut with that action to the Action Button. Try saying “Siri, show my Focus Live timer.” Unlock if asked. This action requests the latest timer and can start a Live Activity.
- Long-press the Dynamic Island or use the Lock Screen controls to pause, resume, add five minutes or refresh. If the session has changed, the first tap refreshes instead of modifying a different revision. Check the title before tapping again.
- In Focus Live, Start, Pause, Resume and +5 min control the synced clock. Done completes the task, including in Todoist when configured. Skip parks remaining time and puts the task last. The next task waits for Start. Test on disposable Focus-only tasks first. Todoist names and Done/Skip for those tasks require the optional token.
- To install the independent Watch app, see the adjacent watch/README.md. Tap its dial to control the clock. Use its gear for +5 minutes or optional alerts.

## Limits

While active, the app checks every five seconds during countdowns, then every 15 seconds after six unchanged idle checks. Failed reads back off up to 30 seconds. Reopening or tapping Refresh checks immediately. With an activity or alerts enabled it also requests occasional background checks for existing displays and alerts. iOS chooses when to run them. They may never run, especially while locked, in Low Power Mode or with Background App Refresh off. Credentials remain in the device-only, unlocked Keychain. No push entitlement is used.

A Mac change cannot immediately wake a sleeping phone. Use the Shortcut, refresh button or reopen Focus Live. A stale alert may fire or the display may stay at zero. Native starts and extensions use a shared deadline. Web and Mac clients mirror it without automatically recording time, scheduling web alerts or running automatic breaks. Use one local alert source to avoid duplicates. Sign-out clears the activity and local alert.

Use Settings → Connect Todoist to add a token without signing out. Each device stores its own token. Check both light and dark appearances, long task names, paused countdowns, and Lock Screen controls on the device.
