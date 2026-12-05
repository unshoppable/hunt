import type { AvailableCommand } from "@agentclientprotocol/sdk";

/** Most suggestions the prompt box lists for one query. */
export const MAX_SUGGESTIONS = 10;

/**
 * `/clear` as the chat offers it: the agent handles the prompt but leaves the command out of its announced list, so
 * the chat adds it in front of the agent's commands.
 */
export const CLEAR_COMMAND: AvailableCommand = { name: "clear", description: "Clear the conversation and start over with an empty context" };

/**
 * The commands of `commands` a user of the chat can run. The agent also announces Claude Code's internal commands,
 * named with a leading `__` (`__remote-workflow`, which only a session a server launched runs).
 */
export function usableCommands(commands: AvailableCommand[]): AvailableCommand[] {
  return commands.filter((command) => !command.name.startsWith("__"));
}

/**
 * Whether `text` is a command that runs only while no turn does, so a prompt sent during a turn waits for its end
 * instead of going into it: `/clear`, which the chat runs itself, and `/remote-control`, which the agent answers
 * without a turn and Claude Code, when the command reaches a running turn, rejects as not available.
 */
export function isIdleOnlyCommand(text: string): boolean {
  const prompt = text.trim();
  return prompt === "/clear" || /^\/remote-control(\s|$)/.test(prompt);
}

/**
 * The command query the prompt text holds, without the leading slash: the text starts with `/` and has no whitespace
 * yet, so the user is still naming the command. `null` for every other text.
 */
export function slashQueryOf(text: string): string | null {
  if (!text.startsWith("/") || /\s/.test(text)) return null;
  return text.slice(1);
}

/**
 * The commands matching `query` in the order the prompt box lists them: names starting with the query, then names
 * containing it, then descriptions containing it; each group keeps the agent's order. Case-insensitive.
 */
export function matchCommands(commands: AvailableCommand[], query: string, limit = MAX_SUGGESTIONS): AvailableCommand[] {
  const needle = query.toLowerCase();
  const byName = commands.filter((command) => command.name.toLowerCase().startsWith(needle));
  const inName = commands.filter((command) => !byName.includes(command) && command.name.toLowerCase().includes(needle));
  const inDescription = needle
    ? commands.filter((command) => !byName.includes(command) && !inName.includes(command) && command.description.toLowerCase().includes(needle))
    : [];
  return [...byName, ...inName, ...inDescription].slice(0, limit);
}
