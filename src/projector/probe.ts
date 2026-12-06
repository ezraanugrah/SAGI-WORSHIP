/**
 * What the projector window reports about itself, for the operator window
 * to read directly (both are SAGI on the same address) when the projector
 * does not answer: which copy runs, what it sent and received, and the
 * errors it hit. Nothing here changes the presentation.
 */
export type ProjectorProbe = {
  build: string;
  /** Messages this window sent / received for its pairing. */
  sent: number;
  received: number;
  /** BroadcastChannel could be opened in this window. */
  channel: boolean;
  /** Script errors in this window, oldest first (at most 5). */
  errors: string[];
};
type WithProbe = Window & { __sagiProjector?: ProjectorProbe };

export function projectorProbe(): ProjectorProbe | undefined {
  return (window as WithProbe).__sagiProjector;
}

/** Start recording (projector window only), before SAGI renders. */
export function installProjectorProbe(build: string) {
  const probe: ProjectorProbe = {
    build,
    sent: 0,
    received: 0,
    channel: typeof BroadcastChannel === "function",
    errors: [],
  };
  (window as WithProbe).__sagiProjector = probe;
  const record = (message: string) => {
    if (probe.errors.length < 5) probe.errors.push(message.slice(0, 300));
  };
  window.addEventListener("error", (event) =>
    record(event.message || String(event.error ?? "error")),
  );
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason as { message?: string } | undefined;
    record(reason?.message ?? String(event.reason));
  });
  return probe;
}

/** The probe of another SAGI window (null if it has none or cannot be read). */
export function readProbe(target: Window): ProjectorProbe | null {
  try {
    return (target as WithProbe).__sagiProjector ?? null;
  } catch {
    return null;
  }
}
