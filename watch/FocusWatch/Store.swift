import Foundation
#if canImport(Security)
import Security
import UserNotifications
import SwiftUI

enum Vault {
    private static var query: [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,
         kSecAttrService as String:Bundle.main.bundleIdentifier!,
         kSecAttrAccount as String:"focus-live"]
    }
    static func load() -> Login? {
        var q = query
        q[kSecReturnData as String] = true
        var output: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &output) == errSecSuccess, let data = output as? Data else { return nil }
        return try? JSONDecoder().decode(Login.self, from:data)
    }
    static func save(_ login: Login?) throws {
        guard let login else {
            let result = SecItemDelete(query as CFDictionary)
            guard result == errSecSuccess || result == errSecItemNotFound else { throw FocusError.storage }
            return
        }
        let data = try JSONEncoder().encode(login)
        var attrs = [kSecValueData as String:data as Any]
        let result = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
        if result == errSecItemNotFound {
            attrs[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            guard SecItemAdd(query.merging(attrs) { _,value in value } as CFDictionary,nil) == errSecSuccess
            else { throw FocusError.storage }
        } else if result != errSecSuccess { throw FocusError.storage }
    }
}
#endif

@MainActor
final class Store: ObservableObject {
    static let missingToken = "Add Todoist in Settings"
    private let service = Service()
    private var login = Vault.load()
    private var verified: String?
    private var taskInfo: TaskInfo?
    private var taskRead = Date.distantPast
    private var readTask: Task<Void, Never>?
    var fetching: Bool { readTask != nil }
    private(set) var synced = false
    private var expired = false
    @Published private(set) var row: Row?
    @Published private(set) var catalog: [Choice] = []
    @Published private(set) var account: String?
    @Published private(set) var title = ""
    @Published private(set) var message = ""
    @Published private(set) var working = false
    @Published private(set) var signedIn = false
    @Published private(set) var fresh = false
    var hasToken: Bool { login?.todoist != nil }
    var canAct: Bool {
        guard let state = row?.state, let id = state.current else { return false }
        return fresh && !working && !state.timer.rest && !state.locked(Date()) &&
            (id.hasPrefix("focus:") ? state.focusTitles?[id] != nil : taskInfo != nil)
    }

    init() { signedIn = login != nil }

    private func credentials() async throws -> Login {
        guard let saved = login else { throw FocusError.expired }
        if saved.expires_at > Date().timeIntervalSince1970 + 90 { return saved }
        var renewed = try await service.authenticate(refresh:saved.refresh_token)
        renewed.todoist = saved.todoist
        try Vault.save(renewed)
        login = renewed
        return renewed
    }

    private func failure(_ error: Error) {
        synced = false
        if fresh { fresh = false }
        let reason = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue
        if message != reason { message = reason }
    }

    func signIn(email: String, password: String, token: String) async {
        guard !working && !fetching else { return }
        working = true
        defer { working = false }
        do {
            var saved = try await service.authenticate(email:email,password:password)
            saved.todoist = token.isEmpty ? nil : token
            try Vault.save(saved)
            login = saved
            signedIn = true
            try await pull(saved)
            #if canImport(WatchConnectivity) && os(iOS)
            FocusBridge.shared.pushLogin()
            #endif
        } catch { failure(error) }
    }

    // Watch receives these credentials from the paired phone. Live Sync remains
    // the source of truth for the shared session row.
    func acceptLogin(_ saved: Login) async {
        if working { return }
        if let current = login,
           current.user.id == saved.user.id,
           current.access_token == saved.access_token,
           current.refresh_token == saved.refresh_token,
           current.todoist == saved.todoist { return }
        working = true
        defer { working = false }
        do {
            try Vault.save(saved)
            login = saved
            signedIn = true
            verified = nil
            synced = false
            try await pull(saved)
        } catch { failure(error) }
    }

    func exportLogin() -> Login? { login }

    // Verify before replacing a working token. A poll for the same revision
    // must still resolve the title immediately after connecting.
    func connectTodoist(_ token: String) async throws {
        guard signedIn, !working else { throw FocusError.pending }
        working = true
        defer { working = false }
        await readTask?.value
        var saved = try await credentials()
        let latest = try await service.load(saved)
        let account: String
        if let existing = latest?.state.account { account = existing }
        else { account = try await service.accountID(token: token) }
        try await service.checkAccount(account, token: token)
        self.account = account
        saved.todoist = token
        try Vault.save(saved)
        login = saved
        verified = account
        taskInfo = nil
        synced = false
        do { try await apply(latest, saved: saved) }
        catch { failure(error) }
        #if canImport(WatchConnectivity) && os(iOS)
        FocusBridge.shared.pushLogin()
        #endif
    }

