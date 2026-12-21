import { test, expect, type Page } from "@playwright/test";
import { dropBlankSlide } from "./songHelpers";
import {
  previewReady,
  previewPosition,
  openTextEditor,
  editLiveText,
} from "./previewHelpers";
import { imageFile, syntheticPDF, videoFile } from "./mediaFixtures";
import { activeSchedule, dragToWeek, mediaCard, openWeek } from "./dragHelpers";
import { APPLY_THEME, createTheme } from "./themeHelpers";

// SagiWorship workspace: Schedule | Preview | Live, one LIVE toolbar on top,
// library tabs below.
async function song(page: Page, title: string, lyrics: string[]) {
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await dropBlankSlide(editor);
  await editor.getByLabel("Judul lagu", { exact: true }).fill(title);
  await editor
    .getByLabel("Penyanyi / pencipta", { exact: true })
    .fill("Demo Penyembahan");
  for (let i = 0; i < lyrics.length; i++) {
    if (i)
      await editor
        .getByRole("button", { name: "Tambah bagian", exact: true })
        .click();
    await editor
      .getByLabel(`Lirik bagian ${i + 2}`, { exact: true })
      .fill(lyrics[i]);
  }
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
});

function songRow(page: Page, title: string) {
  return page.getByTestId("song-row").filter({
    has: page.getByRole("button", { name: `Edit ${title}`, exact: true }),
  });
}
async function preview(page: Page, title: string) {
  await songRow(page, title)
    .getByRole("button", { name: new RegExp(`^${title}`) })
    .click();
  await previewReady(page);
}

test("status box shows READY, then LIVE, BLACK and CLEAR TEXT", async ({
  page,
}) => {
  const status = page.getByTestId("app-status");
  await expect(status).toHaveText(/READY/);
  await song(page, "Trust In God", [
    "First synthetic line.",
    "Second synthetic line.",
  ]);
  await preview(page, "Trust In God");
  await expect(status).toHaveText(/READY/);
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(status).toHaveText(/LIVE/);
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect(status).toHaveText(/BLACK/);
  await page.getByRole("button", { name: "Black", exact: true }).click();
  await expect(status).toHaveText(/^\W*LIVE$/);
  await page.getByRole("button", { name: "Clear Text", exact: true }).click();
  await expect(status).toHaveText(/CLEAR TEXT/);
});

test("SONGS tab lists playlists and folders, and switches the active Week", async ({
  page,
}) => {
  await expect(
    page.getByRole("tab", { name: "Songs", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  // Songs category: only "Playlist Jadwal" (Week 1–4) and the "Musik" folder.
  const playlists = page.getByRole("list", { name: "Playlist Jadwal" });
  await expect(playlists.getByRole("button")).toHaveText([
    /^Week 1/,
    /^Week 2/,
    /^Week 3/,
    /^Week 4/,
  ]);
  await expect(page.getByRole("button", { name: "New playlist" })).toHaveCount(
    0,
  );
  await expect(activeSchedule(page)).toHaveText("Jadwal Ibadah - Week 1");
  await openWeek(page, 2);
  const week2 = playlists.getByRole("button", { name: /^Week 2 \d+$/ });
  await expect(week2).toHaveAttribute("aria-current", "true");
  await song(page, "Been So Good", ["Synthetic praise line."]);
  const folders = page.getByRole("list", { name: "Folder" });
  await expect(folders).toContainText("Musik");
  await expect(folders.locator(".side-count")).toHaveText("1");
  const row = songRow(page, "Been So Good");
  // The empty part 1 every new song starts with counts as a part.
  await expect(row).toContainText("Demo Penyembahan · 2 bagian");
  await dragToWeek(row);
  await expect(week2.locator(".side-count")).toHaveText("1");
  // No "1 item · tarik dari Musik/Media" line: the item itself is the count.
  await expect(page.getByTestId("schedule-item")).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: "Jadwal ibadah" }),
  ).not.toContainText("1 item");
  await openWeek(page, 3);
  await expect(page.getByTestId("schedule-item")).toHaveCount(0);
});

