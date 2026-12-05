import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { commands } from "../ipc/commands";
import type { FileDiff } from "../diff/diff.types";
import type { Commit, CommitDetails, GitRef, GitScope, RefList } from "./git.types";
import { useHuntStore } from "../sessions/hunt.store";
import { useSessionViewStore, type GitLogFilter, type InspectorViewFields } from "../sessions/inspector.store";
import { reportFailure, reportSuccess } from "../ui/status-toasts.store";
import { remoteOf } from "../sessions/remote/remote-session.utils";
import { useSettingsStore } from "../settings/settings.store";
import { PaneSeparator, PaneToggle, Panel, PersistentGroup, PUSH_INSTEAD_OF_COLLAPSE, RAIL_SIZE, usePanelRef } from "../ui/ResizablePanes";
import { CodeDiffEditor } from "../diff/CodeDiffEditor";
import { monacoLanguage } from "../editor/language-id.utils";
import { SplitDiffView } from "../diff/SplitDiffView";
import { openInEditorWindow } from "../ide/editor-window.utils";
import { SECONDARY_BUTTON_XS } from "../ui/buttons.constants";
import { confirmDestructive } from "../ui/confirm.utils";
import { useLoad } from "../ui/load.hook";
import { errorText } from "../ui/error-text.utils";
import { BUSY_LABELS, branchActions, localBranchesWithoutOrigin, originBranchName, type BranchAction } from "./branch-actions.utils";
import { refsByAuthors } from "./ref-authors.utils";
import { CompareBranchDialog, PushTargetDialog, RenameBranchDialog, UpstreamDialog } from "./BranchDialogs";
import { CommitFiles } from "./CommitFiles";
import { CommitLog } from "./CommitLog";
import { GitMenu, type GitMenuEntry } from "./GitMenu";
import { RefTree } from "./RefTree";
import { ResetDialog } from "./ResetDialog";

/** Commits one page of the log loads; scrolling near the end loads the next. A selected commit beyond the first page gives way to the newest one. */
export const LOG_PAGE_SIZE = 500;

/** Narrowest width of the open commit pane (files, details and diff); narrower, it collapses to its rail. */
const COMMIT_MIN_WIDTH = 240;

/** The filter the log starts with: the history of `branch` (every ref when empty), no text. */
export function defaultLogFilter(branch: string): GitLogFilter {
  return { reference: branch, text: "" };
}

/** The Git tab's log filter, selected commit and the selected file of that commit, by its path. */
type GitSelection = { filter: GitLogFilter; commit: string | null; file: string | null };

type GitSelectionChange = Pick<InspectorViewFields, "gitFilter" | "gitCommit" | "gitFile">;

/**
 * The selection of the Git tab and the function that changes it: a session's lives in its inspector view, so that
 * `hunt-client git` reads and sets it also while the tab is not mounted; a repository's checkout (`sessionId` null)
 * keeps its own in the panel. The log starts on `branch`.
 */
function useGitSelection(sessionId: string | null, branch: string): [GitSelection, (change: GitSelectionChange) => void] {
  const storedFilter = useSessionViewStore((state) => (sessionId ? state.views[sessionId]?.gitFilter : undefined));
  const storedCommit = useSessionViewStore((state) => (sessionId ? state.views[sessionId]?.gitCommit : null) ?? null);
  const storedFile = useSessionViewStore((state) => (sessionId ? state.views[sessionId]?.gitFile : null) ?? null);
  const updateView = useSessionViewStore((state) => state.updateView);
  const startFilter = useMemo(() => defaultLogFilter(branch), [branch]);
  const [local, setLocal] = useState<GitSelection>(() => ({ filter: startFilter, commit: null, file: null }));
  const selection = useMemo(
    () => (sessionId ? { filter: storedFilter ?? startFilter, commit: storedCommit, file: storedFile } : local),
    [sessionId, storedFilter, startFilter, storedCommit, storedFile, local],
  );
  const change = useCallback(
    (change: GitSelectionChange) => {
      if (sessionId) {
        updateView(sessionId, change);
        return;
      }
      setLocal((current) => ({
        filter: change.gitFilter ?? current.filter,
        commit: change.gitCommit === undefined ? current.commit : change.gitCommit,
        file: change.gitFile === undefined ? current.file : change.gitFile,
      }));
    },
    [sessionId, updateView],
  );
  return [selection, change];
}

