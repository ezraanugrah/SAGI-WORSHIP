/**
 * A theme's video background that never stops between two rounds.
 *
 * The browser's own loop waits for the longest track and only then seeks back
 * to the start. Many files carry a sound track that is longer than the
 * picture, so the (muted) background froze on its last frame, often for more
 * than a second, every time it started over. Here the next round starts in a
 * second player underneath before the picture ends, and the first one fades
 * out over it. `loop` stays on as the safety net: when the second player is
 * late or cannot start, the browser loops as before.
 */
/** Load the next round this many seconds before it is needed. */
const PREPARE_AHEAD = 5;
/** Start the next round at most this many seconds before the picture ends. */
const START_AHEAD = 1;
/** Longest wait before looking up where the picture ends (once per clip). */
const PROBE_AFTER = 3;

/** Seconds before the end at which the next round starts; 0 = browser loop. */
export function loopLead(end: number) {
  return Number.isFinite(end) && end >= 2 ? Math.min(START_AHEAD, end / 4) : 0;
}

/**
 * Seconds between two players of the same looping clip. Just before and just
 * after the start of a round are close together, not a whole clip apart.
 */
export function loopDrift(a: number, b: number, duration: number, end = 0) {
  const distance = Math.abs(a - b);
  const rounds = [duration, end - loopLead(end)].filter(
    (round) => Number.isFinite(round) && round > 0,
  );
  return Math.min(distance, ...rounds.map((r) => Math.abs(r - distance)));
}

/** Where the picture ends, per clip digest (the file never changes). */
const pictureEnds = new Map<string, number>();
export const pictureEnd = (clip: string) => pictureEnds.get(clip) ?? 0;

export function seamlessLoop({
  first,
  second,
  clip,
  enabled,
  onFront,
}: {
  first: HTMLVideoElement;
  second: HTMLVideoElement;
  /** Digest of the video, to remember where its picture ends. */
  clip: string;
  enabled: () => boolean;
  /** The player that is on screen from now on. */
  onFront: (video: HTMLVideoElement) => void;
}) {
  let front = first,
    back = second,
    phase: "idle" | "probing" | "ready" | "starting" | "fading" = "idle",
    timer: ReturnType<typeof setTimeout> | undefined,
    run = 0;

  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const load = () => {
    back.muted = true;
    back.volume = 0;
    back.loop = true;
    back.preload = "auto";
    back.style.zIndex = "0";
    front.style.zIndex = "1";
    back.src = front.src;
  };
  /** Release the hidden player: only one decoder runs between two rounds. */
  const release = () => {
    run++;
    stopTimer();
    phase = "idle";
    back.style.visibility = "hidden";
    back.style.transition = "";
    back.style.opacity = "";
    back.pause();
    back.removeAttribute("src");
    back.load();
  };
  /** Seek the hidden player to the very end: it shows the last picture. */
  const probe = () => {
    const mine = ++run,
      video = back;
    phase = "probing";
    const done = (end: number) => {
      if (mine !== run) return;
      pictureEnds.set(clip, end);
      release();
    };
    if (!("requestVideoFrameCallback" in video)) {
      done(front.duration);
      return;
    }
    video.addEventListener(
      "loadeddata",
      () => {
        if (mine !== run) return;
        const seen = (_: number, frame: VideoFrameCallbackMetadata) => {
          if (mine !== run) return;
          if (frame.mediaTime > 0) done(frame.mediaTime);
          else video.requestVideoFrameCallback(seen);
        };
        video.requestVideoFrameCallback(seen);
        video.currentTime = Math.max(0, video.duration - 0.001);
      },
      { once: true },
    );
    // No answer (an unusual file): trust the length the browser reports.
    timer = setTimeout(() => done(front.duration), 10000);
    load();
  };
  const fade = (seconds: number) => {
    const old = front;
    stopTimer();
    phase = "fading";
    front = back;
    back = old;
    onFront(front);
    old.loop = false; // Holds its last picture should it end while fading.
    old.style.transition = `opacity ${seconds}s linear`;
    old.style.opacity = "0";
    timer = setTimeout(release, seconds * 1000);
  };
  const start = (lead: number) => {
    const mine = ++run,
      video = back;
    stopTimer();
    phase = "starting";
    // Inherit, never "visible": Black hides the box around both players.
    video.style.visibility = "";
    const moving = () => {
      if (mine === run && phase === "starting") fade(lead / 2);
    };
    if ("requestVideoFrameCallback" in video) {
      const seen = (_: number, frame: VideoFrameCallbackMetadata) => {
        if (mine !== run) return;
        if (frame.mediaTime > 0) moving();
        else video.requestVideoFrameCallback(seen);
      };
      video.requestVideoFrameCallback(seen);
    } else
      (video as HTMLVideoElement).addEventListener("playing", moving, {
        once: true,
      });
    void video.play().catch(() => {
      if (mine === run) release();
    });
  };
  const tick = () => {
    if (front.paused || !Number.isFinite(front.duration)) return;
    if (!enabled()) {
      if (phase === "probing" || phase === "ready") release();
      return;
    }
    const end = pictureEnds.get(clip);
    if (end === undefined) {
      if (
        phase === "idle" &&
        !document.hidden &&
        front.currentTime >= Math.min(PROBE_AFTER, front.duration / 4)
      )
        probe();
      return;
    }
    const lead = loopLead(end),
      wait = end - lead - front.currentTime;
    if (!lead) return;
    if (phase === "idle" && wait <= PREPARE_AHEAD) {
      phase = "ready";
      load();
    }
    if (phase !== "ready") return;
    if (wait <= 0) start(lead);
    else if (wait <= 0.5 && !timer)
      timer = setTimeout(() => {
        timer = undefined;
        tick();
      }, wait * 1000);
  };
  const onTime = (e: Event) => {
    if (e.target === front) tick();
  };
  // The browser already went back to the start, or playback moved elsewhere.
  const onSeeking = (e: Event) => {
    if (e.target === front && phase === "starting") release();
  };
  const onPause = (e: Event) => {
    if (e.target === front && (phase === "starting" || phase === "fading"))
      release();
  };
  const both = [first, second];
  for (const video of both) {
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("pause", onPause);
  }
  second.style.visibility = "hidden";
  onFront(first);
  return () => {
    run++;
    stopTimer();
    for (const video of both) {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("pause", onPause);
    }
  };
}
