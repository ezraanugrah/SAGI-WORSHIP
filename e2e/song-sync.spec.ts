import { dropBlankSlide } from "./songHelpers";
import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { createFakeSupabase } from "../src/sync/fakeSupabase";
import { imageFile, videoFile } from "./mediaFixtures";
import { APPLY_THEME, createTheme } from "./themeHelpers";
import { projectorWindow } from "./projectorHelpers";
import { previewReady } from "./previewHelpers";
import { activeSchedule, dragToWeek, openWeek } from "./dragHelpers";
// Two laptops (two separate browser profiles) share one mocked Supabase
// server. A song added on one shows up in Musik on the other, and so on.
const SERVER = "https://sync.test";
type Fake = ReturnType<typeof createFakeSupabase>;
const bytes = (data: Uint8Array) =>
  (
    globalThis as unknown as {
      Buffer: { from(data: Uint8Array): string };
    }
  ).Buffer.from(data);
async function laptop(browser: Browser, fake: Fake) {
  const context: BrowserContext = await browser.newContext({
    serviceWorkers: "allow",
  });
  await context.addInitScript((url) => {
    (window as unknown as { __SAGI_SYNC__: object }).__SAGI_SYNC__ = {
      url,
      key: "anon-key",
    };
  }, SERVER);
  await context.route(`${SERVER}/**`, async (route) => {
    const request = route.request(),
      cors = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers":
          "apikey, authorization, content-type, prefer, x-upsert",
        "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
      };
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: cors });
    // Media chunks travel as raw bytes (Supabase Storage); rows as JSON.
    const storage = new URL(request.url()).pathname.startsWith("/storage/");
    const r = fake.handle(
      request.url(),
      request.method(),
      request.headers(),
      storage
        ? (request.postDataBuffer() as Uint8Array | null)
        : request.postData(),
    );
    if (r.bytes)
      return route.fulfill({
        status: r.status,
        headers: cors,
        contentType: "application/octet-stream",
        body: bytes(r.bytes),
      });
    await route.fulfill({
      status: r.status,
      headers: cors,
      contentType: "application/json",
      body: r.body === null ? "" : JSON.stringify(r.body),
    });
  });
  const page = await context.newPage();
  // Same server as the configured baseURL (contexts made here do not get it).
  await page.goto(test.info().project.use.baseURL ?? "http://127.0.0.1:4174/");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
  return { context, page };
}
const panel = (page: Page) =>
  page.getByRole("region", { name: "Sinkron antar laptop" });
async function signIn(page: Page, password = "rahasia") {
  await panel(page).getByLabel("Email sinkron").fill("tim@gereja.id");
  await panel(page).getByLabel("Password sinkron").fill(password);
  await panel(page).getByRole("button", { name: "Masuk", exact: true }).click();
}
async function addSong(page: Page, title: string) {
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await editor.getByLabel("Judul lagu", { exact: true }).fill(title);
  await dropBlankSlide(editor);
  await editor
    .getByLabel("Lirik bagian 2", { exact: true })
    .fill("Lirik sintetis untuk uji sinkron.");
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
}
const row = (page: Page, title: string) =>
  page.getByTestId("song-row").filter({ hasText: title });

test("a song added on one laptop appears on the other, and a deletion follows back", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const fake = createFakeSupabase({ "tim@gereja.id": "rahasia" });
  const a = await laptop(browser, fake),
    b = await laptop(browser, fake);

  await signIn(a.page, "salah");
  await expect(panel(a.page)).toContainText("Email atau password salah.");
  await signIn(a.page);
  await expect(panel(a.page)).toContainText("tim@gereja.id");
  await expect(panel(a.page)).toContainText(/Tersinkron \d\d\.\d\d · 0 lagu/);
  await signIn(b.page);
  await expect(panel(b.page)).toContainText("Tersinkron");

  await addSong(a.page, "Kasih Setia Sinkron");
  await expect.poll(() => fake.rows.size, { timeout: 15000 }).toBe(1);
  await expect(row(b.page, "Kasih Setia Sinkron")).toHaveCount(1, {
    timeout: 25000,
  });
  await expect(panel(b.page)).toContainText("1 lagu");
  await b.page.screenshot({ path: test.info().outputPath("song-sync.png") });

  b.page.once("dialog", (dialog) => dialog.accept());
  await b.page
    .getByRole("button", {
      name: "Hapus lagu Kasih Setia Sinkron",
      exact: true,
    })
    .click();
  await expect(row(a.page, "Kasih Setia Sinkron")).toHaveCount(0, {
    timeout: 25000,
  });
  expect([...fake.rows.values()][0].deleted).toBe(true);

  // Signing out keeps this laptop's songs.
  await addSong(a.page, "Tetap di laptop");
  await panel(a.page)
    .getByRole("button", { name: "Keluar", exact: true })
    .click();
  await expect(panel(a.page).getByLabel("Email sinkron")).toBeVisible();
  await expect(row(a.page, "Tetap di laptop")).toHaveCount(1);
  await a.context.close();
  await b.context.close();
});

