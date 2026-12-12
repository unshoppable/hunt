import { QuestionIcon } from "../../sessions/SessionMark";
import { PRIMARY_BUTTON_XS } from "../../ui/buttons.constants";
import { answersTo, useQuestionAnswersStore } from "./question-answers.store";
import type { QuestionForm } from "./question-form.context";

/**
 * Note below the conversation while the agent waits for an answer. With `form`, the answer fields under the several
 * questions of the reply, its button sends the answers written there; the prompt below answers the agent as well.
 */
export function QuestionBar({ form }: { form: QuestionForm | null }) {
  const hasAnswer = useQuestionAnswersStore((state) => !!form && Object.values(answersTo(state.drafts, form.sessionId, form.itemId)).some((text) => text.trim()));
  return (
    <div className="mt-4 flex items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-amber-200">
      <QuestionIcon size={16} />
      <span className="min-w-0 flex-1 break-words">The agent waits for your answer.</span>
      {form ? (
        <button type="button" onClick={form.onSend} disabled={!hasAnswer} title="Send the answers written under the questions (⌘Enter)" className={PRIMARY_BUTTON_XS}>
          Send answers
        </button>
      ) : null}
    </div>
  );
}
