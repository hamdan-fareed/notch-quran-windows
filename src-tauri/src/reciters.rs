use crate::settings::{CustomReciterMeta, SettingsStore};
use directories::ProjectDirs;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;
use walkdir::WalkDir;
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourcePaths {
    pub resources_dir: String,
    pub custom_reciters_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReciterInfo {
    pub id: String,
    pub name: String,
    pub is_built_in: bool,
    pub folder_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MunajjamProgressEvent {
    pub stage: String,
    pub surah: u32,
    pub progress: f64,
    pub message: String,
    pub done: bool,
    pub error: Option<String>,
    pub reciter: Option<ReciterInfo>,
}

pub fn resolve_resources_dir(app: &AppHandle) -> PathBuf {
    if let Ok(res_dir) = app.path().resource_dir() {
        let candidate = res_dir.join("Resources");
        if candidate.join("Data").is_dir() {
            return candidate;
        }
        if res_dir.join("Data").is_dir() {
            return res_dir;
        }
    }

    // Dev fallback: workspace root /Resources
    if let Ok(cwd) = std::env::current_dir() {
        for base in [cwd.as_path(), cwd.parent().unwrap_or(cwd.as_path())] {
            let candidate = base.join("Resources");
            if candidate.join("Data").is_dir() {
                return candidate;
            }
        }
    }

    PathBuf::from("Resources")
}

pub fn custom_reciters_root() -> PathBuf {
    let dir = ProjectDirs::from("com", "NotchQuran", "NotchQuran")
        .map(|p| p.data_dir().to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."))
        .join("CustomReciters");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn built_in_reciters(resources_dir: &Path) -> Vec<ReciterInfo> {
    let audio_dir = resources_dir.join("Audio");
    vec![
        ReciterInfo {
            id: "abu_bakr_shatri".to_string(),
            name: "Abu Bakr al-Shatri".to_string(),
            is_built_in: true,
            folder_path: audio_dir.join("abu_bakr_shatri").to_string_lossy().to_string(),
        },
        ReciterInfo {
            id: "maher_al_muaiqly".to_string(),
            name: "Maher al-Muaiqly".to_string(),
            is_built_in: true,
            folder_path: audio_dir.join("maher_al_muaiqly").to_string_lossy().to_string(),
        },
        ReciterInfo {
            id: "yasser_al_dosari".to_string(),
            name: "Yasser al-Dosari".to_string(),
            is_built_in: true,
            folder_path: audio_dir.join("yasser_al_dosari").to_string_lossy().to_string(),
        },
    ]
}

pub fn resolve_surah_audio_path(
    app: &AppHandle,
    reciter_id: &str,
    surah_id: u32,
) -> Option<String> {
    let rec = list_all_reciters(app)
        .into_iter()
        .find(|r| r.id == reciter_id)?;
    let padded = format!("{:03}", surah_id);
    let folder = PathBuf::from(&rec.folder_path);
    for ext in ["m4a", "mp3", "wav"] {
        let candidate = folder.join(format!("{padded}.{ext}"));
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    None
}

pub fn list_all_reciters(app: &AppHandle) -> Vec<ReciterInfo> {
    let res_dir = resolve_resources_dir(app);
    let mut list = built_in_reciters(&res_dir);

    let store = app.state::<SettingsStore>();
    if let Ok(guard) = store.settings.lock() {
        for c in &guard.custom_reciters {
            if Path::new(&c.folder_path).is_dir() {
                list.push(ReciterInfo {
                    id: c.id.clone(),
                    name: c.name.clone(),
                    is_built_in: false,
                    folder_path: c.folder_path.clone(),
                });
            }
        }
    }
    list
}

fn find_or_create_custom_reciter(app: &AppHandle, name: &str) -> Result<CustomReciterMeta, String> {
    let clean_name = if name.trim().is_empty() {
        "Custom Reciter".to_string()
    } else {
        name.trim().to_string()
    };

    let store = app.state::<SettingsStore>();
    {
        let guard = store.settings.lock().map_err(|e| e.to_string())?;
        if let Some(existing) = guard
            .custom_reciters
            .iter()
            .find(|r| r.name.eq_ignore_ascii_case(&clean_name))
        {
            return Ok(existing.clone());
        }
    }

    let id = format!("custom_{}", Uuid::new_v4().simple());
    let folder = custom_reciters_root().join(&id);
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;

    let meta = CustomReciterMeta {
        id,
        name: clean_name,
        folder_path: folder.to_string_lossy().to_string(),
    };

    {
        let mut guard = store.settings.lock().map_err(|e| e.to_string())?;
        guard.custom_reciters.push(meta.clone());
    }
    store.save()?;
    Ok(meta)
}

pub fn rename_custom_reciter(app: &AppHandle, id: &str, new_name: &str) -> Result<(), String> {
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err("Reciter name cannot be empty".to_string());
    }
    let store = app.state::<SettingsStore>();
    {
        let mut guard = store.settings.lock().map_err(|e| e.to_string())?;
        if let Some(r) = guard.custom_reciters.iter_mut().find(|r| r.id == id) {
            r.name = trimmed.to_string();
        }
    }
    store.save()
}

pub fn delete_custom_reciter(app: &AppHandle, id: &str) -> Result<(), String> {
    let store = app.state::<SettingsStore>();
    let removed_path: Option<String>;
    {
        let mut guard = store.settings.lock().map_err(|e| e.to_string())?;
        removed_path = guard
            .custom_reciters
            .iter()
            .find(|r| r.id == id)
            .map(|r| r.folder_path.clone());
        guard.custom_reciters.retain(|r| r.id != id);
        if guard.last_reciter_id == id {
            guard.last_reciter_id = "abu_bakr_shatri".to_string();
        }
    }
    store.save()?;
    if let Some(p) = removed_path {
        let _ = fs::remove_dir_all(p);
    }
    Ok(())
}

pub fn import_zip_pack(
    app: &AppHandle,
    zip_path: &str,
    reciter_name: Option<String>,
) -> Result<ReciterInfo, String> {
    let file = File::open(zip_path).map_err(|e| format!("Cannot open zip: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("Invalid zip archive: {e}"))?;

    let fallback_name = Path::new(zip_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported Reciter")
        .replace(['-', '_'], " ");
    let target_name = reciter_name
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(fallback_name);

    let meta = find_or_create_custom_reciter(app, &target_name)?;
    let dest_dir = PathBuf::from(&meta.folder_path);

    // Extract to temp dir first so we can normalize nested folders
    let temp_dir = custom_reciters_root().join(format!("tmp_{}", Uuid::new_v4().simple()));
    fs::create_dir_all(&temp_dir).map_err(|e| e.to_string())?;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = entry.enclosed_name() else {
            continue;
        };
        let out_path = temp_dir.join(rel);
        if entry.is_dir() {
            let _ = fs::create_dir_all(&out_path);
        } else {
            if let Some(parent) = out_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let mut outfile = File::create(&out_path).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut outfile).map_err(|e| e.to_string())?;
        }
    }

    // Locate timestamps.json and audio files
    let mut has_timestamps = false;
    let mut raw_audio_files: Vec<PathBuf> = Vec::new();

    for entry in WalkDir::new(&temp_dir).into_iter().filter_map(|e| e.ok()) {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let fname = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if fname == "timestamps.json" {
            has_timestamps = true;
            let _ = fs::copy(p, dest_dir.join("timestamps.json"));
        } else if fname.ends_with(".m4a") || fname.ends_with(".mp3") || fname.ends_with(".wav") {
            raw_audio_files.push(p.to_path_buf());
        }
    }

    if has_timestamps {
        for audio in &raw_audio_files {
            if let Some(name) = audio.file_name() {
                let _ = fs::copy(audio, dest_dir.join(name));
            }
        }
        let _ = fs::remove_dir_all(&temp_dir);
        return Ok(ReciterInfo {
            id: meta.id,
            name: meta.name,
            is_built_in: false,
            folder_path: meta.folder_path,
        });
    }

    let _ = fs::remove_dir_all(&temp_dir);
    Err("No timestamps.json found in zip. Use 'Select MP3 / Folder' for unaligned audio.".to_string())
}

fn resolve_munajjam_sidecar(app: &AppHandle) -> Option<(PathBuf, Option<PathBuf>)> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let engine_dir = res_dir.join("MunajjamEngine");
        let exe = engine_dir.join("munajjam-cli.exe");
        if exe.is_file() {
            return Some((exe, Some(engine_dir)));
        }
    }
    None
}

pub fn align_audio_paths(
    app: AppHandle,
    paths: Vec<String>,
    reciter_name: String,
    default_surah: u32,
) {
    std::thread::spawn(move || {
        let emit_progress = |ev: MunajjamProgressEvent| {
            let _ = app.emit("munajjam:progress", ev);
        };

        let meta = match find_or_create_custom_reciter(&app, &reciter_name) {
            Ok(m) => m,
            Err(e) => {
                emit_progress(MunajjamProgressEvent {
                    stage: "error".into(),
                    surah: 0,
                    progress: 0.0,
                    message: e.clone(),
                    done: true,
                    error: Some(e),
                    reciter: None,
                });
                return;
            }
        };

        // Expand any folders into audio files
        let mut audio_files: Vec<PathBuf> = Vec::new();
        for p_str in &paths {
            let p = PathBuf::from(p_str);
            if p.is_dir() {
                for entry in WalkDir::new(&p).into_iter().filter_map(|e| e.ok()) {
                    let ep = entry.path();
                    if ep.is_file() {
                        let ext = ep
                            .extension()
                            .and_then(|s| s.to_str())
                            .unwrap_or("")
                            .to_lowercase();
                        if matches!(ext.as_str(), "mp3" | "m4a" | "wav" | "ogg" | "flac") {
                            audio_files.push(ep.to_path_buf());
                        }
                    }
                }
            } else if p.is_file() {
                audio_files.push(p);
            }
        }

        if audio_files.is_empty() {
            let msg = "No supported audio files (.mp3, .m4a, .wav) found.".to_string();
            emit_progress(MunajjamProgressEvent {
                stage: "error".into(),
                surah: 0,
                progress: 0.0,
                message: msg.clone(),
                done: true,
                error: Some(msg),
                reciter: None,
            });
            return;
        }

        // Build manifest: [{"surah": N, "audio": "..."}]
        let mut manifest_items = Vec::new();
        for file in &audio_files {
            let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or("");
            let detected_surah = stem
                .split(|c: char| !c.is_ascii_digit())
                .find(|part| !part.is_empty())
                .and_then(|digits| digits.parse::<u32>().ok())
                .filter(|&n| (1..=114).contains(&n))
                .unwrap_or(default_surah);

            manifest_items.push(serde_json::json!({
                "surah": detected_surah,
                "audio": file.to_string_lossy().to_string(),
            }));
        }

        let manifest_path =
            PathBuf::from(&meta.folder_path).join(format!("manifest_{}.json", Uuid::new_v4().simple()));
        if let Err(e) = fs::write(
            &manifest_path,
            serde_json::to_string_pretty(&manifest_items).unwrap_or_default(),
        ) {
            let msg = format!("Failed to write manifest: {e}");
            emit_progress(MunajjamProgressEvent {
                stage: "error".into(),
                surah: 0,
                progress: 0.0,
                message: msg.clone(),
                done: true,
                error: Some(msg),
                reciter: None,
            });
            return;
        }

        let Some((sidecar_exe, engine_dir)) = resolve_munajjam_sidecar(&app) else {
            let _ = fs::remove_file(&manifest_path);
            let msg = "MunajjamEngine sidecar is not bundled in this dev preview. Use 'Import .zip' or build with Windows CI.".to_string();
            emit_progress(MunajjamProgressEvent {
                stage: "error".into(),
                surah: 0,
                progress: 0.0,
                message: msg.clone(),
                done: true,
                error: Some(msg),
                reciter: None,
            });
            return;
        };

        let mut cmd = Command::new(&sidecar_exe);
        cmd.arg("--manifest")
            .arg(&manifest_path)
            .arg("--output-dir")
            .arg(&meta.folder_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Some(dir) = engine_dir {
            let model_dir = dir.join("model");
            if model_dir.is_dir() {
                cmd.arg("--model-dir").arg(&model_dir);
            }
            let ffmpeg_exe = dir.join("ffmpeg.exe");
            if ffmpeg_exe.is_file() {
                cmd.arg("--ffmpeg").arg(&ffmpeg_exe);
            }
        }

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                let _ = fs::remove_file(&manifest_path);
                let msg = format!("Failed to launch MunajjamEngine: {e}");
                emit_progress(MunajjamProgressEvent {
                    stage: "error".into(),
                    surah: 0,
                    progress: 0.0,
                    message: msg.clone(),
                    done: true,
                    error: Some(msg),
                    reciter: None,
                });
                return;
            }
        };

        if let Some(stdout) = child.stdout.take() {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) {
                    emit_progress(MunajjamProgressEvent {
                        stage: v.get("stage").and_then(|s| s.as_str()).unwrap_or("align").into(),
                        surah: v.get("surah").and_then(|s| s.as_u64()).unwrap_or(0) as u32,
                        progress: v.get("progress").and_then(|s| s.as_f64()).unwrap_or(0.0),
                        message: v.get("message").and_then(|s| s.as_str()).unwrap_or("").into(),
                        done: false,
                        error: None,
                        reciter: None,
                    });
                }
            }
        }

        let status = child.wait();
        let _ = fs::remove_file(&manifest_path);

        match status {
            Ok(s) if s.success() => {
                emit_progress(MunajjamProgressEvent {
                    stage: "done".into(),
                    surah: 0,
                    progress: 1.0,
                    message: format!("Ready: {}", meta.name),
                    done: true,
                    error: None,
                    reciter: Some(ReciterInfo {
                        id: meta.id,
                        name: meta.name,
                        is_built_in: false,
                        folder_path: meta.folder_path,
                    }),
                });
            }
            _ => {
                let msg = "Munajjam alignment failed. Check audio format and try again.".to_string();
                emit_progress(MunajjamProgressEvent {
                    stage: "error".into(),
                    surah: 0,
                    progress: 0.0,
                    message: msg.clone(),
                    done: true,
                    error: Some(msg),
                    reciter: None,
                });
            }
        }
    });
}
