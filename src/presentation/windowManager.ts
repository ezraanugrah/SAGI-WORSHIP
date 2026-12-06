import type { PlaybackFeedback } from "../media/models";
import { uid, type Live } from "./models";
import { type Pairing, type Message } from "./protocol";
import { Transport } from "./transport";
import { RecentCommands, type LiveCommand } from "./shortcuts";
import { readProbe } from "../projector/probe";
export type Connection = {
  status:
    | "Belum dibuka"
    | "Membuka"
    | "Tersinkron"
    | "Menunggu render"
    | "Tidak merespons"
    | "Ditutup"
    | "Error";
  ack: number;
  fullscreen: boolean;
  error: string;
};
export type ScreenChoice = {
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** The main screen (usually the laptop). */
  isPrimary?: boolean;
  /** Built into the laptop. */
  isInternal?: boolean;
};
declare const __SAGI_BUILD__: string | undefined;
/** This copy of SAGI: a new value for every build (vite.config.ts). */
export const SAGI_BUILD =
  typeof __SAGI_BUILD__ === "string" ? __SAGI_BUILD__ : "dev";
/** Name of the audience window, shared across reloads of the operator page. */
export const PROJECTOR_WINDOW = "SAGI_Projector";
/**
 * How long a projector window may take to answer before SAGI loads it again
 * (a slow laptop loading SAGI the first time needs several seconds).
 */
export const HANDSHAKE_MS = 10000;
/** Automatic reloads of a silent projector window before SAGI asks the operator. */
export const HANDSHAKE_RELOADS = 2;
export const HANDSHAKE_FAILED =
  "Handshake belum berhasil. Klik Reconnect untuk memuat ulang jendela proyektor, atau tutup jendela itu lalu klik Go Live lagi.";
export const HANDSHAKE_RETRYING =
  "Jendela proyektor belum menjawab. SAGI memuatnya ulang…";
export const STOPPED_ANSWERING =
  "Jendela proyektor berhenti menjawab. Klik Reconnect untuk memuat ulang jendela proyektor.";
