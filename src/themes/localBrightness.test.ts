import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  loadLocalBrightness,
  setLocalBrightness,
  withLocalAppearance,
  withLocalBrightness,
} from "./localBrightness";
import { signature } from "./builtins";
import { advancedDefaults, defaultType, type ThemeSnapshot } from "./models";
import type { AppearanceContext } from "../presentation/appearance";
import type { AssetRef } from "../media/models";

const KEY = "sagi.backgroundBrightness";
const ref = (id: string): AssetRef => ({
  id,
  digest: "a".repeat(64),
  mime: "image/png",
  size: 10,
  width: 1920,
  height: 1080,
  kind: "image",
});
async function picture(id: string, dim = 0.35): Promise<ThemeSnapshot> {
  const spec: ThemeSnapshot["spec"] = {
    background: {
      kind: "image",
      asset: ref(`asset:${id}`),
      poster: ref(`poster:${id}`),
      libraryId: `lib:${id}`,
      fit: "cover",
      x: 50,
      y: 50,
      dim,
      fallback: "#000000",
    },
    type: structuredClone(defaultType),
  };
  return { id, revision: 1, name: id, spec, signature: await signature(spec) };
}
async function solid(id: string): Promise<ThemeSnapshot> {
  const spec = {
    background: { kind: "solid", color: "#101010" },
    type: structuredClone(defaultType),
  } as ThemeSnapshot["spec"];
  return { id, revision: 1, name: id, spec, signature: await signature(spec) };
}
const dimOf = (t: ThemeSnapshot | undefined) =>
  t?.spec.background.kind === "image" ? t.spec.background.dim : undefined;

beforeEach(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
});
afterEach(() => {
  delete (globalThis as { localStorage?: Storage }).localStorage;
});

describe("Terang kept per laptop", () => {
  it("remembers a brightness per theme in this browser and forgets it", () => {
    expect(loadLocalBrightness()).toEqual({});
    setLocalBrightness("theme:a", -0.5);
    setLocalBrightness("theme:b", 0.5);
    expect(loadLocalBrightness()).toEqual({ "theme:a": -0.5, "theme:b": 0.5 });
    setLocalBrightness("theme:a", undefined);
    expect(loadLocalBrightness()).toEqual({ "theme:b": 0.5 });
    setLocalBrightness("theme:b", undefined);
    expect(localStorage.getItem(KEY)).toBeNull();
  });
  it("ignores out-of-range values and damaged storage", () => {
    setLocalBrightness("theme:a", -3);
    setLocalBrightness("theme:b", 0.9);
    expect(loadLocalBrightness()).toEqual({});
    localStorage.setItem(KEY, "{not json");
    expect(loadLocalBrightness()).toEqual({});
    localStorage.setItem(
      KEY,
      JSON.stringify({ "theme:a": -0.5, "theme:b": "x", "theme:c": 2 }),
    );
    expect(loadLocalBrightness()).toEqual({ "theme:a": -0.5 });
    localStorage.setItem(KEY, JSON.stringify([1, 2]));
    expect(loadLocalBrightness()).toEqual({});
  });
  it("works without localStorage (nothing kept, nothing thrown)", () => {
    delete (globalThis as { localStorage?: Storage }).localStorage;
    expect(() => setLocalBrightness("theme:a", -0.5)).not.toThrow();
    expect(loadLocalBrightness()).toEqual({});
  });
  it("puts this laptop's brightness on a picture theme, signed for it", async () => {
    const theme = await picture("theme:a");
    const bright = await withLocalBrightness(theme, { "theme:a": -0.5 });
    expect(dimOf(bright)).toBe(-0.5);
    expect(bright.signature).toBe(await signature(bright.spec));
    expect(bright.signature).not.toBe(theme.signature);
    // The theme itself (what syncs) is not changed.
    expect(dimOf(theme)).toBe(0.35);
    // No value for this theme, or the same value: the theme as it is.
    expect(await withLocalBrightness(theme, { "theme:b": -0.5 })).toBe(theme);
    expect(await withLocalBrightness(theme, { "theme:a": 0.35 })).toBe(theme);
  });
  it("leaves solid and gradient backgrounds alone", async () => {
    const theme = await solid("theme:s");
    expect(await withLocalBrightness(theme, { "theme:s": -0.5 })).toBe(theme);
  });
  it("applies to song themes, the default theme and Latar ayat", async () => {
    const appearance: AppearanceContext = {
      settings: structuredClone(advancedDefaults),
      defaultTheme: await picture("theme:default"),
      byItem: {
        one: await picture("theme:song"),
        two: await picture("theme:other"),
      },
      scripture: await picture("theme:scripture"),
    };
    setLocalBrightness("theme:default", 0);
    setLocalBrightness("theme:song", -0.5);
    setLocalBrightness("theme:scripture", 0.6);
    const out = await withLocalAppearance(appearance);
    expect(dimOf(out.defaultTheme)).toBe(0);
    expect(dimOf(out.byItem.one)).toBe(-0.5);
    expect(dimOf(out.byItem.two)).toBe(0.35);
    expect(dimOf(out.scripture)).toBe(0.6);
    // Nothing stored: the very same context.
    expect(await withLocalAppearance(appearance, {})).toBe(appearance);
  });
});
