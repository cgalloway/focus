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
    #if canImport(WatchConnectivity)
    @ObservedObject private var bridge = FocusBridge.shared
    #endif
    @Environment(\.scenePhase) private var phase
    @AppStorage("wristAlerts") private var wristAlerts = true
    @ObservedObject private var alerts = FocusAlertCenter.watch
    @AppStorage("faceDetails") private var faceDetails = false
    @State private var faceError = false
    @State private var facePending = false
    @State private var settings = false
    @State private var linking = false
    @State private var fullTitle = false
    private let mint = Color(red: 0.64, green: 0.89, blue: 0.74)

    var body: some View {
        NavigationStack {
            VStack(spacing: 4) {
                if Endpoints.testing {
                    Text("TEST · mock").font(.caption2).foregroundStyle(.orange)
                }
                if !store.signedIn {
                    #if canImport(WatchConnectivity)
                    WristSignIn(store: store, nearby: bridge.reachable, mint: mint)
                    #else
                    WristSignIn(store: store, nearby: false, mint: mint)
                    #endif
                } else if let row = store.row, row.state.current != nil {
                    ScrollView {
                        VStack(spacing: 7) {
                            if store.message == Store.missingToken {
                                Button("Connect Todoist") { linking = true }
                                    .font(.headline).tint(mint)
                            } else {
                                Button { fullTitle = true } label: {
                                    Text(store.title.isEmpty ? "Loading task…" : store.title)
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
                                if row.state.ids.count > 1 {
                                    Text("\(row.state.ids.count - 1) later in this session")
                                        .font(.caption2).foregroundStyle(.secondary)
                                }
                            }
                            TimelineView(.periodic(from: .now, by: 1)) { tick in
                                let ends = row.state.projection(at: tick.date)
                                if let finish = ends.values.max(),
                                   let id = row.state.current, let taskEnd = ends[id] {
                                    VStack(spacing: 1) {
                                        Text("Task · \(taskEnd, style: .time)")
                                        if row.state.ids.count > 1 { Text("Session · \(finish, style: .time)") }
                                    }.font(.caption2).foregroundStyle(.secondary)
                                }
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
                    Toggle("Watch face details", isOn: $faceDetails)
                    Text(faceError ? "Can’t share with the watch face. Check Keychain signing." : "Show the last synced task and time. Open Focus to refresh.")
                        .font(.caption2)
                    NavigationLink("Recent History") {
                        WristHistory(store: store)
                    }
                    Toggle("Timer alerts", isOn: $wristAlerts)
                    Text(alerts.message.isEmpty ? "Buzzes five minutes before the end, and again when time is up. Allow notifications the first time Focus asks." : alerts.message).font(.caption2)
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
        .onAppear {
            #if canImport(WatchConnectivity)
            FocusBridge.shared.attach(store)
            FocusBridge.shared.start()
            #endif
        }
        .onChange(of: faceDetails, initial: true) { _, _ in updateFace() }
        .onChange(of: store.title) { _, _ in updateFace() }
        .onChange(of: store.row?.revision) { _, _ in updateFace() }
        .onChange(of: store.row?.state.timer.end) { _, _ in updateFace() }
        .onChange(of: store.signedIn) { _, signedIn in
            if signedIn { updateFace() } else { clearFace() }
        }
        .onChange(of: store.alertPlan(enabled: wristAlerts), initial: true) { _, _ in
            Task { await alerts.apply(store.alertPlan(enabled: wristAlerts)) }
        }
        .task(id: phase) {
            guard phase == .active else { return }
            var firstRead = true
            await store.poll {
                updateFace()
                firstRead = false
                await alerts.apply(store.alertPlan(enabled: wristAlerts))
            }
        }
    }

    private func updateFace() {
        publishComplication()
        guard faceDetails else { return clearFace() }
        // Until the first sync succeeds, the saved snapshot is the best information.
        guard store.signedIn, store.row != nil || store.synced else { return }
        guard let state = store.row?.state, state.current != nil else { return clearFace() }
        guard !store.title.isEmpty else {
            // The title arrives after its row. Clear only if that read has failed.
            facePending = store.fetching || store.working
            if !facePending { clearFace() }
            return
        }
        facePending = false
        let now = Date()
        let clock = state.timer
        let end = clock.end.map { Date(timeIntervalSince1970: $0 / 1000) }
        let reading = TimerReading(clock, at: now)
        let expiry = max(now, end ?? now).addingTimeInterval(3600)
        let snapshot = Face(title: clock.rest ? "Break" : String(store.title.prefix(100)),
                            end: end, paused: reading.overtime ? "Time’s up" : reading.digits,
                            expires: expiry)
        faceError = !Face.publish(snapshot)
    }

    private func publishComplication() {
        guard store.signedIn, let state = store.row?.state, let current = state.current else {
            FocusComplicationStore.clear()
            return
        }
        let now = Date()
        let clock = state.timer
        let reading = TimerReading(clock, at: now)
        let end = clock.end.map { Date(timeIntervalSince1970: $0 / 1000) }
        let duration = TimeInterval(max(clock.initial, 1))
        let remaining = TimeInterval(max(0, clock.seconds(at: now)))
        let running = end != nil && end! > now && clock.overtime == nil
        let nextTitle = state.next.map { store.title(for: $0) }
        let title = clock.rest ? "Break" : (store.title.isEmpty ? store.title(for: current) : store.title)
        FocusComplicationStore.publish(FocusComplicationState(
            title: String(title.prefix(100)),
            nextTitle: nextTitle.map { String($0.prefix(80)) },
            end: running ? end : nil,
            start: running ? end!.addingTimeInterval(-duration) : nil,
            duration: duration,
            remaining: remaining,
            paused: !running && clock.overtime == nil,
            idle: false,
            overtime: reading.overtime
        ))
    }

    private func clearFace() {
        facePending = false
        faceError = !Face.publish(nil)
    }
}

struct WristSignIn: View {
    @ObservedObject var store: Store
    let nearby: Bool
    let mint: Color
    @State private var email = ""
    @State private var password = ""
    @State private var token = ""
    @State private var manual = false

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Image(systemName: "timer").foregroundStyle(mint).font(.title2)
                Text("Live Sync").font(.system(.title3, design: .serif))
                Text("Sign in on iPhone. Focus keeps the shared session in Live Sync.")
                    .font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center)
                Text(nearby ? "Waiting for iPhone…" : "Open Focus on iPhone nearby.")
                    .font(.caption2).foregroundStyle(.secondary)
                Toggle("Sign in on Watch", isOn: $manual)
                if manual {
                    Text("Use this only if the phone is unavailable.")
                        .font(.caption2).foregroundStyle(.secondary)
                    TextField("Focus email", text: $email)
                        .textContentType(.emailAddress)
                    SecureField("Password", text: $password)
                    SecureField("Todoist token (optional)", text: $token)
                    Button("Sign in") {
                        Task {
                            await store.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                                               password: password,
                                               token: token.trimmingCharacters(in: .whitespacesAndNewlines))
                            password = ""
                            token = ""
                        }
                    }.tint(mint).disabled(store.working || email.isEmpty || password.isEmpty)
                }
                if !store.message.isEmpty { Text(store.message).font(.caption) }
            }
        }
    }
}

struct WristHistory: View {
    @ObservedObject var store: Store
    var body: some View {
        List((store.row?.state.recent ?? []).reversed()) { receipt in
            VStack(alignment: .leading) {
                Text(store.receiptTitle(receipt)).privacySensitive()
                Text(receipt.summary()).font(.caption2)
            }
        }
    }
}
