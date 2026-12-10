import { useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useHuntStore } from "../sessions/hunt.store";
import { SESSION_AREA_ATTRIBUTE, SessionSidebar } from "../sessions/SessionSidebar";
import { NewSessionView } from "../sessions/NewSessionView";
import { useStartRepoPath } from "../sessions/start-repo-path.hook";
import { useShowSessionRequests } from "../sessions/show-session.hook";
import { useSessionNotifications } from "../sessions/session-notifications.hook";
import { ChatPanel } from "../chat/ChatPanel";
import { CHANGE_LIST_MIN_WIDTH, DiffPanel } from "../diff/DiffPanel";
import { GitPanel } from "../git/GitPanel";
import { ArchitecturePanel } from "../graph/ArchitecturePanel";
import { IdePanel } from "../ide/IdePanel";
import { PullRequestPanel } from "../review/PullRequestPanel";
import { useReviewCommentTotal } from "../review/review-comments.hook";
import { keepDiffWindowWarm } from "../diff/diff-window.utils";
import { keepGuardrailsWindowWarm } from "../guardrails/guardrails-window.utils";
import { keepSettingsWindowWarm } from "../settings/settings-window.utils";
import { keepEditorWindowWarm, openInEditorWindow } from "../ide/editor-window.utils";
import { FileSearchPopup, useFileSearchShortcut } from "../ide/search/FileSearchDialog";
import { FindInFilesPopup, useFindInFilesShortcut, type FindInFilesRequest } from "../ide/search/FindInFilesDialog";
import { EMPTY_IDE_SESSION, useIdeStore } from "../ide/ide.store";
import {
  PANE_TOGGLE_ROW,
  PaneRail,
  PaneSeparator,
  PaneToggle,
  Panel,
  PersistentGroup,
  PUSH_INSTEAD_OF_COLLAPSE,
  RAIL_SIZE,
  runPaneToggle,
  useGroupRef,
  usePanelRef,
} from "../ui/ResizablePanes";
import { ChecksPanel } from "../checks/ChecksPanel";
import { isAnyCheckRunning } from "../checks/checks.utils";
import type { ChecksStatus } from "../checks/checks.types";
import { DesktopPanel } from "../desktop/DesktopPanel";
import { useAppPages } from "../preview/app-pages.hook";
import { PreviewPanel } from "../preview/PreviewPanel";
import type { PreviewPhase } from "../preview/vibe-preview.utils";
import { browserButtonTitle, remoteAppPages } from "../preview/app-pages.utils";
import { keepPopupWindowsWarm } from "../ui/detached-popup.utils";
import { usePopupRequest } from "../ui/popup-request.hook";
import { useChecksStore } from "../checks/checks.store";
import { usePreviewStore } from "../preview/preview.store";
import { NO_SESSION_WINDOWS, useTerminalStore } from "../terminal/terminals.store";
import { rememberEditors, useRightTab, useSessionViewStore, type RightTab } from "../sessions/inspector.store";
import { hasInspectorTab } from "../sessions/inspector.utils";
import { useControlCommands } from "../control/control-commands.hook";
import { useScriptRunRequests } from "../terminal/script-runs.hook";
import { useDiagramFileRequests } from "../sessions/diagram-file-requests.hook";
import { TerminalPanel } from "../terminal/TerminalPanel";
import { FactoryPanel } from "../factory/FactoryPanel";
import { isTerminalActive } from "../terminal/terminal-tabs.utils";
import { HEADER_BAR } from "../ui/bars.constants";
import { TAB_BUTTON, TAB_INACTIVE } from "../ui/buttons.constants";
import { BranchIcon, CodeIcon, DiagramIcon, DiffIcon, FactoryIcon, GlobeIcon, Spinner, MonitorIcon, PullRequestIcon, TaskListIcon, TerminalIcon } from "../ui/Icons";
import { shortcutCommand } from "../ui/shortcuts.utils";
import { StatusToasts } from "../ui/StatusToasts";
import { TabButton, type TabDot } from "../ui/TabButton";
import { readPaneSizes } from "../ui/pane-sizes.utils";
import { restoreWindowBounds } from "../ui/window-bounds.utils";
import { useRememberWindowBounds } from "../ui/window-bounds.hook";
import { useAccountsSync, useAgentPreferencesSync, useAnnotationDelivery, useBackendEvents, usePaneStyles, useRemoteSettingsSync, useSettingsSync } from "./window-bootstrap.hook";
import { NoLocalWorktree } from "./NoLocalWorktree";
import { useVibePreview } from "./vibe-preview.hook";
import { useSettingsStore } from "../settings/settings.store";

