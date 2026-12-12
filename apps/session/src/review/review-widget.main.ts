/**
 * The review widget, which the review server (`review-server.service.ts`) adds to every HTML page of a guarded preview
 * host as `/__hunt/review.js` and the desktop app injects into every page of a local session's Chrome: a floating button
 * starts picking, the element under the pointer is outlined, a click picks it and opens a comment box, which hands
 * the annotation over (`annotation-delivery.utils.ts`). On a preview host "Add" posts it to `/__hunt/review`, from where
 * it reaches the composer of the VM's session in the desktop client. In a Chrome Hunt is attached to, the box asks Hunt
 * through the CDP binding for the sessions of the Chrome's worktree and lists them, below "New sub session", in a
 * dropdown that starts at the session the Chrome belongs to and keeps the last choice; "Send" hands the annotation to
 * the chosen session as a prompt at once, and "Add to session" in the menu of the chevron beside it puts it above that
 * session's composer for the next prompt. Escape cancels picking and closes the box. In a Chrome Hunt is attached to, a
 * second button, "Screenshot", captures an area instead: a drag selects it, a pen and text notes mark it up on the page
 * itself (four colours, undo with the button or ⌘Z), and the same box hands it over, with a comment or without. The
 * widget draws the marks and Hunt takes the picture (`deliverRegion`), so the widget takes its controls off the page
 * until Hunt has it; the page's pixels never pass through the page. All of the UI lives in a closed shadow root, so the
 * page's styles and scripts do not reach it; the only globals are the guard against a second copy, through which a
 * later copy tells the first that Hunt attached, and the callbacks Hunt answers through.
 * `scripts/buildReviewWidget.ts` bundles it for the browser, which runs it on load: as a browser script it has no CLI
 * guard and imports no package and no Node built-in.
 */
import { ANNOTATION_LIMITS, type AnnotationRect, type BrowserAnnotation } from "../../../../libs/domain/src/review/browser-annotation.utils.ts";
import {
  deliverAnnotation,
  deliverRegion,
  hasBinding,
  mountTiming,
  requestSessions,
  type AnnotationDelivery,
  type PostJson,
  type ReviewSessions,
} from "./annotation-delivery.utils.ts";
import { angularComponent, attributeSource, cssSelector, pickStyles, reactSource, shorten, shortenHtml, type ElementStep } from "./element-info.utils.ts";
import { holdsRegion, isRegion, regionBetween, strokePath, type Edges, type Point } from "./region-marks.utils.ts";

