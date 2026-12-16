fn main() {
    // Each command gets an allow-<name> permission; capabilities/default.json grants only these.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "store_read",
            "store_write",
            "store_remove",
            "session_read",
            "session_write",
            "session_clear",
            "device_platform",
        ])),
    )
    .expect("failed to run the Tauri build script");
}
