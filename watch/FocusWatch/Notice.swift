import Foundation

// Listens for the existing Live Sync notice and asks the store to re-read.
// The notice is only a hint. The revisioned row remains the source of truth.
final class SessionNotice: @unchecked Sendable {
    private let lock = NSLock()
    private var socket: URLSessionWebSocketTask?
    private var opened = false

    var live: Bool {
        lock.lock()
        defer { lock.unlock() }
        return opened
    }

    func stop() {
        lock.lock()
        opened = false
        let current = socket
        socket = nil
        lock.unlock()
        current?.cancel(with: .goingAway, reason: nil)
    }

    func run(login: @escaping () async -> Login?, changed: @escaping () async -> Void) async {
        var failures = 0
        while !Task.isCancelled {
            guard let saved = await login() else {
                stop()
                try? await Task.sleep(for: .seconds(2))
                continue
            }
            do {
                try await listen(saved, changed: changed)
                failures = 0
            } catch {
                stop()
                failures = min(failures + 1, 4)
                let pause = failures == 1 ? 1 : min(15, 2 << (failures - 1))
                try? await Task.sleep(for: .seconds(pause))
            }
        }
        stop()
    }

    private func listen(_ login: Login, changed: @escaping () async -> Void) async throws {
        guard var parts = URLComponents(string: Endpoints.realtime) else { throw FocusError.network }
        parts.queryItems = [
            URLQueryItem(name: "apikey", value: Endpoints.publishableKey),
            URLQueryItem(name: "vsn", value: "1.0.0")
        ]
        guard let url = parts.url else { throw FocusError.network }
        let task = URLSession.shared.webSocketTask(with: url)
        remember(task)
        task.resume()
        let user = login.user.id.uuidString.lowercased()
        let topic = "realtime:focus-" + user
        try await send(task, [
            "topic": topic,
            "event": "phx_join",
            "payload": [
                "config": [
                    "broadcast": ["ack": false, "self": false],
                    "presence": ["key": "", "enabled": false],
                    "postgres_changes": [[
                        "event": "*",
                        "schema": "public",
                        "table": "focus_sessions",
                        "filter": "user_id=eq." + user
                    ]],
                    "private": false
                ],
                "access_token": login.access_token
            ],
            "ref": "1",
            "join_ref": "1"
        ])
        let heartbeat = Task {
            while !Task.isCancelled {
                try await Task.sleep(for: .seconds(20))
                try await self.send(task, ["topic": "phoenix", "event": "heartbeat", "payload": [:], "ref": "h"])
            }
        }
        defer { heartbeat.cancel() }
        var joined = false
        while !Task.isCancelled {
            let message = try await receive(task)
            if message.event == "phx_reply", message.ref == "1" {
                guard message.status == "ok" else { throw FocusError.network }
                joined = true
                setLive(true)
                await changed()
            } else if joined, message.event == "postgres_changes" {
                await changed()
            } else if message.event == "system", message.status == "error" {
                throw FocusError.network
            } else if message.event == "phx_error" || message.event == "phx_close" {
                throw FocusError.network
            }
        }
    }

    private func remember(_ task: URLSessionWebSocketTask) {
        lock.lock()
        socket = task
        opened = false
        lock.unlock()
    }

    private func setLive(_ value: Bool) {
        lock.lock()
        opened = value
        lock.unlock()
    }

    private func send(_ task: URLSessionWebSocketTask, _ body: [String: Any]) async throws {
        let data = try JSONSerialization.data(withJSONObject: body)
        guard let text = String(data: data, encoding: .utf8) else { throw FocusError.network }
        try await task.send(.string(text))
    }

    private struct Notice {
        var event: String
        var ref: String?
        var status: String?
    }

    private func receive(_ task: URLSessionWebSocketTask) async throws -> Notice {
        let message = try await task.receive()
        let data: Data
        switch message {
        case .string(let text): data = Data(text.utf8)
        case .data(let raw): data = raw
        @unknown default: throw FocusError.network
        }
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let event = json["event"] as? String else { throw FocusError.network }
        let payload = json["payload"] as? [String: Any]
        return Notice(event: event, ref: json["ref"] as? String, status: payload?["status"] as? String)
    }
}
