import { create } from "zustand";
import { persist } from "zustand/middleware";
import { onViewStateChange, snapshotOf, useIdeStore, type IdeSnapshot } from "../ide/ide.store";
import { PaneLayout } from "../ide/pane-layout.value-object";

/**
 * Views of the inspector pane: the changelist diff, the built-in editor, the files the agent changes, the component diagram, the reviewed pull
 * request, the checks of hunt.json or the terminals, for a remote session also its VM's desktop, and for a session of
 * the swf poller the pipeline of its issue.
 */
export type RightTab = "diff" | "git" | "editor" | "liveEdits" | "graph" | "pullRequest" | "desktop" | "checks" | "terminal" | "factory";

/** The changelist's tabs; `review` exists only for a pull request under review. */
export type ChangeListTab = "changelist" | "shelf" | "review";

/** How the Diff tab lays out a file's changes. */
export type DiffMode = "split" | "unified";

/** How many files the Live Edits tab shows at once: one, two side by side or four as two by two. */
export type LiveEditTileCount = 1 | 2 | 4;

/** The commits the Git tab's log lists: those reachable from `reference` whose message or author contains `text`. */
export type GitLogFilter = { reference: string; text: string };

/**
 * What the inspector of a session showed when it was left: the tab, the file selected in the Diff tab with its layout
 * and whether unchanged lines are collapsed, the changelist's tab (stored under the parent session only, for it and its
 * sub sessions), the Editor tab's panes, the Live Edits tab's number of tiles, the Git tab's log filter, selected commit and file of that commit, the check
 * the Checks tab shows, the Terminal tab's active tab key and the run the Factory tab shows. Every window and
 * `hunt-client` read and set these here, so they hold also while the tab is not mounted.
 */
export type InspectorView = {
  tab?: RightTab;
  diffPath?: string | null;
  diffMode?: DiffMode;
  diffCollapsed?: boolean;
  changeListTab?: ChangeListTab;
  editor?: IdeSnapshot;
  liveEditTiles?: LiveEditTileCount;
  gitFilter?: GitLogFilter;
  gitCommit?: string | null;
  gitFile?: string | null;
  checksSelected?: string | null;
  terminalTab?: string | null;
  factoryRun?: number | null;
};

/** The fields of an inspector view that `updateView` sets; the tab, the changelist's tab and the editor have setters of their own. */
export type InspectorViewFields = Omit<InspectorView, "tab" | "changeListTab" | "editor">;

/** How many sessions' views are kept; the least recently changed fall off beyond this. */
export const SESSION_VIEW_LIMIT = 200;

/** The editors are stored once their changes rested this long. */
const EDITOR_SAVE_DELAY_MS = 500;

type SessionViewState = {
  /** By session id, least recently changed first. */
  views: Record<string, InspectorView>;
  /** The tab picked last; a session without a remembered tab shows it. */
  lastTab: RightTab;
  /** Picks `tab` for the session `sessionId`, or for the next session without one when `sessionId` is `null`. */
  setTab: (sessionId: string | null, tab: RightTab) => void;
  setDiffPath: (sessionId: string, path: string | null) => void;
  /** Picks the changelist's `tab` for the parent session `familyId` and its sub sessions. */
  setChangeListTab: (familyId: string, tab: ChangeListTab) => void;
  setEditor: (sessionId: string, editor: IdeSnapshot) => void;
  /** Sets the fields of `change` for the session `sessionId`; leaves the state as it is when they hold these values already. */
  updateView: (sessionId: string, change: InspectorViewFields) => void;
};

/** Whether every field of `change` holds the same value in `view`; objects are compared field by field. */
export function holdsFields(view: InspectorView | undefined, change: InspectorViewFields): boolean {
  return Object.entries(change).every(([key, value]) => {
    const current: unknown = view?.[key as keyof InspectorViewFields];
    if (value && typeof value === "object" && current && typeof current === "object") {
      return Object.entries(value).every(([field, fieldValue]) => (current as Record<string, unknown>)[field] === fieldValue);
    }
    return current === value;
  });
}

/** `views` with the entry of `sessionId` updated by `change` and moved to the end, cut to `SESSION_VIEW_LIMIT` entries. */
export function withSessionView(views: Record<string, InspectorView>, sessionId: string, change: Partial<InspectorView>): Record<string, InspectorView> {
  const { [sessionId]: current, ...others } = views;
  const kept = Object.entries(others).slice(-(SESSION_VIEW_LIMIT - 1));
  return Object.fromEntries([...kept, [sessionId, { ...current, ...change }]]);
}

