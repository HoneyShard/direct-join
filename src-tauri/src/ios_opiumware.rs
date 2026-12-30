//! Opiumware for iOS: its folders inside a profile and the license key shared by all profiles.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

use crate::workspace::{ClientKind, Kind};

/// Name of the preset client, IPAs installed as it have to contain Opiumware.
pub const CLIENT_NAME: &str = "iOS Opiumware";
/// Where Opiumware keeps the key inside its workspace.
pub const LICENSE_FILE: &str = "OpiumwareIOS-license.key";
const LICENSE_FOLDER: &str = "opiumware";
/// The global key inside the app data directory.
const GLOBAL_KEY_FILE: &str = "opiumware-ios.key";

/// Whether a converted app contains Opiumware, whatever name it was installed as.
pub fn is_opiumware(app: &Path) -> bool {
    fs::read_dir(app.join("Frameworks")).is_ok_and(|entries| {
        entries.flatten().any(|entry| {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            name.contains("opiumware")
        })
    })
}

fn validate_key(key: &str) -> Result<&str, String> {
    let key = key.trim();
    if key.len() > 512 || !key.chars().all(|c| c.is_ascii_graphic()) {
        return Err("This does not look like a license key, it must be a single line without spaces.".into());
    }
    Ok(key)
}

fn read_global(data: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(data.join(GLOBAL_KEY_FILE)) {
        Ok(key) => Ok(Some(key.trim().to_string()).filter(|key| !key.is_empty())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("Failed to read the Opiumware key: {}", e)),
    }
}

/// Stores the global key readable by the user only, an empty one removes it.
fn write_global(data: &Path, key: &str) -> Result<(), String> {
    let key = validate_key(key)?;
    let path = data.join(GLOBAL_KEY_FILE);
    if key.is_empty() {
        return match fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        };
    }
    fs::create_dir_all(data).map_err(|e| e.to_string())?;
    write_private(&path, key)
}

fn write_private(path: &Path, contents: &str) -> Result<(), String> {
    let mut file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| e.to_string())?;
    // The mode above only applies to new files
    file.set_permissions(fs::Permissions::from_mode(0o600))
        .map_err(|e| e.to_string())?;
    file.write_all(contents.as_bytes())
        .map_err(|e| e.to_string())
}

fn license_path(home: &Path) -> PathBuf {
    home.join(ClientKind::OpiumwareIos.folder(Kind::Workspace))
        .join(LICENSE_FOLDER)
        .join(LICENSE_FILE)
}

/// Creates the Opiumware folders of a profile and hands it the global key.
/// Without a global key, the profile keeps the one entered in the client.
pub fn prepare(data: &Path, home: &Path) -> Result<(), String> {
    for kind in [Kind::Autoexec, Kind::Workspace] {
        fs::create_dir_all(home.join(ClientKind::OpiumwareIos.folder(kind)))
            .map_err(|e| e.to_string())?;
    }

    let Some(key) = read_global(data)? else {
        return Ok(());
    };
    let path = license_path(home);
    if fs::read_to_string(&path).is_ok_and(|current| current.trim() == key) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    write_private(&path, &key).map_err(|e| format!("Failed to set the Opiumware key: {}", e))
}

fn data_dir(app_handle: &AppHandle) -> Result<PathBuf, String> {
    app_handle.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn has_opiumware_ios_key(app_handle: AppHandle) -> Result<bool, String> {
    Ok(read_global(&data_dir(&app_handle)?)?.is_some())
}

#[tauri::command]
pub fn set_opiumware_ios_key(app_handle: AppHandle, key: String) -> Result<(), String> {
    write_global(&data_dir(&app_handle)?, &key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_key() {
        let data = std::env::temp_dir().join(format!("raptor-key-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        let home = data.join("environments/a");
        let license =
            home.join("Documents/Opiumware/workspace/opiumware/OpiumwareIOS-license.key");

        // Without a global key the profile's own key stays
        prepare(&data, &home).unwrap();
        assert!(!license.exists());
        fs::create_dir_all(license.parent().unwrap()).unwrap();
        fs::write(&license, "own").unwrap();
        prepare(&data, &home).unwrap();
        assert_eq!(fs::read_to_string(&license).unwrap(), "own");

        write_global(&data, " abc-DEF-123\n").unwrap();
        prepare(&data, &home).unwrap();
        assert_eq!(fs::read_to_string(&license).unwrap(), "abc-DEF-123");
        let mode = fs::metadata(data.join(GLOBAL_KEY_FILE)).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);

        assert!(write_global(&data, "two words").is_err());
        write_global(&data, "").unwrap();
        write_global(&data, "").unwrap();
        assert_eq!(read_global(&data).unwrap(), None);
        fs::remove_dir_all(&data).unwrap();
    }
}
