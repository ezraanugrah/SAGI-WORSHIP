import { t, useLang } from "../i18n";
import { preflight } from "./preflight";
import { lyricFontsReady } from "../presentation/fonts";
import { fitsFrame } from "../presentation/scriptureAdapter";
import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { SlideCanvas } from "../components/SlideCanvas";
import { Receiver, type Pairing, type Message } from "../presentation/protocol";
import { Transport } from "../presentation/transport";
import { clone, uid, type Live } from "../presentation/models";
import { browserMeasure } from "../presentation/layout";
import { useScreenWakeLock } from "../hooks/useScreenWakeLock";
import { commandForKey, presentationKey } from "../presentation/shortcuts";
import { projectorProbe } from "./probe";
function readPairing(): Pairing {
  const query = new URLSearchParams(location.hash.split("?")[1]);
  return {
    session: query.get("session") ?? "",
    epoch: query.get("epoch") ?? "",
    pair: query.get("pair") ?? "",
  };
}
const samePairing = (a: Pairing, b: Pairing) =>
  a.session === b.session && a.epoch === b.epoch && a.pair === b.pair;
/** Longest wait for a slide's media and fonts before the operator is told. */
const PREPARE_MS = 40000;
function withTimeout<T>(work: Promise<T>, ms: number, message: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}
/**
 * A slide that fails to draw must not take the whole projector window down
 * (it would stop answering the operator): report it and show the last frame.
 */
class RenderGuard extends Component<
  { resetKey: number; onError: (message: string) => void; children: ReactNode },
  { failed: boolean; key: number }