/** An inspector view as storage holds it: its editor's layout is plain data until `mergeSessionViews` reads it. */
type StoredInspectorView = Omit<InspectorView, "editor"> & { editor?: Omit<IdeSnapshot, "layout"> & { layout: unknown } };

/** Layers the stored state over `current`, the layout of each stored editor read back into a `PaneLayout`. */
function mergeSessionViews(persisted: unknown, current: SessionViewState): SessionViewState {
  const stored = persisted as (Omit<Partial<SessionViewState>, "views"> & { views?: Record<string, StoredInspectorView> }) | undefined;
  if (!stored?.views) return { ...current, ...stored, views: current.views };
  const views = Object.entries(stored.views).map(([sessionId, { editor, ...view }]): [string, InspectorView] => [
    sessionId,
    editor ? { ...view, editor: { ...editor, layout: PaneLayout.fromStored(editor.layout) } } : view,
  ]);
  return { ...current, ...stored, views: Object.fromEntries(views) };
}

/**
 * The inspector of every session as it was left; survives restarts under `hunt-session-views`. Only the main window
 * writes it: every window holds its own copy, and a write stores the whole copy.
 */
export const useSessionViewStore = create<SessionViewState>()(
  persist(
    (set) => ({
      views: {},
      lastTab: "diff",
      setTab: (sessionId, tab) =>
        set((state) => ({ lastTab: tab, views: sessionId && state.views[sessionId]?.tab !== tab ? withSessionView(state.views, sessionId, { tab }) : state.views })),
      setDiffPath: (sessionId, path) =>
        set((state) => (state.views[sessionId]?.diffPath === path ? state : { views: withSessionView(state.views, sessionId, { diffPath: path }) })),
      setChangeListTab: (familyId, tab) =>
        set((state) => (state.views[familyId]?.changeListTab === tab ? state : { views: withSessionView(state.views, familyId, { changeListTab: tab }) })),
      setEditor: (sessionId, editor) => set((state) => ({ views: withSessionView(state.views, sessionId, { editor }) })),
      updateView: (sessionId, change) =>
        set((state) => (holdsFields(state.views[sessionId], change) ? state : { views: withSessionView(state.views, sessionId, change) })),
    }),
    { name: "hunt-session-views", merge: mergeSessionViews },
  ),
);

/** The tab the inspector shows for `sessionId`. */
export function useRightTab(sessionId: string | null): RightTab {
  return useSessionViewStore((state) => (sessionId && state.views[sessionId]?.tab) || state.lastTab);
}

/**
 * Brings the stored editor of every session back into the ide store and stores each change of a session's panes or of
 * their caret and scroll positions from then on. The main window calls it once; returns the function that stops it.
 */
export function rememberEditors(): () => void {
  const { restoreSession } = useIdeStore.getState();
  for (const [sessionId, view] of Object.entries(useSessionViewStore.getState().views)) {
    if (view.editor) {
      restoreSession(sessionId, view.editor);
    }
  }

  const changedIds = new Set<string>();
  let timer: number | null = null;
  const save = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
    timer = null;
    const { sessions } = useIdeStore.getState();
    const { setEditor } = useSessionViewStore.getState();
    for (const sessionId of changedIds) {
      const session = sessions[sessionId];
      if (session) {
        setEditor(sessionId, snapshotOf(sessionId, session));
      }
    }
    changedIds.clear();
  };
  const noteChange = (sessionId: string) => {
    changedIds.add(sessionId);
    timer ??= window.setTimeout(save, EDITOR_SAVE_DELAY_MS);
  };

  const stopLayouts = useIdeStore.subscribe((state, previous) => {
    for (const [sessionId, session] of Object.entries(state.sessions)) {
      const before = previous.sessions[sessionId];
      if (session.layout !== before?.layout || session.activePaneId !== before.activePaneId) {
        noteChange(sessionId);
      }
    }
  });
  const stopViewStates = onViewStateChange(noteChange);
  window.addEventListener("beforeunload", save);
  return () => {
    stopLayouts();
    stopViewStates();
    window.removeEventListener("beforeunload", save);
    save();
  };
}
