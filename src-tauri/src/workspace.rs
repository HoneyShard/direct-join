use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

use crate::ios_opiumware::{self, LICENSE_FILE};

/// Safety backups taken before overriding are pruned beyond this many.
const AUTO_BACKUP_LIMIT: usize = 20;
/// Scripts can create this file in the client workspace to pause auto relaunch.
const RELAUNCH_FLAG_FILE: &str = "RAPTOR_FLAG.txt";

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub enum ClientKind {
    MacSploit,
    Opiumware,
    #[serde(rename = "iOS Opiumware")]
    OpiumwareIos,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Autoexec,
    Workspace,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Autoexec => "autoexec",
            Kind::Workspace => "workspace",
        }
    }
}

impl ClientKind {
    /// Folder inside a profile environment (its fake $HOME).
    pub fn folder(self, kind: Kind) -> PathBuf {
        match (self, kind) {
            (ClientKind::MacSploit, Kind::Autoexec) => {
                Path::new("Documents").join("Macsploit Automatic Execution")
            }
            (ClientKind::MacSploit, Kind::Workspace) => {
                Path::new("Documents").join("Macsploit Workspace")
            }
            (ClientKind::Opiumware, Kind::Autoexec) => Path::new("Opiumware").join("autoexec"),
            (ClientKind::Opiumware, Kind::Workspace) => Path::new("Opiumware").join("workspace"),
            (ClientKind::OpiumwareIos, kind) => {
                Path::new("Documents").join("Opiumware").join(kind.name())
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupMeta {
    pub id: String,
    pub name: String,
    pub client: ClientKind,
    pub kinds: Vec<Kind>,
    /// Unix epoch milliseconds
    pub created_at: u64,
    pub source_profile_id: String,
    pub auto: bool,
    pub files: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncResult {
    pub targets: u32,
    pub files: u64,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn env_dir(data: &Path, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err(format!("Invalid profile id '{}'.", id));
    }
    let dir = data.join("environments").join(id);
    if !dir.is_dir() {
        return Err(format!(
            "Profile folder for '{}' does not exist. Please delete and create the profile again.",
            id
        ));
    }
    Ok(dir)
}

fn backups_dir(data: &Path) -> PathBuf {
    data.join("backups")
}

/// Recursively copies `src` into `dst`, skipping symlinks, Finder junk and license keys.
fn copy_dir(src: &Path, dst: &Path, files: &mut u64) -> io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        if name == ".DS_Store" || name == LICENSE_FILE {
            continue;
        }

        let file_type = entry.file_type()?;
        let target = dst.join(&name);
        if file_type.is_dir() {
            copy_dir(&entry.path(), &target, files)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target)?;
            *files += 1;
        }
    }
    Ok(())
}

/// Empties `dir` without removing it. License keys (and the folders holding them)
/// stay, they belong to the profile. Returns whether anything was kept.
fn clear_dir(dir: &Path) -> io::Result<bool> {
    if !dir.exists() {
        return Ok(false);
    }
    let mut kept = false;
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            if clear_dir(&entry.path())? {
                kept = true;
            } else {
                fs::remove_dir(entry.path())?;
            }
        } else if entry.file_name() == LICENSE_FILE {
            kept = true;
        } else {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(kept)
}

/// `replace` mirrors `src` onto `dst`; otherwise files are merged over what is already there.
fn sync_dir(src: &Path, dst: &Path, replace: bool, files: &mut u64) -> Result<(), String> {
    if replace {
        clear_dir(dst).map_err(|e| e.to_string())?;
    }
    if src.is_dir() {
        copy_dir(src, dst, files).map_err(|e| e.to_string())?;
    } else {
        fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn read_meta(dir: &Path) -> Option<BackupMeta> {
    let contents = fs::read_to_string(dir.join("meta.json")).ok()?;
    serde_json::from_str(&contents).ok()
}

fn list_backups_in(data: &Path) -> Vec<BackupMeta> {
    let mut backups: Vec<BackupMeta> = fs::read_dir(backups_dir(data))
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|entry| read_meta(&entry.path()))
                .collect()
        })
        .unwrap_or_default();
    backups.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    backups
}

fn prune_auto_backups(data: &Path) {
    let autos = list_backups_in(data)
        .into_iter()
        .filter(|backup| backup.auto)
        .skip(AUTO_BACKUP_LIMIT);
    for backup in autos {
        let _ = fs::remove_dir_all(backups_dir(data).join(&backup.id));
    }
}

/// Returns `None` when none of the requested folders exist (nothing to back up).
fn create_backup(
    data: &Path,
    profile_id: &str,
    client: ClientKind,
    kinds: &[Kind],
    name: String,
    auto: bool,
) -> Result<Option<BackupMeta>, String> {
    let env = env_dir(data, profile_id)?;

    let mut id = now_millis().to_string();
    while backups_dir(data).join(&id).exists() {
        id.push('x');
    }
    let dir = backups_dir(data).join(&id);

    let mut files = 0;
    let mut saved = vec![];
    for &kind in kinds {
        let src = env.join(client.folder(kind));
        if !src.is_dir() {
            continue;
        }
        if let Err(err) = copy_dir(&src, &dir.join(kind.name()), &mut files) {
            let _ = fs::remove_dir_all(&dir);
            return Err(err.to_string());
        }
        saved.push(kind);
    }

    if saved.is_empty() {
        let _ = fs::remove_dir_all(&dir);
        return Ok(None);
    }

    let meta = BackupMeta {
        id,
        name,
        client,
        kinds: saved,
        created_at: now_millis(),
        source_profile_id: profile_id.to_string(),
        auto,
        files,
    };
    let contents = serde_json::to_string(&meta).map_err(|e| e.to_string())?;
    fs::write(dir.join("meta.json"), contents).map_err(|e| e.to_string())?;

    if auto {
        prune_auto_backups(data);
    }
    Ok(Some(meta))
}

fn sync(
    data: &Path,
    source: &str,
    targets: &[String],
    client: ClientKind,
    kinds: &[Kind],
    replace: bool,
    backup_first: bool,
) -> Result<SyncResult, String> {
    if kinds.is_empty() {
        return Err("Select autoexec, workspace or both.".into());
    }
    let source_env = env_dir(data, source)?;

    let mut result = SyncResult { targets: 0, files: 0 };
    for target in targets.iter().filter(|target| *target != source) {
        let target_env = env_dir(data, target)?;
        if replace && backup_first {
            create_backup(data, target, client, kinds, "Before override".into(), true)?;
        }
        for &kind in kinds {
            let folder = client.folder(kind);
            sync_dir(
                &source_env.join(&folder),
                &target_env.join(&folder),
                replace,
                &mut result.files,
            )?;
        }
        result.targets += 1;
    }

    if result.targets == 0 {
        return Err("Select at least one target profile other than the source.".into());
    }
    Ok(result)
}

fn restore(
    data: &Path,
    backup_id: &str,
    targets: &[String],
    kinds: &[Kind],
    replace: bool,
    backup_first: bool,
) -> Result<SyncResult, String> {
    if !valid_id(backup_id) {
        return Err("Invalid backup id.".into());
    }
    let dir = backups_dir(data).join(backup_id);
    let meta = read_meta(&dir).ok_or("Backup not found.")?;

    let kinds: Vec<Kind> = meta
        .kinds
        .iter()
        .copied()
        .filter(|kind| kinds.contains(kind))
        .collect();
    if kinds.is_empty() {
        return Err("The backup does not contain the selected folders.".into());
    }
    if targets.is_empty() {
        return Err("Select at least one profile to restore to.".into());
    }

    let mut result = SyncResult { targets: 0, files: 0 };
    for target in targets {
        let target_env = env_dir(data, target)?;
        if replace && backup_first {
            create_backup(data, target, meta.client, &kinds, "Before restore".into(), true)?;
        }
        for &kind in &kinds {
            sync_dir(
                &dir.join(kind.name()),
                &target_env.join(meta.client.folder(kind)),
                replace,
                &mut result.files,
            )?;
        }
        result.targets += 1;
    }
    Ok(result)
}

async fn run<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| e.to_string())?
}

