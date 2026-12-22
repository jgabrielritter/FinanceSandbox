import Foundation
import FinanceDomain
#if canImport(Security)
import Security
#endif

/// The signed-in session, as the web and Tauri apps store it (`StoredSession`, format 1).
public struct StoredSession: Codable, Hashable, Sendable {
    public var format: Int = 1
    public var token: String
    public var userId: String
    public var email: String

    public init(token: String, userId: String, email: String) {
        self.token = token
        self.userId = userId
        self.email = email
    }

    /// Reads stored text; nil for anything that is not a format-1 session.
    public static func parse(_ data: Data?) -> StoredSession? {
        guard let data, let session = try? JSONDecoder().decode(StoredSession.self, from: data), session.format == 1 else { return nil }
        return session
    }
}

/// Where the session token lives. Never in files or UserDefaults.
public protocol SessionStore: Sendable {
    func load() throws -> StoredSession?
    func save(_ session: StoredSession) throws
    func clear() throws
}

public final class InMemorySessionStore: SessionStore, @unchecked Sendable {
    private var session: StoredSession?
    private let lock = NSLock()
    public init(_ session: StoredSession? = nil) { self.session = session }
    public func load() throws -> StoredSession? { lock.withLock { session } }
    public func save(_ session: StoredSession) throws { lock.withLock { self.session = session } }
    public func clear() throws { lock.withLock { session = nil } }
}

#if canImport(Security)
/// The session in the Keychain as a generic password.
///
/// Uses the same item the Tauri shell writes with the `keyring` crate
/// (service = bundle identifier, account = "session"), so a learner who
/// updates from the Tauri build stays signed in when the bundle identifier and
/// signing team are unchanged. Readable after first unlock on this device only;
/// never synced to iCloud Keychain, never in backups.
public struct KeychainSessionStore: SessionStore {
    public var service: String
    public var account: String
    public var accessGroup: String?

    public init(service: String = Bundle.main.bundleIdentifier ?? "com.financesandbox.FinanceSandbox", account: String = "session", accessGroup: String? = nil) {
        self.service = service
        self.account = account
        self.accessGroup = accessGroup
    }

    public struct KeychainError: Error, Equatable { public let status: OSStatus }

    private var baseQuery: [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if let accessGroup { query[kSecAttrAccessGroup as String] = accessGroup }
        return query
    }

    public func load() throws -> StoredSession? {
        var query = baseQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw KeychainError(status: status) }
        return StoredSession.parse(item as? Data)
    }

    public func save(_ session: StoredSession) throws {
        let data = try JSONEncoder().encode(session)
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let status = SecItemUpdate(baseQuery as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var add = baseQuery
            add.merge(attributes) { $1 }
            let added = SecItemAdd(add as CFDictionary, nil)
            guard added == errSecSuccess else { throw KeychainError(status: added) }
        } else if status != errSecSuccess {
            throw KeychainError(status: status)
        }
    }

    public func clear() throws {
        let status = SecItemDelete(baseQuery as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw KeychainError(status: status) }
    }
}
#endif
