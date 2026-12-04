import { t } from "../i18n";
import { useLayoutEffect, useRef } from "react";
import { FileText } from "lucide-react";
import { revealInPane } from "./revealInPane";
import type { ScheduleSlide } from "./SchedulePanel";

/**
 * Lirik (middle column, between Jadwal Ibadah and Live Output): the slides
 * of the item on the Live Output panel, each with its full text — the
 * Jadwal Ibadah item that is open, or a song picked in Musik. Jadwal Ibadah
 * itself stays a short list of titles. A click shows that slide on Live
 * Output (and, once LIVE, on the projector).
 */
export function SlidesPanel({
  title,
  kind,
  slides,
  onSlide,
}: {
  /** Title of the item whose slides are listed. */
  title?: string;
  /** Songs show "Lirik"; verses and media pages show "Slide". */
  kind?: "song" | "scripture" | "media";
  slides: ScheduleSlide[];
  onSlide: (index: number) => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    revealInPane(current.current);
  }, [slides]);
  const empty = slides.length === 0;
  return (
    <section className="panel slides-panel" aria-label="Lirik">
      <div className="pane-head">
        <h2 className="pane-title">
          {kind && kind !== "song" ? t("Slide") : t("Lirik")}
          {!empty && title && (
            <span className="pane-subject">{` - ${title}`}</span>
          )}
        </h2>
      </div>
      <div className="pane-body">
        {empty ? (
          <div className="empty-schedule slides-empty">
            <span className="empty-icon">
              <FileText size={22} />
            </span>
            <p>
              {t(
                "Klik lagu di Jadwal Ibadah atau judul lagu di Musik; liriknya tampil di sini.",
              )}
            </p>
          </div>
        ) : (
          <ol className="slide-lyrics" aria-label={`Slide ${title ?? "item"}`}>
            {slides.map((slide, i) => (
              <li key={slide.index}>
                <button
                  ref={slide.current ? current : undefined}
                  aria-current={slide.current ? "true" : undefined}
                  onClick={() => onSlide(slide.index)}
                >
                  <span className="lyric-head">
                    <span className="lyric-no" aria-hidden="true">
                      {i + 1}
                    </span>
                    <strong>{slide.label}</strong>
                  </span>
                  <span className="lyric-text">{slide.text}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
      <div className="pane-foot">
        {empty
          ? t("Belum ada slide")
          : t("{n} slide · klik untuk tampil di Live Output", {
              n: slides.length,
            })}
      </div>
    </section>
  );
}
