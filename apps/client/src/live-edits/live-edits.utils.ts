import type { ToolCallContent } from "@agentclientprotocol/sdk";
import { worktreePath } from "../chat/change-references.utils";
import type { ChatItem, SubagentChat } from "../chat/chat.types";
import type { LiveEditTileCount } from "../sessions/inspector.store";
import type { DeletedFile, LiveEdit, LiveEditTile } from "./live-edits.types";

/** The tiles of a session whose tab was never laid out. */
export const DEFAULT_TILE_COUNT: LiveEditTileCount = 4;

/** A tile keeps this many of its file's latest changes. */
export const MAX_TILE_EDITS = 10;

type DiffContent = Extract<ToolCallContent, { type: "diff" }>;

/**
 * The changes behind `items` in the order they were made: every diff of a completed tool call, those of a subagent
 * where its card stands, and each file of `deletedFiles` after the item it was deleted behind (first when that item is
 * gone). Paths are relative to the worktree at `basePath`; a diff of a file outside it is left out.
 */
export function liveEdits(items: readonly ChatItem[], subagents: Readonly<Record<string, SubagentChat>>, deletedFiles: readonly DeletedFile[], basePath: string): LiveEdit[] {
  const itemIds = new Set(items.map((item) => item.id));
  const deletions = (afterItemId: string | null) => deletedFiles.filter((file) => (itemIds.has(file.afterItemId ?? "") ? file.afterItemId : null) === afterItemId).map(deletion);
  return [...deletions(null), ...items.flatMap((item) => [...itemEdits(item, subagents, basePath), ...deletions(item.id)])];
}

function itemEdits(item: ChatItem, subagents: Readonly<Record<string, SubagentChat>>, basePath: string): LiveEdit[] {
  if (item.kind === "subagent") return (subagents[item.sessionId]?.items ?? []).flatMap((child) => itemEdits(child, subagents, basePath));
  if (item.kind !== "tool" || item.toolCall.status !== "completed") return [];
  const { toolCallId, content, locations } = item.toolCall;
  const diffs = content.filter((entry): entry is DiffContent => entry.type === "diff");
  return diffs.flatMap((diff, index): LiveEdit[] => {
    const path = worktreePath(diff.path, basePath);
    if (!path) return [];
    // claude-agent-acp names one location per diff, in the same order; a tool call that does not gets no line.
    const line = locations.length === diffs.length ? (locations[index].line ?? null) : null;
    const oldText = diff.oldText ?? "";
    return [{ id: `${toolCallId}:${index}`, path, change: diff.oldText == null ? "created" : "modified", oldText, newText: diff.newText, line }];
  });
}

function deletion(file: DeletedFile): LiveEdit {
  return { id: `deleted:${file.afterItemId}:${file.path}`, path: file.path, change: "deleted", oldText: file.content, newText: "", line: null };
}

/**
 * The `count` tiles after `edits`: a change to a file that has a tile joins it, a change to another file takes the
 * first free tile or else the tile whose latest change is the oldest. A tile is `null` until a file took it.
 */
export function placeTiles(edits: readonly LiveEdit[], count: number): (LiveEditTile | null)[] {
  const tiles: (LiveEditTile | null)[] = Array.from({ length: count }, () => null);
  /** By tile, the position in `edits` of its latest change. */
  const latest: number[] = Array.from({ length: count }, () => -1);
  edits.forEach((edit, position) => {
    const own = tiles.findIndex((tile) => tile?.path === edit.path);
    const index = own >= 0 ? own : latest.indexOf(Math.min(...latest));
    const kept = own >= 0 ? (tiles[own]?.edits ?? []) : [];
    tiles[index] = { path: edit.path, edits: [...kept, edit].slice(-MAX_TILE_EDITS) };
    latest[index] = position;
  });
  return tiles;
}