    func disconnect() async {
        guard !working else { return }
        working = true
        defer { working = false }
        await readTask?.value
        do {
            try Vault.save(nil)
            login = nil
            synced = false
            verified = nil
            recentNames = [:]
            catalog = []
            account = nil
            row = nil
            taskInfo = nil
            title = ""
            message = ""
            fresh = false
            signedIn = false
            #if os(watchOS)
            FocusComplicationStore.clear()
            #endif
            #if canImport(WatchConnectivity) && os(iOS)
            FocusBridge.shared.clearWatchLogin()
            #endif
        } catch { failure(error) }
    }

    func restoreLogin() {
        if login == nil, let saved = Vault.load() {
            login = saved
            signedIn = true
        }
    }

    func refresh() async {
        // A read that started before this call can still hold the previous
        // revision. Wait for it, then read again so a pause is not hidden
        // until the next poll.
        while let existing = readTask {
            await existing.value
        }
        guard signedIn && !working else { return }
        let read = Task { @MainActor in
            defer { self.readTask = nil }
            do { try await self.pull(try await self.credentials()) }
            catch { self.failure(error) }
        }
        readTask = read
        await read.value
    }

    // The live notice can arrive while the previous revision is still the
    // latest row the read can see. Check again shortly, matching Mac and web.
    func heard() async {
        let seen = row?.revision
        await refresh()
        guard row?.revision == seen else { return }
        try? await Task.sleep(for: .milliseconds(400))
        await refresh()
    }

    func poll(afterRead: () async -> Void = {}) async {
        restoreLogin()
        var cadence = SyncCadence()
        var revision: Int?
        let notice = SessionNotice()
        let listening = Task { [weak self] in
            await notice.run {
                await self?.noticeLogin()
            } changed: {
                await self?.heard()
            }
        }
        defer {
            listening.cancel()
            notice.stop()
        }
        while !Task.isCancelled {
            var seconds = 5
            if signedIn {
                await refresh()
                guard !Task.isCancelled else { return }
                await afterRead()
                let now = Date()
                let running = (row?.state.timer.end ?? 0) > now.timeIntervalSince1970 * 1000
                seconds = cadence.delay(changed: revision != row?.revision,
                                        running: running || row?.state.locked(now) == true,
                                        failed: !synced,
                                        live: notice.live)
                revision = row?.revision
            }
            do { try await Task.sleep(for: .seconds(seconds)) } catch { return }
        }
    }

    private func noticeLogin() async -> Login? {
        guard signedIn else { return nil }
        return try? await credentials()
    }

    func alertPlan(enabled: Bool) -> AlertPlan {
        AlertPlan.decide(enabled: enabled && signedIn, synced: synced,
                         timer: row?.state.current == nil ? nil : row?.state.timer, now: Date())
    }

    private func pull(_ saved: Login) async throws {
        let newRow = try await service.load(saved)
        try await apply(newRow, saved: saved)
    }

    // Titles stay on this device. The synced row never carries Todoist text.
    private static let namesKey = "recentNames"
    private var recentNames = UserDefaults.standard.dictionary(forKey: namesKey) as? [String:String] ?? [:] {
        didSet {
            guard recentNames != oldValue else { return }
            UserDefaults.standard.set(recentNames, forKey: Self.namesKey)
        }
    }

    func receiptTitle(_ entry: Receipt) -> String {
        entry.focusTitle ?? recentNames[entry.id] ?? ("Todoist · " + String(entry.task.suffix(6)))
    }

