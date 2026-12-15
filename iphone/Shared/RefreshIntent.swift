import AppIntents

struct RefreshFocusIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Show Focus Timer"
    static var description = IntentDescription("Sync the latest timer and show it on the Lock Screen and Dynamic Island.")
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @MainActor
    func perform() async throws -> some IntentResult {
        #if !WIDGET_EXTENSION
        let live = LiveController.shared
        try await live.showLatest()
        #endif
        return .result()
    }
}

#if !WIDGET_EXTENSION
struct FocusShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: RefreshFocusIntent(),
                    phrases: ["Show my \\(.applicationName) timer"],
                    shortTitle: "Show Focus Timer", systemImageName: "timer")
    }
}
#endif

struct AdjustFocusIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Adjust Focus Timer"
    static var isDiscoverable = false
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

    @Parameter(title: "Session revision") var revision: Int
    @Parameter(title: "Add five minutes") var extend: Bool

    init() {}
    init(revision: Int, extend: Bool) {
        self.revision = revision
        self.extend = extend
    }

    @MainActor
    func perform() async throws -> some IntentResult {
        #if !WIDGET_EXTENSION
        try await LiveController.shared.adjust(revision: revision, extend: extend)
        #endif
        return .result()
    }
}
