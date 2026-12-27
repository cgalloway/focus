import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

struct Login: Codable {
    struct User: Codable { let id: UUID }
    let user: User
    let access_token: String
    let refresh_token: String
    let expires_at: Double
    var todoist: String?
}

struct TaskInfo {
    let id: String
    let title: String
    let seconds: Int
}

// Test launches set FOCUS_MOCK_BASE. Production builds leave it unset and keep
// the existing hosts. A mock base never falls back to those hosts.
enum Endpoints {
    static var mockBase: String? {
        let value = ProcessInfo.processInfo.environment["FOCUS_MOCK_BASE"]?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return value.isEmpty ? nil : value.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    }
    static var testing: Bool { mockBase != nil }
    static var supabase: String { mockBase ?? "https://mjavqbfzscoaettdeoei.supabase.co" }
    static var todoist: String { mockBase.map { $0 + "/todoist" } ?? "https://api.todoist.com" }
    static let publishableKey = "sb_publishable_RD09pcZOYeTn1CSWk8IrlQ_pSxKqj6f"
    // Same Realtime publication the Mac and web apps already use. A mock base
    // stays on the mock socket and never falls back to the production host.
    static var realtime: String {
        let base = supabase
        if base.hasPrefix("https://") { return "wss://" + base.dropFirst(8) + "/realtime/v1/websocket" }
        if base.hasPrefix("http://") { return "ws://" + base.dropFirst(7) + "/realtime/v1/websocket" }
        return base + "/realtime/v1/websocket"
    }
}

struct Service {
    private let project = Endpoints.supabase
    private let key = Endpoints.publishableKey
    var http = URLSession(configuration: .ephemeral)

    private func send(_ request: URLRequest, auth: Bool = false, todoist: Bool = false) async throws -> Data {
        var request = request
        request.timeoutInterval = 15
        let (data, response) = try await http.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode else { throw FocusError.network }
        if (200...299).contains(status) { return data }
        if auth { throw FocusError.signIn }
        if todoist { throw status == 404 ? FocusError.missing : FocusError.todoist }
        throw status == 401 ? FocusError.expired : FocusError.network
    }

    func authenticate(email: String = "", password: String = "", refresh: String? = nil) async throws -> Login {
        let grant = refresh == nil ? "password" : "refresh_token"
        var req = URLRequest(url: URL(string: project + "/auth/v1/token?grant_type=" + grant)!)
        req.httpMethod = "POST"
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let params = refresh.map { ["refresh_token": $0] } ?? ["email":email,"password":password]
        req.httpBody = try JSONEncoder().encode(params)
        let data = try await send(req, auth:true)
        return try JSONDecoder().decode(Login.self, from:data)
    }

    private func request(_ login: Login, revision: Int? = nil) -> URLRequest {
        var url = project + "/rest/v1/focus_sessions?select=revision,state&user_id=eq." + login.user.id.uuidString
        if let revision { url += "&revision=eq.\(revision)" }
        var req = URLRequest(url:URL(string:url)!, cachePolicy:.reloadIgnoringLocalCacheData)
        req.setValue(key, forHTTPHeaderField:"apikey")
        req.setValue("Bearer " + login.access_token, forHTTPHeaderField:"Authorization")
        return req
    }

    func load(_ login: Login) async throws -> Row? {
        let data = try await send(request(login))
        let row = try JSONDecoder().decode([Row].self, from:data).first
        try row?.state.validate()
        return row
    }

