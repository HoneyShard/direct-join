//! iOS builds of Roblox, installed from decrypted IPA files.
//! They are converted to Mac Catalyst apps, which macOS runs natively on Apple Silicon.

use std::collections::HashSet;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, Manager};

use crate::client::{CloseState, State};
use crate::installer::InstallProgress;
use crate::ios_opiumware;
use crate::macho;

/// Client names starting with this are iOS clients, e.g. "iOS Delta".
const CLIENT_PREFIX: &str = "iOS ";

/// Fixes mouse input, interface size and memory detection in converted apps, built from shim/ by build.rs.
const POINTER_SHIM: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/libRaptorPointer.dylib"));
const POINTER_SHIM_NAME: &str = "libRaptorPointer.dylib";
/// Tells which shim an installed app has.
const SHIM_VERSION_FILE: &str = "RaptorShim.txt";

/// Clients killed by the manager. They are not our children, so there is no exit
/// status telling a stop apart from a crash.
static STOPPED: Mutex<Option<HashSet<u32>>> = Mutex::new(None);

pub fn is_ios_client(client: &str) -> bool {
    client.starts_with(CLIENT_PREFIX)
}

pub fn note_stopped(pid: u32) {
    STOPPED
        .lock()
        .unwrap()
        .get_or_insert_with(HashSet::new)
        .insert(pid);
}

fn take_stopped(pid: u32) -> bool {
    STOPPED
        .lock()
        .unwrap()
        .as_mut()
        .is_some_and(|pids| pids.remove(&pid))
}

