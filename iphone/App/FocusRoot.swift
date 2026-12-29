import SwiftUI
import UIKit
import AudioToolbox

@main
struct FocusApp: App {
    @UIApplicationDelegateAdaptor(ForegroundAlerts.self) var delegate
    var body: some Scene {
        WindowGroup { FocusRoot() }
            .backgroundTask(.appRefresh("com.carlgalloway.focus.live.refresh")) {
                await LiveController.shared.backgroundCheck()
            }
    }
}

struct FocusRoot: View {
    @ObservedObject private var live = LiveController.shared
    @ObservedObject private var store = LiveController.shared.store
    @ObservedObject private var history = HistoryStore.shared
    @Environment(\.scenePhase) private var phase
    @Environment(\.colorScheme) private var scheme
    @AppStorage("appearance") private var appearance = "system"
    @AppStorage("automaticIsland") private var automatic = false

    private var dark: Bool {
        appearance == "dark" || (appearance != "light" && scheme == .dark)
    }

    var body: some View {
        Group {
            if store.signedIn { tabs } else { SignInScreen() }
        }
        .preferredColorScheme(appearance == "light" ? .light : appearance == "dark" ? .dark : nil)
        .tint(dark ? FocusTheme.sage : FocusTheme.pine)
        .safeAreaInset(edge: .top, spacing: 0) {
            if Endpoints.testing {
                Text("TEST BUILD · mock data only")
                    .font(.caption.bold()).frame(maxWidth: .infinity).padding(6)
                    .background(Color.orange).foregroundStyle(.black)
            }
        }
        .onAppear {
            #if canImport(WatchConnectivity)
            FocusBridge.shared.start()
            #endif
        }
        .task(id: phase == .active) {
            if phase == .active {
                #if canImport(WatchConnectivity)
                FocusBridge.shared.start()
                #endif
                await store.poll {
                    history.importReceipts(store.row?.state.recent ?? [], title: store.receiptTitle)
                    await live.reconcileForeground()
                    await expireIfNeeded()
                }
                return
            }
            guard store.signedIn else { return }
            // Stay on Live Sync for the brief background execution window so a
            // Mac pause can update the Live Activity before iOS suspends Focus.
            await live.syncWhileBackgrounded()
        }
    }

    private var tabs: some View {
        TabView {
            FocusScreen().tabItem { Label("Focus", systemImage: "timer") }
            TasksScreen().tabItem { Label("Tasks", systemImage: "checklist") }
            HistoryScreen().tabItem { Label("History", systemImage: "clock.arrow.circlepath") }
            SettingsScreen().tabItem { Label("Settings", systemImage: "gearshape") }
        }
    }

    private func expireIfNeeded() async {
        guard let row = store.row, row.state.timer.owner == "focus-native",
              let end = row.state.timer.end, end <= Date().timeIntervalSince1970 * 1000 else { return }
        let pomodoro = Preferences.pomodoro
        try? await store.revise(row.revision) { state in
            if state.timer.rest {
                try state.finishBreak()
            } else {
                _ = state.expire(at: Date(), pomodoro: pomodoro,
                                 shortBreak: Preferences.shortBreak, longBreak: Preferences.longBreak)
            }
        }
        if row.state.timer.rest, Preferences.autoStart {
            await store.startIfReady()
        }
    }
}

enum FocusTheme {
    static let sage = Color(red: 0.64, green: 0.89, blue: 0.74)
    static let pine = Color(red: 0.09, green: 0.23, blue: 0.18)
    static func paper(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(red: 0.055, green: 0.09, blue: 0.077) : Color(red: 0.97, green: 0.97, blue: 0.95)
    }
}

struct SignInScreen: View {
    @ObservedObject private var store = LiveController.shared.store
    @State private var email = ""
    @State private var password = ""
    @State private var token = ""
    private enum Field { case email, password, token }
    @FocusState private var focused: Field?

    var body: some View {
        NavigationStack {
            Form {
                Section("Focus Live Sync") {
                    TextField("Focus email", text: $email)
                        .textContentType(.username).textInputAutocapitalization(.never).keyboardType(.emailAddress)
                        .focused($focused, equals: .email)
                        .submitLabel(.next)
                        .onSubmit { focused = .password }
                    SecureField("Focus password", text: $password).textContentType(.password)
                        .focused($focused, equals: .password)
                        .submitLabel(.next)
                        .onSubmit { focused = .token }
                    SecureField("Todoist API token", text: $token)
                        .focused($focused, equals: .token)
                        .submitLabel(.done)
                        .onSubmit { focused = nil; signIn() }
                }
                if !store.message.isEmpty { Text(store.message).foregroundStyle(.red) }
                Button(store.working ? "Signing in…" : "Sign in") {
                    focused = nil
                    signIn()
                }.disabled(store.working || email.isEmpty || password.isEmpty)
            }
            .navigationTitle("Focus")
            .focusKeyboardDismiss()
        }
    }

