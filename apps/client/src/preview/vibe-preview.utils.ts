/** What the preview needs to know of a hunt.json service of a local session (`LocalService` in terminal/terminal.types.ts has it). */
export type ServiceRun = { name: string; state: "stopped" | "running" | "ended"; port: number | null; isListening: boolean };

/**
 * What the preview pane of vibe mode shows: the app (`ready`), or why not yet. `noSession` is the start view,
 * `preparing` a session that is still being created, `remote` a session on a VM, which has no embedded preview;
 * `loading` waits for the first read of the services, `starting` for a frontend to accept connections, `noPage` says
 * every service runs but none shows a page, `noServices` that hunt.json declares none, `stopped` names the services
 * that ended and `failed` carries what went wrong.
 */
export type PreviewPhase =
  | { kind: "ready" | "noSession" | "preparing" | "remote" | "loading" | "starting" | "noPage" | "noServices" }
  | { kind: "stopped"; names: string[] }
  | { kind: "failed"; message: string };

/**
 * The phase of a local session's preview from the number of its running app pages, its hunt.json services (`null`
 * until they are read) and the problem of reading or starting them. A running page wins over everything else: the
 * app shows even while another service is down.
 */
export function previewPhase(pageCount: number, services: readonly ServiceRun[] | null, problem: string | null): PreviewPhase {
  if (pageCount > 0) return { kind: "ready" };
  if (problem) return { kind: "failed", message: problem };
  if (!services) return { kind: "loading" };
  if (!services.length) return { kind: "noServices" };
  const ended = services.filter((service) => service.state === "ended");
  if (ended.length) return { kind: "stopped", names: ended.map((service) => service.name) };
  const isAllUp = services.every((service) => service.state === "running" && (service.port === null || service.isListening));
  return { kind: isAllUp ? "noPage" : "starting" };
}

/** Whether the services of a session that vibe mode shows for the first time need a start: one of them does not run. */
export function needsStart(services: readonly ServiceRun[]): boolean {
  return services.some((service) => service.state !== "running");
}
