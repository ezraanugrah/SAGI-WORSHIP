import { test, expect, type Page } from "@playwright/test";
import { dropBlankSlide } from "./songHelpers";
import { projectorWindow } from "./projectorHelpers";
import { previewReady } from "./previewHelpers";
import { APPLY_THEME, createTheme } from "./themeHelpers";

const FRONT = ".theme-background video[data-front]";
/**
 * Longest time (ms) the picture on screen stood still. Counts decoded
 * pictures: the clock of a video keeps running while its picture is frozen.
 */
const longestStop = (page: Page, seconds: number) =>
  page.evaluate(
    ([front, ms]) =>
      new Promise<{ stop: number; switches: number }>((resolve) => {
        const begin = performance.now();
        let shown: Element | null = null,
          pictures = -1,
          changed = begin,
          stop = 0,
          switches = -1;
        const look = () => {
          const now = performance.now(),
            video = document.querySelector<HTMLVideoElement>(front as string),
            count = video?.getVideoPlaybackQuality().totalVideoFrames ?? -1;
          if (video !== shown) switches++;
          if (video !== shown || count !== pictures) changed = now;
          shown = video;
          pictures = count;
          stop = Math.max(stop, now - changed);
          if (now - begin > (ms as number)) resolve({ stop, switches });
          else requestAnimationFrame(look);
        };
        look();
      }),
    [FRONT, seconds * 1000] as const,
  );

test("a theme video behind the lyrics never stops between rounds, also when its sound is longer than its picture", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  await page.getByLabel("Judul lagu", { exact: true }).fill("Terus berputar");
  await dropBlankSlide(page.getByRole("region", { name: "Editor lagu" }));
  await page
    .getByLabel("Lirik bagian 2", { exact: true })
    .fill("Baris uji pertama\nBaris uji kedua");
  await expect(
    page.getByRole("region", { name: "Editor lagu" }).getByRole("status"),
  ).toHaveText("Tersimpan lokal");
  await page
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await page
    .getByTestId("song-row")
    .getByRole("button", { name: /^Terus berputar/ })
    .click();
  await previewReady(page);
  // 4 s of picture, 5.5 s of sound: the browser's own loop froze for 1.5 s.
  await createTheme(
    page,
    "Latar bergerak",
    "video",
    "e2e/fixtures/suara-lebih-panjang.webm",
  );
  await page.getByRole("button", { name: APPLY_THEME, exact: true }).click();
  const p = await projectorWindow(page);
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(p.locator(".themed-lines")).toBeVisible();
  const video = p.locator(FRONT);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.2);

  // Projector and the operator's Live Output, for three rounds.
  const [projector, panel] = await Promise.all([
    longestStop(p, 10),
    longestStop(page, 10),
  ]);
  expect(projector.switches).toBeGreaterThanOrEqual(2);
  expect(panel.switches).toBeGreaterThanOrEqual(2);
  expect(projector.stop).toBeLessThan(700);
  expect(panel.stop).toBeLessThan(700);

  // Making it brighter goes on with the video instead of starting over.
  await p.evaluate(() => {
    const w = window as unknown as { jumps: number };
    w.jumps = 0;
    document.addEventListener(
      "seeking",
      (e) => {
        if ((e.target as Element).hasAttribute("data-front")) w.jumps++;
      },
      true,
    );
  });
  const filter = () =>
    p
      .locator(".theme-dim")
      .evaluate((element) => getComputedStyle(element).opacity);
  const before = await filter();
  await page.getByLabel("Kecerahan latar LIVE", { exact: true }).fill("70");
  await expect.poll(filter).not.toBe(before);
  await p.waitForTimeout(500);
  expect(
    await p.evaluate(() => (window as unknown as { jumps: number }).jumps),
  ).toBe(0);

  // Black hides and stops both players, whichever one is on screen.
  const players = () =>
    p
      .locator(".theme-background video")
      .evaluateAll((all) =>
        all.map((v) => [
          getComputedStyle(v).visibility,
          (v as HTMLVideoElement).paused,
        ]),
      );
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect.poll(players).toEqual([
    ["hidden", true],
    ["hidden", true],
  ]);
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect(video).toBeVisible();
  expect((await longestStop(p, 5)).stop).toBeLessThan(700);
});
