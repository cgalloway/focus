import ActivityKit
import SwiftUI

struct FocusAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let title: String
        let deadline: Date
    }
}

struct Countdown: View {
    let deadline: Date
    var body: some View {
        Text(timerInterval: Date.distantPast...deadline, countsDown: true)
            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
    }
}

struct TimerCard: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                Label("Focus", systemImage: "leaf.fill").font(.caption.bold()).foregroundStyle(.mint)
                Text(state.title).font(.headline).lineLimit(2).privacySensitive()
                Text("Ends \(state.deadline, style: .time)").font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Countdown(deadline: state.deadline).font(.title.bold()).foregroundStyle(.mint)
                .multilineTextAlignment(.trailing).frame(width: 104)
        }
        .foregroundStyle(.white)
    }
}
