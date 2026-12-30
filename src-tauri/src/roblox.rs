use reqwest::Client;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fmt::Debug;
use tauri::AppHandle;

#[derive(Debug, Serialize, Deserialize)]
#[allow(non_snake_case)]
pub struct RobloxProfile {
    pub id: i64,
    pub name: String,
    pub displayName: String,
}

#[tauri::command]
pub async fn get_roblox_profile(
    app_handle: AppHandle,
    cookie: String,
) -> Result<RobloxProfile, String> {
    let client = Client::new();
    let response = client
        .get("https://users.roblox.com/v1/users/authenticated")
        .header("Cookie", format!(".ROBLOSECURITY={}", cookie))
        .header(
            "User-Agent",
            format!(
                "RaptorManager/{}",
                app_handle.package_info().version.to_string()
            ),
        )
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = response.status();
    if !status.is_success() {
        return Err(status.to_string());
    }

    let profile = response
        .json::<RobloxProfile>()
        .await
        .map_err(|e| e.to_string())?;
    Ok(profile)
}

#[derive(Debug, Deserialize)]
pub struct RobloxThumbnailData {
    data: Vec<RobloxThumbnail>,
}

#[derive(Debug, Deserialize)]
#[allow(non_snake_case, dead_code)]
pub struct RobloxThumbnail {
    targetId: i64,
    state: String,
    imageUrl: String,
    version: String,
}

#[tauri::command]
pub async fn get_roblox_thumbnail(
    app_handle: AppHandle,
    user_id: i64,
) -> Result<Option<String>, String> {
    let client = Client::new();
    let url = format!("https://thumbnails.roblox.com/v1/users/avatar-bust?userIds={}&size=420x420&format=Png&isCircular=false", user_id);
    let response = client
        .get(url)
        .header(
            "User-Agent",
            format!(
                "RaptorManager/{}",
                app_handle.package_info().version.to_string()
            ),
        )
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = response.status();
    if !status.is_success() {
        return Err(status.to_string());
    }

    let body = response
        .json::<RobloxThumbnailData>()
        .await
        .map_err(|e| e.to_string())?;
    if body.data.len() == 0 {
        return Err("404 Not Found".into());
    }

    let profile = body.data.first().expect("profile does not exist");
    if profile.state == "Pending" {
        // thumbnail is being rendered by Roblox, just load it later
        return Ok(None);
    } else if profile.state != "Completed" {
        return Err(profile.state.clone());
    }

    Ok(Some(profile.imageUrl.to_owned()))
}

fn user_agent(app_handle: &AppHandle) -> String {
    format!("RaptorManager/{}", app_handle.package_info().version)
}

/// Fetches the one-time authentication ticket the player uses to log in.
/// Roblox answers the first POST with a 403 carrying a CSRF token, so it is retried once with it.
async fn fetch_auth_ticket(app_handle: &AppHandle, cookie: &str) -> Result<String, String> {
    let client = Client::new();
    let mut csrf = String::new();

    for _ in 0..2 {
        let response = client
            .post("https://auth.roblox.com/v1/authentication-ticket")
            .header("Cookie", format!(".ROBLOSECURITY={}", cookie))
            .header("User-Agent", user_agent(app_handle))
            .header("Referer", "https://www.roblox.com/")
            .header("Content-Type", "application/json")
            .header("x-csrf-token", &csrf)
            .body("{}")
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if response.status().as_u16() == 403 {
            if let Some(token) = response.headers().get("x-csrf-token") {
                csrf = token.to_str().map_err(|e| e.to_string())?.to_string();
                continue;
            }
        }
        if !response.status().is_success() {
            return Err(format!("Authentication ticket request failed: {}", response.status()));
        }

        return response
            .headers()
            .get("rbx-authentication-ticket")
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| "Roblox did not return an authentication ticket.".to_string());
    }

    Err("Could not obtain a CSRF token from Roblox.".into())
}

