import { useCallback, useEffect, useState } from "react";
import { useAppPages } from "../preview/app-pages.hook";
import type { AppPage } from "../preview/preview.types";
import { needsStart, previewPhase, type PreviewPhase } from "../preview/vibe-preview.utils";
import { useServicesStore } from "../terminal/services.store";
import { errorText } from "../ui/error-text.utils";

/** How often vibe mode asks which pages of the shown session's app run, so the preview appears soon after the app is up. */
const PAGES_POLL_MS = 1500;
/** How often the services are read again while no page runs: one that ended shows as stopped, new ones in hunt.json start. */
const SERVICES_POLL_MS = 2000;

/** The sessions whose services vibe mode started since Hunt launched; a service stopped later stays stopped until "Start again". */
const startedSessions = new Set<string>();

/**
 * The preview of vibe mode for the local session `sessionId` (`null`: none to preview, with no phase): its running app
 * pages and what the pane says without one. Hunt starts the services of the session's hunt.json itself, once per
 * session and launch, as soon as the file declares some, so a project whose agent only now writes them gets its
 * preview too; `restart` starts them again.
 */
export function useVibePreview(sessionId: string | null): { pages: AppPage[]; phase: PreviewPhase | null; restart: () => void } {
  const pages = useAppPages(sessionId, PAGES_POLL_MS);
  const read = useServicesStore((state) => (sessionId ? state.services[sessionId] : undefined));
  const refresh = useServicesStore((state) => state.refresh);
  const start = useServicesStore((state) => state.start);
  /** What the last start of a session's services ended with, until the next one. */
  const [failure, setFailure] = useState<{ sessionId: string; message: string } | null>(null);
  const services = read?.status?.services ?? null;
  const hasPages = pages.length > 0;

  const startServices = useCallback(
    (id: string) => {
      setFailure(null);
      start(id).catch((reason: unknown) => setFailure({ sessionId: id, message: errorText(reason) }));
    },
    [start],
  );

  useEffect(() => {
    if (!sessionId || hasPages) return;
    const load = () => {
      if (!document.hidden) {
        void refresh(sessionId);
      }
    };
    load();
    const timer = window.setInterval(load, SERVICES_POLL_MS);
    return () => window.clearInterval(timer);
  }, [sessionId, hasPages, refresh]);

  useEffect(() => {
    if (!sessionId || !services?.length || startedSessions.has(sessionId)) return;
    startedSessions.add(sessionId);
    if (needsStart(services)) {
      startServices(sessionId);
    }
  }, [sessionId, services, startServices]);

  const problem = (failure?.sessionId === sessionId ? failure.message : null) ?? read?.status?.problem ?? read?.error ?? null;
  return {
    pages,
    phase: sessionId ? previewPhase(pages.length, services, problem) : null,
    restart: () => {
      if (sessionId) {
        startServices(sessionId);
      }
    },
  };
}
