import Foundation

enum FocusError: String, LocalizedError {
    case signIn = "Check your Live Sync email and password."
    case expired = "Sign in again in Settings."
    case storage = "Unlock your device and try again."
    case network = "Can't connect. Tap refresh."
    case changed = "Queue changed. Refresh before trying again."
    case invalid = "Update Focus and refresh."
    case todoist = "Check your Todoist token in Settings."
    case missing = "Refresh this task in Focus."
    case unconfirmed = "Check Todoist before retrying."
    case pending = "Finishing task. Refresh shortly."
    var errorDescription: String? { rawValue }
}

// ISO8601DateFormatter accepts at most milliseconds. Todoist sends microseconds.
enum Timestamp {
    static func date(_ raw: String) -> Date? {
        let whole = raw.replacingOccurrences(of: "\\.[0-9]+", with: "", options: .regularExpression)
        return ISO8601DateFormatter().date(from: whole)
    }
}

struct Parked: Codable {
    var left: Int
    var initial: Int
    var base: Int?
    var extra: Int?
}

struct ClockState: Codable {
    var owner: String?
    var end: Double?
    var overtime: Double?
    var left: Int?
    var initial: Int
    var extra: Int = 0
    var manual = false
    var idle = false
    var rest = false
    var pendingBreak: String?

    // Focus's JS protocol uses milliseconds for timestamps and seconds for durations.
    func seconds(at date: Date) -> Int {
        let now = date.timeIntervalSince1970 * 1000
        if let overtime { return -max(0, Int(((now - overtime) / 1000).rounded())) }
        if let end { return Int(((end - now) / 1000).rounded()) }
        return left ?? initial
    }
}

struct Session: Codable {
    let v: Int
    let account: String
    var ids: [String]
    var index: Int
    var focusTitles: [String:String]?
    var day: String
    var parked: [String:Parked]
    var timer: ClockState
    var claimUntil: Double?
    var watchCommand: String?
    var recent: [Receipt]?
    var estimates: [String: Int]?
    var plans: [String: Int]?
    var breaks: BreakPlan?

    var current: String? { ids.indices.contains(index) ? ids[index] : nil }
    var next: String? { ids.count > 1 ? ids[(index + 1) % ids.count] : nil }
    func locked(_ now: Date) -> Bool { (claimUntil ?? 0) > now.timeIntervalSince1970 * 1000 }

    func validate() throws {
        guard v == 1, !account.isEmpty, ids.isEmpty || current != nil,
              Set(ids).count == ids.count, timer.initial >= 0,
              abs(timer.end ?? 0) < 1e15, abs(timer.overtime ?? 0) < 1e15 else {
            throw FocusError.invalid
        }
    }

    func advancing(done: Bool, at now: Date, nextSeconds: Int) throws -> Session {
        guard let id = current, !timer.rest, done || next != nil else { throw FocusError.changed }
        var result = self
        result.claimUntil = nil
        result.watchCommand = nil
        if done { result.recordCompletion(at: now) }
        result.ids.remove(at: index)
        result.parked[id] = nil
        if done {
            result.estimates?[id] = nil
            result.plans?[id] = nil
            result.focusTitles?[id] = nil
        } else {
            result.ids.append(id)
            let left = timer.seconds(at: now)
            if left > 0 {
                result.parked[id] = Parked(left: left, initial: timer.initial,
                                           base: timer.initial - timer.extra, extra: timer.extra)
            }
        }
        if index >= ids.count - 1 { result.index = 0 }
        // The watch is a remote. Leave the next timer ready for the user
        // rather than assigning a running timer to a sleeping watch.
        let saved = result.current.flatMap { result.parked.removeValue(forKey: $0) }
        result.timer = ClockState(left: saved?.left ?? nextSeconds, initial: saved?.initial ?? nextSeconds,
                                  extra: saved?.extra ?? 0)
        if done, timer.pendingBreak == id, breaks != nil {
            result.timer.pendingBreak = id
        }
        return result
    }
}

struct Row: Codable {
    let revision: Int
    let state: Session
}

enum TimerAction { case start, pause, extend }

extension ClockState {
    var primaryAction: TimerAction? {
        guard !rest, overtime == nil else { return nil }
        if end != nil { return .pause }
        return (left ?? initial) > 0 ? .start : nil
    }

    var actionName: String {
        if end != nil { return "Pause" }
        return (left ?? initial) == initial ? "Start" : "Resume"
    }
}

