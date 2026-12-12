import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ChatItem, SubagentChat } from "../chat/chat.types";
import { HighlightedDiff } from "../editor/InlineDiff";
import { openInEditorWindow } from "../ide/editor-window.utils";
import { useHuntStore } from "../sessions/hunt.store";
import { useSessionViewStore, type LiveEditTileCount } from "../sessions/inspector.store";
import { useSettingsStore } from "../settings/settings.store";
import { TAB_ACTIVE, TAB_BUTTON_SM, TAB_INACTIVE } from "../ui/buttons.constants";
import { useFileIconUrl } from "../ui/file-icons/file-icons.hook";
import { useShortcutLabel } from "../ui/shortcut-label.hook";
import { isShortcut } from "../ui/shortcuts.utils";
import { useLiveEditsStore } from "./live-edits.store";
import type { DeletedFile, LiveEdit, LiveEditChange, LiveEditTile } from "./live-edits.types";
import { DEFAULT_TILE_COUNT, liveEdits, placeTiles } from "./live-edits.utils";

/** The layouts of the tab; a map over the counts, so a further count is one entry here. */
const LAYOUTS: { [Count in LiveEditTileCount]: { label: string; title: string; grid: string } } = {
  1: { label: "1", title: "Single", grid: "grid-cols-1 grid-rows-1" },
  2: { label: "2", title: "Side by side", grid: "grid-cols-2 grid-rows-1" },
  4: { label: "4", title: "Two by two", grid: "grid-cols-2 grid-rows-2" },
};
const TILE_COUNTS = Object.keys(LAYOUTS).map(Number) as LiveEditTileCount[];

const CHANGE_LABELS: { [Change in LiveEditChange]: { label: string; className: string } } = {
  created: { label: "Created", className: "text-green-400" },
  modified: { label: "Modified", className: "text-blue-300" },
  deleted: { label: "Deleted", className: "text-red-300" },
};

/** The diffs take the pane's font family and line height; `HighlightedDiff` reads the line height from `--diff-line-height`. */
const CODE_STYLE = { fontFamily: "var(--liveEdits-font-family)", "--diff-line-height": "var(--liveEdits-line-height)" } as CSSProperties;

const NO_ITEMS: ChatItem[] = [];
const NO_SUBAGENTS: Record<string, SubagentChat> = {};
const NO_DELETED_FILES: DeletedFile[] = [];

/**
 * The files the session's agent changes, as it changes them: each in a tile with the changed lines as unified diffs
 * below each other. A file the agent turns to next replaces the tile that was changed the longest ago. A click picks a
 * tile; without a pick the tile changed last is the picked one.
 */
