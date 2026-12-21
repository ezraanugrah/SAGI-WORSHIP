import { t } from "../i18n";
import { useLayoutEffect, useRef, useState } from "react";
import { FileText, GripVertical } from "lucide-react";
import { revealInPane } from "./revealInPane";
import type { ScheduleSlide } from "./SchedulePanel";

/**
 * Lirik (middle column, between Jadwal Ibadah and Live Output): the slides
 * of the item on the Live Output panel, each with its full text — the
 * Jadwal Ibadah item that is open, or a song picked in Musik. Jadwal Ibadah
 * itself stays a short list of titles. A click shows that slide on Live
 * Output (and, once LIVE, on the projector). A song's slides can be dragged
 * up or down (or moved with Alt+Up/Down) to change the song's order.
 */
export function SlidesPanel({
  title,
  kind,
  slides,
  onSlide,
  onMove,
}: {
  /** Title of the item whose slides are listed. */
  title?: string;
  /** Songs show "Lirik"; verses and media pages show "Slide". */
  kind?: "song" | "scripture" | "media";
  slides: ScheduleSlide[];
  onSlide: (index: number) => void;
  /**
   * Move the part of slide `from` before (or after) the part of slide `to`
   * of the same song; resolves to the moved part's new first slide. Absent
   * when the order cannot change now (read-only, busy).
   */
  onMove?: (from: number, to: number, after: boolean) => Promise<number | null>;
}) {
  const current = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    revealInPane(current.current);
  }, [slides]);
  const [moving, setMoving] = useState(false),
    [dragging, setDragging] = useState<number | null>(null),
    [dropAt, setDropAt] = useState<{ at: number; after: boolean } | null>(null),
    [focusSlide, setFocusSlide] = useState<number | null>(null);
  // After a move, the moved part keeps the keyboard focus.
  useLayoutEffect(() => {
    if (focusSlide === null) return;
    list.current
      ?.querySelector<HTMLButtonElement>(`[data-slide="${focusSlide}"]`)
      ?.focus();
    setFocusSlide(null);
  }, [focusSlide, slides]);
  const empty = slides.length === 0;
  const dragged = slides.find((s) => s.index === dragging)?.part;
  const samePart = (
    a: ScheduleSlide["part"],
    b: ScheduleSlide["part"],
  ): boolean => !!a && !!b && a.song === b.song && a.at === b.at;
  /** Parts a song can reorder: at least two in the same song. */
  const movable = (slide: ScheduleSlide) =>
    !!onMove &&
    !moving &&
    !!slide.part &&
    slides.some(
      (o) => o.part?.song === slide.part!.song && o.part.at !== slide.part!.at,
    );
  const reorderable = slides.some(movable);
  async function move(from: number, to: number, after: boolean) {
    if (!onMove) return;
    setMoving(true);
    try {
      const at = await onMove(from, to, after);
      if (at !== null && at >= 0) setFocusSlide(at);
    } finally {
      setMoving(false);
    }
  }
  function endDrag() {
    setDragging(null);
    setDropAt(null);
  }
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
          </div>
        ) : (
          <ol
            ref={list}
            className="slide-lyrics"
            aria-label={`Slide ${title ?? "item"}`}
          >
            {slides.map((slide, i) => {
              const canMove = movable(slide),
                // A long part fills several slides; they move together.
                first = !samePart(slides[i - 1]?.part, slide.part),
                last = !samePart(slides[i + 1]?.part, slide.part),
                target =
                  dropAt &&
                  dragged &&
                  slide.part?.song === dragged.song &&
                  slide.part.at === dropAt.at
                    ? dropAt.after
                      ? last && "after"
                      : first && "before"
                    : undefined;
              /** The slide next to this part (up or down) in the same song. */
              const neighbour = (down: boolean) => {
                let j = i;
                while (samePart(slides[j]?.part, slide.part))
                  j += down ? 1 : -1;
                const other = slides[j];
                return other?.part?.song === slide.part?.song ? other : null;
              };
              return (
                <li
                  key={slide.index}
                  draggable={canMove}
                  data-movable={canMove ? "true" : undefined}
                  data-dragging={
                    dragging !== null && samePart(dragged, slide.part)
                      ? "true"
                      : undefined
                  }
                  data-drop={target || undefined}
                  onDragStart={(e) => {
                    if (!canMove) return;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", slide.label);
                    setDragging(slide.index);
                  }}
                  onDragOver={(e) => {
                    if (
                      dragging === null ||
                      !dragged ||
                      slide.part?.song !== dragged.song
                    )
                      return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (slide.part.at === dragged.at) {
                      if (dropAt) setDropAt(null);
                      return;
                    }
                    const box = e.currentTarget.getBoundingClientRect(),
                      after = e.clientY > box.top + box.height / 2;
                    if (dropAt?.at !== slide.part.at || dropAt.after !== after)
                      setDropAt({ at: slide.part.at, after });
                  }}
                  onDrop={(e) => {
                    if (dragging === null) return;
                    e.preventDefault();
                    const from = dragging,
                      place = dropAt;
                    endDrag();
                    if (place && slide.part?.at === place.at)
                      void move(from, slide.index, place.after);
                  }}
                  onDragEnd={endDrag}
                >
                  <button
                    ref={slide.current ? current : undefined}
                    data-slide={slide.index}
                    aria-current={slide.current ? "true" : undefined}
                    aria-keyshortcuts={
                      canMove ? "Alt+ArrowUp Alt+ArrowDown" : undefined
                    }
                    onClick={() => onSlide(slide.index)}
                    onKeyDown={(e) => {
                      if (
                        !canMove ||
                        !e.altKey ||
                        (e.key !== "ArrowUp" && e.key !== "ArrowDown")
                      )
                        return;
                      e.preventDefault();
                      const down = e.key === "ArrowDown",
                        other = neighbour(down);
                      if (other) void move(slide.index, other.index, down);
                    }}
                  >
                    <span className="lyric-head">
                      <span className="lyric-no" aria-hidden="true">
                        {i + 1}
                      </span>
                      <strong>{slide.label}</strong>
                      {canMove && (
                        <GripVertical
                          className="lyric-grip"
                          size={14}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                    <span className="lyric-text">{slide.text}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {!empty && (
        <div className="pane-foot">
          {reorderable
            ? t("{n} slide · klik untuk tampil · seret untuk ubah urutan", {
                n: slides.length,
              })
            : t("{n} slide · klik untuk tampil di Live Output", {
                n: slides.length,
              })}
        </div>
      )}
    </section>
  );
}
