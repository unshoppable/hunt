import { describe, expect, it } from "vitest";
import { composeAnswers, findQuestionItems, shownReply } from "./question-items.utils";

const OPEN_POINTS = [
  "Each one becomes an embeddable class. Effort: about 5 hours.",
  "",
  "### Open points",
  "",
  "1. **Storage.** `@UsEmbedded` keeps one JSON column.",
  "2. **Dynamic keys.** `felder` is a `Record<string, …>`.",
  "   Recommendation: arrays of embeddables.",
  "3. **What can be hidden?** Only the warnings.",
  "",
  "Shall I start with these three recommendations?",
].join("\n");

describe("findQuestionItems", () => {
  it("takes the items of the numbered list before the closing question", () => {
    expect(findQuestionItems(OPEN_POINTS)).toEqual([
      { number: 1, line: 5, text: "**Storage.** `@UsEmbedded` keeps one JSON column." },
      { number: 2, line: 6, text: "**Dynamic keys.** `felder` is a `Record<string, …>`.\nRecommendation: arrays of embeddables." },
      { number: 3, line: 8, text: "**What can be hidden?** Only the warnings." },
    ]);
  });

  it("numbers the items as Markdown shows them, whatever number each line carries", () => {
    expect(findQuestionItems("3. first\n3. second\n\nWhich one?").map((item) => item.number)).toEqual([3, 4]);
  });

  it("takes a list the reply ends with", () => {
    expect(findQuestionItems("Open points:\n\n1. first\n2. second").map((item) => item.line)).toEqual([3, 4]);
  });

  it("takes the last list of several", () => {
    const text = "1. done\n2. done as well\n\n## Open\n\n1. open\n2. open as well\n\nGo on?";
    expect(findQuestionItems(text)).toEqual([
      { number: 1, line: 6, text: "open" },
      { number: 2, line: 7, text: "open as well" },
    ]);
  });

  it("yields none for a single point, which the prompt box answers", () => {
    expect(findQuestionItems("Open:\n\n1. the only point\n\nGo on?")).toEqual([]);
  });

  it("keeps the items of a list whose items blank lines separate", () => {
    expect(findQuestionItems("1. first\n\n2. second\n\n   more of it\n\nGo on?")).toEqual([
      { number: 1, line: 1, text: "first" },
      { number: 2, line: 3, text: "second\n\nmore of it" },
    ]);
  });

  it("yields none when more than the closing question follows the list", () => {
    expect(findQuestionItems("1. changed a\n2. changed b\n\nThe tests pass.\n\nShall I commit?")).toEqual([]);
  });

  it("yields none for a reply without a numbered list", () => {
    expect(findQuestionItems("I found two ways.\n\n- one\n- two\n\nWhich one?")).toEqual([]);
  });

  it("ignores numbered lines of a code block", () => {
    expect(findQuestionItems("```\n1. not a point\n```\n\nRun it?")).toEqual([]);
  });

  it("keeps a code block of an item with the item", () => {
    const text = "1. Use this?\n   ```ts\n   const a = 1;\n   ```\n2. Or that?\n\nWhich?";
    expect(findQuestionItems(text)).toEqual([
      { number: 1, line: 1, text: "Use this?\n```ts\nconst a = 1;\n```" },
      { number: 2, line: 5, text: "Or that?" },
    ]);
  });

  it("ignores nested and indented numbered lines", () => {
    expect(findQuestionItems("- a\n  1. nested\n\nGo on?")).toEqual([]);
  });

  it("reads a number other than 1 below a paragraph as its text", () => {
    expect(findQuestionItems("The release was in\n2024. It broke the build.\n\nRevert it?")).toEqual([]);
  });

  it("ends the list at an unindented block", () => {
    expect(findQuestionItems("1. first\n2. second\n## Next\n\ntext\n\nGo on?")).toEqual([]);
  });
});

describe("shownReply", () => {
  it("keeps the line numbers of the text when it drops Hunt's markers", () => {
    const reply = `${OPEN_POINTS}\n<!-- hunt:changes\nsrc/a.ts:3\n-->\n<!-- hunt:question -->`;
    expect(findQuestionItems(shownReply(reply))).toEqual(findQuestionItems(OPEN_POINTS));
  });
});

describe("composeAnswers", () => {
  const items = findQuestionItems(OPEN_POINTS);

  it("leads each answer with its item's number and leaves unanswered items out", () => {
    expect(composeAnswers(items, { 5: " yes ", 6: "  ", 8: "errors as well" })).toBe("1. yes\n3. errors as well");
  });

  it("indents the further lines of an answer", () => {
    expect(composeAnswers(items, { 6: "arrays\nbut keep the API" })).toBe("2. arrays\n   but keep the API");
  });

  it("is empty without an answer", () => {
    expect(composeAnswers(items, {})).toBe("");
  });
});
