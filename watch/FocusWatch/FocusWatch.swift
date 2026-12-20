import SwiftUI
import UserNotifications

@main
struct FocusWatch: App {
    @StateObject private var store = Store()
    var body: some Scene {
        WindowGroup { WristView(store: store) }
    }
}

struct WristView: View {
    @ObservedObject var store: Store
    @Environment(\.scenePhase) private var phase
    @AppStorage("wristAlerts") private var wristAlerts = false
    @StateObject private var alerts = TimerAlerts(identifier: "focus-watch-deadline")
    @State private var settings = false
    @State private var email = ""
    @State private var password = ""
    @State private var token = ""
    @State private var linking = false
    @State private var fullTitle = false
    private let mint = Color(red: 0.64, green: 0.89, blue: 0.74)

    var body: some View {
        NavigationStack {
            Group {
                if !store.signedIn {
                    ScrollView {
                        VStack(spacing:8) {
                            Image(systemName: "timer").foregroundStyle(mint).font(.title2)
                            Text("Live Sync").font(.system(.title3, design: .serif))
                            Text("Add a Todoist token to see task names.").font(.caption2).foregroundStyle(.secondary)
                            TextField("Focus email",text:$email)
                                .textContentType(.emailAddress)
                            SecureField("Password",text:$password)
                            SecureField("Todoist token (optional)",text:$token)
                            if !store.message.isEmpty { Text(store.message).font(.caption) }
                            Button("Sign in") {
                                Task {
                                    await store.signIn(email:email.trimmingCharacters(in:.whitespacesAndNewlines),
                                                       password:password, token:token.trimmingCharacters(in:.whitespacesAndNewlines))
                                    password = ""
                                    token = ""
                                }
                            }.tint(mint).disabled(store.working || email.isEmpty || password.isEmpty)
                        }
                    }
                } else if let row = store.row, row.state.current != nil, !store.title.isEmpty {
                    ScrollView {
                        VStack(spacing: 7) {
                            if store.message == Store.missingToken {
                                Button("Connect Todoist") { linking = true }
                                    .font(.headline).tint(mint)
                            } else {
                                Button { fullTitle = true } label: {
                                    Text(store.title)
                                        .font(.system(.headline, design: .serif))
                                        .foregroundStyle(.white)
                                        .lineLimit(2).minimumScaleFactor(0.82)
                                        .multilineTextAlignment(.center)
                                        .frame(maxWidth: .infinity)
                                        .privacySensitive()
                                }.buttonStyle(.plain).accessibilityHint("Read full task name")
                            }
                            TimelineView(.periodic(from: .now, by: 1)) { tick in
                                let clock = row.state.timer
                                let reading = TimerReading(clock, at: tick.date)
                                let accent = reading.overtime ? Color.orange : mint
                                Button {
                                    if let action = reading.action {
                                        Task { await store.change(action, revision: row.revision) }
                                    }
                                } label: {
                                    HStack(spacing: 9) {
                                        ZStack {
                                            Circle().stroke(accent.opacity(0.18), lineWidth: 3)
                                            Circle().trim(from: 0, to: CGFloat(reading.progress))
                                                .stroke(accent, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                                                .rotationEffect(.degrees(-90))
                                            Image(systemName: reading.action == nil ? "clock" : reading.action == .pause ? "pause.fill" : "play.fill")
                                                .font(.system(size: 14, weight: .bold))
                                        }.frame(width: 36, height: 36)
                                        VStack(alignment: .leading, spacing: 0) {
                                            Text(reading.digits)
                                                .font(.system(size: 29, weight: .semibold, design: .rounded))
                                                .monospacedDigit().lineLimit(1).minimumScaleFactor(0.65)
                                            Text(reading.action == nil ? reading.status : clock.actionName)
                                                .font(.caption2.bold()).lineLimit(1)
                                        }
                                    }.foregroundStyle(accent)
                                        .frame(maxWidth: .infinity, minHeight: 58)
                                        .background(accent.opacity(0.11), in: RoundedRectangle(cornerRadius: 19))
                                }
                                .buttonStyle(.plain)
                                .disabled(!store.canControl || reading.action == nil || phase != .active)
                                .accessibilityLabel(reading.action == nil ? reading.status : clock.actionName)
                                .accessibilityValue(reading.digits)
                            }
                            if store.message != Store.missingToken {
                                HStack(spacing: 6) {
                                    Button { Task { await store.advance(done: true, revision: row.revision) } } label: {
                                        Label("Done", systemImage: "checkmark")
                                    }.tint(mint)
                                    Button { Task { await store.advance(done: false, revision: row.revision) } } label: {
                                        Label("Skip", systemImage: "forward.end.fill")
                                    }.disabled(row.state.ids.count < 2)
                                }
                                .labelStyle(.titleAndIcon).font(.system(size: 14, weight: .semibold))
                                .lineLimit(1).minimumScaleFactor(0.8)
                                .buttonStyle(.bordered).controlSize(.small)
                                .disabled(!store.canAct || phase != .active)
                            }
                            if store.message == Store.missingToken {
                                Text("Connect to see task names and finish tasks.").font(.caption2).foregroundStyle(.secondary)
                            } else if !store.message.isEmpty {
                                Text(store.message).font(.caption2).foregroundStyle(.orange)
                            } else {
                                Text(store.working ? "Saving…" : "Task \(row.state.index + 1) of \(row.state.ids.count)")
                                    .font(.caption2).foregroundStyle(.secondary)
                            }
                        }.multilineTextAlignment(.center).padding(.horizontal, 2)
                    }
                } else {
                    VStack {
                        Image(systemName:"scope").font(.title).foregroundStyle(mint)
                        Text(store.message.isEmpty ? "Checking Focus…" : store.message).multilineTextAlignment(.center)
                        Button("Refresh") { Task { await store.refresh() } }
                    }
                }
            }
            .navigationTitle("Focus")
            .toolbar {
                if store.signedIn {
                    ToolbarItem(placement:.topBarLeading) {
                        Button { settings = true } label: { Image(systemName:"gearshape") }
                            .accessibilityLabel("Settings")
                    }
                }
            }
            .sheet(isPresented: $fullTitle) {
                ScrollView { Text(store.title).font(.system(.body, design: .serif)).privacySensitive() }
            }
            .sheet(isPresented: $linking) {
                NavigationStack { TodoistConnection(store: store) { linking = false } }
            }
            .sheet(isPresented:$settings) {
                NavigationStack {
                ScrollView {
                    if let row = store.row, row.state.current != nil {
                        Button("+5 minutes") {
                            settings = false
                            Task { await store.change(.extend, revision: row.revision) }
                        }.disabled(!store.canControl)
                    }
                    Toggle("Timer alert", isOn: $wristAlerts)
                    Text(alerts.message.isEmpty ? "Uses the last timer seen on this watch." : alerts.message).font(.caption2)
                    NavigationLink(store.hasToken ? "Update Todoist" : "Connect Todoist") {
                        TodoistConnection(store: store) { settings = false }
                    }
                    Button("Refresh") { settings = false; Task { await store.refresh() } }
                    Button("Sign out",role:.destructive) {
                        Task {
                            await store.disconnect()
                            if !store.signedIn { wristAlerts = false }
                            settings = false
                        }
                    }.disabled(store.working)
                }.navigationTitle("Settings")
                }
            }
        }
        .onChange(of: store.alertPlan(enabled: wristAlerts), initial: true) { _, _ in
            Task { await alerts.apply(store.alertPlan(enabled: wristAlerts)) }
        }
        .task(id: phase) {
            guard phase == .active else { return }
            await store.poll {
                await alerts.apply(store.alertPlan(enabled: wristAlerts))
            }
        }
    }
}