extension Session {
    func changing(_ action: TimerAction, at now: Date) throws -> Session {
        guard current != nil, !timer.rest, !locked(now), watchCommand == nil,
              timer.initial <= 10_000_000, (0...timer.initial).contains(timer.extra)
        else { throw FocusError.changed }
        var result = self
        let seconds = timer.seconds(at: now)
        let stamp = now.timeIntervalSince1970 * 1000
        guard seconds <= 10_000_000 else { throw FocusError.invalid }
        switch action {
        case .pause:
            guard timer.primaryAction == .pause, seconds > 0 else { throw FocusError.changed }
            result.timer.left = seconds
            result.timer.owner = nil
            result.timer.end = nil
        case .start:
            guard timer.primaryAction == .start else { throw FocusError.changed }
            result.timer.owner = "focus-native"
            result.timer.left = nil
            result.timer.end = stamp + Double(seconds) * 1000
        case .extend:
            result.timer.extra += 300
            result.timer.initial += 300
            if timer.end != nil || timer.overtime != nil {
                result.timer.end = max(stamp, timer.end ?? stamp) + 300000
                result.timer.overtime = nil
                result.timer.pendingBreak = nil
                result.timer.owner = "focus-native"
                result.timer.left = nil
            } else {
                result.timer.left = max(0, seconds) + 300
            }
        }
        result.timer.idle = false
        return result
    }
}

// Reset on activation. Keep the short interval for running timers and recent
// changes. A failed read never means the session was cleared.
struct SyncCadence {
    private var unchanged = 0
    private var failures = 0

    mutating func delay(changed: Bool, running: Bool, failed: Bool, live: Bool = false) -> Int {
        if failed {
            unchanged = 0
            failures = min(failures + 1, 5)
            // A brief Watch or phone network blip should retry immediately.
            // Later failures still back off so a down host is not hammered.
            if failures == 1 { return 1 }
            return min(30, 5 << (failures - 2))
        }
        failures = 0
        // A live notice carries the change. The backup read only covers a
        // missed notice, and idle devices can wait longer between reads.
        if live { return running ? 5 : 30 }
        unchanged = changed || running ? 0 : min(unchanged + 1, 6)
        if running { return 2 }
        return unchanged >= 6 ? 15 : 5
    }
}

enum AlertPlan: Equatable {
    case keep, cancel
    case schedule(deadline: Date, warning: Date?)

    static let warningLead: TimeInterval = 5 * 60

    static func decide(enabled: Bool, synced: Bool, timer: ClockState?, now: Date) -> AlertPlan {
        guard enabled else { return .cancel }
        guard synced else { return .keep }
        guard let timer, !timer.rest, timer.overtime == nil, let end = timer.end else { return .cancel }
        let date = Date(timeIntervalSince1970: end / 1000)
        guard date > now else { return .cancel }
        let remaining = date.timeIntervalSince(now)
        // A five-minute task, or a longer task already inside the last five
        // minutes, only needs the time-up alert.
        let warning = timer.initial > Int(warningLead) && remaining > warningLead
            ? date.addingTimeInterval(-warningLead)
            : nil
        return .schedule(deadline: date, warning: warning)
    }
}

// One reading keeps the time, progress and available action in step across devices.
struct TimerReading {
    let digits: String
    let progress: Double
    let status: String
    let overtime: Bool
    let action: TimerAction?

    init(_ clock: ClockState, at date: Date) {
        let seconds = clock.seconds(at: date)
        overtime = !clock.rest && (seconds < 0 || clock.overtime != nil)
        let value = clock.rest ? max(0, seconds) : seconds
        digits = (overtime ? "+" : "") + String(format: "%02lld:%02lld",
            Int64(value.magnitude / 60), Int64(value.magnitude % 60))
        progress = min(1, max(0, Double(seconds) / Double(max(1, clock.initial))))
        action = seconds > 0 ? clock.primaryAction : nil
        if overtime { status = "Overtime" }
        else if seconds <= 0 { status = "Time’s up" }
        else if clock.rest { status = "Break" }
        else if clock.end != nil { status = "Focusing" }
        else { status = seconds == clock.initial ? "Ready" : "Paused" }
    }
}

// Recent completion receipts travel atomically with the queue. Never copy
// Todoist text or credentials into the session row.
struct Receipt: Codable, Identifiable {
    let task: String
    let completedAt: String
    let actual: Int
    let planned: Int?
    let sittings: Int
    let focusTitle: String?
    var id: String { task + "|" + completedAt }

    // Match the rounding and local time shown in Mac and web History.
    func summary(locale: Locale = .current, timeZone: TimeZone = .current) -> String {
        let minutes = (max(0, actual) + 30) / 60
        guard let date = Timestamp.date(completedAt) else { return "\(minutes)m" }
        var style = Date.FormatStyle(locale: locale, timeZone: timeZone)
        style = style.month(.abbreviated).day().hour().minute()
        return "\(minutes)m · \(date.formatted(style))"
    }
}

struct BreakPlan: Codable {
    var completed: Int
    let short: Int
    let long: Int
}