test("media and themes follow the same account to the other laptop", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const fake = createFakeSupabase({ "tim@gereja.id": "rahasia" });
  const a = await laptop(browser, fake),
    b = await laptop(browser, fake);
  await signIn(a.page);
  await signIn(b.page);
  await expect(panel(a.page)).toContainText("0 media · 0 tema");
  await expect(panel(b.page)).toContainText("Tersinkron");

  // A picture and a video imported in Media on laptop A…
  await a.page.getByRole("tab", { name: "Media", exact: true }).click();
  // The Media tab says files go to the other laptops with this account.
  await expect(a.page.getByTestId("media-sync")).toContainText(
    "Sinkron (tim@gereja.id): Tersinkron",
  );
  await a.page
    .getByLabel("File media", { exact: true })
    .setInputFiles(await imageFile(a.page, "altar-sinkron.png", "#3a7bd5"));
  await expect(
    a.page.getByRole("button", {
      name: "Pilih media altar-sinkron.png",
      exact: true,
    }),
  ).toBeVisible();
  await a.page.getByLabel("File media", { exact: true }).setInputFiles({
    ...(await videoFile(a.page)),
    name: "pujian-sinkron.webm",
  });
  await expect(
    a.page.getByRole("button", {
      name: "Pilih media pujian-sinkron.webm",
      exact: true,
    }),
  ).toBeVisible({ timeout: 60000 });
  await expect(a.page.getByTestId("media-sync")).toContainText(/2 media/, {
    timeout: 30000,
  });
  // …and a theme with its own picture background.
  await createTheme(
    a.page,
    "Tema Sinkron",
    "image",
    await imageFile(a.page, "latar-tema.png", "#2d8a4e"),
  );
  await expect.poll(() => fake.tables.themes.size, { timeout: 20000 }).toBe(1);
  expect(fake.objects.size).toBeGreaterThan(0);

  // Laptop B gets both, files checked, and the theme shows its background.
  await b.page.getByRole("tab", { name: "Media", exact: true }).click();
  await expect(
    b.page.getByRole("button", {
      name: "Pilih media altar-sinkron.png",
      exact: true,
    }),
  ).toBeVisible({ timeout: 30000 });
  await expect(
    b.page.getByRole("button", {
      name: "Pilih media pujian-sinkron.webm",
      exact: true,
    }),
  ).toBeVisible({ timeout: 30000 });
  await expect(b.page.getByTestId("media-sync")).toContainText(/\d+ media/);
  await b.page.getByRole("tab", { name: /Themes/ }).click();
  const theme = b.page.getByRole("button", {
    name: "Pilih tema Tema Sinkron",
    exact: true,
  });
  await expect(theme).toBeVisible({ timeout: 30000 });
  await theme.click();
  await b.page.screenshot({ path: test.info().outputPath("media-sync.png") });

  await b.page.getByRole("tab", { name: "Songs", exact: true }).click();
  await expect(panel(b.page)).toContainText(/\d+ media · 1 tema/);
  // Signed out: the Media tab says files stay on this laptop.
  await a.page.getByRole("tab", { name: "Songs", exact: true }).click();
  await panel(a.page)
    .getByRole("button", { name: "Keluar", exact: true })
    .click();
  await a.page.getByRole("tab", { name: "Media", exact: true }).click();
  await expect(a.page.getByTestId("media-sync")).toHaveText(
    "Media hanya ada di laptop ini sampai Anda masuk di Songs › Sinkron antar laptop.",
  );
  // The copy on B is a real, readable picture (checked chunk by chunk).
  await b.page.getByRole("tab", { name: "Media", exact: true }).click();
  await expect
    .poll(() =>
      b.page
        .getByRole("button", {
          name: "Pilih media altar-sinkron.png",
          exact: true,
        })
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await a.context.close();
  await b.context.close();
});

