import Foundation
import FinanceDomain
import FinancePersistence
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif
#if canImport(CommonCrypto)
import CommonCrypto
#endif

/// PBKDF2 with HMAC-SHA256 (RFC 8018 §5.2). Used only to turn a backup password into an AES key;
/// the iteration count is stored in the backup.
///
/// On Apple platforms this calls the operating system's `CCKeyDerivationPBKDF`, so every
/// cryptographic operation in the app (with CryptoKit's AES-GCM, HMAC and SHA-256) is provided by
/// the OS, which is what Apple's export-compliance guidance treats as needing no documentation
/// (docs/release/native-apple-release-plan.md). Elsewhere (Linux CI) the portable implementation
/// below runs; both are checked against the RFC 7914 vectors.
public enum PBKDF2 {
    public static func sha256(password: Data, salt: Data, iterations: Int, keyLength: Int = 32) -> Data {
        precondition(iterations > 0 && keyLength > 0)
        #if canImport(CommonCrypto)
        var derived = Data(count: keyLength)
        let status = derived.withUnsafeMutableBytes { out in
            password.withUnsafeBytes { pw in
                salt.withUnsafeBytes { sl in
                    CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),
                                         pw.baseAddress?.assumingMemoryBound(to: Int8.self), password.count,
                                         sl.baseAddress?.assumingMemoryBound(to: UInt8.self), salt.count,
                                         CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), UInt32(iterations),
                                         out.baseAddress?.assumingMemoryBound(to: UInt8.self), keyLength)
                }
            }
        }
        precondition(status == kCCSuccess, "PBKDF2 failed: \(status)")
        return derived
        #else
        return portable(password: password, salt: salt, iterations: iterations, keyLength: keyLength)
        #endif
    }

    /// RFC 8018 PBKDF2 over HMAC-SHA256, for platforms without CommonCrypto.
    static func portable(password: Data, salt: Data, iterations: Int, keyLength: Int) -> Data {
        let key = SymmetricKey(data: password)
        var derived = Data()
        var block: UInt32 = 1
        while derived.count < keyLength {
            var u = Data(HMAC<SHA256>.authenticationCode(for: salt + withUnsafeBytes(of: block.bigEndian) { Data($0) }, using: key))
            var t = u
            if iterations > 1 {
                for _ in 2...iterations {
                    u = Data(HMAC<SHA256>.authenticationCode(for: u, using: key))
                    for i in 0..<t.count { t[t.startIndex + i] ^= u[u.startIndex + i] }
                }
            }
            derived.append(t)
            block += 1
        }
        return derived.prefix(keyLength)
    }
}

/// Backup files: one profile, one checkpoint, or every profile, optionally encrypted with a password.
///
/// File layout (JSON, `.fsbackup`):
///
///     { "format": "finance-sandbox-backup", "formatVersion": 1, "createdAt": "…", "contents": "profile" | "checkpoint" | "all",
///       "encryption": { "algorithm": "AES-256-GCM", "kdf": "PBKDF2-HMAC-SHA256", "iterations": 600000, "salt": "<base64>" },
///       "payload": "<base64 nonce ‖ ciphertext ‖ tag>" }            -- encrypted
///     { …same header without "encryption"…, "data": { "profiles": [ … ] } }   -- not encrypted
///
/// The header is authenticated as associated data, so changing it (for example the iteration
/// count) makes decryption fail. Each saved simulation carries a SHA-256 digest of its JSON.
public enum Backup {
    public static let format = "finance-sandbox-backup"
    public static let formatVersion = 1
    /// OWASP's 2023 recommendation for PBKDF2-HMAC-SHA256.
    public static let defaultIterations = 600_000
    public static let fileExtension = "fsbackup"

    public enum Contents: String, Codable, Sendable { case profile, checkpoint, all }

    public enum BackupError: Error, Equatable, Sendable, CustomStringConvertible {
        case notABackup
        case newerFormat(Int)
        case passwordRequired
        case wrongPasswordOrDamaged
        case damaged(String)
        case unsupportedSave(String)
        case ledgerDoesNotReconcile(String)