    private func apply(_ newRow: Row?, saved: Login) async throws {
        let now = Date()
        let isExpired = newRow?.state.timer.end.map { $0 <= now.timeIntervalSince1970 * 1000 } ?? false
        let titleDue = taskInfo != nil && now.timeIntervalSince(taskRead) >= 60
        let titleMissing = taskInfo == nil || title.isEmpty
        let titleRetry = titleMissing && now.timeIntervalSince(taskRead) >= 15
        let claimChanged = (message == FocusError.pending.rawValue) != (newRow?.state.locked(now) == true)
        if synced, row?.revision == newRow?.revision, !claimChanged, expired == isExpired {
            guard titleDue || titleRetry, let id = newRow?.state.current, !id.hasPrefix("focus:"),
                  let token = saved.todoist else { return }
            do {
                let info = try await service.task(id, token: token)
                taskInfo = info
                taskRead = Date()
                if title != info.title { title = info.title }
                if message == FocusError.todoist.rawValue || message == FocusError.missing.rawValue { message = "" }
                #if os(watchOS)
                publishComplication()
                #endif
            } catch {
                taskRead = Date()
                if title.isEmpty { title = "Todoist task" }
            }
            return
        }
        expired = isExpired
        let receipts = newRow?.state.recent ?? []
        let retained = Set(receipts.map { $0.id })
        recentNames = recentNames.filter { retained.contains($0.key) }
        if let previous = row?.state, previous.account == newRow?.state.account, let info = taskInfo {
            let known = Set((previous.recent ?? []).map { $0.id })
            for entry in receipts where entry.task == previous.current && !known.contains(entry.id) {
                recentNames[entry.id] = info.title
            }
        }
        if row?.state.current != newRow?.state.current || row?.state.account != newRow?.state.account {
            taskInfo = nil
            taskRead = .distantPast
            if !title.isEmpty { title = "" }
        }
        // A confirmed empty session also cancels any alert left from a previous launch.
        synced = false
        row = newRow
        fresh = false
        guard let state = row?.state else {
            synced = true
            message = saved.todoist == nil ? "Connect Todoist to start a session on this phone." : "Start a session"
            #if os(watchOS)
            publishComplication()
            #endif
            return
        }
        account = state.account
        guard let id = state.current else {
            synced = true
            message = "Session complete"
            #if os(watchOS)
            publishComplication()
            #endif
            return
        }
        if id.hasPrefix("focus:") {
            guard let name = state.focusTitles?[id] else { throw FocusError.invalid }
            title = name
        } else {
            guard let token = saved.todoist else {
                synced = true
                title = "Todoist task"
                message = Self.missingToken
                #if os(watchOS)
                publishComplication()
                #endif
                return
            }
            do {
                if verified != state.account {
                    try await service.checkAccount(state.account,token:token)
                    verified = state.account
                }
                if taskInfo == nil || titleDue || title.isEmpty {
                    taskInfo = try await service.task(id,token:token)
                    taskRead = Date()
                }
                if let taskInfo, title != taskInfo.title { title = taskInfo.title }
            } catch {
                // The shared row is already applied. A Todoist miss must not
                // hide the timer or mark the whole session unsynced.
                taskRead = Date()
                if title.isEmpty { title = "Todoist task" }
                message = (error as? FocusError)?.rawValue ?? FocusError.todoist.rawValue
                synced = true
                fresh = true
                #if os(watchOS)
                publishComplication()
                #endif
                return
            }
        }
        message = state.locked(Date()) ? FocusError.pending.rawValue : ""
        synced = true
        fresh = true
        #if os(watchOS)
        publishComplication()
        #endif
    }

    #if os(watchOS)
    func publishComplication() {
        guard signedIn, let state = row?.state, let current = state.current else {
            FocusComplicationStore.clear()
            return
        }
        let now = Date()
        let clock = state.timer
        let reading = TimerReading(clock, at: now)
        let end = clock.end.map { Date(timeIntervalSince1970: $0 / 1000) }
        let duration = TimeInterval(max(clock.initial, 1))
        let remaining = TimeInterval(max(0, clock.seconds(at: now)))
        let running = (end ?? .distantPast) > now && clock.overtime == nil
        let name = clock.rest ? "Break" : (title.isEmpty ? title(for: current) : title)
        FocusComplicationStore.publish(FocusComplicationState(
            title: String(name.prefix(100)),
            nextTitle: state.next.map { String(title(for: $0).prefix(80)) },
            end: running ? end : nil,
            start: running ? end?.addingTimeInterval(-duration) : nil,
            duration: duration,
            remaining: remaining,
            paused: !running && clock.overtime == nil,
            idle: false,
            overtime: reading.overtime
        ))
    }
    #endif

    var canControl: Bool {
        guard let state = row?.state, state.current != nil, !state.timer.rest,
              state.watchCommand == nil, !state.locked(Date()) else { return false }
        return !working && (fresh || message == Self.missingToken)
    }

