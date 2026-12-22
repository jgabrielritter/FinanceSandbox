import Foundation
import FinanceDomain
import FinancePersistence

/// A change made on the device, waiting to be sent (`OutboxCommand` in `src/services/sync/contract.ts`).
/// Command names and argument shapes are the server's (`server/src/commands.ts`); the id is a UUID made
/// once and reused on every retry, and for money commands it is also the ledger idempotency key.
public struct OutboxCommand: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var args: JSONValue
    public var clientRecordedAt: String?

    public init(id: String = UUID().uuidString.lowercased(), name: String, args: JSONValue, clientRecordedAt: String?) {
        self.id = id
        self.name = name
        self.args = args
        self.clientRecordedAt = clientRecordedAt
    }
}

public struct SyncRequest: Codable, Sendable {
    public var commands: [OutboxCommand]
    public var knownVersion: Int?
}

public struct RejectedChange: Codable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var code: String
    public var message: String
    public var at: String
}

/// What the device keeps per signed-in learner, in `sync-<user id>.json`.
/// Same shape (format 1) as the web and Tauri app, so their files can be read.
public struct SyncSnapshot: Codable, Sendable, Equatable {
    public var format: Int = 1
    public var userId: String
    /// The server's version of `state`.
    public var version: Int
    /// The last document the server confirmed.
    public var state: JSONValue
    public var backup: JSONValue?
    public var outbox: [OutboxCommand]
    public var rejected: [RejectedChange]
    public var lastSyncedAt: String?

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(format, forKey: .format)
        try c.encode(userId, forKey: .userId)
        try c.encode(version, forKey: .version)
        try c.encode(state, forKey: .state)
        try c.encode(backup ?? .null, forKey: .backup)
        try c.encode(outbox, forKey: .outbox)
        try c.encode(rejected, forKey: .rejected)
        try c.encode(lastSyncedAt, forKey: .lastSyncedAt)
    }
}

/// How the learner's changes stand against the server.
public enum SyncStatus: Equatable, Sendable {
    /// Every change has reached the server.
    case synced
    /// Changes wait on the device and will be sent.
    case pending(count: Int)
    case synchronizing
    /// The server could not be reached or refused the request; changes wait and are retried.
    case failed(message: String, retryAt: Date?)
    /// The session ended; changes wait until the learner signs in again.
    case signedOut
    /// The server refused one or more changes after the device had shown them; the device copy was corrected.
    case conflict([RejectedChange])
}

