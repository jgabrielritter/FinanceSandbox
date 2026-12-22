import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Testing
@testable import FinanceDomain
@testable import FinanceNetworking
@testable import FinancePersistence

/// A scripted server: answers each request with the next reply, and records what was sent.
final class FakeServer: HTTPTransport, @unchecked Sendable {
    enum Reply { case json(Int, String, [String: String] = [:]), offline }
    private let lock = NSLock()
    private var replies: [Reply]
    private(set) var requests: [URLRequest] = []

    init(_ replies: [Reply]) { self.replies = replies }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let reply: Reply = lock.withLock {
            requests.append(request)
            return replies.isEmpty ? .offline : replies.removeFirst()
        }
        switch reply {
        case .offline: throw URLError(.notConnectedToInternet)
        case .json(let status, let body, let headers):
            return (Data(body.utf8), HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: headers)!)
        }
    }

    func body(_ index: Int) throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: lock.withLock { requests[index].httpBody ?? Data() })
    }
}

private let base = URL(string: "https://api.example.invalid")!

private func engine(_ server: FakeServer, session: StoredSession? = StoredSession(token: "t0k", userId: "u1", email: "a@example.invalid")) -> (SyncEngine, FileDocumentStore) {
    let files = FileDocumentStore(directory: FileManager.default.temporaryDirectory.appendingPathComponent("sync-\(UUID().uuidString)"))
    let fixed = Date(timeIntervalSince1970: 1_800_000_000)
    return (SyncEngine(userId: "u1", api: APIClient(baseURL: base, transport: server), sessions: InMemorySessionStore(session), files: files, now: { fixed }), files)
}

private let ready = #""status":{"kind":"ready","restored":false,"repaired":false},"schemaVersion":3,"backup":null"#

