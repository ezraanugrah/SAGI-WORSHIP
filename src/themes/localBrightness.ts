/**
 * "Terang" under Live Output, kept per laptop.
 *
 * Every laptop drives its own projector, and projectors differ in how bright
 * they are, so each operator sets how bright a picture/video background shows
 * on *their* projector. The value is kept in this browser only (like the
 * chosen screen and the language) and never written into the theme: themes
 * sync between laptops, and storing it there made the laptops overwrite each
 * other's brightness.
 *
 * Stored per theme id as the theme's own `dim` value (see
 * backgroundBrightness()); a theme without a value here shows the brightness
 * set in the theme itself.
 */
import type { AppearanceContext } from "../presentation/appearance";
import { signature } from "./builtins";
import { DIM_MAX, DIM_MIN, number, type ThemeSnapshot } from "./models";

const KEY = "sagi.backgroundBrightness";

export type LocalBrightness = Record<string, number>;

function storage() {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** This laptop's brightness per theme id; bad entries are left out. */
export function loadLocalBrightness(): LocalBrightness {
  let raw: unknown;
  try {
    raw = JSON.parse(storage()?.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: LocalBrightness = {};
  for (const [id, dim] of Object.entries(raw))
    if (id && number(dim, DIM_MIN, DIM_MAX)) out[id] = dim;
  return out;
}

/** Remember (or with `undefined`, forget) this laptop's brightness for a theme. */
export function setLocalBrightness(themeId: string, dim: number | undefined) {
  const all = loadLocalBrightness();
  if (dim === undefined) delete all[themeId];
  else if (number(dim, DIM_MIN, DIM_MAX)) all[themeId] = dim;
  else return;
  try {
    const store = storage();
    if (!store) return;
    if (Object.keys(all).length) store.setItem(KEY, JSON.stringify(all));
    else store.removeItem(KEY);
  } catch {
    /* only not remembered */
  }
}

/** The theme with this laptop's brightness on its picture/video background. */
export async function withLocalBrightness(
  theme: ThemeSnapshot,
  local: LocalBrightness,
): Promise<ThemeSnapshot> {
  const bg = theme.spec.background,
    dim = local[theme.id];
  if (
    (bg.kind !== "image" && bg.kind !== "video") ||
    dim === undefined ||
    bg.dim === dim
  )
    return theme;
  const spec = { ...theme.spec, background: { ...bg, dim } };
  return { ...theme, spec, signature: await signature(spec) };
}

/** Every theme a preparation may use, with this laptop's brightness. */
export async function withLocalAppearance(
  appearance: AppearanceContext,
  local: LocalBrightness = loadLocalBrightness(),
): Promise<AppearanceContext> {
  if (!Object.keys(local).length) return appearance;
  const byItem: AppearanceContext["byItem"] = {};
  for (const [key, theme] of Object.entries(appearance.byItem))
    byItem[key] = await withLocalBrightness(theme, local);
  let bySong: AppearanceContext["bySong"];
  if (appearance.bySong) {
    bySong = {};
    for (const [key, theme] of Object.entries(appearance.bySong))
      bySong[key] = await withLocalBrightness(theme, local);
  }
  return {
    ...appearance,
    byItem,
    ...(bySong ? { bySong } : {}),
    defaultTheme:
      appearance.defaultTheme &&
      (await withLocalBrightness(appearance.defaultTheme, local)),
    ...(appearance.scripture
      ? { scripture: await withLocalBrightness(appearance.scripture, local) }
      : {}),
  };
}