> {
  state = { failed: false, key: this.props.resetKey };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps(
    props: { resetKey: number },
    state: { failed: boolean; key: number },
  ) {
    return props.resetKey !== state.key
      ? { failed: false, key: props.resetKey }
      : null;
  }
  componentDidCatch(error: Error) {
    this.props.onError(
      `Slide gagal ditampilkan di proyektor: ${error.message || "render gagal"}`,
    );
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
export default function ProjectorApp() {
  // Follows the operator's language choice (shared per laptop).
  useLang();
  const [pairing, setPairing] = useState<Pairing>(readPairing);
  const [controlsVisible, setControlsVisible] = useState(false),
    hideControls = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hideControls.current), []);
  const [receiver, setReceiver] = useState(() => new Receiver(pairing, uid())),
    [current, setCurrent] = useState<{ live: Live | null; sequence: number }>({
      live: null,
      sequence: -1,
    }),
    [hint, setHint] = useState(""),
    pendingSequence = useRef(-1),
    loadGeneration = useRef(0),
    transport = useRef<Transport | null>(null),
    rendered = useRef<{ live: Live | null; sequence: number }>({
      live: null,
      sequence: -1,
    });
  // When the operator page reloads, it reconnects this same window by putting
  // a new pairing in the address. Re-pair without reloading, so fullscreen and
  // the last slide stay on screen until the new state arrives.
  const pairingNow = useRef(pairing);
  useEffect(() => {
    const repair = () => {
      const next = readPairing();
      if (samePairing(pairingNow.current, next)) return;
      pairingNow.current = next;
      pendingSequence.current = -1;
      loadGeneration.current++;
      setPairing(next);
      setReceiver(new Receiver(next, uid()));
    };
    window.addEventListener("hashchange", repair);
    return () => window.removeEventListener("hashchange", repair);
  }, []);
  const send = useCallback(
    (type: Message["type"], error?: string) => {
      const probe = projectorProbe();
      if (probe && transport.current) probe.sent++;
      transport.current?.send({
        ...pairing,
        v: 4,
        nonce: receiver.nonce,
        seq: Math.max(0, rendered.current.sequence),
        type,
        fullscreen: !!document.fullscreenElement,
        ...(error ? { error } : {}),
      });
    },
    [pairing, receiver],
  );
  // Not connected after a few seconds: say so on this window, so the
  // operator can tell it is SAGI's projector screen and still waiting.
  const [waitingLong, setWaitingLong] = useState(false);
  useEffect(() => {
    setWaitingLong(false);
    if (current.sequence >= 0) return;
    const timer = setTimeout(() => setWaitingLong(true), 4000);
    return () => clearTimeout(timer);
  }, [current.sequence, pairing]);
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen)
        await document.documentElement.requestFullscreen();
      else throw new Error("Fullscreen tidak didukung.");
      setHint("");
      // Release focus so the button fades out instead of staying on screen.
      (document.activeElement as HTMLElement | null)?.blur?.();
    } catch {
      setHint(
        "Fullscreen ditolak browser. Klik tombol ini langsung atau gunakan fullscreen browser.",
      );
    }
    send(rendered.current.sequence < 0 ? "HELLO" : "PONG");
  }
  useEffect(() => {
    let active = true,
      ready = false,
      // The newest slide that arrived while the fonts were still loading.
      queued: Message | null = null;
    const show = (m: Message) => {
      if (m.seq < Math.max(receiver.sequence, pendingSequence.current)) return;
      if (m.seq === receiver.sequence) {
        if (rendered.current.sequence === m.seq) send("ACK");
        return;
      }
      if (m.seq === pendingSequence.current) return;
      const generation = ++loadGeneration.current;
      pendingSequence.current = m.seq;
      void (async () => {
        try {
          if (
            m.live &&
            m.live.mode === "normal" &&
            !fitsFrame(m.live.deck, m.live.index, browserMeasure)
          )
            throw new Error("Teks tidak muat pada renderer.");
          // A slide whose media never finishes loading must not leave the
          // operator on "Menunggu render" forever.
          await withTimeout(
            preflight(m.live ?? null),
            PREPARE_MS,
            "Jendela proyektor terlalu lama memuat slide ini. Klik Reconnect di SAGI.",
          );
          if (!active || generation !== loadGeneration.current) return;
          const result = receiver.accept(m);
          if (result === "applied") {
            if (!receiver.live) {
              rendered.current = {
                live: null,
                sequence: receiver.sequence,
              };
              setCurrent(clone(rendered.current));
              send("ACK");
            } else
              setCurrent({
                live: clone(receiver.live),
                sequence: receiver.sequence,
              });
          }
        } catch (e) {
          if (active && generation === loadGeneration.current) {
            pendingSequence.current = receiver.sequence;
            send("ERROR", (e as Error).message);
          }
        }
      })();
    };
    // The bundled lyric fonts should be loaded before slides are measured;
    // slides that arrive meanwhile wait (the newest one), the handshake not.
    void lyricFontsReady().then(() => {
      ready = true;
      if (!active) return;
      send(rendered.current.sequence < 0 ? "HELLO" : "PONG");
      const next = queued;
      queued = null;
      if (next) show(next);
    });
    const endpoint = new Transport(
      pairing,
      () => window.opener as Window | null,
      (m) => {
        const probe = projectorProbe();
        if (probe) probe.received++;
        if (m.v !== 4) {
          send(
            "ERROR",
            "Versi protokol tidak kompatibel. Muat ulang kedua jendela.",
          );
          return;
        }
        if (m.nonce !== receiver.nonce) return;
        if (m.type === "STATE") {
          if (ready) show(m);
          else if (!queued || m.seq > queued.seq) queued = m;
        } else if (m.type === "PING")
          send(rendered.current.sequence < 0 ? "HELLO" : "PONG");
        else if (m.type === "FULLSCREEN_REQUEST") {
          void fullscreen();
        }
      },
      () =>
        send(
          "ERROR",
          "Jendela proyektor memakai versi SAGI yang berbeda. Tutup jendela proyektor, lalu klik Go Live lagi.",
        ),
    );
    transport.current = endpoint;
    // Say hello at once: the operator must know this window is here even
    // while fonts or a slow laptop are still catching up.
    send("HELLO");
    const timer = setInterval(() => {
        if (receiver.sequence < 0) send("HELLO");
      }, 1000),
      changed = () => send(rendered.current.sequence < 0 ? "HELLO" : "PONG");
    window.addEventListener("pageshow", changed);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      active = false;
      loadGeneration.current++;
      clearInterval(timer);
      endpoint.close();
      transport.current = null;
      window.removeEventListener("pageshow", changed);
      document.removeEventListener("fullscreenchange", changed);
    };
  }, [pairing, receiver, send]);
  // Keep the audience display awake for the whole LIVE session, including Black.
  useScreenWakeLock(current.sequence >= 0 && current.live !== null);
  // When this window has focus (e.g. after clicking Fullscreen here), forward
  // LIVE shortcuts to the operator. The operator validates and applies them;
  // this window still never changes the presentation itself.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = presentationKey(event);
      const command = key ? commandForKey(key) : null;
      if (!command) return;
      event.preventDefault();
      transport.current?.send({
        ...pairing,
        v: 4,
        nonce: receiver.nonce,
        seq: Math.max(0, rendered.current.sequence),
        type: "COMMAND",
        command,
        commandId: uid(),
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pairing, receiver]);
  const onRendered = useCallback(
    (error?: string) => {
      if (error) {
        pendingSequence.current = rendered.current.sequence;
        loadGeneration.current++;
        receiver.live = clone(rendered.current.live);
        receiver.sequence = rendered.current.sequence;
        setCurrent(clone(rendered.current));
        send("ERROR", error);
        return;
      }
      rendered.current = clone(current);
      send("ACK");
    },
    [current, receiver, send],
  );
  return (
    <main
      className={`projector-shell ${controlsVisible ? "controls-visible" : ""} ${current.sequence < 0 ? "waiting" : ""}`}
      onPointerMove={() => {
        setControlsVisible(true);
        clearTimeout(hideControls.current);
        hideControls.current = setTimeout(
          () => setControlsVisible(false),
          1500,
        );
      }}
      data-testid="projector"
      data-sequence={current.sequence}
    >
      <RenderGuard
        resetKey={current.sequence}
        onError={(message) => onRendered(message)}
      >
        <SlideCanvas
          deck={current.live?.deck ?? null}
          index={current.live?.index ?? 0}
          mode={current.live?.mode ?? "black"}
          onRendered={onRendered}
          role="audience"
          playback={current.live?.playback}
          nonce={receiver.nonce}
          backgroundPlayback={current.live?.backgroundPlayback}
          alert={current.live?.alert?.text}
          onFeedback={(feedback) =>
            transport.current?.send({
              ...pairing,
              v: 4,
              nonce: receiver.nonce,
              seq: Math.max(0, rendered.current.sequence),
              type: "PLAYBACK",
              feedback,
            })
          }
        />
      </RenderGuard>
      <div
        className={`projector-actions ${current.sequence < 0 ? "waiting" : ""}`}
      >
        <button
          onClick={() => void fullscreen()}
          aria-label="Fullscreen proyektor"
        >
          Fullscreen
        </button>
        {hint && <span role="status">{t(hint)}</span>}
      </div>
      {waitingLong && current.sequence < 0 && (
        <p className="projector-waiting" role="status">
          {t(
            "Layar proyektor SAGI · menunggu jendela utama SAGI. Klik Go Live atau Reconnect di SAGI.",
          )}
        </p>
      )}
    </main>
  );
}
