//! The signed-in session (token, user id, email) lives in the OS credential
//! store, never in the web view's storage: Keychain on macOS and iOS,
//! Credential Manager on Windows (see `platform_secrets` for development
//! builds elsewhere). The app hands over and gets back the same JSON text it
//! would otherwise have kept in localStorage.

use std::path::PathBuf;
use std::sync::Mutex;

/// The credential store, behind a trait so the logic around it can be tested
/// without touching the real keychain.
pub trait SecretStore: Send + Sync {
    fn get(&self) -> Result<Option<String>, String>;
    fn set(&self, value: &str) -> Result<(), String>;
    fn delete(&self) -> Result<(), String>;
}

/// The longest session text accepted; a session is about 200 bytes. Windows
/// Credential Manager stores at most 2,560 bytes.
pub const MAX_SESSION_BYTES: usize = 2048;

/// The platform's credential store for this app's session item.
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "windows"))]
pub fn platform_secrets(identifier: &str, _data_dir: &std::path::Path) -> Box<dyn SecretStore> {
    Box::new(keyring_store::KeyringSecrets::new(identifier))
}

/// Linux and other systems are for development and the shell's end-to-end
/// test only, never a release: the session is kept in a file only its owner
/// can read, in the app's data folder. (The Linux kernel keyring was tried,
/// but its per-thread and persistent keyrings made a removed session come back
/// in a later launch.)
#[cfg(not(any(target_os = "macos", target_os = "ios", target_os = "windows")))]
pub fn platform_secrets(_identifier: &str, data_dir: &std::path::Path) -> Box<dyn SecretStore> {
    Box::new(DevFileSecrets {
        path: data_dir.join("development-session.json"),
    })
}

#[cfg(any(target_os = "macos", target_os = "ios", target_os = "windows"))]
mod keyring_store {
    use super::SecretStore;

    pub struct KeyringSecrets {
        service: String,
    }

    impl KeyringSecrets {
        /// `service` is the app's bundle identifier, so the item is named after the app.
        pub fn new(service: &str) -> Self {
            KeyringSecrets {
                service: service.to_string(),
            }
        }

        fn entry(&self) -> Result<keyring::Entry, String> {
            keyring::Entry::new(&self.service, "session").map_err(describe)
        }
    }

    fn describe(error: keyring::Error) -> String {
        format!("The device's credential store refused the request: {error}")
    }

    impl SecretStore for KeyringSecrets {
        fn get(&self) -> Result<Option<String>, String> {
            match self.entry()?.get_password() {
                Ok(value) => Ok(Some(value)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(error) => Err(describe(error)),
            }
        }

        fn set(&self, value: &str) -> Result<(), String> {
            self.entry()?.set_password(value).map_err(describe)
        }

        fn delete(&self) -> Result<(), String> {
            match self.entry()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(error) => Err(describe(error)),
            }
        }
    }
}

/// See `platform_secrets`: development builds on Linux only.
pub struct DevFileSecrets {
    path: PathBuf,
}

