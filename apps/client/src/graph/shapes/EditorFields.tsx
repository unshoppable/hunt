import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { ShapeColor } from "./shape-diagram.types";
import { readPaneSizes, writePaneSizes } from "../../ui/pane-sizes.utils";
import { trackDrag } from "../../ui/pointer-drag.utils";
import { COLOR_STYLE, SHAPE_COLORS } from "./shape-color.constants";

/** The text fields and section headings shared by the editors beside a shape diagram (`TableEditor`, `ShapeElementEditor`). */
export const INPUT = "h-7 w-full min-w-0 rounded-md border border-white/10 bg-(--surface-input) px-2 text-[13px] text-neutral-100 outline-none placeholder:text-neutral-500 focus:border-blue-400/70";
export const SECTION_LABEL = "text-[12px] font-medium tracking-wide text-neutral-500 uppercase";

/** The entry of `ui/pane-sizes.utils.ts` that remembers the editors' widths, one per `EditorPane`. */
const EDITOR_SIZES = "hunt-diagram-editor";
export type EditorPane = "element" | "table";
const DEFAULT_EDITOR_WIDTH: Record<EditorPane, number> = { element: 320, table: 400 };
const MIN_EDITOR_WIDTH = 240;
/** Width the canvas keeps beside the editor, in px. */
const MIN_CANVAS_WIDTH = 240;

/**
 * The frame of an editor beside a shape diagram: a column right of the canvas whose left border is dragged to resize
 * it. The width is remembered per `pane`, also across restarts, and never leaves the canvas less than
 * `MIN_CANVAS_WIDTH`.
 */
export function EditorAside({ pane, ariaLabel, children }: { pane: EditorPane; ariaLabel: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => readPaneSizes(EDITOR_SIZES)?.[pane] ?? DEFAULT_EDITOR_WIDTH[pane]);
  const [isDragging, setIsDragging] = useState(false);
  return (
    <aside
      ref={ref}
      aria-label={ariaLabel}
      style={{ width, minWidth: MIN_EDITOR_WIDTH, maxWidth: `calc(100% - ${MIN_CANVAS_WIDTH}px)` }}
      className="relative flex shrink-0 flex-col border-l border-(--line) bg-(--surface-chat) text-[13px]"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        title="Drag to resize the editor"
        onPointerDown={(event) => {
          const aside = ref.current;
          if (!aside || event.button !== 0) return;
          const start = aside.offsetWidth;
          const max = Math.max(MIN_EDITOR_WIDTH, (aside.parentElement?.clientWidth ?? start) - MIN_CANVAS_WIDTH);
          let next = start;
          setIsDragging(true);
          trackDrag(
            event,
            (dx) => {
              next = Math.round(Math.max(MIN_EDITOR_WIDTH, Math.min(start - dx, max)));
              setWidth(next);
            },
            () => {
              setIsDragging(false);
              writePaneSizes(EDITOR_SIZES, { ...readPaneSizes(EDITOR_SIZES), [pane]: next });
            },
          );
        }}
        className={`absolute inset-y-0 -left-px z-10 w-1.5 cursor-col-resize border-l transition-colors hover:border-blue-500 ${isDragging ? "border-blue-500" : "border-transparent"}`}
      />
      {children}
    </aside>
  );
}

/** A text field that commits on blur or Enter when its text changed, and reverts on Escape. */
export function CommitInput({ value, onCommit, ariaLabel, className, autoFocus = false }: { value: string; onCommit: (value: string) => void; ariaLabel: string; className: string; autoFocus?: boolean }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (autoFocus) {
      ref.current?.select();
    }
  }, [autoFocus]);
  return (
    <input
      ref={ref}
      type="text"
      value={draft}
      spellCheck={false}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      className={className}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft.trim() !== value) {
          onCommit(draft);
        }
      }}
      onKeyDown={(event) => commitKeys(event, () => setDraft(value))}
    />
  );
}

/** A two-line text field with the same commit rules as `CommitInput`; Shift+Enter inserts a line break. */
export function CommitTextarea({ value, onCommit, placeholder }: { value: string; onCommit: (value: string) => void; placeholder: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <textarea
      value={draft}
      rows={2}
      spellCheck={false}
      placeholder={placeholder}
      className={`${INPUT} h-auto resize-y py-1 leading-snug`}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft.trim() !== value) {
          onCommit(draft);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.shiftKey) return;
        commitKeys(event, () => setDraft(value));
      }}
    />
  );
}

/** The color of an element as a row of swatches, the first one for none; a click picks a color at once. */
export function ColorField({ value, onChange }: { value?: ShapeColor; onChange: (color: ShapeColor | null) => void }) {
  const swatch = (isOn: boolean) => `size-5 rounded-full border transition-shadow ${isOn ? "border-white ring-2 ring-blue-400/70" : "border-white/20 hover:border-white/60"}`;
  return (
    <div role="radiogroup" aria-label="Color" className="flex flex-col gap-1">
      <span className="text-neutral-400">Color</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" role="radio" aria-checked={!value} title="No color" onClick={() => onChange(null)} className={`${swatch(!value)} bg-(--surface-input) bg-[linear-gradient(135deg,transparent_45%,rgb(163_163_163/0.7)_45%,rgb(163_163_163/0.7)_55%,transparent_55%)]`} />
        {SHAPE_COLORS.map((color) => (
          <button key={color} type="button" role="radio" aria-checked={value === color} title={color} onClick={() => onChange(color)} className={`${swatch(value === color)} ${COLOR_STYLE[color].swatch}`} />
        ))}
      </div>
    </div>
  );
}

/** Enter commits by blurring the field, Escape reverts the draft and blurs; both stay inside the editor. */
function commitKeys(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, revert: () => void) {
  if (event.key === "Enter") {
    event.preventDefault();
    event.currentTarget.blur();
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    revert();
    event.currentTarget.blur();
  }
}
