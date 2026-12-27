# Focus Watch 1.0

A standalone watchOS 11+ client for Focus 4.0 on iPhone and Focus 3.2 on Mac. Designed for the 46 mm Series 10 and usable on 42 mm. No additional database setup is needed. The Watch signs in on its own and reads the same Live Sync row.

## Install on a paired Apple Watch

1. Confirm **Settings → Live Sync** says **Live** in Focus on your phone. Start with a Focus-only task and a second task for testing.
2. On your Mac, install an Xcode version that supports the watchOS version on the watch. Install watchOS support under **Xcode → Settings → Components**. Add your Apple Account under **Settings → Accounts**.
3. Connect your unlocked iPhone to your Mac, trust the Mac and allow pairing. Enable Developer Mode in **Settings → Privacy & Security** on both phone and watch when prompted. Keep the unlocked watch near the paired iPhone.
4. Open **watch/FocusWatch.xcodeproj** in Xcode. Under both the FocusWatch and FocusLauncher targets, choose **Signing & Capabilities**, automatic signing and your Personal Team. Keep the existing bundle identifiers when updating. If changing the app identifier, append .launcher to it for the extension.
5. Choose the FocusWatch scheme and the paired watch as the destination. Press **⌘R**. A free Personal Team typically requires another build every seven days. This installs directly on the watch, without TestFlight.
6. Use your Focus Live Sync email and password. You can type on the paired iPhone when it offers Watch keyboard input. For Todoist tasks enter the same account’s personal API token in the optional field. Keep tokens private. Use the gear → Connect Todoist to add or update the token after signing in.

## Behavior

The watch listens for the same Live Sync notice Mac and web already use, then re-reads the shared row. While that notice is connected, a countdown still gets a backup check every five seconds and an idle session waits 30 seconds. If the notice is unavailable, a visible countdown is checked every two seconds. The first failed read retries after one second, then later failures back off up to 30 seconds. Refresh checks immediately. A Todoist title miss leaves the timer on screen. The countdown uses the shared end timestamp. Wrist-down refresh is controlled by watchOS. A GPS watch needs its paired phone or Wi-Fi for network operations. There is no always-on network connection or guaranteed background polling.

Skip puts the active task last and parks positive remaining time. Done removes a Focus-only task or asks Todoist to close the current occurrence before advancing. A saved timer is restored for the next task, otherwise the app uses a known Todoist duration or ten minutes. The next timer stays ready or paused. Tap the timer to start, pause or resume. Use the gear for +5 minutes and an optional local deadline alert. A change elsewhere can leave that alert out of date until you reopen Focus. Enable alerts on only one device to avoid duplicates. Native completions sync through Recent History. They do not post comments, schedule web push or trigger automatic breaks. Actions are disabled during breaks. Projected times assume immediate work.

Only the signed-in user's row can be updated. Writes match the displayed revision. A stale command requires a refresh. Todoist completions first reserve the revision for 90 seconds, with a retry UUID. If the network drops, check Todoist and refresh Focus before retrying. Todoist and Supabase cannot commit atomically. A disconnected client can lag. Without the optional token, Todoist titles and Done/Skip are unavailable. The token and Supabase session are held in device-only Keychain storage. Passwords are never saved. Signing out clears local credentials.

## Check before daily use

With both screens visible, start a test countdown on the phone, confirm the watch shows the same title and time, tap Skip, and verify the phone advances and preserves the skipped row. Finish a disposable Focus-only task on the watch. Check Todoist completion separately on a disposable task. Test with the phone offline and the watch off Wi-Fi before relying on reconnect behavior.

## Watch face

Run FocusWatch on the paired Watch. Hold the watch face, choose Edit, swipe to Complications, tap a supported slot and choose Focus. To show both the latest task name and countdown, turn on **Watch face details** in the Focus gear menu and use a rectangular slot. Inline shows the title. Circular and corner slots show time. Tapping opens Focus. The extension reads a display snapshot from a shared Keychain group. Keep both targets on the same team and retain the shared group in both entitlement files. The snapshot can expose titles on your wrist and expires an hour after the later of publication and the deadline. Open Focus on the Watch to pick up remote changes. watchOS controls refresh timing.

Tap the task heading to read long titles. Test a paused 09:42 timer, a long title, overtime, a break, and reconnecting Todoist while staying signed in. Check that the name updates without a session edit.
