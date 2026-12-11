mod hotkey;
mod reciters;
mod settings;
mod tray;
mod window_manager;

use reciters::{ReciterInfo, ResourcePaths};
use settings::{AppSettings, SettingsStore};
use tauri::{AppHandle, Emitter};
use tauri_plugin_autostart::ManagerExt;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlaybackPrefsPayload {
    last_surah_id: u32,
    last_ayah: u32,
    last_reciter_id: String,
    open_on_hover_enabled: bool,
    sound_effects_enabled: bool,
}

#[tauri::command]
fn get_app_settings(store: tauri::State<SettingsStore>) -> Result<AppSettings, String> {
    store
        .settings
        .lock()
        .map(|s| s.clone())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_playback_prefs(
    app: AppHandle,
    store: tauri::State<SettingsStore>,
    prefs: PlaybackPrefsPayload,
) -> Result<(), String> {
    let updated = {
        let mut guard = store.settings.lock().map_err(|e| e.to_string())?;
        guard.last_surah_id = prefs.last_surah_id;
        guard.last_ayah = prefs.last_ayah;
        guard.last_reciter_id = prefs.last_reciter_id;
        guard.open_on_hover_enabled = prefs.open_on_hover_enabled;
        guard.sound_effects_enabled = prefs.sound_effects_enabled;
        guard.clone()
    };
    window_manager::set_open_on_hover_enabled(updated.open_on_hover_enabled);
    store.save()?;
    let _ = app.emit("prefs:updated", updated);
    Ok(())
}

#[tauri::command]
fn save_app_settings(
    app: AppHandle,
    store: tauri::State<SettingsStore>,
    settings: AppSettings,
) -> Result<(), String> {
    {
        let mut guard = store.settings.lock().map_err(|e| e.to_string())?;
        *guard = settings.clone();
    }
    window_manager::set_open_on_hover_enabled(settings.open_on_hover_enabled);
    store.save()?;
    let _ = app.emit("settings:updated", settings);
    Ok(())
}

#[tauri::command]
fn resolve_surah_audio(app: AppHandle, reciter_id: String, surah_id: u32) -> Option<String> {
    reciters::resolve_surah_audio_path(&app, &reciter_id, surah_id)
}

#[tauri::command]
fn get_resource_paths(app: AppHandle) -> ResourcePaths {
    ResourcePaths {
        resources_dir: reciters::resolve_resources_dir(&app)
            .to_string_lossy()
            .to_string(),
        custom_reciters_dir: reciters::custom_reciters_root()
            .to_string_lossy()
            .to_string(),
    }
}

#[tauri::command]
fn list_reciters(app: AppHandle) -> Vec<ReciterInfo> {
    reciters::list_all_reciters(&app)
}

#[tauri::command]
fn rename_custom_reciter(app: AppHandle, id: String, new_name: String) -> Result<(), String> {
    reciters::rename_custom_reciter(&app, &id, &new_name)?;
    let _ = app.emit("reciters:updated", reciters::list_all_reciters(&app));
    Ok(())
}

#[tauri::command]
fn delete_custom_reciter(app: AppHandle, id: String) -> Result<(), String> {
    reciters::delete_custom_reciter(&app, &id)?;
    let _ = app.emit("reciters:updated", reciters::list_all_reciters(&app));
    Ok(())
}

#[tauri::command]
fn import_reciter_zip(
    app: AppHandle,
    zip_path: String,
    reciter_name: Option<String>,
) -> Result<ReciterInfo, String> {
    let info = reciters::import_zip_pack(&app, &zip_path, reciter_name)?;
    let _ = app.emit("reciters:updated", reciters::list_all_reciters(&app));
    Ok(info)
}

#[tauri::command]
fn align_custom_audio(
    app: AppHandle,
    paths: Vec<String>,
    reciter_name: String,
    default_surah: u32,
) {
    reciters::align_audio_paths(app, paths, reciter_name, default_surah);
}

#[tauri::command]
fn open_custom_reciters_folder() -> Result<(), String> {
    let dir = reciters::custom_reciters_root();
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn set_notch_mode(app: AppHandle, mode: String, focus: Option<bool>) -> Result<(), String> {
    window_manager::set_notch_mode(&app, &mode, focus.unwrap_or(false))
}

#[tauri::command]
fn open_expanded_window(app: AppHandle) -> Result<(), String> {
    window_manager::open_expanded_window(&app)
}

#[tauri::command]
fn close_expanded_window(app: AppHandle) -> Result<(), String> {
    window_manager::close_expanded_window(&app)
}

#[tauri::command]
fn update_global_hotkey(
    app: AppHandle,
    store: tauri::State<SettingsStore>,
    accelerator: String,
    display_label: String,
) -> Result<(), String> {
    hotkey::register_shortcut(&app, &accelerator)?;
    let updated = {
        let mut guard = store.settings.lock().map_err(|e| e.to_string())?;
        guard.hotkey.accelerator = accelerator;
        guard.hotkey.display_label = display_label;
        guard.clone()
    };
    store.save()?;
    let _ = app.emit("prefs:updated", updated);
    Ok(())
}

#[tauri::command]
fn get_autostart_enabled(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    let autolaunch = app.autolaunch();
    let res = if enabled {
        autolaunch.enable().map_err(|e| e.to_string())
    } else {
        autolaunch.disable().map_err(|e| e.to_string())
    };
    if res.is_ok() {
        let _ = app.emit("autostart:updated", enabled);
    }
    res
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = SettingsStore::load();
    let (initial_hotkey, initial_hover) = store
        .settings
        .lock()
        .map(|s| (s.hotkey.accelerator.clone(), s.open_on_hover_enabled))
        .unwrap_or_else(|_| ("Alt+Q".to_string(), true));
    window_manager::set_open_on_hover_enabled(initial_hover);

    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .manage(store)
        .setup(move |app| {
            let handle = app.handle();
            window_manager::create_notch_window(handle)?;
            tray::setup_tray(handle)?;
            let _ = hotkey::register_shortcut(handle, &initial_hotkey);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_settings,
            save_playback_prefs,
            save_app_settings,
            resolve_surah_audio,
            get_resource_paths,
            list_reciters,
            rename_custom_reciter,
            delete_custom_reciter,
            import_reciter_zip,
            align_custom_audio,
            open_custom_reciters_folder,
            set_notch_mode,
            open_expanded_window,
            close_expanded_window,
            update_global_hotkey,
            get_autostart_enabled,
            set_autostart_enabled,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running Notch Quran");
}
