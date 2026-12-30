use regex::Regex;
use serde::Serialize;
use std::fmt::Debug;
use std::fs::File;
use std::io::{Read, Write};
use std::os::unix::process::ExitStatusExt;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

#[tauri::command]
pub async fn create_keychain(app_handle: AppHandle, profile_id: String) -> Result<i32, String> {
    let app_data_dir = app_handle.path().app_data_dir().unwrap();
    let profile_dir = app_data_dir.join("environments").join(&profile_id);

    let mut child = Command::new("/usr/bin/security")
        .arg("create-keychain")
        .arg("-p")
        .arg("")
        .arg("login.keychain")
        .env("HOME", profile_dir)
        .spawn()
        .map_err(|e| e.to_string())?;

    let status = child.wait().map_err(|e| e.to_string())?;
    if let Some(code) = status.code() {
        Ok(code)
    } else {
        Ok(-1)
    }
}

#[tauri::command]
pub async fn unlock_keychain(app_handle: AppHandle, profile_id: String) -> Result<i32, String> {
    let app_data_dir = app_handle.path().app_data_dir().unwrap();
    let profile_dir = app_data_dir.join("environments").join(&profile_id);

    let mut child = Command::new("/usr/bin/security")
        .arg("unlock-keychain")
        .arg("-p")
        .arg("")
        .arg("login.keychain")
        .env("HOME", profile_dir)
        .spawn()
        .map_err(|e| e.to_string())?;

    let status = child.wait().map_err(|e| e.to_string())?;
    if let Some(code) = status.code() {
        Ok(code)
    } else {
        Ok(-1)
    }
}

#[tauri::command]
pub async fn modify_bundle_identifier(
    app_handle: AppHandle,
    client: String,
    profile_id: Option<String>,
) -> Result<(), String> {
    let app_data_dir = app_handle.path().app_data_dir().unwrap();

    let app_dir = app_data_dir.join("clients").join(client.clone() + ".app");
    if !app_dir.exists() {
        return Err("Selected client is not installed.".into());
    }
    let plist_dir = app_dir.join("Contents").join("Info.plist");

    let mut file = File::open(&plist_dir).map_err(|e| e.to_string())?;

    let mut contents = String::new();
    file.read_to_string(&mut contents)
        .map_err(|e| e.to_string())?;

    let identifier_regex =
        Regex::new(r"<string>com\.roblox\.RobloxPlayer\.?\w*<\/string>").unwrap();
    if let Some(id) = profile_id {
        contents = identifier_regex
            .replace(
                &contents,
                format!("<string>com.roblox.RobloxPlayer.{}</string>", id),
            )
            .to_string();
    } else {
        contents = identifier_regex
            .replace(&contents, "<string>com.roblox.RobloxPlayer</string>")
            .to_string();
    }

    let mut file = File::create(&plist_dir).map_err(|e| e.to_string())?;
    file.write_all(contents.as_bytes())
        .map_err(|e| e.to_string())?;

    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub profile_id: String,
    pub connected: bool,
    pub pid: u32,
    pub client: Option<String>,
    pub port: Option<u16>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseState {
    pub profile_id: String,
    pub pid: u32,
    pub exit_code: i32,
}

const OPIUMWARE_PORT_RANGE: std::ops::RangeInclusive<u16> = 8390..=8420;
const MACSPLOIT_PORT_RANGE: std::ops::RangeInclusive<u16> = 5553..=5562;

/// Finds the port a client listens on by asking the OS which TCP ports the
/// client process holds, instead of relying on its log output.
fn listening_port(pid: u32, range: std::ops::RangeInclusive<u16>) -> Option<u16> {
    let output = Command::new("lsof")
        .args(["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-Fn", "-p"])
        .arg(pid.to_string())
        .output()
        .ok()?;
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.strip_prefix('n'))
        .filter_map(|name| name.rsplit(':').next()?.parse::<u16>().ok())
        .find(|port| range.contains(port))
}

/// Extracts the port from a client log line such as `[IPC] Listening to TCP 5553.`
/// or `Listening on localhost:8392`, tolerating prefixes, colors and trailing text.
fn parse_port_line(line: &str) -> Option<(&'static str, u16)> {
    let re = Regex::new(r"(?:(\[IPC\] Listening to TCP )|Listening on localhost:)\s*(\d{1,5})").unwrap();
    let caps = re.captures(line)?;
    let port = caps.get(2)?.as_str().parse::<u16>().ok()?;
    let name = if caps.get(1).is_some() { "MacSploit" } else { "" };
    Some((name, port))
}

