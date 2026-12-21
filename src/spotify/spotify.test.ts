import { describe, expect, it } from "vitest";
import {
  CLIENT_KEY,
  PENDING_KEY,
  SESSION_KEY,
  SpotifyApi,
  SpotifyAuth,
  SpotifyError,
  codeChallenge,
  duration,
  picture,
  redirectUri,
} from "./spotify";

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}
type Call = { url: string; init?: RequestInit };
/** A fake Spotify: answers by address, records every call. */
function fakeSpotify(
  answer: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return answer(url, init);
  }) as typeof fetch;
  return { calls, fetcher };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const ORIGIN = "https://sagi.test";
function setup(
  answer: (url: string, init?: RequestInit) => Response | Promise<Response>,
  clock = { now: 1_000_000 },
) {
  const store = memory(),
    spotify = fakeSpotify(answer),
    auth = new SpotifyAuth(
      store,
      spotify.fetcher,
      () => clock.now,
      () => ORIGIN,
    );
  return { store, auth, clock, ...spotify };
}
const form = (init?: RequestInit) =>
  Object.fromEntries(new URLSearchParams(String(init?.body ?? "")));

describe("Spotify sign-in (PKCE)", () => {
  it("makes the code challenge of RFC 7636", async () => {
    expect(
      await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    ).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("needs a Client ID first", async () => {
    const { auth } = setup(() => json({}));
    await expect(auth.begin()).rejects.toMatchObject({ code: "not-set" });
  });
  it("asks Spotify for a code with the PKCE challenge, then trades it for a session", async () => {
    const { auth, store, calls } = setup((url) =>
      url.endsWith("/api/token")
        ? json({
            access_token: "A1",
            refresh_token: "R1",
            expires_in: 3600,
            scope: "streaming",
          })
        : json({}, 404),
    );
    auth.setClientId("  client-123 ");
    expect(store.getItem(CLIENT_KEY)).toBe("client-123");
    const url = new URL(await auth.begin());
    expect(url.origin + url.pathname).toBe(
      "https://accounts.spotify.com/authorize",
    );
    const q = Object.fromEntries(url.searchParams);
    expect(q).toMatchObject({
      response_type: "code",
      client_id: "client-123",
      code_challenge_method: "S256",
      redirect_uri: "https://sagi.test/spotify-callback.html",
    });
    expect(q.scope.split(" ")).toEqual(
      expect.arrayContaining([
        "streaming",
        "user-modify-playback-state",
        "playlist-read-private",
      ]),
    );
    const pending = JSON.parse(store.getItem(PENDING_KEY)!);
    expect(q.state).toBe(pending.state);
    expect(q.code_challenge).toBe(await codeChallenge(pending.verifier));

    // An answer for another sign-in is ignored and keeps this one waiting.
    expect(await auth.complete({ code: "X", state: "other" })).toBeNull();
    expect(calls).toHaveLength(0);

    const session = await auth.complete({ code: "CODE", state: q.state });
    expect(session).toMatchObject({ access: "A1", refresh: "R1" });
    expect(form(calls[0].init)).toEqual({
      grant_type: "authorization_code",
      code: "CODE",
      redirect_uri: "https://sagi.test/spotify-callback.html",
      client_id: "client-123",
      code_verifier: pending.verifier,
    });
    expect(store.getItem(PENDING_KEY)).toBeNull();
    expect(auth.session()?.access).toBe("A1");
    // The same answer arriving twice (two channels) is ignored.
    expect(await auth.complete({ code: "CODE", state: q.state })).toBeNull();
    expect(calls).toHaveLength(1);
  });
  it("explains a cancelled sign-in", async () => {
    const { auth } = setup(() => json({}));
    auth.setClientId("client-123");
    const state = new URL(await auth.begin()).searchParams.get("state");
    await expect(
      auth.complete({ error: "access_denied", state }),
    ).rejects.toThrow("Masuk ke Spotify dibatalkan.");
  });
  it("renews the access token a minute before it ends and keeps the old refresh token when none comes back", async () => {
    const clock = { now: 1_000_000 };
    const { auth, store, calls } = setup(
      () => json({ access_token: "A2", expires_in: 3600 }),
      clock,
    );
    auth.setClientId("client-123");
    store.setItem(
      SESSION_KEY,
      JSON.stringify({
        access: "A1",
        refresh: "R1",
        expires: clock.now + 3_600_000,
        scope: "streaming",
      }),
    );
    expect(await auth.token()).toBe("A1");
    expect(calls).toHaveLength(0);
    clock.now += 3_600_000 - 30_000;
    expect(await auth.token()).toBe("A2");
    expect(form(calls[0].init)).toEqual({
      grant_type: "refresh_token",
      refresh_token: "R1",
      client_id: "client-123",
    });
    expect(auth.session()).toMatchObject({ access: "A2", refresh: "R1" });
  });
  it("a refused refresh signs out with a plain message", async () => {
    const { auth, store } = setup(() => json({ error: "invalid_grant" }, 400));
    auth.setClientId("client-123");
    store.setItem(
      SESSION_KEY,
      JSON.stringify({ access: "A1", refresh: "R1", expires: 0, scope: "" }),
    );
    await expect(auth.token()).rejects.toThrow(
      "Login Spotify sudah berakhir. Masuk lagi.",
    );
    expect(auth.session()).toBeNull();
  });
  it("changing the Client ID signs out", async () => {
    const { auth, store } = setup(() => json({}));
    auth.setClientId("client-123");
    store.setItem(
      SESSION_KEY,
      JSON.stringify({ access: "A1", refresh: "R1", expires: 9e15, scope: "" }),
    );
    auth.setClientId("client-123");
    expect(auth.session()).not.toBeNull();
    auth.setClientId("client-456");
    expect(auth.session()).toBeNull();
  });
  it("the callback address is fixed per site", () => {
    expect(redirectUri("https://sagi-worship.vercel.app")).toBe(
      "https://sagi-worship.vercel.app/spotify-callback.html",
    );
  });
});

describe("Spotify Web API", () => {
  function signedIn(
    answer: (url: string, init?: RequestInit) => Response | Promise<Response>,
  ) {
    const all = setup((url, init) =>
      url.endsWith("/api/token")
        ? json({ access_token: "A2", expires_in: 3600 })
        : answer(url, init),
    );
    all.auth.setClientId("client-123");
    all.store.setItem(
      SESSION_KEY,
      JSON.stringify({
        access: "A1",
        refresh: "R1",
        expires: all.clock.now + 3_600_000,
        scope: "",
      }),
    );
    return { ...all, api: new SpotifyApi(all.auth, all.fetcher) };
  }
  it("searches songs (10 at most) and plays them from the one clicked", async () => {
    const { api, calls } = signedIn((url) =>
      url.includes("/search")
        ? json({
            tracks: {
              items: [
                {
                  uri: "spotify:track:1",
                  name: "Kasih Setia",
                  artists: [{ name: "Tim Musik" }],
                  duration_ms: 245_000,
                },
                { uri: "", name: "broken" },
              ],
            },
          })
        : new Response(null, { status: 204 }),
    );
    const found = await api.search(" kasih setia ");
    expect(found.map((t) => t.name)).toEqual(["Kasih Setia"]);
    const search = new URL(calls[0].url);
    expect(Object.fromEntries(search.searchParams)).toEqual({
      q: "kasih setia",
      type: "track",
      limit: "10",
    });
    expect(
      (calls[0].init?.headers as Record<string, string>).Authorization,
    ).toBe("Bearer A1");
    await api.play("dev 1", {
      uris: ["spotify:track:1", "spotify:track:2"],
      offset: 1,
    });
    expect(calls[1].url).toBe(
      "https://api.spotify.com/v1/me/player/play?device_id=dev%201",
    );
    expect(calls[1].init?.method).toBe("PUT");
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      uris: ["spotify:track:1", "spotify:track:2"],
      offset: { position: 1 },
    });
    await api.play("dev", { context: "spotify:playlist:9" });
    expect(JSON.parse(String(calls[2].init?.body))).toEqual({
      context_uri: "spotify:playlist:9",
    });
  });
  it("lists playlists whatever Spotify calls their song count", async () => {
    const { api } = signedIn(() =>
      json({
        items: [
          {
            id: "a",
            uri: "spotify:playlist:a",
            name: "Ibadah",
            tracks: { total: 12 },
          },
          {
            id: "b",
            uri: "spotify:playlist:b",
            name: "Pujian",
            items: { total: 3 },
          },
          null,
        ],
      }),
    );
    expect(await api.playlists()).toEqual([
      {
        id: "a",
        uri: "spotify:playlist:a",
        name: "Ibadah",
        images: undefined,
        total: 12,
      },
      {
        id: "b",
        uri: "spotify:playlist:b",
        name: "Pujian",
        images: undefined,
        total: 3,
      },
    ]);
  });
  it("retries once with a new token after 401", async () => {
    let first = true;
    const { api, calls } = signedIn(() => {
      if (first) {
        first = false;
        return json({ error: { status: 401 } }, 401);
      }
      return json({ display_name: "Tim Musik" });
    });
    expect(await api.me()).toEqual({ name: "Tim Musik" });
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/v1/me",
      "/api/token",
      "/v1/me",
    ]);
  });
  it("explains Premium, unregistered accounts, a busy Spotify and no internet", async () => {
    const premium = signedIn(() =>
      json({ error: { status: 403, reason: "PREMIUM_REQUIRED" } }, 403),
    );
    await expect(premium.api.play("d", { uris: ["x"] })).rejects.toThrow(
      "Memutar lagu di SAGI butuh akun Spotify Premium.",
    );
    const unregistered = signedIn(() => json({ error: { status: 403 } }, 403));
    await expect(unregistered.api.me()).rejects.toThrow(/User Management/);
    const busy = signedIn(() => json({ error: { status: 429 } }, 429));
    await expect(busy.api.me()).rejects.toThrow(/Terlalu banyak/);
    const offline = signedIn(() => {
      throw new TypeError("Failed to fetch");
    });
    const e = await offline.api.me().catch((x) => x);
    expect(e).toBeInstanceOf(SpotifyError);
    expect(e.message).toBe("Spotify butuh internet.");
  });
});

describe("small helpers", () => {
  it("picks a picture just big enough", () => {
    expect(
      picture([
        { url: "big", width: 640 },
        { url: "small", width: 64 },
        { url: "mid", width: 300 },
      ]),
    ).toBe("small");
    expect(picture([{ url: "only", width: 32 }])).toBe("only");
    expect(picture(null)).toBe("");
  });
  it("shows minutes and seconds", () => {
    expect(duration(245_000)).toBe("4:05");
    expect(duration(0)).toBe("0:00");
  });
});