/// Sends queued changes in order and adopts the server's document as the record.
///
/// The server runs every command through the same financial engine, so its
/// reply replaces the local copy; changes still queued are replayed on top by
/// the caller. An actor, so only one sync runs at a time. Nothing is ever
/// dropped silently: a refused change is listed in `rejected`.
public actor SyncEngine {
    public static let maxCommandsPerSync = 100
    public static let maxRejected = 20
    public static let retryDelays: [TimeInterval] = [2, 5, 15, 30, 60, 120]

    public let userId: String
    private let api: APIClient
    private let sessions: SessionStore
    private let files: FileDocumentStore
    private let now: @Sendable () -> Date
    private var retryCount = 0

    public private(set) var snapshot: SyncSnapshot?
    public private(set) var status: SyncStatus = .synced

    public init(userId: String, api: APIClient, sessions: SessionStore, files: FileDocumentStore, now: @escaping @Sendable () -> Date = Date.init) {
        self.userId = userId
        self.api = api
        self.sessions = sessions
        self.files = files
        self.now = now
        if let data = try? files.read(FileDocumentStore.syncName(userId: userId)),
           let saved = try? JSONDecoder().decode(SyncSnapshot.self, from: data), saved.format == 1, saved.userId == userId {
            snapshot = saved
            status = saved.outbox.isEmpty ? .synced : .pending(count: saved.outbox.count)
        }
    }

    private func timestamp() -> String { ISO8601.string(now()) }

    private func persist() throws {
        guard let snapshot else { return }
        try files.write(FileDocumentStore.syncName(userId: userId), JSONEncoder().encode(snapshot))
    }

    /// Queues a change (already applied to the local preview) and saves the outbox before returning.
    @discardableResult
    public func enqueue(name: String, args: JSONValue, id: String = UUID().uuidString.lowercased()) throws -> OutboxCommand {
        guard snapshot != nil else { throw SyncError.noLocalCopy }
        let command = OutboxCommand(id: id, name: name, args: args, clientRecordedAt: timestamp())
        snapshot!.outbox.append(command)
        try persist()
        status = .pending(count: snapshot!.outbox.count)
        return command
    }

    public enum SyncError: Error, Equatable { case noLocalCopy }

    /// The delay before the next automatic retry after a failure.
    public func nextRetryDelay(serverHint: TimeInterval?) -> TimeInterval {
        serverHint ?? Self.retryDelays[min(retryCount, Self.retryDelays.count - 1)]
    }

    /// Sends everything queued, in batches, until the outbox is empty or a request fails.
    public func syncNow() async {
        guard let session = try? sessions.load(), session.userId == userId else {
            status = .signedOut
            return
        }
        if snapshot == nil {
            await firstPull(token: session.token)
            return
        }
        while let current = snapshot {
            status = .synchronizing
            let batch = Array(current.outbox.prefix(Self.maxCommandsPerSync))
            let reply = await api.sync(token: session.token, SyncRequest(commands: batch, knownVersion: current.version))
            guard case .ok(let value) = reply else {
                fail(reply)
                return
            }
            retryCount = 0
            guard (try? apply(value)) == true else { return }
        }
    }

    private func firstPull(token: String) async {
        status = .synchronizing
        let reply = await api.sync(token: token, SyncRequest(commands: [], knownVersion: nil))
        guard case .ok(let value) = reply else { fail(reply); return }
        guard value["status"]?["kind"]?.stringValue == "ready", let state = value["state"], state != .null, let version = value["version"]?.intValue else {
            status = .failed(message: value["status"]?["message"]?.stringValue ?? "The server could not load your simulation.", retryAt: nil)
            return
        }
        snapshot = SyncSnapshot(userId: userId, version: version, state: state, backup: value["backup"], outbox: [], rejected: [], lastSyncedAt: timestamp())
        try? persist()
        status = .synced
    }

    /// Takes in a reply. Returns true when more queued changes should be sent now.
    private func apply(_ reply: JSONValue) throws -> Bool {
        guard var next = snapshot else { return false }
        var answers: [String: JSONValue] = [:]
        for result in reply["results"]?.arrayValue ?? [] { if let id = result["id"]?.stringValue { answers[id] = result } }
        var remaining: [OutboxCommand] = []
        var blocked: String?
        var answered = 0
        var newlyRejected: [RejectedChange] = []
        for command in next.outbox {
            guard let answer = answers[command.id] else { remaining.append(command); continue }
            if answer["ok"] != .bool(true), answer["error"]?["code"]?.stringValue == "UNKNOWN_COMMAND" {
                // The server is older than the app: keep the change until it is updated.
                remaining.append(command)
                blocked = blocked ?? "Some changes need a newer server and are waiting on this device."
                continue
            }
            answered += 1
            if answer["ok"] != .bool(true) {
                newlyRejected.append(RejectedChange(id: command.id, name: command.name, code: answer["error"]?["code"]?.stringValue ?? "REFUSED", message: answer["error"]?["message"]?.stringValue ?? "The server refused this change.", at: timestamp()))
            }
        }
        if let state = reply["state"], state != .null, let version = reply["version"]?.intValue {
            next.state = state
            next.version = version
        }
        next.backup = reply["backup"]
        next.outbox = remaining
        next.rejected = Array((next.rejected + newlyRejected).suffix(Self.maxRejected))
        next.lastSyncedAt = timestamp()
        snapshot = next
        try persist()
        if reply["status"]?["kind"]?.stringValue != "ready" {
            status = .failed(message: reply["status"]?["message"]?.stringValue ?? "The server could not load your simulation.", retryAt: nil)
            return false
        }
        if let blocked { status = .failed(message: blocked, retryAt: nil); return false }
        if !newlyRejected.isEmpty { status = .conflict(newlyRejected); return remaining.count > 0 && answered > 0 }
        status = remaining.isEmpty ? .synced : .pending(count: remaining.count)
        return remaining.count > 0 && answered > 0
    }

    private func fail(_ reply: APIResult<JSONValue>) {
        switch reply {
        case .retry(let message, let hint):
            let delay = nextRetryDelay(serverHint: hint)
            retryCount += 1
            status = .failed(message: message, retryAt: now().addingTimeInterval(delay))
        case .unauthorized:
            status = .signedOut
        case .refused(_, _, let message, _):
            status = .failed(message: message, retryAt: nil)
        case .ok:
            break
        }
    }

    /// Clears the learner's copy on this device (sign-out with nothing queued, or account deletion).
    public func discardLocalCopy() throws {
        snapshot = nil
        try files.remove(FileDocumentStore.syncName(userId: userId))
        status = .signedOut
    }
}
