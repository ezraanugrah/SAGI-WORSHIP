import {
  validSongInput,
  type SectionType,
  type Song,
  type SongInput,
} from "../domain/models";

/**
 * Pengaturan › Cadangan & data › "Cadangan lagu": every song in Musik in one
 * plain JSON file, to keep a copy or to move the songs to another laptop.
 * Importing only adds songs; nothing already on this laptop is changed.
 */
export const SONG_FILE_FORMAT = "sagi-songs";
export const SONG_FILE_VERSION = 1;
/** Large enough for thousands of songs, small enough to read at once. */
export const SONG_FILE_MAX_BYTES = 20 * 1024 * 1024;
const MAX_SONGS = 10000;

export type SongFileSong = {
  id: string;
  title: string;
  author: string;
  category: string;
  language: string;
  sections: { id: string; type: SectionType; label: string; text: string }[];
  order: string[];
  /**
   * Latar lagu. Kept on import only when this laptop has that background
   * (Hitam always; a picture background after Cadangan & Pemulihan).
   */
  themeId?: string;
};
export type SongFile = {
  format: typeof SONG_FILE_FORMAT;
  version: number;
  exportedAt: string;
  count: number;
  songs: SongFileSong[];
};

export function songFileName(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `lagu-sagi-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`;
}

export function songFile(songs: Song[], date = new Date()): SongFile {
  return {
    format: SONG_FILE_FORMAT,
    version: SONG_FILE_VERSION,
    exportedAt: date.toISOString(),
    count: songs.length,
    songs: songs.map((s) => ({
      id: s.id,
      title: s.title,
      author: s.author,
      category: s.category,
      language: s.language,
      sections: s.sections.map((x) => ({
        id: x.id,
        type: x.type,
        label: x.label,
        text: x.text,
      })),
      order: [...s.order],
      ...(s.themeId ? { themeId: s.themeId } : {}),
    })),
  };
}

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Reads an exported song file. Throws a plain message when the file is not
 * one; songs that fail validation are counted, not imported.
 */
export function readSongFile(text: string): {
  songs: (SongInput & { id: string })[];
  invalid: number;
} {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("File ini bukan ekspor lagu SAGI.");
  }
  if (
    !record(value) ||
    value.format !== SONG_FILE_FORMAT ||
    !Array.isArray(value.songs)
  )
    throw new Error("File ini bukan ekspor lagu SAGI.");
  if (typeof value.version !== "number" || value.version > SONG_FILE_VERSION)
    throw new Error(
      "File ini dibuat oleh versi SAGI yang lebih baru. Perbarui aplikasi dulu.",
    );
  if (value.songs.length > MAX_SONGS)
    throw new Error(`File berisi lebih dari ${MAX_SONGS} lagu.`);
  const songs: (SongInput & { id: string })[] = [];
  let invalid = 0;
  for (const raw of value.songs) {
    const song = songOf(raw);
    if (song) songs.push(song);
    else invalid++;
  }
  return { songs, invalid };
}

function songOf(raw: unknown): (SongInput & { id: string }) | null {
  if (
    !record(raw) ||
    typeof raw.id !== "string" ||
    !Array.isArray(raw.sections)
  )
    return null;
  const id = raw.id;
  const plain: SongInput = {
    title: typeof raw.title === "string" ? raw.title.trim() : "",
    author: typeof raw.author === "string" ? raw.author : "",
    category: typeof raw.category === "string" ? raw.category : "",
    language: typeof raw.language === "string" ? raw.language : "Indonesia",
    sections: raw.sections.map((s) =>
      record(s) ? { ...s, songId: id } : s,
    ) as SongInput["sections"],
    order: raw.order as string[],
  };
  const themed: SongInput =
    typeof raw.themeId === "string"
      ? { ...plain, themeId: raw.themeId }
      : plain;
  if (validSongInput(themed, id)) return { ...themed, id };
  // A background this version does not know is dropped, not the song.
  return validSongInput(plain, id) ? { ...plain, id } : null;
}

/**
 * The same song twice: same title, author and lyrics in the same order. Part
 * names are compared as shown.
 */
export function songFingerprint(song: SongInput) {
  return JSON.stringify([
    song.title.trim().toLowerCase(),
    song.author.trim().toLowerCase(),
    song.order.map((key) => {
      const part = song.sections.find((s) => s.id === key);
      return part
        ? [(part.label.trim() || part.type).toLowerCase(), part.text.trim()]
        : null;
    }),
  ]);
}
