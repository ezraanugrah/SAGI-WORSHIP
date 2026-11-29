import { SAGI_BUILD } from "./presentation/windowManager";

/**
 * Keeping every laptop on the newest SAGI. Each build publishes its id in
 * /version.json (vite.config.ts); a laptop whose copy differs from the server
 * knows a newer version exists, even when its offline copy (service worker)
 * did not notice.
 */
export const CANONICAL_HOST = "sagi-worship.vercel.app";

/** When this copy was built (the build id is the build time in base 36). */
export function buildDate(build = SAGI_BUILD): Date | null {
  const ms = parseInt(build, 36);
  return Number.isFinite(ms) && ms > 1.5e12 ? new Date(ms) : null;
}

/** "29 Nov 10.21" style label for this copy, or "dev". */
export function buildLabel(build = SAGI_BUILD, locale = "id-ID") {
  const date = buildDate(build);
  return date
    ? date.toLocaleString(locale, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "dev";
}

/** The build id the server has now, or null (offline / not reachable). */
export async function serverBuild(): Promise<string | null> {
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const value = (await response.json()) as { build?: unknown };
    return typeof value.build === "string" && value.build ? value.build : null;
  } catch {
    return null;
  }
}

/** True when the server has a different (newer) SAGI than this page. */
export function isNewer(server: string | null, mine = SAGI_BUILD) {
  return !!server && mine !== "dev" && server !== mine;
}

/**
 * Load the newest version: let the offline copy update itself; if it does
 * not take over within a few seconds, remove it (saved data stays) so the
 * reload comes straight from the server.
 */
export async function forceLatest(timeout = 6000) {
  const sw = navigator.serviceWorker;
  const registration = await sw?.getRegistration().catch(() => undefined);
  if (sw && registration) {
    const switched = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeout);
      sw.addEventListener(
        "controllerchange",
        () => {
          clearTimeout(timer);
          resolve(true);
        },
        { once: true },
      );
    });
    await registration.update().catch(() => {});
    registration.waiting?.postMessage({ type: "SKIP_WAITING" });
    if (!(await switched)) await registration.unregister().catch(() => {});
  }
  location.reload();
}

/** Opened from an old fixed copy (a Vercel snapshot) instead of SAGI's
 * address: that copy never updates and keeps its own separate data. */
export function isSnapshotHost(host = location.hostname) {
  return host !== CANONICAL_HOST && host.endsWith(".vercel.app");
}
