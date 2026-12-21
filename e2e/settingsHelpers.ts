import { expect, type Page } from "@playwright/test";

/** The parts of the Pengaturan menu (left side). */
export type SettingsPart =
  | "Tampilan lirik"
  | "Video & audio"
  | "Layar & tema"
  | "Cadangan & data"
  | "Shortcut";
/** Opens Pengaturan and the part of its menu that holds the needed cards. */
export async function openSettings(page: Page, part: SettingsPart) {
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  const tab = page
    .getByRole("tablist", { name: "Bagian pengaturan" })
    .getByRole("tab", { name: part, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute("aria-selected", "true");
}