fn data_dir(app_handle: &AppHandle) -> Result<PathBuf, String> {
    app_handle.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn workspace_flag_exists(
    app_handle: AppHandle,
    id: String,
    client: String,
) -> Result<bool, String> {
    let data = data_dir(&app_handle)?;
    let client = match client.as_str() {
        "MacSploit" => ClientKind::MacSploit,
        "Opiumware" => ClientKind::Opiumware,
        // iOS clients can have any name
        name if crate::ios::is_ios_client(name)
            && ios_opiumware::is_opiumware(&data.join("clients").join(format!("{}.app", name))) =>
        {
            ClientKind::OpiumwareIos
        }
        _ => return Ok(false),
    };
    if !valid_id(&id) {
        return Err(format!("Invalid profile id '{}'.'", id));
    }
    let flag = data
        .join("environments")
        .join(id)
        .join(client.folder(Kind::Workspace))
        .join(RELAUNCH_FLAG_FILE);
    Ok(flag.is_file())
}

#[tauri::command]
pub async fn workspace_sync(
    app_handle: AppHandle,
    source: String,
    targets: Vec<String>,
    client: ClientKind,
    kinds: Vec<Kind>,
    replace: bool,
    backup_first: bool,
) -> Result<SyncResult, String> {
    let data = data_dir(&app_handle)?;
    run(move || sync(&data, &source, &targets, client, &kinds, replace, backup_first)).await
}

#[tauri::command]
pub async fn workspace_backup_create(
    app_handle: AppHandle,
    source: String,
    client: ClientKind,
    kinds: Vec<Kind>,
    name: String,
) -> Result<BackupMeta, String> {
    let data = data_dir(&app_handle)?;
    run(move || {
        let name = match name.trim() {
            "" => "Backup".to_string(),
            name => name.to_string(),
        };
        create_backup(&data, &source, client, &kinds, name, false)?
            .ok_or_else(|| "Nothing to back up: the selected folders do not exist yet.".into())
    })
    .await
}

#[tauri::command]
pub async fn workspace_backup_list(app_handle: AppHandle) -> Result<Vec<BackupMeta>, String> {
    let data = data_dir(&app_handle)?;
    run(move || Ok(list_backups_in(&data))).await
}

#[tauri::command]
pub async fn workspace_backup_restore(
    app_handle: AppHandle,
    backup_id: String,
    targets: Vec<String>,
    kinds: Vec<Kind>,
    replace: bool,
    backup_first: bool,
) -> Result<SyncResult, String> {
    let data = data_dir(&app_handle)?;
    run(move || restore(&data, &backup_id, &targets, &kinds, replace, backup_first)).await
}

#[tauri::command]
pub async fn workspace_backup_delete(
    app_handle: AppHandle,
    backup_id: String,
) -> Result<(), String> {
    let data = data_dir(&app_handle)?;
    run(move || {
        if !valid_id(&backup_id) {
            return Err("Invalid backup id.".into());
        }
        let dir = backups_dir(&data).join(&backup_id);
        if dir.exists() {
            fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub fn workspace_open_backups(app_handle: AppHandle) -> Result<(), String> {
    let dir = backups_dir(&data_dir(&app_handle)?);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::process::Command::new("open")
        .arg(&dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn license_stays_with_its_profile() {
        let data = std::env::temp_dir().join(format!("raptor-sync-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        let workspace =
            |id: &str| data.join("environments").join(id).join("Documents/Opiumware/workspace");
        for id in ["a", "b"] {
            let dir = workspace(id);
            fs::create_dir_all(dir.join("opiumware")).unwrap();
            fs::create_dir_all(dir.join(format!("only-{}/nested", id))).unwrap();
            fs::write(dir.join("opiumware").join(LICENSE_FILE), id).unwrap();
            fs::write(dir.join("opiumware/state.json"), id).unwrap();
        }

        let targets = ["b".to_string()];
        let client = ClientKind::OpiumwareIos;
        sync(&data, "a", &targets, client, &[Kind::Workspace], true, true).unwrap();

        let b = workspace("b");
        let read = |path: &str| fs::read_to_string(b.join("opiumware").join(path)).unwrap();
        assert_eq!(read(LICENSE_FILE), "b");
        assert_eq!(read("state.json"), "a");
        assert!(b.join("only-a").exists() && !b.join("only-b").exists());

        let backup = &list_backups_in(&data)[0];
        assert_eq!(backup.client, client);
        let saved = backups_dir(&data).join(&backup.id).join("workspace/opiumware");
        assert!(saved.join("state.json").exists() && !saved.join(LICENSE_FILE).exists());
        fs::remove_dir_all(&data).unwrap();
    }
}
