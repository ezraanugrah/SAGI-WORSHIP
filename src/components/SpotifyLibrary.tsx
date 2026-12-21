import { useEffect, useRef, useState } from "react";
import {
  ListMusic,
  LogOut,
  Music,
  Pause,
  Play,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from "lucide-react";
import { t } from "../i18n";
import { spotify, useSpotify, type NowPlaying } from "../spotify/player";
import {
  duration,
  picture,
  SpotifyError,
  type SpotifyTrack,
} from "../spotify/spotify";

/** Pengaturan opens on Video & audio, where the Spotify card is. */
function openSpotifySettings() {
  try {
    sessionStorage.setItem("sagi-settings-tab", "video");
  } catch {
    /* private mode */
  }
}

/** Elapsed time of the song, moving every second while it plays. */
function Elapsed({ playing }: { playing: NowPlaying }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (playing.paused) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [playing.paused, playing.at]);
  const at = Math.min(
    playing.duration,
    playing.position + (playing.paused ? 0 : Date.now() - playing.at),
  );
  return (
    <span className="spotify-time">
      {duration(at)} / {duration(playing.duration)}
    </span>
  );
}

/**
 * Spotify tab: songs and playlists of the church's Spotify Premium account,
 * played on this laptop (sound through HDMI or the sound system). Music keeps
 * playing while slides change, other tabs open or Pengaturan is shown.
 */
