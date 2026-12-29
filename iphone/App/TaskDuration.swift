import SwiftUI

struct DurationTarget: Identifiable {
    let id: String
}

enum TaskDuration {
    static let defaultMinutes = 10
    static let defaultSeconds = defaultMinutes * 60

    /// Explicit Focus/Todoist plan when set; otherwise the shared 10-minute default.
    static func seconds(for id: String, in state: Session) -> Int? {
        state.plans?[id] ?? state.estimates?[id]
    }

    static func label(for id: String, in state: Session, overrides: [String: Int] = [:]) -> String {
        if let override = overrides[id] {
            return override > 0 ? "\(override / 60)m" : "Default · \(defaultMinutes)m"
        }
        if let seconds = seconds(for: id, in: state) {
            return "\(max(1, seconds / 60))m"
        }
        return "Default · \(defaultMinutes)m"
    }

    /// Map for `store.edit` durations: keep existing plans, fill Todoist gaps, apply overrides (0 clears).
    static func map(ids: [String], state: Session, catalog: [Choice], overrides: [String: Int] = [:]) -> [String: Int] {
        let catalogSeconds = Dictionary(uniqueKeysWithValues: catalog.compactMap { item in
            item.seconds.map { (item.id, $0) }
        })
        var durations: [String: Int] = [:]
        for id in ids {
            if let override = overrides[id] {
                durations[id] = override
            } else if let planned = state.plans?[id] ?? state.estimates?[id] {
                durations[id] = planned
            } else if let seconds = catalogSeconds[id] {
                durations[id] = seconds
            }
        }
        return durations
    }
}

struct TaskDurationEditor: View {
    let title: String
    let initialSeconds: Int?
    let onSave: (Int) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var useCustom: Bool
    @State private var minutes: Int

    init(title: String, initialSeconds: Int?, onSave: @escaping (Int) -> Void) {
        self.title = title
        self.initialSeconds = initialSeconds
        self.onSave = onSave
        let custom = initialSeconds.map { $0 > 0 } ?? false
        _useCustom = State(initialValue: custom)
        _minutes = State(initialValue: max(1, min(999, (initialSeconds ?? TaskDuration.defaultSeconds) / 60)))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("Custom duration", isOn: $useCustom)
                    if useCustom {
                        Stepper("\(minutes) min", value: $minutes, in: 1...999)
                    } else {
                        Text("Uses the shared \(TaskDuration.defaultMinutes)-minute default until you set one.")
                            .foregroundStyle(.secondary)
                    }
                } footer: {
                    Text("Saved to Live Sync for this task, same as setting duration on Mac.")
                }
            }
            .navigationTitle("Duration")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        onSave(useCustom ? minutes * 60 : 0)
                        dismiss()
                    }
                }
            }
            .safeAreaInset(edge: .top) {
                Text(title)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal)
                    .padding(.top, 8)
                    .privacySensitive()
            }
        }
        .presentationDetents([.medium])
    }
}