    func create(_ state: Session, login: Login) async throws -> Row {
        try state.validate()
        var req = URLRequest(url: URL(string: project + "/rest/v1/focus_sessions")!)
        req.httpMethod = "POST"
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("Bearer " + login.access_token, forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("return=representation", forHTTPHeaderField: "Prefer")
        struct Insert: Encodable { let user_id: UUID; let revision: Int; let state: Session }
        req.httpBody = try JSONEncoder().encode(Insert(user_id: login.user.id, revision: 1, state: state))
        let data = try await send(req)
        guard let saved = try JSONDecoder().decode([Row].self, from: data).first, saved.revision == 1
        else { throw FocusError.changed }
        return saved
    }

    func replace(_ row: Row, with state: Session, login: Login) async throws -> Row {
        try state.validate()
        var req = request(login, revision:row.revision)
        req.httpMethod = "PATCH"
        req.setValue("application/json", forHTTPHeaderField:"Content-Type")
        req.setValue("return=representation", forHTTPHeaderField:"Prefer")
        req.httpBody = try JSONEncoder().encode(Row(revision:row.revision+1,state:state))
        let data = try await send(req)
        guard let saved = try JSONDecoder().decode([Row].self, from:data).first,
              saved.revision == row.revision + 1 else { throw FocusError.changed }
        return saved
    }

    private func todo(_ path: String, token: String, fields: [String:String]? = nil) async throws -> Any {
        guard let url = URL(string: Endpoints.todoist + "/api/v1/" + path) else { throw FocusError.invalid }
        var req = URLRequest(url:url)
        req.setValue("Bearer " + token, forHTTPHeaderField:"Authorization")
        if let fields {
            req.httpMethod = "POST"
            req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField:"Content-Type")
            var parts = URLComponents()
            parts.queryItems = fields.map { URLQueryItem(name:$0.key, value:$0.value) }
            req.httpBody = parts.percentEncodedQuery?.data(using:.utf8)
        }
        let data = try await send(req, todoist:true)
        return try JSONSerialization.jsonObject(with:data)
    }

    func checkAccount(_ account: String, token: String) async throws {
        let result = try await todo("sync", token:token, fields:["sync_token":"*", "resource_types":"[\"user\"]"])
        guard let user = (result as? [String:Any])?["user"] as? [String:Any],
              let id = user["id"], String(describing:id) == account else { throw FocusError.todoist }
    }

    func task(_ id: String, token: String) async throws -> TaskInfo {
        var resolved = id
        if id.allSatisfy(\.isNumber) {
            let result = try await todo("id_mappings/tasks/" + id, token:token)
            guard let rows = result as? [[String:Any]], let match = rows.first(where:{
                String(describing:$0["old_id"] ?? "") == id
            }), let newID = match["new_id"] as? String else { throw FocusError.missing }
            resolved = newID
        }
        guard resolved.range(of:"^[a-zA-Z0-9_-]+$", options:.regularExpression) != nil else { throw FocusError.invalid }
        let result = try await todo("tasks/" + resolved, token:token)
        guard let task = result as? [String:Any], let title = task["content"] as? String,
              task["checked"] as? Bool != true, task["is_deleted"] as? Bool != true else { throw FocusError.missing }
        let duration = task["duration"] as? [String:Any]
        let minutes = duration?["unit"] as? String == "minute" ? duration?["amount"] as? Int : nil
        return TaskInfo(id:resolved,title:title,seconds:max(1,min(999,minutes ?? 10))*60)
    }

    func accountID(token: String) async throws -> String {
        let result = try await todo("sync", token: token, fields: ["sync_token":"*", "resource_types":"[\"user\"]"])
        guard let user = (result as? [String:Any])?["user"] as? [String:Any], let id = user["id"]
        else { throw FocusError.todoist }
        return String(describing: id)
    }

    func comment(task: String, content: String, token: String) async throws {
        guard let url = URL(string: Endpoints.todoist + "/api/v1/comments") else { throw FocusError.invalid }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONSerialization.data(withJSONObject: ["task_id": task, "content": content])
        _ = try await send(req, todoist: true)
    }

    func weeklyPlanner(account: String, token: String) async throws -> [Choice] {
        let filters = try await todo("sync", token: token, fields: [
            "sync_token":"*", "resource_types":"[\"filters\"]"
        ])
        let list = (filters as? [String:Any])?["filters"] as? [[String:Any]] ?? []
        guard let query = list.first(where: {
            (($0["name"] as? String) ?? "").localizedCaseInsensitiveContains("Weekly Planner")
        })?["query"] as? String, !query.isEmpty else { throw FocusError.missing }
        var cursor: String?
        var tasks: [[String:Any]] = []
        repeat {
            var path = "tasks/filter?query=\(query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? query)&limit=200"
            if let cursor { path += "&cursor=\(cursor.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? cursor)" }
            let page = try await todo(path, token: token)
            if let rows = page as? [[String:Any]] { tasks += rows; cursor = nil }
            else if let data = page as? [String:Any] {
                tasks += data["results"] as? [[String:Any]] ?? []
                cursor = data["next_cursor"] as? String
            } else { cursor = nil }
        } while cursor != nil
        let catalog = try await choices(account: account, token: token)
        let allowed = Set(tasks.compactMap { $0["id"].map { String(describing: $0) } })
        return catalog.filter { allowed.contains($0.id) && !$0.assignedElsewhere }
    }

