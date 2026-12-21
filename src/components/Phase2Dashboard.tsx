import { t } from "../i18n";
import { ThemesLibrary } from "./ThemesLibrary";
import {
  DEFAULT_OUTLINE_PX,
  lyricFontsReady,
  lyricFont,
} from "../presentation/fonts";
import { resolveAppearance } from "../presentation/appearance";
import type { useThemes } from "../hooks/useThemes";
import { MediaLibrary } from "./MediaLibrary";
import type { useMedia } from "../hooks/useMedia";
import { BibleLibrary } from "./BibleLibrary";
import { ScriptureBackground } from "./ScriptureBackground";
import { SCRIPTURE_THEME_ID, type ThemeSpec } from "../themes/models";
import {
  setLocalBrightness,
  withLocalAppearance,
} from "../themes/localBrightness";
import { applyOnline, loadSettings } from "../scriptures/online";
import { useFolderWatch } from "../hooks/useFolderWatch";
import { useSongSync } from "../hooks/useSongSync";
import { libraryRepos } from "../sync/libraryAdapters";
import { fileKey, inLibrary } from "../media/folderWatch";
import { MEDIA_TAB_KINDS } from "../media/importCoordinator";
import type { useScriptureServices } from "../hooks/useScriptures";
import { useEffect, useCallback, useMemo, useRef } from "react";
import { PreviewWorkspace, slideSummary } from "./PreviewWorkspace";
import type { MediaSelection } from "../media/models";
import { LiveControls } from "./LiveControls";
import {
  matchingFrame,
  PresentationController,
  type PresentationState,
} from "../presentation/controller";
import type { Selection } from "../presentation/generateSlides";
import type { Deck, Style } from "../presentation/models";
import { useState } from "react";
import { Repository } from "../data/repository";
import { useWorkspace } from "../hooks/useWorkspace";
import {
  id,
  isBlankPart,
  type Schedule,
  type Song,
  type SongInput,
  type Workspace,
} from "../domain/models";
import type { Preferences } from "../db";
import { SongsLibrary } from "./SongsLibrary";
import { SpotifyLibrary } from "./SpotifyLibrary";
import { useSpotify } from "../spotify/player";
import { SongEditor } from "./SongEditor";
import { MediaSyncLine } from "./SyncPanel";
import { SchedulePanel, type ScheduleSlide } from "./SchedulePanel";
import { SlidesPanel } from "./SlidesPanel";
import { weekName, weekSchedules } from "../domain/weeks";

