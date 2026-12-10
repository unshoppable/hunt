import { useState } from "react";
import { HEADER_BAR } from "../ui/bars.constants";
import { ICON_BUTTON_SM, PRIMARY_BUTTON_MD } from "../ui/buttons.constants";
import { GlobeIcon, ReloadIcon, Spinner } from "../ui/Icons";
import { TabButton } from "../ui/TabButton";
import type { AppPage } from "./preview.types";
import type { PreviewPhase } from "./vibe-preview.utils";

/**
 * The right pane of vibe mode: the running app of the shown session, embedded, so the user sees at once what the agent
 * builds. `pages` are the frontend services of hunt.json that run, a tab each when there are several; without one the
 * pane says what `phase` it waits in, and `onRestart` starts the services again after they ended or failed to start.
 */
export function PreviewPanel({ pages, phase, onRestart }: { pages: readonly AppPage[]; phase: PreviewPhase; onRestart: () => void }) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  /** Counts the clicks on "Reload"; a new count loads the page again. */
  const [reloads, setReloads] = useState(0);
  const page = pages.find((candidate) => candidate.name === selectedName) ?? pages[0] ?? null;

  return (
    <aside className="flex min-w-0 flex-1 flex-col bg-(--surface-inspector)">
      <header data-tauri-drag-region="" className={`${HEADER_BAR} gap-1 border-b border-(--line) px-2`}>
        {pages.length > 1 ? (
          pages.map((candidate) => (
            <TabButton key={candidate.name} isActive={candidate === page} onClick={() => setSelectedName(candidate.name)} icon={<GlobeIcon />} label={candidate.name} />
          ))
        ) : (
          <span data-tauri-drag-region="" className="px-2 text-sm font-semibold">
            Preview
          </span>
        )}
        <span data-tauri-drag-region="" className="flex-1 self-stretch" />
        {page ? (
          <button type="button" onClick={() => setReloads((count) => count + 1)} title="Reload the preview" aria-label="Reload the preview" className={ICON_BUTTON_SM}>
            <ReloadIcon className="size-4" />
          </button>
        ) : null}
      </header>
      {/* The pane clips the frame (see .claude/rules/webview-gotchas.md); `preview-frame` lets a pane drag pass over it (index.css). */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {page ? (
          <iframe key={`${page.url}:${reloads}`} src={page.url} title={`Preview of ${page.name}`} allow="clipboard-read; clipboard-write" className="preview-frame size-full border-0 bg-white" />
        ) : (
          <PreviewNotice phase={phase} onRestart={onRestart} />
        )}
      </div>
    </aside>
  );
}

/** What the pane says while no page of the app runs, with "Start again" where a new start may help. */
function PreviewNotice({ phase, onRestart }: { phase: PreviewPhase; onRestart: () => void }) {
  const { title, text, isBusy, restartLabel } = describePhase(phase);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
      {isBusy ? <Spinner className="size-5 text-neutral-400" /> : null}
      <h2 className="text-lg font-medium text-neutral-100">{title}</h2>
      <p className="max-w-md text-sm leading-relaxed break-words text-neutral-400">{text}</p>
      {restartLabel ? (
        <button type="button" onClick={onRestart} className={`${PRIMARY_BUTTON_MD} mt-1`}>
          {restartLabel}
        </button>
      ) : null}
    </div>
  );
}

type Notice = { title: string; text: string; isBusy?: boolean; restartLabel?: string };

function describePhase(phase: PreviewPhase): Notice {
  switch (phase.kind) {
    case "ready":
    case "loading":
    case "starting":
      return { title: "Starting the app…", text: "It shows here as soon as it runs. The first start can take a minute.", isBusy: true };
    case "noPage":
      return {
        title: "Starting the app…",
        text: 'Everything the project starts is running, but nothing shows a page yet. If this stays, the project\'s hunt.json marks no service as "frontend": true.',
        isBusy: true,
      };
    case "noSession":
      return { title: "Your app shows here", text: "Describe in the chat what you want to build or change. The app appears here and updates while the work goes on." };
    case "preparing":
      return { title: "Getting ready…", text: "Hunt prepares a copy of the project for this session.", isBusy: true };
    case "remote":
      return { title: "No preview here yet", text: "This session runs on a remote machine. The preview shows the app of sessions that run on this Mac." };
    case "noServices":
      return {
        title: "No preview for this project yet",
        text: "The project does not say how its app is started, so there is nothing to show. Ask the agent to set up the app's services in hunt.json; the preview appears once they run.",
      };
    case "stopped":
      return {
        title: "The app stopped",
        text: `${phase.names.join(", ")} ended. Start it again, or tell the agent in the chat that the app stopped so it can fix the cause.`,
        restartLabel: "Start again",
      };
    case "failed":
      return { title: "The app could not be started", text: phase.message, restartLabel: "Try again" };
  }
}
