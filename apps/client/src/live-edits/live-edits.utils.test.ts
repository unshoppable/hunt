import { describe, expect, it } from "vitest";
import type { ChatItem, SubagentChat, ToolCallView } from "../chat/chat.types";
import type { LiveEdit } from "./live-edits.types";
import { MAX_TILE_EDITS, liveEdits, placeTiles } from "./live-edits.utils";

const BASE = "/work/app";

function tool(id: string, path: string, change: Partial<ToolCallView> = {}, oldText: string | null = "old"): ChatItem {
  const toolCall: ToolCallView = {
    toolCallId: id,
    title: `Edit ${path}`,
    kind: "edit",
    status: "completed",
    content: [{ type: "diff", path, oldText, newText: "new" }],
    locations: [{ path, line: 7 }],
    ...change,
  };
  return { kind: "tool", id, toolCall };
}

function edit(path: string, id = path): LiveEdit {
  return { id, path, change: "modified", oldText: "old", newText: "new", line: null };
}

describe("liveEdits", () => {
  it("reads the diffs of completed tool calls with worktree-relative paths and their lines", () => {
    const items = [tool("t1", `${BASE}/src/a.ts`), tool("t2", `${BASE}/b.ts`, { status: "in_progress" }), tool("t3", `${BASE}/c.ts`, { status: "failed" }), tool("t4", "/elsewhere/d.ts")];
    expect(liveEdits(items, {}, [], BASE)).toEqual([{ id: "t1:0", path: "src/a.ts", change: "modified", oldText: "old", newText: "new", line: 7 }]);
  });

  it("takes a diff without old text as a created file and gives no line when the locations do not match the diffs", () => {
    const items = [tool("t1", `${BASE}/a.ts`, { locations: [] }, null)];
    expect(liveEdits(items, {}, [], BASE)).toMatchObject([{ change: "created", oldText: "", line: null }]);
  });

  it("puts a subagent's changes where its card stands", () => {
    const subagent = { sessionId: "sub", items: [tool("s1", `${BASE}/sub.ts`)] } as SubagentChat;
    const items: ChatItem[] = [tool("t1", `${BASE}/a.ts`), { kind: "subagent", id: "card", sessionId: "sub" }, tool("t2", `${BASE}/b.ts`)];
    expect(liveEdits(items, { sub: subagent }, [], BASE).map((entry) => entry.path)).toEqual(["a.ts", "sub.ts", "b.ts"]);
  });

  it("puts a deleted file after the item it was deleted behind, and first when that item is gone", () => {
    const items = [tool("t1", `${BASE}/a.ts`), tool("t2", `${BASE}/b.ts`)];
    const deleted = [
      { path: "gone.ts", content: "text", afterItemId: "t1" },
      { path: "early.ts", content: "", afterItemId: "unknown" },
      { path: "first.ts", content: "", afterItemId: null },
    ];
    const edits = liveEdits(items, {}, deleted, BASE);
    expect(edits.map((entry) => entry.path)).toEqual(["early.ts", "first.ts", "a.ts", "gone.ts", "b.ts"]);
    expect(edits[3]).toMatchObject({ change: "deleted", oldText: "text", newText: "" });
  });
});

describe("placeTiles", () => {
  it("fills the free tiles first", () => {
    expect(placeTiles([edit("a"), edit("b")], 4).map((tile) => tile?.path ?? null)).toEqual(["a", "b", null, null]);
  });

  it("replaces the tile whose latest change is the oldest", () => {
    const paths = (edits: LiveEdit[]) => placeTiles(edits, 2).map((tile) => tile?.path);
    expect(paths([edit("a"), edit("b"), edit("c")])).toEqual(["c", "b"]);
    expect(paths([edit("a"), edit("b"), edit("c"), edit("d")])).toEqual(["c", "d"]);
  });

  it("adds a further change of a shown file to its tile, which then counts as the latest", () => {
    const tiles = placeTiles([edit("a", "1"), edit("b", "2"), edit("a", "3"), edit("c", "4")], 2);
    expect(tiles.map((tile) => [tile?.path, tile?.edits.map((entry) => entry.id)])).toEqual([
      ["a", ["1", "3"]],
      ["c", ["4"]],
    ]);
  });

  it("starts a file anew when it comes back after it lost its tile", () => {
    const tiles = placeTiles([edit("a", "1"), edit("b", "2"), edit("a", "3")], 1);
    expect(tiles[0]?.edits.map((entry) => entry.id)).toEqual(["3"]);
  });

  it("keeps only the latest changes of a file", () => {
    const edits = Array.from({ length: MAX_TILE_EDITS + 2 }, (_, index) => edit("a", String(index)));
    expect(placeTiles(edits, 1)[0]?.edits.map((entry) => entry.id)).toEqual(edits.slice(2).map((entry) => entry.id));
  });
});
