import { t } from "../i18n";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Eraser,
  Image as ImageIcon,
  ListMusic,
  Music,
  X,
} from "lucide-react";
import {
  move,
  type Schedule,
  type Song,
  type SongScheduleItem,
  type Workspace,
} from "../domain/models";
import type { ThemeSnapshot } from "../themes/models";
import { THEME_DRAG_TYPE, ThemeSwatch, draggedTheme } from "./ThemeSwatch";
import { SONG_DRAG_TYPE } from "./SongsLibrary";
import { weekName } from "../domain/weeks";
import { AssetThumbnail, MEDIA_DRAG_TYPE } from "./MediaLibrary";

/** A slide of the item open in Preview (listed in the Lirik column). */
export type ScheduleSlide = {
  index: number;
  label: string;
  text: string;
  current: boolean;
  /**
   * Song slides: which song (in which schedule item) and which place in its
   * presentation order the slide belongs to. Dragging a slide in the Lirik
   * column moves that whole part within the song's order.
   */
  part?: { song: string; at: number };
};

/**
 * Schedule (left column): the active Week, one row per item with its title.
 * The item open in Preview is highlighted; its slides and lyrics show in the
 * Lirik column next to it (SlidesPanel), so this list stays short. Songs and
 * media are added by dragging them here from the library below.
 *
 * Each song shows its background (Latar) on the left: click it to choose
 * another, or drop a background from the Themes tab on the song.
 */
