import SwiftUI
import WidgetKit

struct LaunchEntry: TimelineEntry { var date = Date(); var face: Face? = nil }

struct LaunchProvider: TimelineProvider {
    func placeholder(in context: Context) -> LaunchEntry { LaunchEntry() }
    func getSnapshot(in context: Context, completion: @escaping (LaunchEntry) -> Void) {
        completion(LaunchEntry(face: Face.load()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<LaunchEntry>) -> Void) {
        let now = Date()
        guard let face = Face.load(), face.expires > now else {
            completion(Timeline(entries: [LaunchEntry()], policy: .after(now.addingTimeInterval(900))))
            return
        }
        var entries = [LaunchEntry(date: now, face: face)]
        if let end = face.end, end > now, end < face.expires {
            entries.append(LaunchEntry(date: end, face: face))
        }
        entries.append(LaunchEntry(date: face.expires))
        completion(Timeline(entries: entries, policy: .never))
    }
}

struct LaunchView: View {
    @Environment(\.widgetFamily) var family

    let entry: LaunchEntry

    private func time(_ face: Face) -> Text {
        if let end = face.end {
            return end > entry.date ? Text(timerInterval: entry.date...end, countsDown: true) : Text("Time’s up")
        }
        return Text(face.paused)
    }

    var body: some View {
        Group {
            if let face = entry.face, entry.date < face.expires {
                switch family {
                case .accessoryRectangular:
                    VStack(alignment: .leading, spacing: 1) {
                        Text(face.title).font(.headline).lineLimit(2)
                        time(face).monospacedDigit().foregroundStyle(.mint)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                case .accessoryInline:
                    Text(face.title)
                case .accessoryCorner:
                    Image(systemName: "timer").widgetCurvesContent().widgetLabel { time(face) }
                default:
                    ZStack {
                        AccessoryWidgetBackground()
                        time(face).monospacedDigit().font(.caption.bold()).lineLimit(1)
                            .minimumScaleFactor(0.55).multilineTextAlignment(.center)
                    }
                }
            } else {
                launcher
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Open Focus")
            }
        }
        .containerBackground(for: .widget) { Color.clear }
        .privacySensitive()
        .accessibilityHint("Opens Focus")
    }

    @ViewBuilder private var launcher: some View {
        switch family {
        case .accessoryInline:
            Label("Focus", systemImage: "timer")
        case .accessoryCorner:
            Image(systemName: "timer").widgetCurvesContent().widgetLabel("Focus")
        case .accessoryRectangular:
            HStack {
                mark.frame(width: 36, height: 36)
                Text("Focus").font(.system(.title3, design: .serif).weight(.semibold))
            }
        default:
            mark
        }
    }

    private var mark: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: "timer").font(.title3.bold()).foregroundStyle(.mint).widgetAccentable()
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
        .description("Open Focus. Enable task details in Watch settings for the latest synced timer.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
    }
}
