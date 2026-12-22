import Foundation
import FinanceDomain
import FinancePersistence
#if canImport(Darwin)
import Darwin
private func posixRename(_ a: String, _ b: String) -> Int32 { Darwin.rename(a, b) }
#else
import Glibc
private func posixRename(_ a: String, _ b: String) -> Int32 { Glibc.rename(a, b) }
#endif

/// A profile as the start screen and Load Game list show it.
public struct ProfileSlot: Hashable, Sendable, Identifiable {
    public var profile: PlayerProfile
    public var summary: SaveSummary?
    public var checkpointCount: Int
    public var id: UUID { profile.id }
}

/// A named snapshot of one profile, made by the player.
public struct Checkpoint: Hashable, Sendable, Identifiable {
    public var id: UUID
    public var profileId: UUID
    public var name: String
    public var createdAt: Date
    public var summary: SaveSummary?
}

/// Every local player profile on this device, each in its own folder:
///
///     <root>/library.json                       which profile was played last
///     <root>/Profiles/<id>/save.sqlite          the profile's live save
///     <root>/Profiles/<id>/recovery.sqlite      copy taken when the profile was last opened
///     <root>/Profiles/<id>/checkpoints/<id>.sqlite
///
/// One database per profile keeps profiles isolated: no query can reach another profile's rows,
/// and deleting a profile deletes one folder. Methods are synchronous and serialised by a lock;
/// a save returns only after SQLite has committed it.
public final class ProfileLibrary: @unchecked Sendable {
    public let root: URL
    private let lock = NSRecursiveLock()
    private var sessions: [UUID: ProfileSession] = [:]

