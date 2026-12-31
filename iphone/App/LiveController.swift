import ActivityKit
import BackgroundTasks
import SwiftUI
import UIKit

@MainActor
final class LiveController: ObservableObject {
    static let shared = LiveController()
    static let refreshID = "com.carlgalloway.focus.live.refresh"
    let store = Store()
    let alerts = TimerAlerts(identifier: "focus-deadline")
    @Published var showing = !LiveTimer.activities.isEmpty
    @Published var error = ""
    private var automaticallyShow: Bool { UserDefaults.standard.bool(forKey: "automaticIsland") }
    private var wantsAlerts: Bool { Preferences.timerAlerts }

    func content(_ state: Snapshot) -> ActivityContent<Snapshot> {
        ActivityContent(state: state, staleDate: state.paused == nil ? state.deadline : nil)
    }

    func start(_ current: Snapshot) {
        guard LiveTimer.activities.isEmpty else { showing = true; return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            error = "Enable Live Activities for Focus in iPhone Settings."
            return
        }
        do {
            // Local Live Activity only. Remote push updates need a paid Apple
            // Developer account, an APNs key, and pushType: .token.
            _ = try LiveTimer.request(attributes: FocusAttributes(), content: content(current), pushType: nil)
            showing = true
            error = ""
        } catch { self.error = error.localizedDescription }
    }

    func hide() async {
        for activity in LiveTimer.activities { await activity.end(nil, dismissalPolicy: .immediate) }
        showing = false
        error = ""
    }

    func updateAlert() async {
        let plan = store.alertPlan(enabled: wantsAlerts)
        #if canImport(WatchConnectivity)
        // A paired Watch schedules its own local alerts so the wrist still
        // buzzes when the iPhone is unlocked. The phone cancels its copies
        // to avoid a second notification mirrored from iOS.
        if FocusBridge.shared.watchAppInstalled {
            FocusBridge.shared.pushTimerAlerts()
            await alerts.apply(.cancel)
            return
        }
        #endif
        await alerts.apply(plan)
    }

    func reconcile(allowStart: Bool) async {
        guard store.signedIn, !store.working, !store.fetching, store.synced else { return }
        let visible = !LiveTimer.activities.isEmpty
        if showing != visible { showing = visible }
        if let current = store.snapshot(now: Date(), keeping: LiveTimer.activities.first?.content.state) {
            if allowStart && !showing { start(current) }
            for activity in LiveTimer.activities where activity.content.state != current {
                await activity.update(content(current))
            }
        } else if showing { await hide() }
        await updateAlert()
    }

    func sync() async {
        await store.refresh()
        guard !Task.isCancelled else { return }
        await reconcileForeground()
    }

    func reconcileForeground() async {
        await reconcile(allowStart: automaticallyShow && UIApplication.shared.applicationState == .active)
    }

    func adjust(revision: Int, extend: Bool) async throws {
        store.restoreLogin()
        guard store.signedIn, !store.working else { throw FocusError.expired }
        await store.refresh()
        try Task.checkCancellation()
        guard store.canControl, let row = store.row, row.revision == revision,
              LiveTimer.activities.contains(where: {
                  $0.content.state.revision == revision && $0.content.state.taskID == row.state.current
              }), let action = extend ? TimerAction.extend : row.state.timer.primaryAction else {
            await reconcile(allowStart: false)
            throw FocusError.changed
        }
        await store.change(action, revision: revision)
        await reconcile(allowStart: false)
        guard store.row?.revision == revision + 1 else { throw FocusError.changed }
        scheduleCheck()
    }

    func showLatest() async throws {
        store.restoreLogin()
        guard store.signedIn else { throw FocusError.expired }
        while store.working { try await Task.sleep(for: .milliseconds(100)) }
        await store.refresh()
        try Task.checkCancellation()
        guard store.signedIn, !store.fetching, !store.working else { throw FocusError.changed }
        await reconcile(allowStart: true)
        scheduleCheck()
        if !error.isEmpty { throw NSError(domain:"FocusLive", code:1, userInfo:[NSLocalizedDescriptionKey:error]) }
        if !store.fresh && store.message != Store.missingToken {
            throw FocusError(rawValue:store.message) ?? FocusError.missing
        }
    }

    func scheduleCheck() {
        let scheduler = BGTaskScheduler.shared
        let remaining = (store.row?.state.timer.end ?? 0) / 1000 - Date().timeIntervalSince1970
        let remainingSeconds = remaining > 0 ? remaining : nil
        guard let delay = BackgroundSync.delay(
            signedIn: store.signedIn,
            liveActivity: !LiveTimer.activities.isEmpty,
            wantsAlerts: wantsAlerts,
            remaining: remainingSeconds
        ) else {
            scheduler.cancel(taskRequestWithIdentifier: Self.refreshID)
            return
        }
        let request = BGAppRefreshTaskRequest(identifier: Self.refreshID)
        // Submitting the same identifier replaces the prior request.
        request.earliestBeginDate = Date().addingTimeInterval(delay)
        try? scheduler.submit(request)
    }

    func backgroundCheck() async {
        guard UIApplication.shared.isProtectedDataAvailable else {
            let request = BGAppRefreshTaskRequest(identifier: Self.refreshID)
            request.earliestBeginDate = Date().addingTimeInterval(15 * 60)
            try? BGTaskScheduler.shared.submit(request)
            return
        }
        store.restoreLogin()
        await store.refresh()
        if !Task.isCancelled { await reconcile(allowStart: false) }
        scheduleCheck()
    }

    // Keep Live Sync + the Lock Screen current for the short background
    // execution window iOS grants after leaving the foreground. Once the phone
    // is fully suspended, only BGAppRefresh (or reopening Focus) can catch up.
    // Remote Live Activity push is intentionally not used on Personal Team builds.
    func syncWhileBackgrounded() async {
        scheduleCheck()
        let sync = Task { @MainActor in
            await store.poll {
                await reconcile(allowStart: false)
                scheduleCheck()
            }
        }
        let background = UIApplication.shared.beginBackgroundTask(withName: "FocusLiveSync") {
            sync.cancel()
        }
        defer {
            sync.cancel()
            if background != .invalid {
                UIApplication.shared.endBackgroundTask(background)
            }
        }
        await sync.value
    }
}
