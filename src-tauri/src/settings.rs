use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyConfig {
    pub accelerator: String,
    pub display_label: String,
}

impl Default for HotkeyConfig {
    fn default() -> Self {
        Self {
            accelerator: "Alt+Q".to_string(),
            display_label: "Alt + Q".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomReciterMeta {
    pub id: String,
    pub name: String,
    pub folder_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub last_surah_id: u32,
    pub last_ayah: u32,
    pub last_reciter_id: String,
    pub open_on_hover_enabled: bool,
    pub sound_effects_enabled: bool,
    pub hotkey: HotkeyConfig,
    pub expanded_bounds: Option<WindowBounds>,
    pub custom_reciters: Vec<CustomReciterMeta>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            last_surah_id: 1,
            last_ayah: 1,
            last_reciter_id: "abu_bakr_shatri".to_string(),
            open_on_hover_enabled: true,
            sound_effects_enabled: true,
            hotkey: HotkeyConfig::default(),
            expanded_bounds: None,
            custom_reciters: Vec::new(),
        }
    }
}

pub struct SettingsStore {
    pub settings: Mutex<AppSettings>,
    path: PathBuf,
}

impl SettingsStore {
    pub fn load() -> Self {
        let dir = ProjectDirs::from("com", "NotchQuran", "NotchQuran")
            .map(|p| p.config_dir().to_path_buf())
            .unwrap_or_else(|| PathBuf::from("."));
        let _ = fs::create_dir_all(&dir);
        let path = dir.join("settings.json");

        let settings = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<AppSettings>(&s).ok())
            .unwrap_or_default();

        Self {
            settings: Mutex::new(settings),
            path,
        }
    }

    pub fn save(&self) -> Result<(), String> {
        let data = self
            .settings
            .lock()
            .map_err(|e| e.to_string())?
            .clone();
        let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
        fs::write(&self.path, json).map_err(|e| e.to_string())?;
        Ok(())
    }
}
