import Foundation

// Scheduling for opportunistic Live Sync catch-up while Focus is not open.
// This is not a push wake: iOS still chooses when BGAppRefresh runs.
enum BackgroundSync {
    // Ask again soon while a Live Activity is showing so a Mac pause can
    // update the Lock Screen before the local countdown looks wrong.
    static let liveActivityCatchUp: TimeInterval = 60
    // Signed-in idle catch-up without an island or deadline alert.
    static let signedInCatchUp: TimeInterval = 120
    // Deadline-oriented wake when only local alerts need a refresh.
    static let alertHorizon: TimeInterval = 900

    /// Seconds until `earliestBeginDate`, or `nil` when no refresh should be scheduled.
    static func delay(signedIn: Bool, liveActivity: Bool, wantsAlerts: Bool, remaining: TimeInterval?) -> TimeInterval? {
        guard signedIn else { return nil }
        if liveActivity { return liveActivityCatchUp }
        if wantsAlerts {
            guard let remaining, remaining > 0 else { return alertHorizon }
            return min(alertHorizon, max(liveActivityCatchUp, remaining / 2))
        }
        return signedInCatchUp
    }
}
