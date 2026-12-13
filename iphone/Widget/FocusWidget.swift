import ActivityKit
import SwiftUI
import WidgetKit

@main
struct FocusWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { context in
            TimerCard(state: context.state).padding()
                .activityBackgroundTint(Color(red: 0.07, green: 0.17, blue: 0.14))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label("Focus", systemImage: "leaf.fill").foregroundStyle(.mint)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(deadline: context.state.deadline)
                        .font(.headline).multilineTextAlignment(.trailing).frame(width: 88)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(context.state.title).font(.headline).lineLimit(2).privacySensitive()
                        Text("Ends \(context.state.deadline, style: .time)").font(.caption).foregroundStyle(.secondary)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                Image(systemName: "leaf.fill").foregroundStyle(.mint)
            } compactTrailing: {
                Countdown(deadline: context.state.deadline).foregroundStyle(.mint).frame(width: 57)
            } minimal: {
                Image(systemName: "leaf.fill").foregroundStyle(.mint)
            }
            .keylineTint(.mint)
        }
    }
}