extension Session {
    var editable: Bool { !timer.rest && watchCommand == nil && !locked(Date()) }

    func duration(_ id: String) -> Int {
        max(1, min(59940, estimates?[id] ?? 600))
    }

    func projection(at now: Date) -> [String: Date] {
        guard current != nil else { return [:] }
        var cursor = now.addingTimeInterval(TimeInterval(max(0, timer.seconds(at: now))))
        var result: [String: Date] = [:]
        var count = (breaks?.completed ?? 0) % 4
        for offset in ids.indices {
            let id = ids[(index + offset) % ids.count]
            if offset > 0 || timer.rest {
                let base = duration(id)
                let saved = parked[id]
                let resume = offset > 0 && (saved?.base ?? saved?.initial) == base && (saved?.left ?? 0) > 0
                cursor.addTimeInterval(TimeInterval(resume ? saved?.left ?? base : base))
            }
            result[id] = cursor
            if let breaks {
                if timer.pendingBreak != id { count += 1 }
                cursor.addTimeInterval(TimeInterval(count % 4 == 0 ? breaks.long : breaks.short))
            }
        }
        return result
    }

    static func fresh(account: String, now: Date = Date(), calendar: Calendar = .current) -> Session {
        let parts = calendar.dateComponents([.year, .month, .day], from: now)
        let day = String(format: "%04d-%02d-%02d", parts.year ?? 1970, parts.month ?? 1, parts.day ?? 1)
        return Session(v: 1, account: account, ids: [], index: 0, focusTitles: [:], day: day,
                       parked: [:], timer: ClockState(initial: 600))
    }

    // Owner devices write overtime when a running countdown reaches zero.
    // Mirrors keep showing the shared deadline until that write arrives.
    mutating func expire(at now: Date, pomodoro: Bool, shortBreak: Int, longBreak: Int) -> Bool {
        guard let end = timer.end, timer.overtime == nil, !timer.rest,
              end <= now.timeIntervalSince1970 * 1000 else { return false }
        timer.overtime = end
        timer.end = nil
        timer.left = nil
        if pomodoro, current != nil {
            var plan = breaks ?? BreakPlan(completed: 0, short: shortBreak, long: longBreak)
            plan.completed += 1
            breaks = plan
            timer.pendingBreak = current
        }
        return true
    }

    mutating func resetTimer() throws {
        guard current != nil, !timer.rest, !locked(Date()), watchCommand == nil else { throw FocusError.changed }
        timer.owner = nil
        timer.end = nil
        timer.overtime = nil
        timer.left = timer.initial
        timer.idle = false
    }

    mutating func select(_ next: Int, at now: Date) throws {
        guard ids.indices.contains(next), next != index, !timer.rest, editable else { throw FocusError.changed }
        if let id = current {
            let left = timer.seconds(at: now)
            if timer.overtime != nil || left <= 0 {
                parked[id] = nil
            } else if left < timer.initial || timer.extra > 0 {
                parked[id] = Parked(left: left, initial: timer.initial, base: timer.initial - timer.extra, extra: timer.extra)
            } else {
                parked[id] = nil
            }
        }
        index = next
        let saved = current.flatMap { parked.removeValue(forKey: $0) }
        let base = current.map(duration) ?? 600
        let resume = saved.flatMap { ($0.base ?? $0.initial) == base && $0.left > 0 ? $0 : nil }
        timer = ClockState(left: resume?.left ?? base, initial: resume?.initial ?? base, extra: resume?.extra ?? 0)
    }

    mutating func setDuration(_ seconds: Int, for id: String) throws {
        guard ids.contains(id), (1...59940).contains(seconds), editable else { throw FocusError.changed }
        var estimates = estimates ?? [:]
        var plans = plans ?? [:]
        estimates[id] = seconds
        plans[id] = seconds
        self.estimates = estimates
        self.plans = plans
        parked[id] = nil
        if current == id, timer.end == nil, timer.overtime == nil {
            timer.left = seconds
            timer.initial = seconds
            timer.extra = 0
            timer.manual = true
        }
    }

    mutating func beginBreak() throws {
        guard timer.rest == false, let plan = breaks, timer.pendingBreak != nil else { throw FocusError.changed }
        let length = plan.completed % 4 == 0 ? plan.long : plan.short
        timer = ClockState(left: length, initial: length, rest: true, pendingBreak: timer.pendingBreak)
    }

    mutating func startBreak(at now: Date) throws {
        guard timer.rest, timer.end == nil, let left = timer.left, left > 0 else { throw FocusError.changed }
        timer.owner = "focus-native"
        timer.end = now.timeIntervalSince1970 * 1000 + Double(left) * 1000
        timer.left = nil
    }

