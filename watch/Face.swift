import Foundation
import Security
import WidgetKit

// The extension can read only this display snapshot, never the login.
struct Face: Codable, Equatable {
    let title: String
    let end: Date?
    let paused: String
    let expires: Date

    private static var key: [String: Any]? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "FaceGroup") as? String,
              !group.isEmpty else { return nil }
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: "focus-face", kSecAttrAccount as String: "current",
                kSecAttrAccessGroup as String: group]
    }

    static func load() -> Face? {
        guard var query = key else { return nil }
        query[kSecReturnData as String] = true
        var value: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &value) == errSecSuccess,
              let data = value as? Data else { return nil }
        return try? JSONDecoder().decode(Face.self, from: data)
    }

    #if !WIDGET_EXTENSION
    static func publish(_ snapshot: Face?) -> Bool {
        guard var query = key else { return false }
        let result: OSStatus
        if let snapshot, let data = try? JSONEncoder().encode(snapshot) {
            let update = [kSecValueData as String: data]
            let status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
            if status == errSecItemNotFound {
                query[kSecValueData as String] = data
                query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
                result = SecItemAdd(query as CFDictionary, nil)
            } else { result = status }
        } else {
            result = SecItemDelete(query as CFDictionary)
            if result == errSecItemNotFound { return true }
        }
        guard result == errSecSuccess else { return false }
        WidgetCenter.shared.reloadTimelines(ofKind: "FocusLauncher")
        return true
    }
    #endif
}