test("music search filters Musik and the X button clears it", async ({
  page,
}) => {
  await song(page, "Trust In God", ["Synthetic line one."]);
  await song(page, "Been So Good", ["Synthetic line two."]);
  const search = page.getByLabel("Cari musik", { exact: true });
  await search.fill("Trust");
  await expect(page.getByTestId("song-row")).toHaveCount(1);
  await expect(page.getByText("1 lagu ditemukan")).toBeVisible();
  await page
    .getByRole("button", { name: "Hapus pencarian", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(page.getByTestId("song-row")).toHaveCount(2);
});

test("songs dragged with the mouse land in the active Week without breaking item reordering", async ({
  page,
}) => {
  // Keep the Week and the Music list on screen together: Playwright's HTML5
  // drag cannot scroll the page mid-drag (Chrome itself auto-scrolls).
  await page.setViewportSize({ width: 1600, height: 1400 });
  await openWeek(page, 1);
  await song(page, "Trust In God", ["Synthetic drag line."]);
  await song(page, "Been So Good", ["Second synthetic drag line."]);
  const items = page.getByTestId("schedule-item");
  const row = (title: string) =>
    page.getByTestId("song-row").filter({ hasText: title });
  await expect(row("Been So Good")).toHaveAttribute("draggable", "true");
  await row("Trust In God").dragTo(page.getByTestId("week-drop-zone"));
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText("Trust In God");
  // Dropping on an existing item also adds the song (appended), not a reorder.
  await row("Been So Good").dragTo(items.first());
  await expect(items).toHaveCount(2);
  await expect(items.nth(1)).toContainText("Been So Good");
  // Reordering Week items by drag still works and adds nothing.
  await items.nth(1).dragTo(items.nth(0));
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toContainText("Been So Good");
  // No "2 item · tarik dari Musik/Media · seret untuk urutkan" line.
  await expect(
    page.getByRole("region", { name: "Jadwal ibadah" }),
  ).not.toContainText("tarik dari Musik/Media");
  // There is no separate "Ke jadwal" button any more: adding is drag only.
  await expect(page.getByRole("button", { name: "Ke jadwal" })).toHaveCount(0);
});

test("one LIVE toolbar drives Go Live, Alerts, Black, Clear and the projector window", async ({
  page,
}) => {
  const toolbar = page.getByRole("toolbar", { name: "Kontrol LIVE" });
  const status = page.getByTestId("app-status");
  // Each LIVE control exists once (no duplicates in the LIVE panel).
  for (const name of ["Go Live", "Black", "Clear Text", "Alerts"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      1,
    );
  // No separate "Live" button: Go Live opens the projector window itself.
  await expect(
    page.getByRole("button", { name: "Live", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restore" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Open Projector Window" }),
  ).toHaveCount(0);
  await expect(
    toolbar.getByRole("button", { name: "Go Live", exact: true }),
  ).toBeDisabled();
  await expect(
    toolbar.getByRole("button", { name: "Black", exact: true }),
  ).toBeDisabled();
  await expect(
    toolbar.getByRole("button", { name: "Alerts", exact: true }),
  ).toBeDisabled();
  await song(page, "Toolbar song", [
    "First toolbar line.",
    "Second toolbar line.",
  ]);
  await preview(page, "Toolbar song");
  // The first Go Live opens the projector window and shows the slide there.
  const popup = page.waitForEvent("popup");
  await toolbar.getByRole("button", { name: "Go Live", exact: true }).click();
  const output = await popup;
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  await expect(status).toHaveText(/LIVE/);
  await expect(output.locator(".slide-lines")).toHaveText(
    "First toolbar line.",
  );
  // Alerts: a ticker over the audience slide, hidden while Black.
  const alerts = toolbar.getByRole("button", { name: "Alerts", exact: true });
  await alerts.click();
  await page
    .getByLabel("Pesan alert", { exact: true })
    .fill("Parkir penuh, harap ke halaman belakang");
  await page
    .getByRole("button", { name: "Tampilkan alert", exact: true })
    .click();
  await expect(output.getByTestId("slide-alert")).toHaveText(
    "Parkir penuh, harap ke halaman belakang",
  );
  await expect(alerts).toHaveAttribute("aria-pressed", "true");
  const black = toolbar.getByRole("button", { name: "Black", exact: true });
  await black.click();
  await expect(output.getByTestId("slide-canvas")).toHaveAttribute(
    "data-mode",
    "black",
  );
  await expect(black).toHaveAttribute("aria-pressed", "true");
  await expect(output.getByTestId("slide-alert")).toHaveCount(0);
  await black.click();
  await expect(output.getByTestId("slide-canvas")).toHaveAttribute(
    "data-mode",
    "normal",
  );
  await expect(output.getByTestId("slide-alert")).toBeVisible();
  // The alert stays up when the next slide goes LIVE.
  await page
    .getByRole("button", { name: "Slide berikutnya LIVE", exact: true })
    .click();
  await expect(output.locator(".slide-lines")).toHaveText(
    "Second toolbar line.",
  );
  await expect(output.getByTestId("slide-alert")).toBeVisible();
  await alerts.click();
  await page
    .getByRole("button", { name: "Hentikan alert", exact: true })
    .click();
  await expect(output.getByTestId("slide-alert")).toHaveCount(0);
  await expect(alerts).toHaveAttribute("aria-pressed", "false");
  await toolbar
    .getByRole("button", { name: "Clear Text", exact: true })
    .click();
  await expect(output.getByTestId("slide-canvas")).toHaveAttribute(
    "data-mode",
    "clearText",
  );
  await expect(status).toHaveText(/CLEAR TEXT/);
});

test("Lirik column: slides of the open Jadwal Ibadah item; before Go Live a pick shows on the panel only, after Go Live it reaches the projector at once", async ({
  page,
}) => {
  await openWeek(page, 1);
  await song(page, "Expand song", [
    "Expand line one.",
    "Expand line two.",
    "Expand line three.",
  ]);
  await dragToWeek(songRow(page, "Expand song"));
  const schedule = page.getByRole("region", { name: "Jadwal ibadah" }),
    lyrics = page.getByRole("region", { name: "Lirik" });
  // Nothing open yet: no "Belum ada slide" line and no hint text.
  await expect(lyrics.locator(".pane-foot")).toHaveCount(0);
  await expect(lyrics).not.toContainText("Belum ada slide");
  await expect(lyrics).not.toContainText("liriknya tampil di sini");
  await schedule.getByTestId("schedule-item").locator(".item-inspect").click();
  // Jadwal Ibadah keeps only the titles; the slides with their lyrics are
  // in the Lirik column next to it, between Jadwal Ibadah and Live Output.
  await expect(schedule.getByRole("list", { name: /^Slide/ })).toHaveCount(0);
  await expect(
    schedule.getByTestId("schedule-item").locator(".item-inspect"),
  ).toHaveAttribute("aria-current", "true");
  await expect(lyrics.getByRole("heading")).toHaveText("Lirik - Expand song");
  const slides = lyrics.getByRole("list", { name: "Slide Expand song" });
  await expect(slides.getByRole("button")).toHaveCount(3);
  await expect(slides.locator(".lyric-text")).toHaveText([
    "Expand line one.",
    "Expand line two.",
    "Expand line three.",
  ]);
  const [left, middle, right] = await Promise.all(
    [
      schedule,
      lyrics,
      page.getByRole("region", { name: "LIVE projector control" }),
    ].map(async (region) => (await region.boundingBox())!.x),
  );
  expect(left).toBeLessThan(middle);
  expect(middle).toBeLessThan(right);
  const live = page.getByRole("region", { name: "LIVE projector control" });
  // Picking Verse 1 / Verse 2 / … shows it on the Live Output panel at
  // once, marked "Belum tayang" until Go Live.
  await slides.getByRole("button").nth(2).click();
  await expect(live).toContainText("Slide 3 of 3");
  await expect(live.locator(".slide-lines")).toHaveText("Expand line three.");
  await expect(live.getByTestId("staged-badge")).toBeVisible();
  await expect(slides.getByRole("button").nth(2)).toHaveAttribute(
    "aria-current",
    "true",
  );
  await slides.getByRole("button").nth(1).click();
  await expect(live).toContainText("Slide 2 of 3");
  await expect(live.locator(".slide-lines")).toHaveText("Expand line two.");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(live.getByTestId("staged-badge")).toHaveCount(0);
  await expect(page.getByTestId("app-status")).toHaveText(/LIVE/);
  // Once LIVE, a slide picked in Jadwal Ibadah goes to the projector at once.
  await slides.getByRole("button").nth(0).click();
  await expect(live).toContainText("Slide 1 of 3");
  await expect(live.locator(".slide-lines")).toHaveText("Expand line one.");
  await expect(live.getByTestId("staged-badge")).toHaveCount(0);
  // The Live column has no second slide list; its arrows drive the
  // projector and move the highlight in Jadwal Ibadah too.
  await expect(live.getByRole("list")).toHaveCount(0);
  await live
    .getByRole("button", { name: "Slide berikutnya LIVE", exact: true })
    .click();
  await expect(live).toContainText("Slide 2 of 3");
  await expect(slides.getByRole("button").nth(1)).toHaveAttribute(
    "aria-current",
    "true",
  );
  await live
    .getByRole("button", { name: "Slide sebelumnya LIVE", exact: true })
    .click();
  await expect(live).toContainText("Slide 1 of 3");
});

test("Lirik column: a song picked in Musik lists its full lyrics per slide", async ({
  page,
}) => {
  await song(page, "Musik song", [
    "Musik line one.\nMusik line one b.",
    "Musik line two.",
  ]);
  await preview(page, "Musik song");
  const lyrics = page.getByRole("region", { name: "Lirik" });
  await expect(lyrics.getByRole("heading")).toHaveText("Lirik - Musik song");
  const slides = lyrics.getByRole("list", { name: "Slide Musik song" });
  await expect(slides.locator(".lyric-text")).toHaveText([
    "Musik line one.\nMusik line one b.",
    "Musik line two.",
  ]);
  await expect(slides.getByRole("button").nth(0)).toHaveAttribute(
    "aria-current",
    "true",
  );
  await slides.getByRole("button").nth(1).click();
  const live = page.getByRole("region", { name: "LIVE projector control" });
  await expect(live).toContainText("Slide 2 of 2");
  await expect(live.locator(".slide-lines")).toHaveText("Musik line two.");
  await expect(lyrics).toContainText(
    "2 slide · klik untuk tampil · seret untuk ubah urutan",
  );
});

test("Lirik column: a song's slides are dragged up or down to change its order; the slide on air stays", async ({
  page,
}) => {
  await openWeek(page, 1);
  await song(page, "Urutan Lirik", ["Line A.", "Line B.", "Line C."]);
  await dragToWeek(songRow(page, "Urutan Lirik"));
  await page
    .getByTestId("schedule-item")
    .getByRole("button", { name: /Urutan Lirik/ })
    .click();
  await previewReady(page);
  const lyrics = page.getByRole("region", { name: "Lirik" });
  const slides = lyrics.getByRole("list", { name: "Slide Urutan Lirik" });
  const texts = slides.locator(".lyric-text");
  await expect(texts).toHaveText(["Line A.", "Line B.", "Line C."]);
  await expect(lyrics).toContainText(
    "3 slide · klik untuk tampil · seret untuk ubah urutan",
  );
  // Line B. goes on air.
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await slides.getByRole("button").nth(1).click();
  const live = page.getByRole("region", { name: "LIVE projector control" });
  await expect(live.locator(".slide-lines")).toHaveText("Line B.");
  // Drag Line C. above Line A.
  await slides
    .getByRole("listitem")
    .nth(2)
    .dragTo(slides.getByRole("listitem").nth(0), {
      targetPosition: { x: 40, y: 4 },
    });
  await expect(texts).toHaveText(["Line C.", "Line A.", "Line B."]);
  // The slide on air stays on air, now as slide 3.
  await expect(slides.getByRole("button").nth(2)).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(live).toContainText("Slide 3 of 3");
  await expect(live.locator(".slide-lines")).toHaveText("Line B.");
  // The moved part keeps the focus; Alt+Down moves it one place down.
  await expect(slides.getByRole("button").nth(0)).toBeFocused();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(texts).toHaveText(["Line A.", "Line C.", "Line B."]);
  await expect(slides.getByRole("button").nth(1)).toBeFocused();
  // Saved in the song: after a reload the order is still there, and the
  // editor's Urutan presentasi has the same order.
  await page.reload();
  await page
    .getByTestId("schedule-item")
    .getByRole("button", { name: /Urutan Lirik/ })
    .click();
  await expect(texts).toHaveText(["Line A.", "Line C.", "Line B."]);
  await page
    .getByRole("button", { name: "Edit Urutan Lirik", exact: true })
    .click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await expect(
    editor.getByTestId("section-order-item").locator(".lyric-text"),
  ).toHaveText(["Line A.", "Line C.", "Line B."]);
});

test("Edit teks saves into the song: typo fixes, Enter and spaces stay when the song is opened again", async ({
  page,
}) => {
  await openWeek(page, 1);
  await song(page, "Edit simpan", ["Amazng grace line.", "Second part."]);
  await dragToWeek(songRow(page, "Edit simpan"));
  const item = page
    .getByTestId("schedule-item")
    .getByRole("button", { name: /Edit simpan/ });
  await item.click();
  await previewReady(page);
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const live = page.getByRole("region", { name: "LIVE projector control" }),
    lines = live.locator(".slide-lines"),
    lyrics = page.getByRole("region", { name: "Lirik" }),
    texts = lyrics.locator(".lyric-text");
  // A typo fixed, a new line (Enter) and two spaces between words: Simpan.
  await editLiveText(page, "Amazing  grace line.\nHow sweet the sound");
  await expect(lines).toContainText("How sweet the sound");
  await expect(texts.nth(0)).toHaveText(
    "Amazing  grace line.\nHow sweet the sound",
  );
  // Closing the window also keeps what was typed.
  await lyrics.getByRole("button").nth(1).click();
  const dialog = await openTextEditor(page);
  await dialog
    .getByLabel("Teks slide LIVE", { exact: true })
    .fill("Second part fixed.");
  await page
    .getByRole("button", { name: "Tutup edit teks", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(lines).toHaveText("Second part fixed.");
  // No "Sumber berubah" note: the slides were made again from the song.
  await expect(page.getByText(/Sumber berubah/)).toHaveCount(0);
  // Opened again (also after a reload) the edits are still there.
  await item.click();
  await expect(texts).toHaveText([
    "Amazing  grace line.\nHow sweet the sound",
    "Second part fixed.",
  ]);
  await page.reload();
  await item.click();
  await expect(texts).toHaveText([
    "Amazing  grace line.\nHow sweet the sound",
    "Second part fixed.",
  ]);
  await page
    .getByRole("button", { name: "Edit Edit simpan", exact: true })
    .click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await expect(
    editor.getByLabel("Lirik bagian 2", { exact: true }),
  ).toHaveValue("Amazing  grace line.\nHow sweet the sound");
  await expect(
    editor.getByLabel("Lirik bagian 3", { exact: true }),
  ).toHaveValue("Second part fixed.");
  await editor
    .getByRole("button", { name: "Tutup editor", exact: true })
    .click();
  // The empty part 1 of a new song stays empty: no Edit teks on it.
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  await editor.getByLabel("Judul lagu", { exact: true }).fill("Kosong dulu");
  await editor.getByLabel("Lirik bagian 2", { exact: true }).fill("Isi.");
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await preview(page, "Kosong dulu");
  await expect(
    live.getByRole("button", { name: "Edit teks", exact: true }),
  ).toBeDisabled();
});

test("a chosen theme shows on Live Output and stays on for any song shown next", async ({
  page,
}) => {
  await song(page, "Tema satu", ["Tema satu line."]);
  await song(page, "Tema dua", ["Tema dua line."]);
  await preview(page, "Tema satu");
  // Only Default Black is built in; Sunset, Ocean and Purple are gone.
  await page.getByRole("tab", { name: "Themes", exact: true }).click();
  for (const gone of ["Sunset", "Ocean", "Purple"])
    await expect(
      page.getByRole("button", { name: `Pilih tema ${gone}`, exact: true }),
    ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Pilih tema Default Black", exact: true }),
  ).toBeVisible();
  await createTheme(page, "Laut", "gradient");
  await page.getByRole("button", { name: APPLY_THEME, exact: true }).click();
  const live = page.getByRole("region", { name: "LIVE projector control" });
  await expect(live.locator(".themed-lines")).toHaveText("Tema satu line.");
  await expect(
    page.getByRole("button", { name: "Pilih tema Laut", exact: true }),
  ).toContainText("Dipakai");
  // Any song picked afterwards keeps the chosen theme.
  await page.getByRole("tab", { name: "Songs", exact: true }).click();
  await preview(page, "Tema dua");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(live.locator(".themed-lines")).toHaveText("Tema dua line.");
  await expect(live.locator(".theme-background")).toHaveCSS(
    "background-image",
    /rgb\(16, 42, 50\)/,
  );
});

test("Media tab lists pictures and videos; there is no Presentations tab", async ({
  page,
}) => {
  await openWeek(page, 1);
  await expect(page.getByRole("tab", { name: "Presentations" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page
    .getByLabel("File media", { exact: true })
    .setInputFiles(await imageFile(page));
  await expect(
    page.getByRole("button", {
      name: "Pilih media synthetic.png",
      exact: true,
    }),
  ).toBeVisible();
  const kinds = page.getByRole("list", { name: "Jenis media" });
  await expect(kinds.getByRole("button")).toHaveText([
    /^Semua media\s*1$/,
    /^Gambar\s*1$/,
    /^Video\s*0$/,
  ]);
  await page.getByRole("button", { name: /^Video/ }).click();
  await expect(
    page.getByRole("button", {
      name: "Pilih media synthetic.png",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: /^Semua media/ }).click();
  await dragToWeek(mediaCard(page, "synthetic.png"));
  await expect(page.getByTestId("schedule-item")).toContainText(
    "synthetic.png",
  );
});

test("dropping a song before picking a Week fills Week 1", async ({ page }) => {
  await song(page, "First drop", ["Synthetic first drop line."]);
  await expect(activeSchedule(page)).toHaveText("Jadwal Ibadah - Week 1");
  // The empty Week shows only an icon, no hint text.
  await expect(page.getByTestId("week-drop-zone")).not.toContainText(
    "Tarik lagu dari Musik ke sini",
  );
  await expect(page.getByTestId("week-drop-zone")).not.toContainText(
    "Pilih Week 1",
  );
  await dragToWeek(songRow(page, "First drop"));
  await expect(activeSchedule(page)).toHaveText("Jadwal Ibadah - Week 1");
  await expect(page.getByTestId("schedule-item")).toContainText("First drop");
  const playlists = page.getByRole("list", { name: "Playlist Jadwal" });
  await expect(
    playlists
      .getByRole("button", { name: /^Week 1 \d+$/ })
      .locator(".side-count"),
  ).toHaveText("1");
  await expect(playlists.getByRole("button")).toHaveCount(4);
});

test("a second tab is clearly read-only and can take over editing", async ({
  page,
  context,
}) => {
  const second = await context.newPage();
  await second.goto("/");
  await expect(second.getByTestId("app-status")).toHaveText(/HANYA BACA/);
  const banner = second.getByTestId("readonly-banner");
  await expect(banner).toContainText("Tab ini hanya baca");
  await expect(
    second.getByRole("button", { name: "Reconnect", exact: true }),
  ).toBeDisabled();
  await expect(
    second.getByRole("button", { name: "Go Live", exact: true }),
  ).toHaveAttribute("title", "Tab ini hanya baca");
  second.once("dialog", (d) => void d.accept());
  await banner
    .getByRole("button", { name: "Edit di tab ini", exact: true })
    .click();
  await expect(
    second.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
  await expect(second.getByTestId("app-status")).toHaveText(/READY/);
  await expect(page.getByTestId("app-status")).toHaveText(/HANYA BACA/);
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeDisabled();
});

test("a newly added song is highlighted in Musik and dragged into Jadwal Ibadah with the mouse", async ({
  page,
}) => {
  for (const title of [
    "Agung",
    "Bapa Engkau",
    "Damai",
    "Hosana",
    "Kasih Setia",
    "Mazmur 23",
  ])
    await song(page, title, [`${title} synthetic line.`]);
  await song(page, "Zaman Baru", ["Zaman Baru synthetic line."]);
  const fresh = songRow(page, "Zaman Baru");
  await expect(fresh).toHaveClass(/fresh/);
  await expect(fresh).toContainText("Baru · tarik ke jadwal");
  await expect(fresh).toBeInViewport();
  // Only the new song is highlighted.
  await expect(page.locator(".song-list > li.fresh")).toHaveCount(1);
  // Real mouse drag from the grip: the Jadwal Ibadah shows where to drop.
  const grip = await fresh.locator(".drag-grip").boundingBox();
  const zone = await page.getByTestId("week-drop-zone").boundingBox();
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip!.x + 20, grip!.y - 20, { steps: 4 });
  await page.mouse.move(zone!.x + zone!.width / 2, zone!.y + zone!.height / 2, {
    steps: 12,
  });
  const hint = page.locator(".drop-hint:not([data-for])");
  await expect(hint).toHaveText("Lepas di sini → Week 1");
  await expect(hint).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId("schedule-item")).toHaveCount(1);
  await expect(page.getByTestId("schedule-item")).toContainText("Zaman Baru");
  await expect(hint).toBeHidden();
  // A search that hides the next new song is cleared so it can be dragged.
  await page.getByLabel("Cari musik", { exact: true }).fill("Agung");
  await song(page, "Yesus Baik", ["Yesus Baik synthetic line."]);
  await expect(page.getByLabel("Cari musik", { exact: true })).toHaveValue("");
  await expect(songRow(page, "Yesus Baik")).toBeInViewport();
});

test("Jadwal Ibadah | Lirik | Live Output: no Siap tayang bar; the row under Live Output steps, sizes, outlines and edits", async ({
  page,
}) => {
  await song(page, "Window song", [
    "Window first line.",
    "Window second line.",
  ]);
  await preview(page, "Window song");
  // Jadwal Ibadah, Lirik and Live Output; no visible Siap tayang bar (the
  // prepared item is only told to screen readers).
  await expect(
    page
      .locator(".dashboard-grid > *")
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label"))),
  ).resolves.toEqual(["Jadwal ibadah", "Lirik", "LIVE projector control"]);
  await expect(page.getByText("Siap tayang")).toHaveCount(0);
  await expect(page.getByText("Klik lagu atau item jadwal")).toHaveCount(0);
  const ready = page.getByRole("region", { name: "Preview workspace" });
  await expect(ready).toHaveClass(/sr-only/);
  await expect(ready).toContainText("Window song");
  await expect(ready.getByRole("button")).toHaveCount(0);
  await expect(previewPosition(page)).toHaveText("Slide 1 of 2");
  const live = page.getByRole("region", { name: "LIVE projector control" });
  const edit = live.getByRole("button", { name: "Edit teks", exact: true });
  // Before Go Live the panel shows the pick ("Belum tayang"), editable too.
  await expect(live.getByTestId("staged-badge")).toBeVisible();
  await expect(edit).toBeEnabled();
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const lines = live.locator(".slide-lines");
  await expect(lines).toHaveText("Window first line.");
  // Fixed lyric look: extra bold, white, black outline.
  await expect(lines).toHaveCSS("font-weight", "800");
  await expect(lines).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(lines).toHaveCSS("-webkit-text-stroke-color", "rgb(0, 0, 0)");
  // One row under the monitor: Slide X of N · ‹ › · Ukuran · Outline · Edit teks.
  const row = [
    live.getByText("Slide 1 of 2", { exact: true }),
    live.getByRole("button", { name: "Slide berikutnya LIVE", exact: true }),
    live.getByRole("slider", { name: "Ukuran font LIVE", exact: true }),
    live.getByRole("slider", { name: "Outline LIVE", exact: true }),
    edit,
  ];
  const canvas = (await live.locator(".presentation-canvas").boundingBox())!;
  const centres = await Promise.all(
    row.map(async (l) => {
      const b = (await l.boundingBox())!;
      expect(b.y).toBeGreaterThan(canvas.y + canvas.height);
      return b.y + b.height / 2;
    }),
  );
  for (const y of centres) expect(Math.abs(y - centres[0])).toBeLessThan(8);
  // Edit teks: Esc closes; Simpan changes the slide on screen and the
  // song; Reset puts back the text box before it is saved.
  const dialog = await openTextEditor(page);
  await expect(dialog.getByLabel("Teks slide LIVE")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(lines).toHaveText("Window first line.");
  await editLiveText(page, "Edited in the window.");
  await expect(lines).toHaveText("Edited in the window.");
  await openTextEditor(page);
  const box = dialog.getByLabel("Teks slide LIVE", { exact: true });
  await box.fill("Not kept.");
  await dialog.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(box).toHaveValue("Edited in the window.");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(lines).toHaveText("Edited in the window.");
  // Size and outline in percent re-render LIVE on the same slide.
  await live
    .getByRole("button", { name: "Slide berikutnya LIVE", exact: true })
    .click();
  await expect(lines).toHaveText("Window second line.");
  await live
    .getByRole("slider", { name: "Ukuran font LIVE", exact: true })
    .fill("75");
  await expect(lines).toHaveCSS("font-size", "120px");
  await expect(lines).toHaveText("Window second line.");
  await live
    .getByRole("slider", { name: "Outline LIVE", exact: true })
    .fill("50");
  await expect(lines).toHaveCSS("-webkit-text-stroke-width", "6px");
  await expect(live).toContainText("75%");
  await expect(live).toContainText("50%");
  // Saved for every slide: Pengaturan shows the same values.
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await expect(
    page.getByRole("slider", { name: "Ukuran teks", exact: true }),
  ).toHaveValue("75");
  await expect(
    page.getByRole("slider", { name: "Outline", exact: true }),
  ).toHaveValue("50");
});

test("the projector changes only when Go Live is clicked; the panel shows the pick first", async ({
  page,
}) => {
  await song(page, "Go Live song", ["Go Live line one.", "Go Live line two."]);
  await song(page, "Next song", ["Next song line."]);
  await expect(
    page.getByRole("button", { name: "Langsung ke Live" }),
  ).toHaveCount(0);
  const live = page.getByRole("region", { name: "LIVE projector control" });
  const status = page.getByTestId("app-status");
  const pending = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Reconnect", exact: true }).click();
  const projector = await pending;
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  await preview(page, "Go Live song");
  // The pick is on the panel, marked "Belum tayang"; not on the projector.
  await expect(status).toHaveText(/READY/);
  await expect(live.locator(".slide-lines")).toHaveText("Go Live line one.");
  await expect(live.getByTestId("staged-badge")).toBeVisible();
  await expect(projector.locator(".slide-lines")).toHaveCount(0);
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Go Live line one.",
  );
  await expect(live.getByTestId("staged-badge")).toHaveCount(0);
  // Picking the next song shows it on the panel; the projector waits.
  await preview(page, "Next song");
  await expect(live.locator(".slide-lines")).toHaveText("Next song line.");
  await expect(live.getByTestId("staged-badge")).toBeVisible();
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Go Live line one.",
  );
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(projector.locator(".slide-lines")).toHaveText("Next song line.");
});

test("Themes Library imports media (image or video) like the Media tab", async ({
  page,
}) => {
  await page.getByRole("tab", { name: "Themes", exact: true }).click();
  // "Impor media" is the only way to add a theme: one image opens a new
  // theme with it.
  await page
    .getByLabel("File media tema", { exact: true })
    .setInputFiles(await imageFile(page, "altar.png", "#3b82f6"));
  const editor = page.getByRole("region", { name: "Editor tema" });
  await expect(editor).toBeVisible();
  await expect(editor.getByLabel("Nama tema", { exact: true })).toHaveValue(
    "altar",
  );
  await expect(
    editor.getByLabel("Jenis background", { exact: true }),
  ).toHaveValue("image");
  await expect(
    editor
      .getByLabel("Media background", { exact: true })
      .locator("option:checked"),
  ).toHaveText("altar.png");
  await editor
    .getByRole("button", { name: "Simpan tema", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Pilih tema altar", exact: true }),
  ).toBeVisible();
  // Inside the editor: a video becomes a (silent) video background; the same
  // image imported again is reused from Media.
  await page
    .getByLabel("File media tema", { exact: true })
    .setInputFiles(await imageFile(page, "altar.png", "#3b82f6"));
  await page.getByLabel("Nama tema", { exact: true }).fill("Altar video");
  await page
    .getByLabel("File media background", { exact: true })
    .setInputFiles(await videoFile(page));
  await expect(
    page.getByLabel("Jenis background", { exact: true }),
  ).toHaveValue("video");
  await page
    .getByLabel("File media background", { exact: true })
    .setInputFiles(await imageFile(page, "altar.png", "#3b82f6"));
  await expect(
    page.getByLabel("Jenis background", { exact: true }),
  ).toHaveValue("image");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Simpan tema", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Pilih tema Altar video", exact: true }),
  ).toBeVisible();
  // Several files at once: each becomes its own theme, named after the file.
  await page
    .getByLabel("File media tema", { exact: true })
    .setInputFiles([
      await imageFile(page, "pagi.png", "#16a34a"),
      await imageFile(page, "malam.png", "#7c3aed"),
    ]);
  await expect(
    page.getByRole("status").filter({ hasText: "2 tema dibuat" }),
  ).toBeVisible();
  for (const name of ["pagi", "malam"])
    await expect(
      page.getByRole("button", { name: `Pilih tema ${name}`, exact: true }),
    ).toBeVisible();
  await expect(page.getByRole("region", { name: "Editor tema" })).toHaveCount(
    0,
  );
  // Everything is in the Media library once.
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  for (const name of ["altar.png", "pagi.png", "malam.png"])
    await expect(
      page.getByRole("button", { name: `Pilih media ${name}`, exact: true }),
    ).toHaveCount(1);
});

test("Media tab imports only pictures and videos and refuses PDFs", async ({
  page,
}) => {
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  const input = page.getByLabel("File media", { exact: true });
  await expect(input).toHaveAttribute("accept", /\.mp4/);
  await expect(input).not.toHaveAttribute("accept", /pdf/);
  await input.setInputFiles([
    await imageFile(page, "foto.png"),
    {
      name: "khotbah.pdf",
      mimeType: "application/pdf",
      buffer: syntheticPDF(),
    },
  ]);
  await expect(
    page.getByRole("status").filter({ hasText: "khotbah.pdf:" }),
  ).toContainText(
    "foto.png: tersimpan offline · khotbah.pdf: Tab Media hanya untuk gambar dan video.",
  );
  await expect(
    page.getByRole("button", { name: "Pilih media foto.png", exact: true }),
  ).toContainText(/Gambar · \d+×\d+ · /);
  await expect(
    page.getByRole("button", { name: "Pilih media khotbah.pdf", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Presentations" })).toHaveCount(0);
});

test("song editor: title and author, part 1 empty and locked (a blank slide), six part choices from part 2, one Simpan sekarang button", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await expect(editor.locator(".song-fields input")).toHaveCount(2);
  await expect(editor.getByLabel("Kategori")).toHaveCount(0);
  await expect(editor.getByLabel("Bahasa")).toHaveCount(0);
  // No free-text "Label bagian" box: the part is chosen from the list.
  await expect(editor.getByLabel(/^Label bagian/)).toHaveCount(0);
  // Part 1 stays, empty and locked: a blank slide before the lyrics.
  const first = editor.getByLabel("Jenis bagian 1", { exact: true });
  await expect(first).toHaveValue("");
  await expect(first).toBeDisabled();
  const firstLyric = editor.getByLabel("Lirik bagian 1", { exact: true });
  await expect(firstLyric).toHaveValue("");
  await expect(firstLyric).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Hapus bagian 1", exact: true }),
  ).toBeDisabled();
  // The lyrics start at part 2, chosen from six parts.
  const second = editor.getByLabel("Jenis bagian 2", { exact: true });
  await expect(second).toHaveValue("Verse 1");
  await expect(second.locator("option")).toHaveText([
    "Intro",
    "Verse 1",
    "Verse 2",
    "Pre Chorus",
    "Chorus",
    "Bridge",
  ]);
  await expect(editor.getByRole("status")).toHaveText(
    "Lagu baru · isi judul dan lirik untuk autosave.",
  );
  await editor.getByLabel("Judul lagu", { exact: true }).fill("Delivered");
  await editor
    .getByLabel("Penyanyi / pencipta", { exact: true })
    .fill("Arising Church");
  // Only one button: Simpan sekarang (no Selesai, no Tambahkan ke urutan).
  await expect(
    editor.getByRole("button", { name: "Selesai", exact: true }),
  ).toHaveCount(0);
  await expect(editor.getByLabel("Tambahkan ke urutan")).toHaveCount(0);
  await expect(editor.getByRole("status")).toHaveText(
    "Draft tersimpan. Isi lirik minimal satu bagian untuk menyimpan lagu.",
  );
  await editor
    .getByRole("button", { name: "Tambah bagian", exact: true })
    .click();
  // A new part takes the next unused choice.
  await expect(
    editor.getByLabel("Jenis bagian 3", { exact: true }),
  ).toHaveValue("Verse 2");
  await editor
    .getByRole("button", { name: "Hapus bagian 3", exact: true })
    .click();
  await second.selectOption("Pre Chorus");
  // Part 1 stays empty: the song is saved with a blank first slide.
  await editor
    .getByLabel("Lirik bagian 2", { exact: true })
    .fill("Synthetic pre chorus.");
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await expect(editor.getByTestId("section-order-item")).toHaveText([
    /Kosong/,
    /Pre Chorus/,
  ]);
  // Urutan presentasi is dragged (or Alt+↑/↓), not moved with arrows.
  await expect(
    editor.getByRole("button", { name: /^Naikkan|^Turunkan/ }),
  ).toHaveCount(0);
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByText("Draft yang dapat dipulihkan")).toHaveCount(0);
  await songRow(page, "Delivered")
    .getByRole("button", { name: /^Delivered/ })
    .click();
  await previewReady(page);
  await expect(previewPosition(page)).toHaveText("Slide 1 of 2");
  const live = page.getByRole("region", { name: "LIVE projector control" });
  await expect(live.locator(".slide-lines")).toHaveText("");
  await live
    .getByRole("button", { name: "Slide berikutnya LIVE", exact: true })
    .click();
  await expect(live.locator(".slide-lines")).toHaveText(
    "Synthetic pre chorus.",
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Edit Delivered", exact: true })
    .click();
  await expect(page.getByLabel("Jenis bagian 2", { exact: true })).toHaveValue(
    "Pre Chorus",
  );
  await expect(
    page.getByLabel("Jenis bagian 1", { exact: true }),
  ).toBeDisabled();
});

test("Live Output takes the Preview column's place and its video plays along with the projector", async ({
  page,
}) => {
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page
    .getByLabel("File media", { exact: true })
    .setInputFiles(await videoFile(page));
  await page
    .getByRole("button", { name: "Pilih media synthetic.webm", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Preview media", exact: true })
    .click();
  await previewReady(page);
  const pending = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Reconnect", exact: true }).click();
  const projector = await pending;
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  const live = page.getByRole("region", { name: "LIVE projector control" });
  await expect(live.getByRole("button", { name: "Play LIVE" })).toBeVisible();
  // A 16:9 monitor that keeps its size while the video plays.
  const box = async () => {
    const b = (await live.locator(".presentation-canvas").boundingBox())!;
    return [Math.round(b.y), Math.round(b.width), Math.round(b.height)];
  };
  const before = await box();
  expect(before[1] / before[2]).toBeCloseTo(16 / 9, 1);
  const monitor = live.locator("video");
  await page.getByRole("button", { name: "Play LIVE", exact: true }).click();
  await expect
    .poll(() =>
      projector
        .getByLabel("Video LIVE", { exact: true })
        .evaluate((v: HTMLVideoElement) => v.paused),
    )
    .toBe(false);
  await expect
    .poll(() => monitor.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(false);
  expect(await monitor.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await expect(live.locator(".output-status")).toContainText("Playing");
  await page.getByRole("button", { name: "Pause LIVE", exact: true }).click();
  await expect
    .poll(() => monitor.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(true);
  expect(await box()).toEqual(before);
});

test("lyrics keep the Pengaturan font and size on any theme, and the background fills the 16:9 output", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  const font = page.getByLabel("Font", { exact: true });
  await expect(font.locator("option")).toHaveText([
    "Montserrat",
    "Poppins",
    "Bebas Neue",
    "Georgia",
    "Times New Roman",
  ]);
  await font.selectOption("Poppins");
  // 50 % of the 160 px maximum.
  await page
    .getByRole("slider", { name: "Ukuran teks", exact: true })
    .fill("50");
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await song(page, "Ladang", ["Synthetic harvest line."]);
  await songRow(page, "Ladang")
    .getByRole("button", { name: /^Ladang/ })
    .click();
  await previewReady(page);
  await createTheme(
    page,
    "Latar ladang",
    "image",
    await imageFile(page, "ladang.png", "#c2410c"),
  );
  await page.getByRole("button", { name: APPLY_THEME, exact: true }).click();
  for (const region of ["LIVE projector control"]) {
    const lines = page
      .getByRole("region", { name: region })
      .locator(".themed-lines");
    await expect(lines).toHaveText("Synthetic harvest line.");
    await expect(lines).toHaveCSS("font-size", "80px");
    await expect(lines).toHaveCSS("font-family", /Poppins/);
    await expect(
      page
        .getByRole("region", { name: region })
        .locator(".theme-background img"),
    ).toHaveCSS("object-fit", "cover");
  }
  // The theme editor no longer sets lyric font/size or background fit.
  await page
    .getByLabel("File media tema", { exact: true })
    .setInputFiles(await imageFile(page, "ladang.png", "#c2410c"));
  const editor = page.getByRole("region", { name: "Editor tema" });
  await expect(editor).toBeVisible();
  for (const gone of [
    "Font tema",
    "Ukuran tema",
    "Ukuran minimum",
    "Text fitting",
    "Background fit",
    "Fokus x",
    "Margin top",
  ])
    await expect(editor.getByLabel(gone, { exact: true })).toHaveCount(0);
  await expect(editor).toContainText("Pengaturan › Tipografi lirik");
});

test("Media videos play with sound; if Chrome blocks sound, the projector plays and turns it on after one click", async ({
  page,
  context,
}) => {
  // The projector window refuses sound until it is clicked once, like Chrome
  // does for a window that has not been clicked yet.
  await context.addInitScript(() => {
    // Only the projector window (opened by the operator window).
    if (!window.opener) return;
    let clicked = false;
    window.addEventListener("pointerdown", () => (clicked = true), true);
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!clicked && !this.muted)
        return Promise.reject(
          new DOMException("no gesture", "NotAllowedError"),
        );
      return play.call(this);
    };
  });
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await expect(page.getByText("Mulai video tanpa suara")).toHaveCount(0);
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await page.getByRole("tab", { name: "Media", exact: true }).click();
  await page
    .getByLabel("File media", { exact: true })
    .setInputFiles(await videoFile(page));
  await page
    .getByRole("button", { name: "Pilih media synthetic.webm", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Preview media", exact: true })
    .click();
  await previewReady(page);
  const pending = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Reconnect", exact: true }).click();
  const projector = await pending;
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const live = page.getByRole("region", { name: "LIVE projector control" });
  // Media video: sound on by default.
  await expect(live.getByLabel("Mute LIVE", { exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "Play LIVE", exact: true }).click();
  const video = projector.getByLabel("Video LIVE", { exact: true });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted)).toBe(true);
  await expect(live.locator(".output-status")).toContainText(
    "Suara menunggu satu klik di jendela proyektor",
  );
  await projector.getByTestId("slide-canvas").click();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.muted))
    .toBe(false);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused))
    .toBe(true);
  await expect(live.locator(".output-status")).not.toContainText(
    "menunggu satu klik",
  );
});

test("the language switch shows the operator screens in English or Indonesian, kept per laptop; lyrics stay as typed", async ({
  page,
}) => {
  const toggle = page.getByTestId("language-toggle");
  await expect(toggle).toHaveText("ID");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveText("EN");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("link", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Jadwal ibadah" }),
  ).toContainText("Service Schedule");
  // A song made in English: labels and messages in English, lyrics as typed.
  await page.getByRole("button", { name: "Add song", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await editor.getByLabel("Song title", { exact: true }).fill("Kudus");
  await expect(editor.getByRole("status")).toHaveText(
    "Draft saved. Fill in lyrics in at least one part to save the song.",
  );
  await dropBlankSlide(editor);
  await editor
    .getByLabel("Lirik bagian 2", { exact: true })
    .fill("Kudus kudus kudus");
  await expect(editor.getByRole("status")).toHaveText("Saved locally");
  await editor.getByRole("button", { name: "Save now", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".songs-count")).toHaveText("1 song");
  await page
    .getByTestId("song-row")
    .getByRole("button", { name: /^Kudus/ })
    .click();
  const live = page.getByRole("region", { name: "LIVE projector control" });
  await expect(live.locator(".slide-lines")).toHaveText("Kudus kudus kudus");
  await expect(live.getByTestId("staged-badge")).toHaveText(
    "Not live yet · click Go Live",
  );
  // Kept on this laptop after a reload.
  await page.reload();
  await expect(toggle).toHaveText("EN");
  await expect(
    page.getByRole("button", { name: "Add song", exact: true }),
  ).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveText("ID");
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeVisible();
});

test("after SAGI reloads, Go Live still reaches the projector window that is open", async ({
  page,
  context,
}) => {
  await song(page, "Lagu pertama", ["Baris lagu pertama."]);
  await song(page, "Lagu kedua", ["Baris lagu kedua."]);
  await preview(page, "Lagu pertama");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const projector = await popup;
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Baris lagu pertama.",
  );
  await expect(page.getByText(/Checkpoint tersimpan/)).toBeVisible();
  const projectorUrl = projector.url();
  // A marker that would vanish if the projector window reloaded.
  await projector.evaluate(() => {
    (window as unknown as { sameDocument: boolean }).sameDocument = true;
  });
  // The operator page reloads (refresh or update); the projector stays open.
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Pemulihan presentasi" }),
  ).toBeVisible();
  await preview(page, "Lagu kedua");
  const goLive = page.getByRole("button", { name: "Go Live", exact: true });
  await expect(goLive).toBeEnabled();
  let opened = false;
  page.on("popup", () => (opened = true));
  page.once("dialog", (d) => void d.accept());
  await goLive.click();
  // Same window, re-paired in place (no reload, so fullscreen would stay).
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Baris lagu kedua.",
  );
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  await expect(
    page.getByRole("region", { name: "Pemulihan presentasi" }),
  ).toHaveCount(0);
  expect(opened).toBe(false);
  expect(context.pages()).toHaveLength(2);
  expect(projector.url()).not.toBe(projectorUrl);
  expect(
    await projector.evaluate(
      () => (window as unknown as { sameDocument?: boolean }).sameDocument,
    ),
  ).toBe(true);
});

test("after SAGI updates itself, Go Live loads the open projector window again so it runs the new copy", async ({
  page,
  context,
}) => {
  await song(page, "Lagu pertama", ["Baris lagu pertama."]);
  await song(page, "Lagu kedua", ["Baris lagu kedua."]);
  await preview(page, "Lagu pertama");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const projector = await popup;
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Baris lagu pertama.",
  );
  expect(new URL(projector.url()).searchParams.get("build")).toBeTruthy();
  // Pretend the projector window still runs the copy from before an update.
  await projector.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set("build", "old-copy");
    history.replaceState(history.state, "", url.href);
    (window as unknown as { oldCopy: boolean }).oldCopy = true;
  });
  // The operator page reloads with the new copy; the projector stays open.
  await page.reload();
  await preview(page, "Lagu kedua");
  const goLive = page.getByRole("button", { name: "Go Live", exact: true });
  await expect(goLive).toBeEnabled();
  let opened = false;
  page.on("popup", () => (opened = true));
  page.once("dialog", (d) => void d.accept());
  await goLive.click();
  // Same window, loaded again with the operator's copy, showing the slide.
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Baris lagu kedua.",
  );
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron");
  expect(opened).toBe(false);
  expect(context.pages()).toHaveLength(2);
  expect(new URL(projector.url()).searchParams.get("build")).not.toBe(
    "old-copy",
  );
  expect(
    await projector.evaluate(
      () => (window as unknown as { oldCopy?: boolean }).oldCopy,
    ),
  ).toBeUndefined();
});

