import ActivityKit
import SwiftUI

@main
struct FocusLiveApp: App {
    @UIApplicationDelegateAdaptor(ForegroundAlerts.self) var delegate
    var body: some Scene {
        WindowGroup { Companion() }
            .backgroundTask(.appRefresh("com.carlgalloway.focus.live.refresh")) {
                await LiveController.shared.backgroundCheck()
            }
    }
}

typealias Snapshot = FocusAttributes.ContentState
typealias LiveTimer = Activity<FocusAttributes>

extension Store {
    func snapshot(now: Date, keeping previous: Snapshot? = nil) -> Snapshot? {
        guard let row, let id = row.state.current else { return nil }
        let state = row.state
        let paused = state.timer.pausedSeconds(sameTask: previous?.taskID == id)
        guard let deadline = state.timer.deadline(after: now) ?? (paused == nil ? nil : previous?.deadline)
        else { return nil }
        let generic = !hasToken && !id.hasPrefix("focus:") && message == Store.missingToken
        guard fresh || generic else { return nil }
        let name = generic ? "Todoist task" : String(title.prefix(120))
        return Snapshot(title: state.timer.rest ? "Break" : name, deadline: deadline,
                        taskID: id, revision: state.timer.rest ? nil : row.revision, paused: paused)
    }
}

@MainActor
struct Companion: View {
    @AppStorage("timerAlerts") private var wantsAlerts = false
    @AppStorage("automaticIsland") private var automatic = false
    @ObservedObject private var live = LiveController.shared
    @ObservedObject private var alerts = LiveController.shared.alerts
    @ObservedObject private var store = LiveController.shared.store
    @Environment(\.scenePhase) private var phase
    @State private var email = ""
    @State private var password = ""
    @State private var token = ""


