import { describe, expect, it } from "vitest";
import { buildDate, buildLabel, isNewer, isSnapshotHost } from "./appUpdate";

describe("keeping every laptop on the newest SAGI", () => {
  const built = Date.UTC(2026, 10, 29, 3, 21);
  const id = built.toString(36);
  it("reads the build time from the build id", () => {
    expect(buildDate(id)?.getTime()).toBe(built);
    expect(buildDate("dev")).toBeNull();
    expect(buildLabel("dev")).toBe("dev");
    expect(buildLabel(id, "en-GB")).toMatch(/29 Nov/);
  });
  it("only a different server build counts as newer", () => {
    expect(isNewer("other", id)).toBe(true);
    expect(isNewer(id, id)).toBe(false);
    expect(isNewer(null, id)).toBe(false);
    // A development copy never nags.
    expect(isNewer("other", "dev")).toBe(false);
  });
  it("warns only on old Vercel snapshot addresses", () => {
    expect(isSnapshotHost("sagi-worship.vercel.app")).toBe(false);
    expect(
      isSnapshotHost("sagi-worship-7ykc8zvvj-anugrahniezra.vercel.app"),
    ).toBe(true);
    expect(isSnapshotHost("localhost")).toBe(false);
    expect(isSnapshotHost("127.0.0.1")).toBe(false);
  });
});