/**
 * The context menu of a commit in the log: resets the local branch `branch` to it (`null` while a remote branch or tag
 * is picked), or compares the session's worktree against it; `diffBlocked` says why the session cannot, `null` when it can.
 */
function commitMenuEntries(branch: string | null, diffBlocked: string | null): GitMenuEntry<"reset" | "diff">[] {
  const resetBlocked = branch ? null : "Pick a local branch in the branch tree to reset it";
  return [
    { kind: "reset", label: `Reset ${branch ?? "Branch"} to Here…`, disabledReason: resetBlocked, isDanger: false, startsGroup: false },
    { kind: "diff", label: "Diff to Latest Commit", disabledReason: diffBlocked, isDanger: false, startsGroup: false },
  ];
}

/**
 * The Git tab: the branch tree, the commit log of `scope` with its graph, and the selected commit's files, details and
 * the diff of the selected file. For a session the log starts on its own branch, so its commits show on top of the
 * branch they will be pushed to, and reloads after every turn of the agent and every local write (`editVersion`),
 * since both may commit; a repository's checkout, shown while no session is active, reloads after the tab's own
 * actions and can check branches out. A new filter selects its newest commit, so a click on a branch shows its head
 * and that commit's files; a right click on a commit offers to reset the local branch picked in the tree to it, the
 * checked-out one while none is picked.
 */
