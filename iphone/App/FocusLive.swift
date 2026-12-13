import ActivityKit
import SwiftUI

@main
struct FocusLiveApp: App {
    @UIApplicationDelegateAdaptor(ForegroundAlerts.self) var delegate
    var body: some Scene { WindowGroup { Companion() } }
}

typealias Snapshot = FocusAttributes.ContentState
typealias LiveTimer = Activity<FocusAttributes>

extension Store {
    func snapshot(now: Date) -> Snapshot? {
        guard let state = row?.state, let id = state.current,
              let deadline = state.timer.deadline(after: now) else { return nil }
        let generic = !hasToken && !id.hasPrefix("focus:") && message == Store.missingToken
        guard fresh || generic else { return nil }
        let name = generic ? "Todoist task" : String(title.prefix(120))
        return Snapshot(title: state.timer.rest ? "Break" : name, deadline: deadline)
    }
}

@MainActor
struct Companion: View {
    @AppStorage("timerAlerts") private var wantsAlerts = false
    @StateObject private var alerts = TimerAlerts()
    @StateObject private var store = Store()
    @Environment(\.scenePhase) private var phase
    @State private var email = ""
    @State private var password = ""
    @State private var token = ""
    @State private var error = ""
    @State private var showing = !LiveTimer.activities.isEmpty

    var body: some View {
        NavigationStack {
            Form {
                if store.signedIn {
                    Section {
                        if let current = store.snapshot(now: Date()) {
                            TimerCard(state: current)
                                .listRowBackground(Color(red: 0.07, green: 0.17, blue: 0.14))
                            if !showing {
                                Button("Show on Lock Screen & Dynamic Island") { start(current) }
                            }
                        } else if store.message.isEmpty {
                            Text("Start a timer in Focus, then return here.")
                        }
                        if showing {
                            Button("Hide Live Activity") { Task { await hide() } }
                        }
                    } footer: {
                        Text("Your task title may be visible while locked. Open Focus Live after changing tasks or pausing elsewhere to refresh the display.")
                    }
                    Section {
                        Toggle("Alert when time runs out", isOn: $wantsAlerts)
                            .onChange(of: wantsAlerts) { _, enabled in
                                if enabled { Task { await updateAlert() } }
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
                        Button("Refresh") { Task { await sync() } }
                        Button("Sign out", role: .destructive) {
                            store.disconnect()
                            if !store.signedIn {
                                wantsAlerts = false
                                alerts.cancel()
                                Task { await hide() }
                            }
                        }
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
                            }
                        }.disabled(store.working || email.isEmpty || password.isEmpty)
                    } footer: {
                        Text("Use your Focus Live Sync login. Add your Todoist API token to display Todoist tasks.")
                    }
                }
                if !store.message.isEmpty { Text(store.message) }
                if !error.isEmpty { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("Focus Live")
            .task(id: phase) {
                guard phase == .active else { return }
                while !Task.isCancelled {
                    await sync()
                    do { try await Task.sleep(for: .seconds(5)) } catch { return }
                }
            }
        }
    }

    func content(_ state: Snapshot) -> ActivityContent<Snapshot> {
        ActivityContent(state: state, staleDate: state.deadline)
    }

    func start(_ current: Snapshot) {
        guard LiveTimer.activities.isEmpty else { showing = true; return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            error = "Enable Live Activities for Focus Live in iPhone Settings."
            return
        }
        do {
            _ = try LiveTimer.request(attributes: FocusAttributes(), content: content(current), pushType: nil)
            showing = true
            error = ""
        } catch { self.error = error.localizedDescription }
    }

    func hide() async {
        for activity in LiveTimer.activities { await activity.end(nil, dismissalPolicy: .immediate) }
        showing = false
        error = ""
    }

    func updateAlert() async {
        guard wantsAlerts, store.signedIn else { return }
        if let current = store.snapshot(now: Date()) {
            await alerts.schedule(current.deadline)
        } else if store.message != FocusError.network.rawValue {
            alerts.cancel()
        }
    }

    func sync() async {
        await store.refresh()
        guard !Task.isCancelled else { return }
        guard !store.working, store.message != FocusError.network.rawValue else { return }
        await updateAlert()
        showing = !LiveTimer.activities.isEmpty
        guard showing else { return }
        guard store.signedIn, let state = store.row?.state, state.current != nil else {
            await hide()
            return
        }
        guard let current = store.snapshot(now: Date()) else { await hide(); return }
        for activity in LiveTimer.activities where activity.content.state != current {
            await activity.update(content(current))
        }
    }
}