    public init(root: URL) throws {
        self.root = root
        try FileManager.default.createDirectory(at: profilesFolder, withIntermediateDirectories: true)
        #if os(iOS)
        // New files inherit the folder's protection class: readable once the device has been unlocked after a restart.
        try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: root.path)
        try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: profilesFolder.path)
        #endif
    }

    /// The app's default location: Application Support/Finance Sandbox.
    public static func defaultRoot() throws -> URL {
        let support = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        return support.appendingPathComponent("Finance Sandbox", isDirectory: true)
    }

    var profilesFolder: URL { root.appendingPathComponent("Profiles", isDirectory: true) }
    func folder(_ id: UUID) -> URL { profilesFolder.appendingPathComponent(id.uuidString, isDirectory: true) }
    func saveURL(_ id: UUID) -> URL { folder(id).appendingPathComponent("save.sqlite") }
    func recoveryURL(_ id: UUID) -> URL { folder(id).appendingPathComponent("recovery.sqlite") }
    func checkpointsFolder(_ id: UUID) -> URL { folder(id).appendingPathComponent("checkpoints", isDirectory: true) }
    func checkpointURL(_ profile: UUID, _ checkpoint: UUID) -> URL { checkpointsFolder(profile).appendingPathComponent("\(checkpoint.uuidString).sqlite") }
    private var libraryFile: URL { root.appendingPathComponent("library.json") }

    private func locked<T>(_ body: () throws -> T) rethrows -> T {
        lock.lock()
        defer { lock.unlock() }
        return try body()
    }

    static func validName(_ name: String) throws -> String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (1...60).contains(trimmed.count) else { throw StoreError.invalidName }
        return trimmed
    }

    // MARK: - Library state

    private struct LibraryState: Codable { var lastActiveProfileId: UUID? }

    public var lastActiveProfileId: UUID? {
        locked {
            guard let data = try? Data(contentsOf: libraryFile), let state = try? JSONDecoder().decode(LibraryState.self, from: data) else { return nil }
            return state.lastActiveProfileId.flatMap { FileManager.default.fileExists(atPath: saveURL($0).path) ? $0 : nil }
        }
    }

    private func setLastActive(_ id: UUID?) throws {
        try JSONEncoder().encode(LibraryState(lastActiveProfileId: id)).write(to: libraryFile, options: .atomic)
    }

    // MARK: - Profiles

    /// Every profile, most recently played first. A profile whose save cannot be opened is skipped
    /// here and reported by `damagedProfiles()`.
    public func profiles() -> [ProfileSlot] {
        locked {
            profileIds().compactMap { id -> ProfileSlot? in
                guard let db = try? database(id) else { return nil }
                return ProfileSlot(profile: db.profile, summary: try? db.summary(), checkpointCount: checkpointIds(id).count)
            }.sorted { $0.profile.lastPlayedAt > $1.profile.lastPlayedAt }
        }
    }

    /// Profile folders whose save fails to open, with the reason.
    public func damagedProfiles() -> [(id: UUID, problem: String)] {
        locked {
            profileIds().compactMap { id in
                do { _ = try database(id); return nil } catch { return (id, String(describing: error)) }
            }
        }
    }

    private func profileIds() -> [UUID] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: profilesFolder.path)) ?? []
        return names.compactMap(UUID.init(uuidString:)).filter { FileManager.default.fileExists(atPath: saveURL($0).path) }
    }

    private func database(_ id: UUID) throws -> ProfileDatabase {
        if let session = sessions[id] { return session.database }
        return try ProfileDatabase.open(at: saveURL(id), expected: id)
    }

    /// New Game: a new profile holding `document` (the starting simulation).
    @discardableResult
    public func createProfile(name: String, document: AppDocument, now: Date = Date()) throws -> ProfileSlot {
        try locked {
            let display = try Self.validName(name)
            var doc = document
            if case .object(var profile)? = doc.raw["profile"] {
                profile["displayName"] = .string(display)
                doc.raw["profile"] = .object(profile)
            }
            doc.profile.displayName = display
            let profile = PlayerProfile(displayName: display, createdAt: now, lastPlayedAt: now, lastSavedAt: now)
            try FileManager.default.createDirectory(at: checkpointsFolder(profile.id), withIntermediateDirectories: true)
            do {
                let db = try ProfileDatabase.create(at: saveURL(profile.id), profile: profile, document: doc)
                db.connection.close()
            } catch {
                try? FileManager.default.removeItem(at: folder(profile.id))
                throw error
            }
            return ProfileSlot(profile: profile, summary: .of(doc), checkpointCount: 0)
        }
    }

    public func rename(_ id: UUID, to name: String) throws {
        try locked {
            let display = try Self.validName(name)
            let db = try database(id)
            try db.updateProfile { $0.displayName = display }
        }
    }

    /// Deletes one profile: its save, recovery copy and checkpoints. Other profiles are untouched.
    public func deleteProfile(_ id: UUID) throws {
        try locked {
            sessions[id]?.database.connection.close()
            sessions[id] = nil
            guard FileManager.default.fileExists(atPath: folder(id).path) else { throw StoreError.notFound }
            try FileManager.default.removeItem(at: folder(id))
            if lastActiveProfileId == id { try setLastActive(nil) }
        }
    }

    /// Deletes every profile and the library file.
    public func deleteEverything() throws {
        try locked {
            for session in sessions.values { session.database.connection.close() }
            sessions = [:]
            try? FileManager.default.removeItem(at: profilesFolder)
            try? FileManager.default.removeItem(at: libraryFile)
            try FileManager.default.createDirectory(at: profilesFolder, withIntermediateDirectories: true)
        }
    }

    /// Opens a profile to play: checks the file and the ledger, keeps a recovery copy, and records
    /// it as last played. A failed check throws `StoreError.integrity` and changes nothing.
    public func open(_ id: UUID, now: Date = Date()) throws -> ProfileSession {
        try locked {
            if let session = sessions[id] { return session }
            let db = try ProfileDatabase.open(at: saveURL(id), expected: id)
            let problems = try db.verify()
            if !problems.isEmpty { throw StoreError.integrity(problems) }
            try db.copy(to: recoveryURL(id))
            try db.updateProfile { $0.lastPlayedAt = now }
            try setLastActive(id)
            let session = try ProfileSession(database: db)
            sessions[id] = session
            return session
        }
    }

    /// Closes the profile's database (switching profiles).
    public func close(_ id: UUID) {
        locked {
            sessions[id]?.database.connection.close()
            sessions[id] = nil
        }
    }

    /// Replaces a damaged save with the copy taken when the profile was last opened successfully.
    public func recoverFromLastOpen(_ id: UUID) throws {
        try locked {
            close(id)
            let recovery = try ProfileDatabase.open(at: recoveryURL(id), expected: id, readOnly: true)
            let problems = try recovery.verify()
            if !problems.isEmpty { throw StoreError.integrity(problems) }
            let temp = folder(id).appendingPathComponent("save.recovering.sqlite")
            try recovery.copy(to: temp)
            recovery.connection.close()
            for suffix in ["-wal", "-shm"] { try? FileManager.default.removeItem(atPath: saveURL(id).path + suffix) }
            // rename(2) replaces the damaged file in one step.
            guard posixRename(temp.path, saveURL(id).path) == 0 else { throw StoreError.sqlite("could not replace the damaged save (errno \(errno))") }
        }
    }

    // MARK: - Checkpoints

    private func checkpointIds(_ profile: UUID) -> [UUID] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: checkpointsFolder(profile).path)) ?? []
        return names.filter { $0.hasSuffix(".sqlite") }.compactMap { UUID(uuidString: String($0.dropLast(7))) }
    }

    private func checkpoint(from db: ProfileDatabase, id: UUID) throws -> Checkpoint {
        guard let name = try db.meta("checkpoint_name"), let created = ProfileDatabase.date(try db.meta("checkpoint_created_at")) else { throw StoreError.notAProfileDatabase }
        return Checkpoint(id: id, profileId: db.profile.id, name: name, createdAt: created, summary: try db.summary())
    }

    public func checkpoints(_ profile: UUID) -> [Checkpoint] {
        locked {
            checkpointIds(profile).compactMap { id -> Checkpoint? in
                guard let db = try? ProfileDatabase.open(at: checkpointURL(profile, id), expected: profile, readOnly: true) else { return nil }
                defer { db.connection.close() }
                return try? checkpoint(from: db, id: id)
            }.sorted { $0.createdAt > $1.createdAt }
        }
    }

    /// Saves a named copy of the profile's last committed state.
    @discardableResult
    public func createCheckpoint(_ profile: UUID, name: String, now: Date = Date()) throws -> Checkpoint {
        try locked {
            let display = try Self.validName(name)
            let db = try database(profile)
            let id = UUID()
            try FileManager.default.createDirectory(at: checkpointsFolder(profile), withIntermediateDirectories: true)
            let url = checkpointURL(profile, id)
            try db.copy(to: url)
            let copy = try ProfileDatabase.open(at: url, expected: profile)
            defer { copy.connection.close() }
            try copy.setMeta(["checkpoint_id": id.uuidString, "checkpoint_name": display, "checkpoint_created_at": ProfileDatabase.string(now)])
            return try checkpoint(from: copy, id: id)
        }
    }

    public func renameCheckpoint(_ profile: UUID, _ id: UUID, to name: String) throws {
        try locked {
            let display = try Self.validName(name)
            let db = try ProfileDatabase.open(at: checkpointURL(profile, id), expected: profile)
            defer { db.connection.close() }
            try db.setMeta(["checkpoint_name": display])
        }
    }

    public func deleteCheckpoint(_ profile: UUID, _ id: UUID) throws {
        try locked {
            let url = checkpointURL(profile, id)
            guard FileManager.default.fileExists(atPath: url.path) else { throw StoreError.notFound }
            try FileManager.default.removeItem(at: url)
        }
    }

    /// The simulation saved in a checkpoint, for previewing or exporting.
    public func checkpointDocument(_ profile: UUID, _ id: UUID) throws -> AppDocument {
        try locked {
            let db = try ProfileDatabase.open(at: checkpointURL(profile, id), expected: profile, readOnly: true)
            defer { db.connection.close() }
            return try db.load()
        }
    }

    /// Restores a checkpoint over the live save. The checkpoint is verified first; with
    /// `keepCurrentAs`, the current state is saved as a checkpoint before anything changes. The
    /// replacement is one SQLite backup step; if the result fails verification, the previous save
    /// is put back and the error is thrown.
    public func restoreCheckpoint(_ profile: UUID, _ id: UUID, keepCurrentAs: String?, now: Date = Date()) throws -> AppDocument {
        try locked {
            let source = try ProfileDatabase.open(at: checkpointURL(profile, id), expected: profile, readOnly: true)
            defer { source.connection.close() }
            let problems = try source.verify()
            if !problems.isEmpty { throw StoreError.integrity(problems) }
            if let name = keepCurrentAs { try createCheckpoint(profile, name: name, now: now) }

            let live = try database(profile)
            let current = live.profile
            let safety = folder(profile).appendingPathComponent("before-restore.sqlite")
            try live.copy(to: safety)
            defer { try? FileManager.default.removeItem(at: safety) }

            try live.replaceContents(with: source)
            try live.connection.run("DELETE FROM meta WHERE key IN ('checkpoint_id', 'checkpoint_name', 'checkpoint_created_at')")
            try live.updateProfile {
                $0.displayName = current.displayName
                $0.createdAt = current.createdAt
                $0.lastPlayedAt = now
            }
            let after = try live.verify()
            if !after.isEmpty {
                let previous = try ProfileDatabase.open(at: safety, expected: profile, readOnly: true)
                defer { previous.connection.close() }
                try live.replaceContents(with: previous)
                throw StoreError.integrity(after)
            }
            let doc = try live.load()
            try sessions[profile]?.reset(to: doc)
            return doc
        }
    }
}

/// The open profile. `save` commits the engine's new state before returning.
public final class ProfileSession: @unchecked Sendable {
    let database: ProfileDatabase
    public private(set) var document: AppDocument
    private let lock = NSLock()

    init(database: ProfileDatabase) throws {
        self.database = database
        self.document = try database.load()
    }

    public var profile: PlayerProfile { database.profile }

    /// Commits `next` (one SQL transaction). On failure nothing is written and `document` keeps
    /// the last committed state.
    public func save(_ next: AppDocument, now: Date = Date()) throws {
        lock.lock()
        defer { lock.unlock() }
        try database.save(next, previous: document, at: now)
        document = next
    }

    func reset(to doc: AppDocument) throws {
        lock.lock()
        defer { lock.unlock() }
        document = doc
    }
}