const tabs = ["Songs", "Scriptures", "Media", "Themes", "Spotify"];
export function Phase2Dashboard({
  repo,
  editable,
  prefs,
  presentation,
  presentationState,
  scriptureServices,
  mediaServices,
  themeServices,
  onPreviewDirty,
  onPrefsChange,
}: {
  onPreviewDirty?: (dirty: boolean) => void;
  /** Save preferences (lyric size/outline from the row under Live Output). */
  onPrefsChange?: (patch: Partial<Preferences>) => void;
  repo: Repository;
  editable: boolean;
  prefs: Preferences;
  presentation: PresentationController;
  presentationState: PresentationState;
  scriptureServices: ReturnType<typeof useScriptureServices>;
  mediaServices: ReturnType<typeof useMedia>;
  themeServices: ReturnType<typeof useThemes>;
}) {
  const { data, error, loading, reload } = useWorkspace(repo);
  const spotifyState = useSpotify(),
    // Music from the Spotify tab is playing: a dot on that tab.
    spotifyOn = !!spotifyState.playing && !spotifyState.playing.paused;
  const [query, setQuery] = useState(""),
    [tab, setTab] = useState(0),
    [editor, setEditor] = useState<string | null>(null),
    // Song just created in the editor: highlighted in Musik for dragging.
    [fresh, setFresh] = useState<string | null>(null),
    // The music search when that song's editor closed (see SongsLibrary).
    freshQuery = useRef(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [mutationError, setMutationError] = useState("");
  const [previewDirty, setPreviewDirty] = useState(false);
  // Musik library sync between laptops; runs whatever tab is shown.
  // Songs, Media and Themes sync with one Supabase account.
  const library = useMemo(
    () => libraryRepos(mediaServices.repo, themeServices.repo, repo),
    [mediaServices.repo, themeServices.repo, repo],
  );
  const sync = useSongSync(repo, editable, library);
  // Watched laptop folder: checked while the app is open, whatever tab is shown.
  const watch = useFolderWatch({
    enabled: true,
    assets: data.mediaAssets ?? [],
    editable,
    working: mediaServices.working,
    // The watched folder feeds the Media tab: pictures and videos only.
    importFiles: (files) => mediaServices.importFiles(files, MEDIA_TAB_KINDS),
  });
  const newMedia =
    watch.state.status === "watching"
      ? (() => {
          const s = watch.state;
          return s.files.filter(
            (f) =>
              s.fresh.has(fileKey(f)) && !inLibrary(f, data.mediaAssets ?? []),
          ).length;
        })()
      : 0;
  const markDirty = useCallback((dirty: boolean) => setPreviewDirty(dirty), []);
  // The top-bar toolbar's Go Live follows the same "unapplied Preview" rule.
  useEffect(() => {
    onPreviewDirty?.(previewDirty);
  }, [previewDirty, onPreviewDirty]);
  useEffect(() => () => onPreviewDirty?.(false), [onPreviewDirty]);
  // Not while busy: a part moved in Lirik is saved and its slides made
  // again before the workspace reloads, so the Lirik list does not blink.
  useEffect(() => {
    if (!loading && !busy) presentation.observeSources(data);
  }, [data, loading, busy, presentation, presentationState.preview?.deck.id]);
  useEffect(
    () => presentation.observeThemes(themeServices.themes),
    [themeServices.themes, presentation, presentationState.preview?.deck.id],
  );
  const preparationRequest = useRef(0);
  const preparationAbort = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      preparationRequest.current++;
      preparationAbort.current?.abort();
    },
    [],
  );
  const lastSelection = useRef<Selection | null>(null);
  // What each prepared deck was made from, so the LIVE item can be shown
  // again with a new lyric size/outline (row under Live Output).
  type Request = {
    selection: Selection;
    override?: { id: string; scope: "item" | "all" };
  };
  const requests = useRef(new Map<string, Request>());
  const remember = (deckId: string, request: Request) => {
    requests.current.set(deckId, request);
    while (requests.current.size > 30)
      requests.current.delete(requests.current.keys().next().value!);
  };
  const latestPrefs = useRef(prefs);
  latestPrefs.current = prefs;
  const lyricStyle = (p: Preferences): Style => ({
    font: lyricFont(p.font),
    fontSize: p.fontSize,
    outline: p.outline ?? DEFAULT_OUTLINE_PX,
    safeMargin: p.safeMargin,
    theme: p.theme as Style["theme"],
    lines: 6,
  });
  // Videos from the Media tab always start with sound (Mute LIVE can still
  // silence them); theme video backgrounds are always silent.
  const videoDefaults = (p: Preferences) => ({
    loop: p.loopLive,
    muted: false,
    volume: p.volume / 100,
  });
  /** Workspace and themes resolved for `selection` (null after an error). */
  async function inputs(
    selection: Selection,
    override: Request["override"],
    signal?: AbortSignal,
    /** Workspace just saved, newer than this render's `data`. */
    base: Workspace = data,
  ) {
    // Measure with the real lyric fonts, not a fallback (bounded wait).
    await lyricFontsReady();
    let resolved = base;
    try {
      resolved = await scriptureServices.scriptureRepo.resolveWorkspace(
        data,
        selection as Parameters<
          typeof scriptureServices.scriptureRepo.resolveWorkspace
        >[1],
      );
      // TB2 / ESV columns from the official APIs, when chosen and cached.
      const online = await applyOnline(resolved, loadSettings());
      resolved = online.data;
      if (online.notes.length) setMessage(online.notes.join(" "));
      resolved = await mediaServices.repo.resolveWorkspace(
        resolved,
        selection as Parameters<typeof mediaServices.repo.resolveWorkspace>[1],
        signal,
      );
      if (signal?.aborted) return null;
      // Terang: this laptop's own brightness for picture backgrounds.
      const appearance = await withLocalAppearance(
        await resolveAppearance(
          themeServices.repo,
          resolved,
          selection,
          override,
        ),
      );
      return { resolved, appearance };
    } catch (e) {
      if (!signal?.aborted) presentation.report(e);
      return null;
    }
  }
  async function prepare(
    selection: Selection,
    override?: { id: string; scope: "item" | "all" },
    options: { base?: Workspace; confirmed?: boolean } = {},
  ) {
    const request = ++preparationRequest.current;
    preparationAbort.current?.abort();
    const abort = new AbortController();
    preparationAbort.current = abort;
    if (
      !options.confirmed &&
      (previewDirty ||
        (override && presentationState.preview?.deck.overrides.length)) &&
      !window.confirm(t("Buang perubahan Preview yang belum diterapkan?"))
    )
      return;
    const input = await inputs(selection, override, abort.signal, options.base);
    if (
      !input ||
      request !== preparationRequest.current ||
      abort.signal.aborted
    )
      return;
    lastSelection.current = selection;
    const ready = await presentation.prepare(
      input.resolved,
      selection,
      lyricStyle(latestPrefs.current),
      videoDefaults(latestPrefs.current),
      input.appearance,
    );
    const prepared = presentation.snapshot().preview;
    if (ready && prepared) remember(prepared.deck.id, { selection, override });
    return ready;
  }
  /**
   * Scriptures › Latar ayat. Verses on Live Output (and, once LIVE, on the
   * projector) take the new background at once; songs keep their theme.
   */
  async function saveScriptureBackground(spec: ThemeSpec) {
    const current = (await themeServices.repo.list()).themes.find(
      (th) => th.id === SCRIPTURE_THEME_ID,
    );
    await themeServices.repo.save(
      SCRIPTURE_THEME_ID,
      "Latar ayat",
      spec,
      current?.revision ?? 0,
    );
    // A new picture or brightness chosen here shows as chosen on this
    // laptop too, instead of under an earlier Terang.
    if (
      JSON.stringify(current?.spec.background) !==
      JSON.stringify(spec.background)
    )
      setLocalBrightness(SCRIPTURE_THEME_ID, undefined);
    await themeServices.reload();
    const { preview: shown, live } = presentation.snapshot();
    let selection = lastSelection.current;
    const itemId = shown?.deck.frames[shown.index]?.itemId;
    if (selection?.kind === "schedule" && itemId)
      selection = { ...selection, itemId };
    if (!selection || shown?.deck.frames[shown.index]?.kind !== "scripture") {
      setMessage("Latar ayat disimpan. Ayat berikutnya memakai latar ini.");
      return;
    }
    // The verses on Live Output get it now; on the projector only when that
    // same slide is already LIVE (a verse waiting for Go Live keeps waiting).
    const onProjector = live?.deck.id === shown.deck.id;
    if ((await prepare(selection)) && onProjector) await followLive();
  }
  /**
   * After the first Go Live, what the operator picks in Jadwal Ibadah (and a
   * theme) goes to the projector at once; before it, it only shows on the
   * Live Output panel. Black / Clear Text stay as they are.
   */
  async function followLive() {
    if (!presentation.snapshot().live) return;
    try {
      await presentation.goLive(true);
    } catch (e) {
      presentation.report(e);
    }
  }
  /**
   * New lyric size/outline from the row under Live Output: save it, then
   * show the LIVE item again with it on the same slide. Without a known
   * source (e.g. after a restart) it only applies to the next preparation.
   */
  const reliveRun = useRef(0);
  async function relive(patch: { fontSize?: number; outline?: number }) {
    onPrefsChange?.(patch);
    latestPrefs.current = { ...latestPrefs.current, ...patch };
    await rebuildShown();
  }
  /**
   * Terang under Live Output: remember this laptop's brightness for the
   * background on screen (a song's theme or Latar ayat), then show that item
   * again on the same slide, like the size/outline sliders. Kept on this
   * laptop only (see localBrightness.ts): the theme itself is not changed,
   * so it no longer syncs over the other laptops' own brightness.
   *
   * Saved on every move, so closing or reloading SAGI right after moving the
   * slider still keeps it; the slides are rebuilt once the slider rests.
   */
  const brightnessRebuild = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(brightnessRebuild.current), []);
  function saveBrightness(themeId: string, dim: number) {
    if (!editable) return;
    setLocalBrightness(themeId, dim);
    clearTimeout(brightnessRebuild.current);
    brightnessRebuild.current = setTimeout(() => void rebuildShown(), 250);
  }
  /** Build what waits on the panel and what is LIVE again, same slide. */
  async function rebuildShown() {
    const next = latestPrefs.current;
    // What waits on the panel (not yet on the projector) gets the new style
    // too, so the panel shows what Go Live will send.
    const waiting = presentation.snapshot();
    if (waiting.staged && waiting.preview) {
      const id = waiting.preview.deck.id,
        source = requests.current.get(id),
        input = source && (await inputs(source.selection, source.override));
      if (source && input)
        try {
          const built = await presentation.build(
            input.resolved,
            source.selection,
            lyricStyle(next),
            videoDefaults(next),
            input.appearance,
          );
          if (presentation.restage(built, id)) remember(built.deck.id, source);
        } catch (e) {
          presentation.report(e);
        }
    }
    const token = ++reliveRun.current,
      start = presentation.snapshot().live,
      source = start && requests.current.get(start.deck.id);
    if (!start || !source || start.deck.frames.every((f) => f.kind === "media"))
      return;
    const input = await inputs(source.selection, source.override);
    if (!input || token !== reliveRun.current) return;
    try {
      const built = await presentation.build(
        input.resolved,
        source.selection,
        lyricStyle(next),
        videoDefaults(next),
        input.appearance,
      );
      const now = presentation.snapshot().live;
      if (
        token !== reliveRun.current ||
        !now ||
        requests.current.get(now.deck.id) !== source
      )
        return;
      if (await presentation.relive(built, now.deck.id))
        remember(built.deck.id, source);
    } catch (e) {
      presentation.report(e);
    }
  }
  async function run(
    operation: () => Promise<unknown>,
    success = "Tersimpan lokal",
  ) {
    if (!editable) {
      setMutationError("Workspace hanya baca.");
      return;
    }
    setBusy(true);
    setMutationError("");
    try {
      await operation();
      await reload();
      setMessage(success);
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const act = (operation: () => Promise<unknown>, message?: string) => {
    void run(operation, message).catch(() => {});
  };
  const locked = busy || editor !== null || loading;
  const creating = useRef(false);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(null), 8000);
    return () => clearTimeout(timer);
  }, [fresh]);
  function open(songId: string, created = false) {
    creating.current = created;
    setEditor(songId);
  }
  function deleteSong(song: Song) {
    const count = data.items.filter(
      (i) => i.type === "song" && i.songId === song.id,
    ).length;
    if (
      window.confirm(
        t(
          "Hapus lagu “{title}” secara permanen? {count} item yang memakai lagu ini juga akan dihapus dari jadwal. Tindakan ini tidak dapat dibatalkan.",
          { title: song.title, count },
        ),
      )
    )
      act(
        () => repo.deleteSong(song.id, song.revision),
        "Lagu dan referensi jadwal dihapus.",
      );
  }
  // The schedule item open in Preview is highlighted in Jadwal Ibadah; its
  // slides (full lyrics) are listed in the Lirik column next to it. A song
  // picked in Musik (no schedule) lists all its slides there too.
  const preview = presentationState.preview,
    shownDeck = preview && !presentationState.sourceChanged ? preview : null,
    scheduleDeck =
      shownDeck?.deck.schedule?.id === data.activeId ? shownDeck : null,
    lyricDeck =
      scheduleDeck ??
      (shownDeck && !shownDeck.deck.schedule ? shownDeck : null);
  const openItemId =
    scheduleDeck?.deck.frames[scheduleDeck.index]?.itemId ?? null;
  // The slide shown on the Live Output panel.
  const shownIndex =
    lyricDeck &&
    (!presentationState.staged &&
    presentationState.live?.deck.id === lyricDeck.deck.id
      ? presentationState.live.index
      : lyricDeck.index);
  const openSlides: ScheduleSlide[] = lyricDeck
    ? lyricDeck.deck.frames.flatMap((frame, index) =>
        !scheduleDeck || frame.itemId === openItemId
          ? [
              {
                index,
                label: frame.label,
                text: slideSummary(lyricDeck.deck, index),
                current: index === shownIndex,
                ...(frame.kind === "scripture" || frame.kind === "media"
                  ? {}
                  : {
                      part: {
                        song: `${frame.itemId ?? ""}|${frame.songId}`,
                        at: frame.occurrence,
                      },
                    }),
              },
            ]
          : [],
      )
    : [];
  /** The song a slide of `deck` comes from, if it is still that version. */
  function songOf(deck: Deck, index: number) {
    const frame = deck.frames[index];
    if (!frame || frame.kind === "scripture" || frame.kind === "media")
      return null;
    const song = data.songs.find((s) => s.id === frame.songId);
    if (
      !song ||
      song.revision !== deck.sources.find((s) => s.id === song.id)?.revision
    )
      return null;
    return { frame, song };
  }
  const draftNote =
    "Lagu ini punya draft yang belum selesai. Buka Edit lagu untuk menyelesaikannya dulu.";
  /**
   * Save `input` into `song`, make the shown slides again from it and keep
   * slide `keep` of `deck` shown (on the projector too, once LIVE). `place`
   * maps a part's old place in the song's order to its new one. Resolves to
   * a finder for slides in the new deck; throws when the song is not saved.
   */
  async function saveSongAndShow(
    song: Song,
    input: SongInput,
    deck: Deck,
    keep: number,
    itemId: string | null,
    place: (occurrence: number) => number,
    message: string,
  ) {
    const kept = deck.frames[keep],
      // Which slide of its part was showing (a long part has several).
      page = deck.frames
        .slice(0, keep)
        .filter(
          (f) =>
            f.itemId === kept.itemId &&
            f.songId === kept.songId &&
            f.occurrence === kept.occurrence,
        ).length,
      onProjector =
        !presentationState.staged &&
        presentationState.live?.deck.id === deck.id,
      source =
        requests.current.get(deck.id) ??
        (lastSelection.current ? { selection: lastSelection.current } : null);
    if (!source) throw new Error("Klik lagunya lagi, lalu coba sekali lagi.");
    setBusy(true);
    try {
      const saved = await repo.updateSong(song.id, input, song.revision);
      setMutationError("");
      setMessage(message);
      const base = {
          ...data,
          songs: data.songs.map((s) => (s.id === saved.id ? saved : s)),
        },
        selection =
          source.selection.kind === "schedule" && itemId
            ? { ...source.selection, itemId }
            : source.selection;
      if (
        !(await prepare(selection, source.override, { base, confirmed: true }))
      )
        return null;
      const next = presentation.snapshot().preview;
      if (!next) return null;
      /** Slide `nth` of a part (its last one if the part got shorter). */
      const slideOf = (at: string | null, occurrence: number, nth: number) => {
        const slides = next.deck.frames.flatMap((f, i) =>
          f.itemId === at && f.songId === song.id && f.occurrence === occurrence
            ? [i]
            : [],
        );
        return slides.length ? slides[Math.min(nth, slides.length - 1)] : -1;
      };
      const index =
        kept.songId === song.id
          ? slideOf(kept.itemId, place(kept.occurrence), page)
          : matchingFrame({ deck, index: keep }, next.deck);
      if (index >= 0) presentation.select(index);
      if (onProjector) await followLive();
      return slideOf;
    } finally {
      await reload();
      setBusy(false);
    }
  }
  /**
   * Latar of one song in the Week (kotak latar in Jadwal Ibadah, or a
   * background dropped from the Latar tab). Saved at once; if that item is
   * in the deck on the panel, it is shown again on the same slide (and on
   * the projector when the panel is there).
   */
  async function setItemTheme(
    s: Schedule,
    itemId: string,
    themeId: string | null,
  ) {
    const name = themeId
      ? themeServices.themes.find((th) => th.id === themeId)?.name
      : null;
    try {
      await run(
        () => themeServices.repo.assign(itemId, themeId, s.revision),
        name
          ? t("Latar {name} dipakai untuk lagu ini.", { name })
          : t("Lagu ini memakai latar otomatis."),
      );
    } catch {
      return;
    }
    const shown = presentation.snapshot().preview;
    if (
      !shown ||
      previewDirty ||
      shown.deck.overrides.length ||
      !shown.deck.frames.some((f) => f.itemId === itemId)
    )
      return;
    const source = requests.current.get(shown.deck.id);
    if (!source) return;
    const now = presentation.snapshot(),
      onProjector = !now.staged && now.live?.deck.id === shown.deck.id,
      // A background just applied to this item (Terapkan) gives way.
      override =
        source.override?.scope === "item" &&
        source.selection.kind === "schedule" &&
        source.selection.itemId === itemId
          ? undefined
          : source.override;
    if (!(await prepare(source.selection, override, { confirmed: true })))
      return;
    const next = presentation.snapshot().preview;
    if (!next) return;
    const index = matchingFrame(shown, next.deck);
    if (index >= 0) presentation.select(index);
    if (onProjector) await followLive();
  }
  const songInput = (song: Song): SongInput => ({
    title: song.title,
    author: song.author,
    category: song.category,
    language: song.language,
    sections: song.sections,
    order: song.order,
  });
  /**
   * Lirik column: slide `from` was dragged before/after slide `to` of the
   * same song. Its part moves in the song's presentation order (saved in the
   * song, as the song editor's Urutan presentasi would), the slides are made
   * again and the slide that was showing stays shown (on the projector too,
   * once LIVE). Returns the new place of the moved part's first slide.
   */
  async function moveSongPart(
    from: number,
    to: number,
    after: boolean,
  ): Promise<number | null> {
    const shown = lyricDeck;
    if (!shown || !editable || locked) return null;
    const deck = shown.deck,
      moving = songOf(deck, from),
      target = songOf(deck, to);
    if (
      !moving ||
      !target ||
      moving.song.id !== target.song.id ||
      moving.frame.itemId !== target.frame.itemId ||
      moving.frame.occurrence === target.frame.occurrence
    ) {
      if (deck.frames[from] && !moving)
        setMutationError(t("Lagu ini baru berubah. Klik lagunya lagi."));
      return null;
    }
    const { song } = moving,
      a = moving.frame,
      b = target.frame;
    if (data.drafts.some((d) => d.songId === song.id)) {
      setMutationError(t(draftNote));
      return null;
    }
    if (
      (previewDirty || deck.overrides.length > 0) &&
      !window.confirm(t("Buang perubahan Pratinjau yang belum diterapkan?"))
    )
      return null;
    // New place of each part: old occurrence -> new occurrence.
    const places = song.order.map((_, i) => i);
    places.splice(a.occurrence, 1);
    places.splice(
      places.indexOf(b.occurrence) + (after ? 1 : 0),
      0,
      a.occurrence,
    );
    const place = (occurrence: number) => places.indexOf(occurrence);
    try {
      const slideOf = await saveSongAndShow(
        song,
        { ...songInput(song), order: places.map((i) => song.order[i]) },
        deck,
        shownIndex ?? shown.index,
        a.itemId,
        place,
        "Urutan lagu disimpan.",
      );
      return slideOf ? slideOf(a.itemId, place(a.occurrence), 0) : null;
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }
  /**
   * Edit teks under Live Output, for a song slide: the text of the part the
   * slide belongs to (all its slides), and whether it is the locked empty
   * part 1 of a new song.
   */
  function songPart(deck: Deck, index: number) {
    const found = songOf(deck, index);
    if (!found) return null;
    const { frame, song } = found,
      at = song.sections.findIndex(
        (s) => s.id === song.order[frame.occurrence],
      ),
      section = song.sections[at];
    if (!section) return null;
    return {
      text: section.text,
      slides: deck.frames.filter(
        (f) =>
          f.itemId === frame.itemId &&
          f.songId === song.id &&
          f.occurrence === frame.occurrence,
      ).length,
      locked: isBlankPart(section, at),
    };
  }
  /** Edit teks: save new text for that part into the song (throws if not). */
  async function saveSlideText(deck: Deck, index: number, text: string) {
    if (!editable) throw new Error("Ruang kerja hanya baca.");
    const found = songOf(deck, index);
    if (!found) throw new Error("Lagu ini baru berubah. Klik lagunya lagi.");
    const { frame, song } = found;
    if (data.drafts.some((d) => d.songId === song.id))
      throw new Error(draftNote);
    const sectionId = song.order[frame.occurrence];
    await saveSongAndShow(
      song,
      {
        ...songInput(song),
        sections: song.sections.map((s) =>
          s.id === sectionId ? { ...s, text } : s,
        ),
      },
      deck,
      index,
      frame.itemId,
      (occurrence) => occurrence,
      "Teks lagu disimpan.",
    );
  }
  const lyricFrame = lyricDeck?.deck.frames[lyricDeck.index];
  const weeks = weekSchedules(data.schedules);
  /** Make Week n active, creating it the first time it is used. */
  const openWeek = async (n: number) => {
    const week = weeks[n - 1];
    if (!week) return repo.createSchedule(weekName(n));
    await repo.setActive(week.id);
    return week;
  };
  /** Where a dropped song/media goes: the active Week, else Week 1. */
  const weekFor = async (s: Schedule | null) => s ?? openWeek(1);
  return (
    <>
      {(error || mutationError) && (
        <div className="alert" role="alert">
          {t(error || mutationError)}
          <button
            onClick={() => {
              setMutationError("");
              void reload();
            }}
          >
            {t("Muat ulang data")}
          </button>
        </div>
      )}
      {data.issues.length > 0 && (
        <div className="data-issues" role="alert">
          <strong>
            {t(
              "Beberapa data memerlukan pemeriksaan. Data asli tidak dihapus.",
            )}
          </strong>
          <ul>
            {data.issues.map((issue, i) => (
              <li key={i}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
      {message && (
        <div className="operation-status" role="status" key={message}>
          {t(message)}
        </div>
      )}
      <div className="workspace">
        <div className="dashboard-grid">
          <SchedulePanel
            data={data}
            slideCounts={
              presentationState.preview?.deck.schedule?.id === data.activeId &&
              !presentationState.sourceChanged
                ? Object.fromEntries(
                    data.items.map((item) => [
                      item.id,
                      presentationState.preview!.deck.frames.filter(
                        (frame) => frame.itemId === item.id,
                      ).length,
                    ]),
                  )
                : undefined
            }
            editable={editable}
            busy={locked}
            onClear={(s) => {
              if (
                window.confirm(
                  t(
                    "Kosongkan “{name}”? Semua item dilepas dari jadwal ini; lagu di Musik dan media tidak dihapus.",
                    { name: s.name },
                  ),
                )
              )
                act(
                  () => repo.clearSchedule(s.id, s.revision),
                  `${s.name} dikosongkan.`,
                );
            }}
            onAddMedia={(s, payload) => {
              let selection: MediaSelection;
              try {
                selection = JSON.parse(payload) as MediaSelection;
              } catch {
                setMutationError("Data media yang ditarik tidak valid.");
                return;
              }
              act(
                async () => {
                  const week = await weekFor(s);
                  await mediaServices.repo.addToSchedule(
                    week.id,
                    selection,
                    week.revision,
                  );
                },
                s
                  ? "Media ditambahkan ke jadwal."
                  : "Media ditambahkan ke Week 1.",
              );
            }}
            openItemId={openItemId}
            onAddSong={(s, songId) =>
              act(
                async () => {
                  const week = await weekFor(s);
                  await repo.addSong(week.id, songId, week.revision);
                },
                s
                  ? "Lagu ditambahkan ke jadwal."
                  : "Lagu ditambahkan ke Week 1.",
              )
            }
            onRemove={(s, itemId) =>
              act(
                () => repo.removeItem(s.id, itemId, s.revision),
                "Item dilepas; lagu sumber tetap tersedia.",
              )
            }
            onReorder={(s, ids) =>
              act(
                () => repo.reorderItems(s.id, ids, s.revision),
                "Urutan jadwal disimpan.",
              )
            }
            themes={themeServices.themes.filter(
              (th) => th.id !== SCRIPTURE_THEME_ID,
            )}
            defaultThemeId={themeServices.settings.defaultThemeId}
            onSetTheme={(s, itemId, themeId) =>
              void setItemTheme(s, itemId, themeId)
            }
            onInspect={async (itemId) => {
              if (!data.activeId) return;
              const ready = await prepare({
                kind: "schedule",
                scheduleId: data.activeId,
                itemId,
              });
              if (ready) await followLive();
            }}
            footer={
              <PreviewWorkspace state={presentationState} onDirty={markDirty} />
            }
          />
          <SlidesPanel
            title={lyricFrame?.title}
            kind={lyricFrame?.kind ?? (lyricFrame ? "song" : undefined)}
            slides={openSlides}
            onMove={editable && !locked ? moveSongPart : undefined}
            onSlide={async (index) => {
              if (
                previewDirty &&
                !window.confirm(
                  t("Buang perubahan Preview yang belum diterapkan?"),
                )
              )
                return;
              // A slide picked in the Lirik column shows on the Live Output
              // panel; once LIVE, it goes to the projector too.
              presentation.select(index);
              await followLive();
            }}
          />
          <LiveControls
            controller={presentation}
            state={presentationState}
            editable={editable}
            lyric={{
              fontSize: prefs.fontSize,
              outline: prefs.outline ?? DEFAULT_OUTLINE_PX,
            }}
            onLyric={(patch) => void relive(patch)}
            onBrightness={saveBrightness}
            songPart={songPart}
            onSaveText={editable ? saveSlideText : undefined}
          />
        </div>
        <section className="library">
          <div className="tabs" role="tablist" aria-label="Perpustakaan">
            {tabs.map((name, i) => (
              <button
                key={name}
                role="tab"
                id={`tab-${i}`}
                aria-controls="library-panel"
                aria-selected={i === tab}
                className={i === tab ? "selected" : ""}
                onClick={() => {
                  setTab(i);
                  setQuery("");
                }}
              >
                {name}
                {name === "Spotify" && spotifyOn && (
                  <span
                    className="tab-playing"
                    aria-label={t("sedang diputar")}
                  />
                )}
                {name === "Media" && newMedia > 0 && (
                  <span className="tab-badge">
                    {t("{n} baru", { n: newMedia })}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id="library-panel"
            className="panel library-panel"
            aria-labelledby={`tab-${tab}`}
          >
            {tab === 0 ? (
              <SongsLibrary
                data={data}
                query={query}
                onQuery={setQuery}
                onWeek={(n) => act(() => openWeek(n), `${weekName(n)} aktif.`)}
                editable={editable}
                busy={locked}
                onNew={() => open(id(), true)}
                freshId={fresh}
                freshQuery={freshQuery.current}
                sync={sync}
                onEdit={(s) => open(s.id)}
                onInspect={(s) => void prepare({ kind: "song", songId: s.id })}
                onDuplicate={(s) =>
                  act(
                    () => repo.duplicateSong(s.id, s.revision),
                    "Lagu diduplikasi.",
                  )
                }
                onDelete={deleteSong}
                onRecover={(songId) => {
                  if (editor) return;
                  open(songId);
                }}
                onDiscard={(songId, sequence) => {
                  if (
                    window.confirm(
                      t("Buang draft ini? Lagu tersimpan tidak diubah."),
                    )
                  )
                    act(
                      () => repo.discardDraft(songId, sequence),
                      "Draft dibuang.",
                    );
                }}
              />
            ) : tab === 1 ? (
              <BibleLibrary
                background={
                  <ScriptureBackground
                    themes={themeServices.themes}
                    assets={data.mediaAssets ?? []}
                    editable={editable}
                    onImport={async (file) => {
                      const asset = await mediaServices.importBackground(file);
                      await reload();
                      return asset;
                    }}
                    onSave={saveScriptureBackground}
                  />
                }
                repo={scriptureServices.scriptureRepo}
                importer={scriptureServices.importer}
                importState={scriptureServices.importState}
                data={data}
                editable={editable}
                busy={locked}
                onPreview={(selection) =>
                  void prepare({ kind: "scripture", selection })
                }
                onChanged={() => void reload()}
                onTarget={() =>
                  weekFor(
                    data.schedules.find((s) => s.id === data.activeId) ?? null,
                  )
                }
              />
            ) : tab === 2 ? (
              <MediaLibrary
                services={mediaServices}
                syncLine={<MediaSyncLine sync={sync} />}
                watch={watch}
                data={data}
                editable={editable}
                onPreview={(selection) =>
                  void prepare({ kind: "media", selection })
                }
                onChanged={() => void reload()}
              />
            ) : tab === 3 ? (
              <ThemesLibrary
                onImportMedia={async (file) => {
                  const asset = await mediaServices.importBackground(file);
                  await reload();
                  return asset;
                }}
                services={themeServices}
                lyricStyle={lyricStyle(prefs)}
                preview={presentationState.preview}
                data={data}
                editable={editable}
                onChanged={() => void reload()}
                onApply={async (id) => {
                  // The chosen theme stays on: it becomes the theme of every
                  // song, verse or schedule item shown next, until another
                  // theme is chosen.
                  try {
                    if (themeServices.settings.defaultThemeId !== id) {
                      await themeServices.repo.saveSettings(
                        { ...themeServices.settings, defaultThemeId: id },
                        themeServices.settings.revision,
                      );
                      await themeServices.reload();
                    }
                  } catch (e) {
                    presentation.report(e);
                    return;
                  }
                  if (!lastSelection.current) {
                    setMessage(
                      "Tema dipilih. Lagu yang ditampilkan berikutnya memakai tema ini.",
                    );
                    return;
                  }
                  let selection = lastSelection.current;
                  const preview = presentationState.preview,
                    currentItem = preview?.deck.frames[preview.index].itemId;
                  if (selection.kind === "schedule" && currentItem)
                    selection = { ...selection, itemId: currentItem };
                  if (selection.kind === "schedule" && !selection.itemId) {
                    presentation.report(
                      new Error("Pilih item teks di Preview terlebih dahulu."),
                    );
                    return;
                  }
                  // A song with a background of its own (kotak latar in
                  // Jadwal Ibadah, or Latar lagu in the editor) keeps it; the
                  // others take the new main background.
                  const item =
                      selection.kind === "schedule"
                        ? data.items.find((i) => i.id === selection.itemId)
                        : undefined,
                    songId =
                      selection.kind === "song"
                        ? selection.songId
                        : item?.type === "song"
                          ? item.songId
                          : undefined,
                    own =
                      (item?.type === "song" && !!item.themeId) ||
                      !!data.songs.find((s) => s.id === songId)?.themeId;
                  // The item gets the theme on the Live Output panel; once
                  // LIVE, on the projector too.
                  if (
                    await prepare(
                      selection,
                      own ? undefined : { id, scope: "item" },
                    )
                  ) {
                    if (own)
                      setMessage(
                        t(
                          "Latar utama diganti. Lagu ini tetap memakai latarnya sendiri; ganti lewat kotak latar di Jadwal Ibadah.",
                        ),
                      );
                    await followLive();
                  }
                }}
              />
            ) : tab === 4 ? (
              <SpotifyLibrary />
            ) : null}
          </div>
        </section>
      </div>
      {editor && (
        <SongEditor
          key={editor}
          songId={editor}
          song={data.songs.find((s) => s.id === editor)}
          draft={data.drafts.find((d) => d.songId === editor)}
          repo={repo}
          editable={editable}
          themes={themeServices.themes.filter(
            (th) => th.id !== SCRIPTURE_THEME_ID,
          )}
          defaultThemeId={themeServices.settings.defaultThemeId}
          onSaved={() => void reload()}
          onClose={() => {
            const created = creating.current ? editor : null;
            creating.current = false;
            if (created) freshQuery.current = query;
            setEditor(null);
            void reload().then(() => {
              if (created) setFresh(created);
            });
          }}
        />
      )}
    </>
  );
}
