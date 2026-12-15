import Foundation
#if canImport(Security)
import Security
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
    @Published private(set) var fetching = false
    @Published private(set) var row: Row?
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
        fresh = false
        message = (error as? FocusError)?.rawValue ?? FocusError.network.rawValue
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
        } catch { failure(error) }
    }

    func disconnect() {
        guard !fetching && !working else { return }
        do {
            try Vault.save(nil)
            login = nil
            verified = nil
            row = nil
            taskInfo = nil
            title = ""
            message = ""
            fresh = false
            signedIn = false
        } catch { failure(error) }
    }

    func refresh() async {
        if login == nil { login = Vault.load(); signedIn = login != nil }
        guard signedIn && !working && !fetching else { return }
        fetching = true
        defer { fetching = false }
        do { try await pull(try await credentials()) }
        catch { failure(error) }
    }

    private func pull(_ saved: Login) async throws {
        let newRow = try await service.load(saved)
        let previous = row?.state.current
        row = newRow
        fresh = false
        if previous != row?.state.current || verified != row?.state.account {
            taskInfo = nil
            title = ""
        }
        guard let state = row?.state else { message = "Turn on Live Sync in Focus."; return }
        guard let id = state.current else { message = "Session complete"; return }
        if id.hasPrefix("focus:") {
            guard let name = state.focusTitles?[id] else { throw FocusError.invalid }
            title = name
        } else {
            guard let token = saved.todoist else { title = "Todoist task"; message = Self.missingToken; return }
            if verified != state.account {
                try await service.checkAccount(state.account,token:token)
                verified = state.account
            }
            if taskInfo == nil || Date().timeIntervalSince(taskRead) > 60 {
                taskInfo = try await service.task(id,token:token)
                taskRead = Date()
            }
            title = taskInfo?.title ?? ""
        }
        message = state.locked(Date()) ? FocusError.pending.rawValue : ""
        fresh = true
    }

    var canControl: Bool {
        guard let state = row?.state, state.current != nil, !state.timer.rest,
              state.watchCommand == nil, !state.locked(Date()) else { return false }
        return !working && !fetching && (fresh || message == Self.missingToken)
    }

    func change(_ action: TimerAction, revision: Int) async {
        guard canControl, let original = row, original.revision == revision else { return }
        working = true
        defer { working = false }
        do {
            let saved = try await credentials()
            let state = try original.state.changing(action, at: Date())
            row = try await service.replace(original, with: state, login: saved)
        } catch { failure(error) }
    }

    func advance(done: Bool, revision: Int) async {
        guard canAct, let original = row, original.revision == revision,
              let id = original.state.current else { return }
        working = true
        defer { working = false }
        // Wait for a foreground read already in progress. Never act on its
        // replacement selection, even if the user tapped just before it landed.
        while fetching { try? await Task.sleep(nanoseconds: 50_000_000) }
        guard fresh, row?.revision == revision else { return }
        do {
            let saved = try await credentials()
            var seconds = 600
            if let next = original.state.next, !next.hasPrefix("focus:"),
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
            let updated = try base.state.advancing(done:done,at:Date(),nextSeconds:seconds)
            _ = try await service.replace(base,with:updated,login:saved)
            taskInfo = nil
            row = nil
            title = ""
            try await pull(saved)
        } catch { failure(error) }
    }
}
