import Foundation
#if canImport(WatchConnectivity)
import WatchConnectivity

// Moves Live Sync credentials between the paired phone and Watch.
// The shared session row still comes from Live Sync, not from this bridge.
@MainActor
final class FocusBridge: NSObject, ObservableObject {
    static let shared = FocusBridge()
    @Published private(set) var reachable = false
    @Published private(set) var paired = false
    @Published private(set) var watchAppInstalled = false
    @Published private(set) var status = ""

    private var activated = false

    #if os(iOS)
    private var store: Store { LiveController.shared.store }
    var watchLabel: String {
        guard WCSession.isSupported() else { return "Unavailable" }
        let session = WCSession.default
        guard session.activationState == .activated else { return "Connecting" }
        if !session.isPaired { return "Not paired" }
        if !session.isWatchAppInstalled { return "Not installed" }
        return session.isReachable ? "Nearby" : "Installed"
    }
    #else
    private weak var store: Store?
    func attach(_ store: Store) { self.store = store }
    #endif

    func start() {
        guard WCSession.isSupported() else {
            status = "This device cannot share a Watch sign-in."
            return
        }
        let session = WCSession.default
        if session.delegate == nil || !activated {
            session.delegate = self
            session.activate()
            activated = true
        }
        refreshSessionState(session)
        #if os(iOS)
        pushLogin()
        #endif
    }

    #if os(iOS)
    func pushLogin() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else {
            status = "WatchConnectivity is still connecting."
            return
        }
        refreshSessionState(session)
        guard session.isPaired else {
            status = "No Apple Watch is paired with this iPhone."
            return
        }
        guard session.isWatchAppInstalled else {
            status = "Watch app is not installed. Rebuild FocusLive onto the paired iPhone so Watch/FocusWatch.app installs with it."
            return
        }
        guard let login = store.exportLogin() else {
            clearWatchLogin()
            return
        }
        guard let payload = try? JSONEncoder().encode(login) else { return }
        let message: [String: Any] = ["kind": "login", "login": payload]
        if session.isReachable {
            session.sendMessage(message, replyHandler: nil) { [weak self] error in
                Task { @MainActor in
                    self?.status = error.localizedDescription
                    self?.updateApplicationContext(message)
                }
            }
        }
        updateApplicationContext(message)
    }

    // Wake the Watch so it can reschedule local alerts from the latest Live
    // Sync row. transferUserInfo does not replace the login application context.
    func pushTimerAlerts() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated, session.isWatchAppInstalled else { return }
        session.transferUserInfo(["kind": "refreshAlerts"])
    }

    func clearWatchLogin() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
        refreshSessionState(session)
        guard session.isWatchAppInstalled else { return }
        let message: [String: Any] = ["kind": "logout"]
        if session.isReachable {
            session.sendMessage(message, replyHandler: nil) { _ in }
        }
        updateApplicationContext(message)
    }

    private func updateApplicationContext(_ message: [String: Any]) {
        do {
            try WCSession.default.updateApplicationContext(message)
            status = ""
        } catch {
            status = error.localizedDescription
        }
    }
    #endif

    private func refreshSessionState(_ session: WCSession) {
        reachable = session.isReachable
        #if os(iOS)
        paired = session.isPaired
        watchAppInstalled = session.isWatchAppInstalled
        #endif
    }

    private func apply(_ message: [String: Any]) {
        guard let kind = message["kind"] as? String else { return }
        #if os(watchOS)
        guard let store else { return }
        Task { @MainActor in
            if kind == "logout" {
                await store.disconnect()
                await FocusAlertCenter.watch.apply(.cancel)
                return
            }
            if kind == "refreshAlerts" {
                await store.refresh()
                let enabled = UserDefaults.standard.object(forKey: "wristAlerts") as? Bool ?? true
                await FocusAlertCenter.watch.apply(store.alertPlan(enabled: enabled))
                return
            }
            guard kind == "login", let data = message["login"] as? Data,
                  let login = try? JSONDecoder().decode(Login.self, from: data) else { return }
            await store.acceptLogin(login)
        }
        #endif
    }
}

extension FocusBridge: WCSessionDelegate {
    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        Task { @MainActor in
            refreshSessionState(session)
            if let error {
                status = error.localizedDescription
                return
            }
            #if os(iOS)
            if state == .activated { pushLogin() }
            #elseif os(watchOS)
            if state == .activated { apply(session.receivedApplicationContext) }
            #endif
        }
    }

    #if os(iOS)
    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}
    nonisolated func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    nonisolated func sessionWatchStateDidChange(_ session: WCSession) {
        Task { @MainActor in
            refreshSessionState(session)
            if session.isWatchAppInstalled { pushLogin() }
        }
    }
    #endif

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in
            refreshSessionState(session)
            #if os(iOS)
            if session.isReachable { pushLogin() }
            #endif
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        Task { @MainActor in apply(message) }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor in apply(applicationContext) }
    }

    nonisolated func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        Task { @MainActor in apply(userInfo) }
    }
}
#endif
