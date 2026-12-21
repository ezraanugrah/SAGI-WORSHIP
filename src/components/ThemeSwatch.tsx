import type { ReactNode } from "react";
import type { ThemeSnapshot } from "../themes/models";
import { cssBackground } from "../themes/builtins";
import { AssetThumbnail } from "./MediaLibrary";

/** Drag data of a background card from the Latar tab (its theme id). */
export const THEME_DRAG_TYPE = "application/x-sagi-theme";

/** Background id from a drag, if it is a Latar card. */
export function draggedTheme(e: React.DragEvent) {
  return Array.from(e.dataTransfer.types).includes(THEME_DRAG_TYPE);
}

/**
 * A small picture of a background (Latar): its colour, or the poster of its
 * image/video. Used on Jadwal Ibadah items, in their latar menu and in the
 * song editor.
 */
export function ThemeSwatch({
  theme,
  className = "",
  children,
}: {
  theme: ThemeSnapshot;
  className?: string;
  children?: ReactNode;
}) {
  const bg = theme.spec.background;
  return (
    <span
      className={`theme-swatch ${className}`.trim()}
      style={{ background: cssBackground(bg) }}
      aria-hidden="true"
    >
      {(bg.kind === "image" || bg.kind === "video") && (
        <AssetThumbnail refValue={bg.poster} />
      )}
      {children}
    </span>
  );
}
