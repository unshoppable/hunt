import { describe, expect, it } from "vitest";
import type { Screenshot } from "./chat.types";
import { attachMentionedImages, pathMentions } from "./path-mention.utils";

const SHOT = "/Users/me/Screenshots/Bildschirmfoto 2026-12-05 um 20.19.11.png";

function image(path: string): Screenshot {
  return { name: path.slice(path.lastIndexOf("/") + 1), path, modifiedAt: 1 };
}

/** The text and image paths of a prompt with `text` when the files at `existing` are the image files on disk. */
function attached(text: string, existing: string[], before: string[] = []): { text: string; images: string[] } {
  const mentions = pathMentions(text);
  const found = existing.filter((path) => mentions.some((mention) => mention.path === path)).map(image);
  const result = attachMentionedImages(text, mentions, found, before.map(image));
  return { text: result.text, images: result.images.map((entry) => entry.path) };
}

describe("pathMentions", () => {
  it("offers a path with spaces among the stretches of its line", () => {
    const text = `${SHOT}\n\nmake the chips modern`;

    const paths = pathMentions(text).map((mention) => mention.path);

    expect(paths).toContain(SHOT);
    expect(pathMentions(text).every((mention) => text.slice(mention.start, mention.end).startsWith("/"))).toBe(true);
  });

  it("starts a path only at a line start or after a space, a quote or a bracket", () => {
    expect(pathMentions("src/a.png and https://host/b.png")).toEqual([]);
    expect(pathMentions("see (/tmp/a.png)").map((mention) => mention.path)).toEqual(["/tmp/a.png"]);
  });

  it("reads an escaped space as the space", () => {
    expect(pathMentions("/tmp/a\\ b.png").map((mention) => mention.path)).toEqual(["/tmp/a b.png"]);
  });

  it("finds nothing in a text without a path", () => {
    expect(pathMentions("make it 2.5 times faster / slower")).toEqual([]);
  });
});

describe("attachMentionedImages", () => {
  it("replaces the path of an image by its reference and attaches the image", () => {
    expect(attached(`${SHOT}\n\nmake the chips modern`, [SHOT])).toEqual({ text: "[Image #1]\n\nmake the chips modern", images: [SHOT] });
    expect(attached(`${SHOT} rounding error`, [SHOT])).toEqual({ text: "[Image #1] rounding error", images: [SHOT] });
  });

  it("leaves a path that names no image file", () => {
    expect(attached("read /tmp/notes.txt and /tmp/gone.png", [])).toEqual({ text: "read /tmp/notes.txt and /tmp/gone.png", images: [] });
  });

  it("finds the path behind another slash of the line", () => {
    expect(attached("the route /api/x looks like /tmp/a b.png now", ["/tmp/a b.png"])).toEqual({ text: "the route /api/x looks like [Image #1] now", images: ["/tmp/a b.png"] });
  });

  it("numbers after the attached images and reuses the number of an image named twice or attached already", () => {
    expect(attached("[Image #1] vs /tmp/b.png, again /tmp/b.png and /tmp/a.png", ["/tmp/a.png", "/tmp/b.png"], ["/tmp/a.png"])).toEqual({
      text: "[Image #1] vs [Image #2], again [Image #2] and [Image #1]",
      images: ["/tmp/a.png", "/tmp/b.png"],
    });
  });

  it("takes quotes, backticks and escapes around a path along", () => {
    expect(attached("see `/tmp/a b.png` and '/tmp/c.png' and /tmp/d\\ e.png", ["/tmp/a b.png", "/tmp/c.png", "/tmp/d e.png"])).toEqual({
      text: "see [Image #1] and [Image #2] and [Image #3]",
      images: ["/tmp/a b.png", "/tmp/c.png", "/tmp/d e.png"],
    });
  });

  it("prefers the longer of two files that start together", () => {
    expect(attached("/tmp/a.png b.png", ["/tmp/a.png", "/tmp/a.png b.png"])).toEqual({ text: "[Image #1]", images: ["/tmp/a.png b.png"] });
  });
});