    mutating func pauseBreak(at now: Date) throws {
        guard timer.rest, timer.end != nil else { throw FocusError.changed }
        timer.left = max(0, timer.seconds(at: now))
        timer.end = nil
        timer.owner = nil
    }

    mutating func finishBreak() throws {
        guard timer.rest else { throw FocusError.changed }
        timer.pendingBreak = nil
        let base = current.map(duration) ?? 600
        timer = ClockState(left: base, initial: base)
    }

    mutating func recordCompletion(at now: Date) {
        guard let id = current else { return }
        let fmt = ISO8601DateFormatter()
        fmt.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let elapsed = max(0, timer.initial - timer.seconds(at: now))
        let receipt = Receipt(task: id, completedAt: fmt.string(from: now), actual: elapsed,
                              planned: plans?[id], sittings: 1, focusTitle: focusTitles?[id])
        recent = Array(((recent ?? []) + [receipt]).suffix(100))
    }

    // Keep the active timer attached to its ID, even when dragging across it.
    // Positive durations overwrite estimates/plans. 0 clears a custom duration so
    // the shared 10-minute default applies again.
    mutating func editQueue(_ order: [String], names: [String: String], durations: [String: Int]) throws {
        guard editable, Set(order).count == order.count else { throw FocusError.changed }
        let old = current
        let upcoming = ids.indices.map { ids[(index + $0) % ids.count] }
        let keep = Set(order)
        for id in order where id.hasPrefix("focus:") {
            guard let name = names[id] ?? focusTitles?[id],
                  !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw FocusError.invalid }
        }
        focusTitles = (focusTitles ?? [:]).merging(names) { _, new in new }.filter { keep.contains($0.key) && $0.key.hasPrefix("focus:") }
        var nextEstimates = (estimates ?? [:]).filter { keep.contains($0.key) }
        var nextPlans = (plans ?? [:]).filter { keep.contains($0.key) }
        for (id, seconds) in durations where keep.contains(id) {
            if seconds <= 0 {
                nextEstimates.removeValue(forKey: id)
                nextPlans.removeValue(forKey: id)
            } else {
                let value = max(1, min(59940, seconds))
                nextEstimates[id] = value
                nextPlans[id] = value
            }
        }
        estimates = nextEstimates.isEmpty ? nil : nextEstimates
        plans = nextPlans.isEmpty ? nil : nextPlans
        parked = parked.filter { keep.contains($0.key) }
        ids = order
        if let old, let position = ids.firstIndex(of: old) {
            index = position
        } else {
            // Continue with the task that followed the removed one.
            index = upcoming.lazy.compactMap { order.firstIndex(of: $0) }.first ?? 0
            let saved = current.flatMap { parked.removeValue(forKey: $0) }
            let base = current.map(duration) ?? 600
            timer = ClockState(left: saved?.left ?? base, initial: saved?.initial ?? base, extra: saved?.extra ?? 0)
        }
        if let id = current, durations[id] != nil, timer.end == nil, timer.overtime == nil {
            let base = duration(id)
            timer.left = base
            timer.initial = base
            timer.extra = 0
            timer.manual = (durations[id] ?? 0) > 0
            parked[id] = nil
        }
    }
}

// Unsaved edits to the queue, kept while other devices keep changing the session.
struct QueueDraft {
    private(set) var base: [String]
    var order: [String]
    private(set) var conflict: [String]?

    init(_ ids: [String]) {
        base = ids
        order = ids
    }

    var changed: Bool { order != base }

    // Completed, removed and added tasks always merge. Only two different
    // orderings need a decision.
    mutating func rebase(onto latest: [String]) {
        guard latest != base else { conflict = nil; return }
        let mine = Set(order), theirs = Set(latest), before = Set(base)
        let added = order.filter { !before.contains($0) }
        let reordered = order != base.filter { mine.contains($0) } + added
        let moved = latest.filter { before.contains($0) } != base.filter { theirs.contains($0) }
        if reordered && moved && order != latest {
            conflict = latest
            return
        }
        conflict = nil
        if reordered { keepOrder(over: latest) }
        else {
            order = latest.filter { mine.contains($0) || !before.contains($0) } + added.filter { !theirs.contains($0) }
            base = latest
        }
    }

    mutating func resolve(keepingMine: Bool) {
        guard let latest = conflict else { return }
        conflict = nil
        if keepingMine { keepOrder(over: latest) }
        else {
            order = latest
            base = latest
        }
    }

    private mutating func keepOrder(over latest: [String]) {
        let mine = Set(order), theirs = Set(latest), before = Set(base)
        order = order.filter { theirs.contains($0) || !before.contains($0) }
            + latest.filter { !mine.contains($0) && !before.contains($0) }
        base = latest
    }
}
