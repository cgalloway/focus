import SwiftUI
import WidgetKit

struct LaunchEntry: TimelineEntry { let date = Date() }

struct LaunchProvider: TimelineProvider {
    func placeholder(in context: Context) -> LaunchEntry { LaunchEntry() }
    func getSnapshot(in context: Context, completion: @escaping (LaunchEntry) -> Void) {
        completion(LaunchEntry())
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<LaunchEntry>) -> Void) {
        completion(Timeline(entries: [LaunchEntry()], policy: .never))
    }
}

struct LaunchView: View {
    @Environment(\.widgetFamily) var family

    var body: some View {
        Group {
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
        .containerBackground(for: .widget) { Color.clear }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Open Focus")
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
        StaticConfiguration(kind: "FocusLauncher", provider: LaunchProvider()) { _ in
            LaunchView()
        }
        .configurationDisplayName("Focus")
        .description("Open your current focus session.")
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
    }
}
