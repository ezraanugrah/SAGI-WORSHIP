import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { boosted, setVolume } from "../media/volumeBoost";
import { readVerifiedAsset } from "../media/assetReader";
import { waitEvent } from "../media/validation";
import { loopDrift, pictureEnd, seamlessLoop } from "../media/seamlessLoop";
import {
  type AssetRef,
  type Playback,
  type PlaybackFeedback,
} from "../media/models";
export function MediaCanvas({
  asset,
  allowed,
  frameId,
  mode,
  role = "preview",
  playback,
  nonce,
  onRendered,
  onFeedback,
  silent = false,
  continuous = false,
  fit = "contain",
  position = { x: 50, y: 50 },
  follow,
}: {
  asset: AssetRef;
  allowed: AssetRef[];
  frameId: string;
  mode: string;
  role?: "preview" | "monitor" | "audience";
  playback?: Playback;
  nonce?: string;
  onRendered?: (error?: string) => void;
  onFeedback?: (f: PlaybackFeedback) => void;
  silent?: boolean;
  /** Theme video background: keeps playing, without a stop between rounds. */
  continuous?: boolean;
  fit?: "contain" | "cover";
  position?: { x: number; y: number };
  /** Monitor only: the projector's playback report, to stay in step with it. */
  follow?: PlaybackFeedback;
}) {
  const [loaded, setLoaded] = useState<{ asset: AssetRef; url: string } | null>(
      null,
    ),
    video = useRef<HTMLVideoElement>(null),
    // Backgrounds have a second player for the next round (seamlessLoop);
    // `front` is the one on screen. Other videos only have the first.
    second = useRef<HTMLVideoElement>(null),
    front = useRef<HTMLVideoElement | null>(null),
    keepGoing = useRef(continuous),
    render = useRef(onRendered),
    feedback = useRef(onFeedback),
    previewInitialized = useRef<HTMLVideoElement | null>(null),
    soundWanted = useRef(false),
    soundBlocked = useRef(false),
    positioned = useRef<{ url: string; frameId: string } | null>(null),
    token = useRef(0);
  render.current = onRendered;
  feedback.current = onFeedback;
  keepGoing.current = continuous;

  useEffect(() => {
    const generation = ++token.current,
      abort = new AbortController();
    let url = "",
      adopted = false;
    void (async () => {
      try {
        // Every output verifies a payload once per window (payloads are
        // immutable and digest-addressed). Re-hashing a large video on each
        // Preview or Go Live competed with the projector, which shares the
        // operator's browser process, and made LIVE video skip frames.
        const verified = await readVerifiedAsset(asset, allowed);
        if (generation !== token.current) return;
        url = URL.createObjectURL(verified.blob);
        if (asset.kind === "image") {
          // Decode every time: each blob URL is decoded anew, and decoding
          // before mounting keeps the previous slide up until it is ready.
          const image = new Image();
          image.src = url;
          await image.decode();
          if (
            image.naturalWidth !== asset.width ||
            image.naturalHeight !== asset.height
          )
            throw new Error("Dimensi aset tidak sesuai");
        } else if (!verified.decoded) {
          // A video already probed in this window (projector preflight or an
          // earlier load) mounts at once instead of being decoded twice.
          const probe = document.createElement("video");
          probe.muted = true;
          probe.preload = "auto";
          try {
            const ready = waitEvent(probe, "loadeddata", abort.signal);
            probe.src = url;
            await ready;
            if (
              probe.videoWidth !== asset.width ||
              probe.videoHeight !== asset.height
            )
              throw new Error("Dimensi video tidak sesuai");
          } finally {
            probe.removeAttribute("src");
            probe.load();
          }
        }
        verified.decoded = true;
        if (generation !== token.current) return;
        adopted = true;
        setLoaded({ asset, url });
      } catch (e) {
        if (generation === token.current && !abort.signal.aborted)
          render.current?.((e as Error).message);
      } finally {
        if (url && !adopted) URL.revokeObjectURL(url);
      }
    })();
    return () => {
      token.current++;
      abort.abort();
    };
  }, [asset.id, asset.digest]);
  useEffect(
    () => () => {
      if (loaded) URL.revokeObjectURL(loaded.url);
    },
    [loaded],
  );
  useEffect(() => {
    const elements = [video.current, second.current];
    return () => {
      for (const element of elements)
        if (element) {
          element.pause();
          element.removeAttribute("src");
          element.load();
        }
    };
  }, [loaded]);
  useLayoutEffect(() => {
    front.current = video.current;
    if (!loaded || !video.current || !second.current) return;
    return seamlessLoop({
      first: video.current,
      second: second.current,
      clip: loaded.asset.digest,
      enabled: () => keepGoing.current,
      onFront: (next) => {
        front.current = next;
        for (const element of [video.current, second.current])
          element?.toggleAttribute("data-front", element === next);
      },
    });
  }, [loaded]);
  const active =
    loaded?.asset.id === asset.id && loaded.asset.digest === asset.digest;
  useLayoutEffect(() => {
    if (mode === "black") {
      front.current?.pause();
      if (front.current) front.current.muted = true;
      render.current?.();
    } else if (active && asset.kind === "image") render.current?.();
  }, [active, mode, asset.id, playback?.revision]);
  useEffect(() => {
    const v = front.current;
    if (!v || !active) return;
    let activeCommand = true;
    const p = playback;
    v.loop = p?.loop ?? false;
    if (role !== "preview" || previewInitialized.current !== v) {
      const level = silent ? 0 : (p?.volume ?? 0.8);
      // Only the projector may go above 100%; Preview stays at most 100%.
      if (role === "audience") setVolume(v, level);
      else v.volume = Math.min(1, level);
      v.muted =
        silent || role === "monitor" || mode === "black" || (p?.muted ?? true);
      if (role === "preview") previewInitialized.current = v;
    }
    // Above 100% the projector needs one click before Chrome lets the
    // volume boost run; tell the operator in the LIVE playback status.
    const wantsBoost = role === "audience" && !silent && (p?.volume ?? 0) > 1;
    // Sound is wanted on the projector unless muted (Media videos have sound;
    // theme backgrounds are silent).
    soundWanted.current =
      role === "audience" && !silent && mode !== "black" && p?.muted === false;
    // The operator's Live Output monitor plays along (always muted) so
    // it shows what the projector shows; only the targeted projector
    // window plays the real output.
    // A silent theme background plays in any window that shows it
    // (also after a projector refresh); a video with sound only plays
    // in the projector window the command was meant for.
    const play =
      mode !== "black" &&
      p?.paused === false &&
      (role === "monitor" || silent || p.target === nonce);
    const report = (error?: string) => {
      if (!activeCommand) return;
      const shown = front.current ?? v;
      const hint = error
        ? undefined
        : soundBlocked.current && soundWanted.current
          ? "Suara menunggu satu klik di jendela proyektor (mis. tombol Fullscreen)"
          : wantsBoost && !v.muted && !boosted(v)
            ? "Volume >100% menunggu satu klik di jendela proyektor"
            : undefined;
      feedback.current?.({
        frameId,
        revision: p?.revision ?? 0,
        position: Number.isFinite(shown.currentTime) ? shown.currentTime : 0,
        paused: shown.paused,
        ended: shown.ended,
        ...(error || hint ? { error: error ?? hint } : {}),
      });
    };
    const apply = async () => {
      if (!activeCommand) return;
      try {
        if (
          mode !== "black" &&
          (positioned.current?.url !== loaded.url ||
            // The same theme video under another song or brightness goes on
            // where it is instead of starting over.
            (!continuous && positioned.current.frameId !== frameId)) &&
          p &&
          Number.isFinite(p.position) &&
          Math.abs(v.currentTime - p.position) > 0.25
        )
          v.currentTime = Math.min(
            p.position,
            Math.max(0, (v.duration || 0) - 0.01),
          );
        positioned.current = { url: loaded.url, frameId };
        if (!play) {
          v.pause();
          report();
        } else await v.play();
        if (activeCommand) render.current?.();
      } catch (e) {
        // Chrome may refuse sound until the projector window got a click.
        // Play silently now and turn the sound on at the first click there.
        if (
          (e as DOMException).name === "NotAllowedError" &&
          soundWanted.current &&
          !v.muted
        ) {
          v.muted = true;
          soundBlocked.current = true;
          const unmute = () => {
            window.removeEventListener("pointerdown", unmute, true);
            window.removeEventListener("keydown", unmute, true);
            soundBlocked.current = false;
            if (video.current === v && soundWanted.current) {
              v.muted = false;
              if (wantsBoost) setVolume(v, p?.volume ?? 1);
              void v.play().catch(() => {});
            }
          };
          window.addEventListener("pointerdown", unmute, true);
          window.addEventListener("keydown", unmute, true);
          try {
            await v.play();
            report();
          } catch (again) {
            report(`Playback diblokir/gagal: ${(again as Error).message}`);
          }
          render.current?.();
          return;
        }
        report(`Playback diblokir/gagal: ${(e as Error).message}`);
        render.current?.();
      }
    };
    if (role !== "preview") {
      if (v.readyState >= 2) void apply();
      else v.addEventListener("loadeddata", apply, { once: true });
    } else if (mode === "black") v.pause();
    const ended = () => report();
    const timer = setInterval(() => {
      // Something other than the operator stopped the theme's video: go on.
      // (The monitor follows the projector instead, see below.)
      if (continuous && play && role !== "monitor" && front.current?.paused)
        void front.current.play().catch(() => {});
      report();
    }, 1000);
    const error = (e: Event) => {
      if (e.currentTarget !== front.current) return;
      report("Decode video gagal saat playback.");
      front.current?.pause();
    };
    const players = [video.current, second.current];
    for (const player of players) player?.addEventListener("error", error);
    v.addEventListener("ended", ended);
    return () => {
      activeCommand = false;
      clearInterval(timer);
      v.removeEventListener("loadeddata", apply);
      for (const player of players) player?.removeEventListener("error", error);
      v.removeEventListener("ended", ended);
    };
  }, [
    loaded,
    active,
    playback?.revision,
    mode,
    nonce,
    role,
    frameId,
    silent,
    continuous,
  ]);
  // Monitor: follow the projector's reported position and pause state, so
  // the Live Output never drifts more than about a second from the screen.
  useEffect(() => {
    const v = front.current;
    if (
      role !== "monitor" ||
      !v ||
      !active ||
      !follow ||
      follow.frameId !== frameId ||
      mode === "black" ||
      v.readyState < 1
    )
      return;
    const drift = continuous
      ? loopDrift(
          v.currentTime,
          follow.position,
          v.duration,
          pictureEnd(asset.digest),
        )
      : Math.abs(v.currentTime - follow.position);
    if (drift > 1)
      v.currentTime = Math.min(
        follow.position,
        Math.max(0, (v.duration || 0) - 0.01),
      );
    if (follow.paused && !v.paused) v.pause();
    else if (!follow.paused && v.paused && playback?.paused === false)
      void v.play().catch(() => {});
  }, [
    follow?.position,
    follow?.paused,
    follow?.frameId,
    active,
    frameId,
    mode,
    role,
    playback?.paused,
    continuous,
  ]);
  return (
    <div
      className="media-canvas"
      data-asset-id={loaded?.asset.id ?? ""}
      style={{
        visibility: mode === "black" ? "hidden" : "visible",
        // The two players of a background stack inside this box only.
        ...(silent ? { isolation: "isolate" } : {}),
      }}
    >
      {loaded &&
        (loaded.asset.kind === "video" ? (
          <>
            <video
              key={loaded.url}
              ref={video}
              src={loaded.url}
              preload="auto"
              playsInline
              muted
              controls={role === "preview" && !silent}
              style={{
                ...(silent ? { position: "absolute", inset: 0 } : {}),
                objectFit: fit,
                objectPosition: `${position.x}% ${position.y}%`,
              }}
              aria-label={role === "preview" ? "Video Preview" : "Video LIVE"}
              onLoadedData={() => {
                if (active && front.current === video.current)
                  render.current?.();
              }}
            />
            {silent && (
              <video
                key={`${loaded.url}#2`}
                ref={second}
                playsInline
                muted
                style={{
                  position: "absolute",
                  inset: 0,
                  objectFit: fit,
                  objectPosition: `${position.x}% ${position.y}%`,
                }}
                aria-label="Video LIVE"
              />
            )}
          </>
        ) : (
          <img
            src={loaded.url}
            alt=""
            style={{
              objectFit: fit,
              objectPosition: `${position.x}% ${position.y}%`,
            }}
          />
        ))}
    </div>
  );
}