    func change(_ action: TimerAction, revision: Int) async {
        var expected = revision
        for attempt in 0..<4 {
            await readTask?.value
            guard !Task.isCancelled else { return }
            // A poll that starts after the wait used to drop the tap, so the
            // pause never reached the session until the person tapped again.
            if fetching || !canControl {
                try? await Task.sleep(for: .milliseconds(200))
                continue
            }
            guard let original = row else { return }
            if original.revision != expected {
                let stillWanted = action == .extend || original.state.timer.primaryAction == action
                guard stillWanted else { return }
                expected = original.revision
            }
            working = true
            do {
                let saved = try await credentials()
                let state = try original.state.changing(action, at: Date())
                let updated = try await service.replace(original, with: state, login: saved)
                try await apply(updated, saved: saved)
                working = false
                return
            } catch {
                working = false
                failure(error)
                guard attempt < 3 else { return }
                await refresh()
            }
        }
    }

    // Done leaves the next timer paused for the Watch. The phone calls this
    // when Auto-start is on, and retries if a refresh lands in between.
    func startIfReady() async {
        for _ in 0..<4 {
            await readTask?.value
            guard let current = row, current.state.current != nil, !current.state.timer.rest,
                  current.state.timer.end == nil, current.state.timer.overtime == nil else { return }
            await change(.start, revision: current.revision)
            if row?.state.timer.end != nil { return }
            try? await Task.sleep(for: .milliseconds(400))
            await refresh()
        }
    }

    func choices() async throws -> [Choice] {
        await readTask?.value
        guard !working, let account = row?.state.account ?? account, let token = login?.todoist else { throw FocusError.todoist }
        let choices = try await service.choices(account: account, token: token)
        catalog = choices
        return choices
    }

    func title(for id: String) -> String {
        if let name = row?.state.focusTitles?[id] { return name }
        return catalog.first { $0.id == id }?.title ?? (id.hasPrefix("focus:") ? "Focus task" : "Todoist · " + id.suffix(6))
    }

    func prepareSession() async throws {
        await readTask?.value
        guard !working, signedIn else { throw FocusError.expired }
        if row != nil { return }
        guard let token = login?.todoist else { throw FocusError.todoist }
        working = true
        defer { working = false }
        let saved = try await credentials()
        let account = try await service.accountID(token: token)
        self.account = account
        let created = try await service.create(Session.fresh(account: account), login: saved)
        try await apply(created, saved: saved)
    }

    func weeklyPlanner() async throws -> [Choice] {
        guard let account = row?.state.account ?? account, let token = login?.todoist else { throw FocusError.todoist }
        return try await service.weeklyPlanner(account: account, token: token)
    }

    func revise(_ revision: Int, _ body: (inout Session) throws -> Void) async throws {
        await readTask?.value
        guard !working, !fetching, synced, let original = row, original.revision == revision
        else { throw FocusError.changed }
        working = true
        defer { working = false }
        var state = original.state
        try body(&state)
        let saved = try await credentials()
        let updated = try await service.replace(original, with: state, login: saved)
        try await apply(updated, saved: saved)
    }

    func comment(task: String, content: String) async {
        guard let token = login?.todoist else { return }
        try? await service.comment(task: task, content: content, token: token)
    }

    func edit(revision: Int, ids: [String], names: [String:String], durations: [String:Int]) async throws {
        await readTask?.value
        guard !working, !fetching, synced, let original = row, original.revision == revision
        else { throw FocusError.changed }
        working = true
        defer { working = false }
        var state = original.state
        try state.editQueue(ids, names: names, durations: durations)
        let saved = try await credentials()
        let updated = try await service.replace(original, with: state, login: saved)
        do { try await apply(updated, saved: saved) }
        catch { failure(error) }
    }

    func advance(done: Bool, revision: Int) async {
        let actedAt = Date()
        await readTask?.value
        guard !Task.isCancelled, !fetching, canAct, let original = row, original.revision == revision,
              let id = original.state.current else { return }
        working = true
        defer { working = false }
        do {
            let saved = try await credentials()
            var seconds = original.state.next.map(original.state.duration) ?? 600
            if let next = original.state.next, original.state.estimates?[next] == nil, !next.hasPrefix("focus:"),
               let token = saved.todoist, verified == original.state.account {
                seconds = (try? await service.task(next,token:token))?.seconds ?? 600
            }
            var base = original
            if done && !id.hasPrefix("focus:") {
                guard let token = saved.todoist, let taskInfo else { throw FocusError.todoist }
                // Keep the same Todoist idempotency ID if a response is lost.
                var claim = original.state
                let uuid = claim.watchCommand ?? UUID().uuidString
                claim.watchCommand = uuid
                claim.claimUntil = Date().timeIntervalSince1970 * 1000 + 90000
                base = try await service.replace(original,with:claim,login:saved)
                try await service.close(taskInfo,token:token,uuid:uuid)
            }
            let updated = try base.state.advancing(done:done,at:actedAt,nextSeconds:seconds)
            let confirmed = try await service.replace(base,with:updated,login:saved)
            try await apply(confirmed, saved: saved)
        } catch { failure(error) }
    }
}

