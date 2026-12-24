use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{Read, Write},
};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[allow(non_snake_case)]
pub struct Group {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub profileIds: Vec<String>,
    #[serde(default)]
    pub placeId: Option<u64>,
    #[serde(default)]
    pub jobId: Option<String>,
    #[serde(default)]
    pub privateServerLink: Option<String>,
    #[serde(default)]
    pub joinMethod: Option<String>,
    #[serde(default)]
    pub rejoin: Option<crate::config::JoinSettings>,
    #[serde(default)]
    pub client: Option<String>,
    /// Force relaunch the whole group every N minutes, 0 disables
    #[serde(default)]
    pub forceRestartMinutes: u32,
}

#[tauri::command]
pub fn read_groups(app_handle: AppHandle) -> Result<Vec<Group>, String> {
    let app_data_dir = app_handle.path().app_data_dir().unwrap();

    let groups_dir = app_data_dir.join("groups.json");
    if !groups_dir.exists() {
        write_groups(app_handle, vec![]).map_err(|e| e.to_string())?;
        return Ok(vec![]);
    }

    let mut file = File::open(&groups_dir).map_err(|e| e.to_string())?;

    let mut contents = String::new();
    file.read_to_string(&mut contents)
        .map_err(|e| e.to_string())?;

    let groups = serde_json::from_str::<Vec<Group>>(&contents).map_err(|e| e.to_string())?;
    Ok(groups)
}

#[tauri::command]
pub fn write_groups(app_handle: AppHandle, groups: Vec<Group>) -> Result<(), String> {
    let app_data_dir = app_handle.path().app_data_dir().unwrap();
    if !app_data_dir.exists() {
        fs::create_dir_all(&app_data_dir).map_err(|e| e.to_string())?;
    }

    let groups_dir = app_data_dir.join("groups.json");

    let contents = serde_json::to_string::<Vec<Group>>(&groups).map_err(|e| e.to_string())?;

    let mut file = File::create(&groups_dir).map_err(|e| e.to_string())?;
    file.write_all(contents.as_bytes())
        .map_err(|e| e.to_string())?;
    Ok(())
}
