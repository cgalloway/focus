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
    let day: String
    var parked: [String:Parked]
    var timer: ClockState
    var claimUntil: Double?
    var watchCommand: String?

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
        result.ids.remove(at: index)
        result.parked[id] = nil
        if done {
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
        let saved = result.current.flatMap { result.parked[$0] }
        result.timer = ClockState(left: saved?.left ?? nextSeconds, initial: saved?.initial ?? nextSeconds,
                                  extra: saved?.extra ?? 0)
        return result
    }
}

struct Row: Codable {
    let revision: Int
    let state: Session
}
