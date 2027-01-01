import Foundation
import WidgetKit

// Display-only snapshot for the Watch complication. The Watch app writes it
// into the App Group; the widget never sees Live Sync credentials.
struct FocusComplicationState: Codable, Equatable {
    var title: String
    var nextTitle: String?
    var end: Date?
    var start: Date?
    var duration: TimeInterval
    var remaining: TimeInterval
    var paused: Bool
    var idle: Bool
    var overtime: Bool

    static let idle = FocusComplicationState(
        title: "Focus", nextTitle: nil, end: nil, start: nil,
        duration: 0, remaining: 0, paused: false, idle: true, overtime: false
    )

    var running: Bool { !idle && !paused && !overtime && end != nil }

    func progress(at date: Date) -> Double {
        guard duration > 0 else { return 0 }
        if overtime { return 0 }
        let left = running ? max(0, end?.timeIntervalSince(date) ?? remaining) : remaining
        return min(1, max(0, left / duration))
    }

    func countdownText(at date: Date) -> String {
        if idle { return "Focus" }
        if overtime { return "Time’s up" }
        let seconds = max(0, Int((running ? (end?.timeIntervalSince(date) ?? remaining) : remaining).rounded()))
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }
}

enum FocusComplicationStore {
    static let suiteName = "group.com.carlgalloway.focus.live"
    static let key = "focus.complication"

    static var defaults: UserDefaults? { UserDefaults(suiteName: suiteName) }

    static func load() -> FocusComplicationState {
        guard let data = defaults?.data(forKey: key),
              let state = try? JSONDecoder().decode(FocusComplicationState.self, from: data) else {
            return .idle
        }
        return state
    }

    #if !WIDGET_EXTENSION
    @discardableResult
    static func publish(_ state: FocusComplicationState) -> Bool {
        guard let defaults, let data = try? JSONEncoder().encode(state) else { return false }
        defaults.set(data, forKey: key)
        WidgetCenter.shared.reloadAllTimelines()
        return true
    }

    static func clear() {
        publish(.idle)
    }
    #endif
}