    func close(_ task: TaskInfo, token: String, uuid: String) async throws {
        let commands = [["type":"item_close","uuid":uuid,"args":["id":task.id]]] as [[String:Any]]
        let json = try JSONSerialization.data(withJSONObject:commands)
        let result = try await todo("sync", token:token, fields:[
            "sync_token":"*", "resource_types":"[]", "commands":String(decoding:json,as:UTF8.self)
        ])
        guard let statuses = (result as? [String:Any])?["sync_status"] as? [String:Any],
              statuses[uuid] as? String == "ok" else { throw FocusError.unconfirmed }
    }
}

struct Choice: Identifiable {
    let id: String
    let title: String
    let project: String
    let labels: [String]
    let due: String
    let seconds: Int?
    // Kept in the catalog so a queued task still has a title, but never offered.
    var assignedElsewhere = false

    static func day(_ date: Date, calendar: Calendar = Calendar(identifier: .gregorian)) -> String {
        let parts = calendar.dateComponents([.year,.month,.day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
    }

    // Todoist sends all-day dates, floating times without a zone, and UTC
    // instants for fixed-timezone tasks. Only instants shift to the local day.
    static func dueDay(_ raw: String, calendar: Calendar = Calendar(identifier: .gregorian)) -> String {
        Timestamp.date(raw).map { day($0, calendar: calendar) } ?? String(raw.prefix(10))
    }

    enum Filter: String, CaseIterable {
        case current = "Today & overdue", today = "Today", overdue = "Overdue", tomorrow = "Tomorrow", all = "All tasks"
    }

    func matches(_ filter: Filter, today: String, tomorrow: String, search: String) -> Bool {
        if assignedElsewhere { return false }
        if !search.isEmpty && !([title,project]+labels).contains(where: { $0.localizedCaseInsensitiveContains(search) }) { return false }
        switch filter {
        case .all: return true
        case .overdue: return !due.isEmpty && due < today
        case .current: return !due.isEmpty && due <= today
        case .today: return due == today
        case .tomorrow: return due == tomorrow
        }
    }
}

extension Service {
    func choices(account: String, token: String) async throws -> [Choice] {
        let result = try await todo("sync", token: token, fields: [
            "sync_token":"*", "resource_types":"[\"user\",\"items\",\"projects\"]"
        ])
        guard let data = result as? [String:Any], let choices = Choice.catalog(data, account: account)
        else { throw FocusError.todoist }
        return choices
    }
}

extension Choice {
    static func catalog(_ data: [String:Any], account: String,
                        calendar: Calendar = Calendar(identifier: .gregorian)) -> [Choice]? {
        guard let user = data["user"] as? [String:Any],
              let id = user["id"], String(describing: id) == account,
              let items = data["items"] as? [[String:Any]] else { return nil }
        var projects: [String:String] = [:]
        for p in data["projects"] as? [[String:Any]] ?? [] {
            if let key = p["id"] { projects[String(describing: key)] = p["name"] as? String }
        }
        return items.compactMap { item -> Choice? in
            guard let key = item["id"], let title = item["content"] as? String,
                  item["checked"] as? Bool != true, item["is_deleted"] as? Bool != true else { return nil }
            let project = projects[String(describing: item["project_id"] ?? "")] ?? "Inbox"
            if project == "Focus Sync" && title == "focus-state" { return nil }
            let date = (item["due"] as? [String:Any])?["date"] as? String ?? ""
            let assignee = item["responsible_uid"].flatMap { $0 is NSNull ? nil : String(describing: $0) } ?? ""
            let duration = item["duration"] as? [String:Any]
            let seconds = (duration?["amount"] as? Int).map {
                min(999, max(1, duration?["unit"] as? String == "day" ? 999 : $0)) * 60
            }
            return Choice(id: String(describing: key), title: title, project: project,
                          labels: item["labels"] as? [String] ?? [], due: dueDay(date, calendar: calendar), seconds: seconds,
                          assignedElsewhere: !assignee.isEmpty && assignee != account)
        }
    }
}
