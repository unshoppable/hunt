import { useRef, type KeyboardEvent } from "react";
import { useAutoGrow } from "../../ui/auto-grow.hook";
import { ICON_BUTTON_SM } from "../../ui/buttons.constants";
import { CommentIcon } from "../../ui/Icons";
import { answersTo, useQuestionAnswersStore } from "./question-answers.store";
import type { AskedQuestion, QuestionForm } from "./question-form.context";

/** Lines the answer grows to before it scrolls. */
const MAX_ROWS = 8;

/**
 * The field under a question of the agent in which the user writes the answer to it, with a button that opens a sub
 * chat about the question. It is raised and grey like the prompt box, which sets it apart from the inset cards of the
 * reply around it. Enter adds a line, since the answers of a reply are sent together: by the "Send answers" button
 * below the reply or with ⌘Enter from any field.
 */
export function QuestionAnswerField({ form, question }: { form: QuestionForm; question: AskedQuestion }) {
  const text = useQuestionAnswersStore((state) => answersTo(state.drafts, form.sessionId, form.itemId)[question.key] ?? "");
  const setAnswer = useQuestionAnswersStore((state) => state.setAnswer);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const label = `question ${question.number}`;
  useAutoGrow(textareaRef, text, MAX_ROWS);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      event.stopPropagation();
      form.onSend();
    } else if (event.key === "Tab") {
      // Tab and ⇧Tab move between the answer fields; the chat's ⇧Tab, which cycles the mode, stays quiet.
      event.stopPropagation();
    }
  }

  return (
    <div className="question-answer flex items-start gap-1.5">
      <label className="flex min-w-0 flex-1 cursor-text items-start rounded-lg border border-neutral-600 bg-(--surface-input) px-3 py-1.5 shadow-md shadow-black/20 focus-within:border-neutral-400">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(event) => setAnswer(form.sessionId, form.itemId, question.key, event.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder="Your answer"
          aria-label={`Answer to ${label}`}
          className="min-w-0 flex-1 resize-none bg-transparent text-neutral-100 outline-none placeholder:text-neutral-400"
        />
      </label>
      <button
        type="button"
        onClick={(event) => form.onAsk(question, event.currentTarget.getBoundingClientRect())}
        title="Ask about this in a sub chat"
        aria-label={`Ask about ${label} in a sub chat`}
        className={ICON_BUTTON_SM}
      >
        <CommentIcon className="size-4" />
      </button>
    </div>
  );
}
