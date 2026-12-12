import { createContext } from "react";
import type { QuestionItem } from "./question-items.utils";

/** A question of a reply as its answer field knows it: the key of its answer, the number its list shows for it and its text. */
export type AskedQuestion = { key: number; number: number; text: string };

/** The answer fields under the questions of the reply `itemId` of `sessionId`, and what their buttons do. */
export type QuestionForm = {
  sessionId: string;
  itemId: string;
  /** Opens a sub chat about `question`; `bounds` is the button the user pressed. */
  onAsk: (question: AskedQuestion, bounds: DOMRect) => void;
  /** Sends every answer written so far to the agent. */
  onSend: () => void;
};

/** The form of the reply being rendered and its listed points by the line each starts on; null outside such a reply. */
export const QuestionItemsContext = createContext<{ form: QuestionForm; itemsByLine: Map<number, QuestionItem> } | null>(null);
