/**
 * The Spotify player of this SAGI window: one for the whole page, so music
 * keeps playing while the operator switches tabs or opens Pengaturan.
 * Sound comes out of this laptop (and so through HDMI or the sound system);
 * the projector window never plays it.
 */
import { useSyncExternalStore } from "react";
import {
  CALLBACK_CHANNEL,
  CALLBACK_KEY,
  SpotifyApi,
  SpotifyAuth,
  SpotifyError,
  picture,
  type CallbackParams,
  type SpotifyPlaylist,
  type SpotifyUser,
} from "./spotify";

const SDK_URL = "https://sdk.scdn.co/spotify-player.js",
  VOLUME_KEY = "sagi-spotify-volume",
  READY_MS = 20_000;

// The parts of the Web Playback SDK that SAGI uses.
type SdkTrack = {
  uri: string;
  name: string;
  artists: { name: string }[];
  album: { images: { url: string; width?: number | null }[] };
};
type SdkState = {
  paused: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  track_window: { current_track: SdkTrack | null };
};
type SdkPlayer = {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, cb: (arg: never) => void): boolean;
  togglePlay(): Promise<void>;
  nextTrack(): Promise<void>;
  previousTrack(): Promise<void>;
  setVolume(volume: number): Promise<void>;
  activateElement?(): Promise<void>;
};
type Sdk = {
  Player: new (options: {
    name: string;
    getOAuthToken: (cb: (token: string) => void) => void;
    volume?: number;
  }) => SdkPlayer;
};
declare global {
  interface Window {
    Spotify?: Sdk;
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

export type NowPlaying = {
  uri: string;
  title: string;
  artists: string;
  image: string;
  paused: boolean;
  /** Position (ms) at `at`. */
  position: number;
  at: number;
  duration: number;
};
export type SpotifyState = {
  configured: boolean;
  signedIn: boolean;
  /** Signing in, or getting the player of this laptop ready. */
  busy: boolean;
  ready: boolean;
  user: SpotifyUser | null;
  playlists: SpotifyPlaylist[];
  playing: NowPlaying | null;
  shuffle: boolean;
  volume: number;
  /** The last problem, in plain Indonesian. */
  message: string;
};

let sdkLoading: Promise<Sdk> | null = null;
function loadSdk(): Promise<Sdk> {
  if (window.Spotify) return Promise.resolve(window.Spotify);
  sdkLoading ??= new Promise<Sdk>((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve(window.Spotify!);
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => {
      sdkLoading = null;
      script.remove();
      reject(
        new SpotifyError(
          "offline",
          "Pemutar Spotify tidak bisa dimuat. Periksa internet.",
        ),
      );
    };
    document.head.appendChild(script);
  });
  return sdkLoading;
}
function savedVolume() {
  const raw = localStorage.getItem(VOLUME_KEY),
    v = Number(raw);
  return raw !== null && Number.isFinite(v) && v >= 0 && v <= 100 ? v : 70;
}

export class SpotifyController {
  readonly auth = new SpotifyAuth();
  readonly api = new SpotifyApi(this.auth);
  private player: SdkPlayer | null = null;
  private device = "";
  private waiting: ((device: string) => void)[] = [];
  private listening = false;
  private started = false;
  private listeners = new Set<() => void>();
  state: SpotifyState;
  constructor() {
    this.state = {
      configured: !!this.auth.clientId(),
      signedIn: !!this.auth.session(),
      busy: false,
      ready: false,
      user: null,
      playlists: [],
      playing: null,
      shuffle: false,
      volume: savedVolume(),
      message: "",
    };
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private set(patch: Partial<SpotifyState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  private fail(e: unknown) {
    const message =
      e instanceof SpotifyError
        ? e.message
        : `Spotify: ${(e as Error).message}`;
    if (e instanceof SpotifyError && e.code === "signed-out") this.reset();
    this.set({ busy: false, message });
  }
  /** Client ID changed in Pengaturan. */
  setClientId(value: string) {
    this.auth.setClientId(value);
    this.reset();
    this.set({ configured: !!this.auth.clientId(), message: "" });
  }
  private reset() {
    this.player?.disconnect();
    this.player = null;
    this.device = "";
    this.started = false;
    this.set({
      signedIn: !!this.auth.session(),
      ready: false,
      user: null,
      playlists: [],
      playing: null,
    });
  }
  /** Hears the answer of the sign-in window (any SAGI page may get it). */
  private listen() {
    if (this.listening) return;
    this.listening = true;
    const handle = (data: unknown) => {
      const d = data as CallbackParams & { type?: string };
      if (d?.type === CALLBACK_CHANNEL) void this.finish(d);
    };
    try {
      new BroadcastChannel(CALLBACK_CHANNEL).onmessage = (e) => handle(e.data);
    } catch {
      /* old browser: the other two ways still work */
    }
    window.addEventListener("message", (e) => {
      if (e.origin === location.origin) handle(e.data);
    });
    window.addEventListener("storage", (e) => {
      if (e.key !== CALLBACK_KEY || !e.newValue) return;
      try {
        handle(JSON.parse(e.newValue));
      } catch {
        /* not ours */
      }
    });
  }
  private async finish(params: CallbackParams) {
    try {
      const session = await this.auth.complete(params);
      if (!session) return; // not the sign-in this laptop started
      this.set({ signedIn: true, message: "" });
      await this.start();
    } catch (e) {
      this.fail(e);
    }
  }
  /**
   * "Masuk dengan Spotify". The sign-in window opens at once (a window
   * opened after waiting would be blocked), then goes to Spotify.
   */
  login() {
    this.listen();
    const popup = window.open(
      "about:blank",
      "sagi-spotify-login",
      "width=480,height=720",
    );
    if (!popup) {
      this.set({
        message:
          "Jendela masuk Spotify diblokir browser. Izinkan pop-up untuk SAGI, lalu klik lagi.",
      });
      return;
    }
    this.set({ busy: true, message: "" });
    this.auth.begin().then(
      (url) => {
        popup.location.href = url;
        this.set({ busy: false });
      },
      (e) => {
        popup.close();
        this.fail(e);
      },
    );
  }
  logout() {
    this.auth.signOut();
    this.reset();
    this.set({ message: "" });
  }
  /** Account, playlists and the player of this laptop (once per page). */
  async start() {
    this.listen();
    if (this.started || !this.auth.session()) return;
    this.started = true;
    this.set({ busy: true, message: "" });
    try {
      const [user, playlists] = await Promise.all([
        this.api.me(),
        this.api.playlists().catch(() => [] as SpotifyPlaylist[]),
      ]);
      this.set({ user, playlists });
      await this.connect();
      this.set({ busy: false });
    } catch (e) {
      this.started = false;
      this.fail(e);
    }
  }
  private async connect() {
    if (this.player) return;
    const sdk = await loadSdk();
    const player = new sdk.Player({
      name: "SAGI Worship",
      volume: this.state.volume / 100,
      getOAuthToken: (cb) => {
        this.auth.token().then(cb, (e) => this.fail(e));
      },
    });
    this.player = player;
    const on = <T>(event: string, cb: (arg: T) => void) =>
      player.addListener(event, cb as (arg: never) => void);
    on<{ device_id: string }>("ready", ({ device_id }) => {
      this.device = device_id;
      this.waiting.splice(0).forEach((fn) => fn(device_id));
      this.set({ ready: true });
    });
    on("not_ready", () => {
      this.device = "";
      this.set({ ready: false });
    });
    on("initialization_error", () =>
      this.fail(
        new SpotifyError(
          "http",
          "Browser ini tidak bisa memutar Spotify. Pakai Chrome, Edge, atau Firefox terbaru.",
        ),
      ),
    );
    on("authentication_error", () => {
      this.auth.signOut();
      this.fail(
        new SpotifyError(
          "signed-out",
          "Login Spotify sudah berakhir. Masuk lagi.",
        ),
      );
    });
    on("account_error", () =>
      this.fail(
        new SpotifyError(
          "forbidden",
          "Memutar lagu di SAGI butuh akun Spotify Premium.",
        ),
      ),
    );
    on<{ message?: string }>("playback_error", () =>
      this.set({ message: "Lagu ini tidak bisa diputar." }),
    );
    on<SdkState | null>("player_state_changed", (s) => {
      const track = s?.track_window?.current_track;
      this.set({
        shuffle: !!s?.shuffle,
        playing:
          s && track
            ? {
                uri: track.uri,
                title: track.name,
                artists: track.artists.map((a) => a.name).join(", "),
                image: picture(track.album?.images, 64),
                paused: s.paused,
                position: s.position,
                at: Date.now(),
                duration: s.duration,
              }
            : null,
      });
    });
    if (!(await player.connect()))
      throw new SpotifyError(
        "http",
        "Pemutar Spotify tidak bisa tersambung. Coba lagi.",
      );
  }
  private ready(): Promise<string> {
    if (this.device) return Promise.resolve(this.device);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = this.waiting.filter((fn) => fn !== done);
        reject(
          new SpotifyError(
            "busy",
            "Pemutar Spotify di laptop ini belum siap. Tunggu sebentar, lalu coba lagi.",
          ),
        );
      }, READY_MS);
      const done = (device: string) => {
        clearTimeout(timer);
        resolve(device);
      };
      this.waiting.push(done);
    });
  }
  /**
   * Plays songs (from `offset`) or a playlist on this laptop. Called
   * straight from a click: browsers only let sound start after a click.
   */
  play(what: { uris: string[]; offset?: number } | { context: string }) {
    void this.player?.activateElement?.();
    this.set({ message: "" });
    void (async () => {
      try {
        await this.start();
        const device = await this.ready();
        await this.api.play(device, what);
      } catch (e) {
        this.fail(e);
      }
    })();
  }
  toggle() {
    void this.player?.activateElement?.();
    void this.player?.togglePlay().catch((e) => this.fail(e));
  }
  next() {
    void this.player?.nextTrack().catch((e) => this.fail(e));
  }
  previous() {
    void this.player?.previousTrack().catch((e) => this.fail(e));
  }
  setVolume(volume: number) {
    const v = Math.max(0, Math.min(100, Math.round(volume)));
    localStorage.setItem(VOLUME_KEY, String(v));
    this.set({ volume: v });
    void this.player?.setVolume(v / 100).catch(() => {});
  }
  setShuffle(on: boolean) {
    if (!this.device) return;
    this.set({ shuffle: on });
    this.api.shuffle(this.device, on).catch((e) => this.fail(e));
  }
}

export const spotify = new SpotifyController();
export function useSpotify() {
  return useSyncExternalStore(spotify.subscribe, () => spotify.state);
}
