import SwiftUI
import UserNotifications

@main
struct FocusWatch: App {
    @StateObject private var store = Store()
    var body: some Scene {
        WindowGroup { WristView(store: store) }
    }
}

struct WristView: View {
    @ObservedObject var store: Store
    @Environment(\.scenePhase) private var phase
    @AppStorage("wristAlerts") private var wristAlerts = false
    @State private var alertError = ""
    @State private var settings = false
    @State private var email = ""
    @State private var password = ""
    @State private var token = ""
    private let mint = Color(red:0.53,green:0.94,blue:0.69)

    private var alertKey: String {
        "\(wristAlerts)-\(store.signedIn)-\(store.row?.state.timer.end ?? 0)-\(store.fresh)-\(store.message)"
    }

    var body: some View {
        NavigationStack {
            Group {
                if !store.signedIn {
                    ScrollView {
                        VStack(spacing:8) {
                            Text("Live Sync").font(.headline)
                            TextField("Focus email",text:$email)
                                .textContentType(.emailAddress)
                            SecureField("Password",text:$password)
                            SecureField("Todoist token (optional)",text:$token)
                            if !store.message.isEmpty { Text(store.message).font(.caption) }
                            Button("Sign in") {
                                Task {
                                    await store.signIn(email:email.trimmingCharacters(in:.whitespacesAndNewlines),
                                                       password:password, token:token.trimmingCharacters(in:.whitespacesAndNewlines))
                                    password = ""
                                    token = ""
                                }
                            }.tint(mint).disabled(store.working || email.isEmpty || password.isEmpty)
                        }
                    }
                } else if let row = store.row, row.state.current != nil, !store.title.isEmpty {
                    GeometryReader { geo in
                        VStack(spacing:3) {
                            Text(row.state.timer.rest ? "Break" : store.title)
                                .font(.system(size:19,weight:.semibold,design:.rounded))
                                .lineLimit(2).minimumScaleFactor(0.68).multilineTextAlignment(.center)
                                .frame(maxWidth:.infinity)
                            Button {
                                if let action = row.state.timer.primaryAction {
                                    Task { await store.change(action, revision:row.revision) }
                                }
                            } label: {
                                TimelineView(.periodic(from:.now,by:1)) { context in
                                    Dial(clock:row.state.timer,date:context.date,tint:mint)
                                }
                            }
                            .buttonStyle(.plain)
                            .frame(maxHeight:geo.size.height * 0.43)
                            .disabled(!store.canControl || row.state.timer.primaryAction == nil || phase != .active)
                            .accessibilityLabel(row.state.timer.actionName)
                            if store.message.isEmpty {
                                Text(store.working ? "Saving…" : "Task \(row.state.index+1) of \(row.state.ids.count)")
                                    .foregroundStyle(.secondary).font(.caption2)
                            } else {
                                Text(store.message).font(.caption2).foregroundStyle(.orange)
                                    .lineLimit(2).minimumScaleFactor(0.75)
                            }
                            HStack(spacing:6) {
                                Button { Task { await store.advance(done:true,revision:row.revision) } } label: {
                                    Label("Done",systemImage:"checkmark")
                                }.tint(.green)
                                Button { Task { await store.advance(done:false,revision:row.revision) } } label: {
                                    Label("Skip",systemImage:"forward.end.fill")
                                }.disabled(row.state.ids.count < 2)
                            }
                            .labelStyle(.titleAndIcon).font(.system(size:14,weight:.semibold))
                            .buttonStyle(.bordered).controlSize(.small)
                            .disabled(!store.canAct || phase != .active)
                        }.frame(width:geo.size.width,height:geo.size.height)
                    }
                } else {
                    VStack {
                        Image(systemName:"scope").font(.title).foregroundStyle(mint)
                        Text(store.message.isEmpty ? "Checking Focus…" : store.message).multilineTextAlignment(.center)
                        Button("Refresh") { Task { await store.refresh() } }
                    }
                }
            }
            .navigationTitle("Focus")
            .toolbar {
                if store.signedIn {
                    ToolbarItem(placement:.topBarLeading) {
                        Button { settings = true } label: { Image(systemName:"gearshape") }
                            .accessibilityLabel("Settings")
                    }
                }
            }
            .sheet(isPresented:$settings) {
                ScrollView {
                    if let row = store.row, row.state.current != nil {
                        Button("+5 minutes") {
                            settings = false
                            Task { await store.change(.extend, revision: row.revision) }
                        }.disabled(!store.canControl)
                    }
                    Toggle("Timer alert", isOn: $wristAlerts)
                    Text(alertError.isEmpty ? "Uses the last timer seen on this watch." : alertError).font(.caption2)
                    Text(store.hasToken ? "Todoist token saved" : "For Todoist tasks, sign in again with your token.").font(.caption)
                    Button("Refresh") { settings = false; Task { await store.refresh() } }
                    Button("Sign out",role:.destructive) { store.disconnect(); if !store.signedIn { wristAlerts = false }; settings = false }
                        .disabled(store.working || store.fetching)
                }
            }
        }
        .task(id: alertKey) {
            guard !wristAlerts || store.fresh || store.message == Store.missingToken ||
                    store.message == "Session complete" || !store.signedIn else { return }
            let center = UNUserNotificationCenter.current()
            let id = "focus-watch-deadline"
            center.removePendingNotificationRequests(withIdentifiers: [id])
            alertError = ""
            guard wristAlerts, store.signedIn else { return }
            do {
                guard try await center.requestAuthorization(options: [.alert, .sound]) else {
                    alertError = "Allow notifications in Settings."
                    return
                }
                guard !Task.isCancelled, let end = store.row?.state.timer.end else { return }
                let remaining = end / 1000 - Date().timeIntervalSince1970
                guard remaining > 0 else { return }
                let content = UNMutableNotificationContent()
                content.title = "Time’s up"
                content.body = "Check your Focus timer."
                content.sound = .default
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval:max(1, remaining),repeats:false)
                try await center.add(UNNotificationRequest(identifier:id,content:content,trigger:trigger))
            } catch { if !Task.isCancelled { alertError = "Couldn’t set alert." } }
        }
        .task(id:phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                await store.refresh()
                do { try await Task.sleep(nanoseconds:5_000_000_000) } catch { return }
            }
        }
    }
}

struct Dial: View {
    let clock: ClockState
    let date: Date
    let tint: Color
    var body: some View {
        let seconds = clock.seconds(at:date)
        let over = !clock.rest && (seconds < 0 || clock.overtime != nil)
        let value = clock.rest ? max(0,seconds) : abs(seconds)
        let progress = min(1,max(0,Double(seconds)/Double(max(1,clock.initial))))
        ZStack {
            Circle().stroke(.white.opacity(0.15),lineWidth:4)
            Circle().trim(from:0,to:over ? 1 : CGFloat(progress))
                .stroke(over ? .red : tint,style:StrokeStyle(lineWidth:4,lineCap:.round))
                .rotationEffect(.degrees(-90))
            VStack(spacing:0) {
                Text((over ? "+" : "") + String(format:"%02d:%02d",value/60,value%60))
                    .monospacedDigit().font(.system(size:21,weight:.bold,design:.rounded))
                    .foregroundStyle(over ? .red : tint).lineLimit(1).minimumScaleFactor(0.5)
                if !clock.rest && !over {
                    Text(clock.actionName).font(.system(size:10))
                }
            }.padding(.horizontal,6)
        }.aspectRatio(1,contentMode:.fit).padding(3)
    }
}
