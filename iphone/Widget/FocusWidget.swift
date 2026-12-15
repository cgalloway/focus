import ActivityKit
import SwiftUI
import AppIntents
import WidgetKit

@main
struct FocusWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { context in
            HStack { TimerCard(state: context.state); Button(intent: RefreshFocusIntent()) { Image(systemName: "arrow.clockwise") }.accessibilityLabel("Refresh timer") }.padding()
                .activityBackgroundTint(Color(red: 0.07, green: 0.17, blue: 0.14))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Button(intent: RefreshFocusIntent()) { Label("Refresh", systemImage: "arrow.clockwise") }.tint(.mint)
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
                Text(verbatim: context.state.title)
                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                    .truncationMode(.tail)
                    .frame(maxWidth: 70, alignment: .leading)
                    .foregroundStyle(.white)
                    .privacySensitive()
            } compactTrailing: {
                Countdown(deadline: context.state.deadline)
                    .font(.subheadline.weight(.semibold))
                    .multilineTextAlignment(.trailing)
                    .foregroundStyle(.mint).frame(width: 51)
            } minimal: {
                Image(systemName: "leaf.fill").foregroundStyle(.mint)
            }
            .keylineTint(.mint)
        }
    }
}
