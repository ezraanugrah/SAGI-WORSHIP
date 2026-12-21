import { test, expect, type Page } from "@playwright/test";
import { dropBlankSlide } from "./songHelpers";
import { previewReady } from "./previewHelpers";
import { dragToWeek } from "./dragHelpers";
import { imageFile } from "./mediaFixtures";
import { APPLY_THEME } from "./themeHelpers";

// Every song can have its own background (Latar):
// A. the latar box of a song in Jadwal Ibadah opens a menu;
// B. a theme card dragged from the Themes tab onto a song;
// C. "Latar lagu" in the song editor, used wherever the song is shown.
// Order: the Jadwal item's background, the song's, then the main one.

async function addSong(page: Page, title: string, lyrics: string) {
  await page.getByRole("tab", { name: /Songs/ }).click();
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
  await dragToWeek(page.getByTestId("song-row").filter({ hasText: title }));
}
/** A plain-colour background, made through Impor media like the others. */
async function colourTheme(page: Page, name: string, colour: string) {
  await page.getByRole("tab", { name: /Themes/ }).click();
  await page
    .getByLabel("File media tema", { exact: true })
    .setInputFiles(await imageFile(page));
  const editor = page.getByRole("region", { name: "Editor tema" });
  await editor.getByLabel("Nama tema", { exact: true }).fill(name);
  await editor
    .getByLabel("Jenis background", { exact: true })
    .selectOption("solid");
  await editor.getByLabel("Warna background", { exact: true }).fill(colour);
  await editor
    .getByRole("button", { name: "Simpan tema", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
}
const latarBox = (page: Page, n: number) =>
  page.getByRole("button", { name: new RegExp(`^Latar item ${n}:`) });
const row = (page: Page, n: number) =>
  page.getByTestId("schedule-item").nth(n - 1);
const panelBackground = (page: Page) =>
  page
    .getByRole("region", { name: "LIVE projector control" })
    .locator(".theme-background");

test("each song in Jadwal Ibadah can have its own background, chosen from its latar box, by dragging, or in the song editor", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
  await addSong(page, "Lagu Merah", "Baris lagu merah");
  await addSong(page, "Lagu Hijau", "Baris lagu hijau");
  await colourTheme(page, "Merah", "#aa2200");
  await colourTheme(page, "Hijau", "#118833");
  await colourTheme(page, "Biru", "#2244aa");

  // A. The latar box of song 1 opens a menu of backgrounds.
  await expect(latarBox(page, 1)).toHaveAccessibleName(
    "Latar item 1: tanpa latar",
  );
  await latarBox(page, 1).click();
  const menu = page.getByRole("menu");
  await expect(menu).toHaveAccessibleName("Latar untuk Lagu Merah");
  await expect(
    menu.getByRole("menuitemradio", { name: /^Otomatis/ }),
  ).toHaveAttribute("aria-checked", "true");
  // Keyboard: arrows move, Escape closes and returns to the box.
  await page.keyboard.press("ArrowDown");
  await expect(
    menu.getByRole("menuitemradio", { name: "Default Black", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(latarBox(page, 1)).toBeFocused();
  await latarBox(page, 1).click();
  await menu.getByRole("menuitemradio", { name: "Merah", exact: true }).click();
  await expect(menu).toHaveCount(0);
  await expect(latarBox(page, 1)).toHaveAccessibleName("Latar item 1: Merah");
  await expect(row(page, 1)).toContainText("· Merah");

  // B. A theme card dragged from the Themes tab onto song 2.
  await page.getByRole("tab", { name: /Themes/ }).click();
  const card = page
    .getByRole("list", { name: "Daftar tema" })
    .getByRole("listitem")
    .filter({
      has: page.getByRole("button", { name: "Pilih tema Hijau", exact: true }),
    });
  await expect(card).toHaveAttribute("draggable", "true");
  const data = await page.evaluateHandle(() => new DataTransfer());
  await card.dispatchEvent("dragstart", { dataTransfer: data });
  await row(page, 2).dispatchEvent("dragover", { dataTransfer: data });
  await expect(row(page, 2)).toHaveAttribute("data-theme-drop", "true");
  await row(page, 2).dispatchEvent("drop", { dataTransfer: data });
  await card.dispatchEvent("dragend", { dataTransfer: data });
  await data.dispose();
  await expect(latarBox(page, 2)).toHaveAccessibleName("Latar item 2: Hijau");
  // Dropping a background never adds an item.
  await expect(page.getByTestId("schedule-item")).toHaveCount(2);

  // Each song shows its own background; the next one switches by itself.
  await row(page, 1).locator(".item-inspect").click();
  await previewReady(page);
  await expect(panelBackground(page)).toHaveCSS(
    "background-color",
    "rgb(170, 34, 0)",
  );
  await row(page, 2).locator(".item-inspect").click();
  await expect(panelBackground(page)).toHaveCSS(
    "background-color",
    "rgb(17, 136, 51)",
  );
  // Changing the background of the song on the panel shows at once.
  await latarBox(page, 2).click();
  await menu.getByRole("menuitemradio", { name: "Biru", exact: true }).click();
  await expect(panelBackground(page)).toHaveCSS(
    "background-color",
    "rgb(34, 68, 170)",
  );

  // C. Latar lagu in the song editor: used when the Jadwal item says
  // Otomatis.
  await page.getByRole("tab", { name: /Songs/ }).click();
  await page
    .getByRole("button", { name: "Edit Lagu Merah", exact: true })
    .click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await editor.getByLabel("Latar lagu", { exact: true }).selectOption({
    label: "Hijau",
  });
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Tutup editor", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  // Song 1 still has Merah chosen in the Jadwal: that comes first.
  await expect(latarBox(page, 1)).toHaveAccessibleName("Latar item 1: Merah");
  await latarBox(page, 1).click();
  await menu
    .getByRole("menuitemradio", { name: "Otomatis Latar lagu: Hijau" })
    .click();
  await expect(latarBox(page, 1)).toHaveAccessibleName("Latar item 1: Hijau");
  await expect(row(page, 1)).toContainText("· Hijau");

  // Saved: after a reload every choice is still there.
  await page.reload();
  await expect(latarBox(page, 1)).toHaveAccessibleName("Latar item 1: Hijau");
  await expect(latarBox(page, 2)).toHaveAccessibleName("Latar item 2: Biru");
  await row(page, 1).locator(".item-inspect").click();
  await previewReady(page);
  await expect(panelBackground(page)).toHaveCSS(
    "background-color",
    "rgb(17, 136, 51)",
  );

  // Terapkan in the Themes tab sets the main background; a song with its
  // own keeps it.
  await page.getByRole("tab", { name: /Themes/ }).click();
  await page
    .getByRole("button", { name: "Pilih tema Merah", exact: true })
    .click();
  await page.getByRole("button", { name: APPLY_THEME, exact: true }).click();
  await expect(
    page.getByText(/Lagu ini tetap memakai latarnya sendiri/),
  ).toBeVisible();
  await expect(panelBackground(page)).toHaveCSS(
    "background-color",
    "rgb(17, 136, 51)",
  );
});