impl SecretStore for DevFileSecrets {
    fn get(&self) -> Result<Option<String>, String> {
        match std::fs::read_to_string(&self.path) {
            Ok(text) => Ok(Some(text)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    fn set(&self, value: &str) -> Result<(), String> {
        use std::io::Write;
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let mut file = options.open(&self.path).map_err(|e| e.to_string())?;
        file.write_all(value.as_bytes()).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())
    }

    fn delete(&self) -> Result<(), String> {
        match std::fs::remove_file(&self.path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// The session commands' state: the credential store, plus the check for a
/// session left by an earlier install, made once before the first use.
pub struct Sessions {
    secrets: Box<dyn SecretStore>,
    data_dir: PathBuf,
    install_checked: Mutex<bool>,
}

impl Sessions {
    pub fn new(secrets: Box<dyn SecretStore>, data_dir: PathBuf) -> Self {
        Sessions {
            secrets,
            data_dir,
            install_checked: Mutex::new(false),
        }
    }

    pub fn read(&self) -> Result<Option<String>, String> {
        self.check_install()?;
        self.secrets.get()
    }

    pub fn write(&self, text: &str) -> Result<(), String> {
        if text.is_empty() || text.len() > MAX_SESSION_BYTES {
            return Err("That is not a session the app saves.".to_string());
        }
        self.check_install()?;
        self.secrets.set(text)
    }

    pub fn clear(&self) -> Result<(), String> {
        self.check_install()?;
        self.secrets.delete()
    }

    /// Keychain items outlive the app on iPhone and iPad: deleting and
    /// reinstalling it would otherwise open still signed in, with none of the
    /// device's data. The first use in an install (no marker in the app's data
    /// folder, which iOS deletes with the app) removes any session left from
    /// before, then writes the marker. On a desktop the data folder usually
    /// stays after an uninstall, and so does the session, as with most desktop
    /// apps.
    ///
    /// This runs in the commands rather than at startup: on Linux (development
    /// only) the kernel keyring seen from the startup hook's thread is not the
    /// one the commands see, so a check there missed the session.
    fn check_install(&self) -> Result<(), String> {
        let mut checked = self
            .install_checked
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if *checked {
            return Ok(());
        }
        let marker = self.data_dir.join(".installed");
        if !marker.exists() {
            self.secrets.delete()?;
            std::fs::create_dir_all(&self.data_dir).map_err(|e| e.to_string())?;
            std::fs::write(&marker, b"").map_err(|e| e.to_string())?;
        }
        *checked = true;
        Ok(())
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::Mutex;

    #[derive(Default)]
    pub struct MemorySecrets(pub Mutex<Option<String>>);

    impl SecretStore for MemorySecrets {
        fn get(&self) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn set(&self, value: &str) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(value.to_string());
            Ok(())
        }
        fn delete(&self) -> Result<(), String> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
    }

    fn temp_dir() -> std::path::PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static NEXT: AtomicU64 = AtomicU64::new(0);
        std::env::temp_dir().join(format!(
            "fs-session-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ))
    }

    fn sessions(initial: Option<&str>) -> (Sessions, std::path::PathBuf) {
        let dir = temp_dir();
        let secrets = MemorySecrets(Mutex::new(initial.map(str::to_string)));
        (Sessions::new(Box::new(secrets), dir.clone()), dir)
    }

    #[test]
    fn empty_or_oversized_sessions_are_refused() {
        let (sessions, dir) = sessions(None);
        assert!(sessions.write("").is_err());
        assert!(sessions.write(&"x".repeat(MAX_SESSION_BYTES + 1)).is_err());
        assert_eq!(sessions.read(), Ok(None));
        sessions.write("{\"format\":1}").unwrap();
        assert_eq!(sessions.read(), Ok(Some("{\"format\":1}".to_string())));
        sessions.clear().unwrap();
        assert_eq!(sessions.read(), Ok(None));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_install_forgets_a_session_left_in_the_keychain_but_a_relaunch_keeps_it() {
        let (first_launch, dir) = sessions(Some("left from an earlier install"));
        assert_eq!(first_launch.read(), Ok(None));
        first_launch.write("signed in after install").unwrap();
        assert!(dir.join(".installed").exists());

        // The next launch: same data folder, same keychain item.
        let kept = first_launch.secrets.get().unwrap();
        let relaunch = Sessions::new(Box::new(MemorySecrets(Mutex::new(kept))), dir.clone());
        assert_eq!(relaunch.read(), Ok(Some("signed in after install".to_string())));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_development_file_store_is_private_to_its_owner_and_removable() {
        let dir = temp_dir();
        let secrets = DevFileSecrets {
            path: dir.join("development-session.json"),
        };
        assert_eq!(secrets.get(), Ok(None));
        secrets.set("one").unwrap();
        secrets.set("two").unwrap();
        assert_eq!(secrets.get(), Ok(Some("two".to_string())));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join("development-session.json"))
                .unwrap()
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        secrets.delete().unwrap();
        secrets.delete().unwrap();
        assert_eq!(secrets.get(), Ok(None));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_first_call_of_an_install_is_checked_whichever_command_it_is() {
        let (sessions, dir) = sessions(Some("left from an earlier install"));
        sessions.write("new").unwrap(); // a write first: the old item is removed, then the new one saved
        assert_eq!(sessions.read(), Ok(Some("new".to_string())));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
