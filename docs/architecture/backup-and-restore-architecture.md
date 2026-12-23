# Backup and restore architecture

Code: `apple/Sources/FinanceStore/Backup.swift`. Tests: `apple/Tests/FinanceStoreTests/BackupTests.swift`.

## What can be exported

One profile (with or without its checkpoints), one checkpoint, or every profile. Export uses the
system file exporter (Files, iCloud Drive, AirDrop through the share sheet). The app never uploads a
backup anywhere.

## File format (`.fsbackup`, JSON, format version 1)

```
{ "format": "finance-sandbox-backup", "formatVersion": 1, "createdAt": "...",
  "contents": "profile" | "checkpoint" | "all",
  // without a password:
  "data": { "profiles": [ { "profile": {...}, "document": {...}, "documentSha256": "...",
                            "checkpoints": [ { "id", "name", "createdAt", "document", "documentSha256" } ] } ] }
  // with a password, "data" is replaced by:
  "encryption": { "algorithm": "AES-256-GCM", "kdf": "PBKDF2-HMAC-SHA256",
                  "iterations": 600000, "salt": "<16 random bytes, base64>" },
  "payload": "<base64 of nonce ‖ ciphertext ‖ tag>" }
```

## Encryption

* Key: PBKDF2-HMAC-SHA256 (RFC 8018) over the UTF-8 password and a random 16-byte salt, 600,000
  iterations (OWASP's 2023 recommendation for PBKDF2-HMAC-SHA256), 32-byte key.
* Cipher: AES-256-GCM from CryptoKit (Apple) or swift-crypto (same API, used only for Linux CI).
  GCM is authenticated: a wrong password or any change to the ciphertext fails to open.
* The header (everything except the payload, canonical JSON with sorted keys) is the GCM additional
  authenticated data, so changing the iteration count, salt or contents type also fails.
* Each document also carries a SHA-256 digest, checked after decryption or on unencrypted files.
* PBKDF2 uses CommonCrypto's `CCKeyDerivationPBKDF` on Apple platforms (CryptoKit has no PBKDF2),
  and a portable RFC 8018 implementation over HMAC-SHA256 on Linux CI. Both are checked against the
  RFC 7914 §11 test vectors (the CommonCrypto path runs when the tests run on a Mac).
* Verified by tests: round trip, full 600,000-iteration round trip, wrong password, tampered header,
  tampered ciphertext, checksum mismatch. The app says a backup is encrypted only when the file it
  wrote has an `encryption` header.
* The password cannot be recovered. Unencrypted backups are allowed, with a warning.

## Restore

1. Read: format and version check (newer refused), password if needed, digests, document upgrades,
   ledger reconciliation. Nothing on the device changes during this step.
2. Show what is in the file. For each profile the learner picks a new profile, replace the existing
   profile (only when the id exists here), or skip.
3. Replace keeps the current progress as a checkpoint by default, then writes the restored document
   in one transaction. Restoring as new gives a new id, so a backup can be imported twice without
   colliding.

The React app's JSON export is accepted as a legacy backup (no password).