export function SpotifyLibrary() {
  const s = useSpotify();
  const [query, setQuery] = useState(""),
    [results, setResults] = useState<SpotifyTrack[]>([]),
    [searched, setSearched] = useState(""),
    [searching, setSearching] = useState(false),
    [problem, setProblem] = useState("");
  const asked = useRef(0);
  useEffect(() => {
    if (s.signedIn) void spotify.start();
  }, [s.signedIn]);
  async function search(text: string) {
    const q = text.trim();
    if (!q) return;
    const n = ++asked.current;
    setSearching(true);
    setProblem("");
    try {
      const found = await spotify.api.search(q);
      if (n !== asked.current) return;
      setResults(found);
      setSearched(q);
    } catch (e) {
      if (n !== asked.current) return;
      setProblem(e instanceof SpotifyError ? e.message : (e as Error).message);
    } finally {
      if (n === asked.current) setSearching(false);
    }
  }
  // Searches by itself a moment after typing stops.
  useEffect(() => {
    const q = query.trim();
    if (!s.signedIn || q.length < 2 || q === searched) return;
    const timer = setTimeout(() => void search(q), 500);
    return () => clearTimeout(timer);
  }, [query, s.signedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s.configured)
    return (
      <div className="spotify-empty">
        <Music size={28} aria-hidden="true" />
        <strong>{t("Spotify belum diatur")}</strong>
        <p>
          {t(
            "Isi Client ID aplikasi Spotify gereja di Pengaturan › Video & audio.",
          )}
        </p>
        <a
          className="button secondary"
          href="#/settings"
          onClick={openSpotifySettings}
        >
          {t("Buka Pengaturan")}
        </a>
      </div>
    );
  if (!s.signedIn)
    return (
      <div className="spotify-empty">
        <Music size={28} aria-hidden="true" />
        <strong>Spotify</strong>
        <p>
          {t(
            "Masuk dengan akun Spotify Premium. Lagu diputar dari laptop ini, lewat HDMI atau sound system.",
          )}
        </p>
        <button
          className="button primary"
          disabled={s.busy}
          onClick={() => spotify.login()}
        >
          {s.busy ? t("Membuka Spotify…") : t("Masuk dengan Spotify")}
        </button>
        {s.message && (
          <p className="spotify-message" role="alert">
            {t(s.message)}
          </p>
        )}
      </div>
    );
  const playing = s.playing,
    message = problem || s.message;
  return (
    <div className="songs-content spotify-content">
      <aside className="songs-side">
        <section aria-labelledby="spotify-playlists-title">
          <h3 id="spotify-playlists-title" className="side-title">
            <ListMusic size={13} aria-hidden="true" /> {t("Playlist saya")}
          </h3>
          {s.playlists.length === 0 ? (
            <p className="spotify-side-note">
              {s.busy ? t("Memuat…") : t("Belum ada playlist.")}
            </p>
          ) : (
            <ul className="side-list" aria-labelledby="spotify-playlists-title">
              {s.playlists.map((p) => (
                <li key={p.id}>
                  <button
                    aria-label={t("Putar playlist {name}", { name: p.name })}
                    onClick={() => spotify.play({ context: p.uri })}
                  >
                    <Play size={12} aria-hidden="true" />
                    <span className="side-name">{p.name}</span>
                    {p.total !== undefined && (
                      <span className="side-count">{p.total}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="spotify-account">
          <span>
            {t("Masuk sebagai")} <strong>{s.user?.name ?? "…"}</strong>
          </span>
          <button className="text-action" onClick={() => spotify.logout()}>
            <LogOut size={13} aria-hidden="true" />
            {t("Keluar")}
          </button>
        </section>
      </aside>
      <div className="songs-main">
        <div
          className="spotify-player"
          role="group"
          aria-label={t("Pemutar Spotify")}
        >
          {playing?.image ? (
            <img className="spotify-cover" src={playing.image} alt="" />
          ) : (
            <span className="spotify-cover" aria-hidden="true">
              <Music size={18} />
            </span>
          )}
          <div className="spotify-now" aria-live="polite">
            <strong>
              {playing
                ? playing.title
                : s.ready
                  ? t("Pilih lagu atau playlist")
                  : t("Menyiapkan pemutar…")}
            </strong>
            <small>
              {playing ? (
                <>
                  {playing.artists} · <Elapsed playing={playing} />
                </>
              ) : s.ready ? (
                t("Diputar di laptop ini")
              ) : (
                "Spotify"
              )}
            </small>
          </div>
          <div className="spotify-controls">
            <button
              className={s.shuffle ? "icon-button on" : "icon-button"}
              aria-label={t("Acak")}
              aria-pressed={s.shuffle}
              disabled={!s.ready}
              onClick={() => spotify.setShuffle(!s.shuffle)}
            >
              <Shuffle size={15} />
            </button>
            <button
              className="icon-button"
              aria-label={t("Lagu sebelumnya")}
              disabled={!playing}
              onClick={() => spotify.previous()}
            >
              <SkipBack size={16} />
            </button>
            <button
              className="spotify-play"
              aria-label={playing && !playing.paused ? t("Jeda") : t("Putar")}
              disabled={!playing}
              onClick={() => spotify.toggle()}
            >
              {playing && !playing.paused ? (
                <Pause size={18} />
              ) : (
                <Play size={18} />
              )}
            </button>
            <button
              className="icon-button"
              aria-label={t("Lagu berikutnya")}
              disabled={!playing}
              onClick={() => spotify.next()}
            >
              <SkipForward size={16} />
            </button>
          </div>
          <label className="spotify-volume">
            <Volume2 size={14} aria-hidden="true" />
            <input
              type="range"
              aria-label={t("Volume Spotify")}
              min="0"
              max="100"
              step="5"
              value={s.volume}
              onChange={(e) => spotify.setVolume(Number(e.target.value))}
            />
            <output>{s.volume}%</output>
          </label>
        </div>
        <form
          className="song-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            void search(query);
          }}
        >
          <input
            aria-label={t("Cari di Spotify")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Cari lagu di Spotify…")}
          />
          <button
            type="button"
            className="icon-button"
            aria-label={t("Hapus pencarian Spotify")}
            disabled={!query}
            onClick={() => {
              setQuery("");
              setResults([]);
              setSearched("");
            }}
          >
            <X size={15} />
          </button>
          <button
            type="submit"
            className="icon-button"
            aria-label={t("Cari")}
            disabled={!query.trim() || searching}
          >
            <Search size={15} />
          </button>
        </form>
        {message && (
          <p className="spotify-message" role="alert">
            {t(message)}
          </p>
        )}
        {results.length > 0 ? (
          <ul
            className="song-list spotify-results"
            aria-label={t("Hasil Spotify")}
          >
            {results.map((track, i) => {
              const current = playing?.uri === track.uri;
              return (
                <li
                  key={`${track.uri}-${i}`}
                  className={current ? "playing" : undefined}
                >
                  <button
                    className="song-inspect spotify-track"
                    aria-label={t("Putar {title}", { title: track.name })}
                    aria-current={current ? "true" : undefined}
                    onClick={() =>
                      spotify.play({
                        uris: results.map((r) => r.uri),
                        offset: i,
                      })
                    }
                  >
                    {picture(track.album?.images, 64) ? (
                      <img
                        className="spotify-thumb"
                        src={picture(track.album?.images, 64)}
                        alt=""
                      />
                    ) : (
                      <span className="spotify-thumb" aria-hidden="true">
                        <Music size={14} />
                      </span>
                    )}
                    <span className="spotify-track-text">
                      <strong>{track.name}</strong>
                      <small>
                        {track.artists.map((a) => a.name).join(", ")}
                        {track.duration_ms
                          ? ` · ${duration(track.duration_ms)}`
                          : ""}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          searched &&
          !searching && (
            <div className="songs-empty">
              <strong>
                {t("Tidak ada hasil untuk “{q}”", { q: searched })}
              </strong>
            </div>
          )
        )}
      </div>
    </div>
  );
}