export function GitPanel({ scope }: { scope: GitScope }) {
  const sessionId = scope.kind === "session" ? scope.id : null;
  /** Identifies the scope in load keys; the panel is remounted for another scope. */
  const scopeKey = scope.kind === "session" ? scope.id : scope.path;
  const editVersion = useHuntStore((state) => (sessionId ? (state.chats[sessionId]?.editVersion ?? 0) : 0));
  const noteWorktreeChanged = useHuntStore((state) => state.noteWorktreeChanged);
  /** Counts the changes the tab made to a repository's checkout, which has no session to count them. */
  const [repoVersion, setRepoVersion] = useState(0);
  const version = sessionId ? editVersion : repoVersion;
  const sessions = useHuntStore((state) => state.sessions);
  const session = sessions.find((candidate) => candidate.id === sessionId) ?? null;
  const repoPath = session?.repoPath ?? (scope.kind === "repo" ? scope.path : null);
  /** Why the menu cannot check a branch out: a session works on its branch, also one working in the repository's checkout. */
  const checkoutBlocked = useMemo(() => {
    if (session) return session.workspace === "checkout" ? "The session works in this checkout" : "The session's worktree is bound to its branch";
    const holder = sessions.find((candidate) => candidate.workspace === "checkout" && candidate.repoPath === repoPath && !candidate.parentId);
    return holder ? `The session "${holder.title}" works in this checkout` : null;
  }, [session, sessions, repoPath]);
  /** Why "Diff to Latest Commit" and a branch's "Compare" cannot run: they set the diff base of a session, which a pull request review keeps on its merge base. */
  const diffBlocked = !session ? "Only a session has a changelist to compare" : session.pullRequest ? "The session reviews a pull request and compares against its merge base" : null;
  const setRightTab = useSessionViewStore((state) => state.setTab);
  const setChangeListTab = useSessionViewStore((state) => state.setChangeListTab);
  const remote = session ? remoteOf(session, sessions) : null;
  /** The session's own branch and the branch on `origin` a push of it lands on; `null` without a session or local worktree. */
  const pushes = useMemo(() => (session?.pushTarget ? { branch: session.branch, target: session.pushTarget } : null), [session]);
  const [menu, setMenu] = useState<{ ref: GitRef; x: number; y: number } | null>(null);
  const [commitMenu, setCommitMenu] = useState<{ commit: Commit; x: number; y: number } | null>(null);
  /** The commit the reset dialog resets `resetBranch` to; `null` while the dialog is closed. */
  const [resetTarget, setResetTarget] = useState<Commit | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [isRetargeting, setIsRetargeting] = useState(false);
  /** The local branch whose upstream the upstream dialog changes; `null` while the dialog is closed. */
  const [upstreamBranch, setUpstreamBranch] = useState<GitRef | null>(null);
  /** Whether the dialog that picks the branch to compare the session with is open. */
  const [isPickingCompareTarget, setIsPickingCompareTarget] = useState(false);
  /** What the running branch action is, shown in the branch tree's header; `null` while none runs. */
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const commitPanel = usePanelRef();
  /** A collapsed commit pane shrinks to a rail with the toggle that restores it, so the log takes its width. */
  const [isCommitCollapsed, setIsCommitCollapsed] = useState(false);
  const toggleCommit = () => (isCommitCollapsed ? commitPanel.current?.expand() : commitPanel.current?.collapse());
  const commitToggle = <PaneToggle isOpen={!isCommitCollapsed} name="commit files" collapsesTo="right" onToggle={toggleCommit} />;
  const authors = useSettingsStore((state) => state.gitAuthorFilter);
  const setAuthors = useSettingsStore((state) => state.setGitAuthorFilter);
  const diffFontSize = useSettingsStore((state) => state.panes.diff.fontSize);
  const diffLineHeight = useSettingsStore((state) => state.panes.diff.lineHeight);
  const diffFontFamily = useSettingsStore((state) => state.panes.diff.fontFamily);
  const [refs, setRefs] = useState<RefList | null>(null);
  const [selection, changeSelection] = useGitSelection(sessionId, session?.branch ?? "");
  const { filter, commit: selectedId } = selection;
  const [commits, setCommits] = useState<Commit[]>([]);
  /** Whether the last page was full, so there may be more commits to load. */
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [details, setDetails] = useState<CommitDetails | null>(null);
  /** The selected file of the selected commit, once that commit's details have loaded. */
  const selectedFile = useMemo(
    () => (selection.file && details?.id === selectedId ? (details.files.find((file) => file.path === selection.file) ?? null) : null),
    [selection.file, details, selectedId],
  );
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the loaded commits belong to; a page that arrives for another key is dropped. */
  /**
   * The local branch a reset from the log moves and whether a worktree has it checked out: the one picked in the branch
   * tree, the checked-out one (`HEAD` when detached) while none is; `null` while a remote branch or tag is picked.
   */
  const resetBranch = useMemo(() => {
    if (!filter.reference) return refs ? { name: refs.head, isCheckedOut: true } : null;
    const ref = refs?.refs.find((candidate) => candidate.kind === "local" && candidate.name === filter.reference);
    return ref ? { name: ref.name, isCheckedOut: ref.worktreePath !== null } : null;
  }, [filter.reference, refs]);
  const logKey = `${scopeKey}\n${filter.reference}\n${filter.text}\n${version}`;
  const logKeyRef = useRef(logKey);
  logKeyRef.current = logKey;
  /** The filter whose commits the log shows; the first page of another one selects its newest commit. */
  const shownFilterRef = useRef(`${filter.reference}\n${filter.text}`);

  const setFilter = (next: GitLogFilter) => changeSelection({ gitFilter: next });
  /** Selects the commit `id`, which deselects the file of the one selected before. */
  const selectCommit = (id: string | null) => {
    if (id !== selectedId) {
      changeSelection({ gitCommit: id, gitFile: null });
    }
  };

  useLoad(
    () => commands.gitRefs(scope),
    { onValue: setRefs, onError: (reason) => setError(errorText(reason)) },
    [scopeKey, version],
  );

  // The first page loads for every filter and after every change of the history; later pages append below.
  useLoad(
    () => {
      setIsLoading(true);
      return commands.gitLog(scope, { ...filter, skip: 0, limit: LOG_PAGE_SIZE });
    },
    {
      onValue: (page) => {
        setIsLoading(false);
        setCommits(page);
        setHasMore(page.length === LOG_PAGE_SIZE);
        setError(null);
        // A new filter selects its newest commit; otherwise the selection holds while the page has it.
        const filterKey = `${filter.reference}\n${filter.text}`;
        const isNewFilter = shownFilterRef.current !== filterKey;
        shownFilterRef.current = filterKey;
        const isKept = !isNewFilter && page.some((commit) => commit.id === selectedId);
        selectCommit(isKept ? selectedId : (page[0]?.id ?? null));
      },
      onError: (reason) => {
        setIsLoading(false);
        setError(errorText(reason));
      },
    },
    [logKey],
  );

  const loadMore = useCallback(() => {
    if (!hasMore || isLoading || isLoadingMore) return;
    const key = logKeyRef.current;
    setIsLoadingMore(true);
    commands
      .gitLog(scope, { ...filter, skip: commits.length, limit: LOG_PAGE_SIZE })
      .then((page) => {
        if (logKeyRef.current !== key) return;
        setCommits((current) => [...current, ...page]);
        setHasMore(page.length === LOG_PAGE_SIZE);
      })
      .catch((reason) => setError(errorText(reason)))
      .finally(() => setIsLoadingMore(false));
  }, [hasMore, isLoading, isLoadingMore, scope, filter, commits.length]);

  useEffect(() => {
    setDiff(null);
    if (!selectedId) {
      setDetails(null);
    }
  }, [selectedId]);

  useLoad(
    () => commands.gitCommit(scope, selectedId ?? ""),
    { onValue: setDetails, onError: (reason) => setError(errorText(reason)) },
    [scopeKey, selectedId, version],
    { isEnabled: !!selectedId },
  );

  useLoad(
    () => commands.gitCommitFileDiff(scope, selectedId ?? "", selectedFile?.path ?? "", selectedFile?.oldPath ?? null),
    { onValue: setDiff, onError: (reason) => setError(errorText(reason)) },
    [scopeKey, selectedId, selectedFile?.path, selectedFile?.oldPath],
    { isEnabled: !!selectedId && !!selectedFile },
  );

  const selectedCommit = useMemo(() => commits.find((commit) => commit.id === selectedId) ?? null, [commits, selectedId]);
  const unpushed = useMemo(() => new Set(refs?.unpushed ?? []), [refs]);
  const localBranches = useMemo(() => new Set((refs?.refs ?? []).filter((ref) => ref.kind === "local").map((ref) => ref.name)), [refs]);
  const menuActions = useMemo(() => (menu ? branchActions(menu.ref, { head: refs?.head ?? "HEAD", pushes, isRemoteSession: !!remote, isPollerSession: remote?.origin === "swf", checkoutBlocked, compareBlocked: diffBlocked }) : []),
    [menu, refs, pushes, remote, checkoutBlocked, diffBlocked],
  );
  /**
   * Local branches origin lacks that no session of the repository has checked out, which the branch tree's button
   * deletes; while the tree is narrowed to authors, only theirs.
   */
  const prunable = useMemo(() => {
    if (!refs || !repoPath) return [];
    const kept = new Set([refs.head, ...sessions.filter((candidate) => candidate.repoPath === repoPath).map((candidate) => candidate.branch)]);
    const shown = new Set(refsByAuthors(refs.refs, authors).map((ref) => ref.name));
    return localBranchesWithoutOrigin(refs.refs, kept).filter((name) => shown.has(name));
  }, [refs, repoPath, sessions, authors]);
  /** The branches of origin a push could land on, without the `origin/` prefix. */
  const originBranches = useMemo(() => (refs?.refs ?? []).map((ref) => (ref.kind === "remote" ? originBranchName(ref.name) : null)).filter((name): name is string => !!name), [refs]);

  /** Reloads every view of the scope: a session's through its `editVersion`, a repository's checkout in this tab. */
  const refresh = () => {
    if (sessionId) {
      noteWorktreeChanged(sessionId);
    } else {
      setRepoVersion((current) => current + 1);
    }
  };

  /**
   * Compares the session and its sub sessions against `reference` (a commit, or a branch as it stands now) and shows
   * the result: the changelist of the Diff tab then lists every difference to that commit, committed or not, as after
   * a soft reset to it; the branch keeps its commits.
   */
  const compareAgainst = async (reference: string) => {
    if (!session) return;
    try {
      await commands.setDiffBase(session.id, reference);
      setChangeListTab(session.parentId ?? session.id, "changelist");
      setRightTab(session.id, "diff");
      refresh();
    } catch (reason) {
      reportFailure(errorText(reason));
    }
  };

  /** Runs the Git command of `action` on the branch `ref` and reports its outcome; a success reloads every view of the scope. */
  const runAction = async (ref: GitRef, action: BranchAction) => {
    if (action.kind === "rename") {
      setRenaming(ref.name);
      return;
    }
    if (action.kind === "retarget") {
      setIsRetargeting(true);
      return;
    }
    if (action.kind === "changeUpstream") {
      setUpstreamBranch(ref);
      return;
    }
    if (action.kind === "compare") {
      // The checked-out branch is what gets compared: it asks for the other side.
      if (ref.name === refs?.head) {
        setIsPickingCompareTarget(true);
      } else {
        await compareAgainst(ref.name);
      }
      return;
    }
    setBusyLabel(BUSY_LABELS[action.kind]);
    try {
      const done = await performAction(scope, ref, action);
      if (done) {
        reportSuccess(done);
        refresh();
      }
    } catch (reason) {
      reportFailure(errorText(reason));
    } finally {
      setBusyLabel(null);
    }
  };

  /** Fetches every branch of origin and reports the outcome; a success reloads the branch tree and the log. */
  const fetchOrigin = async () => {
    setBusyLabel(BUSY_LABELS.fetch);
    try {
      await commands.gitFetchOrigin(scope);
      reportSuccess("Fetched origin");
      refresh();
    } catch (reason) {
      reportFailure(errorText(reason));
    } finally {
      setBusyLabel(null);
    }
  };

  /** Deletes every prunable branch after one confirmation that lists them; branches git refuses to delete are reported. */
  const pruneBranches = async () => {
    const count = prunable.length;
    const message = `Delete ${count} local ${count === 1 ? "branch" : "branches"} without a branch on origin?\n\n${prunable.join("\n")}\n\nCommits only these branches have are lost.`;
    if (!(await confirmDestructive(message))) return;
    setBusyLabel(BUSY_LABELS.delete);
    const failures: string[] = [];
    for (const branch of prunable) {
      try {
        await commands.gitDeleteBranch(scope, branch, true);
      } catch (reason) {
        failures.push(`${branch}: ${errorText(reason)}`);
      }
    }
    setBusyLabel(null);
    const deleted = count - failures.length;
    if (deleted) {
      reportSuccess(`Deleted ${deleted} local ${deleted === 1 ? "branch" : "branches"}`);
    }
    if (failures.length) {
      reportFailure(failures.join("\n"));
    }
    refresh();
  };

  const onRenamed = (branch: string, newName: string) => {
    if (filter.reference === branch) {
      setFilter({ ...filter, reference: newName });
    }
    refresh();
  };

  return (
    <PersistentGroup id="hunt-git" fillPane="log" toggleOnlyPanes={{ commit: COMMIT_MIN_WIDTH }} className="h-full min-h-0">
      <Panel id="refs" defaultSize="18%" minSize={160} maxSize={520} className="flex">
        <RefTree
          refs={refs}
          pushes={pushes}
          filter={filter.reference}
          authors={authors}
          menuFor={menu?.ref.name ?? null}
          busyLabel={busyLabel}
          prunable={prunable}
          onFilter={(reference) => setFilter({ ...filter, reference })}
          onAuthors={setAuthors}
          onContextMenu={(ref, x, y) => setMenu({ ref, x, y })}
          onFetch={() => void fetchOrigin()}
          onPrune={() => void pruneBranches()}
        />
      </Panel>
      <PaneSeparator />
      <Panel id="log" minSize={320} className="flex">
        <CommitLog
          commits={commits}
          head={refs?.head ?? null}
          localBranches={localBranches}
          unpushed={unpushed}
          filter={filter}
          onFilterChange={setFilter}
          selectedId={selectedId}
          onSelect={selectCommit}
          onContextMenu={(commit, x, y) => setCommitMenu({ commit, x, y })}
          hasMore={hasMore}
          isLoading={isLoading || isLoadingMore}
          onLoadMore={loadMore}
          error={error}
        />
      </Panel>
      <PaneSeparator />
      <Panel
        id="commit"
        panelRef={commitPanel}
        onResize={() => setIsCommitCollapsed(Boolean(commitPanel.current?.isCollapsed()))}
        defaultSize="34%"
        minSize={COMMIT_MIN_WIDTH}
        collapsible
        collapsedSize={RAIL_SIZE}
        collapsedThreshold={PUSH_INSTEAD_OF_COLLAPSE}
        className="flex"
      >
        {isCommitCollapsed ? <div className="flex w-12 shrink-0 animate-pane-in justify-center bg-(--git-bg) py-1.5">{commitToggle}</div> : null}
        <PersistentGroup
          id="hunt-git-commit"
          fillPane="diff"
          orientation="vertical"
          className={isCommitCollapsed ? "hidden" : "h-full min-h-0 flex-1 animate-pane-in"}
        >
          <Panel id="files" defaultSize="45%" minSize={120} className="flex">
            <CommitFiles
              sessionId={sessionId}
              commit={selectedCommit}
              details={details}
              localBranches={localBranches}
              selectedPath={selectedFile?.path ?? null}
              onSelect={(file) => changeSelection({ gitFile: file.path })}
              collapseToggle={commitToggle}
            />
          </Panel>
          <PaneSeparator orientation="vertical" />
          <Panel id="diff" minSize={120} className="flex">
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-center gap-2 border-b border-(--line) py-2.5 pr-3 pl-3 text-[13px]">
                <span className="min-w-0 flex-1 truncate font-mono text-neutral-300">
                  {selectedFile ? (selectedFile.oldPath ? `${selectedFile.oldPath} → ${selectedFile.path}` : selectedFile.path) : "No file selected"}
                </span>
                {sessionId && selectedFile && selectedFile.status !== "D" ? (
                  <button
                    type="button"
                    onClick={() => void openInEditorWindow(sessionId, { path: selectedFile.path })}
                    className={SECONDARY_BUTTON_XS}
                    title="Open the file's current version in the editor window"
                  >
                    Open
                  </button>
                ) : null}
              </div>
              <div className="relative min-h-0 flex-1 bg-(--diff-bg)">
                {diff && selectedFile && selectedId && !sessionId ? (
                  <SplitDiffView
                    key={`${scopeKey}:${selectedId}:${diff.path}`}
                    original={diff.oldContent ?? ""}
                    modified={diff.newContent ?? ""}
                    language={monacoLanguage(diff.path)}
                    fontSize={diffFontSize}
                    lineHeight={diffLineHeight}
                    fontFamily={diffFontFamily}
                    readOnly
                    collapseUnchanged
                    onEditorsCreated={() => undefined}
                  />
                ) : diff && selectedFile && selectedId && sessionId ? (
                  <CodeDiffEditor
                    key={`${sessionId}:${selectedId}:${diff.path}`}
                    sessionId={sessionId}
                    diff={diff}
                    mode="split"
                    collapseUnchanged
                    fontSize={diffFontSize}
                    lineHeight={diffLineHeight}
                    fontFamily={diffFontFamily}
                    readOnly
                    isDetached
                    onSave={() => undefined}
                    onDirtyChange={() => undefined}
                    onNavigate={() => undefined}
                    onOpenInIde={() => undefined}
                    onOpenUsage={() => undefined}
                    onError={() => undefined}
                  />
                ) : (
                  <p className="p-3 text-[13px] text-neutral-500">{selectedFile ? "Loading the change…" : selectedCommit ? "Select a file of the commit." : "Select a commit."}</p>
                )}
              </div>
            </div>
          </Panel>
        </PersistentGroup>
      </Panel>
      {menu ? (
        <GitMenu
          title={menu.ref.name}
          x={menu.x}
          y={menu.y}
          entries={menuActions}
          onClose={() => setMenu(null)}
          onPick={(action) => {
            setMenu(null);
            void runAction(menu.ref, action);
          }}
        />
      ) : null}
      {commitMenu ? (
        <GitMenu
          title={`${commitMenu.commit.id.slice(0, 8)} ${commitMenu.commit.subject}`}
          x={commitMenu.x}
          y={commitMenu.y}
          entries={commitMenuEntries(resetBranch?.name ?? null, diffBlocked)}
          onClose={() => setCommitMenu(null)}
          onPick={(entry) => {
            setCommitMenu(null);
            if (entry.kind === "reset") {
              setResetTarget(commitMenu.commit);
            } else {
              void compareAgainst(commitMenu.commit.id);
            }
          }}
        />
      ) : null}
      {resetTarget && resetBranch ? (
        <ResetDialog scope={scope} branch={resetBranch.name} isCheckedOut={resetBranch.isCheckedOut} commit={resetTarget} onClose={() => setResetTarget(null)} onReset={refresh} />
      ) : null}
      {renaming ? <RenameBranchDialog scope={scope} branch={renaming} onClose={() => setRenaming(null)} onRenamed={(newName) => onRenamed(renaming, newName)} /> : null}
      {isPickingCompareTarget && refs ? (
        <CompareBranchDialog
          branch={refs.head}
          candidates={refs.refs.filter((ref) => ref.kind !== "tag" && ref.name !== refs.head).map((ref) => ref.name)}
          initial={pushes ? `origin/${pushes.target}` : ""}
          onClose={() => setIsPickingCompareTarget(false)}
          onCompare={(target) => void compareAgainst(target)}
        />
      ) : null}
      {isRetargeting && pushes && sessionId ? (
        <PushTargetDialog sessionId={sessionId} branch={pushes.branch} current={pushes.target} candidates={originBranches} onClose={() => setIsRetargeting(false)} onChanged={refresh} />
      ) : null}
      {upstreamBranch ? (
        <UpstreamDialog scope={scope} branch={upstreamBranch.name} current={upstreamBranch.upstream ?? null} candidates={originBranches} onClose={() => setUpstreamBranch(null)} onChanged={refresh} />
      ) : null}
    </PersistentGroup>
  );
}

