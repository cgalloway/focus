import Foundation

enum Preferences {
    static var pomodoro: Bool { UserDefaults.standard.bool(forKey: "pomodoro") }
    static var autoStart: Bool { UserDefaults.standard.object(forKey: "autoStart") as? Bool ?? true }
    static var sound: Bool { UserDefaults.standard.object(forKey: "focusSound") as? Bool ?? true }
    static var haptics: Bool { UserDefaults.standard.object(forKey: "focusHaptics") as? Bool ?? true }
    static var timerAlerts: Bool { UserDefaults.standard.object(forKey: "timerAlerts") as? Bool ?? true }
    static var shortBreak: Int { min(30, max(1, UserDefaults.standard.object(forKey: "shortBreak") as? Int ?? 5)) * 60 }
    static var longBreak: Int { min(60, max(1, UserDefaults.standard.object(forKey: "longBreak") as? Int ?? 15)) * 60 }
    static var appearance: String { UserDefaults.standard.string(forKey: "appearance") ?? "system" }
}

enum FocusComment {
    static func text(actualSeconds: Int, plannedSeconds: Int?) -> String {
        let actual = max(0, Int((Double(actualSeconds) / 60).rounded()))
        guard let plannedSeconds else { return "Focus: \(actual)m actual (no plan set)" }
        let planned = max(0, Int((Double(plannedSeconds) / 60).rounded()))
        let delta = actual - planned
        let signed = delta > 0 ? "+\(delta)m" : delta < 0 ? "\(delta)m" : "0m"
        return "Focus: \(actual)m actual vs \(planned)m planned (\(signed))"
    }
}