export function SchedulePanel({
  data,
  editable,
  busy,
  onClear,
  onRemove,
  onReorder,
  onInspect,
  slideCounts,
  onAddSong,
  onAddMedia,
  openItemId,
  footer,
  themes,
  defaultThemeId,
  onSetTheme,
}: {
  data: Workspace;
  slideCounts?: Record<string, number>;
  editable: boolean;
  busy: boolean;
  /** Remove every item from the Week (songs stay in Musik). */
  onClear: (s: Schedule) => void;
  onRemove: (s: Schedule, itemId: string) => void;
  onReorder: (s: Schedule, ids: string[]) => void;
  onInspect: (itemId: string) => void;
  /** A song dragged from the SONGS tab was dropped (null: no Week yet). */
  onAddSong: (s: Schedule | null, songId: string) => void;
  /** A media card (JSON MediaSelection) was dropped (null: no Week yet). */
  onAddMedia: (s: Schedule | null, payload: string) => void;
  /** Schedule item currently shown in Preview (highlighted). */
  openItemId?: string | null;
  /** Shown at the bottom of the panel: what Go Live will show next. */
  footer?: ReactNode;
  /** Backgrounds that can be chosen (tab Themes, without the Scripture one). */
  themes?: ThemeSnapshot[];
  /** The main background (tab Themes › Terapkan). */
  defaultThemeId?: string | null;
  /** Background of one song item (null: Otomatis, the song's or main one). */
  onSetTheme?: (s: Schedule, itemId: string, themeId: string | null) => void;
}) {
  const schedule = data.schedules.find((s) => s.id === data.activeId),
    [announcement, setAnnouncement] = useState(""),
    [dropping, setDropping] = useState(false);
  const dragKind = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types);
    return types.includes(SONG_DRAG_TYPE)
      ? "song"
      : types.includes(MEDIA_DRAG_TYPE)
        ? "media"
        : null;
  };
  // Drops always work: without an active Week the dashboard creates one.
  const accepts = (e: React.DragEvent) =>
    editable && !busy && dragKind(e) !== null;
  const drag = useRef<string | null>(null),
    // Row being dragged and the row it would land on (drop marker).
    [dragging, setDragging] = useState<number | null>(null),
    [dropOn, setDropOn] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null),
    pendingFocus = useRef<string | null>(null);
  // Latar menu of one song item, and the item a background is dragged over.
  const [menu, setMenu] = useState<{
      itemId: string;
      top: number;
      left: number;
    } | null>(null),
    [themeOn, setThemeOn] = useState<string | null>(null),
    menuRef = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement | null>(null);
  const themeById = (key?: string | null) =>
    key ? themes?.find((th) => th.id === key) : undefined;
  /** The background a song item shows, and where it comes from. */
  function latarOf(item: SongScheduleItem, song: Song) {
    if (item.themeId)
      return { theme: themeById(item.themeId), source: "item" as const };
    if (song.themeId)
      return { theme: themeById(song.themeId), source: "song" as const };
    return { theme: themeById(defaultThemeId), source: "main" as const };
  }
  function closeMenu(refocus = false) {
    setMenu(null);
    if (refocus) trigger.current?.focus();
  }
  function openMenu(itemId: string, button: HTMLButtonElement) {
    if (menu?.itemId === itemId) return closeMenu();
    trigger.current = button;
    const r = button.getBoundingClientRect(),
      height = 340;
    setMenu({
      itemId,
      left: Math.max(8, Math.min(r.left, window.innerWidth - 268)),
      top:
        r.bottom + 4 + height > window.innerHeight
          ? Math.max(8, window.innerHeight - height - 8)
          : r.bottom + 4,
    });
  }
  useEffect(() => {
    if (!menu) return;
    // Focus the chosen background; any click outside or scroll closes it.
    menuRef.current
      ?.querySelector<HTMLElement>('[aria-checked="true"]')
      ?.focus();
    const away = (e: Event) => {
      const target = e.target as Node | null;
      if (
        menuRef.current?.contains(target) ||
        trigger.current?.contains(target)
      )
        return;
      setMenu(null);
    };
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [menu]);
  useEffect(() => {
    if (busy || !editable) setMenu(null);
  }, [busy, editable]);
  function chooseTheme(itemId: string, themeId: string | null) {
    if (!schedule || !onSetTheme) return;
    closeMenu(true);
    onSetTheme(schedule, itemId, themeId);
  }
  // After Alt+Up/Down the moved item keeps the keyboard focus.
  useLayoutEffect(() => {
    if (!busy && pendingFocus.current && schedule) {
      listRef.current
        ?.querySelector<HTMLButtonElement>(
          `[data-item-id="${CSS.escape(pendingFocus.current)}"] .item-inspect`,
        )
        ?.focus();
      pendingFocus.current = null;
    }
  }, [busy, schedule]);
  function endDrag() {
    drag.current = null;
    setDragging(null);
    setDropOn(null);
  }
  function reorder(from: number, to: number, keepFocus = false) {
    if (!schedule) return;
    const ids = move(schedule.itemIds, from, to);
    if (ids === schedule.itemIds) return;
    if (keepFocus) pendingFocus.current = schedule.itemIds[from];
    onReorder(schedule, ids);
    setAnnouncement(t("Item dipindahkan ke posisi {n}.", { n: to + 1 }));
  }
  /** The latar menu of one song item: Otomatis, then every background. */
  function latarMenu(at: { itemId: string; top: number; left: number }) {
    const item = data.items.find((i) => i.id === at.itemId),
      song =
        item?.type === "song"
          ? data.songs.find((s) => s.id === item.songId)
          : undefined;
    if (!item || item.type !== "song" || !song) return null;
    const own = song.themeId ? themeById(song.themeId) : undefined,
      main = themeById(defaultThemeId),
      auto = own ?? main,
      chosen = item.themeId ?? null;
    const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
      const all = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            '[role="menuitemradio"]',
          ),
        ),
        at = all.indexOf(document.activeElement as HTMLElement);
      const go = (i: number) => {
        e.preventDefault();
        all[(i + all.length) % all.length]?.focus();
      };
      if (e.key === "ArrowDown") go(at + 1);
      else if (e.key === "ArrowUp") go(at - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(all.length - 1);
      else if (e.key === "Escape") {
        e.preventDefault();
        closeMenu(true);
      } else if (e.key === "Tab") closeMenu();
    };
    return (
      <div
        ref={menuRef}
        className="latar-menu"
        role="menu"
        aria-label={t("Latar untuk {title}", { title: song.title })}
        style={{ top: at.top, left: at.left }}
        onKeyDown={keys}
      >
        <div className="latar-menu-head">{t("Latar lagu ini")}</div>
        <button
          role="menuitemradio"
          aria-checked={!chosen}
          tabIndex={-1}
          onClick={() => chooseTheme(at.itemId, null)}
        >
          {auto ? (
            <ThemeSwatch theme={auto} />
          ) : (
            <span className="theme-swatch" aria-hidden="true" />
          )}
          <span className="latar-name">
            <strong>{t("Otomatis")}</strong>
            <small>
              {own
                ? t("Latar lagu: {name}", { name: own.name })
                : main
                  ? t("Latar utama: {name}", { name: main.name })
                  : t("Latar utama")}
            </small>
          </span>
        </button>
        {(themes ?? []).map((th) => (
          <button
            key={th.id}
            role="menuitemradio"
            aria-checked={chosen === th.id}
            tabIndex={-1}
            onClick={() => chooseTheme(at.itemId, th.id)}
          >
            <ThemeSwatch theme={th} />
            <span className="latar-name">
              <strong>{th.name}</strong>
            </span>
          </button>
        ))}
        <p className="latar-menu-tip">
          {t("Bisa juga: seret latar dari tab Themes ke lagu ini.")}
        </p>
      </div>
    );
  }
  return (
    <section
      className="panel schedule"
      aria-label="Jadwal ibadah"
      aria-busy={busy || undefined}
      data-dropping={dropping ? "true" : undefined}
      onDragOver={(e) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setDropping(false);
      }}
      onDrop={(e) => {
        setDropping(false);
        if (!editable || busy) return;
        const song = e.dataTransfer.getData(SONG_DRAG_TYPE),
          media = e.dataTransfer.getData(MEDIA_DRAG_TYPE);
        if (!song && !media) return;
        e.preventDefault();
        if (song) {
          onAddSong(schedule ?? null, song);
          setAnnouncement(t("Lagu ditambahkan ke Week."));
        } else {
          onAddMedia(schedule ?? null, media);
          setAnnouncement(t("Media ditambahkan ke Week."));
        }
      }}
    >
      <div className="pane-head">
        <h2 className="pane-title">
          {t("Jadwal Ibadah")}
          <span className="pane-subject">
            {` - ${schedule?.name ?? weekName(1)}`}
          </span>
        </h2>
        <div className="pane-actions">
          <button
            className="pane-icon danger"
            aria-label="Kosongkan jadwal"
            title={t("Kosongkan jadwal (lagu di Musik tidak dihapus)")}
            disabled={
              !editable || busy || !schedule || schedule.itemIds.length === 0
            }
            onClick={() => schedule && onClear(schedule)}
          >
            <Eraser size={13} />
          </button>
        </div>
      </div>
      <div className="pane-body schedule-list" data-testid="week-drop-zone">
        <div className="drop-hint" aria-hidden="true">
          {t("Lepas di sini")} → {schedule?.name ?? weekName(1)}
        </div>
        <div className="drop-hint" data-for="theme" aria-hidden="true">
          {t("Lepas latar di atas lagu")}
        </div>
        {!schedule || schedule.itemIds.length === 0 ? (
          <div className="empty-schedule">
            <span className="empty-icon">
              <ListMusic size={22} />
            </span>
          </div>
        ) : (
          <ol
            ref={listRef}
            className="schedule-items"
            aria-label="Urutan jadwal"
          >
            {schedule.itemIds.map((itemId, index) => {
              const item = data.items.find((i) => i.id === itemId),
                song = data.songs.find((s) => s.id === item?.songId);
              const asset =
                item?.type === "media"
                  ? data.mediaAssets?.find((a) => a.id === item.media.assetId)
                  : undefined;
              const available =
                !!song ||
                !!asset ||
                (item?.type === "scripture" &&
                  data.translations?.some(
                    (t) => t.id === item.selection.datasetId,
                  ));
              const title =
                item?.type === "media"
                  ? item.label
                  : item?.type === "scripture"
                    ? item.selection.label
                    : song?.title;
              const open = itemId === openItemId;
              const latar =
                item?.type === "song" && song ? latarOf(item, song) : null;
              const detail =
                item?.type === "media"
                  ? t("Media · {n} halaman/frame", {
                      n: item.media.pages.length,
                    })
                  : item?.type === "scripture"
                    ? t("Scripture · {n} ayat", {
                        n: item.selection.verseIds.length,
                      })
                    : song
                      ? (slideCounts?.[itemId] !== undefined
                          ? t("Lagu · {n} slide", { n: slideCounts[itemId] })
                          : t("Lagu · {n} bagian", { n: song.order.length })) +
                        // A background of its own is named on the row.
                        (latar?.theme && latar.source !== "main"
                          ? ` · ${latar.theme.name}`
                          : "")
                      : t("Sumber tidak tersedia");
              return (
                <li
                  key={itemId}
                  data-testid="schedule-item"
                  data-item-id={itemId}
                  data-kind={item?.type}
                  data-theme-drop={themeOn === itemId ? "true" : undefined}
                  data-open={open ? "true" : undefined}
                  draggable={editable && !busy}
                  data-dragging={dragging === index ? "true" : undefined}
                  // Dragged down it lands below this row, dragged up above it.
                  data-drop={
                    dragging !== null && dropOn === index && dragging !== index
                      ? dragging < index
                        ? "after"
                        : "before"
                      : undefined
                  }
                  onDragStart={(e) => {
                    drag.current = itemId;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", itemId);
                    setDragging(index);
                  }}
                  onDragOver={(e) => {
                    if (draggedTheme(e)) {
                      // A background from the Themes tab, onto a song.
                      if (!editable || busy || !latar || !onSetTheme) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      if (themeOn !== itemId) setThemeOn(itemId);
                      return;
                    }
                    if (!editable || busy || !drag.current) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dropOn !== index) setDropOn(index);
                  }}
                  onDragLeave={(e) => {
                    if (
                      themeOn === itemId &&
                      !e.currentTarget.contains(e.relatedTarget as Node | null)
                    )
                      setThemeOn(null);
                  }}
                  onDrop={(e) => {
                    const dropped = e.dataTransfer.getData(THEME_DRAG_TYPE);
                    if (dropped) {
                      e.preventDefault();
                      e.stopPropagation();
                      setThemeOn(null);
                      if (editable && !busy && latar && onSetTheme) {
                        onSetTheme(schedule, itemId, dropped);
                        setAnnouncement(
                          t("Latar {name} dipakai untuk {title}.", {
                            name: themeById(dropped)?.name ?? "",
                            title: title ?? "",
                          }),
                        );
                      }
                      return;
                    }
                    if (!drag.current) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (editable && !busy)
                      reorder(schedule.itemIds.indexOf(drag.current), index);
                    endDrag();
                  }}
                  onDragEnd={endDrag}
                >
                  <div className="schedule-item-top">
                    {latar && onSetTheme ? (
                      <button
                        className="sched-thumb latar-pick"
                        data-kind="song"
                        data-own={latar.source !== "main" ? "true" : undefined}
                        aria-label={t("Latar item {n}: {name}", {
                          n: index + 1,
                          name: latar.theme?.name ?? t("tanpa latar"),
                        })}
                        title={t("Latar: {name} · klik untuk ganti", {
                          name: latar.theme?.name ?? t("tanpa latar"),
                        })}
                        aria-haspopup="menu"
                        aria-expanded={menu?.itemId === itemId}
                        disabled={!editable || busy}
                        onClick={(e) => openMenu(itemId, e.currentTarget)}
                      >
                        {latar.theme && (
                          <ThemeSwatch theme={latar.theme} className="fill" />
                        )}
                        <Music size={latar.theme ? 11 : 16} />
                      </button>
                    ) : (
                      <span
                        className="sched-thumb"
                        data-kind={item?.type}
                        aria-hidden="true"
                        onClick={() => available && onInspect(itemId)}
                      >
                        {asset ? (
                          <AssetThumbnail refValue={asset.thumbnail} />
                        ) : item?.type === "scripture" ? (
                          <BookOpen size={16} />
                        ) : item?.type === "media" ? (
                          <ImageIcon size={16} />
                        ) : (
                          <Music size={16} />
                        )}
                      </span>
                    )}
                    <button
                      className="item-inspect"
                      disabled={!available}
                      aria-current={open ? "true" : undefined}
                      aria-keyshortcuts={
                        editable ? "Alt+ArrowUp Alt+ArrowDown" : undefined
                      }
                      onClick={() => available && onInspect(itemId)}
                      onKeyDown={(e) => {
                        // Alt+Up/Down moves the item (no arrow buttons).
                        if (
                          !editable ||
                          busy ||
                          !e.altKey ||
                          (e.key !== "ArrowUp" && e.key !== "ArrowDown")
                        )
                          return;
                        e.preventDefault();
                        reorder(
                          index,
                          index + (e.key === "ArrowUp" ? -1 : 1),
                          true,
                        );
                      }}
                    >
                      <span className="sched-text">
                        <strong>
                          {index + 1}. {title ?? t("Sumber tidak tersedia")}
                        </strong>
                        <small>{detail}</small>
                      </span>
                    </button>
                    <div className="item-controls">
                      <button
                        className="pane-icon danger"
                        aria-label={`Hapus item ${index + 1} dari jadwal`}
                        disabled={!editable || busy}
                        onClick={() => onRemove(schedule, itemId)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <span className="sr-only" aria-live="polite">
          {announcement}
        </span>
      </div>
      {menu && latarMenu(menu)}
      {footer}
    </section>
  );
}
