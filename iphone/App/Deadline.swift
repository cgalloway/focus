import Foundation

extension ClockState {
    func deadline(after now: Date) -> Date? {
        guard let end, overtime == nil else { return nil }
        let deadline = Date(timeIntervalSince1970: end / 1000)
        return deadline > now ? deadline : nil
    }
}
