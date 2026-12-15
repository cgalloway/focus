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


    var body: some View {
        NavigationStack {
            Form {
                if store.signedIn {
                    Section {
                        if let current = store.snapshot(now: Date()) {
                            TimerCard(state: current)
                                .listRowBackground(Color(red: 0.07, green: 0.17, blue: 0.14))
                            if !live.showing {
                                Button("Show on Lock Screen & Dynamic Island") { live.start(current) }
                            }
                        } else if let row = store.row, row.state.current != nil {
                            Text(store.title).font(.headline).privacySensitive()
                            let remaining = row.state.timer.seconds(at: Date())
                            Text(remaining > 0 ? String(format: "%02d:%02d remaining", remaining / 60, remaining % 60) : "Time’s up")
                                .monospacedDigit().foregroundStyle(.secondary)
                        }
                        if let row = store.row, row.state.current != nil, !row.state.timer.rest {
                            HStack {
                                if let action = row.state.timer.primaryAction, row.state.timer.seconds(at: Date()) > 0 {
                                    Button(row.state.timer.actionName) { change(action, row.revision) }
                                }
                                Spacer()
                                Button("+5 min") { change(.extend, row.revision) }
                            }.buttonStyle(.borderedProminent).disabled(!store.canControl)
                            HStack {
                                Button("Done") { advance(true, row.revision) }
                                Spacer()
                                Text("Task \(row.state.index + 1) of \(row.state.ids.count)").font(.caption)
                                Spacer()
                                Button("Skip") { advance(false, row.revision) }.disabled(row.state.ids.count < 2)
                            }.buttonStyle(.bordered).disabled(!store.canAct)
                        }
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
                            .onChange(of: wantsAlerts) { _, enabled in
                                if enabled { Task { await live.updateAlert() } }
                                else { alerts.cancel() }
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
                            store.disconnect()
                            if !store.signedIn {
                                wantsAlerts = false
                                alerts.cancel()
                                automatic = false
                                Task { await live.hide() }
                            }
                        }.disabled(store.working || store.fetching)
                    }
                } else {
                    Section {
                        TextField("Focus email", text: $email).keyboardType(.emailAddress)
                            .textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                        SecureField("Focus password", text: $password).textContentType(.password)
                        SecureField("Todoist token (optional)", text: $token)
                        Button("Sign in to Live Sync") {
                            Task {
                                await store.signIn(email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                                                   password: password, token: token.trimmingCharacters(in: .whitespacesAndNewlines))
                                password = ""
                                token = ""
                                await live.reconcile(allowStart: automatic)
                            }
                        }.disabled(store.working || email.isEmpty || password.isEmpty)
                    } footer: {
                        Text("Use your Focus Live Sync login. Add your Todoist API token to display Todoist tasks.")
                    }
                }
                if !store.message.isEmpty { Text(store.message) }
                if !live.error.isEmpty { Text(live.error).foregroundStyle(.red) }
            }
            .navigationTitle("Focus Live")
            .task(id: phase) {
                if phase == .background { live.scheduleCheck() }
                guard phase == .active else { return }
                while !Task.isCancelled {
                    await live.sync()
                    do { try await Task.sleep(for: .seconds(5)) } catch { return }
                }
            }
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