const GUARD = "__huntReviewWidget";
const HOST_TAG = "hunt-review";
const MAX_SOURCE_ANCESTORS = 12;
const TOAST_MS = 2_500;
/** The room in px the menu of the chevron needs below the comment box. */
const MENU_ROOM = 44;
/** The value of the session dropdown's entry for a new sub session. */
const NEW_SESSION = "new";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
/** The colours of the pen and the text notes; the first is the one they start with. */
const MARK_COLORS = ["#ef4444", "#facc15", "#2563eb", "#111827"];
const STROKE_WIDTH = 3;
/** The height in px of one line of a text note, which is centred on the click that places it. */
const NOTE_LINE_HEIGHT = 23;
const AREA_ICON = `<svg viewBox="0 0 14 14" width="12" height="12" aria-hidden="true"><rect x="1.5" y="1.5" width="11" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2"/></svg>`;
const CHEVRON_DOWN = `<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; font-size: 13px; }
.launcher { position: fixed; left: 50%; transform: translateX(-50%); bottom: 16px; z-index: 2147483647; display: flex; height: 32px; overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.16); border-radius: 16px; background: #1f2937; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); }
.launcher button { display: flex; align-items: center; gap: 6px; height: 100%; padding: 0 12px; border: 0; background: none; color: #f9fafb; white-space: nowrap;
  cursor: pointer; }
.launcher button:hover { background: #374151; }
.launcher [data-screenshot] { border-left: 1px solid rgba(255, 255, 255, 0.16); }
.launcher [data-stop], .launcher [data-stop]:hover { background: #2563eb; }
.highlight { position: fixed; z-index: 2147483646; pointer-events: none; border: 2px solid #2563eb; border-radius: 3px;
  background: rgba(37, 99, 235, 0.12); display: none; }
.label { position: absolute; left: -2px; top: -22px; padding: 2px 6px; border-radius: 3px; background: #2563eb; color: #fff; font-size: 11px;
  white-space: nowrap; max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
.box { position: fixed; z-index: 2147483647; width: 320px; padding: 10px; border: 1px solid #d1d5db; border-radius: 8px; background: #fff;
  color: #111827; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2); display: flex; flex-direction: column; gap: 8px; }
.target { color: #6b7280; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
textarea { width: 100%; min-height: 72px; resize: vertical; padding: 6px 8px; border: 1px solid #d1d5db; border-radius: 6px; color: #111827;
  background: #fff; outline: none; }
textarea:focus, select:focus { border-color: #2563eb; }
select { width: 100%; height: 28px; padding: 0 6px; border: 1px solid #d1d5db; border-radius: 6px; color: #111827; background: #fff; outline: none; }
.actions { display: flex; justify-content: flex-end; gap: 6px; }
button.action { height: 28px; padding: 0 12px; border-radius: 6px; border: 1px solid #d1d5db; background: #fff; color: #111827; cursor: pointer; }
button.primary { border-color: #2563eb; background: #2563eb; color: #fff; }
button.action:disabled { opacity: 0.5; cursor: default; }
.split { position: relative; display: flex; }
.split [data-send] { border-radius: 6px 0 0 6px; }
.split [data-more] { display: flex; align-items: center; padding: 0 7px; border-radius: 0 6px 6px 0; border-left-color: rgba(255, 255, 255, 0.4); }
.menu { position: absolute; right: 0; top: calc(100% + 4px); min-width: 100%; padding: 4px; border: 1px solid #d1d5db; border-radius: 6px; background: #fff;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2); }
.menu button { display: block; width: 100%; height: 26px; padding: 0 8px; border: 0; border-radius: 4px; background: none; color: #111827; text-align: left;
  white-space: nowrap; cursor: pointer; }
.menu button:hover, .menu button:focus-visible { background: #eff6ff; outline: none; }
.shade { position: fixed; inset: 0; z-index: 2147483645; cursor: crosshair; touch-action: none; }
.shade[data-marking] { cursor: default; }
.region { position: fixed; z-index: 2147483646; overflow: hidden; outline: 1px solid #fff; box-shadow: 0 0 0 100vmax rgba(0, 0, 0, 0.45); pointer-events: none;
  touch-action: none; }
.region[data-tool] { pointer-events: auto; cursor: crosshair; }
.region[data-tool="text"] { cursor: text; }
.region[data-capturing] { outline: none; box-shadow: none; }
.region svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.note { position: absolute; min-width: 8px; padding: 1px 3px; border-radius: 2px; font-size: 16px; font-weight: 600; line-height: 21px; white-space: pre; outline: none;
  text-shadow: 0 0 2px #fff, 0 0 2px #fff, 0 0 4px #fff; pointer-events: none; }
.region[data-tool="text"] .note { pointer-events: auto; }
.note:focus { outline: 1px dashed currentColor; }
.size { position: fixed; z-index: 2147483647; padding: 2px 6px; border-radius: 3px; background: #111827; color: #f9fafb; font-size: 11px; white-space: nowrap;
  pointer-events: none; }
.tools { display: flex; align-items: center; gap: 4px; padding-bottom: 8px; border-bottom: 1px solid #e5e7eb; cursor: move; touch-action: none; }
.tool { display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 1px solid transparent; border-radius: 6px;
  background: none; color: #111827; font-size: 15px; cursor: pointer; }
.tool:hover { background: #f3f4f6; }
.tool[aria-pressed="true"] { border-color: #2563eb; background: #eff6ff; color: #2563eb; }
.tool:disabled { opacity: 0.4; cursor: default; }
.tool[data-undo] { margin-left: auto; }
.swatch { width: 18px; height: 18px; margin-left: 4px; padding: 0; border: 2px solid #fff; border-radius: 50%; box-shadow: 0 0 0 1px #d1d5db; cursor: pointer; }
.swatch[aria-pressed="true"] { box-shadow: 0 0 0 2px #2563eb; }
[hidden] { display: none !important; }
[data-off] { visibility: hidden !important; }
.error { color: #b91c1c; font-size: 12px; }
.toast { position: fixed; left: 50%; transform: translateX(-50%); bottom: 56px; z-index: 2147483647; padding: 6px 10px; border-radius: 6px; background: #111827; color: #f9fafb;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25); max-width: calc(100vw - 32px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

type Phase = "idle" | "picking" | "commenting" | "selecting" | "marking";

/** What a comment box is about and how its comment is handed over. */
interface CommentSubject {
  /** What the person comments on, as the box's first line names it. */
  name: string;
  /** What is handed over, as a failure names it. */
  noun: string;
  /** The box opens below these edges, else above them. */
  anchor: Edges;
  placeholder: string;
  /** Whether nothing is handed over without a comment. */
  needsComment: boolean;
  /** Controls the box shows above the comment. */
  controls?: HTMLElement;
  /** Hands the comment over to where `delivery` says; rejects with the reason it failed. */
  handOver(comment: string, delivery: AnnotationDelivery | undefined): Promise<void>;
}

/** The element of the widget's own markup that `selector` names. */
function part<Part extends Element>(root: ParentNode, selector: string): Part {
  const element = root.querySelector<Part>(selector);
  if (!element) throw new Error(`the review widget has no ${selector}`);
  return element;
}

/**
 * Mounts the widget and returns what shows the "Screenshot" button once the page has the binding, for a copy of the
 * widget that Hunt injects after this one mounted.
 */
function start(): () => void {
  const host = document.createElement(HOST_TAG);
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `<style>${STYLE}</style>
<div class="highlight"><div class="label"></div></div>
<div class="launcher"><button type="button" data-review title="Pick an element of this page and comment on it for the agent">✎ Review</button><button type="button"
  data-screenshot title="Capture an area of this page, draw and write on it and hand it to the agent" hidden>${AREA_ICON}Screenshot</button><button type="button"
  data-stop hidden>✕ Cancel</button></div>`;
  const highlight = part<HTMLDivElement>(shadow, ".highlight");
  const label = part<HTMLDivElement>(shadow, ".label");
  const launcher = part<HTMLDivElement>(shadow, ".launcher");
  const reviewButton = part<HTMLButtonElement>(launcher, "[data-review]");
  const screenshotButton = part<HTMLButtonElement>(launcher, "[data-screenshot]");
  const stopButton = part<HTMLButtonElement>(launcher, "[data-stop]");
  let phase: Phase = "idle";
  let hovered: Element | null = null;
  let commentBox: HTMLDivElement | null = null;
  /** What the screenshot tool put on the page: the shade, the region and the label of its size. */
  let captureParts: HTMLElement[] = [];
  /** Takes back the last mark of the region that is marked up. */
  let undoMark: (() => void) | null = null;
  /** The sessions Hunt answered last, and the entry of the dropdown the person chose last. */
  let sessions: ReviewSessions | undefined;
  let chosenSession: string | undefined;

  const isOwn = (target: EventTarget | null) => target === host;
  /** The widget's element that has the focus. */
  const focused = () => (shadow.activeElement instanceof HTMLElement ? shadow.activeElement : null);

  function showHighlight(element: Element): void {
    const rect = element.getBoundingClientRect();
    Object.assign(highlight.style, { display: "block", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    label.textContent = describe(element);
    label.style.top = rect.top < 24 ? `${rect.height + 2}px` : "-22px";
  }

  /** Shows the launcher's buttons of the phase; "Screenshot" only where Hunt can capture, on a page with the binding. */
  function showLauncher(): void {
    reviewButton.hidden = phase !== "idle";
    screenshotButton.hidden = phase !== "idle" || !hasBinding(globals);
    stopButton.hidden = phase === "idle";
  }

  function setPhase(next: Phase): void {
    phase = next;
    showLauncher();
    if (next === "idle") {
      highlight.style.display = "none";
      hovered = null;
      commentBox?.remove();
      commentBox = null;
      for (const capturePart of captureParts) {
        capturePart.remove();
      }
      captureParts = [];
      undoMark = null;
    }
  }

  function onPointerMove(event: PointerEvent): void {
    if (phase !== "picking") return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || isOwn(target) || target === hovered) return;
    hovered = target;
    showHighlight(target);
  }

  function onClick(event: MouseEvent): void {
    if (phase !== "picking" || isOwn(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    const picked = document.elementFromPoint(event.clientX, event.clientY) ?? hovered;
    if (!picked || isOwn(picked)) return;
    showHighlight(picked);
    phase = "commenting";
    openCommentBox({
      name: describe(picked),
      noun: "comment",
      anchor: picked.getBoundingClientRect(),
      placeholder: "What should the agent change here?",
      needsComment: true,
      handOver: (comment, delivery) => deliverAnnotation(annotationOf(picked, comment), delivery, globals, postJson),
    });
  }

  /** Keeps the page from acting on the pointer events of picking, which would follow links and press buttons. */
  function swallow(event: Event): void {
    if (phase !== "picking" || isOwn(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  /** Escape ends the text note that is written, else the phase; ⌘Z takes back the last mark unless a text is edited. */
  function onKeyDown(event: KeyboardEvent): void {
    if (phase === "idle") return;
    const editsText = focused()?.matches("textarea, .note") ?? false;
    const isUndo = phase === "marking" && !editsText && event.key.toLowerCase() === "z" && (event.metaKey || event.ctrlKey) && !event.shiftKey;
    if (event.key !== "Escape" && !isUndo) return;
    event.preventDefault();
    event.stopPropagation();
    if (isUndo) {
      undoMark?.();
    } else if (focused()?.matches(".note")) {
      focused()?.blur();
    } else {
      setPhase("idle");
    }
  }

  /** Opens the comment box of `subject`, which hands its comment over and ends the phase once that worked. */
  function openCommentBox(subject: CommentSubject): void {
    commentBox?.remove();
    const box = document.createElement("div");
    box.className = "box";
    // Only a Chrome Hunt is attached to knows the sessions and can send; a preview host adds to the VM's session.
    const isAttached = hasBinding(globals);
    const handOver = isAttached
      ? `<div class="split"><button class="action primary" type="button" data-send>Send</button><button class="action primary" type="button" data-more
  aria-haspopup="menu" aria-expanded="false" title="More ways to hand the ${subject.noun} over">${CHEVRON_DOWN}</button><div class="menu" role="menu" hidden><button
  type="button" role="menuitem" data-add>Add to session</button></div></div>`
      : `<button class="action primary" type="button" data-add>Add</button>`;
    box.innerHTML = `<div class="target"></div>
