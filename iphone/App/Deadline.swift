import Foundation

extension ClockState {
    func deadline(after now: Date) -> Date? {
        guard let end, overtime == nil else { return nil }
        let deadline = Date(timeIntervalSince1970: end / 1000)
        return deadline > now ? deadline : nil
    }
}

extension ClockState {
    func pausedSeconds(sameTask: Bool) -> Int? {
        guard sameTask, end == nil, overtime == nil, !rest,
              let left, left > 0 else { return nil }
        return left
    }
}
