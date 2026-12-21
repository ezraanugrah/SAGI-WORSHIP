import { test, expect, type Page } from "@playwright/test";
import { openSettings } from "./settingsHelpers";
import { dropBlankSlide } from "./songHelpers";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BufferNode = (globalThis as any).Buffer;

// Pengaturan › Cadangan lagu: every song in Musik is
// exported to one file and imported on another laptop (another browser
// profile here, so its storage starts empty).
async function addSong(page: Page, title: string, lyrics: string) {
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await dropBlankSlide(editor);
  await editor.getByLabel("Judul lagu", { exact: true }).fill(title);
  await editor.getByLabel("Lirik bagian 2", { exact: true }).fill(lyrics);
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
}
async function songBackup(page: Page) {
  await openSettings(page, "Cadangan & data");
  return page.locator(".song-transfer");
}
const musik = (page: Page) => page.getByTestId("song-row");

test("every song added is in Musik after a reload, and all of them move to a new laptop with Ekspor and Impor lagu", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
  await addSong(page, "Lagu Pindah Satu", "Baris satu\nbaris  dua");
  await addSong(page, "Lagu Pindah Dua", "Hanya satu baris");
  // Saved songs stay in Musik when the app is opened again.
  await page.reload();
  await expect(musik(page)).toHaveCount(2);

  const card = await songBackup(page);
  await expect(card.getByTestId("song-count")).toHaveText(
    "2 lagu di Musik, tersimpan di laptop ini.",
  );
  const pending = page.waitForEvent("download");
  await card
    .getByRole("button", { name: "Ekspor semua lagu", exact: true })
    .click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(
    /^lagu-sagi-\d{4}-\d{2}-\d{2}\.json$/,
  );
  await expect(card.getByTestId("song-transfer-status")).toContainText(
    "2 lagu diekspor",
  );
  const path = await download.path();

  // The new laptop: empty storage.
  const other = await browser.newContext();
  const next = await other.newPage();
  await next.goto("/");
  await expect(
    next.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
  await expect(musik(next)).toHaveCount(0);
  const nextCard = await songBackup(next);
  await nextCard
    .getByLabel("File ekspor lagu", { exact: true })
    .setInputFiles(path);
  await expect(nextCard.getByTestId("song-transfer-status")).toHaveText(
    "Impor selesai: 2 lagu ditambahkan ke Musik.",
  );
  await expect(nextCard.getByTestId("song-count")).toHaveText(
    "2 lagu di Musik, tersimpan di laptop ini.",
  );
  // Importing the same file again doubles nothing.
  await nextCard
    .getByLabel("File ekspor lagu", { exact: true })
    .setInputFiles(path);
  await expect(nextCard.getByTestId("song-transfer-status")).toHaveText(
    "Impor selesai: 0 lagu ditambahkan ke Musik, 2 sudah ada.",
  );
  await next.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(musik(next)).toHaveCount(2);
  await expect(musik(next)).toContainText([
    "Lagu Pindah Dua",
    "Lagu Pindah Satu",
  ]);
  // The lyrics arrive exactly, new lines and spaces included.
  await next
    .getByRole("button", { name: "Edit Lagu Pindah Satu", exact: true })
    .click();
  await expect(
    next
      .getByRole("region", { name: "Editor lagu" })
      .getByLabel("Lirik bagian 2", { exact: true }),
  ).toHaveValue("Baris satu\nbaris  dua");

  // A file that is not a song export is refused with a plain message.
  await next.getByRole("button", { name: "Tutup editor", exact: true }).click();
  const again = await songBackup(next);
  await again.getByLabel("File ekspor lagu", { exact: true }).setInputFiles({
    name: "lain.json",
    mimeType: "application/json",
    buffer: BufferNode.from('{"hello":1}'),
  });
  await expect(again.getByRole("alert")).toHaveText(
    "File ini bukan ekspor lagu SAGI.",
  );
  await other.close();
});
