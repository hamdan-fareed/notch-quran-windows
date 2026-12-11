use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub fn register_shortcut(app: &AppHandle, accelerator: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    gs.on_shortcut(accelerator, |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let _ = app.emit("notch:toggle-shortcut", ());
        }
    })
    .map_err(|e| format!("Failed to register shortcut '{accelerator}': {e}"))?;

    Ok(())
}