test("Terang is each laptop's own: brightening on one laptop leaves the other's projector and the synced theme alone", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const fake = createFakeSupabase({ "tim@gereja.id": "rahasia" });
  const a = await laptop(browser, fake),
    b = await laptop(browser, fake);
  await signIn(a.page);
  await signIn(b.page);
  await expect(panel(a.page)).toContainText("Tersinkron");
  await expect(panel(b.page)).toContainText("Tersinkron");
  // A picture theme made on laptop A reaches laptop B.
  await createTheme(
    a.page,
    "Tema Terang",
    "image",
    await imageFile(a.page, "latar-terang.png", "#2d8a4e"),
  );
  await expect.poll(() => fake.tables.themes.size, { timeout: 20000 }).toBe(1);
  const serverDim = () =>
    [...fake.tables.themes.values()].map(
      (r) =>
        (r.data as { spec: { background: { dim: number } } }).spec.background
          .dim,
    );
  expect(serverDim()).toEqual([0.35]);
  // Each laptop shows its own song with that theme on its own projector.
  async function onAir(page: Page, title: string) {
    await page.getByRole("tab", { name: "Songs", exact: true }).click();
    await addSong(page, title);
    await row(page, title)
      .getByRole("button", { name: new RegExp(`^${title}`) })
      .click();
    await previewReady(page);
    const p = await projectorWindow(page);
    await page.getByRole("tab", { name: /Themes/ }).click();
    const theme = page.getByRole("button", {
      name: "Pilih tema Tema Terang",
      exact: true,
    });
    await expect(theme).toBeVisible({ timeout: 30000 });
    await theme.click();
    await page.getByRole("button", { name: APPLY_THEME, exact: true }).click();
    const control = page.getByRole("region", {
      name: "LIVE projector control",
    });
    await expect(control.locator(".themed-lines")).toBeVisible();
    await expect(control.getByTestId("live-brightness")).toHaveText("65%");
    await page.getByRole("button", { name: "Go Live", exact: true }).click();
    await expect(p.locator(".themed-lines")).toBeVisible();
    await expect(p.locator(".theme-dim")).toHaveCSS("opacity", "0.35");
    return {
      p,
      slider: control.getByLabel("Kecerahan latar LIVE", { exact: true }),
      shown: control.getByTestId("live-brightness"),
    };
  }
  const onA = await onAir(a.page, "Lagu Terang A"),
    onB = await onAir(b.page, "Lagu Terang B");
  // Laptop A brightens its projector, laptop B darkens its own.
  await onA.slider.fill("150");
  await expect(onA.shown).toHaveText("150%");
  await expect(onA.p.locator(".theme-background")).toHaveCSS(
    "filter",
    "brightness(1.5)",
  );
  await onB.slider.fill("50");
  await expect(onB.shown).toHaveText("50%");
  await expect(onB.p.locator(".theme-dim")).toHaveCSS("opacity", "0.5");
  // Both laptops sync again: neither brightness travels to the other.
  for (const page of [a.page, b.page, a.page]) {
    await page.getByRole("tab", { name: "Songs", exact: true }).click();
    await panel(page)
      .getByRole("button", { name: "Sinkron sekarang", exact: true })
      .click();
    await expect(panel(page)).toContainText("Tersinkron");
  }
  expect(serverDim()).toEqual([0.35]);
  await expect(onA.shown).toHaveText("150%");
  await expect(onA.p.locator(".theme-background")).toHaveCSS(
    "filter",
    "brightness(1.5)",
  );
  await expect(onB.shown).toHaveText("50%");
  await expect(onB.p.locator(".theme-dim")).toHaveCSS("opacity", "0.5");
  await expect(onB.p.locator(".theme-background")).toHaveCSS("filter", "none");
  // Laptop A keeps its own value for that theme the next time it is used.
  await a.page.getByRole("tab", { name: /Themes/ }).click();
  await a.page
    .getByRole("button", { name: "Pilih tema Tema Terang", exact: true })
    .click();
  await a.page.getByRole("button", { name: APPLY_THEME, exact: true }).click();
  await expect(onA.shown).toHaveText("150%");
  await a.context.close();
  await b.context.close();
});
test("Jadwal Ibadah: songs put in Week 1 on one laptop show in Week 1 on the other, removals too", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const fake = createFakeSupabase({ "tim@gereja.id": "rahasia" });
  const a = await laptop(browser, fake),
    b = await laptop(browser, fake);
  await signIn(a.page);
  await signIn(b.page);
  await expect(panel(b.page)).toContainText("Tersinkron");
  await addSong(a.page, "Kasih Setia Jadwal");
  await addSong(a.page, "Bapa Engkau Jadwal");
  await openWeek(a.page, 1);
  await dragToWeek(row(a.page, "Kasih Setia Jadwal"));
  await dragToWeek(row(a.page, "Bapa Engkau Jadwal"));
  await expect
    .poll(
      () =>
        (
          fake.tables.schedules.get("week-1")?.data as
            { items: unknown[] } | undefined
        )?.items.length,
      { timeout: 20000 },
    )
    .toBe(2);
  // Laptop B: Week 1 fills by itself; its own active Week is not changed.
  await openWeek(b.page, 2);
  const weeks = b.page.getByRole("list", { name: "Playlist Jadwal" });
  await expect(weeks.getByRole("button", { name: /^Week 1 2$/ })).toBeVisible({
    timeout: 30000,
  });
  await expect(activeSchedule(b.page)).toHaveText("Jadwal Ibadah - Week 2");
  await openWeek(b.page, 1);
  await expect(b.page.getByTestId("schedule-item")).toHaveText([
    /Kasih Setia Jadwal/,
    /Bapa Engkau Jadwal/,
  ]);
  await expect(panel(b.page)).toContainText(/1 jadwal/);
  await b.page.screenshot({ path: test.info().outputPath("week-sync.png") });

  // B removes one: gone on A as well.
  await b.page
    .getByTestId("schedule-item")
    .first()
    .getByRole("button", { name: /^Hapus item/ })
    .click();
  await expect(b.page.getByTestId("schedule-item")).toHaveCount(1);
  await expect(a.page.getByTestId("schedule-item")).toHaveText(
    [/Bapa Engkau Jadwal/],
    { timeout: 30000 },
  );
  await a.context.close();
  await b.context.close();
});

test("without a configured server the panel says sync is not set up", async ({
  page,
}) => {
  await page.goto("/");
  await expect(panel(page)).toContainText("Belum disiapkan");
});
