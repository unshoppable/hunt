import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { AvailableCommand } from "@agentclientprotocol/sdk";
import type { StoredBrowserAnnotation } from "../../../../../libs/domain/src/review/browser-annotation.utils.ts";
import type { PullRequestRef } from "../../sessions/session.types";
import type { Screenshot } from "../chat.types";
import { useSettingsStore } from "../../settings/settings.store";
import type { PromptDraft, QueuedPrompt } from "../chat.store-slice";
import { PillSelect } from "../PillSelect";
import { appendPromptTexts, QueuedPrompts, useReturnedPrompts } from "./QueuedPrompts";
import { ScreenshotTrigger, screenshotUrl } from "../ScreenshotPicker";
import { assetUrl, commands as ipcCommands } from "../../ipc/commands";
import { CLEAR_BUTTON, SEND_BUTTON } from "../../ui/buttons.constants";
import type { DropdownOption } from "../../ui/floating-menu.utils";
import { CloseIcon, EraserIcon, GitHubIcon, SendIcon } from "../../ui/Icons";
import { ResizeGrips } from "../../ui/ResizeGrips";
import { useAutoGrow, useTextareaDrag } from "../../ui/auto-grow.hook";
import { useDismiss } from "../../ui/dismiss.hook";
import { isShortcut } from "../../ui/shortcuts.utils";
import { useShortcutLabel } from "../../ui/shortcut-label.hook";
import { matchCommands, slashQueryOf } from "./slash-commands.utils";
import { codePasteText, EDITOR_CLIPBOARD_TYPE, editorCopyLanguage } from "../code-paste.utils";
import { fileReference, insertImageReference, insertReference, removeImageReference, shiftImageReferences } from "../image-references.utils";
import { useFileDrop } from "../file-drop.hook";
import { attachMentionedImages, pathMentions } from "../path-mention.utils";
import { pastedPaths } from "../path-paste.utils";
import { annotationCaption, annotationElementLabel, annotationScreenshots, annotationTooltip, promptWithAnnotations } from "./annotation-prompt.utils";
import { AnnotationChip } from "./AnnotationChip";

/** One agent config dropdown (model, effort, …) shown in the prompt toolbar. */
export type ConfigSelect = { id: string; name: string; value: string; choices: DropdownOption[] };

/**
 * Accent color of the mode pill, matching the Claude Code dark theme (autoAccept, planMode, warning); bypass uses a
 * pastel red instead of the theme's error red. Manual mode stays neutral.
 */
const MODE_CLASS: Record<string, string | undefined> = {
  acceptEdits: "text-[#af87ff]",
  plan: "text-[#48968c]",
  auto: "text-[#ffc107]",
  bypassPermissions: "text-[#f098a4]",
};

/** The × that appears on a hovered attachment or annotation chip and removes it. */
const REMOVE_CHIP_BUTTON =
  "absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border border-neutral-500 bg-neutral-800 text-neutral-200 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-neutral-700";

/** Share of the window height the text area may be dragged to at most. */
const MAX_PROMPT_HEIGHT_SHARE = 0.6;

/**
 * The prompt box: a rounded card with the text area, the review widget's annotations, attached screenshots,
 * slash-command suggestions and a toolbar of model, effort and mode pills. Dragging its top edge makes the text area
 * taller; the height is remembered until it is dragged back to the two lines the box starts with. Used inside a session
 * and, with an `extension` bar for repository and branch, as the start view's composer. The screenshot picker sits in the left margin of the box. While the agent
 * is busy, sending adds the prompt to the running turn when the agent steers, and otherwise queues it (shown above the
 * box) for the end of the running turn; the send button therefore
 * never turns into a stop button, Escape stops the turn. The send-now shortcut (⌃↩, ⌘↩) sends the prompt at once, stopping
 * the running turn; while the box is empty it sends the first queued prompt instead.
 */
