import { test, expect, type Page } from "@playwright/test";
import { dragToWeek, openWeek } from "./dragHelpers";

// A song added to Musik is never lost: whether it is saved with Simpan
// sekarang or the editor is closed straight after typing, after a reload,
// in a new tab once the old one is closed, and whatever happens to it in
// Jadwal Ibadah.
const titles = (page: Page) => page.getByTestId("song-row").locator("strong");
const row = (page: Page, title: string) =>
  page
    .getByTestId("song-row")
    .filter({ has: page.getByRole("button", { name: `Edit ${title}` }) });
async function typeSong(page: Page, title: string, lyric: string) {
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await editor.getByLabel("Judul lagu", { exact: true }).fill(title);
  await editor.getByLabel("Lirik bagian 2", { exact: true }).fill(lyric);
  return editor;
}
async function ready(page: Page) {
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
}

test("a new song in Musik is never lost: saved or closed right after typing, after a reload, in a new tab, and when Jadwal Ibadah changes", async ({
  page,
  context,
}) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/");
  await ready(page);
  await openWeek(page, 1);
  // Saved with Simpan sekarang.
  let editor = await typeSong(page, "Lagu Satu", "Baris lagu satu.");
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  // Closed with X straight after typing, before the autosave pause.
  editor = await typeSong(page, "Lagu Dua", "Baris lagu dua.");
  await editor
    .getByRole("button", { name: "Tutup editor", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await expect(titles(page)).toHaveText(["Lagu Dua", "Lagu Satu"]);
  // After a reload.
  await page.reload();
  await ready(page);
  await expect(titles(page)).toHaveText(["Lagu Dua", "Lagu Satu"]);
  // Into Jadwal Ibadah, one taken out again, then Kosongkan jadwal: Musik
  // keeps both songs.
  await dragToWeek(row(page, "Lagu Satu"));
  await dragToWeek(row(page, "Lagu Dua"));
  await expect(page.getByTestId("schedule-item")).toHaveCount(2);
  await page
    .getByRole("button", { name: "Hapus item 1 dari jadwal", exact: true })
    .click();
  await expect(page.getByTestId("schedule-item")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Kosongkan jadwal", exact: true })
    .click();
  await expect(page.getByTestId("schedule-item")).toHaveCount(0);
  await expect(titles(page)).toHaveText(["Lagu Dua", "Lagu Satu"]);
  // The tab is closed; a new one still has both songs, with their lyrics.
  await page.close();
  const next = await context.newPage();
  await next.goto("/");
  await ready(next);
  await expect(titles(next)).toHaveText(["Lagu Dua", "Lagu Satu"]);
  await next
    .getByRole("button", { name: "Edit Lagu Dua", exact: true })
    .click();
  await expect(
    next
      .getByRole("region", { name: "Editor lagu" })
      .getByLabel("Lirik bagian 2", { exact: true }),
  ).toHaveValue("Baris lagu dua.");
});
