import Foundation
#if canImport(WatchConnectivity)
import WatchConnectivity

// Moves Live Sync credentials between the paired phone and Watch.
// The shared session row still comes from Live Sync, not from this bridge.
@MainActor
final class FocusBridge: NSObject, ObservableObject {
    static let shared = FocusBridge()
    @Published private(set) var reachable = false
    @Published private(set) var status = ""

    private var activated = false

    #if os(iOS)
    private var store: Store { LiveController.shared.store }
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
        reachable = session.isReachable
        #if os(iOS)
        pushLogin()
        #endif
    }

    #if os(iOS)
    func pushLogin() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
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

    func clearWatchLogin() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        guard session.activationState == .activated else { return }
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

    private func apply(_ message: [String: Any]) {
        guard let kind = message["kind"] as? String else { return }
        #if os(watchOS)
        guard let store else { return }
        Task { @MainActor in
            if kind == "logout" {
                await store.disconnect()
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
            reachable = session.isReachable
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
    #endif

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in
            reachable = session.isReachable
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
}
#endif
