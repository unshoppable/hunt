import { createContext, Fragment, isValidElement, memo, useContext, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { findChangeReferences, parseFileLocation, type FileTarget } from "../change-references.utils";
import Markdown, { defaultUrlTransform, type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "../../editor/CodeBlock";
import { monacoLanguage, monacoLanguageForFence } from "../../editor/language-id.utils";
import type { PlanEntry } from "@agentclientprotocol/sdk";
import type { ChatItem, SubagentChat } from "../chat.types";
import { SubagentCard } from "../subagents/SubagentCard";
import { ChatImages } from "../ChatImages";
import { FileReferenceList, FileReferenceRow } from "../FileReferenceList";
import { resolveFileLink, resolveFileReference, type FileIndex } from "../file-links.utils";
import { splitFencedCode } from "../code-paste.utils";
import { huntPromptNotice } from "../hunt-prompt-notice.utils";
import { parseAnnotatedPrompt } from "../prompt/annotation-prompt.utils";
import { SentAnnotationCard } from "../prompt/SentAnnotationCard";
import { QuestionAnswerField } from "../question/QuestionAnswerField";
import { QuestionItemsContext, type QuestionForm } from "../question/question-form.context";
import { findQuestionItems, shownReply } from "../question/question-items.utils";
import { formatMessageTime } from "./message-time.utils";
import { locateExcerpt } from "./code-excerpt.utils";
import { diffFenceOldText, diffFencePatch } from "./diff-fence.utils";
import { HighlightedDiff } from "../../editor/InlineDiff";
import { useLoad } from "../../ui/load.hook";
import { STATUS_DOT, ToolCallCard } from "./ToolCallCard";
import { summarizeActivity } from "./activity-summary.utils";
import { ChevronIcon } from "../../ui/Icons";
import { WorkingIndicator } from "../WorkingIndicator";
import { Collapsible } from "../../ui/Collapsible";
import { useFileIconUrl } from "../../ui/file-icons/file-icons.hook";

/** Consecutive tool calls and thoughts render as one activity card between the chat messages. */
type Block = { kind: "message"; item: ChatItem } | { kind: "activity"; id: string; items: ChatItem[] };

function groupItems(items: ChatItem[]): Block[] {
  const blocks: Block[] = [];
  for (const item of items) {
    const isActivity = item.kind === "tool" || item.kind === "thought";
    const last = blocks[blocks.length - 1];
    if (isActivity && last?.kind === "activity") {
      last.items.push(item);
    } else if (isActivity) {
      blocks.push({ kind: "activity", id: item.id, items: [item] });
    } else {
      blocks.push({ kind: "message", item });
    }
  }
  return blocks;
}

export function MessageList({
  items,
  plan,
  isBusy,
  isVerbose,
  basePath,
  fileIndex = null,
  onOpenFile,
  readFile,
  unreadAfterMessageId = null,
  subagents = {},
  askingSessionId = null,
  onOpenSubagent,
  questionForm = null,
}: {
  items: ChatItem[];
  plan: PlanEntry[];
  isBusy: boolean;
  isVerbose: boolean;
  /** Worktree path of the session, stripped from tool arguments and the places a reply changed. */
  basePath: string;
  /** Files of the worktree; inline code in a reply that names one of them opens it. */
  fileIndex?: FileIndex | null;
  /** Shows a file a reply names in the editor; without it the places are listed without a button. */
  onOpenFile?: (target: FileTarget) => void;
  /** Text of a worktree file by its relative path; the places a reply changed can then show their lines. */
  readFile?: (path: string) => Promise<string>;
  /** The `messageId` of the prompt below which the "unread" line runs; none when no prompt has it. */
  unreadAfterMessageId?: string | null;
  /** The subagents the `subagent` items stand for, by their session ID. */
  subagents?: Record<string, SubagentChat>;
  /** The session whose permission request waits for an answer; marks its subagent's card. */
  askingSessionId?: string | null;
  /** Shows the chat of the subagent `sessionId`; without it the cards are not shown. */
  onOpenSubagent?: (sessionId: string) => void;
  /** The answer fields of the reply that asks the user several questions; that reply shows one under each question. */
  questionForm?: QuestionForm | null;
}) {
  const blocks = groupItems(items);
  const unreadIndex = unreadAfterMessageId ? blocks.findIndex((block) => block.kind === "message" && block.item.kind === "user" && block.item.messageId === unreadAfterMessageId) + 1 : 0;

  function renderBlock(block: Block): ReactNode {
    if (block.kind === "activity") {
      return <ActivityCard items={block.items} isLive={isBusy && block === blocks[blocks.length - 1]} isVerbose={isVerbose} basePath={basePath} onOpenFile={onOpenFile} />;
    }
    const item = block.item;
    if (item.kind === "subagent") {
      const subagent = subagents[item.sessionId];
      if (!subagent || !onOpenSubagent) return null;
      return <SubagentCard subagent={subagent} asks={askingSessionId === item.sessionId} onOpen={() => onOpenSubagent(item.sessionId)} />;
    }
    if (item.kind === "user") {
      const notice = huntPromptNotice(item.text);
      if (notice) {
        return (
          <div title={item.text} className="flex items-center gap-3 text-[13px] text-neutral-500">
            <span className="h-px flex-1 bg-(--line)" />
            {notice}
            {item.at ? <MessageTime at={item.at} /> : null}
            <span className="h-px flex-1 bg-(--line)" />
          </div>
        );
      }
      const annotated = parseAnnotatedPrompt(item.text);
      const text = annotated ? annotated.text : item.text;
      // The screenshots of the annotations show in their cards, the images the user attached above them.
      const screenshotIndexes = new Set(annotated?.annotations.map((annotation) => (annotation.imageNumber ?? 0) - 1));
      const attachedImages = item.images.filter((_, index) => !screenshotIndexes.has(index));
      return (
        <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-(--row-active) px-4 py-2.5 whitespace-pre-wrap break-words text-neutral-100">
          <ChatImages urls={attachedImages} className={text || annotated ? "mb-2" : ""} />
          {annotated ? (
            <div className={`flex flex-col items-start gap-2 whitespace-normal ${text ? "mb-2" : ""}`}>
              {annotated.annotations.map((annotation, index) => (
                <SentAnnotationCard key={index} annotation={annotation} imageUrl={annotation.imageNumber ? item.images[annotation.imageNumber - 1] : undefined} />
              ))}
            </div>
          ) : null}
          <UserText text={text} />
          {item.at ? <MessageTime at={item.at} className="-mb-1 mt-0.5 block text-right text-neutral-400" /> : null}
        </div>
      );
    }
    return item.kind === "agent" ? (
      <AgentMessage
        text={item.text}
        images={item.images}
        at={item.at}
        basePath={basePath}
        fileIndex={fileIndex}
        onOpenFile={onOpenFile}
        readFile={readFile}
        questionForm={questionForm?.itemId === item.id ? questionForm : null}
      />
    ) : null;
  }

  return (
    <div className="flex flex-col gap-5">
      {blocks.map((block, index) => (
        <Fragment key={block.kind === "activity" ? block.id : block.item.id}>
          {index > 0 && index === unreadIndex ? <UnreadLine /> : null}
          {renderBlock(block)}
        </Fragment>
      ))}
      {plan.length ? <PlanCard entries={plan} /> : null}
      {isBusy ? <WorkingIndicator /> : null}
    </div>
  );
}

/** A prompt as written, with its fenced code shown as code blocks like the agent's. */
const UserText = memo(function UserText({ text }: { text: string }) {
  return splitFencedCode(text).map((segment, index) =>
    segment.kind === "code" ? (
      <CodeBlock
        key={index}
        text={segment.text}
        language={monacoLanguageForFence(segment.language)}
        className="my-1.5 overflow-x-auto whitespace-pre rounded-lg border border-(--line) bg-(--surface-inset) px-3 py-2 text-[0.85em] text-[#d4d4d4]"
      />
    ) : (
      <Fragment key={index}>{segment.text}</Fragment>
    ),
  );
});

/** Red line above the first reply the user has not seen yet, labelled in its middle. */
function UnreadLine() {
  return (
    <div role="separator" aria-label="Unread" className="flex items-center gap-2">
      <span className="h-px flex-1 bg-red-400/70" />
      <span className="rounded-full bg-red-400 px-2 py-px text-[12px] font-semibold text-neutral-950">unread</span>
      <span className="h-px flex-1 bg-red-400/70" />
    </div>
  );
}

/** When a message was written, with the full date and time on hover. */
function MessageTime({ at, className = "" }: { at: string; className?: string }) {
  return (
    <time dateTime={at} title={new Date(at).toLocaleString()} className={`text-[12px] tabular-nums ${className}`}>
      {formatMessageTime(at, new Date())}
    </time>
  );
}

/**
 * Markdown-rendered agent turn with its images and the places it changed below, the time it was written and a copy button
 * that appears on hover. With `questionForm`, the reply asks the user several questions: each point of the numbered
 * list it ends with carries an answer field (see `MarkdownListItem`).
 */
const AgentMessage = memo(function AgentMessage({
  text: reply,
  images,
  at,
  basePath,
  fileIndex,
  onOpenFile,
  readFile,
  questionForm,
}: {
  text: string;
  images: string[];
  at?: string;
  basePath: string;
  fileIndex: FileIndex | null;
  onOpenFile?: (target: FileTarget) => void;
  readFile?: (path: string) => Promise<string>;
  questionForm: QuestionForm | null;
}) {
  const text = shownReply(reply);
  const changes = findChangeReferences(reply, basePath);
  const questions = useMemo(
    () => (questionForm ? { form: questionForm, itemsByLine: new Map(findQuestionItems(text).map((item) => [item.line, item])) } : null),
    [questionForm, text],
  );
  const [isCopied, setIsCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(text).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 1500);
    });
  }

  return (
    <div className="group flex flex-col gap-1">
      <QuestionItemsContext value={questions}>
        {text ? <MarkdownText text={text} basePath={basePath} fileIndex={fileIndex} onOpenFile={onOpenFile} readFile={readFile} /> : null}
      </QuestionItemsContext>
      <ChatImages urls={images} className={text ? "mt-1" : ""} />
      {changes.length ? <FileReferenceList locations={changes} onOpen={onOpenFile} readFile={readFile} className="mt-1" /> : null}
      {text || at ? (
        <div className="flex h-7 items-center gap-1">
          {at ? <MessageTime at={at} className="text-neutral-500" /> : null}
          {text ? (
            <button
              type="button"
              onClick={copy}
              className={`${at ? "" : "-ml-2 "}inline-flex h-7 w-fit items-center gap-1 rounded-md px-2 text-[13px] font-medium text-neutral-500 opacity-0 transition-opacity hover:bg-(--row-hover) hover:text-neutral-300 group-hover:opacity-100`}
              title="Copy message"
            >
              <CopyIcon />
              {isCopied ? "Copied" : "Copy"}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/** Agent markdown rendered as a document with the chat's code blocks. */
export function MarkdownText({
  text,
  className = "",
  basePath = "",
  fileIndex = null,
  onOpenFile,
  readFile,
}: {
  text: string;
  className?: string;
  /** Worktree path that absolute file places of code blocks and inline code are made relative to. */
  basePath?: string;
  /** Files of the worktree; inline code naming one of them, or a link to one, becomes a link when `onOpenFile` is given. */
  fileIndex?: FileIndex | null;
  /** Shows the file place of a code block, or the file inline code or a link names, in the editor; without it nothing is a file link. */
  onOpenFile?: (target: FileTarget) => void;
  /** Text of a worktree file by its relative path; the file place of a code block then follows the lines its code stands on. */
  readFile?: (path: string) => Promise<string>;
}) {
  const components = useMemo<Components>(
    () => ({
      p: ({ node, children }) => <p className={isTitleParagraph(node) ? "markdown-title" : undefined}>{children}</p>,
      pre: ({ node, children }) => (
        <MarkdownCodeBlock node={node} basePath={basePath} onOpenFile={onOpenFile} readFile={readFile}>
          {children}
        </MarkdownCodeBlock>
      ),
      code: ({ className: codeClassName, children }) => (
        <InlineCode className={codeClassName} basePath={basePath} fileIndex={fileIndex} onOpenFile={onOpenFile}>
          {children}
        </InlineCode>
      ),
      a: ({ href, title, children }) => {
        const target = href && fileIndex && onOpenFile ? resolveFileLink(href, fileIndex, basePath) : null;
        let link: ReactNode = children;
        if (target && onOpenFile) {
          link = (
            <FileLink target={target} onOpen={onOpenFile}>
              {children}
            </FileLink>
          );
        } else if (href && NAVIGABLE_HREF.test(href)) {
          link = (
            <a href={href} title={title}>
              {children}
            </a>
          );
        }
        return <LinkLabelContext value={true}>{link}</LinkLabelContext>;
      },
      li: MarkdownListItem,
    }),
    [basePath, fileIndex, onOpenFile, readFile],
  );
  return (
    <div className={`markdown min-w-0 ${className}`}>
      <Markdown remarkPlugins={[remarkGfm]} components={components} urlTransform={keepLinkTarget}>
        {text}
      </Markdown>
    </div>
  );
}

/**
 * Link targets the webview may follow: web and mail links, which open in the browser, and anchors within the text. A
 * relative target naming no worktree file would replace the app's page, so its label shows without a link.
 */
const NAVIGABLE_HREF = /^(?:https?:|mailto:|#)/i;

/** Keeps link targets as written, since the default transform drops `file.ts:12` as an unknown URL scheme; the `a` component filters them. */
function keepLinkTarget(url: string, key: string): string {
  return key === "href" ? url : defaultUrlTransform(url);
}

/**
 * A list item; a top-level one that is a question of the reply (see `QuestionItemsContext`) carries the field for its
 * answer. Unlike the components `MarkdownText` builds, this one stays the same across renders, so that the field keeps
 * its focus when the reply renders anew.
 */
function MarkdownListItem({ node, children, ...props }: ComponentProps<"li"> & ExtraProps) {
  const questions = useContext(QuestionItemsContext);
  const start = node?.position?.start;
  const item = questions && start?.column === 1 ? questions.itemsByLine.get(start.line) : undefined;
  return (
    <li {...props}>
      {children}
      {questions && item ? (
        <div className="mt-2 mb-6">
          <QuestionAnswerField form={questions.form} question={{ key: item.line, number: item.number, text: item.text }} />
        </div>
      ) : null}
    </li>
  );
}

/** True inside a link's label, whose inline code must not become a link of its own. */
const LinkLabelContext = createContext(false);

/** Inline code; code naming a worktree file is a link that opens it, except inside the label of another link. */
function InlineCode({
  className,
  children,
  basePath,
  fileIndex,
  onOpenFile,
}: {
  className?: string;
  children?: ReactNode;
  basePath: string;
  fileIndex: FileIndex | null;
  onOpenFile?: (target: FileTarget) => void;
}) {
  const isInLinkLabel = useContext(LinkLabelContext);
  const text = typeof children === "string" ? children : null;
  const target = !isInLinkLabel && fileIndex && onOpenFile && text ? resolveFileReference(text, fileIndex, basePath) : null;
  if (!target || !onOpenFile || !text) return <code className={className}>{children}</code>;
  return (
    <FileLink target={target} onOpen={onOpenFile}>
      <code>{text}</code>
    </FileLink>
  );
}

/** A paragraph of nothing but bold text, which agents write as a section title. */
function isTitleParagraph(node: ExtraProps["node"]): boolean {
  const onlyChild = node?.children.length === 1 ? node.children[0] : null;
  return onlyChild?.type === "element" && onlyChild.tagName === "strong";
}

/**
 * Fenced code block colored like the editors; the fence's language comes in as the `language-*` class of the inner
 * `code`. A file place after the language (`ts src/a.ts:3-9`) shows as a header row above the code, whose chevron
 * hides or shows it; with `readFile`, the place moves to the lines the code stands on in the file (`locateExcerpt`).
 * A `diff` fence that changes lines shows as a unified diff numbered from that place (see diff-fence.utils.ts).
 */
function MarkdownCodeBlock({
  node,
  children,
  basePath,
  onOpenFile,
  readFile,
}: {
  node: ExtraProps["node"];
  children?: ReactNode;
  basePath: string;
  onOpenFile?: (target: FileTarget) => void;
  readFile?: (path: string) => Promise<string>;
}) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [fileText, setFileText] = useState<string | null>(null);
  const code = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children.props : null;
  const codeNode = node?.children[0];
  const meta = codeNode?.type === "element" ? codeNode.data?.meta : null;
  const namedLocation = meta ? parseFileLocation(meta, basePath) : null;
  useLoad(
    () => (readFile && namedLocation ? readFile(namedLocation.path) : Promise.resolve(null)),
    { onValue: setFileText, onError: () => setFileText(null) },
    [readFile, namedLocation?.path],
  );
  if (typeof code?.children !== "string") return <pre>{children}</pre>;
  const language = monacoLanguageForFence(code.className?.match(/language-(\S+)/)?.[1]);
  const text = code.children.replace(/\n$/, "");
  const isDiff = language === "diff";
  const location = namedLocation && fileText ? locateExcerpt(fileText, isDiff ? diffFenceOldText(text) : text, namedLocation) : namedLocation;
  const patch = isDiff ? diffFencePatch(text, location?.path ?? "", location?.startLine ?? 1) : null;
  if (!location && patch) {
    return (
      <div className="code-location">
        <HighlightedDiff path="" patch={patch} />
      </div>
    );
  }
  if (!location) return <CodeBlock text={text} language={language} />;
  return (
    <div className="code-location">
      <FileReferenceRow location={location} onOpen={onOpenFile} isExpanded={isExpanded} onToggle={() => setIsExpanded(!isExpanded)} className="text-[13px]" />
      <Collapsible isOpen={isExpanded}>
        <div className="border-t border-(--line)">
          {patch ? (
            <HighlightedDiff path={location.path} patch={patch} />
          ) : (
            <CodeBlock text={text} language={language === "plaintext" ? monacoLanguage(location.path) : language} path={location.path} startLine={location.startLine} />
          )}
        </div>
      </Collapsible>
    </div>
  );
}

/** Inline code or a link's label naming a worktree file, shown as a link that opens it; keyboard users open it with Enter. */
function FileLink({ target, onOpen, children }: { target: FileTarget; onOpen: (target: FileTarget) => void; children: ReactNode }) {
  const fileIconUrl = useFileIconUrl();
  const lines = target.startLine ? `:${target.startLine}${target.endLine && target.endLine !== target.startLine ? `-${target.endLine}` : ""}` : "";
  return (
    <span
      role="link"
      tabIndex={0}
      className="file-link"
      title={`Open ${target.path}${lines} in the editor`}
      onClick={() => onOpen(target)}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        onOpen(target);
      }}
    >
      <img src={fileIconUrl(target.path)} alt="" className="file-link-icon" />
      <span className="file-link-label">{children}</span>
    </span>
  );
}

const ACTIVITY_CARD = "overflow-hidden rounded-lg border border-(--line) bg-(--surface-inset)";

/**
 * Consecutive tool calls and thoughts as one card. Two or more fold into a header row that counts them, with the files
 * their tools wrote or edited listed below it; the rows unfold on a click, in verbose mode and while the running turn
 * still adds to the card.
 */
function ActivityCard({
  items,
  isLive,
  isVerbose,
  basePath,
  onOpenFile,
}: {
  items: ChatItem[];
  isLive: boolean;
  isVerbose: boolean;
  basePath: string;
  onOpenFile?: (target: FileTarget) => void;
}) {
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null);
  const fileIconUrl = useFileIconUrl();
  const lastItem = items[items.length - 1];
  const rows = items.map((item) =>
    item.kind === "tool" ? (
      <ToolCallCard key={item.id} toolCall={item.toolCall} isVerbose={isVerbose} basePath={basePath} />
    ) : item.kind === "thought" ? (
      <ThoughtRow key={item.id} text={item.text} isStreaming={isLive && item === lastItem} isVerbose={isVerbose} />
    ) : null,
  );
  if (items.length < 2) return <div className={ACTIVITY_CARD}>{rows}</div>;

  const summary = summarizeActivity(items, basePath);
  const isExpanded = expandedOverride ?? (isLive || isVerbose);
  return (
    <div className={ACTIVITY_CARD}>
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setExpandedOverride(!isExpanded)}
        className="chat-mono flex w-full select-none items-center gap-2.5 px-3 py-1.5 text-left hover:bg-(--row-hover)"
      >
        <span className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[summary.status]}`} />
        <span className="flex-1 font-medium text-neutral-200">{summary.label}</span>
        <ChevronIcon expanded={isExpanded} className="size-3.5 shrink-0 text-neutral-500" />
      </button>
      <Collapsible isOpen={isExpanded}>
        <div className="divide-y divide-(--line) border-t border-(--line)">{rows}</div>
      </Collapsible>
      <Collapsible isOpen={!isExpanded && summary.files.length > 0}>
        <div className="divide-y divide-(--line) border-t border-(--line)">
          {summary.files.map((path) => (
            <button
              key={path}
              type="button"
              onClick={() => onOpenFile?.({ path })}
              disabled={!onOpenFile}
              title={onOpenFile ? `Open ${path} in the editor` : path}
              className="chat-mono flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-neutral-400 enabled:hover:bg-(--row-hover)"
            >
              <img src={fileIconUrl(path)} alt="" className="size-4 shrink-0" />
              <span className="truncate">{path}</span>
            </button>
          ))}
        </div>
      </Collapsible>
    </div>
  );
}

/** Thinking row inside the activity card; open while streaming or in verbose mode until a click toggles it. */
const ThoughtRow = memo(function ThoughtRow({ text, isStreaming, isVerbose }: { text: string; isStreaming: boolean; isVerbose: boolean }) {
  const [expandedOverride, setExpandedOverride] = useState<boolean | null>(null);
  const isExpanded = expandedOverride ?? (isStreaming || isVerbose);
  return (
    <div className="chat-mono">
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={() => setExpandedOverride(!isExpanded)}
        className="flex w-full select-none items-center gap-2.5 px-3 py-1.5 text-left text-neutral-400 hover:bg-(--row-hover)"
      >
        <span className={`size-1.5 shrink-0 rounded-full bg-neutral-500 ${isStreaming ? "animate-pulse" : ""}`} />
        <span className="italic">{isStreaming ? "Thinking…" : "Thought"}</span>
      </button>
      <Collapsible isOpen={isExpanded}>
        <div className="whitespace-pre-wrap break-words border-t border-(--line) px-3 py-2 italic text-neutral-500">{text}</div>
      </Collapsible>
    </div>
  );
});

/** The agent's todo list; the in-progress entry is highlighted. */
function PlanCard({ entries }: { entries: PlanEntry[] }) {
  return (
    <div className="rounded-lg border border-(--line) bg-(--surface-inset) px-3 py-2">
      <div className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-neutral-500">Todos</div>
      <ul className="flex flex-col gap-0.5">
        {entries.map((entry, index) => (
          <li key={index} className={`flex gap-2 ${PLAN_STATUS_STYLE[entry.status] ?? "text-neutral-300"}`}>
            <span className="shrink-0 select-none">{entry.status === "completed" ? "☑" : "☐"}</span>
            <span className="min-w-0 break-words">{entry.content}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const PLAN_STATUS_STYLE: Record<string, string> = {
  pending: "text-neutral-300",
  in_progress: "font-semibold text-neutral-100",
  completed: "text-neutral-500 line-through",
};

function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </svg>
  );
}