        public var description: String {
            switch self {
            case .notABackup: return "This file is not a Finance Sandbox backup or export."
            case .newerFormat(let v): return "This backup was made by a newer version of Finance Sandbox (backup format \(v)). Update the app to restore it."
            case .passwordRequired: return "This backup is protected with a password."
            case .wrongPasswordOrDamaged: return "The password is incorrect, or the backup file is damaged. Nothing was changed."
            case .damaged(let what): return "The backup is damaged (\(what)). Nothing was changed."
            case .unsupportedSave(let why): return "A saved simulation in this backup cannot be opened: \(why)"
            case .ledgerDoesNotReconcile(let name): return "The ledger in \(name) does not balance, so it was not restored."
            }
        }
    }

    // MARK: - Data model

    public struct CheckpointEntry: Equatable, Sendable {
        public var id: UUID
        public var name: String
        public var createdAt: Date
        public var document: AppDocument
    }

    public struct ProfileEntry: Equatable, Sendable, Identifiable {
        public var profile: PlayerProfile
        public var document: AppDocument
        public var checkpoints: [CheckpointEntry]
        /// Set when the save was upgraded from an older schema while reading.
        public var upgradedFrom: Int?
        public var id: UUID { profile.id }
    }

    public struct ReadResult: Sendable {
        public var contents: Contents
        public var createdAt: Date?
        public var encrypted: Bool
        public var profiles: [ProfileEntry]
        /// True for an export file from the earlier app (one simulation, no profile record).
        public var legacyExport: Bool
    }

    // MARK: - Writing