@Suite("API client")
struct APIClientTests {
    @Test func errorsAreClassifiedLikeTheWebApp() async {
        let server = FakeServer([
            .json(401, #"{"error":{"code":"UNAUTHORIZED","message":"Session expired"}}"#),
            .json(503, #"{"error":{"code":"UNAVAILABLE","message":"Busy"}}"#, ["Retry-After": "7"]),
            .json(422, #"{"error":{"code":"VALIDATION","message":"Bad amount","details":{"field":"amount"}}}"#),
            .json(200, "<html>captive portal</html>"),
            .offline,
        ])
        let api = APIClient(baseURL: base, transport: server)
        guard case .unauthorized("Session expired") = await api.me(token: "x") else { Issue.record("401"); return }
        guard case .retry("Busy", 7) = await api.me(token: "x") else { Issue.record("503"); return }
        guard case .refused(422, "VALIDATION", "Bad amount", "amount") = await api.me(token: "x") else { Issue.record("422"); return }
        guard case .retry(APIClient.unreadable, nil) = await api.me(token: "x") else { Issue.record("portal"); return }
        guard case .retry(APIClient.unreachable, nil) = await api.me(token: "x") else { Issue.record("offline"); return }
        #expect(server.requests[0].value(forHTTPHeaderField: "Authorization") == "Bearer x")
    }

    @Test func deletingTheAccountSendsTheConfirmation() async throws {
        let server = FakeServer([.json(204, "")])
        guard case .ok = await APIClient(baseURL: base, transport: server).deleteAccount(token: "x") else { Issue.record("delete"); return }
        #expect(server.requests[0].httpMethod == "DELETE")
        #expect(try server.body(0)["confirm"] == .string("delete my account"))
    }
}

@Suite("Sync outbox")
struct SyncEngineTests {
    @Test func firstSignInPullsTheServerCopy() async throws {
        let server = FakeServer([.json(200, #"{"results":[],"version":4,\#(ready),"state":{"schemaVersion":3}}"#)])
        let (sync, files) = engine(server)
        await sync.syncNow()
        #expect(await sync.status == .synced)
        #expect(await sync.snapshot?.version == 4)
        #expect(try files.read("sync-u1") != nil)
    }

    @Test func offlineChangesWaitAndAreSentOnceInOrder() async throws {
        let server = FakeServer([
            .json(200, #"{"results":[],"version":1,\#(ready),"state":{"schemaVersion":3}}"#),
            .offline,
            .json(200, #"{"results":[{"id":"a","ok":true,"value":null,"replayed":false,"version":2},{"id":"b","ok":true,"value":null,"replayed":false,"version":3}],"version":3,\#(ready),"state":{"schemaVersion":3,"n":3}}"#),
        ])
        let (sync, files) = engine(server)
        await sync.syncNow()
        try await sync.enqueue(name: "deposit", args: .object(["accountId": .string("pf:checking"), "amount": .int(500)]), id: "a")
        try await sync.enqueue(name: "transfer", args: .object(["fromAccountId": .string("pf:checking"), "toAccountId": .string("pf:savings"), "amount": .int(100)]), id: "b")
        #expect(await sync.status == .pending(count: 2))

        await sync.syncNow() // offline
        guard case .failed(_, let retryAt) = await sync.status else { Issue.record("expected failure"); return }
        #expect(retryAt != nil)
        #expect(await sync.snapshot?.outbox.count == 2)

        // The outbox survives the app closing: a new engine reads it back.
        let reopened = SyncEngine(userId: "u1", api: APIClient(baseURL: base, transport: server), sessions: InMemorySessionStore(StoredSession(token: "t0k", userId: "u1", email: "a@example.invalid")), files: files)
        #expect(await reopened.snapshot?.outbox.map(\.id) == ["a", "b"])

        await sync.syncNow()
        #expect(await sync.status == .synced)
        #expect(await sync.snapshot?.version == 3)
        #expect(await sync.snapshot?.outbox.isEmpty == true)
        // The retried request carried the same ids, in order, with the version the device knew.
        let sent = try server.body(2)
        #expect(sent["commands"]?.arrayValue?.compactMap { $0["id"]?.stringValue } == ["a", "b"])
        #expect(sent["knownVersion"] == .int(1))
    }

    @Test func refusedChangesAreReportedNotDropped() async throws {
        let server = FakeServer([
            .json(200, #"{"results":[],"version":1,\#(ready),"state":{"schemaVersion":3}}"#),
            .json(200, #"{"results":[{"id":"x","ok":false,"error":{"code":"INSUFFICIENT_FUNDS","message":"Checking has $0.00 available"},"replayed":false,"version":1}],"version":1,\#(ready)}"#),
        ])
        let (sync, _) = engine(server)
        await sync.syncNow()
        try await sync.enqueue(name: "recordExpense", args: .object([:]), id: "x")
        await sync.syncNow()
        guard case .conflict(let rejected) = await sync.status else { Issue.record("expected conflict"); return }
        #expect(rejected.map(\.code) == ["INSUFFICIENT_FUNDS"])
        #expect(await sync.snapshot?.rejected.count == 1)
        #expect(await sync.snapshot?.outbox.isEmpty == true)
    }

    @Test func olderServerKeepsUnknownCommandsQueued() async throws {
        let server = FakeServer([
            .json(200, #"{"results":[],"version":1,\#(ready),"state":{"schemaVersion":3}}"#),
            .json(200, #"{"results":[{"id":"n","ok":false,"error":{"code":"UNKNOWN_COMMAND","message":"?"},"replayed":false,"version":1}],"version":1,\#(ready)}"#),
        ])
        let (sync, _) = engine(server)
        await sync.syncNow()
        try await sync.enqueue(name: "someFutureCommand", args: .object([:]), id: "n")
        await sync.syncNow()
        #expect(await sync.snapshot?.outbox.map(\.id) == ["n"])
        guard case .failed = await sync.status else { Issue.record("expected failure"); return }
    }

    @Test func expiredSessionStopsSyncing() async throws {
        let server = FakeServer([
            .json(200, #"{"results":[],"version":1,\#(ready),"state":{"schemaVersion":3}}"#),
            .json(401, #"{"error":{"code":"UNAUTHORIZED","message":"Session expired"}}"#),
        ])
        let (sync, _) = engine(server)
        await sync.syncNow()
        try await sync.enqueue(name: "deposit", args: .object([:]), id: "d")
        await sync.syncNow()
        #expect(await sync.status == .signedOut)
        #expect(await sync.snapshot?.outbox.count == 1)
    }

    @Test func noSessionMeansSignedOut() async {
        let (sync, _) = engine(FakeServer([]), session: nil)
        await sync.syncNow()
        #expect(await sync.status == .signedOut)
    }
}