export function LiveEditsPanel({ sessionId }: { sessionId: string }) {
  const items = useHuntStore((state) => state.chats[sessionId]?.items ?? NO_ITEMS);
  const subagents = useHuntStore((state) => state.chats[sessionId]?.subagents ?? NO_SUBAGENTS);
  const worktreePath = useHuntStore((state) => state.sessions.find((session) => session.id === sessionId)?.worktreePath ?? "");
  const deletedFiles = useLiveEditsStore((state) => state.deletedFiles[sessionId] ?? NO_DELETED_FILES);
  const count = useSessionViewStore((state) => state.views[sessionId]?.liveEditTiles ?? DEFAULT_TILE_COUNT);
  const updateView = useSessionViewStore((state) => state.updateView);

  const edits = useMemo(() => liveEdits(items, subagents, deletedFiles, worktreePath), [items, subagents, deletedFiles, worktreePath]);
  const tiles = useMemo(() => placeTiles(edits, count), [edits, count]);
  const [clickedPath, setClickedPath] = useState<string | null>(null);
  const pickedTile = tiles.find((tile) => tile?.path === clickedPath) ?? tiles.find((tile) => tile?.path === edits[edits.length - 1]?.path) ?? null;
  const pickedEdit = pickedTile?.edits[pickedTile.edits.length - 1];
  // A deleted file has nothing to open.
  const target = pickedEdit && pickedEdit.change !== "deleted" ? pickedEdit : null;
  const targetPath = target?.path;
  const targetLine = target?.line ?? undefined;
  const openShortcut = useShortcutLabel("editor.selectInTree");

  // ⇧⌘2 (keymap default, the editor's "select in tree") opens the picked file in the editor window at its latest change and selects it in its project tree, as in the Diff tab.
  useEffect(() => {
    if (!targetPath) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || !targetPath || !isShortcut(event, "editor.selectInTree")) return;
      event.preventDefault();
      void openInEditorWindow(sessionId, { path: targetPath, line: targetLine, revealInTree: true });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sessionId, targetPath, targetLine]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-(--line) px-3 py-2.5">
        <span className="mr-auto text-[13px] text-neutral-400">{edits.length ? "The files the agent changed last" : "No changes by the agent yet"}</span>
        {TILE_COUNTS.map((option) => (
          <button
            key={option}
            type="button"
            title={LAYOUTS[option].title}
            aria-pressed={option === count}
            onClick={() => updateView(sessionId, { liveEditTiles: option })}
            className={`${TAB_BUTTON_SM} ${option === count ? TAB_ACTIVE : TAB_INACTIVE}`}
          >
            {LAYOUTS[option].label}
          </button>
        ))}
      </div>
      <div className={`grid min-h-0 flex-1 gap-px bg-(--line) ${LAYOUTS[count].grid}`}>
        {tiles.map((tile, index) => (
          <Tile key={index} tile={tile} isPicked={tile !== null && tile === pickedTile} openHint={openShortcut ? `${openShortcut} opens the file in the editor` : "No shortcut opens the file in the editor"} onPick={() => setClickedPath(tile?.path ?? null)} />
        ))}
      </div>
    </div>
  );
}

function Tile({ tile, isPicked, openHint, onPick }: { tile: LiveEditTile | null; isPicked: boolean; openHint: string; onPick: () => void }) {
  const fileIconUrl = useFileIconUrl();
  const fontSize = useSettingsStore((state) => state.panes.liveEdits.fontSize);
  const scroller = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const latestId = tile?.edits[tile.edits.length - 1]?.id;

  // The change made last starts at the top of the tile.
  useEffect(() => {
    if (scroller.current && latest.current) {
      scroller.current.scrollTop = latest.current.offsetTop;
    }
  }, [latestId]);

  if (!tile) return <div className="min-h-0 min-w-0 bg-(--surface-inspector)" />;
  return (
    <section onMouseDown={onPick} className="flex min-h-0 min-w-0 flex-col bg-(--surface-inspector)">
      <header
        className={`flex shrink-0 items-center gap-1.5 border-b border-(--line) px-3 py-1.5 font-mono text-[13px] ${isPicked ? "bg-(--row-selected) text-white" : "bg-(--surface-inset) text-neutral-300"}`}
        title={`${tile.path}\n${openHint}`}
      >
        <img src={fileIconUrl(tile.path)} alt="" className="size-4 shrink-0" />
        {/* Read from the right, so a long path keeps its file name. */}
        <span className="min-w-0 truncate [direction:rtl]">
          <bdi>{tile.path}</bdi>
        </span>
      </header>
      <div ref={scroller} style={CODE_STYLE} className="relative min-h-0 flex-1 overflow-auto bg-(--diff-bg)">
        {tile.edits.map((edit) => (
          <div key={edit.id} ref={edit.id === latestId ? latest : undefined} className="border-b border-(--line)">
            <EditLabel edit={edit} />
            <HighlightedDiff path={edit.path} oldText={edit.oldText} newText={edit.newText} fontSize={fontSize} />
          </div>
        ))}
      </div>
    </section>
  );
}

function EditLabel({ edit }: { edit: LiveEdit }) {
  const { label, className } = CHANGE_LABELS[edit.change];
  return (
    <div className="flex items-center gap-2 px-3 py-1 font-sans text-[13px] leading-normal text-neutral-500">
      <span className={className}>{label}</span>
      {edit.line !== null ? <span>from line {edit.line}</span> : null}
    </div>
  );
}
