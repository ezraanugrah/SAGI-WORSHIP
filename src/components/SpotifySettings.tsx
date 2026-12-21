import { useState } from "react";
import { Check, Copy, LogOut, Music } from "lucide-react";
import { t } from "../i18n";
import { spotify, useSpotify } from "../spotify/player";
import { redirectUri } from "../spotify/spotify";

/**
 * Pengaturan › Video & audio › Spotify: the Client ID of the church's
 * Spotify app (public, not a password) and the address to register there.
 * Kept per laptop; a Client ID baked into the build needs no typing.
 */
export function SpotifySettings() {
  const s = useSpotify();
  const [draft, setDraft] = useState(() => spotify.auth.clientId()),
    [copied, setCopied] = useState(false),
    [saved, setSaved] = useState(false);
  const address = redirectUri(),
    changed = draft.trim() !== spotify.auth.clientId();
  return (
    <section
      className="panel settings-panel spotify-settings"
      aria-label="Spotify"
    >
      <div className="panel-title">
        <span>
          <Music size={18} />
          Spotify
        </span>
      </div>
      <div className="settings-content">
        <label>
          Client ID
          <input
            aria-label={t("Client ID Spotify")}
            value={draft}
            spellCheck={false}
            autoComplete="off"
            placeholder={t("Tempel Client ID dari developer.spotify.com")}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <div className="settings-actions">
          <button
            className="button primary"
            disabled={!changed}
            onClick={() => {
              spotify.setClientId(draft);
              setDraft(spotify.auth.clientId());
              setSaved(true);
            }}
          >
            {t("Simpan Client ID")}
          </button>
          {saved && !changed && (
            <span className="spotify-saved" role="status">
              <Check size={14} aria-hidden="true" />
              {t("Tersimpan di laptop ini")}
            </span>
          )}
        </div>
        <label>
          Redirect URI
          <span className="spotify-address">
            <code data-testid="spotify-redirect">{address}</code>
            <button
              className="icon-button"
              aria-label={t("Salin Redirect URI")}
              onClick={() => {
                void navigator.clipboard?.writeText(address).then(
                  () => setCopied(true),
                  () => {},
                );
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </span>
        </label>
        <ol className="spotify-steps">
          <li>
            {t(
              "Buka developer.spotify.com › Dashboard › Create app. Centang Web API dan Web Playback SDK.",
            )}
          </li>
          <li>{t("Isi Redirect URI di atas persis sama.")}</li>
          <li>{t("Salin Client ID aplikasi itu ke kotak di atas.")}</li>
          <li>
            {t(
              "Di User Management, daftarkan email akun Spotify Premium yang dipakai (maks. 5 akun).",
            )}
          </li>
        </ol>
        {s.signedIn && (
          <div className="spotify-signed">
            <span>
              {s.user ? (
                <>
                  {t("Masuk sebagai")} <strong>{s.user.name}</strong>
                </>
              ) : (
                t("Sudah masuk ke Spotify")
              )}
            </span>
            <button className="text-action" onClick={() => spotify.logout()}>
              <LogOut size={13} aria-hidden="true" />
              {t("Keluar dari Spotify")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
