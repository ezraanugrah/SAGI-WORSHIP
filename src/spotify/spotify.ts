/**
 * Spotify inside SAGI: sign-in and the Web API.
 *
 * Sign-in uses Spotify's "Authorization Code with PKCE" flow, made for apps
 * without a server: no secret is stored, only the church's public Client ID
 * (Pengaturan › Video & audio, or baked in with VITE_SPOTIFY_CLIENT_ID). The
 * Spotify sign-in page opens in a small window, so a LIVE service in this
 * window is never interrupted; /spotify-callback.html hands the answer back.
 *
 * The session lives in this browser's localStorage, per laptop. It is not
 * part of backups and never synced.
 */

export const SPOTIFY_SCOPES = [
  // Web Playback SDK: play in this browser.
  "streaming",
  "user-read-email",
  "user-read-private",
  // Play, pause, next, shuffle.
  "user-read-playback-state",
  "user-modify-playback-state",
  // "Playlist saya".
  "playlist-read-private",
  "playlist-read-collaborative",
];
export const CLIENT_KEY = "sagi-spotify-client-id",
  SESSION_KEY = "sagi-spotify-session",
  PENDING_KEY = "sagi-spotify-pending",
  /** The callback page reports here (see public/spotify-callback.html). */
  CALLBACK_CHANNEL = "sagi-spotify-login",
  CALLBACK_KEY = "sagi-spotify-callback";
const ACCOUNTS = "https://accounts.spotify.com",
  API = "https://api.spotify.com/v1",
  /** A pending sign-in older than this is forgotten. */
  PENDING_MS = 15 * 60 * 1000;

export type SpotifyErrorCode =
  | "not-set"
  | "signed-out"
  | "denied"
  | "offline"
  | "forbidden"
  | "busy"
  | "http";
/** A problem explained in plain Indonesian, shown as is. */
export class SpotifyError extends Error {
  constructor(
    readonly code: SpotifyErrorCode,
    message: string,
  ) {
    super(message);
  }
}
export type SpotifySession = {
  access: string;
  refresh: string;
  /** Epoch ms when the access token ends. */
  expires: number;
  scope: string;
};
type Pending = { state: string; verifier: string; at: number };
export type CallbackParams = {
  code?: string | null;
  state?: string | null;
  error?: string | null;
};

