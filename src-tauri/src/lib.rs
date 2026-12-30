use serde::Serialize;
use std::sync::Arc;
use tauri::{Emitter, Listener, Manager};
use tokio::sync::Mutex;

pub mod binarycookies;
mod client;
mod config;
mod cookies;
mod decompiler;
mod executor;
mod groups;
mod installer;
mod ios;
mod ios_opiumware;
mod macho;
mod macsploit;
mod opiumware;
mod roblox;
mod updater;
mod versions;
mod workspace;

#[derive(Debug, Clone, Serialize)]
pub struct Message {
    title: String,
    description: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            config::read_config,
            config::write_config,
            config::update_decompiler,
            config::read_profiles,
            config::write_profiles,
            groups::read_groups,
            groups::write_groups,
            config::create_environment,
            config::remove_environment,
            config::open_profile_folder,
            config::open_client_folder,
            roblox::get_roblox_profile,
            roblox::get_roblox_thumbnail,
            roblox::get_roblox_presence,
            client::create_keychain,
            client::unlock_keychain,
            client::modify_bundle_identifier,
            client::launch_client,
            client::stop_client,
            executor::executor_execute,
            cookies::write_cookies,
            cookies::import_cookies,
            versions::get_roblox_version,
            versions::get_macsploit_version,
            versions::get_opiumware_version,
            installer::install_client,
            opiumware::install_opiumware_custom,
            ios::pick_ipa,
            ios::install_ipa,
            ios_opiumware::has_opiumware_ios_key,
            ios_opiumware::set_opiumware_ios_key,
            installer::remove_client,
            installer::clean_cache,
            installer::clean_leftover_cache,
            updater::update,
            macsploit::macsploit_read_settings,
            macsploit::macsploit_write_settings,
            workspace::workspace_sync,
            workspace::workspace_flag_exists,
            workspace::workspace_backup_create,
            workspace::workspace_backup_list,
            workspace::workspace_backup_restore,
            workspace::workspace_backup_delete,
            workspace::workspace_open_backups,
        ])
        .setup(|app| {
            let app_handle = app.handle().clone();

            let state = decompiler::AppState {
                app_handle: app_handle.clone(),
                decompiler: Arc::new(Mutex::new("medal".to_string()))
            };

            // Decompiler Init
            app.manage(state.clone());

            let decompiler_app_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = decompiler::serve(state).await {
                    let window = decompiler_app_handle.get_webview_window("main").unwrap();
                    window.once("ready", move |_| {
                        let _ = decompiler_app_handle.emit_to("main", "message", Message {
                            title: "Failed to run decompiler server".into(),
                            description: format!("{}\nPlease free port 6767 and restart Manager to use decompiler.", err)
                        });
                    });
                }
            });

            // Updater Init
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let update = updater::check_update(handle.clone()).await;
                match update {
                    Ok(update) => {
                        if let Some(update) = update {
                            let _ = handle.emit_to("main", "update", &update);

                            let window = handle.get_webview_window("main").unwrap();
                            window.once("ready", move |_| {
                                let _ = handle.emit_to("main", "update", &update);
                            });
                        }
                    },
                    Err(err) => {
                        let _ = handle.emit_to("main", "message", Message {
                            title: "Failed to check app updates".into(),
                            description: err.clone()
                        });

                        let window = handle.get_webview_window("main").unwrap();
                        window.once("ready", move |_| {
                            let _ = handle.emit_to("main", "message", Message {
                                title: "Failed to check app updates".into(),
                                description: err
                            });
                        });
                    }
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