    @State private var settings = false
    @State private var editingRow: Row?
    @State private var linking = false
    @Environment(\.colorScheme) private var scheme
    private let sage = Color(red: 0.64, green: 0.89, blue: 0.74)
    private let pine = Color(red: 0.09, green: 0.23, blue: 0.18)
    private var accent: Color { scheme == .dark ? sage : pine }
    private var paper: Color {
        scheme == .dark ? Color(red: 0.055, green: 0.09, blue: 0.077)
                       : Color(red: 0.97, green: 0.97, blue: 0.95)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    HStack(spacing: 8) {
                        Image(systemName: "timer").font(.title2)
                        Text("Focus").font(.system(.largeTitle, design: .serif).weight(.semibold))
                        Spacer()
                        if store.signedIn {
                            Button { Task { await live.sync() } } label: {
                                Image(systemName: "arrow.clockwise").frame(width: 44, height: 44)
                            }.accessibilityLabel("Refresh")
                            Button { settings = true } label: {
                                Image(systemName: "gearshape").frame(width: 44, height: 44)
                            }.accessibilityLabel("Settings")
                        }
                    }.foregroundStyle(accent)
                    if store.signedIn {
                        if let row = store.row {
                            Button { editingRow = row } label: {
                                Label(row.state.ids.isEmpty ? "Add tasks" : "Manage tasks", systemImage: "checklist")
                                    .frame(minHeight: 44).contentShape(Rectangle())
                            }.disabled(!row.state.editable || store.working)
                        }
                        if let row = store.row, row.state.current != nil {
                            session(row)
                            if store.message == Store.missingToken {
                                Button { linking = true } label: {
                                    Label("Connect Todoist for task names", systemImage: "link")
                                        .frame(maxWidth: .infinity)
                                }.buttonStyle(.bordered).controlSize(.large)
                            }
                            if live.showing {
                                Button {
                                    automatic = false
                                    Task { await live.hide() }
                                } label: {
                                    Label("Hide Live Activity", systemImage: "eye.slash")
                                        .frame(minHeight: 44).contentShape(Rectangle())
                                }
                            } else if let current = store.snapshot(now: Date()) {
                                Button { live.start(current) } label: {
                                    Label("Show on Lock Screen & Dynamic Island", systemImage: "iphone")
                                        .frame(minHeight: 44).contentShape(Rectangle())
                                }
                                Text("Your task name may be visible while locked.").font(.footnote).foregroundStyle(.secondary)
                            }
                        } else {
                            ContentUnavailableView(store.message.isEmpty ? "Checking Focus…" : store.message,
                                systemImage: store.message == "Session complete" ? "checkmark.circle" : "timer",
                                description: Text(store.row == nil ? "Set up Live Sync in Focus, then pull down to refresh." : "Tap Add tasks to build your session."))
                        }
                        if store.row?.state.current != nil && !store.message.isEmpty && store.message != Store.missingToken {
                            Text(store.message).foregroundStyle(.secondary)
                        }
                    } else {
                        signIn
                    }
                    if !live.error.isEmpty { Text(live.error).foregroundStyle(.red) }
                }.frame(maxWidth: 520).padding(20).frame(maxWidth: .infinity)
            }
            .background(paper.ignoresSafeArea())
            .refreshable { if store.signedIn { await live.sync() } }
            .sheet(item: $editingRow) { row in
                QueueEditor(store: store, row: row) { Task { await live.reconcileForeground() } }
            }
            .sheet(isPresented: $settings) { preferences }
            .sheet(isPresented: $linking) { NavigationStack { connection } }
            .task(id: phase) {
                if phase == .background { live.scheduleCheck() }
                guard phase == .active else { return }
                await store.poll { await live.reconcileForeground() }
            }
        }.tint(accent)
    }

    private func session(_ row: Row) -> some View {
        let clock = row.state.timer
        return VStack(spacing: 20) {
            VStack(spacing: 18) {
                Text("TASK \(row.state.index + 1) OF \(row.state.ids.count)")
                    .font(.caption.bold()).tracking(2).foregroundStyle(sage)
                Text(store.title.isEmpty ? "Loading task…" : store.title)
                    .font(.system(.title, design: .serif).weight(.medium))
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .privacySensitive()
                TimelineView(.periodic(from: .now, by: 1)) { tick in
                    let reading = TimerReading(clock, at: tick.date)
                    let color = reading.overtime ? Color.orange : sage
                    ZStack {
                        Circle().stroke(.white.opacity(0.12), lineWidth: 8)
                        Circle().trim(from: 0, to: CGFloat(reading.progress))
                            .stroke(color, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                            .rotationEffect(.degrees(-90))
                        VStack(spacing: 4) {
                            Text(reading.digits)
                                .font(.system(size: 52, weight: .medium, design: .rounded)).monospacedDigit()
                                .lineLimit(1).minimumScaleFactor(0.48)
                            Text(reading.status).font(.subheadline.weight(.medium)).foregroundStyle(color)
                        }.padding(.horizontal, 14)
                    }.aspectRatio(1, contentMode: .fit).frame(maxWidth: 220)
                    let ends = row.state.projection(at: tick.date)
                    if let id = row.state.current, let end = ends[id], let finish = ends.values.max() {
                        HStack {
                            Text("Task · \(end, style: .time)")
                            if ends.count > 1 { Spacer(); Text("Session · \(finish, style: .time)") }
                        }.font(.subheadline).foregroundStyle(sage)
                    }
                    if !clock.rest {
                        HStack(spacing: 12) {
                            if let action = reading.action {
                                Button { change(action, row.revision) } label: {
                                    Label(clock.actionName, systemImage: action == .pause ? "pause.fill" : "play.fill")
                                        .frame(maxWidth: .infinity)
                                }.buttonStyle(.borderedProminent).tint(sage).foregroundStyle(pine)
                            }
                            Button("+5 min") { change(.extend, row.revision) }
                                .buttonStyle(.bordered).tint(.white)
                        }.controlSize(.large).disabled(!store.canControl)
                    }
                }
            }
            .padding(24).frame(maxWidth: .infinity)
            .foregroundStyle(.white)
            .background(LinearGradient(colors: [pine, Color(red: 0.055, green: 0.145, blue: 0.12)],
                                       startPoint: .topLeading, endPoint: .bottomTrailing),
                        in: RoundedRectangle(cornerRadius: 32, style: .continuous))
            if !clock.rest && store.message != Store.missingToken {
                HStack(spacing: 12) {
                    Button { advance(true, row.revision) } label: {
                        Label("Done", systemImage: "checkmark").frame(maxWidth: .infinity)
                    }.buttonStyle(.borderedProminent).tint(pine).foregroundStyle(.white)
                    Button { advance(false, row.revision) } label: {
                        Label("Skip", systemImage: "forward.end.fill").frame(maxWidth: .infinity)
                    }.buttonStyle(.bordered).disabled(row.state.ids.count < 2)
                }.controlSize(.large).disabled(!store.canAct)
            }
        }
    }

    private var connection: some View {
        TodoistConnection(store: store) {
            linking = false
            settings = false
            Task { await live.reconcile(allowStart: automatic) }
        }.padding().toolbar {
            ToolbarItem(placement: .cancellationAction) {
                if linking { Button("Cancel") { linking = false } }
            }
        }
    }

    private var signIn: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Pick up where you left off.").font(.system(.title, design: .serif)).foregroundStyle(accent)
            Text("Sign in with your Focus Live Sync account.").foregroundStyle(.secondary)
            TextField("Focus email", text: $email).keyboardType(.emailAddress)
                .textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
            SecureField("Focus password", text: $password).textContentType(.password)
            SecureField("Todoist API token (optional)", text: $token)
            Text("Connect Todoist now or later in Settings to see task names.").font(.footnote).foregroundStyle(.secondary)
            if !store.message.isEmpty { Text(store.message).foregroundStyle(.red) }
            Button {
                Task {
                    await store.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                                       password: password, token: token.trimmingCharacters(in: .whitespacesAndNewlines))
                    password = ""
                    token = ""
                    await live.reconcile(allowStart: automatic)
                }
            } label: {
                Text(store.working ? "Signing in…" : "Sign in").frame(maxWidth: .infinity)
            }.buttonStyle(.borderedProminent).tint(pine).foregroundStyle(.white)
                .disabled(store.working || email.isEmpty || password.isEmpty)
        }.textFieldStyle(.roundedBorder).controlSize(.large)
    }

    private var preferences: some View {
        NavigationStack {
            Form {
                Section {
                    NavigationLink("Recent History") {
                        List((store.row?.state.recent ?? []).reversed()) { entry in
                            VStack(alignment: .leading) {
                                Text(store.receiptTitle(entry)).privacySensitive()
                                Text(entry.summary()).foregroundStyle(.secondary)
                            }
                        }.navigationTitle("Recent History")
                    }
                    NavigationLink(store.hasToken ? "Update Todoist token" : "Connect Todoist") { connection }
                } header: { Text("Task names") }
                Section {
                    Toggle("Show automatically while open", isOn: $automatic)
                        .onChange(of: automatic) { _, enabled in
                            if enabled { Task { await live.sync() } }
                        }
                    if live.showing {
                        Button("Hide Live Activity") {
                            automatic = false
                            Task { await live.hide() }
                        }
                    }
                } footer: {
                    Text("Your task title may be visible while locked. Use Show Focus Timer in Shortcuts or refresh from the Lock Screen after changes elsewhere.")
                }
                Section {
                    Toggle("Alert when time runs out", isOn: $wantsAlerts)
                        .onChange(of: wantsAlerts) { _, _ in
                            Task { await live.updateAlert() }
                        }
                    if let date = alerts.scheduled {
                        Text("Alert scheduled for \(date, style: .time)").foregroundStyle(.secondary)
                    }
                    if !alerts.message.isEmpty { Text(alerts.message) }
                } footer: {
                    Text("Uses the last timer synced here. Reopen this app after changes elsewhere to update or cancel the alert.")
                }
                Section {
                    Button("Refresh") { Task { await live.sync() } }
                    Button("Sign out", role: .destructive) {
                        Task {
                            await store.disconnect()
                            guard !store.signedIn else { return }
                            settings = false
                            wantsAlerts = false
                            automatic = false
                            await alerts.apply(.cancel)
                            await live.hide()
                            live.scheduleCheck()
                        }
                    }.disabled(store.working)
                }
            }.navigationTitle("Settings").navigationBarTitleDisplayMode(.inline)
                .toolbar { Button("Done") { settings = false } }
        }
    }

    func change(_ action: TimerAction, _ revision: Int) {
        Task {
            await store.change(action, revision: revision)
            await live.reconcile(allowStart: automatic)
        }
    }

    func advance(_ done: Bool, _ revision: Int) {
        Task {
            await store.advance(done: done, revision: revision)
            await live.reconcile(allowStart: automatic)
        }
    }
}

extension Row: Identifiable { var id: Int { revision } }
