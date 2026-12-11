import type { AyahTimestamp, Chapter, Reciter, Verse } from "../models/quran";
import { bridge } from "./bridge";

function joinPath(base: string, ...parts: string[]): string {
  const sep = base.includes("\\") ? "\\" : "/";
  const cleanBase = base.replace(/[\\/]+$/, "");
  return [cleanBase, ...parts.map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ""))].join(
    sep
  );
}

export class QuranDataStore {
  chapters: Chapter[] = [];
  versesBySurah: Record<string, Verse[]> = {};
  reciters: Reciter[] = [];
  resourcesDir = "";
  private timestampCache = new Map<string, Record<string, AyahTimestamp[]>>();

  async init(): Promise<void> {
    const paths = await bridge.getResourcePaths();
    this.resourcesDir = paths.resourcesDir;

    await this.loadBundledFonts();

    const [chaptersRes, versesRes, reciters] = await Promise.all([
      fetch(bridge.toAssetUrl(joinPath(this.resourcesDir, "Data", "chapters.json"))),
      fetch(bridge.toAssetUrl(joinPath(this.resourcesDir, "Data", "hilali_khan.json"))),
      bridge.listReciters(),
    ]);

    this.chapters = (await chaptersRes.json()) as Chapter[];
    this.versesBySurah = (await versesRes.json()) as Record<string, Verse[]>;
    this.reciters = reciters;
  }

  private async loadBundledFonts(): Promise<void> {
    const weights: Array<{ file: string; weight: string }> = [
      { file: "Figtree-Regular.ttf", weight: "400" },
      { file: "Figtree-Medium.ttf", weight: "500" },
      { file: "Figtree-SemiBold.ttf", weight: "600" },
    ];

    await Promise.all(
      weights.map(async ({ file, weight }) => {
        try {
          const url = bridge.toAssetUrl(joinPath(this.resourcesDir, "Fonts", file));
          const face = new FontFace("Figtree", `url("${url}")`, { weight });
          const loaded = await face.load();
          document.fonts.add(loaded);
        } catch {
          // Fallback to system sans if font fails
        }
      })
    );
  }

  async refreshReciters(): Promise<void> {
    this.reciters = await bridge.listReciters();
    this.timestampCache.clear();
  }

  chapter(surahId: number): Chapter | undefined {
    return this.chapters.find((c) => c.id === surahId);
  }

  verses(surahId: number): Verse[] {
    return this.versesBySurah[String(surahId)] ?? [];
  }

  reciter(reciterId: string): Reciter | undefined {
    return this.reciters.find((r) => r.id === reciterId);
  }

  async timestamps(reciterId: string, surahId: number): Promise<AyahTimestamp[]> {
    const rec = this.reciter(reciterId);
    if (!rec) return [];

    let map = this.timestampCache.get(reciterId);
    if (!map) {
      try {
        const res = await fetch(
          bridge.toAssetUrl(joinPath(rec.folderPath, "timestamps.json"))
        );
        if (res.ok) {
          map = (await res.json()) as Record<string, AyahTimestamp[]>;
          this.timestampCache.set(reciterId, map);
        }
      } catch {
        return [];
      }
    }
    return map?.[String(surahId)] ?? [];
  }

  async audioUrl(reciterId: string, surahId: number): Promise<string | null> {
    const rec = this.reciter(reciterId);
    if (!rec) return null;

    const padded = String(surahId).padStart(3, "0");
    for (const ext of ["m4a", "mp3", "wav"]) {
      const candidate = bridge.toAssetUrl(
        joinPath(rec.folderPath, `${padded}.${ext}`)
      );
      try {
        const resp = await fetch(candidate, { method: "HEAD" });
        if (resp.ok) return candidate;
      } catch {
        // try next extension
      }
    }
    return null;
  }

  async firstAvailableSurah(reciterId: string): Promise<number | null> {
    const rec = this.reciter(reciterId);
    if (!rec) return null;
    const ts = await this.timestamps(reciterId, 1);
    if (ts.length > 0) return 1;

    const map = this.timestampCache.get(reciterId);
    if (map) {
      const keys = Object.keys(map)
        .map((k) => Number(k))
        .filter((n) => !Number.isNaN(n))
        .sort((a, b) => a - b);
      if (keys.length > 0) return keys[0];
    }
    return null;
  }
}
