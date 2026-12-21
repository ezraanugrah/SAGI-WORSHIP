import { useEffect, useRef, useState } from "react";
import { Download, Music, Upload } from "lucide-react";
import { t } from "../i18n";
import type { Repository } from "../data/repository";
import {
  readSongFile,
  songFile,
  songFileName,
  SONG_FILE_MAX_BYTES,
} from "../data/songTransfer";

/**
 * Pengaturan › Cadangan & data: every song in Musik saved to one file
 * (Ekspor) and added back from it (Impor), e.g. when moving to a new laptop.
 */
export function SongTransfer({
  repo,
  editable,
}: {
  repo: Repository;
  editable: boolean;
}) {
  const [count, setCount] = useState<number | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [kept, setKept] = useState<boolean | null>(null),
    file = useRef<HTMLInputElement>(null);
  async function refresh() {
    try {
      setCount((await repo.load()).songs.length);
    } catch {
      setCount(null);
    }
  }
  useEffect(() => {
    void refresh();
    void navigator.storage
      ?.persisted?.()
      .then(setKept)
      .catch(() => setKept(null));
  }, [repo]);
  async function exportSongs() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const songs = (await repo.load()).songs,
        name = songFileName(),
        blob = new Blob([JSON.stringify(songFile(songs), null, 1)], {
          type: "application/json",
        }),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setCount(songs.length);
      setMessage(
        t(
          "{n} lagu diekspor ke {name}. Simpan file ini di flashdisk atau Google Drive.",
          { n: songs.length, name },
        ),
      );
    } catch (e) {
      setError(t("Ekspor gagal: {m}", { m: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  }
  async function importSongs(picked: File) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (picked.size > SONG_FILE_MAX_BYTES)
        throw new Error("File terlalu besar untuk ekspor lagu.");
      const { songs, invalid } = readSongFile(await picked.text());
      const { added, skipped } = await repo.importSongs(songs);
      const parts = [
        t("{n} lagu ditambahkan ke Musik", { n: added }),
        skipped ? t("{n} sudah ada", { n: skipped }) : "",
        invalid ? t("{n} rusak dan dilewati", { n: invalid }) : "",
      ].filter(Boolean);
      setMessage(`${t("Impor selesai")}: ${parts.join(", ")}.`);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel settings-panel song-transfer">
      <div className="panel-title">
        <span>
          <Music size={18} />
          {t("Cadangan lagu")}
        </span>
      </div>
      <div className="settings-content">
        <p data-testid="song-count">
          {count === null
            ? t("Menghitung lagu…")
            : t("{n} lagu di Musik, tersimpan di laptop ini.", { n: count })}
        </p>
        <p className="field-help">
          {t(
            "Ekspor menyimpan semua lagu Musik ke satu file. Di laptop lain, buka Pengaturan lalu klik Impor lagu. Impor hanya menambah lagu; lagu yang sudah ada tidak diubah.",
          )}
        </p>
        <div className="settings-actions">
          <button
            className="button primary"
            disabled={busy || !count}
            onClick={() => void exportSongs()}
          >
            <Download size={14} aria-hidden="true" /> {t("Ekspor semua lagu")}
          </button>
          <button
            className="button secondary"
            disabled={busy || !editable}
            onClick={() => file.current?.click()}
          >
            <Upload size={14} aria-hidden="true" /> {t("Impor lagu")}
          </button>
        </div>
        <input
          ref={file}
          type="file"
          className="sr-only"
          accept=".json,application/json"
          aria-label="File ekspor lagu"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = "";
            if (picked) void importSongs(picked);
          }}
        />
        {message && (
          <p role="status" data-testid="song-transfer-status">
            {message}
          </p>
        )}
        {error && (
          <p className="error-text" role="alert">
            {t(error)}
          </p>
        )}
        {kept === false && (
          <p className="field-help">
            {t(
              "Browser belum menjamin penyimpanan permanen untuk situs ini. Ekspor lagu secara berkala supaya selalu ada salinannya.",
            )}
          </p>
        )}
      </div>
    </section>
  );
}
