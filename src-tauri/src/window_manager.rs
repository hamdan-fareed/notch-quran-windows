use crate::settings::{SettingsStore, WindowBounds};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const NOTCH_IDLE_W: f64 = 140.0;
pub const NOTCH_IDLE_H: f64 = 24.0;

pub const NOTCH_PLAYING_W: f64 = 344.0;
pub const NOTCH_PLAYING_H: f64 = 34.0;

pub const NOTCH_DRAWER_W: f64 = 556.0;
pub const NOTCH_DRAWER_H: f64 = 372.0;

#[cfg(target_os = "macos")]
const NOTCH_TOP_OFFSET: f64 = 38.0;
#[cfg(not(target_os = "macos"))]
const NOTCH_TOP_OFFSET: f64 = 0.0;

// 0 = idle, 1 = playing, 2 = drawer
static CURRENT_NOTCH_MODE: AtomicU8 = AtomicU8::new(0);
static OPEN_ON_HOVER_ENABLED: AtomicBool = AtomicBool::new(true);

pub fn set_open_on_hover_enabled(enabled: bool) {
    OPEN_ON_HOVER_ENABLED.store(enabled, Ordering::Relaxed);
}

fn primary_monitor_width(app: &AppHandle) -> f64 {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        return monitor.size().width as f64 / scale;
    }
    1440.0
}

pub fn create_notch_window(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window("notch").is_some() {
        return Ok(());
    }

    let screen_w = primary_monitor_width(app);
    let x = ((screen_w - NOTCH_IDLE_W) / 2.0).round();

    let win = WebviewWindowBuilder::new(
        app,
        "notch",
        WebviewUrl::App("index.html?window=notch".into()),
    )
    .title("Notch Quran")
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .inner_size(NOTCH_IDLE_W, NOTCH_IDLE_H)
    .position(x, NOTCH_TOP_OFFSET)
    .visible(true)
    .build()
    .map_err(|e| e.to_string())?;

    let win_clone = win.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = win_clone.show();
        }
    });

    #[cfg(target_os = "macos")]
    {
        let _ = win.set_visible_on_all_workspaces(true);
    }

    start_hover_polling(app.clone());

    Ok(())
}

fn start_hover_polling(app: AppHandle) {
    std::thread::spawn(move || {
        let mut inside_ms: u64 = 0;
        let mut outside_ms: u64 = 0;
        let mut sent_open = false;
        let mut sent_close = false;
        let mut last_mode = CURRENT_NOTCH_MODE.load(Ordering::Relaxed);

        loop {
            std::thread::sleep(Duration::from_millis(50));

            let Ok(cursor) = app.cursor_position() else {
                continue;
            };
            let Ok(Some(monitor)) = app.primary_monitor() else {
                continue;
            };

            let scale = monitor.scale_factor();
            let screen_w = monitor.size().width as f64 / scale;
            let origin_x = monitor.position().x as f64 / scale;
            let origin_y = monitor.position().y as f64 / scale;

            let cx = cursor.x / scale;
            let cy = cursor.y / scale;

            let mode = CURRENT_NOTCH_MODE.load(Ordering::Relaxed);
            let (w, h) = match mode {
                2 => (NOTCH_DRAWER_W, NOTCH_DRAWER_H),
                1 => (NOTCH_PLAYING_W, NOTCH_PLAYING_H),
                _ => (NOTCH_IDLE_W, 28.0),
            };

            // Prefer actual OS-placed window position so OS menu-bar clamping never causes hit-rect drift
            let (rect_x, rect_y) = if let Some(win) = app.get_webview_window("notch") {
                if let Ok(pos) = win.outer_position() {
                    (pos.x as f64 / scale, pos.y as f64 / scale)
                } else {
                    (origin_x + ((screen_w - w) * 0.5), origin_y + NOTCH_TOP_OFFSET)
                }
            } else {
                (origin_x + ((screen_w - w) * 0.5), origin_y + NOTCH_TOP_OFFSET)
            };

            let is_inside =
                cx >= rect_x && cx <= rect_x + w && cy >= rect_y && cy <= rect_y + h;

            if mode != last_mode {
                // If drawer just collapsed while cursor is over the pill, require leaving before hover-reopen
                if last_mode == 2 && mode != 2 {
                    sent_open = is_inside;
                    inside_ms = 0;
                }
                if mode == 2 {
                    sent_close = false;
                    outside_ms = 0;
                }
                last_mode = mode;
            }

            if mode != 2 {
                outside_ms = 0;
                sent_close = false;
                if !OPEN_ON_HOVER_ENABLED.load(Ordering::Relaxed) {
                    inside_ms = 0;
                    sent_open = false;
                    continue;
                }
                if is_inside {
                    if !sent_open {
                        inside_ms = inside_ms.saturating_add(50);
                        if inside_ms >= 200 {
                            sent_open = true;
                            let _ = app.emit("notch:hover-state", "open");
                        }
                    }
                } else {
                    inside_ms = 0;
                    sent_open = false;
                }
            } else {
                inside_ms = 0;
                if is_inside {
                    outside_ms = 0;
                    sent_close = false;
                } else if !sent_close {
                    outside_ms = outside_ms.saturating_add(50);
                    if outside_ms >= 400 {
                        sent_close = true;
                        let _ = app.emit("notch:hover-state", "close");
                    }
                }
            }
        }
    });
}