/** Pretend a laptop plus an HDMI projector in "Extend desktop" mode. */
async function twoScreens(page: Page, permission: "granted" | "prompt") {
  await page.addInitScript((permission) => {
    const screens = [
      {
        label: "Built-in Retina Display",
        availLeft: 0,
        availTop: 0,
        availWidth: 1440,
        availHeight: 900,
        isPrimary: true,
        isInternal: true,
      },
      {
        label: "HDMI Proyektor",
        availLeft: 1440,
        availTop: 0,
        availWidth: 1920,
        availHeight: 1080,
        isPrimary: false,
        isInternal: false,
      },
    ];
    const w = window as unknown as {
      getScreenDetails: () => Promise<unknown>;
      opened: string[];
    };
    w.getScreenDetails = async () =>
      Object.assign(new EventTarget(), { screens });
    const query = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = ((d: PermissionDescriptor) =>
      (d.name as string) === "window-management"
        ? Promise.resolve({ state: permission })
        : query(d)) as typeof navigator.permissions.query;
    Object.defineProperty(screen, "isExtended", { get: () => true });
    w.opened = [];
    const open = window.open.bind(window);
    window.open = (url, name, features) => {
      w.opened.push(String(features));
      return open(url, name, features);
    };
  }, permission);
}

test("with Extend desktop, Go Live opens the projector window on the projector screen", async ({
  page,
}) => {
  await twoScreens(page, "granted");
  await page.reload();
  // Allowed before: the projector screen is picked without clicking Layar.
  const target = page.getByLabel("Layar tujuan", { exact: true });
  await expect(target.locator("option:checked")).toHaveText("HDMI Proyektor");
  await song(page, "Layar lagu", ["Baris di proyektor."]);
  await preview(page, "Layar lagu");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const projector = await popup;
  await expect(projector.locator(".slide-lines")).toHaveText(
    "Baris di proyektor.",
  );
  expect(
    await page.evaluate(
      () => (window as unknown as { opened: string[] }).opened,
    ),
  ).toEqual(["popup,width=1920,height=1080,left=1440,top=0"]);
  // The operator's own choice is remembered across reloads.
  await target.selectOption({ label: "Built-in Retina Display" });
  await page.reload();
  await expect(
    page.getByLabel("Layar tujuan", { exact: true }).locator("option:checked"),
  ).toHaveText("Built-in Retina Display");
});