<select aria-label="The session the ${subject.noun} goes to" hidden></select>
<textarea></textarea>
<div class="error" hidden></div>
<div class="actions"><button class="action" type="button" data-cancel>Cancel</button>${handOver}</div>`;
    const target = part<HTMLDivElement>(box, ".target");
    const select = part<HTMLSelectElement>(box, "select");
    const textarea = part<HTMLTextAreaElement>(box, "textarea");
    const error = part<HTMLDivElement>(box, ".error");
    const addButton = part<HTMLButtonElement>(box, "[data-add]");
    const sendButton = box.querySelector<HTMLButtonElement>("[data-send]");
    const moreButton = box.querySelector<HTMLButtonElement>("[data-more]");
    const menu = box.querySelector<HTMLDivElement>(".menu");
    const buttons = [addButton, sendButton, moreButton].filter((button) => button !== null);
    if (subject.controls) {
      box.prepend(subject.controls);
    }
    target.textContent = subject.name;
    target.title = subject.name;
    textarea.placeholder = subject.placeholder;
    textarea.maxLength = ANNOTATION_LIMITS.comment;
    let isDelivering = false;
    const enableButtons = () => {
      for (const button of buttons) {
        button.disabled = isDelivering || (subject.needsComment && !textarea.value.trim());
      }
    };
    enableButtons();
    textarea.addEventListener("input", enableButtons);
    part<HTMLButtonElement>(box, "[data-cancel]").addEventListener("click", () => setPhase("idle"));

    const showMenu = (isShown: boolean) => {
      if (!menu || !moreButton) return;
      // The menu opens upwards where the viewport has no room below the box.
      const opensUp = box.getBoundingClientRect().bottom + MENU_ROOM > window.innerHeight;
      Object.assign(menu.style, opensUp ? { top: "auto", bottom: "calc(100% + 4px)" } : { top: "calc(100% + 4px)", bottom: "auto" });
      menu.hidden = !isShown;
      moreButton.setAttribute("aria-expanded", String(isShown));
    };
    moreButton?.addEventListener("click", () => showMenu(Boolean(menu?.hidden)));
    box.addEventListener("click", (event) => {
      if (event.target instanceof Node && !moreButton?.contains(event.target)) {
        showMenu(false);
      }
    });

    /** Lists `known` in the dropdown below "New sub session" and selects the entry chosen last, else the Chrome's session. */
    const listSessions = (known: ReviewSessions) => {
      const entries = [{ value: NEW_SESSION, label: "New sub session" }, ...known.sessions.map((session) => ({ value: session.id, label: `${session.isSub ? "↳ " : ""}${session.title}` }))];
      select.replaceChildren(
        ...entries.map((entry) => {
          const option = document.createElement("option");
          option.value = entry.value;
          option.textContent = entry.label;
          return option;
        }),
      );
      const preferred = [select.hidden ? undefined : select.value, chosenSession, known.own].find((value) => entries.some((entry) => entry.value === value));
      select.value = preferred ?? NEW_SESSION;
      select.hidden = false;
    };
    select.addEventListener("change", () => {
      chosenSession = select.value;
    });
    if (sessions) {
      listSessions(sessions);
    }
    requestSessions(globals, (answered) => {
      sessions = answered;
      if (commentBox === box) {
        listSessions(answered);
      }
    });

    /** Where the annotation goes: the dropdown's session, the Chrome's own while Hunt has not answered the sessions. */
    const deliveryOf = (sends: boolean): AnnotationDelivery | undefined => {
      if (!isAttached) return undefined;
      if (select.hidden) return { isNew: false, sends };
      return select.value === NEW_SESSION ? { isNew: true, sends } : { sessionId: select.value, isNew: false, sends };
    };

    const sessionName = (delivery: AnnotationDelivery): string => {
      if (delivery.isNew) return "a new sub session";
      const title = sessions?.sessions.find((session) => session.id === delivery.sessionId)?.title;
      return title ? `"${shorten(title, 40)}"` : "the session";
    };

    async function handOverComment(sends: boolean): Promise<void> {
      const comment = textarea.value.trim();
      if ((subject.needsComment && !comment) || isDelivering) return;
      isDelivering = true;
      enableButtons();
      error.hidden = true;
      const delivery = deliveryOf(sends);
      try {
        await subject.handOver(comment, delivery);
        setPhase("idle");
        if (!delivery) {
          toast("Added to the session's next prompt in Hunt");
        } else {
          toast(`${delivery.sends ? "Sent" : "Added"} to ${sessionName(delivery)} in Hunt`);
        }
      } catch (failure) {
        error.textContent = `Could not ${sends ? "send" : "add"} the ${subject.noun}: ${failure instanceof Error ? failure.message : String(failure)}`;
        error.hidden = false;
        isDelivering = false;
        enableButtons();
      }
    }

    addButton.addEventListener("click", () => void handOverComment(false));
    sendButton?.addEventListener("click", () => void handOverComment(true));
    textarea.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      void handOverComment(isAttached);
    });
    shadow.append(box);
    placeBox(box, subject.anchor);
    commentBox = box;
    textarea.focus();
  }

  /**
   * Starts the screenshot tool: a shade over the page takes the pointer, and a drag on it selects the region, which
   * shows the page while the rest is dimmed. A drag too short to be a region selects nothing and the next one counts.
   */
  function startSelecting(): void {
    setPhase("selecting");
    const shade = document.createElement("div");
    shade.className = "shade";
    const region = document.createElement("div");
    region.className = "region";
    region.hidden = true;
    region.innerHTML = `<svg aria-hidden="true"></svg>`;
    const size = document.createElement("div");
    size.className = "size";
    size.hidden = true;
    let corner: Point | undefined;
    let selected: AnnotationRect | undefined;

    shade.addEventListener("pointerdown", (event) => {
      if (phase !== "selecting" || event.button !== 0) return;
      event.preventDefault();
      corner = { x: event.clientX, y: event.clientY };
      shade.setPointerCapture(event.pointerId);
    });
    shade.addEventListener("pointermove", (event) => {
      if (phase !== "selecting" || !corner) return;
      const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
      const rect = regionBetween(corner, { x: event.clientX, y: event.clientY }, viewport);
      selected = rect;
      Object.assign(region.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      region.hidden = false;
      size.textContent = `${rect.width} × ${rect.height}`;
      // The size stands below the region's corner, inside the region where the viewport ends there.
      const below = rect.y + rect.height + 6;
      Object.assign(size.style, { left: `${rect.x}px`, top: `${below + 20 <= viewport.height ? below : rect.y + rect.height - 24}px` });
      size.hidden = false;
    });
    const endDrag = () => {
      const rect = selected;
      corner = undefined;
      selected = undefined;
      size.hidden = true;
      if (phase !== "selecting") return;
      if (rect && isRegion(rect)) {
        shade.toggleAttribute("data-marking", true);
        startMarking(region, rect);
      } else {
        region.hidden = true;
      }
    };
    shade.addEventListener("pointerup", endDrag);
    shade.addEventListener("pointercancel", endDrag);
    // The page stays where it is below the region and its marks.
    for (const surface of [shade, region]) {
      surface.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });
    }
    shadow.append(shade, region, size);
    captureParts = [shade, region, size];
  }

  /**
   * Lets the person mark up `region`, which shows `rect` of the page: the pen draws strokes into its SVG, the text tool
   * places a note where it clicks and edits the one it clicks on, both in the chosen colour. The comment box below it
   * carries the tools and hands the region over: the notes end, the widget's controls leave the page, Hunt captures the
   * region with the marks, and the controls come back when that failed.
   */
  function startMarking(region: HTMLDivElement, rect: AnnotationRect): void {
    phase = "marking";
    const strokes = part<SVGSVGElement>(region, "svg");
    const marks: Element[] = [];
    let tool: "pen" | "text" = "pen";
    let color = MARK_COLORS[0];
    let stroke: { path: SVGPathElement; points: Point[] } | undefined;
    /** Whether the pointer went down while a note was written, so its click only ends that note. */
    let endsNote = false;

    const controls = document.createElement("div");
    controls.className = "tools";
    controls.title = "Drag to move";
    const swatches = MARK_COLORS.map((swatch) => `<button class="swatch" type="button" data-color="${swatch}" title="Colour" style="background: ${swatch}"></button>`);
    controls.innerHTML = `<button class="tool" type="button" data-tool="pen" title="Pen">✎</button><button class="tool" type="button" data-tool="text" title="Text"><b>T</b></button>${swatches.join("")}<button
  class="tool" type="button" data-undo title="Undo (⌘Z)" disabled>↶</button>`;
    const toolButtons = [...controls.querySelectorAll<HTMLButtonElement>("[data-tool]")];
    const swatchButtons = [...controls.querySelectorAll<HTMLButtonElement>("[data-color]")];
    const undoButton = part<HTMLButtonElement>(controls, "[data-undo]");

    const showChoice = () => {
      region.dataset.tool = tool;
      for (const button of toolButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
      }
      for (const button of swatchButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.color === color));
      }
    };
    for (const button of toolButtons) {
      button.addEventListener("click", () => {
        tool = button.dataset.tool === "text" ? "text" : "pen";
        showChoice();
      });
    }
    for (const button of swatchButtons) {
      button.addEventListener("click", () => {
        color = button.dataset.color ?? color;
        showChoice();
      });
    }
    showChoice();

    const addMark = (mark: Element) => {
      marks.push(mark);
      undoButton.disabled = false;
    };
    const removeMark = (mark: Element | undefined) => {
      if (!mark) return;
      mark.remove();
      marks.splice(marks.indexOf(mark), 1);
      undoButton.disabled = marks.length === 0;
    };
    undoMark = () => removeMark(marks[marks.length - 1]);
    undoButton.addEventListener("click", undoMark);

    const pointIn = (event: MouseEvent): Point => ({ x: event.clientX - rect.x, y: event.clientY - rect.y });

    region.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      endsNote = focused()?.matches(".note") ?? false;
      if (tool !== "pen") return;
      // The focus leaves the comment and a note, so ⌘Z takes back strokes and the note ends.
      event.preventDefault();
      focused()?.blur();
      const path = document.createElementNS(SVG_NAMESPACE, "path");
      const looks = { fill: "none", stroke: color, "stroke-width": String(STROKE_WIDTH), "stroke-linecap": "round", "stroke-linejoin": "round" };
      for (const [name, value] of Object.entries(looks)) {
        path.setAttribute(name, value);
      }
      stroke = { path, points: [pointIn(event)] };
      path.setAttribute("d", strokePath(stroke.points));
      strokes.append(path);
      addMark(path);
      region.setPointerCapture(event.pointerId);
    });
    region.addEventListener("pointermove", (event) => {
      if (!stroke) return;
      stroke.points.push(pointIn(event));
      stroke.path.setAttribute("d", strokePath(stroke.points));
    });
    const endStroke = () => {
      stroke = undefined;
    };
    region.addEventListener("pointerup", endStroke);
    region.addEventListener("pointercancel", endStroke);

    const editNote = (note: HTMLElement) => {
      note.contentEditable = "plaintext-only";
      note.focus();
      getSelection()?.selectAllChildren(note);
      getSelection()?.collapseToEnd();
    };
    region.addEventListener("click", (event) => {
      if (tool !== "text" || endsNote) return;
      if (event.target instanceof HTMLElement && event.target.matches(".note")) {
        editNote(event.target);
        return;
      }
      const note = document.createElement("div");
      note.className = "note";
      const point = pointIn(event);
      Object.assign(note.style, { color, left: `${point.x}px`, top: `${point.y - NOTE_LINE_HEIGHT / 2}px` });
      // Enter ends the note, ⇧Enter starts its next line; a note left empty goes.
      note.addEventListener("keydown", (keyEvent) => {
        if (keyEvent.key !== "Enter" || keyEvent.shiftKey) return;
        keyEvent.preventDefault();
        note.blur();
      });
      note.addEventListener("blur", () => {
        note.removeAttribute("contenteditable");
        if (!note.textContent?.trim()) {
          removeMark(note);
        }
      });
      region.append(note);
      addMark(note);
      editNote(note);
    });

    // The box moves with a drag of its tool row, off a region it would cover.
    let grip: Point | undefined;
    controls.addEventListener("pointerdown", (event) => {
      const box = controls.parentElement;
      if (event.target !== controls || event.button !== 0 || !box) return;
      const bounds = box.getBoundingClientRect();
      grip = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      controls.setPointerCapture(event.pointerId);
    });
    controls.addEventListener("pointermove", (event) => {
      const box = controls.parentElement;
      if (!grip || !box) return;
      const left = Math.min(Math.max(0, event.clientX - grip.x), window.innerWidth - box.offsetWidth);
      const top = Math.min(Math.max(0, event.clientY - grip.y), window.innerHeight - box.offsetHeight);
      Object.assign(box.style, { left: `${left}px`, top: `${top}px` });
    });
    const endGrip = () => {
      grip = undefined;
    };
    controls.addEventListener("pointerup", endGrip);
    controls.addEventListener("pointercancel", endGrip);

    /** Takes the widget's controls off the page, or puts them back; the region and its marks stay. */
    const setCapturing = (isCapturing: boolean) => {
      region.toggleAttribute("data-capturing", isCapturing);
      for (const control of [launcher, commentBox, shadow.querySelector(".toast")]) {
        control?.toggleAttribute("data-off", isCapturing);
      }
    };

    openCommentBox({
      name: `Screenshot · ${rect.width} × ${rect.height}`,
      noun: "screenshot",
      anchor: region.getBoundingClientRect(),
      placeholder: "What should the agent do with it? (optional)",
      needsComment: false,
      controls,
      handOver: async (comment, delivery) => {
        if (!delivery) throw new Error("Hunt is not attached to this page");
        focused()?.blur();
        const notes = [...region.querySelectorAll(".note")].map((note) => note.textContent?.trim() ?? "").filter(Boolean);
        setCapturing(true);
        try {
          await deliverRegion(regionAnnotation(rect, notes, comment, host), delivery, globals);
        } finally {
          setCapturing(false);
        }
      },
    });
  }

  function toast(message: string): void {
    shadow.querySelector(".toast")?.remove();
    const note = document.createElement("div");
    note.className = "toast";
    note.textContent = message;
    shadow.append(note);
    setTimeout(() => note.remove(), TOAST_MS);
  }

  reviewButton.addEventListener("click", () => setPhase("picking"));
  screenshotButton.addEventListener("click", startSelecting);
  stopButton.addEventListener("click", () => setPhase("idle"));
  showLauncher();
  // Keys typed into the comment box stay inside the widget, so the page's shortcuts do not fire.
  for (const type of ["keydown", "keyup", "keypress"]) {
    shadow.addEventListener(type, (event) => {
      if ((event as KeyboardEvent).key !== "Escape") {
        event.stopPropagation();
      }
    });
  }
  document.addEventListener("pointermove", onPointerMove, true);
  document.addEventListener("click", onClick, true);
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick", "contextmenu"]) {
    document.addEventListener(type, swallow, true);
  }
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("scroll", () => {
    if (phase === "idle" || !hovered) return;
    showHighlight(hovered);
  }, true);
  document.documentElement.append(host);
  return showLauncher;
}

/** Puts the comment box below `edges`, else above them, within the viewport. */
function placeBox(box: HTMLDivElement, edges: Edges): void {
  const margin = 8;
  const width = box.offsetWidth || 320;
  const height = box.offsetHeight || 160;
  const left = Math.min(Math.max(margin, edges.left), window.innerWidth - width - margin);
  const below = edges.bottom + margin;
  const top = below + height <= window.innerHeight ? below : Math.max(margin, edges.top - height - margin);
  Object.assign(box.style, { left: `${Math.max(margin, left)}px`, top: `${top}px` });
}

/** A short name of the element for the label and the comment box: tag, id and classes, then its source location or component. */
function describe(element: Element): string {
  const source = sourceOf(element);
  const name = `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}${[...element.classList].slice(0, 2).map((className) => `.${className}`).join("")}`;
  if (source) return `${name} · ${source.file.split("/").pop()}:${source.line}`;
  const component = componentOf(element);
  return component ? `${name} · ${component.name}` : name;
}

function componentOf(element: Element): BrowserAnnotation["component"] {
  return angularComponent(element, (window as unknown as { ng?: unknown }).ng);
}

function sourceOf(element: Element): BrowserAnnotation["source"] {
  let current: Element | null = element;
  for (let depth = 0; current && depth < MAX_SOURCE_ANCESTORS; depth++) {
    const source = reactSource(current) ?? attributeSource((name) => current?.getAttribute(name) ?? null);
    if (source) return source;
    current = current.parentElement;
  }
  return undefined;
}

function chainOf(element: Element): ElementStep[] {
  const chain: ElementStep[] = [];
  for (let current: Element | null = element; current; current = current.parentElement) {
    const tagName = current.tagName;
    const siblings = current.parentElement ? [...current.parentElement.children].filter((sibling) => sibling.tagName === tagName) : [current];
    chain.push({
      tagName: tagName.toLowerCase(),
      id: current.id,
      classNames: [...current.classList],
      indexOfType: siblings.indexOf(current) + 1,
      countOfType: siblings.length,
    });
  }
  return chain;
}

function isUniqueSelector(selector: string): boolean {
  try {
    return document.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
}

/** `annotation` with where the page says `element` is rendered: its source location and its component. */
function withOrigin(annotation: BrowserAnnotation, element: Element): BrowserAnnotation {
  const source = sourceOf(element);
  if (source) {
    annotation.source = source;
  }
  const component = componentOf(element);
  if (component) {
    annotation.component = component;
  }
  return annotation;
}

function annotationOf(element: Element, comment: string): BrowserAnnotation {
  const rect = element.getBoundingClientRect();
  const computed = getComputedStyle(element);
  const annotation: BrowserAnnotation = {
    url: shorten(location.href, ANNOTATION_LIMITS.url),
    title: shorten(document.title, ANNOTATION_LIMITS.title),
    selector: shorten(cssSelector(chainOf(element), isUniqueSelector), ANNOTATION_LIMITS.selector),
    text: shorten(element instanceof HTMLElement ? element.innerText : (element.textContent ?? ""), ANNOTATION_LIMITS.text),
    outerHtml: shortenHtml(element.outerHTML),
    rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    styles: pickStyles((property) => computed.getPropertyValue(property)),
    comment: comment.slice(0, ANNOTATION_LIMITS.comment),
  };
  return withOrigin(annotation, element);
}

/**
 * The smallest element of the page whose box holds `rect`, from the one at its centre upwards, the root element at
 * most; `host`, the widget's own element, lies over the page there and is none of it.
 */
function enclosingElement(rect: AnnotationRect, host: Element): Element {
  const atCentre = document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).find((element) => element !== host);
  let current = atCentre ?? document.documentElement;
  while (current.parentElement && !holdsRegion(current.getBoundingClientRect(), rect)) {
    current = current.parentElement;
  }
  return current;
}

/** The annotation of the region `rect` with the text `notes` written onto it: its element is the smallest one around it. */
function regionAnnotation(rect: AnnotationRect, notes: readonly string[], comment: string, host: Element): BrowserAnnotation {
  const element = enclosingElement(rect, host);
  const annotation: BrowserAnnotation = {
    kind: "region",
    url: shorten(location.href, ANNOTATION_LIMITS.url),
    title: shorten(document.title, ANNOTATION_LIMITS.title),
    selector: shorten(cssSelector(chainOf(element), isUniqueSelector), ANNOTATION_LIMITS.selector),
    text: notes.join("\n").slice(0, ANNOTATION_LIMITS.text),
    outerHtml: "",
    rect,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    styles: {},
    comment: comment.slice(0, ANNOTATION_LIMITS.comment),
  };
  return withOrigin(annotation, element);
}

const postJson: PostJson = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, credentials: "same-origin" });

const globals = window as unknown as Record<string, unknown>;
const mounted = globals[GUARD];
if (typeof mounted === "function") {
  // Hunt injects this copy once it attached to a page that carries the widget already, so the binding is there by now.
  mounted();
} else if (!mounted && window.top === window) {
  let showLauncher = () => {};
  globals[GUARD] = () => showLauncher();
  const mount = () => {
    showLauncher = start();
  };
  const timing = mountTiming({ readyState: document.readyState, hasRoot: !!document.documentElement, hasBody: !!document.body });
  if (timing === "now") {
    mount();
  } else if (timing === "afterParsing") {
    document.addEventListener("DOMContentLoaded", mount, { once: true });
  }
}
