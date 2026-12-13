import Combine
import UIKit
import UserNotifications

final class ForegroundAlerts: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
        completion([.banner, .sound])
    }
}

@MainActor
final class TimerAlerts: ObservableObject {
    private let center = UNUserNotificationCenter.current()
    private let identifier = "focus-deadline"
    private var generation = 0
    @Published private(set) var scheduled: Date?
    @Published private(set) var message = ""

    func cancel() {
        generation += 1
        scheduled = nil
        message = ""
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
    }

    func schedule(_ deadline: Date) async {
        guard scheduled != deadline else { return }
        cancel()
        let attempt = generation
        do {
            let allowed = try await center.requestAuthorization(options: [.alert, .sound])
            guard generation == attempt else { return }
            guard allowed else {
                message = "Allow notifications for Focus Live in iPhone Settings."
                return
            }
            let remaining = deadline.timeIntervalSinceNow
            guard remaining > 0 else { return }
            let content = UNMutableNotificationContent()
            content.title = "Time’s up"
            content.body = "Your Focus timer has ended."
            content.sound = .default
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, remaining), repeats: false)
            try await center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: trigger))
            if generation == attempt { scheduled = deadline }
        } catch {
            if generation == attempt { message = "Couldn’t schedule an alert. Try again." }
        }
    }
}
