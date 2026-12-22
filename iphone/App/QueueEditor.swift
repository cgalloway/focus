import SwiftUI

struct QueueEditor: View {
    @ObservedObject var store: Store
    let original: Row
    let onSave: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var order: [String]
    @State private var names: [String:String]
    @State private var catalog: [Choice] = []
    @State private var filter = Choice.Filter.current
    @State private var query = ""
    @State private var name = ""
    @State private var issue = ""
    @State private var loading = false
    @State private var saving = false

    init(store: Store, row: Row, onSave: @escaping () -> Void) {
        self.store = store
        self.original = row
        self.onSave = onSave
        _order = State(initialValue: row.state.ids)
        _names = State(initialValue: row.state.focusTitles ?? [:])
    }

    var body: some View {
        let titles = Dictionary(catalog.map { ($0.id,$0.title) }, uniquingKeysWith: { a,_ in a })
        let selected = Set(order)
        let today = Date()
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: today) ?? today
        let day = Choice.day(today), next = Choice.day(tomorrow)
        let matches = catalog.filter { $0.matches(filter, today: day, tomorrow: next, search: query) }
        NavigationStack {
            List {
                if original.revision != store.row?.revision {
                    Text("Session changed. Close and reopen Tasks to edit the latest queue.").foregroundStyle(.orange)
                }
                if !issue.isEmpty { Text(issue).foregroundStyle(.orange) }
                Section {
                    ForEach(order, id: \.self) { id in
                        HStack {
                            if id == original.state.current { Image(systemName: "timer") }
                            Text(names[id] ?? titles[id] ?? "Todoist · \(id.suffix(6))").privacySensitive()
                        }
                    }.onDelete { order.remove(atOffsets: $0) }
                        .onMove { order.move(fromOffsets: $0, toOffset: $1) }
                } header: {
                    Text("In this session · \(order.count)")
                } footer: {
                    Text("Swipe to remove or use Edit to reorder. Removing a task keeps it in Todoist.")
                }
                Section("Focus only") {
                    HStack {
                        TextField("New task", text: $name)
                        Button("Add") {
                            let id = "focus:" + UUID().uuidString
                            names[id] = name.trimmingCharacters(in: .whitespacesAndNewlines)
                            order.append(id)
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
                                if selected.contains(choice.id) { order.removeAll { $0 == choice.id } }
                                else { order.append(choice.id) }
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
                        .disabled(order == original.state.ids || store.row?.revision != original.revision || saving)
                }
            }
            .disabled(saving)
            .interactiveDismissDisabled(saving)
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

    private func save() async {
        saving = true
        defer { saving = false }
        var durations: [String:Int] = [:]
        for item in catalog { durations[item.id] = item.seconds }
        do {
            try await store.edit(revision: original.revision, ids: order, names: names, durations: durations)
            onSave()
            dismiss()
        } catch {
            issue = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue
            await store.refresh()
        }
    }
}
