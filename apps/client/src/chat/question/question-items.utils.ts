import { stripChangeMarker } from "../change-references.utils";
import { stripGuardrailMarker } from "../guardrail/guardrail-suggestion.utils";

/**
 * A point of a reply the user answers on its own: an item of the numbered list the reply ends with, which
 * `libs/domain/prompts/question.system-prompt.md` asks the agent to write its open points as.
 */
export type QuestionItem = {
  /** The number the list shows for the item, which its answer repeats. */
  number: number;
  /** 1-based line of the shown reply the item starts on; tells the item's `li` in the rendered Markdown. */
  line: number;
  /** The item's Markdown without its number. */
  text: string;
};

/** A top-level item of a numbered list: its number and the text after it. */
const ITEM_START = /^(\d{1,9})[.)][ \t]+(\S.*)$/;
/** The opening or closing line of a fenced code block. */
const FENCE = /^\s*(`{3,}|~{3,})/;
/** An unindented line that starts a block of its own instead of continuing the paragraph of the item above it. */
const BLOCK_START = /^(?:#{1,6}\s|>|[-*+]\s|\||<)/;

/** The reply as the chat shows it: without Hunt's markers, which stand on lines of their own, so the line numbers stay. */
export function shownReply(reply: string): string {
  return stripGuardrailMarker(stripChangeMarker(reply));
}

/**
 * The points of `text`, a shown reply, the user answers one by one: the items of its last top-level numbered list,
 * provided at most one block (the closing question) follows the list. A list followed by more is part of the report,
 * not a list of open points, and yields none; neither does a single point, which the prompt box answers.
 */
export function findQuestionItems(text: string): QuestionItem[] {
  const lines = text.split("\n");
  /** The items of the list being read, or of the one read last. */
  let items: { line: number; lines: string[] }[] = [];
  let firstNumber = 1;
  let isListOpen = false;
  let blocksAfter = 0;
  /** The marker of the fenced code block being read and whether it belongs to the open list's item. */
  let fence: { marker: string; isInItem: boolean } | null = null;
  let wasBlank = true;
  /** Blank lines read inside the open list, which belong to an item only when it goes on after them. */
  let pendingBlanks = 0;

  const continueItem = (line: string) => {
    const item = items[items.length - 1];
    item.lines.push(...Array<string>(pendingBlanks).fill(""), line);
    pendingBlanks = 0;
  };
  const leaveList = () => {
    isListOpen = false;
    pendingBlanks = 0;
    blocksAfter = 1;
  };

  for (const [index, line] of lines.entries()) {
    if (fence) {
      if (fence.isInItem) {
        continueItem(line);
      }
      const closing = line.match(FENCE)?.[1];
      if (closing?.startsWith(fence.marker) && line.trim() === closing) {
        fence = null;
      }
      wasBlank = false;
      continue;
    }
    if (!line.trim()) {
      wasBlank = true;
      pendingBlanks += isListOpen ? 1 : 0;
      continue;
    }
    const isIndented = /^[ \t]/.test(line);
    const opening = line.match(FENCE)?.[1];
    const start = isIndented ? null : line.match(ITEM_START);
    if (isListOpen && isIndented) {
      continueItem(line);
      fence = opening ? { marker: opening, isInItem: true } : null;
    } else if (start && (isListOpen || wasBlank || start[1] === "1")) {
      // A number other than 1 right below a paragraph is text of that paragraph, as Markdown reads it.
      if (!isListOpen) {
        items = [];
        firstNumber = Number(start[1]);
        isListOpen = true;
        blocksAfter = 0;
      }
      pendingBlanks = 0;
      items.push({ line: index + 1, lines: [start[2]] });
    } else if (isListOpen && !wasBlank && !opening && !BLOCK_START.test(line)) {
      continueItem(line);
    } else {
      if (isListOpen) {
        leaveList();
      } else if (wasBlank) {
        blocksAfter += 1;
      }
      fence = opening ? { marker: opening, isInItem: false } : null;
    }
    wasBlank = false;
  }

  if (blocksAfter > 1 || items.length < 2) return [];
  return items.map((item, index) => ({ number: firstNumber + index, line: item.line, text: dedent(item.lines) }));
}

/** The lines of an item as one text, its continuation lines without the indent they share. */
function dedent(lines: string[]): string {
  const [first, ...rest] = lines;
  const indents = rest.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length);
  const indent = indents.length ? Math.min(...indents) : 0;
  return [first, ...rest.map((line) => line.slice(indent))].join("\n").trimEnd();
}

/**
 * The prompt that answers `items`: one line per answered item, led by the item's number, with the further lines of an
 * answer indented below it; unanswered items are left out. `answers` holds the answer by the item's line.
 */
export function composeAnswers(items: QuestionItem[], answers: Record<number, string>): string {
  return items
    .flatMap((item) => {
      const answer = (answers[item.line] ?? "").trim();
      if (!answer) return [];
      const lead = `${item.number}. `;
      return [lead + answer.split("\n").join(`\n${" ".repeat(lead.length)}`)];
    })
    .join("\n");
}
