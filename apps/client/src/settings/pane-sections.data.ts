import type { PaneKey, PaneSettings } from "./settings.store";

export type Section = { pane: PaneKey; title: string; hint: string; fields: (keyof PaneSettings)[] };

/** One page per pane; indentation only exists where rows nest. */
export const SECTIONS: Section[] = [
  { pane: "sidebar", title: "Session sidebar", hint: "Session list and sub chats", fields: ["fontFamily", "fontSize", "lineHeight", "indent", "background"] },
  { pane: "chat", title: "Chat", hint: "Messages, tool calls and the prompt", fields: ["fontFamily", "fontSize", "lineHeight", "background"] },
  { pane: "changelist", title: "Changelist", hint: "Changed files and shelves", fields: ["fontFamily", "fontSize", "lineHeight", "indent", "background"] },
  { pane: "diff", title: "Diff pane", hint: "Diff viewer and inline diffs in the chat", fields: ["fontFamily", "fontSize", "lineHeight", "background"] },
  { pane: "git", title: "Git", hint: "Branch tree, commit log and the files of a commit", fields: ["fontFamily", "fontSize", "lineHeight", "indent", "background"] },
  { pane: "editor", title: "Editor", hint: "Code editors of the Editor tab and the editor windows", fields: ["fontFamily", "fontSize", "lineHeight"] },
  { pane: "liveEdits", title: "Live Edits", hint: "Diffs of the files the agent changes, in the Live Edits tab", fields: ["fontFamily", "fontSize", "lineHeight"] },
  { pane: "architecture", title: "Architecture", hint: "Text size the diagrams open with, and where the Save button puts them", fields: ["fontSize"] },
  { pane: "pullRequest", title: "PR Description", hint: "Description and conversation of the reviewed pull request", fields: ["fontFamily", "fontSize", "lineHeight"] },
  { pane: "checks", title: "Checks", hint: "List of the checks; their output follows the Terminal settings", fields: ["fontFamily", "fontSize"] },
  { pane: "factory", title: "Factory", hint: "Runs and step results of the pipeline; a run's conversation follows the Chat settings", fields: ["fontFamily", "fontSize", "lineHeight"] },
  { pane: "terminal", title: "Terminal", hint: "Service logs and shells on the VM of a remote session", fields: ["fontFamily", "fontSize", "lineHeight", "background"] },
];

export const FIELD_LABELS: Record<keyof PaneSettings, { label: string; unit: string }> = {
  fontSize: { label: "Font size", unit: "px" },
  lineHeight: { label: "Line height", unit: "×" },
  indent: { label: "Indent", unit: "px" },
  background: { label: "Background", unit: "" },
  fontFamily: { label: "Font family", unit: "" },
};
