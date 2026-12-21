import { test, expect, type Page } from "@playwright/test";
import { dropBlankSlide } from "./songHelpers";
import { previewReady } from "./previewHelpers";

// A projector window that never answers (seen on another laptop: "Menunggu
// render", "Tidak merespons", "Handshake belum berhasil") must not leave Go
// Live stuck: SAGI loads that window again by itself, and Reconnect does too.
const title = "Handshake composition";
const verse = "Original verse written for the handshake test.";

async function song(page: Page) {
  await page.getByRole("tab", { name: /Songs/ }).click();
  await page.getByRole("button", { name: "Tambah lagu", exact: true }).click();
  const editor = page.getByRole("region", { name: "Editor lagu" });
  await editor.getByLabel("Judul lagu", { exact: true }).fill(title);
  await dropBlankSlide(editor);
  await editor.getByLabel("Lirik bagian 2", { exact: true }).fill(verse);
  await expect(editor.getByRole("status")).toHaveText("Tersimpan lokal");
  await editor
    .getByRole("button", { name: "Simpan sekarang", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  await page
    .getByTestId("song-row")
    .filter({
      has: page.getByRole("button", { name: `Edit ${title}`, exact: true }),
    })
    .getByRole("button", { name: new RegExp(`^${title}`) })
    .click();
  await previewReady(page);
}

/**
 * Projector windows stay silent (nothing they send reaches the operator)
 * until `loads` of them have been silent; later loads behave normally.
 */
async function silentProjector(page: Page, loads: number) {
  await page.context().addInitScript((silentLoads: number) => {
    // Decided when sending: a popup's first document may run this script
    // before its projector address is in place.
    const silent = () => {
      if (!location.hash.startsWith("#/projector")) return false;
      const seen = JSON.parse(
        localStorage.getItem("silent-projector") ?? "[]",
      ) as string[];
      if (!seen.includes(location.search)) {
        seen.push(location.search);
        localStorage.setItem("silent-projector", JSON.stringify(seen));
      }
      return seen.indexOf(location.search) < silentLoads;
    };
    const post = BroadcastChannel.prototype.postMessage;
    BroadcastChannel.prototype.postMessage = function (data: unknown) {
      if (!silent()) post.call(this, data);
    };
    const opener = window.opener as Window | null;
    Object.defineProperty(window, "opener", {
      configurable: true,
      get: () => (silent() ? null : opener),
    });
  }, loads);
}

test("a projector window that never answers is loaded again by itself and Go Live gets through", async ({
  page,
}) => {
  await page.goto("/");
  await silentProjector(page, 1);
  await song(page);
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const output = await popup;
  await expect(page.getByTestId("connection-status")).toHaveText("Membuka");
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron", {
    timeout: 25000,
  });
  await expect(output.locator(".slide-lines")).toHaveText(verse);
  // No stale "handshake failed" message once the window answered.
  await expect(page.getByText(/Handshake belum berhasil/)).toHaveCount(0);
});

test("after the automatic reloads, Reconnect loads the silent projector window again", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  await silentProjector(page, 3);
  await song(page);
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  const output = await popup;
  await expect(page.getByTestId("connection-status")).toHaveText(
    "Tidak merespons",
    { timeout: 45000 },
  );
  await expect(page.getByText(/Handshake belum berhasil/)).toBeVisible();
  // The message says what SAGI found in the projector window.
  await expect(
    page.getByText(/Diagnosis: versi \w+, terkirim \d+, diterima 0/),
  ).toBeVisible();
  // The projector window says it is SAGI's screen, still waiting.
  await expect(output.getByText(/menunggu jendela utama SAGI/)).toBeVisible();
  await page.getByRole("button", { name: "Reconnect", exact: true }).click();
  await expect(page.getByTestId("connection-status")).toHaveText("Tersinkron", {
    timeout: 15000,
  });
  await expect(output.locator(".slide-lines")).toHaveText(verse);
  await expect(page.getByText(/Handshake belum berhasil/)).toHaveCount(0);
});

test("when the projector window never answered, a waiting new version installs itself", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  await silentProjector(page, 3);
  await song(page);
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Go Live", exact: true }).click();
  await popup;
  await expect(page.getByTestId("connection-status")).toHaveText(
    "Tidak merespons",
    { timeout: 45000 },
  );
  await page.evaluate(() => {
    const w = window as unknown as { __applied?: number };
    w.__applied = 0;
    window.dispatchEvent(
      new CustomEvent("sagi-update-ready", {
        detail: async () => {
          w.__applied = (w.__applied ?? 0) + 1;
        },
      }),
    );
  });
  await expect(page.locator(".update-banner")).toContainText(
    "Dipasang otomatis dalam",
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as { __applied?: number }).__applied ?? 0,
        ),
      { timeout: 20000 },
    )
    .toBe(1);
});