    static func canonical(_ value: JSONValue) throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return try encoder.encode(value)
    }

    static func digest(_ value: JSONValue) throws -> String {
        SHA256.hash(data: try canonical(value)).map { String(format: "%02x", $0) }.joined()
    }

    static func profileJSON(_ p: PlayerProfile) -> JSONValue {
        .object(["id": .string(p.id.uuidString), "displayName": .string(p.displayName), "createdAt": .string(ProfileDatabase.string(p.createdAt)),
                 "lastPlayedAt": .string(ProfileDatabase.string(p.lastPlayedAt)), "lastSavedAt": .string(ProfileDatabase.string(p.lastSavedAt))])
    }

    static func entryJSON(_ entry: ProfileEntry) throws -> JSONValue {
        let doc = JSONValue.object(try entry.document.jsonObject())
        return .object([
            "profile": profileJSON(entry.profile),
            "document": doc,
            "documentSha256": .string(try digest(doc)),
            "checkpoints": .array(try entry.checkpoints.map { c in
                let cdoc = JSONValue.object(try c.document.jsonObject())
                return .object(["id": .string(c.id.uuidString), "name": .string(c.name), "createdAt": .string(ProfileDatabase.string(c.createdAt)),
                                "document": cdoc, "documentSha256": .string(try digest(cdoc))])
            }),
        ])
    }

    /// Builds a backup file. With a password the data is sealed with AES-256-GCM under a key
    /// derived by PBKDF2-HMAC-SHA256 from the password and a random 16-byte salt.
    public static func make(_ profiles: [ProfileEntry], contents: Contents, password: String?, createdAt: Date = Date(), iterations: Int = defaultIterations) throws -> Data {
        var header: [String: JSONValue] = [
            "format": .string(format), "formatVersion": .int(formatVersion),
            "createdAt": .string(ProfileDatabase.string(createdAt)), "contents": .string(contents.rawValue),
        ]
        let data = JSONValue.object(["profiles": .array(try profiles.map(entryJSON))])
        var file = header
        if let password, !password.isEmpty {
            var salt = Data(count: 16)
            var generator = SystemRandomNumberGenerator()
            for i in salt.indices { salt[i] = UInt8.random(in: .min ... .max, using: &generator) }
            header["encryption"] = .object(["algorithm": .string("AES-256-GCM"), "kdf": .string("PBKDF2-HMAC-SHA256"), "iterations": .int(iterations), "salt": .string(salt.base64EncodedString())])
            let key = SymmetricKey(data: PBKDF2.sha256(password: Data(password.utf8), salt: salt, iterations: iterations))
            let sealed = try AES.GCM.seal(try canonical(data), using: key, authenticating: try canonical(.object(header)))
            guard let combined = sealed.combined else { throw BackupError.damaged("sealing failed") }
            file = header
            file["payload"] = .string(combined.base64EncodedString())
        } else {
            file["data"] = data
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        return try encoder.encode(JSONValue.object(file))
    }

    // MARK: - Reading

    /// What a file holds, without changing anything: true when it needs a password.
    public static func needsPassword(_ data: Data) -> Bool {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { return false }
        return json["format"]?.stringValue == format && json["encryption"] != nil
    }

    /// Reads and checks a backup (or an export from the earlier app): format, version, password,
    /// digests, schema upgrades and ledger reconciliation. Changes nothing on the device.
    public static func read(_ data: Data, password: String?, now: String) throws -> ReadResult {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data), case .object(let file) = json else { throw BackupError.notABackup }
        guard file["format"]?.stringValue == format else { return try readLegacy(data, now: now) }
        guard let version = file["formatVersion"]?.intValue else { throw BackupError.notABackup }
        if version > formatVersion { throw BackupError.newerFormat(version) }
        guard let contents = file["contents"]?.stringValue.flatMap(Contents.init(rawValue:)) else { throw BackupError.notABackup }

        let payload: JSONValue
        let encrypted = file["encryption"] != nil
        if case .object(let encryption)? = file["encryption"] {
            guard let password, !password.isEmpty else { throw BackupError.passwordRequired }
            guard encryption["algorithm"]?.stringValue == "AES-256-GCM", encryption["kdf"]?.stringValue == "PBKDF2-HMAC-SHA256",
                  let iterations = encryption["iterations"]?.intValue, (1...10_000_000).contains(iterations),
                  let salt = encryption["salt"]?.stringValue.flatMap({ Data(base64Encoded: $0) }),
                  let sealedData = file["payload"]?.stringValue.flatMap({ Data(base64Encoded: $0) }) else { throw BackupError.damaged("encryption header") }
            var header = file
            header["payload"] = nil
            let key = SymmetricKey(data: PBKDF2.sha256(password: Data(password.utf8), salt: salt, iterations: iterations))
            let plain: Data
            do {
                plain = try AES.GCM.open(try AES.GCM.SealedBox(combined: sealedData), using: key, authenticating: try canonical(.object(header)))
            } catch {
                throw BackupError.wrongPasswordOrDamaged
            }
            guard let decoded = try? JSONDecoder().decode(JSONValue.self, from: plain) else { throw BackupError.damaged("contents") }
            payload = decoded
        } else {
            guard let data = file["data"] else { throw BackupError.damaged("no contents") }
            payload = data
        }

        var profiles: [ProfileEntry] = []
        for entry in payload["profiles"]?.arrayValue ?? [] {
            guard let p = entry["profile"], let id = p["id"]?.stringValue.flatMap(UUID.init(uuidString:)), let name = p["displayName"]?.stringValue,
                  let created = ProfileDatabase.date(p["createdAt"]?.stringValue), let played = ProfileDatabase.date(p["lastPlayedAt"]?.stringValue),
                  let saved = ProfileDatabase.date(p["lastSavedAt"]?.stringValue) else { throw BackupError.damaged("profile record") }
            let (document, upgraded) = try checkedDocument(entry["document"], digest: entry["documentSha256"]?.stringValue, name: name, now: now)
            var checkpoints: [CheckpointEntry] = []
            for c in entry["checkpoints"]?.arrayValue ?? [] {
                guard let cid = c["id"]?.stringValue.flatMap(UUID.init(uuidString:)), let cname = c["name"]?.stringValue,
                      let ccreated = ProfileDatabase.date(c["createdAt"]?.stringValue) else { throw BackupError.damaged("checkpoint record") }
                let (cdoc, _) = try checkedDocument(c["document"], digest: c["documentSha256"]?.stringValue, name: "\(name) / \(cname)", now: now)
                checkpoints.append(CheckpointEntry(id: cid, name: cname, createdAt: ccreated, document: cdoc))
            }
            profiles.append(ProfileEntry(profile: PlayerProfile(id: id, displayName: name, createdAt: created, lastPlayedAt: played, lastSavedAt: saved), document: document, checkpoints: checkpoints, upgradedFrom: upgraded))
        }
        if profiles.isEmpty { throw BackupError.damaged("no profiles") }
        return ReadResult(contents: contents, createdAt: ProfileDatabase.date(file["createdAt"]?.stringValue), encrypted: encrypted, profiles: profiles, legacyExport: false)
    }

    static func checkedDocument(_ value: JSONValue?, digest expected: String?, name: String, now: String) throws -> (AppDocument, Int?) {
        guard let value else { throw BackupError.damaged("missing simulation") }
        if let expected, try digest(value) != expected { throw BackupError.damaged("checksum of \(name)") }
        let (doc, upgradedFrom) = try upgrade(value, now: now)
        if !Ledger.reconcile(doc.ledger).ok { throw BackupError.ledgerDoesNotReconcile(name) }
        return (doc, upgradedFrom)
    }

    static func upgrade(_ value: JSONValue, now: String) throws -> (AppDocument, Int?) {
        switch DocumentMigrations.migrate(value, now: now) {
        case .current(let raw):
            do { return (try AppDocument(raw: raw), nil) } catch { throw BackupError.unsupportedSave(String(describing: error)) }
        case .migrated(let raw, let from, _):
            do { return (try AppDocument(raw: raw), from) } catch { throw BackupError.unsupportedSave(String(describing: error)) }
        case .newer(let version): throw BackupError.unsupportedSave("it was saved by a newer version (schema \(version))")
        case .unrecognized: throw BackupError.notABackup
        case .failed(_, let at, let message): throw BackupError.unsupportedSave("upgrade to version \(at) failed: \(message)")
        }
    }

    /// An export from the earlier app (`{notice, exportedAt, reconciliation, state}`, the same file the
    /// server's export gives a signed-in learner) or a bare saved document.
    static func readLegacy(_ data: Data, now: String) throws -> ReadResult {
        guard let json = try? JSONDecoder().decode(JSONValue.self, from: data) else { throw BackupError.notABackup }
        var state = json["state"] ?? json
        if let stored = json["storedDocument"]?.stringValue, let parsed = try? JSONDecoder().decode(JSONValue.self, from: Data(stored.utf8)) { state = parsed }
        guard state["schemaVersion"] != nil, state["ledger"] != nil else { throw BackupError.notABackup }
        let (doc, upgraded) = try upgrade(state, now: now)
        if !Ledger.reconcile(doc.ledger).ok { throw BackupError.ledgerDoesNotReconcile(doc.profile.displayName) }
        let date = ProfileDatabase.date(json["exportedAt"]?.stringValue) ?? Date()
        let name = doc.profile.displayName.isEmpty ? "Imported journey" : doc.profile.displayName
        let profile = PlayerProfile(displayName: String(name.prefix(60)), createdAt: date, lastPlayedAt: date, lastSavedAt: date)
        return ReadResult(contents: .profile, createdAt: date, encrypted: false, profiles: [ProfileEntry(profile: profile, document: doc, checkpoints: [], upgradedFrom: upgraded)], legacyExport: true)
    }
}

