import questionChatPrompt from "../../../prompts/chat/question-chat.system-prompt.md?raw";
import { fillPrompt } from "../../../../../libs/domain/src/shared/prompts.utils.ts";
import type { SelectionContext } from "../../editor/selection-context.types";

/**
 * The task of the sub chat about a question of the agent (`prompts/chat/question-chat.system-prompt.md`): help the user
 * decide on `question`, with `transcript`, the conversation it was asked in, as context.
 */
export function questionChatTask(question: string, transcript: string): string {
  return fillPrompt(questionChatPrompt.trim(), { question, transcript });
}

/**
 * What the sub chat for `task` is opened from: the worktree as a whole, so that its agent gets the task alone, without
 * the content of a file, and no row of the project tree shows the chat as its own.
 */
export function questionChatSelection(task: string): SelectionContext {
  return { path: "", startLine: 1, endLine: 1, text: "", task, isFolder: true };
}
