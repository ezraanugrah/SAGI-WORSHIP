import { test, expect, type BrowserContext, type Page } from "@playwright/test";

// Spotify inside SAGI, against a fake Spotify: sign-in in a small window,
// search, play on this laptop, pause/next/volume, a playlist, music that
// keeps playing across tabs and Pengaturan, and sign-out. Nothing reaches
// the real Spotify.

const FAKE_SDK = `
(() => {
  const fake = { calls: [], players: 0, listeners: {} };
  window.__spotifyFake = fake;
  fake.emit = (state) =>
    (fake.listeners.player_state_changed || []).forEach((cb) => cb(state));
  class Player {
    constructor(options) {
      fake.players++;
      fake.options = { name: options.name, volume: options.volume };
      options.getOAuthToken((token) => (fake.token = token));
    }
    addListener(event, cb) {
      (fake.listeners[event] = fake.listeners[event] || []).push(cb);
      return true;
    }
    connect() {
      setTimeout(() =>
        (fake.listeners.ready || []).forEach((cb) => cb({ device_id: "sagi-dev" })),
      );
      return Promise.resolve(true);
    }
    disconnect() { fake.calls.push("disconnect"); }
    activateElement() { fake.calls.push("activateElement"); return Promise.resolve(); }
    togglePlay() { fake.calls.push("togglePlay"); return Promise.resolve(); }
    nextTrack() { fake.calls.push("nextTrack"); return Promise.resolve(); }
    previousTrack() { fake.calls.push("previousTrack"); return Promise.resolve(); }
    setVolume(v) { fake.calls.push("setVolume:" + v); return Promise.resolve(); }
  }
  window.Spotify = { Player };
  window.onSpotifyWebPlaybackSDKReady && window.onSpotifyWebPlaybackSDKReady();
})();
`;
type Seen = {
  authorize: URLSearchParams[];
  token: URLSearchParams[];
  play: { url: string; body: unknown }[];
  shuffle: string[];
};
async function fakeSpotify(context: BrowserContext, base: string) {
  const seen: Seen = { authorize: [], token: [], play: [], shuffle: [] };
  await context.route("https://sdk.scdn.co/**", (route) =>
    route.fulfill({ contentType: "text/javascript", body: FAKE_SDK }),
  );
  await context.route("https://accounts.spotify.com/authorize**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    seen.authorize.push(q);
    return route.fulfill({
      status: 302,
      headers: {
        Location: `${base}/spotify-callback.html?code=TESTCODE&state=${q.get("state")}`,
      },
    });
  });
  await context.route("https://accounts.spotify.com/api/token", (route) => {
    seen.token.push(new URLSearchParams(route.request().postData() ?? ""));
    return route.fulfill({
      json: {
        access_token: "ACCESS",
        refresh_token: "REFRESH",
        expires_in: 3600,
        scope: "streaming",
      },
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await context.route("https://api.spotify.com/v1/**", (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      cors = { "Access-Control-Allow-Origin": "*" };
    if (request.method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: {
          ...cors,
          "Access-Control-Allow-Headers": "authorization, content-type",
          "Access-Control-Allow-Methods": "GET, PUT",
        },
      });
    if (url.pathname === "/v1/me")
      return route.fulfill({
        json: { display_name: "Tim Musik" },
        headers: cors,
      });
    if (url.pathname === "/v1/me/playlists")
      return route.fulfill({
        json: {
          items: [
            {
              id: "p1",
              uri: "spotify:playlist:p1",
              name: "Ibadah Minggu",
              tracks: { total: 12 },
            },
          ],
        },
        headers: cors,
      });
    if (url.pathname === "/v1/search")
      return route.fulfill({
        json: {
          tracks: {
            items: [
              {
                uri: "spotify:track:1",
                name: "Kasih Setia",
                artists: [{ name: "Tim Musik" }],
                album: { images: [] },
                duration_ms: 245000,
              },
              {
                uri: "spotify:track:2",
                name: "Kasih Bapa",
                artists: [{ name: "Paduan Suara" }],
                album: { images: [] },
                duration_ms: 200000,
              },
            ],
          },
        },
        headers: cors,
      });
    if (url.pathname === "/v1/me/player/play") {
      seen.play.push({
        url: request.url(),
        body: JSON.parse(request.postData() ?? "{}"),
      });
      return route.fulfill({ status: 204, headers: cors });
    }
    if (url.pathname === "/v1/me/player/shuffle") {
      seen.shuffle.push(url.searchParams.get("state") ?? "");
      return route.fulfill({ status: 204, headers: cors });
    }
    return route.fulfill({ status: 404, json: {}, headers: cors });
  });
  return seen;
}
const fake = (page: Page) =>
  page.evaluate(() => {
    const f = (
      window as unknown as {
        __spotifyFake?: { calls: string[]; players: number };
      }
    ).__spotifyFake;
    return { calls: f?.calls ?? [], players: f?.players ?? 0 };
  });
const spotifyTab = (page: Page) => page.getByRole("tab", { name: /^Spotify/ });

test("Spotify inside SAGI: Client ID in Pengaturan, sign in, search and play on this laptop, controls, playlists, and sign out", async ({
  page,
  context,
  baseURL,
}) => {
  const seen = await fakeSpotify(context, baseURL!);
  await page.goto("/");
  // Not set up yet: the tab points to Pengaturan › Video & audio.
  await spotifyTab(page).click();
  await expect(page.getByText("Spotify belum diatur")).toBeVisible();
  await page.getByRole("link", { name: "Buka Pengaturan" }).click();
  await expect(
    page.getByRole("tab", { name: "Video & audio", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("region", { name: "Spotify" });
  await expect(card.getByTestId("spotify-redirect")).toHaveText(
    `${baseURL}/spotify-callback.html`,
  );
  await card.getByLabel("Client ID Spotify").fill(" test-client ");
  await card.getByRole("button", { name: "Simpan Client ID" }).click();
  await expect(card.getByText("Tersimpan di laptop ini")).toBeVisible();

  // Sign in: Spotify's page opens in a small window; this one stays.
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await spotifyTab(page).click();
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Masuk dengan Spotify" }).click();
  await (await popup).waitForEvent("close");
  await expect(page.getByText("Masuk sebagai")).toContainText("Tim Musik");
  expect(seen.authorize).toHaveLength(1);
  const asked = seen.authorize[0];
  expect(asked.get("client_id")).toBe("test-client");
  expect(asked.get("redirect_uri")).toBe(`${baseURL}/spotify-callback.html`);
  expect(asked.get("code_challenge_method")).toBe("S256");
  expect(seen.token).toHaveLength(1);
  expect(seen.token[0].get("code")).toBe("TESTCODE");
  expect(seen.token[0].get("code_verifier")?.length).toBe(64);

  // The player of this laptop is ready.
  await expect(page.getByText("Pilih lagu atau playlist")).toBeVisible();
  expect((await fake(page)).players).toBe(1);

  // Search by typing, then play the second song: the rest follow.
  await page.getByLabel("Cari di Spotify").fill("kasih");
  const results = page.getByRole("list", { name: "Hasil Spotify" });
  await expect(results.getByRole("button")).toHaveCount(2);
  await results.getByRole("button", { name: "Putar Kasih Bapa" }).click();
  await expect.poll(() => seen.play.length).toBe(1);
  expect(seen.play[0].url).toContain("device_id=sagi-dev");
  expect(seen.play[0].body).toEqual({
    uris: ["spotify:track:1", "spotify:track:2"],
    offset: { position: 1 },
  });
  expect((await fake(page)).calls).toContain("activateElement");
  await page.evaluate(() =>
    (
      window as unknown as { __spotifyFake: { emit(s: unknown): void } }
    ).__spotifyFake.emit({
      paused: false,
      position: 0,
      duration: 200000,
      shuffle: false,
      track_window: {
        current_track: {
          uri: "spotify:track:2",
          name: "Kasih Bapa",
          artists: [{ name: "Paduan Suara" }],
          album: { images: [] },
        },
      },
    }),
  );
  const player = page.getByRole("group", { name: "Pemutar Spotify" });
  await expect(player).toContainText("Kasih Bapa");
  await expect(player).toContainText("Paduan Suara");
  await expect(spotifyTab(page).locator(".tab-playing")).toBeVisible();

  // Controls go to the player of this laptop.
  await player.getByRole("button", { name: "Jeda" }).click();
  await player.getByRole("button", { name: "Lagu berikutnya" }).click();
  await player.getByRole("button", { name: "Acak" }).click();
  await player.getByLabel("Volume Spotify").fill("50");
  await expect
    .poll(async () => (await fake(page)).calls)
    .toEqual(
      expect.arrayContaining(["togglePlay", "nextTrack", "setVolume:0.5"]),
    );
  await expect.poll(() => seen.shuffle).toEqual(["true"]);

  // A playlist plays as a whole.
  await page
    .getByRole("button", { name: "Putar playlist Ibadah Minggu" })
    .click();
  await expect.poll(() => seen.play.length).toBe(2);
  expect(seen.play[1].body).toEqual({ context_uri: "spotify:playlist:p1" });

  // Other tabs and Pengaturan do not stop the music: still one player.
  await page.getByRole("tab", { name: "Songs" }).click();
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Spotify" }).getByText("Masuk sebagai"),
  ).toContainText("Tim Musik");
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await spotifyTab(page).click();
  await expect(player).toContainText("Kasih Bapa");
  expect((await fake(page)).players).toBe(1);

  // Still signed in after a reload; sign out ends it on this laptop.
  await page.reload();
  await spotifyTab(page).click();
  await expect(page.getByText("Masuk sebagai")).toContainText("Tim Musik");
  await page.getByRole("button", { name: "Keluar", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Masuk dengan Spotify" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("sagi-spotify-session")),
  ).toBeNull();
});

test("Spotify sits in the same row right after Themes, on a laptop and on a phone", async ({
  page,
}) => {
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/");
    const row = page.getByRole("tablist", { name: "Perpustakaan" }),
      tabs = row.getByRole("tab");
    await expect(tabs).toHaveText([
      "Songs",
      "Scriptures",
      "Media",
      "Themes",
      "Spotify",
    ]);
    const boxes = await tabs.evaluateAll((all) =>
      all.map((b) => b.getBoundingClientRect().toJSON()),
    );
    const box = (await row.boundingBox())!;
    for (const b of boxes) {
      expect(Math.abs(b.top - boxes[0].top)).toBeLessThan(1);
      expect(b.height).toBeCloseTo(boxes[0].height, 0);
      // Nothing cut off at the right edge.
      expect(b.right).toBeLessThanOrEqual(box.x + box.width + 1);
    }
    expect(boxes[4].left).toBeGreaterThan(boxes[3].left);
  }
});