// MARK: - Library integration

extension ProfileLibrary {
    func entry(_ id: UUID, includeCheckpoints: Bool) throws -> Backup.ProfileEntry {
        let db = try ProfileDatabase.open(at: saveURL(id), expected: id, readOnly: true)
        defer { db.connection.close() }
        let checkpoints = includeCheckpoints ? try self.checkpoints(id).map { c in
            Backup.CheckpointEntry(id: c.id, name: c.name, createdAt: c.createdAt, document: try checkpointDocument(id, c.id))
        } : []
        return Backup.ProfileEntry(profile: db.profile, document: try db.load(), checkpoints: checkpoints, upgradedFrom: nil)
    }

    /// One profile's last committed save, optionally with its checkpoints.
    public func exportProfile(_ id: UUID, includeCheckpoints: Bool, password: String?, now: Date = Date(), iterations: Int = Backup.defaultIterations) throws -> Data {
        try Backup.make([try entry(id, includeCheckpoints: includeCheckpoints)], contents: .profile, password: password, createdAt: now, iterations: iterations)
    }

    /// One checkpoint, restorable as its own profile.
    public func exportCheckpoint(_ profile: UUID, _ checkpoint: UUID, password: String?, now: Date = Date(), iterations: Int = Backup.defaultIterations) throws -> Data {
        guard let c = checkpoints(profile).first(where: { $0.id == checkpoint }) else { throw StoreError.notFound }
        let base = try entry(profile, includeCheckpoints: false)
        var p = base.profile
        p.displayName = String("\(p.displayName) – \(c.name)".prefix(60))
        return try Backup.make([Backup.ProfileEntry(profile: p, document: try checkpointDocument(profile, checkpoint), checkpoints: [], upgradedFrom: nil)],
                               contents: .checkpoint, password: password, createdAt: now, iterations: iterations)
    }

