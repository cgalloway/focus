import ActivityKit
import SwiftUI

struct FocusAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let title: String
        let deadline: Date
        var taskID: String?
        var revision: Int?
        var paused: Int?
    }
}

struct Countdown: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        Group {
            if let seconds = state.paused {
                Text(String(format: "%d:%02d", seconds / 60, seconds % 60))
            } else {
                Text(timerInterval: Date.distantPast...state.deadline, countsDown: true)
            }
        }.monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
    }
}

struct TimerCard: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                Label("Focus", systemImage: "leaf.fill").font(.caption.bold()).foregroundStyle(.mint)
                Text(state.title).font(.headline).lineLimit(2).privacySensitive()
                Group {
                    if state.paused != nil { Text("Paused") }
                    else { Text("Ends \(state.deadline, style: .time)") }
                }.font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Countdown(state: state).font(.title.bold()).foregroundStyle(.mint)
                .multilineTextAlignment(.trailing).frame(width: 104)
        }
        .foregroundStyle(.white)
    }
}
