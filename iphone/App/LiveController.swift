import ActivityKit
import BackgroundTasks
import SwiftUI
import UIKit

@MainActor
final class LiveController: ObservableObject {
    static let shared = LiveController()
    static let refreshID = "com.carlgalloway.focus.live.refresh"
    let store = Store()
    let alerts = TimerAlerts()
    @Published var showing = !LiveTimer.activities.isEmpty
    @Published var error = ""
    private var automaticallyShow: Bool { UserDefaults.standard.bool(forKey: "automaticIsland") }
    private var wantsAlerts: Bool { UserDefaults.standard.bool(forKey: "timerAlerts") }

    func content(_ state: Snapshot) -> ActivityContent<Snapshot> {
        ActivityContent(state: state, staleDate: state.deadline)
    }

    func start(_ current: Snapshot) {
        guard LiveTimer.activities.isEmpty else { showing = true; return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            error = "Enable Live Activities for Focus Live in iPhone Settings."
            return
        }
        do {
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
        guard wantsAlerts, store.signedIn else { return }
        if let current = store.snapshot(now: Date()) {
            await alerts.schedule(current.deadline)
        } else if store.message != FocusError.network.rawValue {
            alerts.cancel()
        }
    }

    func reconcile(allowStart: Bool) async {
        guard store.signedIn, !store.working, !store.fetching,
              store.fresh || store.message == Store.missingToken ||
              store.message == "Session complete" || store.message == "Turn on Live Sync in Focus."
        else { return }
        showing = !LiveTimer.activities.isEmpty
        if let current = store.snapshot(now: Date()) {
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
        await reconcile(allowStart: automaticallyShow && UIApplication.shared.applicationState == .active)
    }

    func showLatest() async throws {
        guard store.signedIn else { throw FocusError.expired }
        while store.fetching || store.working { try await Task.sleep(for: .milliseconds(100)) }
        await store.refresh()
        try Task.checkCancellation()
        guard store.signedIn, !store.fetching, !store.working else { throw FocusError.changed }
        await reconcile(allowStart: true)
        if !error.isEmpty { throw NSError(domain:"FocusLive", code:1, userInfo:[NSLocalizedDescriptionKey:error]) }
        if !store.fresh && store.message != Store.missingToken {
            throw FocusError(rawValue:store.message) ?? FocusError.missing
        }
    }

    func scheduleCheck() {
        let scheduler = BGTaskScheduler.shared
        scheduler.cancel(taskRequestWithIdentifier: Self.refreshID)
        guard store.signedIn, wantsAlerts || !LiveTimer.activities.isEmpty else { return }
        let request = BGAppRefreshTaskRequest(identifier: Self.refreshID)
        request.earliestBeginDate = Date().addingTimeInterval(15 * 60)
        try? scheduler.submit(request)
    }

    func backgroundCheck() async {
        guard UIApplication.shared.isProtectedDataAvailable else {
            let request = BGAppRefreshTaskRequest(identifier: Self.refreshID)
            request.earliestBeginDate = Date().addingTimeInterval(15 * 60)
            try? BGTaskScheduler.shared.submit(request)
            return
        }
        await store.refresh()
        if !Task.isCancelled { await reconcile(allowStart: false) }
        scheduleCheck()
    }
}
