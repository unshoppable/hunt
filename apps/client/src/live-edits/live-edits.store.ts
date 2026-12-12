import { create } from "zustand";
import { commands } from "../ipc/commands";
import { useHuntStore } from "../sessions/hunt.store";
import type { DeletedFile } from "./live-edits.types";

/** How many of the paths one worktree change names are checked for a deletion; no more than the tab has tiles. */
const MAX_CHECKED_PATHS = 4;
/** How many deleted files are kept per session. */
const MAX_DELETED_FILES = 50;

type LiveEditsState = {
  /** The files the agent of each session deleted, oldest first; kept until the app quits. */
  deletedFiles: Record<string, DeletedFile[]>;
  addDeletedFile: (sessionId: string, file: DeletedFile) => void;
};

export const useLiveEditsStore = create<LiveEditsState>()((set) => ({
  deletedFiles: {},
  addDeletedFile: (sessionId, file) =>
    set((state) => ({ deletedFiles: { ...state.deletedFiles, [sessionId]: [...(state.deletedFiles[sessionId] ?? []), file].slice(-MAX_DELETED_FILES) } })),
}));

/**
 * Records the files an agent deletes: a tool call that removes a file (`rm` in a shell) carries no diff, so every path
 * the worktree watch names as created, removed or renamed while a session's turn runs is compared with `HEAD`, and a
 * file `HEAD` has and the worktree lacks counts as deleted by that session. The main window calls it once; returns the
 * function that stops it.
 */
export function watchDeletedFiles(): () => void {
  return useHuntStore.subscribe((state, previous) => {
    if (state.chats === previous.chats) return;
    for (const [sessionId, chat] of Object.entries(state.chats)) {
      const changes = chat.editChanges;
      if (!changes || changes === previous.chats[sessionId]?.editChanges || !chat.isBusy) continue;
      const afterItemId = chat.items[chat.items.length - 1]?.id ?? null;
      for (const path of changes.changes.entryPaths.slice(-MAX_CHECKED_PATHS)) {
        void recordIfDeleted(sessionId, path, afterItemId);
      }
    }
  });
}

async function recordIfDeleted(sessionId: string, path: string, afterItemId: string | null): Promise<void> {
  // A path that cannot be compared (a folder, a file outside git) is no deleted file; there is nothing to report.
  const diff = await commands.readFileDiff(sessionId, path, "head").catch(() => null);
  if (diff && diff.newContent === null && diff.oldContent !== null) {
    useLiveEditsStore.getState().addDeletedFile(sessionId, { path, content: diff.oldContent, afterItemId });
  }
}
