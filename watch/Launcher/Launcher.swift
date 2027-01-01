import SwiftUI
import WidgetKit

struct LaunchEntry: TimelineEntry {
    var date = Date()
    var state = FocusComplicationState.idle
    var relevance: TimelineEntryRelevance? {
        TimelineEntryRelevance(score: state.running ? 100 : (state.idle ? 0 : 40))
    }
}

struct LaunchProvider: TimelineProvider {
    func placeholder(in context: Context) -> LaunchEntry {
        LaunchEntry(state: FocusComplicationState(
            title: "Focus", nextTitle: "Next task", end: Date().addingTimeInterval(522),
            start: Date().addingTimeInterval(-78), duration: 600, remaining: 522,
            paused: false, idle: false, overtime: false
        ))
    }

    func getSnapshot(in context: Context, completion: @escaping (LaunchEntry) -> Void) {
        completion(LaunchEntry(state: FocusComplicationStore.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LaunchEntry>) -> Void) {
        let now = Date()
        let state = FocusComplicationStore.load()
        var entries = [LaunchEntry(date: now, state: state)]
        // Live timer text ticks on its own. Refresh again at the deadline so
        // the face can switch to Time’s up without waiting for the next write.
        if let end = state.end, state.running, end > now {
            entries.append(LaunchEntry(date: end, state: state))
            completion(Timeline(entries: entries, policy: .after(end.addingTimeInterval(1))))
            return
        }
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60))))
    }
}

struct LaunchView: View {
    @Environment(\.widgetFamily) var family
    let entry: LaunchEntry
    private let orange = Color.orange

    var body: some View {
        Group {
            switch family {
            case .accessoryRectangular:
                rectangular
            case .accessoryInline:
                inline
            case .accessoryCorner:
                corner
            default:
                circular
            }
        }
        .containerBackground(for: .widget) { Color.clear }
        .privacySensitive()
        .accessibilityHint("Opens Focus")
    }

    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            progressRing
            countdown
                .font(.caption.bold())
                .monospacedDigit()
                .minimumScaleFactor(0.5)
                .lineLimit(1)
                .foregroundStyle(orange)
        }
    }

    private var corner: some View {
        ZStack {
            progressRing
            countdown
                .font(.caption.bold())
                .monospacedDigit()
                .foregroundStyle(orange)
        }
        .widgetCurvesContent()
        .widgetLabel {
            Text(entry.state.idle ? "Focus" : entry.state.title)
        }
    }

    private var inline: some View {
        if entry.state.idle {
            Text("Focus")
        } else if entry.state.running, let end = entry.state.end {
            Text("\(entry.state.title) · ") + Text(timerInterval: entry.date...end, countsDown: true)
        } else {
            Text("\(entry.state.title) · \(entry.state.countdownText(at: entry.date))")
        }
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(entry.state.idle ? "Focus" : entry.state.title)
                .font(.headline)
                .lineLimit(1)
            countdown
                .font(.title2.bold())
                .monospacedDigit()
                .foregroundStyle(orange)
            progressBar
            if let next = entry.state.nextTitle, !next.isEmpty, !entry.state.idle {
                Text("Next: \(next)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            } else if entry.state.paused {
                Text("Paused")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var countdown: some View {
        if entry.state.running, let end = entry.state.end, end > entry.date {
            Text(timerInterval: entry.date...end, countsDown: true)
        } else if entry.state.idle {
            Text("Focus")
        } else {
            Text(entry.state.countdownText(at: entry.date))
        }
    }

    @ViewBuilder private var progressRing: some View {
        if entry.state.running, let start = entry.state.start, let end = entry.state.end {
            ProgressView(timerInterval: start...end, countsDown: true) {
                EmptyView()
            } currentValueLabel: {
                EmptyView()
            }
            .progressViewStyle(.circular)
            .tint(orange)
        } else {
            ProgressView(value: entry.state.progress(at: entry.date))
                .progressViewStyle(.circular)
                .tint(orange)
        }
    }

    @ViewBuilder private var progressBar: some View {
        if entry.state.running, let start = entry.state.start, let end = entry.state.end {
            ProgressView(timerInterval: start...end, countsDown: true)
                .tint(orange)
        } else {
            ProgressView(value: entry.state.idle ? 0 : entry.state.progress(at: entry.date))
                .tint(orange)
        }
    }
}

@main
struct FocusLauncher: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FocusLauncher", provider: LaunchProvider()) { entry in
            LaunchView(entry: entry)
        }
        .configurationDisplayName("Focus")
        .description("Live Focus countdown, progress, and the next task.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
    }
}