export class WindowManager {
  private output: Window | null = null;
  private transport: Transport | null = null;
  private nonce = "";
  /** Automatic reloads since the projector window last answered. */
  private reloads = 0;
  private retired = new Set<string>();
  private commands = new RecentCommands();
  private lastSeen = 0;
  private lastSend = 0;
  private timer?: ReturnType<typeof setInterval>;
  private seq = 0;
  private live: Live | null = null;
  state: Connection = {
    status: "Belum dibuka",
    ack: -1,
    fullscreen: false,
    error: "",
  };
  readonly pairing: Pairing = { session: uid(), epoch: uid(), pair: uid() };
  constructor(
    private authorized: () => void,
    private changed: (state: Connection) => void,
    private feedback?: (value: PlaybackFeedback) => void,
    private command?: (command: LiveCommand) => void,
  ) {}
  private update(patch: Partial<Connection>) {
    this.state = { ...this.state, ...patch };
    this.changed(this.state);
  }
  start() {
    this.transport = new Transport(
      this.pairing,
      () => this.output,
      (m) => this.receive(m),
    );
    this.timer = setInterval(() => this.tick(), 1000);
    return () => {
      clearInterval(this.timer);
      this.transport?.close();
      this.transport = null;
    };
  }
  documentNonce() {
    return this.nonce;
  }
  private message(type: Message["type"]): Message {
    return { ...this.pairing, v: 4, nonce: this.nonce, seq: this.seq, type };
  }
  private sendState() {
    try {
      this.authorized();
    } catch {
      return;
    }
    if (!this.nonce) return;
    this.lastSend = Date.now();
    this.transport?.send({ ...this.message("STATE"), live: this.live });
  }
  private receive(m: Message) {
    try {
      this.authorized();
    } catch {
      return;
    }
    if (!this.output || this.output.closed) return;
    if (m.v !== 4) {
      this.update({
        status: "Error",
        error:
          "Versi proyektor tidak kompatibel. Tutup dan muat ulang kedua jendela.",
      });
      return;
    }
    if (m.type === "HELLO") {
      if (this.retired.has(m.nonce)) return;
      if (this.nonce !== m.nonce) {
        if (this.nonce) this.retired.add(this.nonce);
        this.nonce = m.nonce;
        this.reloads = 0;
        // The window answered: a "handshake failed" message from the wait
        // before no longer applies.
        this.update({
          ack: -1,
          status: "Menunggu render",
          fullscreen: false,
          error: "",
        });
      }
      this.lastSeen = Date.now();
      this.sendState();
      return;
    }
    if (m.nonce !== this.nonce) return;
    if (m.type === "PLAYBACK") {
      if (m.seq === this.seq && m.feedback) this.feedback?.(m.feedback);
      return;
    }
    // Keys pressed while the paired projector window has focus (for example
    // right after the operator clicked Fullscreen there).
    if (m.type === "COMMAND") {
      if (m.command && m.commandId && this.commands.accept(m.commandId))
        this.command?.(m.command);
      return;
    }
    if (m.type === "ACK" || m.type === "PONG") {
      if (m.seq > this.seq) return;
      this.lastSeen = Date.now();
      const ack = Math.max(this.state.ack, Math.min(m.seq, this.seq));
      this.update({
        ack,
        fullscreen: m.fullscreen ?? this.state.fullscreen,
        status:
          ack === this.seq
            ? "Tersinkron"
            : this.state.status === "Error"
              ? "Error"
              : "Menunggu render",
        // Answering again: a "not answering" message no longer applies.
        error:
          ack === this.seq || this.state.status === "Tidak merespons"
            ? ""
            : this.state.error,
      });
    } else if (m.type === "RESYNC_REQUEST") this.sendState();
    else if (m.type === "ERROR")
      this.update({ error: m.error ?? "Render gagal.", status: "Error" });
  }
  private tick() {
    if (!this.output) return;
    if (this.output.closed) {
      if (this.state.status !== "Ditutup")
        this.update({ status: "Ditutup", fullscreen: false });
      return;
    }
    try {
      this.authorized();
    } catch {
      return;
    }
    // The projector window never answered (still loading, stuck, showing an
    // error page, or a copy that crashed): load it again by itself a couple
    // of times before asking the operator.
    if (!this.nonce && Date.now() - this.lastSeen > HANDSHAKE_MS) {
      if (this.reloads < HANDSHAKE_RELOADS) {
        this.reloads++;
        this.reloadOutput();
        this.update({ status: "Membuka", error: HANDSHAKE_RETRYING });
      } else if (this.state.status !== "Tidak merespons")
        this.update({
          status: "Tidak merespons",
          error: `${HANDSHAKE_FAILED} ${this.diagnose()}`,
        });
    }
    if (this.nonce) {
      this.transport?.send(this.message("PING"));
      if (this.state.ack < this.seq && Date.now() - this.lastSend > 2000)
        this.sendState();
      if (
        Date.now() - this.lastSeen > 5000 &&
        this.state.status !== "Tidak merespons"
      )
        this.update({
          status: "Tidak merespons",
          error: `${STOPPED_ANSWERING} ${this.diagnose()}`,
        });
    }
  }
  /**
   * Why the projector window does not answer, from what this window can see
   * of it (both run SAGI on the same address, so it can look inside), in
   * words the operator can pass on.
   */
  diagnose(): string {
    const output = this.output;
    if (!output || output.closed) return "";
    let href = "",
      ready = "",
      visible = "";
    try {
      href = output.location.href;
      ready = output.document.readyState;
      visible = output.document.visibilityState;
    } catch {
      return "Diagnosis: jendela proyektor menampilkan halaman error (mis. tidak ada internet), bukan SAGI.";
    }
    if (!href || href === "about:blank")
      return "Diagnosis: jendela proyektor belum memuat SAGI (alamat kosong).";
    if (!new URL(href).hash.startsWith("#/projector"))
      return "Diagnosis: jendela proyektor menampilkan dashboard SAGI, bukan layar proyektor.";
    const probe = readProbe(output);
    if (!probe)
      return ready === "complete"
        ? "Diagnosis: SAGI tidak berjalan di jendela proyektor."
        : "Diagnosis: jendela proyektor masih memuat SAGI (internet lambat?).";
    const facts = [
      `versi ${probe.build}${probe.build === SAGI_BUILD ? "" : ` (di sini ${SAGI_BUILD})`}`,
      `terkirim ${probe.sent}`,
      `diterima ${probe.received}`,
      `BroadcastChannel ${probe.channel ? "ya" : "tidak"}`,
      `opener ${output.opener ? "ya" : "tidak"}`,
      `layar ${visible === "visible" ? "terlihat" : "tersembunyi"}`,
    ].join(", ");
    return probe.errors.length
      ? `Diagnosis: jendela proyektor error: ${probe.errors[0]} (${facts}).`
      : `Diagnosis: ${facts}.`;
  }
  publish(live: Live, seq: number) {
    this.authorized();
    this.live = structuredClone(live);
    this.seq = seq;
    // Before the projector window answered, keep its handshake status
    // (Membuka / Tidak merespons) instead of claiming a render is pending.
    if (this.output && !this.output.closed && this.nonce) {
      this.update({ status: "Menunggu render" });
      this.sendState();
    }
  }
  /**
   * The projector window's address. The build sits in the address, not only
   * in the #hash. Same copy of SAGI: only the #hash changes, so an open
   * projector window re-pairs in place and stays fullscreen. After SAGI
   * updated itself (this page reloaded, the projector window did not), the
   * address differs and the projector window loads again, so it never keeps
   * running the old copy (an old copy silently drops slides it cannot read).
   * `reload` adds a one-off value so the window always loads again.
   */
  private projectorUrl(reload = false) {
    const url = new URL(location.href);
    url.searchParams.set("build", SAGI_BUILD);
    if (reload) url.searchParams.set("load", uid().slice(0, 8));
    else url.searchParams.delete("load");
    url.hash = `/projector?${new URLSearchParams(this.pairing)}`;
    return url.href;
  }
  /** Load the projector window again (it did not answer). */
  private reloadOutput() {
    const output = this.output;
    if (!output || output.closed) return;
    this.lastSeen = Date.now();
    if (this.nonce) this.retired.add(this.nonce);
    this.nonce = "";
    const url = this.projectorUrl(true);
    try {
      output.location.replace(url);
    } catch {
      // Some error pages refuse; navigating the named window works there.
      window.open(url, PROJECTOR_WINDOW);
    }
  }
  open(screen?: ScreenChoice) {
    this.authorized();
    const url = new URL(this.projectorUrl());
    if (this.output && !this.output.closed) {
      this.output.focus();
      this.sendState();
      return;
    }
    const features = screen
      ? `popup,width=${screen.width},height=${screen.height},left=${screen.left},top=${screen.top}`
      : "popup,width=1280,height=720";
    // One fixed window name: after this page reloads, opening again finds
    // the projector window that is still open (on the projector screen) and
    // re-pairs it in place through its address, instead of a new window.
    const output = window.open(url.href, PROJECTOR_WINDOW, features);
    if (!output) {
      this.update({
        status: "Error",
        error: "Popup diblokir. Izinkan popup untuk SAGI lalu coba lagi.",
      });
      return;
    }
    this.output = output;
    this.lastSeen = Date.now();
    this.reloads = 0;
    this.update({ status: "Membuka", error: "", ack: -1 });
  }
  hasOpenOutput() {
    return !!this.output && !this.output.closed;
  }
  retire() {
    this.authorized();
    this.output?.close();
    if (this.hasOpenOutput())
      throw new Error("Tutup projector window sebelum melanjutkan.");
    clearInterval(this.timer);
    this.transport?.close();
    this.transport = null;
    this.output = null;
    this.live = null;
    this.seq = 0;
    this.nonce = "";
    this.retired.clear();
    Object.assign(this.pairing, { session: uid(), epoch: uid(), pair: uid() });
    this.update({
      status: "Belum dibuka",
      ack: -1,
      fullscreen: false,
      error: "",
    });
    this.start();
  }
  /** Re-sync the projector window, or open it (on `screen`) when closed. */
  reconnect(screen?: ScreenChoice) {
    this.authorized();
    if (!this.output || this.output.closed) {
      this.open(screen);
      return;
    }
    // A window that never answered, or stopped answering, gets loaded again:
    // re-sending the slide to it would change nothing.
    if (!this.nonce || this.state.status === "Tidak merespons") {
      this.reloads = 0;
      this.reloadOutput();
      this.update({ status: "Membuka", error: "", ack: -1 });
      return;
    }
    this.update({ status: "Menunggu render", error: "" });
    this.sendState();
  }
  fullscreen() {
    this.authorized();
    if (!this.output || this.output.closed)
      throw new Error("Buka projector window terlebih dahulu.");
    this.output.focus();
    if (this.nonce) this.transport?.send(this.message("FULLSCREEN_REQUEST"));
    this.update({
      error: "Jika browser menolak, klik Fullscreen di jendela proyektor.",
    });
  }
}
export async function listScreens(
  onChange?: (choices: ScreenChoice[]) => void,
  signal?: AbortSignal,
): Promise<ScreenChoice[]> {
  const candidate = window as Window & {
    getScreenDetails?: () => Promise<
      EventTarget & {
        screens: {
          label: string;
          availLeft: number;
          availTop: number;
          availWidth: number;
          availHeight: number;
          isPrimary?: boolean;
          isInternal?: boolean;
        }[];
      }
    >;
  };
  if (!candidate.getScreenDetails)
    throw new Error(
      "Pemilihan layar tidak didukung. Pindahkan jendela secara manual.",
    );
  const details = await candidate.getScreenDetails();
  const choices = () =>
    details.screens.map((s, i) => ({
      label: s.label || `Layar ${i + 1}`,
      left: s.availLeft,
      top: s.availTop,
      width: s.availWidth,
      height: s.availHeight,
      isPrimary: s.isPrimary,
      isInternal: s.isInternal,
    }));
  if (onChange && !signal?.aborted)
    details.addEventListener("screenschange", () => onChange(choices()), {
      signal,
    });
  return choices();
}