/** How often the sidebar re-reads the gateway's listing, as often as the gateway's poller updates the agent states in it. */
const REMOTE_AGENT_POLL_MS = 30_000;
/** Narrowest open session list whose header row still fits the account switcher, the sync and settings buttons and "New". */
const SESSIONS_MIN_WIDTH = 240;
/** Narrowest open chat that fits the prompt box (`min-w-[400px]` plus its padding in `PromptInput`) without cutting it off. */
const CHAT_MIN_WIDTH = 480;
/** Narrowest inspector that keeps the diff tab's changelist at its minimum beside a viewer of the same width. */
const INSPECTOR_MIN_WIDTH = CHANGE_LIST_MIN_WIDTH * 2;
const PANE_TOGGLE_COMMANDS = ["app.toggleSessions", "app.toggleChat"] as const;
/** The pane group of the full window and the one of vibe mode, which remembers pane sizes of its own. */
const PANES_GROUP = "hunt-panes";
const VIBE_PANES_GROUP = "hunt-vibe-panes";

export function App() {
  /** Vibe mode: the window shows only the chat and the preview of the session's app (see `vibeMode` in settings/settings.store.ts). */
  const isVibeMode = useSettingsStore((state) => state.vibeMode);
  const refreshSessions = useHuntStore((state) => state.refreshSessions);
  const syncRemoteSessions = useHuntStore((state) => state.syncRemoteSessions);
  const loadAllChats = useHuntStore((state) => state.loadAllChats);
  const hasRemoteSessions = useHuntStore((state) => state.sessions.some((session) => session.remote));
  const activeSessionId = useHuntStore((state) => state.activeSessionId);
  const draft = useHuntStore((state) => state.draft);
  /** Whether the active session's worktree exists here; a remote session adopted from its VM gets one with its first sync. */
  const hasActiveWorktree = useHuntStore((state) => state.sessions.find((session) => session.id === state.activeSessionId)?.hasLocalWorktree ?? false);
  /**
   * The active session is still being created and its record is not stored yet, so it has no worktree: the inspector
   * and the file search wait. The backend stores the record once the worktree exists and before its agent starts;
   * the placeholder listed until then reports no worktree.
   */
  const isCreatingActive = useHuntStore((state) => Boolean(state.activeSessionId && state.creatingIds.includes(state.activeSessionId))) && !hasActiveWorktree;
  /** The VM the active session runs on; it adds the Desktop tab, and puts the Terminal tab on the VM. */
  const activeRemoteInstance = useHuntStore((state) => state.sessions.find((session) => session.id === state.activeSessionId)?.remote?.vm.instance ?? null);
  /** Whether the active session reviews a pull request; only then does the PR Description tab show. */
  const isReviewingPullRequest = useHuntStore((state) => Boolean(state.sessions.find((session) => session.id === state.activeSessionId)?.pullRequest));
  /** Whether the active session is one of the swf poller; only then does the Factory tab show. */
  const isFactory = useHuntStore((state) => state.sessions.find((session) => session.id === state.activeSessionId)?.mode === "swf");
  /**
   * The session whose Terminal tab the active session shows: the root session of its family. A sub session shares its
   * session's worktree, tmux server and, for a remote session, VM, so both show one panel, which stays mounted between them.
   */
  const terminalSessionId = useHuntStore((state) => state.sessions.find((session) => session.id === state.activeSessionId)?.parentId ?? state.activeSessionId);
  /** The VM the apps of the active session's family run on, which a sub session of a remote session has none of its own for; "Browser" opens their previews. */
  const familyRemoteInstance = useHuntStore((state) => state.sessions.find((session) => session.id === terminalSessionId)?.remote?.vm.instance ?? null);
  const activePreviewStatus = usePreviewStore((state) => (terminalSessionId && state.previews[terminalSessionId]?.status) || null);
  const activeWindows = useTerminalStore((state) => (terminalSessionId && state.windows[terminalSessionId]) || NO_SESSION_WINDOWS);
  /** A service or a process in a tmux window of the active session's family runs: a green dot marks the Terminal tab. */
  const isTerminalBusy = isTerminalActive(activePreviewStatus, activeWindows);
  /** The checks of the active session ran: a dot on the Checks tab, green while one runs, red when one failed. */
  const checksDot = useChecksStore((state) => checksTabDot((activeSessionId && state.checks[activeSessionId]?.status) || null));
  /** The session whose tab the inspector shows and remembers; none while the start view shows. */
  const shownSessionId = draft ? null : activeSessionId;
  /** The repository of the start view, whose checkout the Git tab shows while the start view of a top-level session does. */
  const startRepoPath = useStartRepoPath();
  const isStartView = !activeSessionId || Boolean(draft);
  const storedTab = useRightTab(shownSessionId);
  /** Review comments of the pull request the shown session reviews, drafts included; the Diff tab counts them. */
  const reviewCommentCount = useReviewCommentTotal(shownSessionId);
  const setTab = useSessionViewStore((state) => state.setTab);
  const setRightTab = (tab: RightTab) => setTab(shownSessionId, tab);
  const openFile = useIdeStore((state) => state.openFile);
  const openBrowser = useHuntStore((state) => state.openBrowser);
  /**
   * The frontend services of the shown session that run, on this Mac or, as the preview of its family's session says,
   * on its VM; "Browser" opens a tab for each and names them in its tooltip.
   */
  const localAppPages = useAppPages(shownSessionId && !familyRemoteInstance && !isVibeMode ? shownSessionId : null);
  const appPages = useMemo(() => (familyRemoteInstance ? remoteAppPages(activePreviewStatus) : localAppPages), [familyRemoteInstance, activePreviewStatus, localAppPages]);
  const ideLayout = useIdeStore((state) => (activeSessionId ? state.sessions[activeSessionId]?.layout : null) ?? EMPTY_IDE_SESSION.layout);
  const openPaths = useMemo(() => [...new Set(ideLayout.panes.flatMap((pane) => pane.tabs))], [ideLayout]);
  const fileSearch = usePopupRequest<null>();
  const mainGroup = useGroupRef();
  const sessionsPanel = usePanelRef();
  const chatPanel = usePanelRef();
  /** Collapsed panes shrink to a rail with the toggle that restores them; their content stays mounted but hidden. */
  // The session whose Chrome "Browser" is opening, which takes seconds for a new Chrome; its button shows a spinner meanwhile.
  const [openingBrowserId, setOpeningBrowserId] = useState<string | null>(null);
  const isOpeningBrowser = openingBrowserId !== null && openingBrowserId === shownSessionId;
  const [isSessionsCollapsed, setIsSessionsCollapsed] = useState(false);
  const [isChatCollapsed, setIsChatCollapsed] = useState(false);
  /**
   * Collapses or restores the session list. Collapsing gives its width to the chat; a collapsed chat refuses it, so
   * the inspector takes it instead (`collapse()` has recorded the width to restore by then).
   */
  const toggleSessions = () => {
    if (isSessionsCollapsed) {
      sessionsPanel.current?.expand();
      return;
    }
    sessionsPanel.current?.collapse();
    const layout = mainGroup.current?.getLayout();
    if (!layout || !isChatCollapsed || sessionsPanel.current?.isCollapsed()) return;
    mainGroup.current?.setLayout({ sessions: layout.chat, chat: layout.chat, inspector: layout.inspector + layout.sessions - layout.chat });
  };
  const toggleChat = () => (isChatCollapsed ? chatPanel.current?.expand() : chatPanel.current?.collapse());
  const sessionsToggle = <PaneToggle isOpen={!isSessionsCollapsed} name="sessions" shortcutId="app.toggleSessions" onToggle={toggleSessions} />;
  const chatToggle = <PaneToggle isOpen={!isChatCollapsed} name="chat" shortcutId="app.toggleChat" onToggle={toggleChat} />;
  const paneToggles = useRef({ toggleSessions, toggleChat, isVibeMode });
  paneToggles.current = { toggleSessions, toggleChat, isVibeMode };

  // ⌘1 / ⌘2 (keymap defaults) collapse or restore the session list and the chat like their toggles; vibe mode keeps the chat open.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const command = event.defaultPrevented ? null : shortcutCommand(event, PANE_TOGGLE_COMMANDS);
      if (!command || (command === "app.toggleChat" && paneToggles.current.isVibeMode)) return;
      event.preventDefault();
      runPaneToggle(command === "app.toggleSessions" ? paneToggles.current.toggleSessions : paneToggles.current.toggleChat);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  /** Find or Replace in Files, starting with the text that was selected in the editor (`null`: the last query). */
  const findInFiles = usePopupRequest<FindInFilesRequest>();
  const hasLocalWorktree = !isCreatingActive && hasActiveWorktree;
  /** Vibe mode has no editor to open a found file in. */
  const canSearchFiles = Boolean(activeSessionId) && !draft && hasLocalWorktree && !isVibeMode;
  /** Vibe mode previews the app of the shown session once its worktree is on this Mac; a session on a VM has no embedded preview. */
  const vibePreview = useVibePreview(isVibeMode && shownSessionId && !activeRemoteInstance && hasLocalWorktree ? shownSessionId : null);
  const previewPhase: PreviewPhase = vibePreview.phase ?? { kind: !shownSessionId ? "noSession" : activeRemoteInstance ? "remote" : "preparing" };

  // Vibe mode opens with the session list collapsed to its rail until the user has sized its panes.
  useEffect(() => {
    if (isVibeMode && !readPaneSizes(VIBE_PANES_GROUP)) {
      runPaneToggle(() => sessionsPanel.current?.collapse());
    }
  }, [isVibeMode, sessionsPanel]);
  /** A local session has no desktop, a session without a pull request no description, one not of the swf poller no factory; they show the diff instead. */
  const rightTab = hasInspectorTab(storedTab, { isOnVm: Boolean(activeRemoteInstance), isReviewingPullRequest, isFactory }) ? storedTab : "diff";

  // ⌘P / double shift: "Go to File" for the active session's worktree.
  useFileSearchShortcut(() => {
    if (canSearchFiles) {
      fileSearch.show(null);
    }
  });

  // ⇧⌘F / ⌥⌘R: "Find in Files" / "Replace in Files" for the active session's worktree.
  useFindInFilesShortcut((request) => {
    if (canSearchFiles) {
      findInFiles.show(request);
    }
  });

  // A popup left open ends with the session it searched, so it does not come back once the next one has a worktree.
  const closeFileSearch = fileSearch.close;
  const closeFindInFiles = findInFiles.close;
  useEffect(() => {
    if (!canSearchFiles) {
      closeFileSearch();
      closeFindInFiles();
    }
  }, [canSearchFiles, closeFileSearch, closeFindInFiles]);

  usePaneStyles();
  useSettingsSync();
  useAgentPreferencesSync();
  useRemoteSettingsSync();
  useAccountsSync();
  useBackendEvents();
  useAnnotationDelivery();
  useShowSessionRequests();
  useSessionNotifications();
  useScriptRunRequests();
  useDiagramFileRequests();
  useControlCommands();
  useRememberWindowBounds("main");

  // Each session's editor shows the tabs, carets and scroll positions it was left with, also after a restart.
  useEffect(() => rememberEditors(), []);

  // The window starts hidden (see tauri.conf.json) and appears once it has its remembered bounds; on first use it is
  // 1600 px wide (or as wide as the screen) and as tall as the screen.
  useEffect(() => {
    void restoreWindowBounds("main", { fillScreenByDefault: true }).finally(() => getCurrentWindow().show());
  }, []);

  // Every session's chat loads at start, so the sidebar shows what each agent is up to before a session is opened; the
  // remote sessions take the agent state the gateway recorded; the start view's list adopts further session VMs.
  useEffect(() => {
    void refreshSessions().then(loadAllChats);
    void syncRemoteSessions();
  }, [refreshSessions, syncRemoteSessions, loadAllChats]);

  // The agent states the gateway records change while Hunt runs; the marks of the remote sessions follow them.
  useEffect(() => {
    if (!hasRemoteSessions) return;
    const timer = window.setInterval(() => void syncRemoteSessions(), REMOTE_AGENT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [hasRemoteSessions, syncRemoteSessions]);

  // The push targets are the upstreams of the sessions' branches, which git in a terminal may change; they are read
  // again whenever the window comes back to the front.
  useEffect(() => {
    const refresh = () => void refreshSessions();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refreshSessions]);

  // The active session's editor window boots hidden, so ⌘click in the diff only has to show it (see ide/editor-window.utils.ts).
  useEffect(() => keepEditorWindowWarm(hasLocalWorktree ? activeSessionId : null), [activeSessionId, hasLocalWorktree]);

  // Likewise the guardrails window, so the "Guardrails" button in the chat header (shown for local sessions) only has to show it.
  const hasGuardrails = hasLocalWorktree && !activeRemoteInstance;
  useEffect(() => keepGuardrailsWindowWarm(hasGuardrails ? activeSessionId : null), [activeSessionId, hasGuardrails]);

  // A diff window boots hidden ahead of time, so a click on a changed file in the diagram only has to fill and show it (see diff/diff-window.utils.ts).
  useEffect(() => keepDiffWindowWarm(), []);

  // The settings window boots hidden too, so ⌘, and the gear button only have to show it (see settings/settings-window.utils.ts).
  useEffect(() => keepSettingsWindowWarm(), []);

  // The popup windows of the detached popups boot hidden as well, so the first ⇧⌘F or ⌘P only has to show one (see ui/detached-popup.utils.ts).
  useEffect(() => keepPopupWindowsWarm(), []);

  return (
    <>
      <PersistentGroup
        key={isVibeMode ? VIBE_PANES_GROUP : PANES_GROUP}
        id={isVibeMode ? VIBE_PANES_GROUP : PANES_GROUP}
        fillPane="inspector"
        groupRef={mainGroup}
        toggleOnlyPanes={{ sessions: SESSIONS_MIN_WIDTH, chat: CHAT_MIN_WIDTH }}
        className="h-full"
      >
        <Panel
          id="sessions"
          panelRef={sessionsPanel}
          onResize={() => setIsSessionsCollapsed(Boolean(sessionsPanel.current?.isCollapsed()))}
          defaultSize={SESSIONS_MIN_WIDTH}
          minSize={SESSIONS_MIN_WIDTH}
          maxSize={480}
          collapsible
          collapsedSize={RAIL_SIZE}
          collapsedThreshold={PUSH_INSTEAD_OF_COLLAPSE}
          className="flex bg-(--sidebar-bg)"
        >
          {isSessionsCollapsed ? <PaneRail>{sessionsToggle}</PaneRail> : null}
          <div className={isSessionsCollapsed ? "hidden" : "flex min-w-0 flex-1 animate-pane-in"}>
            <SessionSidebar collapseToggle={sessionsToggle} />
          </div>
        </Panel>
        <PaneSeparator />
        <Panel
          id="chat"
          panelRef={chatPanel}
          onResize={() => setIsChatCollapsed(Boolean(chatPanel.current?.isCollapsed()))}
          defaultSize={CHAT_MIN_WIDTH}
          minSize={CHAT_MIN_WIDTH}
          collapsible
          collapsedSize={RAIL_SIZE}
          collapsedThreshold={PUSH_INSTEAD_OF_COLLAPSE}
          className="flex bg-(--chat-bg)"
        >
          {isChatCollapsed ? <PaneRail headerClassName="border-b border-(--line)">{chatToggle}</PaneRail> : null}
          {/* `data-leading` marks the chat while only the session rail is left of it, so its header clears the traffic lights. */}
          <section {...{ [SESSION_AREA_ATTRIBUTE]: "" }} data-leading={isSessionsCollapsed || undefined} className={isChatCollapsed ? "hidden" : "relative flex min-w-0 flex-1 animate-pane-in flex-col"}>
            {/* Without an open session the chat pane shows the start view, so the first prompt or the choice of a repository creates a session right away. */}
            {activeSessionId && !draft ? (
              <ChatPanel sessionId={activeSessionId} />
            ) : (
              <NewSessionView key={draft?.parentId ?? ""} parentId={draft?.parentId ?? null} initialError={draft?.error} initialPrompt={draft?.prompt} />
            )}
            {isVibeMode ? null : <div className={`absolute top-12 right-3 ${PANE_TOGGLE_ROW}`}>{chatToggle}</div>}
          </section>
        </Panel>
        <PaneSeparator />
        <Panel id="inspector" minSize={INSPECTOR_MIN_WIDTH} className="flex">
          {isVibeMode ? (
            <PreviewPanel key={shownSessionId ?? ""} pages={vibePreview.pages} phase={previewPhase} onRestart={vibePreview.restart} />
          ) : (
            <aside className="flex min-w-0 flex-1 flex-col bg-(--surface-inspector)">
              <nav data-tauri-drag-region="" className={`${HEADER_BAR} gap-1 border-b border-(--line) px-2`}>
                <TabButton isActive={rightTab === "diff"} onClick={() => setRightTab("diff")} icon={<DiffIcon />} label="Diff" commentCount={reviewCommentCount} />
                <TabButton isActive={rightTab === "git"} onClick={() => setRightTab("git")} icon={<BranchIcon />} label="Git" />
                <TabButton isActive={rightTab === "editor"} onClick={() => setRightTab("editor")} icon={<CodeIcon className="size-3.5" />} label="Editor" />
                <TabButton isActive={rightTab === "graph"} onClick={() => setRightTab("graph")} icon={<DiagramIcon />} label="Architecture" />
                {isReviewingPullRequest ? (
                  <TabButton isActive={rightTab === "pullRequest"} onClick={() => setRightTab("pullRequest")} icon={<PullRequestIcon />} label="PR Description" />
                ) : null}
                {activeRemoteInstance ? (
                  <TabButton isActive={rightTab === "desktop"} onClick={() => setRightTab("desktop")} icon={<MonitorIcon />} label="Desktop" />
                ) : null}
                <TabButton
                  isActive={rightTab === "checks"}
                  onClick={() => setRightTab("checks")}
                  icon={<TaskListIcon className="size-3.5" />}
                  label="Checks"
                  dot={checksDot}
                />
                <TabButton
                  isActive={rightTab === "terminal"}
                  onClick={() => setRightTab("terminal")}
                  icon={<TerminalIcon />}
                  label="Terminal"
                  dot={isTerminalBusy ? PROCESS_RUNNING_DOT : null}
                />
                {isFactory ? <TabButton isActive={rightTab === "factory"} onClick={() => setRightTab("factory")} icon={<FactoryIcon />} label="Factory" /> : null}
                {shownSessionId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOpeningBrowserId(shownSessionId);
                      void openBrowser(shownSessionId).finally(() => setOpeningBrowserId((id) => (id === shownSessionId ? null : id)));
                    }}
                    disabled={isCreatingActive || isOpeningBrowser}
                    aria-busy={isOpeningBrowser}
                    title={browserButtonTitle(appPages, Boolean(familyRemoteInstance))}
                    className={`${TAB_BUTTON} gap-1.5 ${TAB_INACTIVE} disabled:cursor-default disabled:bg-transparent disabled:text-neutral-400 disabled:opacity-40`}
                  >
                    {isOpeningBrowser ? <Spinner className="size-3.5" /> : <GlobeIcon />}
                    Browser
                  </button>
                ) : null}
              </nav>
              <div className="min-h-0 flex-1">
                {isStartView && draft?.parentId ? (
                  <>
                    {/* The start view of a sub session works in its parent's worktree already: every tab shows the parent's panel, only the Diff is empty, since the sub session has not changed anything yet. */}
                    {rightTab === "diff" ? (
                      <p className="p-3 text-[13px] text-neutral-500">No changes.</p>
                    ) : rightTab === "git" ? (
                      <GitPanel key={`git:${draft.parentId}`} scope={{ kind: "session", id: draft.parentId }} />
                    ) : rightTab === "editor" ? (
                      <IdePanel sessionId={draft.parentId} />
                    ) : rightTab === "graph" ? (
                      <ArchitecturePanel key={`graph:${draft.parentId}`} sessionId={draft.parentId} />
                    ) : rightTab === "checks" ? (
                      <ChecksPanel key={`checks:${draft.parentId}`} sessionId={draft.parentId} />
                    ) : null}
                    <TerminalPanel key={`terminal:${draft.parentId}`} sessionId={draft.parentId} isVisible={rightTab === "terminal"} />
                  </>
                ) : isStartView && rightTab === "git" && startRepoPath ? (
                  <GitPanel key={`git:repo:${startRepoPath}`} scope={{ kind: "repo", path: startRepoPath }} />
                ) : null}
                {!activeSessionId || draft || isCreatingActive ? null : (
                  <>
                    {/* The panels are siblings of one fragment, so their keys carry the tab as well as the session: a shared key would keep React from removing a panel that another tab replaced. */}
                    {/* The Factory tab reads the pipeline's files pulled into the worktree and says itself when there are none, so it needs no worktree check. */}
                    {rightTab === "desktop" || rightTab === "terminal" || rightTab === "factory" ? null : activeRemoteInstance && !hasActiveWorktree ? (
                      <NoLocalWorktree sessionId={activeSessionId} />
                    ) : rightTab === "diff" ? (
                      <DiffPanel key={`diff:${activeSessionId}`} sessionId={activeSessionId} />
                    ) : rightTab === "git" ? (
                      <GitPanel key={`git:${activeSessionId}`} scope={{ kind: "session", id: activeSessionId }} />
                    ) : rightTab === "editor" ? (
                      <IdePanel sessionId={activeSessionId} />
                    ) : rightTab === "pullRequest" ? (
                      <PullRequestPanel key={`pullRequest:${activeSessionId}`} sessionId={activeSessionId} />
                    ) : rightTab === "checks" ? (
                      <ChecksPanel key={`checks:${activeSessionId}`} sessionId={activeSessionId} />
                    ) : (
                      <ArchitecturePanel key={`graph:${activeSessionId}`} sessionId={activeSessionId} />
                    )}
                    {isFactory && rightTab === "factory" ? <FactoryPanel key={`factory:${activeSessionId}`} sessionId={activeSessionId} /> : null}
                    {/* The desktop stays mounted while another tab shows, so switching tabs keeps its stream; another session ends it. */}
                    {activeRemoteInstance ? <DesktopPanel key={`desktop:${activeSessionId}`} sessionId={activeSessionId} isVisible={rightTab === "desktop"} /> : null}
                    {/* The terminal stays mounted while another tab or another session of the family shows, so switching keeps its connection; tmux keeps its processes running in any case. */}
                    <TerminalPanel key={`terminal:${terminalSessionId}`} sessionId={terminalSessionId ?? activeSessionId} isVisible={rightTab === "terminal"} />
                  </>
                )}
              </div>
            </aside>
          )}
        </Panel>
      </PersistentGroup>
      {fileSearch.request && canSearchFiles && activeSessionId ? (
        <FileSearchPopup
          sessionId={activeSessionId}
          openPaths={openPaths}
          revision={fileSearch.request.revision}
          onClose={fileSearch.close}
          onOpen={(path, line, column, inRightSplit) => {
            if (rightTab === "editor") {
              openFile(activeSessionId, path, { line, column, inRightSplit });
            } else {
              void openInEditorWindow(activeSessionId, { path, line, column, inRightSplit });
            }
          }}
        />
      ) : null}
      {findInFiles.request && canSearchFiles && activeSessionId ? (
        <FindInFilesPopup
          sessionId={activeSessionId}
          initialText={findInFiles.request.value.initialText}
          isReplace={findInFiles.request.value.isReplace}
          revision={findInFiles.request.revision}
          onClose={findInFiles.close}
          onOpen={(path, line, column, inRightSplit) => {
            if (rightTab === "editor") {
              openFile(activeSessionId, path, { line, column, inRightSplit });
            } else {
              void openInEditorWindow(activeSessionId, { path, line, column, inRightSplit });
            }
          }}
        />
      ) : null}
      <StatusToasts />
    </>
  );
}

const PROCESS_RUNNING_DOT: TabDot = { tone: "running", title: "A process runs" };
const CHECK_RUNNING_DOT: TabDot = { tone: "running", title: "A check runs" };
const CHECK_FAILED_DOT: TabDot = { tone: "failed", title: "A check failed" };

function checksTabDot(status: ChecksStatus | null): TabDot | null {
  if (isAnyCheckRunning(status)) return CHECK_RUNNING_DOT;
  return status?.runs.some((run) => run.state === "failed" && !status.outdated.includes(run.name)) ? CHECK_FAILED_DOT : null;
}
