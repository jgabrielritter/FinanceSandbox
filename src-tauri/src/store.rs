//! The app's durable store on the device: one JSON file per document in the
//! app's data folder. A web view's localStorage is not meant to be an app's
//! only copy of someone's work (BACKEND-DECISION.md §8), so the shell keeps
//! the guest simulation, its backup and each account's synced copy here.
//!
//! The store holds text. Parsing and version checks stay in the app, as with
//! every other StateRepository.

use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Longest document the store accepts: far above a simulation, low enough to
/// refuse something that is clearly not one.
pub const MAX_BYTES: usize = 16 * 1024 * 1024;

pub struct FileStore {
    dir: PathBuf,
    /// One write at a time, so a write never interleaves with another to the same file.
    lock: Mutex<()>,
}

/// Why a store call failed. The message is shown to no one directly; the app
/// turns a failure into its own "could not save" notice.
#[derive(Debug, PartialEq, Eq)]
pub enum StoreError {
    BadName,
    TooLarge,
    Io(String),
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::BadName => write!(f, "That is not a document name the app uses."),
            StoreError::TooLarge => write!(f, "The document is larger than the app ever saves."),
            StoreError::Io(message) => write!(f, "The device could not read or write the app's data: {message}"),
        }
    }
}

impl From<std::io::Error> for StoreError {
    fn from(error: std::io::Error) -> Self {
        StoreError::Io(error.to_string())
    }
}

/// Names are chosen by the app (`state`, `state-backup`, `sync-<user id>`).
/// Lower-case letters, digits and hyphens only, so a name can never reach
/// outside the folder or collide with the temporary files.
pub fn valid_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 100
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

impl FileStore {
    pub fn new(dir: PathBuf) -> Self {
        FileStore {
            dir,
            lock: Mutex::new(()),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn path(&self, name: &str) -> Result<PathBuf, StoreError> {
        if !valid_name(name) {
            return Err(StoreError::BadName);
        }
        Ok(self.dir.join(format!("{name}.json")))
    }

    pub fn read(&self, name: &str) -> Result<Option<String>, StoreError> {
        let path = self.path(name)?;
        match fs::read(&path) {
            // Bytes that are not UTF-8 are handed back as-is (lossily) so the app
            // can keep them as an unreadable-data backup rather than lose them.
            Ok(bytes) => {
                Ok(Some(String::from_utf8(bytes).unwrap_or_else(|e| {
                    String::from_utf8_lossy(e.as_bytes()).into_owned()
                })))
            }
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    /// Writes the whole document or nothing: the text goes to a temporary file,
    /// is flushed to disk, and then replaces the old file in one rename. A crash
    /// or power loss leaves either the old document or the new one.
    pub fn write(&self, name: &str, text: &str) -> Result<(), StoreError> {
        let path = self.path(name)?;
        if text.len() > MAX_BYTES {
            return Err(StoreError::TooLarge);
        }
        let _guard = self.lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        fs::create_dir_all(&self.dir)?;
        let temporary = self.dir.join(format!("{name}.json.tmp"));
        {
            let mut file = File::create(&temporary)?;
            file.write_all(text.as_bytes())?;
            file.sync_all()?;
        }
        if let Err(error) = fs::rename(&temporary, &path) {
            let _ = fs::remove_file(&temporary);
            return Err(error.into());
        }
        sync_dir(&self.dir);
        Ok(())
    }

    pub fn remove(&self, name: &str) -> Result<(), StoreError> {
        let path = self.path(name)?;
        let _guard = self.lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        match fs::remove_file(&path) {
            Ok(()) => {
                sync_dir(&self.dir);
                Ok(())
            }
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.into()),
        }
    }
}

/// Makes the rename itself durable where the system allows it (Apple platforms
/// and Linux). Windows has no directory handle to flush; its rename is already
/// journaled by NTFS.
fn sync_dir(dir: &Path) {
    #[cfg(unix)]
    if let Ok(handle) = File::open(dir) {
        let _ = handle.sync_all();
    }
    #[cfg(not(unix))]
    let _ = dir;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (FileStore, PathBuf) {
        let dir = std::env::temp_dir().join(format!("fs-store-test-{}-{}", std::process::id(), unique()));
        (FileStore::new(dir.clone()), dir)
    }

    fn unique() -> u64 {
        use std::sync::atomic::{AtomicU64, Ordering};
        static NEXT: AtomicU64 = AtomicU64::new(0);
        NEXT.fetch_add(1, Ordering::Relaxed)
    }

    #[test]
    fn a_missing_document_reads_as_none_and_creates_nothing() {
        let (store, dir) = store();
        assert_eq!(store.read("state"), Ok(None));
        assert!(!dir.exists());
    }

    #[test]
    fn writes_replace_the_whole_document_and_leave_no_temporary_file() {
        let (store, dir) = store();
        store.write("state", "{\"a\":1}").unwrap();
        store.write("state", "{\"a\":2,\"text\":\"é\"}").unwrap();
        assert_eq!(store.read("state"), Ok(Some("{\"a\":2,\"text\":\"é\"}".to_string())));
        let files: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(files, vec!["state.json".to_string()]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn documents_are_separate_and_remove_is_idempotent() {
        let (store, dir) = store();
        store.write("state", "guest").unwrap();
        store
            .write("sync-0b5e4f1c-8d2a-4c3e-9f10-2a3b4c5d6e7f", "account")
            .unwrap();
        store.remove("state").unwrap();
        store.remove("state").unwrap();
        assert_eq!(store.read("state"), Ok(None));
        assert_eq!(
            store.read("sync-0b5e4f1c-8d2a-4c3e-9f10-2a3b4c5d6e7f"),
            Ok(Some("account".to_string()))
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn names_that_could_leave_the_folder_or_hit_a_temporary_file_are_refused() {
        let (store, _dir) = store();
        for name in [
            "",
            "../state",
            "state/../../x",
            "State",
            "state.json",
            "state.json.tmp",
            "-state",
            ".hidden",
            "a b",
            "/etc/passwd",
            "c:\\x",
        ] {
            assert_eq!(store.write(name, "x"), Err(StoreError::BadName), "{name}");
            assert_eq!(store.read(name), Err(StoreError::BadName), "{name}");
            assert_eq!(store.remove(name), Err(StoreError::BadName), "{name}");
        }
        assert!(!valid_name(&"a".repeat(101)));
        assert!(valid_name(&"a".repeat(100)));
    }

    #[test]
    fn a_document_larger_than_the_limit_is_refused_and_the_old_one_kept() {
        let (store, dir) = store();
        store.write("state", "old").unwrap();
        assert_eq!(
            store.write("state", &"x".repeat(MAX_BYTES + 1)),
            Err(StoreError::TooLarge)
        );
        assert_eq!(store.read("state"), Ok(Some("old".to_string())));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn bytes_that_are_not_utf8_are_handed_back_rather_than_lost() {
        let (store, dir) = store();
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("state.json"), [b'{', 0xff, b'}']).unwrap();
        assert_eq!(store.read("state"), Ok(Some("{\u{fffd}}".to_string())));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_leftover_temporary_file_from_a_crash_does_not_change_what_is_read() {
        let (store, dir) = store();
        store.write("state", "saved").unwrap();
        fs::write(dir.join("state.json.tmp"), "half-writ").unwrap();
        assert_eq!(store.read("state"), Ok(Some("saved".to_string())));
        store.write("state", "next").unwrap();
        assert_eq!(store.read("state"), Ok(Some("next".to_string())));
        assert!(!dir.join("state.json.tmp").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
