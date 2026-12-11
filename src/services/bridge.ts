import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppSettings,
  MunajjamProgressEvent,
  Reciter,
  ResourcePaths,
} from "../models/quran";

export const bridge = {
  getAppSettings: () => invoke<AppSettings>("get_app_settings"),
  savePlaybackPrefs: (prefs: {
    lastSurahId: number;
    lastAyah: number;
    lastReciterId: string;
    openOnHoverEnabled: boolean;
    soundEffectsEnabled: boolean;
  }) => invoke<void>("save_playback_prefs", { prefs }),
  saveAppSettings: (settings: AppSettings) =>
    invoke<void>("save_app_settings", { settings }),
  resolveSurahAudio: (reciterId: string, surahId: number) =>
    invoke<string | null>("resolve_surah_audio", { reciterId, surahId }),
  getResourcePaths: () => invoke<ResourcePaths>("get_resource_paths"),
  listReciters: () => invoke<Reciter[]>("list_reciters"),
  renameCustomReciter: (id: string, newName: string) =>
    invoke<void>("rename_custom_reciter", { id, newName }),
  deleteCustomReciter: (id: string) =>
    invoke<void>("delete_custom_reciter", { id }),
  importReciterZip: (zipPath: string, reciterName?: string) =>
    invoke<Reciter>("import_reciter_zip", { zipPath, reciterName }),
  alignCustomAudio: (
    paths: string[],
    reciterName: string,
    defaultSurah: number
  ) =>
    invoke<void>("align_custom_audio", { paths, reciterName, defaultSurah }),
  openCustomRecitersFolder: () => invoke<void>("open_custom_reciters_folder"),
  setNotchMode: (mode: "idle" | "playing" | "drawer", focus = false) =>
    invoke<void>("set_notch_mode", { mode, focus }),
  openExpandedWindow: () => invoke<void>("open_expanded_window"),
  closeExpandedWindow: () => invoke<void>("close_expanded_window"),
  updateGlobalHotkey: (accelerator: string, displayLabel: string) =>
    invoke<void>("update_global_hotkey", { accelerator, displayLabel }),
  getAutostartEnabled: () => invoke<boolean>("get_autostart_enabled"),
  setAutostartEnabled: (enabled: boolean) =>
    invoke<void>("set_autostart_enabled", { enabled }),
  quitApp: () => invoke<void>("quit_app"),
  toAssetUrl: (filePath: string) => convertFileSrc(filePath),
  copyText: (text: string) => writeText(text),
  pickFiles: (options: {
    multiple?: boolean;
    directory?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => open(options),
  emit,
  listen,
  onMunajjamProgress: (
    cb: (ev: MunajjamProgressEvent) => void
  ): Promise<UnlistenFn> =>
    listen<MunajjamProgressEvent>("munajjam:progress", (e) => cb(e.payload)),
};
