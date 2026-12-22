import SwiftUI

struct QueueEditor: View {
    @ObservedObject var store: Store
    let onSave: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var draft: QueueDraft
    @State private var names: [String:String] = [:]
    @State private var catalog: [Choice] = []
    @State private var filter = Choice.Filter.current
    @State private var query = ""
    @State private var name = ""
    @State private var issue = ""
    @State private var loading = false
    @State private var saving = false

    init(store: Store, row: Row, onSave: @escaping () -> Void) {
        self.store = store
        self.onSave = onSave
        _draft = State(initialValue: QueueDraft(row.state.ids))
    }

    var body: some View {
        let titles = Dictionary(catalog.map { ($0.id,$0.title) }, uniquingKeysWith: { a,_ in a })
        let selected = Set(draft.order)
        let session = store.row?.state
        let today = Date()
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: today) ?? today
        let day = Choice.day(today), next = Choice.day(tomorrow)
        let matches = catalog.filter { $0.matches(filter, today: day, tomorrow: next, search: query) }
        NavigationStack {
            List {
                if draft.conflict != nil {
                    Section {
                        Text("Another device also changed the order.").foregroundStyle(.orange)
                        Button("Keep my order") { draft.resolve(keepingMine: true) }
                        Button("Use the other order") { draft.resolve(keepingMine: false) }
                    } footer: {
                        Text("Using the other order discards your unsaved edits.")
                    }
                } else if session?.editable == false {
                    Text("You can save when the break or task update on another device ends.").foregroundStyle(.orange)
                }
                if !issue.isEmpty { Text(issue).foregroundStyle(.orange) }
                Section {
                    ForEach(draft.order, id: \.self) { id in
                        HStack {
                            if id == session?.current { Image(systemName: "timer") }
                            Text(names[id] ?? session?.focusTitles?[id] ?? titles[id] ?? "Todoist · \(id.suffix(6))").privacySensitive()
                        }
                    }.onDelete { draft.order.remove(atOffsets: $0) }
                        .onMove { draft.order.move(fromOffsets: $0, toOffset: $1) }
                } header: {
                    Text("In this session · \(draft.order.count)")
                } footer: {
                    Text("Swipe to remove or use Edit to reorder. Removing a task keeps it in Todoist.")
                }
                Section("Focus only") {
                    HStack {
                        TextField("New task", text: $name)
                        Button("Add") {
                            let id = "focus:" + UUID().uuidString
                            names[id] = name.trimmingCharacters(in: .whitespacesAndNewlines)
                            draft.order.append(id)
                            name = ""
                        }.buttonStyle(.borderless)
                            .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || name.count > 300)
                    }
                }
                Section("Todoist") {
                    if store.hasToken {
                        Picker("Show", selection: $filter) {
                            ForEach(Choice.Filter.allCases, id: \.self) { Text($0.rawValue).tag($0) }
                        }
                        TextField("Search tasks, projects or labels", text: $query)
                        if loading { ProgressView() }
                        else if matches.isEmpty { Text("No matching tasks").foregroundStyle(.secondary) }
                        ForEach(matches) { choice in
                            Button {
                                if selected.contains(choice.id) { draft.order.removeAll { $0 == choice.id } }
                                else { draft.order.append(choice.id) }
                            } label: {
                                HStack {
                                    VStack(alignment: .leading) {
                                        Text(choice.title).foregroundStyle(.primary).privacySensitive()
                                        Text([choice.project,choice.due].filter { !$0.isEmpty }.joined(separator: " · "))
                                            .font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Image(systemName: selected.contains(choice.id) ? "checkmark.circle.fill" : "plus.circle")
                                }
                            }.accessibilityValue(selected.contains(choice.id) ? "In session" : "Add")
                        }
                    } else {
                        Text("Connect Todoist in Settings to browse your tasks.")
                    }
                }
            }
            .navigationTitle("Tasks").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItemGroup(placement: .primaryAction) {
                    EditButton()
                    Button("Save") { Task { await save() } }
                        .disabled(!draft.changed || draft.conflict != nil || session?.editable != true || saving)
                }
            }
            .disabled(saving)
            .interactiveDismissDisabled(saving)
            .onChange(of: store.row?.revision) { _, _ in rebase() }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private func load() async {
        guard store.hasToken, !loading else { return }
        loading = true
        defer { loading = false }
        do { catalog = try await store.choices(); issue = "" }
        catch { issue = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue }
    }

    private func rebase() {
        if let ids = store.row?.state.ids { draft.rebase(onto: ids) }
    }

    private func save() async {
        saving = true
        issue = ""
        defer { saving = false }
        var durations: [String:Int] = [:]
        for item in catalog { if let seconds = item.seconds { durations[item.id] = seconds } }
        // A change elsewhere can land between the last read and this write.
        // Merge it and try again before asking the user to.
        for _ in 1...3 {
            rebase()
            guard let row = store.row, row.state.editable, draft.conflict == nil else { return }
            guard draft.changed else { return dismiss() }
            do {
                try await store.edit(revision: row.revision, ids: draft.order, names: names, durations: durations)
                onSave()
                return dismiss()
            } catch {
                issue = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue
                await store.refresh()
                guard error as? FocusError == .changed, store.synced else {
                    if !store.synced, !store.message.isEmpty { issue = store.message }
                    return
                }
            }
        }
    }
}