    private func signIn() {
        Task {
            await store.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                               password: password,
                               token: token.trimmingCharacters(in: .whitespacesAndNewlines))
            password = ""
            if store.signedIn {
                try? await store.prepareSession()
                #if canImport(WatchConnectivity)
                FocusBridge.shared.pushLogin()
                #endif
            }
        }
    }
}

struct FocusScreen: View {
    @ObservedObject private var live = LiveController.shared
    @ObservedObject private var store = LiveController.shared.store
    @Environment(\.colorScheme) private var scheme
    @State private var duration = 10
    @State private var rolloverDay = ""

    private var today: String { Choice.day(Date(), calendar: .current) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let row = store.row, row.state.day != today, rolloverDay != today, !row.state.ids.isEmpty {
                        rollover(row)
                    }
                    if store.row == nil {
                        setup
                    } else if let row = store.row, row.state.timer.rest {
                        breakCard(row)
                    } else if let row = store.row, row.state.current != nil {
                        session(row)
                    } else {
                        ContentUnavailableView("No task in focus", systemImage: "timer",
                            description: Text("Add tasks to start today’s session."))
                    }
                    if !store.message.isEmpty && store.message != Store.missingToken {
                        Text(store.message).foregroundStyle(.secondary)
                    }
                    if !live.error.isEmpty { Text(live.error).foregroundStyle(.red) }
                }.padding(20).padding(.bottom, 28)
            }
            .background(FocusTheme.paper(scheme).ignoresSafeArea())
            .navigationTitle("Focus")
            .refreshable { await live.sync() }
        }
    }

    private func rollover(_ row: Row) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("New day — refresh with today’s tasks?").font(.headline)
            HStack {
                Button("Load today") { Task { await loadToday(row) } }
                    .buttonStyle(.borderedProminent)
                Button("Keep as is") {
                    rolloverDay = today
                    Task {
                        try? await store.revise(row.revision) { state in
                            state.day = today
                        }
                    }
                }.buttonStyle(.bordered)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    private func loadToday(_ row: Row) async {
        do {
            let catalog = try await store.choices()
            let open = Set(catalog.map(\.id))
            var ids = row.state.ids.filter { $0.hasPrefix("focus:") || open.contains($0) }
            for choice in catalog where choice.matches(.current, today: today, tomorrow: today, search: "") && !ids.contains(choice.id) {
                ids.append(choice.id)
            }
            let names = Dictionary(uniqueKeysWithValues: ids.compactMap { id in
                row.state.focusTitles?[id].map { (id, $0) }
            })
            let durations = TaskDuration.map(ids: ids, state: row.state, catalog: catalog)
            try await store.edit(revision: row.revision, ids: ids, names: names, durations: durations)
            if let revision = store.row?.revision {
                try await store.revise(revision) { state in
                    state.day = today
                }
            }
            rolloverDay = today
        } catch {
            rolloverDay = ""
        }
    }

    private var setup: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Start on this phone").font(.system(.title2, design: .serif))
            Text("Connect Todoist, then build the session in Tasks. The Mac app can stay closed.")
                .foregroundStyle(.secondary)
            if !store.hasToken {
                Text("Add your Todoist token in Settings.").foregroundStyle(.secondary)
            }
            Button("Create session") { Task { try? await store.prepareSession() } }
                .buttonStyle(.borderedProminent)
                .disabled(!store.hasToken || store.working)
        }
    }

    private func session(_ row: Row) -> some View {
        let clock = row.state.timer
        return VStack(spacing: 16) {
            Text("TASK \(row.state.index + 1) OF \(row.state.ids.count)")
                .font(.caption.bold()).tracking(2).foregroundStyle(FocusTheme.sage)
            Text(store.title.isEmpty ? "Loading task…" : store.title)
                .font(.system(.title, design: .serif)).multilineTextAlignment(.center)
                .privacySensitive()
            TimelineView(.periodic(from: .now, by: 1)) { tick in
                let reading = TimerReading(clock, at: tick.date)
                ZStack {
                    Circle().stroke(.white.opacity(0.15), lineWidth: 8)
                    Circle().trim(from: 0, to: CGFloat(reading.progress))
                        .stroke(reading.overtime ? Color.orange : FocusTheme.sage, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    VStack {
                        Text(reading.digits).font(.system(size: 48, weight: .medium, design: .rounded)).monospacedDigit()
                        Text(reading.status).font(.subheadline.weight(.medium))
                    }
                }.frame(width: 220, height: 220)
                let ends = row.state.projection(at: tick.date)
                if let id = row.state.current, let end = ends[id] {
                    Text("Task · \(end, style: .time)").font(.subheadline)
                }
            }
            HStack {
                if let action = clock.primaryAction {
                    Button(clock.actionName) { run(action, row.revision) }.buttonStyle(.borderedProminent)
                }
                Button("+5 min") { run(.extend, row.revision) }.buttonStyle(.bordered)
                Button("Reset") { Task { try? await store.revise(row.revision) { try $0.resetTimer() } } }
                    .buttonStyle(.bordered)
            }.disabled(!store.canControl)
            Stepper("Duration \(duration) min", value: $duration, in: 1...999)
                .onAppear { duration = max(1, row.state.timer.initial / 60) }
                .onChange(of: row.state.current) { _, _ in duration = max(1, row.state.timer.initial / 60) }
            Button("Set duration") {
                guard let id = row.state.current else { return }
                Task { try? await store.revise(row.revision) { try $0.setDuration(duration * 60, for: id) } }
            }.disabled(!row.state.editable || clock.end != nil)
            if row.state.timer.pendingBreak != nil {
                Button("Start break") { Task { try? await store.revise(row.revision) { try $0.beginBreak() } } }
                Button("Skip break") { Task { try? await store.revise(row.revision) { $0.timer.pendingBreak = nil } } }
            }
            HStack {
                Button("Done") { finish(true, row) }.buttonStyle(.borderedProminent)
                Button("Skip") { finish(false, row) }.buttonStyle(.bordered).disabled(row.state.ids.count < 2)
            }.disabled(!store.canAct)
            liveControls
        }
        .padding(20).frame(maxWidth: .infinity)
        .foregroundStyle(.white)
        .background(FocusTheme.pine, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
    }

    private func breakCard(_ row: Row) -> some View {
        VStack(spacing: 12) {
            Text("Break").font(.system(.largeTitle, design: .serif))
            TimelineView(.periodic(from: .now, by: 1)) { tick in
                Text(TimerReading(row.state.timer, at: tick.date).digits)
                    .font(.system(size: 48, design: .rounded)).monospacedDigit()
            }
            if row.state.timer.end == nil {
                Button("Start break") {
                    Task { try? await store.revise(row.revision) { try $0.startBreak(at: Date()) } }
                }.buttonStyle(.borderedProminent)
            } else {
                Button("Pause break") {
                    Task { try? await store.revise(row.revision) { try $0.pauseBreak(at: Date()) } }
                }.buttonStyle(.bordered)
            }
            Button("End break") { Task { try? await store.revise(row.revision) { try $0.finishBreak() } } }
        }
        .padding(24).frame(maxWidth: .infinity)
        .foregroundStyle(.white)
        .background(FocusTheme.pine, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
    }

    private var liveControls: some View {
        VStack(alignment: .leading, spacing: 8) {
            if live.showing {
                Button("Hide Lock Screen timer") { Task { await live.hide() } }
            } else if let snapshot = store.snapshot(now: Date()) {
                Button("Show on Lock Screen") { live.start(snapshot) }
            }
        }.font(.subheadline)
    }

    private func run(_ action: TimerAction, _ revision: Int) {
        if Preferences.haptics { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
        Task {
            await store.change(action, revision: revision)
            await live.reconcile(allowStart: UserDefaults.standard.bool(forKey: "automaticIsland"))
        }
    }

    private func finish(_ done: Bool, _ row: Row) {
        if Preferences.haptics { UINotificationFeedbackGenerator().notificationOccurred(.success) }
        if Preferences.sound { AudioServicesPlaySystemSound(1007) }
        let title = store.title
        let planned = row.state.current.flatMap { row.state.plans?[$0] }
        let actual = max(0, row.state.timer.initial - row.state.timer.seconds(at: Date()))
        let taskID = row.state.current
        Task {
            await store.advance(done: done, revision: row.revision)
            if done, let receipt = store.row?.state.recent?.last, receipt.task == taskID {
                HistoryStore.shared.add(HistoryRecord(
                    id: receipt.task, content: receipt.focusTitle ?? title, project: "",
                    plannedMinutes: planned.map { Int((Double($0) / 60).rounded()) },
                    actualMinutes: Int((Double(receipt.actual) / 60).rounded()),
                    completedAt: receipt.completedAt, sittings: receipt.sittings))
                if let taskID, !taskID.hasPrefix("focus:") {
                    await store.comment(task: taskID, content: FocusComment.text(actualSeconds: actual, plannedSeconds: planned))
                }
            }
            if done, Preferences.pomodoro, store.row?.state.timer.pendingBreak != nil {
                if let revision = store.row?.revision {
                    try? await store.revise(revision) { try $0.beginBreak() }
                }
            }
            if done, Preferences.autoStart {
                await store.startIfReady()
            }
            await live.reconcile(allowStart: UserDefaults.standard.bool(forKey: "automaticIsland"))
        }
    }
}
