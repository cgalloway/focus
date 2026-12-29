import SwiftUI

struct TasksScreen: View {
    @ObservedObject private var store = LiveController.shared.store
    @State private var catalog: [Choice] = []
    @State private var filter = Choice.Filter.current
    @State private var query = ""
    @State private var focusTitle = ""
    @State private var issue = ""
    @State private var loading = false

    var body: some View {
        NavigationStack {
            List {
                if let row = store.row {
                    Section("Session") {
                        ForEach(Array(row.state.ids.enumerated()), id: \.element) { index, id in
                            Button {
                                Task { try? await store.revise(row.revision) { try $0.select(index, at: Date()) } }
                            } label: {
                                HStack {
                                    if index == row.state.index { Image(systemName: "timer") }
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(store.title(for: id)).foregroundStyle(.primary).privacySensitive()
                                        if index != row.state.index, let parked = row.state.parked[id], parked.left > 0 {
                                            Text("Parked · \(parked.left / 60)m left").font(.caption).foregroundStyle(.secondary)
                                        }
                                    }
                                    Spacer()
                                }
                            }
                            .buttonStyle(.plain)
                        }
                        .onDelete { offsets in
                            let ids = row.state.ids.enumerated().compactMap { offsets.contains($0.offset) ? nil : $0.element }
                            Task { try? await save(ids, row: row) }
                        }
                        .onMove { source, destination in
                            var ids = row.state.ids
                            ids.move(fromOffsets: source, toOffset: destination)
                            Task { try? await save(ids, row: row) }
                        }
                    }
                }
                Section("Focus only") {
                    HStack {
                        TextField("New task", text: $focusTitle)
                        Button("Add") { addFocus() }.disabled(focusTitle.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                Section("Todoist") {
                    Picker("Show", selection: $filter) {
                        ForEach(Choice.Filter.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                    }
                    TextField("Search tasks, projects or labels", text: $query)
                    Button("Add today’s tasks") { addToday() }
                    Button("Add Weekly Planner") { addPlanner() }
                    if loading { ProgressView() }
                    ForEach(matches) { choice in
                        Button { toggle(choice) } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(choice.title).foregroundStyle(.primary).privacySensitive()
                                    Text([choice.project, choice.due].filter { !$0.isEmpty }.joined(separator: " · "))
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: store.row?.state.ids.contains(choice.id) == true ? "checkmark.circle.fill" : "plus.circle")
                            }
                        }
                        .buttonStyle(.plain)
                    }
                }
                if !issue.isEmpty { Text(issue).foregroundStyle(.orange) }
            }
            .navigationTitle("Tasks")
            .toolbar { EditButton() }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private var matches: [Choice] {
        let today = Choice.day(Date(), calendar: .current)
        let tomorrowDate = Calendar.current.date(byAdding: .day, value: 1, to: Date()) ?? Date()
        let tomorrow = Choice.day(tomorrowDate, calendar: .current)
        return catalog.filter { $0.matches(filter, today: today, tomorrow: tomorrow, search: query) }
    }

    private func load() async {
        guard store.hasToken else { return }
        loading = true
        defer { loading = false }
        do {
            if store.row == nil { try await store.prepareSession() }
            catalog = try await store.choices()
            issue = ""
        } catch { issue = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue }
    }

    private func save(_ ids: [String], row: Row) async throws {
        let names = Dictionary(uniqueKeysWithValues: ids.compactMap { id in
            store.row?.state.focusTitles?[id].map { (id, $0) }
        })
        var durations: [String: Int] = [:]
        for item in catalog { if let seconds = item.seconds { durations[item.id] = seconds } }
        try await store.edit(revision: row.revision, ids: ids, names: names, durations: durations)
    }

    private func addFocus() {
        guard let row = store.row else { return }
        let id = "focus:" + UUID().uuidString
        let title = focusTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        var ids = row.state.ids
        ids.append(id)
        Task {
            try? await store.edit(revision: row.revision, ids: ids, names: [id: title], durations: [:])
            focusTitle = ""
        }
    }

    private func toggle(_ choice: Choice) {
        guard let row = store.row else { return }
        var ids = row.state.ids
        if ids.contains(choice.id) { ids.removeAll { $0 == choice.id } } else { ids.append(choice.id) }
        Task {
            do { try await save(ids, row: row); issue = "" }
            catch { issue = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue }
        }
    }

    private func addToday() {
        guard let row = store.row else { return }
        let today = Choice.day(Date(), calendar: .current)
        let tomorrowDate = Calendar.current.date(byAdding: .day, value: 1, to: Date()) ?? Date()
        let tomorrow = Choice.day(tomorrowDate, calendar: .current)
        var ids = row.state.ids
        for choice in catalog where choice.matches(.current, today: today, tomorrow: tomorrow, search: "") && !ids.contains(choice.id) {
            ids.append(choice.id)
        }
        Task {
            do { try await save(ids, row: row); issue = "" }
            catch { issue = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue }
        }
    }

    private func addPlanner() {
        guard let row = store.row else { return }
        Task {
            do {
                let planned = try await store.weeklyPlanner()
                var ids = row.state.ids
                for choice in planned where !ids.contains(choice.id) { ids.append(choice.id) }
                try await save(ids, row: row)
                issue = ""
            } catch { issue = "Weekly Planner filter was not found." }
        }
    }
}

struct HistoryScreen: View {
    @ObservedObject private var history = HistoryStore.shared

    var body: some View {
        NavigationStack {
            List {
                Section("Reports") {
                    LabeledContent("Today", value: "\(history.todayMinutes)m")
                    LabeledContent("Last 7 days", value: "\(history.weekMinutes)m")
                    LabeledContent("Completed", value: "\(history.records.count)")
                }
                Section("Completed work") {
                    ForEach(history.records) { record in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(record.content).privacySensitive()
                            Text(summary(record)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle("History")
        }
    }

    private func summary(_ record: HistoryRecord) -> String {
        let planned = record.plannedMinutes.map { " · planned \($0)m" } ?? ""
        let when = Timestamp.date(record.completedAt).map {
            $0.formatted(date: .abbreviated, time: .shortened)
        } ?? record.completedAt
        return "\(record.actualMinutes)m actual\(planned) · \(when)"
    }
}

struct SettingsScreen: View {
    @ObservedObject private var store = LiveController.shared.store
    @ObservedObject private var live = LiveController.shared
    @ObservedObject private var alerts = LiveController.shared.alerts
    #if canImport(WatchConnectivity)
    @ObservedObject private var bridge = FocusBridge.shared
    #endif
    @AppStorage("timerAlerts") private var wantsAlerts = false
    @AppStorage("automaticIsland") private var automatic = false
    @AppStorage("pomodoro") private var pomodoro = false
    @AppStorage("autoStart") private var autoStart = true
    @AppStorage("focusSound") private var sound = true
    @AppStorage("focusHaptics") private var haptics = true
    @AppStorage("shortBreak") private var shortBreak = 5
    @AppStorage("longBreak") private var longBreak = 15
    @AppStorage("appearance") private var appearance = "system"
    @State private var linking = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Live Sync", value: store.synced ? "Live" : (store.message.isEmpty ? "Checking" : store.message))
                    LabeledContent("Todoist", value: store.hasToken ? "Connected" : "Not connected")
                    #if canImport(WatchConnectivity)
                    LabeledContent("Apple Watch", value: bridge.watchLabel)
                    if !bridge.status.isEmpty {
                        Text(bridge.status).font(.footnote).foregroundStyle(.secondary)
                    }
                    Button("Send sign-in to Watch") { bridge.pushLogin() }
                        .disabled(!store.signedIn || !bridge.watchAppInstalled)
                    #endif
                    Button(store.hasToken ? "Update Todoist token" : "Connect Todoist") { linking = true }
                    Button("Sign out", role: .destructive) {
                        Task {
                            await store.disconnect()
                            wantsAlerts = false
                            automatic = false
                            await alerts.apply(.cancel)
                            await live.hide()
                        }
                    }
                } header: {
                    Text("Account")
                } footer: {
                    Text("Mac and Watch timer changes reach this phone while Focus is open. After you leave Focus, iOS may refresh Live Sync for a short time, then only when it grants a background refresh or you reopen the app. Instant Lock Screen updates from another device need Apple push, which this Personal Team build does not use.")
                }
                Section("Timer") {
                    Toggle("Pomodoro breaks", isOn: $pomodoro)
                    Stepper("Short break \(shortBreak) min", value: $shortBreak, in: 1...30)
                    Stepper("Long break \(longBreak) min", value: $longBreak, in: 1...60)
                    Toggle("Auto-start next task", isOn: $autoStart)
                    Toggle("Sound", isOn: $sound)
                    Toggle("Haptics", isOn: $haptics)
                }
                Section("Lock Screen") {
                    Toggle("Show automatically while open", isOn: $automatic)
                    Toggle("Alert when time runs out", isOn: $wantsAlerts)
                        .onChange(of: wantsAlerts) { _, _ in Task { await live.updateAlert() } }
                    if let date = alerts.scheduled { Text("Alert scheduled for \(date, style: .time)") }
                }
                Section("Appearance") {
                    Picker("Appearance", selection: $appearance) {
                        Text("System").tag("system")
                        Text("Light").tag("light")
                        Text("Dark").tag("dark")
                    }
                }
                Section("About") {
                    LabeledContent("Version", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "4.0")
                    Text("Shortcuts can show the Focus timer. Live Activities stay on this phone and do not need a paid Apple account.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Settings")
            .sheet(isPresented: $linking) {
                NavigationStack { TodoistConnection(store: store) { linking = false; Task { try? await store.prepareSession() } } }
            }
        }
    }
}
