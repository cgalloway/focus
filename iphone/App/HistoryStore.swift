import Foundation

struct HistoryRecord: Codable, Identifiable, Equatable {
    var id: String
    var content: String
    var project: String
    var plannedMinutes: Int?
    var actualMinutes: Int
    var completedAt: String
    var sittings: Int
    var key: String { id + "|" + completedAt }
}

@MainActor
final class HistoryStore: ObservableObject {
    static let shared = HistoryStore()
    @Published private(set) var records: [HistoryRecord] = []
    private let url: URL

    private init() {
        let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        url = folder.appendingPathComponent("focus-history.json")
        if let data = try? Data(contentsOf: url),
           let saved = try? JSONDecoder().decode([HistoryRecord].self, from: data) {
            records = saved
        }
    }

    func contains(id: String, completedAt: String) -> Bool {
        records.contains { $0.id == id && $0.completedAt == completedAt }
    }

    func add(_ record: HistoryRecord) {
        guard !contains(id: record.id, completedAt: record.completedAt) else { return }
        records.append(record)
        records.sort { $0.completedAt > $1.completedAt }
        save()
    }

    func importReceipts(_ receipts: [Receipt], title: (Receipt) -> String) {
        for receipt in receipts where !contains(id: receipt.task, completedAt: receipt.completedAt) {
            let planned = receipt.planned.map { max(0, Int((Double($0) / 60).rounded())) }
            add(HistoryRecord(id: receipt.task, content: title(receipt), project: "",
                              plannedMinutes: planned,
                              actualMinutes: max(0, Int((Double(receipt.actual) / 60).rounded())),
                              completedAt: receipt.completedAt, sittings: max(1, receipt.sittings)))
        }
    }

    func clear() {
        records = []
        save()
    }

    var todayMinutes: Int { minutes(on: Date()) }
    var weekMinutes: Int {
        (0..<7).reduce(0) { sum, offset in
            let day = Calendar.current.date(byAdding: .day, value: -offset, to: Date()) ?? Date()
            return sum + minutes(on: day)
        }
    }

    private func minutes(on day: Date) -> Int {
        let key = Choice.day(day, calendar: .current)
        return records.filter { record in
            guard let date = Timestamp.date(record.completedAt) else { return false }
            return Choice.day(date, calendar: .current) == key
        }.reduce(0) { $0 + $1.actualMinutes }
    }

    private func save() {
        guard let data = try? JSONEncoder().encode(records) else { return }
        try? data.write(to: url, options: .atomic)
    }
}