test("with two screens but no screen permission yet, Go Live explains how to reach the projector", async ({
  page,
}) => {
  await twoScreens(page, "prompt");
  await page.reload();
  await expect(page.getByLabel("Layar tujuan", { exact: true })).toHaveCount(0);
  await song(page, "Laptop lagu", ["Baris di laptop."]);
  await preview(page, "Laptop lagu");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await popup;
  await expect(page.getByRole("alert")).toContainText(
    "Jendela proyektor terbuka di layar laptop",
  );
  // Clicking Layar (granting the permission) picks the projector screen.
  await page.getByRole("button", { name: "Pilih layar", exact: true }).click();
  await expect(
    page.getByLabel("Layar tujuan", { exact: true }).locator("option:checked"),
  ).toHaveText("HDMI Proyektor");
});

test("Pengaturan has a menu on the left, the version under it, and each part's cards side by side; the page fits the laptop screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/#/settings");
  const menu = page.getByRole("tablist", { name: "Bagian pengaturan" }),
    tabs = menu.getByRole("tab");
  await expect(tabs).toHaveText([
    "Tampilan lirik",
    "Video & audio",
    "Layar & tema",
    "Cadangan & data",
    "Shortcut",
  ]);
  // Tampilan lirik first: typography and the sample side by side.
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  const typo = page.getByText("Tipografi lirik", { exact: true }),
    sample = page.getByText("Contoh tampilan lirik", { exact: true });
  await expect(typo).toBeVisible();
  await expect(sample).toBeVisible();
  const a = (await typo.boundingBox())!,
    b = (await sample.boundingBox())!;
  expect(Math.abs(a.y - b.y)).toBeLessThan(4);
  expect(b.x).toBeGreaterThan(a.x + 300);
  // The version sits under the menu and is always in sight.
  const version = page.getByTestId("build-label"),
    nav = (await page
      .getByRole("navigation", { name: "Menu pengaturan" })
      .boundingBox())!;
  await expect(version).toBeVisible();
  const v = (await version.boundingBox())!;
  expect(v.x).toBeLessThan(nav.x + nav.width);
  expect(v.y).toBeGreaterThan((await tabs.last().boundingBox())!.y);
  // Another part: only its cards show.
  await menu.getByRole("tab", { name: "Cadangan & data", exact: true }).click();
  await expect(page.getByText("Cadangan lagu", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Backup & Recovery", { exact: true }),
  ).toBeVisible();
  await expect(typo).toBeHidden();
  await expect(version).toBeVisible();
  // Arrow keys move through the menu.
  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("tab", { name: "Shortcut", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByText("Shortcut presentasi", { exact: true }),
  ).toBeVisible();
  // The chosen part is remembered after a reload.
  await page.reload();
  await expect(
    menu.getByRole("tab", { name: "Shortcut", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  // On a laptop the page itself does not scroll.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= window.innerHeight + 1,
    ),
  ).toBe(true);
});