/**
 * Runs the Git command behind `action` for the branch `ref` of `scope` and resolves to what it did, for the status
 * toast; `null` when it did not run (a delete, force pull or force push the user did not confirm, or an action of a
 * session's own branch outside a session). A local branch whose commits no other branch has is deleted only after a
 * confirmation, a force pull is confirmed since it drops the commits the upstream lacks, and a force push since it
 * drops the commits of origin the branch lacks.
 */
async function performAction(scope: GitScope, ref: GitRef, action: BranchAction): Promise<string | null> {
  const upstream = ref.upstream ?? "its upstream";
  switch (action.kind) {
    case "checkout": {
      if (scope.kind !== "repo") return null;
      await commands.gitCheckout(scope.path, ref.name, ref.kind === "remote");
      return `Checked out ${ref.kind === "remote" ? (originBranchName(ref.name) ?? ref.name) : ref.name}`;
    }
    case "rebase":
      await commands.gitRebase(scope, ref.name);
      return `Rebased onto ${ref.name}`;
    case "merge":
      await commands.gitMerge(scope, ref.name);
      return `Merged ${ref.name}`;
    case "update":
      if (scope.kind !== "session") return null;
      await commands.gitUpdateBranch(scope.id);
      return `Updated ${ref.name} from ${upstream}`;
    case "pull": {
      const count = await commands.gitPullBranch(scope, ref.name);
      return count ? `Pulled ${commitCount(count)} from ${upstream} into ${ref.name}` : `${ref.name} is up to date with ${upstream}`;
    }
    case "forcePull": {
      const lost = ref.ahead ? `The ${commitCount(ref.ahead)} it has that ${upstream} lacks are lost.` : `Commits it has that ${upstream} lacks are lost.`;
      if (!(await confirmDestructive(`Force pull ${ref.name}?\n\n${ref.name} is reset to ${upstream}. ${lost}`, "Force pull"))) return null;
      await commands.gitForcePullBranch(scope, ref.name);
      return `Reset ${ref.name} to ${upstream}`;
    }
    case "fetch":
      await commands.gitFetchBranch(scope, originBranchName(ref.name) ?? "");
      return `Fetched ${ref.name}`;
    case "push":
      if (scope.kind !== "session") return null;
      return pushed(await commands.pushBranch(scope.id), ref.name, upstream);
    case "pushBranch":
      return pushed(await commands.gitPushLocalBranch(scope, ref.name), ref.name, `origin/${ref.name}`);
    case "forcePushBranch": {
      const remote = `origin/${ref.name}`;
      const lost = ref.behind ? `The ${commitCount(ref.behind)} ${remote} has that ${ref.name} lacks are lost.` : `Commits ${remote} has that ${ref.name} lacks are lost.`;
      if (!(await confirmDestructive(`Force push ${ref.name}?\n\n${remote} is set to ${ref.name}. ${lost}`, "Force push"))) return null;
      const count = await commands.gitForcePushLocalBranch(scope, ref.name);
      return `Force pushed ${ref.name} to ${remote} (${commitCount(count)})`;
    }
    case "delete":
      return (await deleteLocalBranch(scope, ref.name)) ? `Deleted ${ref.name}` : null;
    case "deleteRemote": {
      if (!(await confirmDestructive(`Delete ${ref.name} on origin?\n\nEveryone who fetched it keeps a copy, but the branch is gone for the team.`))) return null;
      await commands.gitDeleteRemoteBranch(scope, originBranchName(ref.name) ?? "");
      return `Deleted ${ref.name}`;
    }
    case "rename":
    case "retarget":
    case "changeUpstream":
    case "compare":
      return null;
  }
}

function commitCount(count: number): string {
  return `${count} ${count === 1 ? "commit" : "commits"}`;
}

/** The toast of a push of `branch` that published `count` commits to `target`. */
function pushed(count: number, branch: string, target: string): string {
  return count ? `Pushed ${commitCount(count)} from ${branch} to ${target}` : `Nothing to push: ${target} already has every commit of ${branch}`;
}

async function deleteLocalBranch(scope: GitScope, branch: string): Promise<boolean> {
  try {
    await commands.gitDeleteBranch(scope, branch, false);
    return true;
  } catch (reason) {
    if (!String(reason).includes("not fully merged")) throw reason;
  }
  if (!(await confirmDestructive(`Delete branch ${branch}?\n\nIt has commits no other branch has; they are lost with it.`))) return false;
  await commands.gitDeleteBranch(scope, branch, true);
  return true;
}
