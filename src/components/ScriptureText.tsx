import type { CSSProperties } from "react";
import type { ScriptureCaption } from "../presentation/models";
/** Slide body: plain text, or two columns for two-language Scripture. */
export function SlideText({
  text,
  parallel,
}: {
  text: string;
  parallel?: string;
}) {
  if (parallel === undefined) return <>{text}</>;
  return (
    <>
      <div className="slide-column" data-column="left">
        {text}
      </div>
      <div className="slide-column" data-column="right">
        {parallel}
      </div>
    </>
  );
}
/**
 * The reference line ("Amsal 3:3–6"); two-language slides show the
 * reference in each language. The edition (e.g. "AYT · 2024") and the
 * licence line are kept in the deck but not drawn.
 */
export function CaptionText({
  caption,
  referenceStyle,
}: {
  caption: ScriptureCaption;
  referenceStyle?: CSSProperties;
}) {
  const part = caption.total > 1 ? ` · ${caption.part}/${caption.total}` : "",
    other = caption.parallel;
  return (
    <>
      <div
        className={`scripture-reference${other ? " scripture-columns" : ""}`}
        style={referenceStyle}
      >
        {other ? (
          <>
            <span>
              {caption.reference}
              {part}
            </span>
            <span>
              {other.reference}
              {part}
            </span>
          </>
        ) : (
          <>
            {caption.reference}
            {part}
          </>
        )}
      </div>
    </>
  );
}