    /// Every profile with its checkpoints.
    public func exportAll(password: String?, now: Date = Date(), iterations: Int = Backup.defaultIterations) throws -> Data {
        try Backup.make(try profiles().map { try entry($0.id, includeCheckpoints: true) }, contents: .all, password: password, createdAt: now, iterations: iterations)
    }

    /// True when a profile with this id already exists here (restoring would need a choice).
    public func exists(_ id: UUID) -> Bool { FileManager.default.fileExists(atPath: saveURL(id).path) }

    public enum RestoreMode: Sendable, Equatable {
        /// A new, separate profile (new id), optionally renamed.
        case asNewProfile(name: String?)
        /// Replace an existing profile's save. `keepCurrentAs` saves the current state as a checkpoint first.
        case replace(UUID, keepCurrentAs: String?)
    }

    /// Restores one profile from a backup that `Backup.read` already checked.
    @discardableResult
    public func restore(_ entry: Backup.ProfileEntry, mode: RestoreMode, now: Date = Date()) throws -> ProfileSlot {
        switch mode {
        case .asNewProfile(let name):
            let slot = try createProfile(name: name ?? entry.profile.displayName, document: entry.document, now: now)
            try addCheckpoints(entry.checkpoints, to: slot.id)
            return profiles().first { $0.id == slot.id } ?? slot
        case .replace(let target, let keepCurrentAs):
            let session = try open(target, now: now)
            if let keep = keepCurrentAs { try createCheckpoint(target, name: keep, now: now) }
            let temp = folder(target).appendingPathComponent("restoring.sqlite")
            try? FileManager.default.removeItem(at: temp)
            defer { try? FileManager.default.removeItem(at: temp) }
            var profile = session.profile
            profile.lastSavedAt = now
            profile.lastPlayedAt = now
            let incoming = try ProfileDatabase.create(at: temp, profile: profile, document: entry.document)
            defer { incoming.connection.close() }
            let problems = try incoming.verify()
            if !problems.isEmpty { throw StoreError.integrity(problems) }
            try session.database.replaceContents(with: incoming)
            try session.reset(to: try session.database.load())
            try addCheckpoints(entry.checkpoints, to: target)
            return profiles().first { $0.id == target } ?? ProfileSlot(profile: profile, summary: .of(entry.document), checkpointCount: 0)
        }
    }

    private func addCheckpoints(_ checkpoints: [Backup.CheckpointEntry], to profile: UUID) throws {
        guard !checkpoints.isEmpty else { return }
        let owner = try ProfileDatabase.open(at: saveURL(profile), expected: profile, readOnly: true).profile
        try FileManager.default.createDirectory(at: checkpointsFolder(profile), withIntermediateDirectories: true)
        for c in checkpoints {
            let id = UUID()
            let db = try ProfileDatabase.create(at: checkpointURL(profile, id), profile: owner, document: c.document)
            try db.setMeta(["checkpoint_id": id.uuidString, "checkpoint_name": c.name, "checkpoint_created_at": ProfileDatabase.string(c.createdAt)])
            db.connection.close()
        }
    }
}