fn run(command: &mut Command, what: &str) -> Result<String, String> {
    let output = command
        .output()
        .map_err(|e| format!("Failed to {}: {}", what, e))?;
    if !output.status.success() {
        return Err(format!(
            "Failed to {} (code {}). {}",
            what,
            output.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn plist_value(app: &Path, key: &str) -> Result<String, String> {
    run(
        Command::new("/usr/bin/plutil")
            .args(["-extract", key, "raw", "-o", "-"])
            .arg(app.join("Info.plist")),
        &format!("read {} from the app", key),
    )
}

fn validate_name(client: &str) -> Result<(), String> {
    let label = client.strip_prefix(CLIENT_PREFIX).unwrap_or("");
    let valid = !label.trim().is_empty()
        && label.len() <= 32
        && label
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.'));
    if valid {
        Ok(())
    } else {
        Err("The client name may only use letters, numbers, spaces, dots, dashes and underscores (up to 32).".into())
    }
}

/// Collects the Mach-O files and frameworks in `dir`, innermost first. Symlinks are skipped.
fn collect_code(
    dir: &Path,
    binaries: &mut Vec<PathBuf>,
    frameworks: &mut Vec<PathBuf>,
) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        let path = entry.path();
        if kind.is_dir() {
            collect_code(&path, binaries, frameworks)?;
            if path.extension().is_some_and(|e| e == "framework") {
                frameworks.push(path);
            }
        } else if kind.is_file() {
            let mut magic = [0; 4];
            let mut file = File::open(&path).map_err(|e| e.to_string())?;
            if file.read_exact(&mut magic).is_ok() && macho::is_macho(magic) {
                binaries.push(path);
            }
        }
    }
    Ok(())
}

fn codesign(paths: &[PathBuf]) -> Result<(), String> {
    if paths.is_empty() {
        return Ok(());
    }
    run(
        Command::new("/usr/bin/codesign")
            .args(["--force", "--sign", "-"])
            .args(paths),
        "codesign the app",
    )
    .map(|_| ())
}

/// Extracts the app of an IPA into `staging`.
fn extract(ipa: &Path, staging: &Path) -> Result<PathBuf, String> {
    let output = Command::new("/usr/bin/unzip")
        .args(["-o", "-q"])
        .arg(ipa)
        .arg("Payload/*")
        .arg("-d")
        .arg(staging)
        .output()
        .map_err(|e| e.to_string())?;
    // Code 1 only means warnings
    if !matches!(output.status.code(), Some(0 | 1)) {
        return Err(format!(
            "This file is not a valid IPA. {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    fs::read_dir(staging.join("Payload"))
        .map_err(|e| e.to_string())?
        .flatten()
        .find(|entry| {
            entry.path().extension().is_some_and(|e| e == "app")
                && entry.file_type().is_ok_and(|kind| kind.is_dir())
        })
        .map(|entry| entry.path())
        .ok_or_else(|| "The IPA does not contain an app.".into())
}

/// Converts an extracted iOS app to a Mac Catalyst app in place.
fn convert(app: &Path, on_sign: impl Fn()) -> Result<(), String> {
    let executable = plist_value(app, "CFBundleExecutable")?;
    if executable.contains('/') || !app.join(&executable).is_file() {
        return Err("The app has no executable.".into());
    }
    let executable = app.join(executable);

    // Extensions cannot run here and the rest belongs to the original signature
    for name in [
        "PlugIns",
        "Extensions",
        "Watch",
        "SC_Info",
        "_CodeSignature",
        "embedded.mobileprovision",
    ] {
        let path = app.join(name);
        if path.is_dir() {
            fs::remove_dir_all(&path).map_err(|e| e.to_string())?;
        } else if path.exists() {
            fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
    }

    // Do not take over roblox:// links system-wide, the manager opens them with
    // this app explicitly. Fails if there are none, which is fine.
    let _ = Command::new("/usr/bin/plutil")
        .args(["-remove", "CFBundleURLTypes"])
        .arg(app.join("Info.plist"))
        .output();

    let frameworks_dir = app.join("Frameworks");
    fs::create_dir_all(&frameworks_dir).map_err(|e| e.to_string())?;
    fs::write(frameworks_dir.join(POINTER_SHIM_NAME), POINTER_SHIM).map_err(|e| e.to_string())?;
    fs::write(app.join(SHIM_VERSION_FILE), shim_version()).map_err(|e| e.to_string())?;

    let mut binaries = vec![];
    let mut frameworks = vec![];
    collect_code(app, &mut binaries, &mut frameworks)?;
    for path in &binaries {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        let data = fs::read(path).map_err(|e| e.to_string())?;
        let mut data = macho::to_catalyst(data).map_err(|e| format!("{}: {}", name, e))?;
        if *path == executable {
            let shim = format!("@executable_path/Frameworks/{}", POINTER_SHIM_NAME);
            data = macho::add_dylib(data, &shim).map_err(|e| format!("{}: {}", name, e))?;
        }
        fs::write(path, data).map_err(|e| e.to_string())?;
    }
    run(
        Command::new("/bin/chmod").arg("+x").arg(&executable),
        "make the app executable",
    )?;

    on_sign();
    // Nested code has to be signed before whatever contains it
    binaries.retain(|path| *path != executable);
    codesign(&binaries)?;
    for framework in frameworks {
        codesign(&[framework])?;
    }
    codesign(&[app.to_path_buf()])?;

    // The user confirmed trusting the IPA in the install dialog. Without this
    // Gatekeeper blocks opening the converted copy with a join link.
    run(
        Command::new("/usr/bin/xattr")
            .args(["-dr", "com.apple.quarantine"])
            .arg(app),
        "clear the download flag",
    )
    .map(|_| ())
}

/// Shows a file picker, returns None when it is cancelled.
#[tauri::command]
pub async fn pick_ipa() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let output = Command::new("/usr/bin/osascript")
            .args([
                "-e",
                "POSIX path of (choose file with prompt \"Select a decrypted Roblox IPA\" of type {\"ipa\", \"com.apple.itunes.ipa\"})",
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if output.status.success() {
            let path = String::from_utf8_lossy(&output.stdout);
            return Ok(Some(path.trim_end_matches('\n').to_string()));
        }
        let error = String::from_utf8_lossy(&output.stderr);
        if error.contains("-128") {
            Ok(None) // cancelled
        } else {
            Err(error.trim().to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Installs an IPA as `client` and returns the app version. An existing
/// installation is only replaced once the new one is ready.
#[tauri::command]
pub async fn install_ipa(
    app_handle: AppHandle,
    client: String,
    path: String,
) -> Result<String, String> {
    if std::env::consts::ARCH != "aarch64" {
        return Err("iOS clients only run on Apple Silicon Macs.".into());
    }
    validate_name(&client)?;

    tauri::async_runtime::spawn_blocking(move || {
        let progress = |state: &str| {
            let _ = app_handle.emit_to(
                "main",
                "install-progress",
                InstallProgress {
                    state: state.into(),
                    progress: None,
                },
            );
        };

        let app_data_dir = app_handle.path().app_data_dir().map_err(|e| e.to_string())?;
        let clients_dir = app_data_dir.join("clients");
        fs::create_dir_all(&clients_dir).map_err(|e| e.to_string())?;
        // Next to the clients so the final rename stays on one volume
        let staging = app_data_dir.join("ipa-staging");
        let _ = fs::remove_dir_all(&staging);
        fs::create_dir_all(&staging).map_err(|e| e.to_string())?;

        let result = (|| {
            progress("install-ipa");
            let app = extract(Path::new(&path), &staging)?;
            if client == ios_opiumware::CLIENT_NAME && !ios_opiumware::is_opiumware(&app) {
                return Err("This IPA does not contain Opiumware. Use the iOS Client (IPA) option for other clients.".into());
            }
            progress("convert-ipa");
            convert(&app, || progress("apply-codesign"))?;
            let version = plist_value(&app, "CFBundleShortVersionString")?;

            let dest = clients_dir.join(format!("{}.app", client));
            if dest.exists() {
                fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
            }
            fs::rename(&app, &dest).map_err(|e| e.to_string())?;
            Ok(version)
        })();
        let _ = fs::remove_dir_all(&staging);
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Identifies the shim, codesigning changes the installed file itself.
fn shim_version() -> String {
    let mut hasher = DefaultHasher::new();
    POINTER_SHIM.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// Updates the shim of an app installed by another version of the manager.
/// The app must not be running, its signature changes.
fn update_shim(app: &Path) -> Result<(), String> {
    let version = shim_version();
    let marker = app.join(SHIM_VERSION_FILE);
    if fs::read_to_string(&marker).is_ok_and(|installed| installed == version) {
        return Ok(());
    }

    let shim = app.join("Frameworks").join(POINTER_SHIM_NAME);
    // A new file, macOS remembers the signature of the old one
    let _ = fs::remove_file(&shim);
    fs::write(&shim, POINTER_SHIM).map_err(|e| e.to_string())?;
    // Written last, so that a failed update is repeated on the next launch
    let _ = fs::remove_file(&marker);
    codesign(&[shim])?;
    fs::write(&marker, version).map_err(|e| e.to_string())?;
    codesign(&[app.to_path_buf()]).inspect_err(|_| {
        let _ = fs::remove_file(&marker);
    })
}

/// PIDs of the instances of `executable`, only those with `home` as their home folder if given.
fn find_instances(executable: &Path, home: Option<&Path>) -> Vec<u32> {
    // -E appends the environment, which is what tells the instances apart
    let Ok(output) = Command::new("/bin/ps")
        .args(["-axwwE", "-o", "pid=,command="])
        .output()
    else {
        return vec![];
    };
    let executable = executable.to_string_lossy();
    let home = home.map(|home| format!(" CFFIXED_USER_HOME={}", home.to_string_lossy()));
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let (pid, command) = line.trim_start().split_once(' ')?;
            (command.trim_start().starts_with(&*executable) && home.as_ref().is_none_or(|home| command.contains(home)))
                .then(|| pid.parse().ok())?
        })
        .collect()
}

fn is_running(pid: u32) -> bool {
    Command::new("/bin/kill")
        .args(["-0", &pid.to_string()])
        .output()
        .is_ok_and(|output| output.status.success())
}

/// Looks for a crash report of `pid` written after `since`.
fn has_crash_report(reports: &Path, pid: u32, since: SystemTime) -> bool {
    let needle = format!("\"pid\" : {},", pid);
    fs::read_dir(reports).is_ok_and(|entries| {
        entries.flatten().any(|entry| {
            entry.path().extension().is_some_and(|e| e == "ips")
                && entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .is_ok_and(|modified| modified >= since)
                && fs::read_to_string(entry.path()).is_ok_and(|text| text.contains(&needle))
        })
    })
}

/// Reports the exit of a client. It belongs to launchd, so its exit code is not
/// available and crashes are recognized by their crash report instead.
fn watch_exit(app_handle: AppHandle, profile_id: String, pid: u32) {
    let started = SystemTime::now();
    thread::spawn(move || {
        while is_running(pid) {
            thread::sleep(Duration::from_secs(1));
        }

        let mut exit_code = 0;
        if take_stopped(pid) {
            exit_code = 9;
        } else if let Ok(home) = app_handle.path().home_dir() {
            let reports = home.join("Library/Logs/DiagnosticReports");
            let deadline = Instant::now() + Duration::from_secs(6);
            while Instant::now() < deadline {
                if has_crash_report(&reports, pid, started) {
                    exit_code = -1;
                    break;
                }
                thread::sleep(Duration::from_millis(500));
            }
        }
        let _ = app_handle.emit(
            "client_close",
            CloseState {
                profile_id,
                pid,
                exit_code,
            },
        );
    });
}

pub async fn launch(
    app_handle: AppHandle,
    client: String,
    profile_id: String,
    cookie: String,
    join_url: Option<String>,
) -> Result<State, String> {
    let app_data_dir = app_handle.path().app_data_dir().map_err(|e| e.to_string())?;
    let app = app_data_dir.join("clients").join(format!("{}.app", client));
    if !app.exists() {
        return Err("Selected client is not installed.".into());
    }
    let executable = app.join(plist_value(&app, "CFBundleExecutable")?);
    let bundle_id = plist_value(&app, "CFBundleIdentifier")?;
    let home = app_data_dir.join("environments").join(&profile_id);

    // With the home folder redirected the cookies are read from inside the
    // profile, so unlike on Mac clients the bundle identifier can stay as is
    let storage = home.join("Library/HTTPStorages");
    // iOS guarantees these folders, so apps crash when they are missing
    for dir in ["Documents", "Library/Caches", "Library/Application Support"] {
        fs::create_dir_all(home.join(dir)).map_err(|e| e.to_string())?;
    }
    fs::create_dir_all(&storage).map_err(|e| e.to_string())?;
    if ios_opiumware::is_opiumware(&app) {
        ios_opiumware::prepare(&app_data_dir, &home)?;
    }
    fs::write(
        storage.join(format!("{}.binarycookies", bundle_id)),
        crate::cookies::build_cookies(cookie),
    )
    .map_err(|e| e.to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        if find_instances(&executable, None).is_empty() {
            update_shim(&app)?;
        }
        let existing = find_instances(&executable, Some(&home));

        // Links only reach iOS apps through LaunchServices, not as arguments
        let mut command = Command::new("/usr/bin/open");
        command.arg("-n");
        for key in ["HOME", "CFFIXED_USER_HOME"] {
            command
                .arg("--env")
                .arg(format!("{}={}", key, home.to_string_lossy()));
        }
        command.arg("-a").arg(&app);
        if let Some(url) = join_url {
            command.arg(url);
        }
        run(&mut command, "open the client")?;

        let deadline = Instant::now() + Duration::from_secs(15);
        while Instant::now() < deadline {
            let pid = find_instances(&executable, Some(&home))
                .into_iter()
                .find(|pid| !existing.contains(pid));
            if let Some(pid) = pid {
                watch_exit(app_handle, profile_id.clone(), pid);
                return Ok(State {
                    profile_id,
                    connected: true, // no executor port to wait for
                    pid,
                    client: Some(client),
                    port: None,
                });
            }
            thread::sleep(Duration::from_millis(250));
        }
        Err("The client closed right after launching. This IPA might not be compatible with macOS.".into())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names() {
        assert!(is_ios_client("iOS Delta") && !is_ios_client("Vanilla"));
        assert!(validate_name("iOS Delta 2.7").is_ok());
        for name in ["iOS ", "Vanilla", "iOS ../x", "iOS a/b"] {
            assert!(validate_name(name).is_err(), "{}", name);
        }
    }

    /// Updates the shim of a converted app: APP=x.app cargo test real_shim -- --ignored
    #[test]
    #[ignore]
    fn real_shim() {
        let app = PathBuf::from(std::env::var("APP").unwrap());
        update_shim(&app).unwrap();
        let signed = fs::metadata(app.join("_CodeSignature/CodeResources")).unwrap();
        update_shim(&app).unwrap();
        let again = fs::metadata(app.join("_CodeSignature/CodeResources")).unwrap();
        assert_eq!(signed.modified().unwrap(), again.modified().unwrap());
        run(
            Command::new("/usr/bin/codesign")
                .args(["--verify", "--deep", "--strict"])
                .arg(&app),
            "verify",
        )
        .unwrap();
    }

    /// Converts a real IPA: IPA=in.ipa OUT=dir cargo test real_ipa -- --ignored
    #[test]
    #[ignore]
    fn real_ipa() {
        let out = PathBuf::from(std::env::var("OUT").unwrap());
        fs::create_dir_all(&out).unwrap();
        let app = extract(Path::new(&std::env::var("IPA").unwrap()), &out).unwrap();
        convert(&app, || {}).unwrap();
        run(
            Command::new("/usr/bin/codesign")
                .args(["--verify", "--deep", "--strict"])
                .arg(&app),
            "verify",
        )
        .unwrap();
        println!("{} {}", app.display(), plist_value(&app, "CFBundleShortVersionString").unwrap());
    }
}
