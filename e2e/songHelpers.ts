import type { Locator } from "@playwright/test";

/**
 * A new song starts with part 1 empty and locked (a blank first slide); the
 * lyrics start at part 2. Tests written for songs without that blank slide
 * take it out of the presentation order first (the part itself stays).
 */
export async function dropBlankSlide(editor: Locator) {
  await editor
    .getByRole("button", { name: "Hapus urutan 1", exact: true })
    .click();
}
