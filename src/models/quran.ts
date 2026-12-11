export interface Chapter {
  id: number;
  name_simple: string;
  name_arabic: string;
  revelation_place: string;
  verses_count: number;
  translated_name: string;
}

export interface Verse {
  ayah: number;
  verse_key: string;
  text: string;
}

export interface AyahTimestamp {
  ayah: number;
  start_ms: number;
  end_ms: number;
}

export interface Reciter {
  id: string;
  name: string;
  isBuiltIn: boolean;
  folderPath: string;
}

export type NotchOpenTrigger = "none" | "hover" | "shortcut";
export type ActiveSelectorDropdown = "none" | "surah" | "ayah" | "reciter";

export interface HotkeyConfig {
  accelerator: string;
  displayLabel: string;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AppSettings {
  lastSurahId: number;
  lastAyah: number;
  lastReciterId: string;
  openOnHoverEnabled: boolean;
  soundEffectsEnabled: boolean;
  hotkey: HotkeyConfig;
  expandedBounds?: WindowBounds | null;
  customReciters: Array<{ id: string; name: string; folderPath: string }>;
}

export interface MunajjamProgressEvent {
  stage: string;
  surah: number;
  progress: number;
  message: string;
  done: boolean;
  error?: string | null;
  reciter?: Reciter | null;
}

export interface ResourcePaths {
  resourcesDir: string;
  customRecitersDir: string;
}
