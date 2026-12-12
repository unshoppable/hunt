import { useCallback, useEffect, useState } from "react";
import { taskChatFor } from "../../ide/selection/selection-chats.utils";
import { useHuntStore } from "../../sessions/hunt.store";
import { buildTranscript } from "../guardrail/guardrail-suggestion.utils";
import { useSubChatPopover, type ShownSubChat } from "../sub-chat/sub-chat-popover.hook";
import { answersTo, useQuestionAnswersStore } from "./question-answers.store";
import { questionChatSelection, questionChatTask } from "./question-chat.utils";
import type { AskedQuestion } from "./question-form.context";

/** Gap between the button of an answer field and the sub chat that opens beside it. */
const POPOVER_GAP = 12;

/** The sub chat about a question that shows: the popover's chat, its title, the question and the text it starts with. */
export type ShownQuestionChat = ShownSubChat & { title: string; question: string; initialText: string };

/**
 * The sub chat the button of an answer field opens about its question, in which the user clarifies the question before
 * answering it. Its agent gets the question and the conversation of `sessionId` as its task. What the user wrote into
 * the answer field goes there as the chat's first message and leaves the field: a new chat sends it once it opens, the
 * chat a question already has gets it right away. A question keeps its chat as long as the conversation does not go on:
 * the task names both (`taskChatFor`).
 */
export function useQuestionChat(sessionId: string): {
  shown: ShownQuestionChat | null;
  open: (itemId: string, question: AskedQuestion, bounds: DOMRect) => void;
  close: () => void;
} {
  const popover = useSubChatPopover();
  const [details, setDetails] = useState({ title: "", question: "", initialText: "" });
  const openPopover = popover.open;
  const closePopover = popover.close;
  // The chat is about a question of this session; another session's chat pane does not show it.
  useEffect(() => closePopover(), [sessionId, closePopover]);

  const open = useCallback(
    (itemId: string, question: AskedQuestion, bounds: DOMRect) => {
      const { chats, sessions, sendPrompt } = useHuntStore.getState();
      const task = questionChatTask(question.text, buildTranscript(chats[sessionId]?.items ?? []));
      const existing = taskChatFor(sessions, sessionId, task);
      const answers = useQuestionAnswersStore.getState();
      const written = (answersTo(answers.drafts, sessionId, itemId)[question.key] ?? "").trim();
      if (written) {
        answers.setAnswer(sessionId, itemId, question.key, "");
      }
      if (existing && written) {
        void sendPrompt(existing.sessionId, written);
      }
      setDetails({ title: `Question ${question.number}`, question: question.text, initialText: existing ? "" : written });
      openPopover({ selection: questionChatSelection(task), anchor: { x: bounds.right + POPOVER_GAP, y: bounds.top } }, existing?.sessionId);
    },
    [sessionId, openPopover],
  );

  return { shown: popover.shown ? { ...popover.shown, ...details } : null, open, close: popover.close };
}