#[tauri::command]
pub async fn launch_client(
    app_handle: AppHandle,
    client: String,
    profile_id: String,
    cookie: String,
    place_id: Option<u64>,
    job_id: Option<String>,
    private_server_link: Option<String>,
) -> Result<State, String> {
    if crate::ios::is_ios_client(&client) {
        let join_url = crate::roblox::build_ios_join_url(
            &app_handle,
            &cookie,
            place_id,
            job_id.as_deref(),
            private_server_link.as_deref(),
        )
        .await?;
        return crate::ios::launch(app_handle, client, profile_id, cookie, join_url).await;
    }

    let app_data_dir = app_handle.path().app_data_dir().unwrap();

    let app_dir = app_data_dir.join("clients").join(client.clone() + ".app");
    if !app_dir.exists() {
        return Err("Selected client is not installed.".into());
    }
    let player_dir = app_dir.join("Contents").join("MacOS").join("RobloxPlayer");

    let profile_dir = app_data_dir.join("environments").join(&profile_id);

    // With a place id (or a private server link) the player is handed a
    // roblox-player: URL and joins straight into the game.
    let has_private_link = private_server_link
        .as_deref()
        .map(str::trim)
        .is_some_and(|link| !link.is_empty());
    let join_url = match (place_id, has_private_link) {
        (Some(_), _) | (None, true) => Some(
            crate::roblox::build_join_url(
                &app_handle,
                &cookie,
                place_id,
                job_id.as_deref(),
                private_server_link.as_deref(),
            )
            .await?,
        ),
        (None, false) => None,
    };

    // The player reads `-protocolString <roblox-player: url>` from its arguments
    let mut command = Command::new(player_dir);
    if let Some(url) = join_url {
        command.arg("-protocolString").arg(url);
    }

    let mut child = command
        .env("HOME", profile_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;

    let pid = child.id();
    let exited = Arc::new(AtomicBool::new(false));

    let reported = Arc::new(AtomicBool::new(false));

    let stdout = child.stdout.take().unwrap();
    let profile_id_stdout = profile_id.clone();
    let app_handle_stdout = app_handle.clone();
    let reported_stdout = reported.clone();
    let client_stdout = client.clone();
    thread::spawn(move || {
        use std::io::{BufRead, BufReader};
        for line in BufReader::new(stdout).lines().flatten() {
            if let Some((name, port)) = parse_port_line(&line) {
                if reported_stdout.swap(true, Ordering::Relaxed) {
                    continue;
                }
                let name = if name.is_empty() { client_stdout.clone() } else { name.to_string() };
                let _ = app_handle_stdout.emit(
                    "client_open",
                    State {
                        profile_id: profile_id_stdout.clone(),
                        connected: true,
                        pid: pid,
                        client: Some(name),
                        port: Some(port),
                    },
                );
            }
        }
    });

    // Stdout is a pipe (block-buffered) and unreliable for some clients, so also
    // poll the OS for the client's listening port.
    let port_range = match client.as_str() {
        "Opiumware" => Some(OPIUMWARE_PORT_RANGE),
        "MacSploit" => Some(MACSPLOIT_PORT_RANGE),
        _ => None,
    };
    if let Some(port_range) = port_range {
        let profile_id_poll = profile_id.clone();
        let app_handle_poll = app_handle.clone();
        let exited_poll = exited.clone();
        let reported_poll = reported.clone();
        let client_poll = client.clone();
        thread::spawn(move || {
            while !exited_poll.load(Ordering::Relaxed) && !reported_poll.load(Ordering::Relaxed) {
                if let Some(port) = listening_port(pid, port_range.clone()) {
                    if !reported_poll.swap(true, Ordering::Relaxed) {
                        let _ = app_handle_poll.emit(
                            "client_open",
                            State {
                                profile_id: profile_id_poll,
                                connected: true,
                                pid: pid,
                                client: Some(client_poll),
                                port: Some(port),
                            },
                        );
                    }
                    return;
                }
                thread::sleep(Duration::from_millis(500));
            }
        });
    }

    let profile_id_wait = profile_id.clone();
    let app_handle_wait = app_handle.clone();
    let exited_wait = exited.clone();
    thread::spawn(move || {
        let result = child.wait();
        exited_wait.store(true, Ordering::Relaxed);
        match result {
            Ok(status) => {
                let exit_code;
                if let Some(code) = status.code() {
                    exit_code = code;
                } else {
                    exit_code = status.signal().unwrap_or(-1);
                }
                let _ = app_handle_wait.emit(
                    "client_close",
                    CloseState {
                        profile_id: profile_id_wait.clone(),
                        pid: pid,
                        exit_code: exit_code,
                    },
                );
            }
            Err(_) => {
                let _ = app_handle_wait.emit(
                    "client_close",
                    CloseState {
                        profile_id: profile_id_wait.clone(),
                        pid: pid,
                        exit_code: -2,
                    },
                );
            }
        }
    });

    Ok(State {
        profile_id: profile_id,
        connected: false,
        pid: pid,
        client: None,
        port: None,
    })
}

#[tauri::command]
pub async fn stop_client(pid: i32) -> Result<bool, String> {
    crate::ios::note_stopped(pid as u32);
    let status = Command::new("kill")
        .arg("-KILL")
        .arg(pid.to_string())
        .status()
        .map_err(|e| e.to_string())?;

    Ok(status.success())
}