export function PromptInput({
  isBusy,
  isStarting = false,
  steers = false,
  isBlocked,
  queue = [],
  onTakeQueue = () => [],
  onUnqueue = () => {},
  header,
  modeId,
  modes,
  configSelects,
  context,
  commands,
  onSend,
  onSendNow = onSend,
  onClear,
  onCycleMode,
  onModeChange,
  onConfigChange,
  pullRequest,
  extension,
  initialDraft = null,
  onDraftChange,
  placeholder = "Ask anything, / for commands",
  hint = "",
  dropZoneRef,
  onAttachFiles,
  annotations = [],
  onRemoveAnnotation = () => {},
  onAnnotationsSent = () => {},
}: {
  isBusy: boolean;
  /** The agent is starting (also `isBusy` then): prompts queue until it runs, and there is no turn to interrupt or stop. */
  isStarting?: boolean;
  /** A prompt sent while the agent is busy goes into the running turn instead of the queue (see `steersPrompt`). */
  steers?: boolean;
  /** A pending permission request owns the keyboard; the prompt is disabled until it is answered. */
  isBlocked: boolean;
  /** Prompts sent while the agent was busy, waiting for the running turn to end. */
  queue?: QueuedPrompt[];
  /** Empties the queue and returns its prompts; they come back into the box when the turn was stopped or failed. */
  onTakeQueue?: () => QueuedPrompt[];
  /** Takes one prompt out of the queue, after the box took it back. */
  onUnqueue?: (promptId: string) => void;
  /** Row between the queued prompts and the box, e.g. the context meter and the Guardrail button of a session. */
  header?: ReactNode;
  /** Sends a prompt at once while the agent is busy, interrupting the running turn (the send-now shortcut, or the queued row's button). */
  onSendNow?: (text: string, images: Screenshot[]) => void;
  /** The agent's permission mode; `null` hides the mode select, as for an agent on a VM, which always bypasses permissions. */
  modeId: string | null;
  modes: DropdownOption[];
  configSelects: ConfigSelect[];
  /** Toolbar control right of the mode pill, e.g. the button listing the guardrails in the agent's context. */
  context?: ReactNode;
  commands: AvailableCommand[];
  onSend: (text: string, images: Screenshot[]) => void;
  /** Clears the conversation like typing `/clear`; the clear button is only shown when this is given. */
  onClear?: () => void;
  onCycleMode: () => void;
  onModeChange: (modeId: string) => void;
  onConfigChange: (configId: string, value: string) => void;
  /** The pull request the session reviews; shown as a GitHub badge in the toolbar that opens it in the browser. */
  pullRequest?: PullRequestRef | null;
  /** Secondary bar attached below the box, e.g. the repository and base branch of a session to be created. */
  extension?: ReactNode;
  /** Text and attachments the box starts with, e.g. a prompt whose session could not be created. */
  initialDraft?: PromptDraft | null;
  /** Called with the text and attachments whenever they change, so the caller can keep what the box holds beyond its lifetime. */
  onDraftChange?: (draft: PromptDraft) => void;
  placeholder?: string;
  /** Text under the box, e.g. what is still missing before a session can start; none inside a session. */
  hint?: string;
  /** Element whose area takes dropped files as attachments; the box itself without it. */
  dropZoneRef?: RefObject<HTMLElement | null>;
  /**
   * Copies dropped folders and files that are not images to where the agent reads them and resolves with the paths the prompt names
   * them by; without it the box takes dropped images only.
   */
  onAttachFiles?: (paths: string[]) => Promise<string[]>;
  /**
   * Annotations of the review widget on the session's preview page, shown as chips above the text; the next prompt takes
   * them along (`promptWithAnnotations`), also without text, unless it is a slash command.
   */
  annotations?: StoredBrowserAnnotation[];
  onRemoveAnnotation?: (annotationId: string) => void;
  /** Called once a sent or queued prompt took the annotations along. */
  onAnnotationsSent?: () => void;
}) {
  const interruptShortcut = useShortcutLabel("chat.interrupt");
  const sendNowShortcut = useShortcutLabel("chat.sendNow");
  const [text, setText] = useState(initialDraft?.text ?? "");
  const [attachments, setAttachments] = useState<Screenshot[]>(initialDraft?.images ?? []);
  const [suggestionIndex, setSuggestionIndex] = useState(0);
  /** Set when Escape or a click outside closed the suggestions for the current text; typing shows them again. */
  const [isSuggestionsDismissed, setIsSuggestionsDismissed] = useState(false);
  /** Shown under the box after a drop that attached nothing; cleared by the next successful drop or after a while. */
  const [dropError, setDropError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const suggestionsRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** Where the caret goes once the text holds a freshly inserted image reference. */
  const pendingCaretRef = useRef<number | null>(null);
  /** Set while a submitted prompt waits for the images its text names, so a second Enter does not send it twice. */
  const isSubmittingRef = useRef(false);
  const promptHeight = useSettingsStore((state) => state.promptHeight);
  const setPromptHeight = useSettingsStore((state) => state.setPromptHeight);
  const heightDrag = useTextareaDrag(textareaRef, promptHeight, setPromptHeight, () => window.innerHeight * MAX_PROMPT_HEIGHT_SHARE);

  const slashQuery = isSuggestionsDismissed ? null : slashQueryOf(text);
  const suggestions = slashQuery === null ? [] : matchCommands(commands, slashQuery);
  const selectedSuggestion = suggestions[Math.min(suggestionIndex, suggestions.length - 1)];
  const canSend = Boolean(text.trim() || attachments.length || annotations.length) && !isBlocked;

  useDismiss(suggestionsRef, () => setIsSuggestionsDismissed(true), { anchorRefs: [textareaRef], isEnabled: suggestions.length > 0 });
  useAutoGrow(textareaRef, text, 8, heightDrag.minHeight);

  useEffect(() => {
    if (!isBlocked) {
      textareaRef.current?.focus();
    }
  }, [isBlocked]);

  useReturnedPrompts(isBusy, queue, onTakeQueue, takeBack);

  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  useEffect(() => {
    onDraftChangeRef.current?.({ text, images: attachments });
  }, [text, attachments]);

  useEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    textareaRef.current?.setSelectionRange(caret, caret);
  }, [text]);

  const isDropTarget = useFileDrop(dropZoneRef ?? rootRef, {
    acceptsFiles: Boolean(onAttachFiles),
    onDrop: (images, others) => {
      setDropError(null);
      addAttachments(images);
      if (!others.length) return;
      if (!onAttachFiles) {
        setDropError(images.length ? "Only the images were attached: other files can be attached once the session runs." : "Only images can be attached here: PNG, JPEG, GIF or WebP.");
        return;
      }
      void onAttachFiles(others).then(
        (paths) => (paths.length ? addFileReferences(paths) : setDropError("Nothing was attached: the dropped path is missing or a folder without files.")),
        (error: unknown) => setDropError(String(error)),
      );
    },
  });

  useEffect(() => {
    if (!dropError) return;
    const timer = window.setTimeout(() => setDropError(null), 5000);
    return () => window.clearTimeout(timer);
  }, [dropError]);

  /**
   * Sends what the box holds. Image files on this Mac whose paths the text names go along as attached images
   * (`attachMentionedImages`); the prompt leaves once the backend said which of the paths name one.
   */
  function submit(sendsNow = false) {
    const trimmed = text.trim();
    const mentions = pathMentions(trimmed);
    if (!mentions.length || isBlocked) {
      send(trimmed, attachments, sendsNow);
      return;
    }
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    void ipcCommands
      .imageFiles([...new Set(mentions.map((mention) => mention.path))])
      .then(
        (found) => attachMentionedImages(trimmed, mentions, found, attachments),
        () => ({ text: trimmed, images: attachments }),
      )
      .then((prompt) => {
        isSubmittingRef.current = false;
        send(prompt.text, prompt.images, sendsNow);
      });
  }

  /** Sends the prompt `trimmed` with the images `attached` and empties the box. */
  function send(trimmed: string, attached: Screenshot[], sendsNow: boolean) {
    // A slash command must start the prompt, so it leaves the annotations for the next prompt.
    const sentAnnotations = trimmed.startsWith("/") ? [] : annotations;
    if ((!trimmed && !attached.length && !sentAnnotations.length) || isBlocked) return;
    // The screenshots of the annotations follow the attached images, as the prompt numbers them.
    const images = [...attached, ...annotationScreenshots(sentAnnotations)];
    const prompt = promptWithAnnotations(sentAnnotations, trimmed, attached.length + 1);
    if (sendsNow) {
      onSendNow(prompt, images);
    } else {
      onSend(prompt, images);
    }
    setText("");
    setAttachments([]);
    if (sentAnnotations.length) {
      onAnnotationsSent();
    }
  }

  /** Sends the queued `prompt` at once, interrupting the running turn. */
  function sendQueuedNow(prompt: QueuedPrompt) {
    onUnqueue(prompt.id);
    onSendNow(prompt.text, prompt.images);
  }

  /** Puts `prompts` back into the box, after the text and attachments it holds; their image references follow. */
  function takeBack(prompts: QueuedPrompt[]) {
    let offset = attachments.length;
    const shifted = prompts.map((prompt) => {
      const text = shiftImageReferences(prompt.text, offset);
      offset += prompt.images.length;
      return { ...prompt, text };
    });
    setText((current) => appendPromptTexts(current, shifted));
    attach(prompts.flatMap((prompt) => prompt.images));
    textareaRef.current?.focus();
  }

  /** Attaches `screenshots` that are not attached yet; returns the attached ones. */
  function attach(screenshots: Screenshot[]): Screenshot[] {
    const known = new Set(attachments.map((attachment) => attachment.path));
    const added = screenshots.filter((screenshot) => !known.has(screenshot.path));
    if (added.length) {
      setAttachments([...attachments, ...added]);
    }
    return added;
  }

  /** Writes a reference to each attached file at `paths` at the caret, into the text the box holds by then. */
  function addFileReferences(paths: string[]) {
    let next = textareaRef.current?.value ?? text;
    let caret = textareaRef.current?.selectionStart ?? next.length;
    for (const path of paths) {
      ({ text: next, caret } = insertReference(next, caret, fileReference(path)));
    }
    setText(next);
    pendingCaretRef.current = caret;
    textareaRef.current?.focus();
  }

  /** Attaches `screenshots`, writes a `[Image #n]` reference for each at the caret and returns the focus to the text. */
  function addAttachments(screenshots: Screenshot[]) {
    const added = attach(screenshots);
    let next = text;
    let caret = textareaRef.current?.selectionStart ?? text.length;
    added.forEach((_, offset) => {
      ({ text: next, caret } = insertImageReference(next, caret, attachments.length + offset + 1));
    });
    if (added.length) {
      setText(next);
      pendingCaretRef.current = caret;
    }
    textareaRef.current?.focus();
  }

  /** Detaches the image at `index` and drops its reference from the text, renumbering the ones after it. */
  function removeAttachment(index: number) {
    setAttachments(attachments.filter((_, other) => other !== index));
    setText(removeImageReference(text, index + 1));
  }

  function completeSuggestion() {
    if (!selectedSuggestion) return;
    setText(`/${selectedSuggestion.name} `);
    setSuggestionIndex(0);
  }

  /**
   * Attaches the image files whose paths were pasted, as a drop of them would; pasted text that is not only paths of
   * existing image files goes in as text.
   */
  function pasteImagePaths(pasted: string, paths: string[]) {
    void ipcCommands.imageFiles(paths).then(
      (images) => (images.length === paths.length ? addAttachments(images) : insertPastedText(pasted)),
      () => insertPastedText(pasted),
    );
  }

  /**
   * Attaches the image files a paste named that gave the page no text: for a copied file, such as the screenshot a
   * capture tool leaves on the clipboard, the webview hides the path from the paste event and writes it into the box
   * itself. The pasted text reaches from `start` to `tailLength` characters before the end; it is taken out again when
   * it consists of paths of image files.
   */
  function attachPastedFilePaths(start: number, tailLength: number) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const inserted = textarea.value.slice(start, textarea.value.length - tailLength);
    const paths = pastedPaths(inserted);
    if (!paths.length) return;
    void ipcCommands.imageFiles(paths).then(
      (images) => {
        if (images.length !== paths.length || textarea.value.slice(start, start + inserted.length) !== inserted) return;
        textarea.focus();
        textarea.setSelectionRange(start, start + inserted.length);
        document.execCommand("delete");
        addAttachments(images);
      },
      () => {},
    );
  }

  /** Inserts `pasted` at the caret as the paste itself would have; the browser's undo takes it back whole. */
  function insertPastedText(pasted: string) {
    textareaRef.current?.focus();
    document.execCommand("insertText", false, pasted);
  }

  /**
   * Pastes several lines copied from one of Hunt's editors as a Markdown fence; the browser's undo takes it back whole.
   * Pasted paths of image files are attached instead (`pasteImagePaths`).
   */
  function onPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const language = editorCopyLanguage(event.clipboardData.getData(EDITOR_CLIPBOARD_TYPE));
    if (language === null) {
      const pasted = event.clipboardData.getData("text/plain");
      const paths = pastedPaths(pasted);
      if (!paths.length) {
        const { value, selectionStart, selectionEnd } = event.currentTarget;
        window.setTimeout(() => attachPastedFilePaths(selectionStart, value.length - selectionEnd), 0);
        return;
      }
      event.preventDefault();
      pasteImagePaths(pasted, paths);
      return;
    }
    const textarea = event.currentTarget;
    const inserted = codePasteText(
      event.clipboardData.getData("text/plain"),
      language,
      textarea.value.slice(0, textarea.selectionStart),
      textarea.value.slice(textarea.selectionEnd),
    );
    if (!inserted) return;
    event.preventDefault();
    document.execCommand("insertText", false, inserted);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (isShortcut(event, "chat.cycleMode")) {
      event.preventDefault();
      onCycleMode();
      return;
    }
    if (suggestions.length) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSuggestionIndex((current) => (current + 1) % suggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSuggestionIndex((current) => (current - 1 + suggestions.length) % suggestions.length);
        return;
      }
      const isCompleteName = selectedSuggestion?.name.toLowerCase() === slashQuery?.toLowerCase();
      if (event.key === "Tab" || (event.key === "Enter" && !isCompleteName)) {
        event.preventDefault();
        completeSuggestion();
        return;
      }
    }
    if (event.defaultPrevented) return;
    if (isShortcut(event, "chat.sendNow")) {
      event.preventDefault();
      if (canSend) {
        submit(true);
      } else if (queue[0] && !isBlocked) {
        sendQueuedNow(queue[0]);
      }
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div ref={rootRef} className="px-9 pb-6 pt-2">
      <div className="chat-column min-w-[400px]">
        <QueuedPrompts
          queue={queue}
          shortcutLabel={canSend ? null : sendNowShortcut}
          onSendNow={sendQueuedNow}
          onTakeBack={(prompt) => {
            onUnqueue(prompt.id);
            takeBack([prompt]);
          }}
        />
        {header ? <div className="mb-2">{header}</div> : null}
        <div
          className={`relative z-10 rounded-2xl border bg-(--surface-input) shadow-lg shadow-black/20 ${isDropTarget ? "border-dashed border-neutral-400" : "border-(--line) focus-within:border-neutral-500"}`}
        >
          {isDropTarget ? (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-(--surface-input)/90 text-sm text-neutral-200">
              {onAttachFiles ? "Drop files or folders to attach them" : "Drop images to attach them"}
            </div>
          ) : null}
          {annotations.length ? (
            <div className="flex flex-wrap gap-2 px-3 pt-3">
              {annotations.map((annotation) => (
                <AnnotationChip
                  key={annotation.id}
                  comment={annotationCaption(annotation.comment)}
                  label={annotationElementLabel(annotation)}
                  title={annotationTooltip(annotation)}
                  imageUrl={annotation.screenshotPath ? assetUrl(annotation.screenshotPath) : undefined}
                >
                  <button
                    type="button"
                    aria-label={`Remove the annotation "${annotationCaption(annotation.comment)}"`}
                    onClick={() => onRemoveAnnotation(annotation.id)}
                    className={REMOVE_CHIP_BUTTON}
                  >
                    <CloseIcon className="size-2.5" />
                  </button>
                </AnnotationChip>
              ))}
            </div>
          ) : null}
          {attachments.length ? (
            <div className="flex flex-wrap gap-2 px-3 pt-3">
              {attachments.map((attachment, index) => (
                <span key={attachment.path} className="group relative block" title={`${attachment.name} – [Image #${index + 1}]`}>
                  <img src={screenshotUrl(attachment)} alt="" className="size-16 rounded-md border border-white/10 bg-black/30 object-cover" />
                  <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[12px] leading-4 text-neutral-200">#{index + 1}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${attachment.name}`}
                    onClick={() => removeAttachment(index)}
                    className={REMOVE_CHIP_BUTTON}
                  >
                    <CloseIcon className="size-2.5" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <textarea
            ref={textareaRef}
            value={text}
            disabled={isBlocked}
            onChange={(event) => {
              setText(event.target.value);
              setSuggestionIndex(0);
              setIsSuggestionsDismissed(false);
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={2}
            placeholder={
              isStarting ? "Enter queues the prompt until the agent runs" : !isBusy ? placeholder : steers ? "Enter adds the prompt to the running turn" : "Enter queues the prompt for after this turn"
            }
            className="block w-full resize-none bg-transparent px-4 py-3 outline-none placeholder:text-neutral-600 disabled:opacity-50"
          />
          {suggestions.length ? (
            <ul
              ref={suggestionsRef}
              role="listbox"
              aria-label="Slash commands"
              className="absolute inset-x-0 bottom-full z-20 mb-2 rounded-xl border border-neutral-600 bg-(--surface-chat) p-1 text-sm shadow-xl shadow-black/50"
            >
              {suggestions.map((command, index) => (
                <li key={command.name} role="option" aria-selected={index === suggestionIndex}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseEnter={() => setSuggestionIndex(index)}
                    onClick={() => {
                      setText(`/${command.name} `);
                      textareaRef.current?.focus();
                    }}
                    className={`flex w-full items-baseline gap-3 rounded px-2.5 py-1.5 text-left ${index === suggestionIndex ? "bg-(--row-selected) text-neutral-100" : "text-neutral-200"}`}
                  >
                    <span className="shrink-0 font-medium">/{command.name}</span>
                    <span className="min-w-0 flex-1 truncate text-neutral-500">{command.description}</span>
                    {command.input?.hint ? <span className="max-w-[40%] truncate text-[12px] text-neutral-500">{command.input.hint}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex items-center border-t border-white/15 px-2 py-1.5">
            {configSelects.map((select) => (
              <Fragment key={select.id}>
                <PillSelect title={select.name} value={select.value} options={select.choices} onChange={(value) => onConfigChange(select.id, value)} />
                <PillSeparator />
              </Fragment>
            ))}
            {modeId ? (
              <PillSelect
                title="Mode (shift+tab to cycle)"
                value={modeId}
                options={modes}
                onChange={onModeChange}
                className={MODE_CLASS[modeId] ?? ""}
              />
            ) : null}
            {context ? (
              <>
                {modeId ? <PillSeparator /> : null}
                {context}
              </>
            ) : null}
            <span className="flex-1" />
            {pullRequest ? (
              <button
                type="button"
                onClick={() => void openUrl(pullRequest.url)}
                title={`Reviewing pull request #${pullRequest.number}; open on GitHub`}
                aria-label={`Open pull request #${pullRequest.number} on GitHub`}
                className="mr-2 flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-neutral-400 transition-colors hover:bg-(--row-hover) hover:text-white"
              >
                <GitHubIcon className="size-4" />#{pullRequest.number}
              </button>
            ) : null}
            <ScreenshotTrigger onPick={addAttachments} className="mr-3" />
            {onClear ? (
              <button
                type="button"
                onClick={onClear}
                disabled={isBusy || isBlocked}
                title="Clear conversation (/clear)"
                className={`${CLEAR_BUTTON} mr-3`}
              >
                <EraserIcon />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => submit()}
              disabled={!canSend}
              title={
                isStarting
                  ? "Queue until the agent runs (enter)"
                  : isBusy
                    ? `${steers ? "Add to the running turn" : "Queue for after this turn"} (enter)${sendNowShortcut ? `; ${sendNowShortcut} sends now` : ""}${interruptShortcut ? `, ${interruptShortcut} stops the turn` : ""}`
                    : "Send (enter)"
              }
              className={SEND_BUTTON}
            >
              <SendIcon />
            </button>
          </div>
          <ResizeGrips edges={{ top: true }} {...heightDrag.grips} />
        </div>
        {extension}
        {dropError ? <div className="px-1 pt-4 text-[13px] text-red-300">{dropError}</div> : null}
        {hint ? <div className="px-1 pt-4 text-[13px] text-neutral-500">{hint}</div> : null}
      </div>
    </div>
  );
}

/** Thin vertical rule between the toolbar pills. */
function PillSeparator() {
  return <span aria-hidden="true" className="mx-1.5 h-4 w-px shrink-0 bg-white/15" />;
}