/** Client ID baked in at build time (none unless the church set one). */
export function bakedClientId() {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  return (env.VITE_SPOTIFY_CLIENT_ID ?? "").trim();
}
/** Where Spotify sends the browser back after sign-in. */
export function redirectUri(origin = location.origin) {
  return `${origin}/spotify-callback.html`;
}
const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
export function randomString(length = 64) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}
/** PKCE code challenge: base64url(SHA-256(verifier)). */
export async function codeChallenge(verifier: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  let text = "";
  for (const b of new Uint8Array(digest)) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class SpotifyAuth {
  constructor(
    private store: Storage = localStorage,
    private fetcher: typeof fetch = (...a) => fetch(...a),
    private now: () => number = Date.now,
    private origin: () => string = () => location.origin,
  ) {}
  private read<T>(key: string): T | null {
    try {
      const raw = this.store.getItem(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  }
  /** The Client ID typed in Pengaturan, else the one baked in. */
  clientId() {
    return (this.store.getItem(CLIENT_KEY) ?? "").trim() || bakedClientId();
  }
  setClientId(value: string) {
    const v = value.trim();
    if (v === this.clientId()) return;
    if (v) this.store.setItem(CLIENT_KEY, v);
    else this.store.removeItem(CLIENT_KEY);
    // A session belongs to the app it was made with.
    this.signOut();
  }
  session(): SpotifySession | null {
    const s = this.read<SpotifySession>(SESSION_KEY);
    return s && typeof s.access === "string" && typeof s.refresh === "string"
      ? s
      : null;
  }
  signOut() {
    this.store.removeItem(SESSION_KEY);
    this.store.removeItem(PENDING_KEY);
  }
  /** Starts a sign-in: the address of Spotify's sign-in page. */
  async begin(): Promise<string> {
    const client = this.clientId();
    if (!client)
      throw new SpotifyError(
        "not-set",
        "Spotify belum diatur: isi Client ID di Pengaturan › Video & audio.",
      );
    const verifier = randomString(64),
      state = randomString(24);
    this.store.setItem(
      PENDING_KEY,
      JSON.stringify({ state, verifier, at: this.now() } satisfies Pending),
    );
    const params = new URLSearchParams({
      response_type: "code",
      client_id: client,
      scope: SPOTIFY_SCOPES.join(" "),
      code_challenge_method: "S256",
      code_challenge: await codeChallenge(verifier),
      redirect_uri: redirectUri(this.origin()),
      state,
    });
    return `${ACCOUNTS}/authorize?${params}`;
  }
  /**
   * Finishes a sign-in with what Spotify sent back. Returns null when the
   * answer is not for the sign-in this laptop started (ignored).
   */
  async complete(params: CallbackParams): Promise<SpotifySession | null> {
    const pending = this.read<Pending>(PENDING_KEY);
    if (
      !pending ||
      !params.state ||
      params.state !== pending.state ||
      this.now() - pending.at > PENDING_MS
    )
      return null;
    this.store.removeItem(PENDING_KEY);
    if (params.error || !params.code)
      throw new SpotifyError(
        "denied",
        params.error === "access_denied"
          ? "Masuk ke Spotify dibatalkan."
          : `Spotify menolak masuk (${params.error ?? "tanpa kode"}).`,
      );
    return this.tokenRequest({
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: redirectUri(this.origin()),
      client_id: this.clientId(),
      code_verifier: pending.verifier,
    });
  }
  private async tokenRequest(
    body: Record<string, string>,
    previous?: SpotifySession,
  ) {
    let response: Response;
    try {
      response = await this.fetcher(`${ACCOUNTS}/api/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(body),
      });
    } catch {
      throw new SpotifyError("offline", "Spotify butuh internet.");
    }
    if (!response.ok) {
      let code = "";
      try {
        code = String((await response.json())?.error ?? "");
      } catch {
        /* no JSON body */
      }
      if (code === "invalid_grant") {
        this.signOut();
        throw new SpotifyError(
          "signed-out",
          "Login Spotify sudah berakhir. Masuk lagi.",
        );
      }
      if (code === "invalid_client")
        throw new SpotifyError(
          "not-set",
          "Client ID Spotify tidak dikenal, atau Redirect URI belum didaftarkan di aplikasi Spotify.",
        );
      throw new SpotifyError(
        "http",
        `Spotify menolak masuk (HTTP ${response.status}).`,
      );
    }
    const j = await response.json();
    const session: SpotifySession = {
      access: String(j.access_token),
      // Spotify may keep the old refresh token.
      refresh: String(j.refresh_token ?? previous?.refresh ?? ""),
      expires: this.now() + Number(j.expires_in ?? 3600) * 1000,
      scope: String(j.scope ?? previous?.scope ?? ""),
    };
    this.store.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }
  /** A usable access token; renewed a minute before it ends. */
  async token(force = false): Promise<string> {
    const s = this.session();
    if (!s) throw new SpotifyError("signed-out", "Belum masuk ke Spotify.");
    if (!force && s.expires - this.now() > 60_000) return s.access;
    if (!s.refresh) {
      this.signOut();
      throw new SpotifyError(
        "signed-out",
        "Login Spotify sudah berakhir. Masuk lagi.",
      );
    }
    const next = await this.tokenRequest(
      {
        grant_type: "refresh_token",
        refresh_token: s.refresh,
        client_id: this.clientId(),
      },
      s,
    );
    return next.access;
  }
}

export type SpotifyImage = { url: string; width?: number | null };
export type SpotifyTrack = {
  uri: string;
  name: string;
  artists: { name: string }[];
  album?: { name?: string; images?: SpotifyImage[] };
  duration_ms?: number;
};
export type SpotifyPlaylist = {
  id: string;
  uri: string;
  name: string;
  images?: SpotifyImage[] | null;
  total?: number;
};
export type SpotifyUser = { name: string };
/** The smallest picture that is still at least `min` pixels wide. */
export function picture(images: SpotifyImage[] | null | undefined, min = 64) {
  const list = (images ?? []).filter((i) => i?.url);
  const fit = list
    .filter((i) => (i.width ?? 0) >= min)
    .sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (fit[0] ?? list[list.length - 1])?.url ?? "";
}
export function duration(ms = 0) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The Web API calls SAGI needs, with plain-language errors. */
export class SpotifyApi {
  constructor(
    private auth: SpotifyAuth,
    private fetcher: typeof fetch = (...a) => fetch(...a),
  ) {}
  async call<T>(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<T | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.auth.token(attempt > 0);
      let response: Response;
      try {
        response = await this.fetcher(`${API}${path}`, {
          method: init.method ?? "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            ...(init.body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        });
      } catch {
        throw new SpotifyError("offline", "Spotify butuh internet.");
      }
      if (response.status === 401 && attempt === 0) continue;
      if (response.status === 204 || response.status === 202) return null;
      if (response.ok) {
        const text = await response.text();
        return text ? (JSON.parse(text) as T) : null;
      }
      let reason = "";
      try {
        const j = await response.json();
        reason = String(j?.error?.reason ?? j?.error?.message ?? "");
      } catch {
        /* no JSON body */
      }
      if (response.status === 401) {
        this.auth.signOut();
        throw new SpotifyError(
          "signed-out",
          "Login Spotify sudah berakhir. Masuk lagi.",
        );
      }
      if (response.status === 403)
        throw new SpotifyError(
          "forbidden",
          reason === "PREMIUM_REQUIRED"
            ? "Memutar lagu di SAGI butuh akun Spotify Premium."
            : "Spotify menolak akun ini. Pastikan akunnya Premium dan emailnya terdaftar di User Management aplikasi Spotify gereja.",
        );
      if (response.status === 404 && reason === "NO_ACTIVE_DEVICE")
        throw new SpotifyError(
          "busy",
          "Pemutar Spotify di laptop ini belum siap. Tunggu sebentar, lalu coba lagi.",
        );
      if (response.status === 429)
        throw new SpotifyError(
          "busy",
          "Terlalu banyak permintaan ke Spotify. Tunggu sebentar, lalu coba lagi.",
        );
      throw new SpotifyError(
        "http",
        `Spotify menolak permintaan (HTTP ${response.status}).`,
      );
    }
    throw new SpotifyError("signed-out", "Belum masuk ke Spotify.");
  }
  async me(): Promise<SpotifyUser> {
    const j = await this.call<{ display_name?: string | null; id?: string }>(
      "/me",
    );
    return { name: j?.display_name || j?.id || "Akun Spotify" };
  }
  async playlists(): Promise<SpotifyPlaylist[]> {
    const j = await this.call<{ items?: unknown[] }>("/me/playlists?limit=50");
    return (j?.items ?? []).flatMap((raw) => {
      const p = raw as {
        id?: string;
        uri?: string;
        name?: string;
        images?: SpotifyImage[] | null;
        tracks?: { total?: number } | null;
        items?: { total?: number } | null;
      };
      return p?.uri && p.name
        ? [
            {
              id: String(p.id ?? p.uri),
              uri: p.uri,
              name: p.name,
              images: p.images,
              total: p.tracks?.total ?? p.items?.total,
            },
          ]
        : [];
    });
  }
  /** Songs for a search; Spotify gives at most 10 to apps like SAGI. */
  async search(query: string): Promise<SpotifyTrack[]> {
    const q = query.trim();
    if (!q) return [];
    const j = await this.call<{ tracks?: { items?: SpotifyTrack[] } }>(
      `/search?${new URLSearchParams({ q, type: "track", limit: "10" })}`,
    );
    return (j?.tracks?.items ?? []).filter((x) => x?.uri && x.name);
  }
  play(
    device: string,
    what: { uris: string[]; offset?: number } | { context: string },
  ) {
    const body =
      "context" in what
        ? { context_uri: what.context }
        : {
            uris: what.uris,
            ...(what.offset ? { offset: { position: what.offset } } : {}),
          };
    return this.call(
      `/me/player/play?device_id=${encodeURIComponent(device)}`,
      { method: "PUT", body },
    );
  }
  shuffle(device: string, on: boolean) {
    return this.call(
      `/me/player/shuffle?state=${on}&device_id=${encodeURIComponent(device)}`,
      { method: "PUT" },
    );
  }
}
