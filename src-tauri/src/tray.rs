use crate::window_manager;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager,
};

pub fn setup_tray(app: &AppHandle) -> Result<(), String> {
    let toggle_drawer =
        MenuItem::with_id(app, "toggle_drawer", "Show / Hide Notch Drawer", true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let open_window =
        MenuItem::with_id(app, "open_window", "Open Desktop Window", true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let open_settings =
        MenuItem::with_id(app, "open_settings", "Settings...", true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(app, "quit", "Quit Notch Quran", true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        app,
        &[&toggle_drawer, &open_window, &open_settings, &sep, &quit],
    )
    .map_err(|e| e.to_string())?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| "Missing default icon".to_string())?;

    TrayIconBuilder::with_id("notch-quran-tray")
        .icon(icon)
        .tooltip("Notch Quran")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_drawer" => {
                let _ = app.emit("notch:toggle-shortcut", ());
            }
            "open_window" => {
                let _ = window_manager::open_expanded_window(app);
            }
            "open_settings" => {
                let _ = app.emit("notch:open-settings", ());
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("notch") {
                    let _ = win.show();
                }
                let _ = app.emit("notch:toggle-shortcut", ());
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;

    Ok(())
}
