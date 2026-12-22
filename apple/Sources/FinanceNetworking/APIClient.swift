import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import FinanceDomain

/// The outcome of one call to the Finance Sandbox API (`TransportResult` in `src/services/http.ts`).
public enum APIResult<T: Sendable>: Sendable {
    case ok(T)
    /// No connection, a timeout, a 5xx or a 429: nothing was decided; try again later.
    case retry(message: String, retryAfter: TimeInterval?)
    /// The session is missing, expired or revoked (or, when signing in, the code is wrong).
    case unauthorized(message: String)
    /// The server refused the request itself. Retrying the same request will not help.
    case refused(status: Int, code: String, message: String, field: String?)

    public func map<U: Sendable>(_ transform: (T) -> U) -> APIResult<U> {
        switch self {
        case .ok(let value): return .ok(transform(value))
        case .retry(let m, let r): return .retry(message: m, retryAfter: r)
        case .unauthorized(let m): return .unauthorized(message: m)
        case .refused(let s, let c, let m, let f): return .refused(status: s, code: c, message: m, field: f)
        }
    }
}

/// Sends HTTP requests. URLSession in the app; a fake in tests.
public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

public struct URLSessionTransport: HTTPTransport {
    public let session: URLSession

    public init(session: URLSession = .shared) { self.session = session }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return (data, http)
    }
}

/// Typed access to the existing Node.js API, version 1 (docs/technical/API-SPECIFICATION.md §8).
/// Cancelling the calling task cancels the request.
public struct APIClient: Sendable {
    public static let unreachable = "Finance Sandbox could not be reached. Check your connection and try again."
    public static let unreadable = "The server sent a reply the app could not read."

    public var baseURL: URL
    public var transport: HTTPTransport
    public var timeout: TimeInterval

    public init(baseURL: URL, transport: HTTPTransport = URLSessionTransport(), timeout: TimeInterval = 20) {
        self.baseURL = baseURL
        self.transport = transport
        self.timeout = timeout
    }

    public func request(_ method: String, _ path: String, token: String? = nil, body: JSONValue? = nil) async -> APIResult<JSONValue> {
        var request = URLRequest(url: baseURL.appendingPathComponent(path), timeoutInterval: timeout)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try? JSONEncoder().encode(body)
        }
        let data: Data
        let response: HTTPURLResponse
        do {
            (data, response) = try await transport.send(request)
        } catch {
            return .retry(message: Self.unreachable, retryAfter: nil)
        }
        let parsed: JSONValue? = data.isEmpty ? nil : try? JSONDecoder().decode(JSONValue.self, from: data)
        let status = response.statusCode
        if (200..<300).contains(status) {
            if parsed == nil && !data.isEmpty { return .retry(message: Self.unreadable, retryAfter: nil) }
            return .ok(parsed ?? .null)
        }
        let error = parsed?["error"]
        let code = error?["code"]?.stringValue ?? "HTTP_\(status)"
        let message = error?["message"]?.stringValue ?? "The server answered \(status)."
        if status == 401 { return .unauthorized(message: message) }
        if status == 429 || status >= 500 {
            let seconds = response.value(forHTTPHeaderField: "Retry-After").flatMap(Double.init)
            return .retry(message: message, retryAfter: seconds.flatMap { $0 > 0 ? $0 : nil })
        }
        return .refused(status: status, code: code, message: message, field: error?["details"]?["field"]?.stringValue)
    }

    // MARK: - Endpoints

    public enum DevicePlatform: String, Sendable { case ios, ipados, macos }

    public struct SignInSession: Sendable, Equatable {
        public var token: String
        public var userId: String
        public var newAccount: Bool
        public var expiresAt: String
    }

    /// Sends a sign-in code. The server answers the same whether or not an account exists.
    public func startEmailSignIn(email: String) async -> APIResult<Int> {
        await request("POST", "/v1/auth/email/start", body: .object(["email": .string(email)])).map { $0["expiresInMinutes"]?.intValue ?? 10 }
    }

    public func verifyEmailCode(email: String, code: String, deviceName: String?, platform: DevicePlatform) async -> APIResult<SignInSession?> {
        var device: [String: JSONValue] = ["platform": .string(platform.rawValue)]
        if let deviceName { device["name"] = .string(deviceName) }
        return await request("POST", "/v1/auth/email/verify", body: .object(["email": .string(email), "code": .string(code), "device": .object(device)])).map { v in
            guard let token = v["token"]?.stringValue, let userId = v["userId"]?.stringValue else { return nil }
            return SignInSession(token: token, userId: userId, newAccount: v["newAccount"] == .bool(true), expiresAt: v["expiresAt"]?.stringValue ?? "")
        }
    }

    public func signOut(token: String) async -> APIResult<JSONValue> {
        await request("POST", "/v1/auth/sign-out", token: token)
    }

    public func me(token: String) async -> APIResult<JSONValue> {
        await request("GET", "/v1/me", token: token)
    }

    public static let deleteConfirmation = "delete my account"

    /// Deletes the account and all of its data on the server.
    public func deleteAccount(token: String) async -> APIResult<JSONValue> {
        await request("DELETE", "/v1/account", token: token, body: .object(["confirm": .string(Self.deleteConfirmation)]))
    }

    public func learner(token: String) async -> APIResult<JSONValue> {
        await request("GET", "/v1/learner", token: token)
    }

    public func sync(token: String, _ body: SyncRequest) async -> APIResult<JSONValue> {
        guard let json = try? JSONValue.from(body) else { return .refused(status: 0, code: "CLIENT", message: "The change could not be encoded.", field: nil) }
        let result = await request("POST", "/v1/learner/sync", token: token, body: json)
        // A captive portal or proxy page is treated as no connection.
        if case .ok(let value) = result, value["results"]?.arrayValue == nil || value["version"]?.intValue == nil || value["status"]?.objectValue == nil {
            return .retry(message: Self.unreadable, retryAfter: nil)
        }
        return result
    }

    public func exportData(token: String) async -> APIResult<JSONValue> {
        await request("GET", "/v1/learner/export", token: token)
    }

    /// The server's kept copy of earlier data, or nil when there is none.
    public func backup(token: String) async -> APIResult<JSONValue?> {
        let result = await request("GET", "/v1/learner/backup", token: token)
        if case .refused(404, _, _, _) = result { return .ok(nil) }
        return result.map { Optional($0) }
    }

    /// Uploads a document (an export file or a bare state), e.g. a guest simulation when creating an account.
    public func importDocument(token: String, document: JSONValue, replace: Bool, expectedVersion: Int?) async -> APIResult<JSONValue> {
        var body: [String: JSONValue] = ["document": document, "replace": .bool(replace)]
        if let expectedVersion { body["expectedVersion"] = .int(expectedVersion) }
        return await request("PUT", "/v1/learner/import", token: token, body: .object(body))
    }
}