pub fn set_notch_mode(app: &AppHandle, mode: &str, focus: bool) -> Result<(), String> {
    let win = app
        .get_webview_window("notch")
        .ok_or_else(|| "Notch window not found".to_string())?;

    let (mode_code, w, h) = match mode {
        "drawer" => (2, NOTCH_DRAWER_W, NOTCH_DRAWER_H),
        "playing" => (1, NOTCH_PLAYING_W, NOTCH_PLAYING_H),
        _ => (0, NOTCH_IDLE_W, NOTCH_IDLE_H),
    };
    CURRENT_NOTCH_MODE.store(mode_code, Ordering::Relaxed);

    let screen_w = primary_monitor_width(app);
    let x = ((screen_w - w) / 2.0).round();

    win.set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())?;
    win.set_position(LogicalPosition::new(x, NOTCH_TOP_OFFSET))
        .map_err(|e| e.to_string())?;
    let _ = win.show();

    if mode == "drawer" && focus {
        let _ = win.set_focus();
    }

    Ok(())
}

pub fn open_expanded_window(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("expanded") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = app.emit("expanded:visibility", true);
        let _ = app.emit("expanded:opened", ());
        return Ok(());
    }

    let bounds = app
        .state::<SettingsStore>()
        .settings
        .lock()
        .ok()
        .and_then(|s| s.expanded_bounds.clone());

    let mut builder = WebviewWindowBuilder::new(
        app,
        "expanded",
        WebviewUrl::App("index.html?window=expanded".into()),
    )
    .title("Notch Quran")
    .decorations(true)
    .resizable(true)
    .min_inner_size(620.0, 400.0)
    .visible(true);

    if let Some(b) = bounds {
        builder = builder
            .inner_size(b.width.max(620) as f64, b.height.max(400) as f64)
            .position(b.x as f64, b.y as f64);
    } else {
        builder = builder.inner_size(780.0, 520.0).center();
    }

    let win = builder.build().map_err(|e| e.to_string())?;
    let app_handle = app.clone();
    let win_clone = win.clone();

    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            save_expanded_bounds(&app_handle, &win_clone);
            let _ = win_clone.hide();
            let _ = app_handle.emit("expanded:visibility", false);
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            save_expanded_bounds(&app_handle, &win_clone);
        }
        _ => {}
    });

    let _ = app.emit("expanded:visibility", true);
    Ok(())
}

pub fn close_expanded_window(app: &AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("expanded") {
        save_expanded_bounds(app, &win);
        let _ = win.hide();
    }
    let _ = app.emit("expanded:visibility", false);
    Ok(())
}

fn save_expanded_bounds(app: &AppHandle, win: &tauri::WebviewWindow) {
    let scale = win.scale_factor().unwrap_or(1.0);
    if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
        let store = app.state::<SettingsStore>();
        if let Ok(mut guard) = store.settings.lock() {
            guard.expanded_bounds = Some(WindowBounds {
                x: (pos.x as f64 / scale).round() as i32,
                y: (pos.y as f64 / scale).round() as i32,
                width: (size.width as f64 / scale).round() as u32,
                height: (size.height as f64 / scale).round() as u32,
            });
        }
        let _ = store.save();
    }
}
