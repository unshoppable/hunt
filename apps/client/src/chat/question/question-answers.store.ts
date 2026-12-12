import { create } from "zustand";

/** The answers the user is writing to the questions of one reply: the text by the line its question starts on (see `composeAnswers`). */
type AnswerDraft = { itemId: string; texts: Record<number, string> };

/**
 * The answers the user is writing under the questions of each session's last reply, until they are sent. Kept in
 * memory only, outside the components, so that they outlive a switch to another session and a re-render of the reply.
 * The answers to an earlier reply go when the first one to a later reply is written.
 */
type QuestionAnswersState = {
  drafts: Record<string, AnswerDraft>;
  setAnswer: (sessionId: string, itemId: string, key: number, text: string) => void;
  clear: (sessionId: string) => void;
};

export const useQuestionAnswersStore = create<QuestionAnswersState>()((set) => ({
  drafts: {},
  setAnswer: (sessionId, itemId, key, text) =>
    set((state) => {
      const current = state.drafts[sessionId];
      const texts = current?.itemId === itemId ? current.texts : {};
      return { drafts: { ...state.drafts, [sessionId]: { itemId, texts: { ...texts, [key]: text } } } };
    }),
  clear: (sessionId) =>
    set((state) => {
      const { [sessionId]: _cleared, ...drafts } = state.drafts;
      return { drafts };
    }),
}));

/** The answers written to the reply `itemId` of `sessionId`; none when the session's answers belong to another reply. */
export function answersTo(drafts: Record<string, AnswerDraft>, sessionId: string, itemId: string): Record<number, string> {
  const draft = drafts[sessionId];
  return draft?.itemId === itemId ? draft.texts : {};
}
