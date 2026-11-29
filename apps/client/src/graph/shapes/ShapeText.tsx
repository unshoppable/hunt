import { createContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The edits a double click on a text of the canvas makes; the panel provides them, by the id of the element, boundary or connection. */
export type ShapeTextEdits = {
  editNode: (id: string, patch: { label?: string; description?: string; actor?: string }) => void;
  renameGroup: (id: string, label: string) => void;
  relabelEdge: (id: string, label: string) => void;
};
export const ShapeTextEditsContext = createContext<ShapeTextEdits | null>(null);

/** Marks a text the canvas may cut; `FullTextTooltip` shows its card only while one of them is cut. */
const CLIPPABLE = "data-full-text";

/** True when a text of the canvas inside `element` shows less than it holds. */
export function hasClippedText(element: Element): boolean {
  return [...element.querySelectorAll(`[${CLIPPABLE}]`)].some((text) => text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight);
}

/** A text field in place of a text on the canvas: Enter or blur commits, Escape keeps the text; it grows with what is typed unless its class fixes the width. */
export function InlineTextInput({ value, ariaLabel, className, onDone }: { value: string; ariaLabel: string; className: string; onDone: (value: string | null) => void }) {
  const isCancelled = useRef(false);
  return (
    <input
      type="text"
      defaultValue={value}
      size={Math.max(4, value.length)}
      autoFocus
      spellCheck={false}
      aria-label={ariaLabel}
      className={`nodrag nopan -my-px rounded border border-blue-400/70 bg-(--surface-input) px-1 text-neutral-100 outline-none ${className}`}
      onFocus={(event) => event.currentTarget.select()}
      onInput={(event) => {
        event.currentTarget.size = Math.max(4, event.currentTarget.value.length);
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          isCancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => onDone(isCancelled.current ? null : event.currentTarget.value)}
    />
  );
}

/**
 * A text of the canvas that a double click turns into a field; `onCommit` gets the changed text, and a null one leaves
 * the text read-only.
 */
export function EditableText({
  value,
  ariaLabel,
  className,
  inputClassName,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  className: string;
  inputClassName: string;
  onCommit: ((value: string) => void) | null;
}) {
  const [isEditing, setIsEditing] = useState(false);
  if (isEditing && onCommit) {
    return (
      <InlineTextInput
        value={value}
        ariaLabel={ariaLabel}
        className={inputClassName}
        onDone={(next) => {
          setIsEditing(false);
          if (next !== null && next.trim() !== value) {
            onCommit(next);
          }
        }}
      />
    );
  }
  return (
    <span
      {...{ [CLIPPABLE]: "" }}
      className={className}
      onDoubleClick={
        onCommit
          ? (event) => {
              event.stopPropagation();
              setIsEditing(true);
            }
          : undefined
      }
    >
      {value}
    </span>
  );
}

const VIEWPORT_MARGIN = 8;
const OFFSET = 6;
const OPEN_DELAY = 400;

type FullText = { actor?: string; label: string; description?: string };

/**
 * A `div` that shows the whole texts of the element in a card below itself once the mouse rests on it for
 * `OPEN_DELAY` ms, when the canvas cuts one of them (or always, for an element that draws no text). A click or wheel
 * hides the card, since both may move the element away from under it; a text being edited shows none.
 */
export function FullTextTooltip({ actor, label, description, isAlways = false, className, style, children }: FullText & { isAlways?: boolean; className: string; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const timerRef = useRef(0);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  function show() {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const element = ref.current;
      if (!element || element.querySelector("input") || !(isAlways || hasClippedText(element))) return;
      setAnchor(element.getBoundingClientRect());
    }, OPEN_DELAY);
  }

  function hide() {
    window.clearTimeout(timerRef.current);
    setAnchor(null);
  }

  return (
    <div ref={ref} className={className} style={style} onMouseEnter={show} onMouseLeave={hide} onPointerDown={hide} onWheel={hide}>
      {children}
      {anchor ? <FullTextCard anchor={anchor} actor={actor} label={label} description={description} /> : null}
    </div>
  );
}

/** The card of `FullTextTooltip`, centred below `anchor`, or above it where the window ends; it stays inside the window. */
function FullTextCard({ anchor, actor, label, description }: FullText & { anchor: DOMRect }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const left = Math.max(VIEWPORT_MARGIN, Math.min(anchor.left + anchor.width / 2 - card.offsetWidth / 2, window.innerWidth - card.offsetWidth - VIEWPORT_MARGIN));
    const below = anchor.bottom + OFFSET;
    setPosition({ left, top: below + card.offsetHeight > window.innerHeight - VIEWPORT_MARGIN ? anchor.top - OFFSET - card.offsetHeight : below });
  }, [anchor, actor, label, description]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed z-[80] w-max max-w-[360px] rounded-md border border-white/15 bg-(--surface-inset) px-2.5 py-1.5 text-left text-[13px] leading-snug break-words text-neutral-200 shadow-lg shadow-black/40"
      style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? "visible" : "hidden" }}
    >
      {actor ? <div className="mb-0.5 text-[11px] tracking-wide text-neutral-400 uppercase">{actor}</div> : null}
      <div className="font-medium text-neutral-100">{label}</div>
      {description ? <div className="mt-0.5">{description}</div> : null}
    </div>,
    document.body,
  );
}