fn percent_encode(input: &str) -> String {
    input
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{:02X}", b),
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum PrivateCodeKind {
    Link,
    Access,
}

#[derive(Debug, Clone)]
enum PrivateServerInput {
    Direct {
        place_id: Option<u64>,
        code: String,
        kind: PrivateCodeKind,
    },
    Share { link_id: String, link_type: String },
}

fn first_capture(pattern: &str, input: &str) -> Option<String> {
    Regex::new(pattern)
        .ok()?
        .captures(input)?
        .get(1)
        .map(|m| m.as_str().to_string())
}

/// Accepts old `privateServerLinkCode` links, `accessCode` links, new
/// `roblox.com/share?code=...` links, and bare link codes.
fn parse_private_server_input(input: &str) -> Result<PrivateServerInput, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Private server link is empty.".into());
    }

    let is_share_link = Regex::new(r"(?i)roblox\.com/share\b")
        .map(|re| re.is_match(input))
        .unwrap_or(false);
    if is_share_link {
        if let Some(link_id) = first_capture(r"(?i)[?&]code=([A-Za-z0-9_-]+)", input) {
            let link_type = first_capture(r"(?i)[?&]type=([A-Za-z]+)", input)
                .unwrap_or_else(|| "Server".into());
            return Ok(PrivateServerInput::Share { link_id, link_type });
        }
    }

    let place_id = first_capture(
        r"(?i)(?:roblox\.com/(?:[a-z]{2,3}(?:-[a-z]{2,4})?/)?games/|placeId=)(\d+)",
        input,
    )
    .and_then(|id| id.parse::<u64>().ok());

    if let Some(code) = first_capture(
        r"(?i)(?:privateServerLinkCode|linkCode)=([A-Za-z0-9_-]+)",
        input,
    ) {
        return Ok(PrivateServerInput::Direct {
            place_id,
            code,
            kind: PrivateCodeKind::Link,
        });
    }
    if let Some(code) = first_capture(r"(?i)accessCode=([A-Za-z0-9_-]+)", input) {
        return Ok(PrivateServerInput::Direct {
            place_id,
            code,
            kind: PrivateCodeKind::Access,
        });
    }
    if Regex::new(r"^[A-Za-z0-9_-]+$")
        .map(|re| re.is_match(input))
        .unwrap_or(false)
    {
        return Ok(PrivateServerInput::Direct {
            place_id,
            code: input.to_string(),
            kind: PrivateCodeKind::Link,
        });
    }

    Err("Could not find a private server link code. Paste the full private server link.".into())
}

#[derive(Debug, Deserialize)]
#[allow(non_snake_case)]
struct ShareLinkResponse {
    privateServerInviteData: Option<ShareLinkInvite>,
}

#[derive(Debug, Deserialize)]
#[allow(non_snake_case)]
struct ShareLinkInvite {
    status: String,
    placeId: u64,
    linkCode: String,
}

/// Resolves a new-style share link into the place id and private link code.
async fn resolve_share_link(
    app_handle: &AppHandle,
    cookie: &str,
    link_id: &str,
    link_type: &str,
) -> Result<(u64, String), String> {
    let client = Client::new();
    let body = serde_json::json!({ "linkId": link_id, "linkType": link_type });
    let mut csrf = String::new();

    for _ in 0..2 {
        let response = client
            .post("https://apis.roblox.com/sharelinks/v1/resolve-link")
            .header("Cookie", format!(".ROBLOSECURITY={}", cookie))
            .header("User-Agent", user_agent(app_handle))
            .header("Referer", "https://www.roblox.com/")
            .header("Content-Type", "application/json")
            .header("x-csrf-token", &csrf)
            .json(&body)
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if response.status().as_u16() == 403 {
            if let Some(token) = response.headers().get("x-csrf-token") {
                csrf = token.to_str().map_err(|e| e.to_string())?.to_string();
                continue;
            }
        }
        if !response.status().is_success() {
            return Err(format!(
                "Could not resolve private server link: {}",
                response.status()
            ));
        }

        let body = response
            .json::<ShareLinkResponse>()
            .await
            .map_err(|e| e.to_string())?;
        let invite = body
            .privateServerInviteData
            .filter(|invite| invite.status.eq_ignore_ascii_case("valid"))
            .ok_or_else(|| {
                "This private server link is invalid or has expired.".to_string()
            })?;
        if invite.placeId == 0 || invite.linkCode.is_empty() {
            return Err("This link does not point to a private server.".into());
        }
        return Ok((invite.placeId, invite.linkCode));
    }

    Err("Could not obtain a CSRF token from Roblox.".into())
}

/// Resolves the private server link to (place id, code, code kind).
async fn resolve_private_server(
    app_handle: &AppHandle,
    cookie: &str,
    input: &str,
    fallback_place_id: Option<u64>,
) -> Result<(u64, String, PrivateCodeKind), String> {
    match parse_private_server_input(input)? {
        PrivateServerInput::Direct {
            place_id,
            code,
            kind,
        } => {
            let place_id = place_id.or(fallback_place_id).ok_or_else(|| {
                "This private server link has no Place ID. Add a Place ID.".to_string()
            })?;
            Ok((place_id, code, kind))
        }
        PrivateServerInput::Share { link_id, link_type } => {
            let (place_id, code) =
                resolve_share_link(app_handle, cookie, &link_id, &link_type).await?;
            Ok((place_id, code, PrivateCodeKind::Link))
        }
    }
}

