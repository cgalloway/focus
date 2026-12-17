import ActivityKit
import SwiftUI
import AppIntents
import WidgetKit

@main
struct FocusWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { context in
            VStack(spacing: 8) {
                TimerCard(state: context.state)
                IslandControls(state: context.state)
            }.padding()
                .activityBackgroundTint(Color(red: 0.07, green: 0.17, blue: 0.14))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(context.state.paused == nil ? "Focus" : "Paused", systemImage: "leaf.fill").foregroundStyle(.mint)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(state: context.state)
                        .font(.headline).multilineTextAlignment(.trailing).frame(width: 88)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(context.state.title).font(.headline).lineLimit(2).privacySensitive()
                        IslandControls(state: context.state)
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
                Countdown(state: context.state)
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

struct IslandControls: View {
    let state: FocusAttributes.ContentState
    var body: some View {
        HStack {
            if let revision = state.revision {
                Button(intent: AdjustFocusIntent(revision: revision, extend: false)) {
                    Image(systemName: state.paused == nil ? "pause.fill" : "play.fill")
                }.accessibilityLabel(state.paused == nil ? "Pause" : "Resume")
                Button(intent: AdjustFocusIntent(revision: revision, extend: true)) {
                    Text("+5 min")
                }
            }
            Spacer()
            Button(intent: RefreshFocusIntent()) {
                Image(systemName: "arrow.clockwise")
            }.accessibilityLabel("Refresh timer")
        }.buttonStyle(.bordered).tint(.mint)
    }
}
