import { test, expect } from "@playwright/test";

// A laptop whose offline copy missed a new SAGI still finds it through the
// server's /version.json, and "Muat versi baru" always loads it.
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Tambah lagu", exact: true }),
  ).toBeEnabled();
});

test("shows this laptop's version and confirms when it is the newest", async ({
  page,
}) => {
  // Not under the logo any more: in Pengaturan › Versi SAGI.
  await expect(page.locator(".brand").getByText(/v0\.7\.1/)).toHaveCount(0);
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await expect(page.getByTestId("build-label")).toContainText(/v0\.7\.1 · \d/);
  await page
    .getByRole("button", { name: "Periksa pembaruan", exact: true })
    .click();
  await expect(page.getByTestId("version-status")).toHaveText(
    "Laptop ini sudah memakai versi terbaru.",
  );
  await expect(page.getByText("Versi baru SAGI tersedia.")).toHaveCount(0);
  await expect(page.getByTestId("snapshot-host")).toHaveCount(0);
});

test("a newer build on the server shows the update banner and Muat versi baru reloads", async ({
  page,
}) => {
  await page.route("**/version.json*", (route) =>
    route.fulfill({ json: { build: "zzzzzzzz" } }),
  );
  await page.getByRole("link", { name: "Pengaturan", exact: true }).click();
  await page
    .getByRole("button", { name: "Periksa pembaruan", exact: true })
    .click();
  await expect(page.getByTestId("version-status")).toContainText(
    "Versi baru ditemukan",
  );
  const banner = page.locator(".update-banner");
  await expect(banner).toContainText("Versi baru SAGI tersedia.");
  // Nothing is LIVE: it would install itself; stop that and click instead.
  await banner.getByRole("button", { name: "Nanti", exact: true }).click();
  await page.evaluate(() => {
    (window as unknown as { beforeUpdate: boolean }).beforeUpdate = true;
  });
  await banner
    .getByRole("button", { name: "Muat versi baru", exact: true })
    .click();
  // The offline copy has nothing newer here, so SAGI removes it and reloads
  // from the server (saved data stays).
  await page.waitForFunction(
    () => !(window as unknown as { beforeUpdate?: boolean }).beforeUpdate,
    null,
    { timeout: 15000 },
  );
  // Back on the same page (Pengaturan) after the reload.
  await expect(page.getByTestId("build-label")).toBeVisible();
  // Checked again on its own after loading.
  await expect(page.locator(".update-banner")).toContainText(
    "Versi baru SAGI tersedia.",
    { timeout: 15000 },
  );
});