/// Builds the `roblox-player:` URL that makes the player join `place_id` directly,
/// optionally into a specific server (`job_id`) or a private server.
pub async fn build_join_url(
    app_handle: &AppHandle,
    cookie: &str,
    place_id: Option<u64>,
    job_id: Option<&str>,
    private_server_link: Option<&str>,
) -> Result<String, String> {
    // Resolve private links before minting a ticket so a bad link fails fast.
    let private_target = match private_server_link
        .map(str::trim)
        .filter(|link| !link.is_empty())
    {
        Some(link) => Some(resolve_private_server(app_handle, cookie, link, place_id).await?),
        None => None,
    };

    let ticket = fetch_auth_ticket(app_handle, cookie).await?;

    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let tracker_id = 100_000_000_000u128 + nanos % 899_999_999_999u128;
    let timestamp = nanos / 1_000_000;

    let launcher_url = if let Some((private_place_id, code, kind)) = private_target {
        let code = percent_encode(&code);
        let param = match kind {
            PrivateCodeKind::Link => "linkCode",
            PrivateCodeKind::Access => "accessCode",
        };
        format!(
            "https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestPrivateGame&browserTrackerId={}&placeId={}&{}={}&isPlayTogetherGame=false",
            tracker_id, private_place_id, param, code
        )
    } else {
        match place_id {
            Some(place_id) => match job_id.filter(|j| !j.is_empty()) {
                Some(job) => format!(
                    "https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestGameJob&browserTrackerId={}&placeId={}&gameId={}&isPlayTogetherGame=false&isTeleport=true",
                    tracker_id,
                    place_id,
                    percent_encode(job)
                ),
                None => format!(
                    "https://assetgame.roblox.com/game/PlaceLauncher.ashx?request=RequestGame&browserTrackerId={}&placeId={}&isPlayTogetherGame=false",
                    tracker_id, place_id
                ),
            },
            None => return Err("No place or private server selected.".into()),
        }
    };

    Ok(format!(
        "roblox-player:1+launchmode:play+gameinfo:{}+launchtime:{}+placelauncherurl:{}+browsertrackerid:{}+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp",
        ticket,
        timestamp,
        percent_encode(&launcher_url),
        tracker_id
    ))
}

/// Builds the `roblox:` deep link iOS clients join with, None without a target.
/// They are logged in through their cookies, so no ticket is needed.
pub async fn build_ios_join_url(
    app_handle: &AppHandle,
    cookie: &str,
    place_id: Option<u64>,
    job_id: Option<&str>,
    private_server_link: Option<&str>,
) -> Result<Option<String>, String> {
    if let Some(link) = private_server_link
        .map(str::trim)
        .filter(|link| !link.is_empty())
    {
        let (place_id, code, kind) =
            resolve_private_server(app_handle, cookie, link, place_id).await?;
        let param = match kind {
            PrivateCodeKind::Link => "linkCode",
            PrivateCodeKind::Access => "accessCode",
        };
        return Ok(Some(ios_deep_link(place_id, Some((param, &code)))));
    }

    let job = job_id.filter(|job| !job.is_empty());
    Ok(place_id.map(|place_id| ios_deep_link(place_id, job.map(|job| ("gameInstanceId", job)))))
}

fn ios_deep_link(place_id: u64, extra: Option<(&str, &str)>) -> String {
    let mut url = format!("roblox://experiences/start?placeId={}", place_id);
    if let Some((name, value)) = extra {
        url.push_str(&format!("&{}={}", name, percent_encode(value)));
    }
    url
}

/// Returns the user's presence type: 0 = offline, 1 = online, 2 = in game, 3 = in studio.
#[tauri::command]
pub async fn get_roblox_presence(
    app_handle: AppHandle,
    cookie: String,
    user_id: i64,
) -> Result<i64, String> {
    let client = Client::new();
    let mut csrf = String::new();

    for _ in 0..2 {
        let response = client
            .post("https://presence.roblox.com/v1/presence/users")
            .header("Cookie", format!(".ROBLOSECURITY={}", cookie))
            .header("User-Agent", user_agent(&app_handle))
            .header("x-csrf-token", &csrf)
            .json(&serde_json::json!({ "userIds": [user_id] }))
            .send()
            .await
            .map_err(|e| e.to_string())?;

        if response.status().as_u16() == 403 {
            if let Some(token) = response.headers().get("x-csrf-token") {
                csrf = token.to_str().map_err(|e| e.to_string())?.to_string();
                continue;
            }
        }
        if !response.status().is_success() {
            return Err(response.status().to_string());
        }

        let body = response
            .json::<serde_json::Value>()
            .await
            .map_err(|e| e.to_string())?;
        return body["userPresences"][0]["userPresenceType"]
            .as_i64()
            .ok_or_else(|| "Malformed presence response.".to_string());
    }

    Err("Could not obtain a CSRF token from Roblox.".into())
}
