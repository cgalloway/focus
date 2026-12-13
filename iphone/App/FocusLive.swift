import ActivityKit
import SwiftUI

@main
struct FocusLiveApp: App {
    var body: some Scene { WindowGroup { Companion() } }
}

typealias Snapshot = FocusAttributes.ContentState
typealias LiveTimer = Activity<FocusAttributes>

extension Store {
    func snapshot(now: Date) -> Snapshot? {
        guard fresh, let state = row?.state, state.current != nil,
              let ms = state.timer.end, state.timer.overtime == nil else { return nil }
        let deadline = Date(timeIntervalSince1970: ms / 1000)
        guard deadline > now else { return nil }
        return Snapshot(title: state.timer.rest ? "Break" : String(title.prefix(120)), deadline: deadline)
    }
}

@MainActor
struct Companion: View {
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
                        Button("Refresh") { Task { await sync() } }
                        Button("Sign out", role: .destructive) {
                            store.disconnect()
                            if !store.signedIn { Task { await hide() } }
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

    func sync() async {
        await store.refresh()
        guard !Task.isCancelled else { return }
        showing = !LiveTimer.activities.isEmpty
        guard showing else { return }
        guard store.signedIn, let state = store.row?.state, state.current != nil else {
            await hide()
            return
        }
        if !store.fresh && store.message == FocusError.network.rawValue { return }
        guard let current = store.snapshot(now: Date()) else { await hide(); return }
        for activity in LiveTimer.activities where activity.content.state != current {
            await activity.update(content(current))
        }
    }
}