#if canImport(Security)
@MainActor
final class TimerAlerts: ObservableObject {
    private let center = UNUserNotificationCenter.current()
    private let identifier: String
    private var desired: AlertPlan = .keep
    private var draining = false
    private var retryAfter = Date.distantPast
    @Published private(set) var scheduled: Date?
    @Published private(set) var warningScheduled: Date?
    @Published private(set) var message = ""

    init(identifier: String) { self.identifier = identifier }

    private var identifiers: [String] {
        [identifier, identifier + ".warning", identifier + ".deadline"]
    }

    // Serialize notification writes. If a pause or extension arrives while
    // authorization or add() is suspended, reconcile again before returning.
    func apply(_ plan: AlertPlan) async {
        guard plan != .keep else { return }
        if plan == desired, message.isEmpty || Date() < retryAfter { return }
        desired = plan
        guard !draining else { return }
        draining = true
        defer { draining = false }
        while true {
            let target = desired
            center.removePendingNotificationRequests(withIdentifiers: identifiers)
            scheduled = nil
            warningScheduled = nil
            message = ""
            guard case let .schedule(deadline, warning) = target else { return }
            do {
                // Ask only when a timer actually needs an alert, not at launch.
                let allowed = try await center.requestAuthorization(options: [.alert, .sound])
                guard target == desired else { continue }
                guard allowed else {
                    retryAfter = Date().addingTimeInterval(60)
                    message = "Allow notifications in Settings."
                    return
                }
                if let warning {
                    try await schedule(id: identifier + ".warning", at: warning,
                                       title: "Five minutes left",
                                       body: "Your Focus timer has five minutes left.")
                }
                try await schedule(id: identifier + ".deadline", at: deadline,
                                   title: "Time’s up",
                                   body: "Your Focus timer has ended.")
                guard target == desired else { continue }
                scheduled = deadline
                warningScheduled = warning
            } catch {
                guard target == desired else { continue }
                retryAfter = Date().addingTimeInterval(15)
                message = "Couldn’t schedule an alert. Try again."
            }
            return
        }
    }

    private func schedule(id: String, at date: Date, title: String, body: String) async throws {
        let remaining = date.timeIntervalSinceNow
        guard remaining > 0 else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, remaining), repeats: false)
        try await center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}

@MainActor
enum FocusAlertCenter {
    static let watch = TimerAlerts(identifier: "focus-watch-deadline")
}
#endif

#if canImport(SwiftUI)
struct TodoistConnection: View {
    @ObservedObject var store: Store
    let connected: () -> Void
    @State private var token = ""
    @State private var error = ""
    @State private var checking = false
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("Show task names").font(.system(.headline, design: .serif))
                Text("Use the API token from Todoist → Settings → Integrations → Developer. It stays in Keychain on this device.")
                    .font(.footnote).foregroundStyle(.secondary)
                SecureField("Todoist API token", text: $token)
                    #if os(iOS)
                    .textFieldStyle(.roundedBorder).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .focused($focused)
                    .submitLabel(.done)
                    .onSubmit { focused = false; connect() }
                    #endif
                if !error.isEmpty { Text(error).font(.footnote).foregroundStyle(.orange) }
                Button {
                    focused = false
                    connect()
                } label: {
                    Text(checking ? "Checking…" : "Connect").frame(maxWidth: .infinity)
                }.buttonStyle(.borderedProminent)
                    .disabled(checking || store.working || token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }.padding(.horizontal, 4)
        }
        .navigationTitle("Todoist")
        #if os(iOS)
        .focusKeyboardDismiss()
        #endif
    }

    private func connect() {
        checking = true
        error = ""
        Task {
            defer { checking = false }
            do {
                try await store.connectTodoist(token.trimmingCharacters(in: .whitespacesAndNewlines))
                token = ""
                connected()
            } catch {
                self.error = (error as? FocusError) == .todoist
                    ? "Check the token and use the same Todoist account as Focus."
                    : (error as? FocusError)?.rawValue ?? FocusError.network.rawValue
            }
        }
    }
}
#endif
