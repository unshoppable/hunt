/**
 * A path of an image file on this Mac that a prompt's text names (typed, pasted along with other text, or written by
 * the webview for a drop that carried no file, such as the floating thumbnail of a fresh screenshot) is sent as an
 * attached image: an agent on a remote VM cannot read the path.
 */

import type { Screenshot } from "./chat.types";
import { imageReference } from "./image-references.utils";

/** A stretch of a text that may name a file: `[start, end)` in the text and the absolute path it would name. */
export type PathMention = { start: number; end: number; path: string };

/** The characters a path in a text may follow directly; at the start of a line it follows none. */
const BEFORE_PATH = /[\s'"`(]/;
/** The end of a file name: an extension that no further word character follows. */
const EXTENSION_END = /\.[A-Za-z0-9]+(?!\w)/g;
const QUOTES = ["'", '"', "`"];

/**
 * Every stretch of `text` that reads as an absolute path of a file with an extension: from a `/` that starts a line or
 * follows a space, a quote or a bracket, to the end of an extension on the same line. A file name may hold spaces, so
 * the stretches overlap, and only the file system says which of them name a file (`attachMentionedImages`). A space
 * escaped with a backslash, as a terminal writes a dragged file, counts as the space.
 */
export function pathMentions(text: string): PathMention[] {
  const mentions: PathMention[] = [];
  let lineStart = 0;
  for (const line of text.split("\n")) {
    const starts = [...line].flatMap((character, index) => (character === "/" && (index === 0 || BEFORE_PATH.test(line[index - 1])) ? [index] : []));
    const ends = [...line.matchAll(EXTENSION_END)].map((match) => match.index + match[0].length);
    for (const start of starts) {
      for (const end of ends) {
        if (end <= start) continue;
        mentions.push({ start: lineStart + start, end: lineStart + end, path: line.slice(start, end).replace(/\\(.)/g, "$1") });
      }
    }
    lineStart += line.length + 1;
  }
  return mentions;
}

/**
 * `text` with every one of `mentions` that names one of the `found` image files replaced by the `[Image #n]`
 * reference of that image, and the images of the prompt: the `attached` ones, then each newly mentioned image once, in
 * the order of the text. Where mentions overlap, the one that starts first wins, the longer one of two that start
 * together. Quotes or backticks around a mention go with it.
 */
export function attachMentionedImages(text: string, mentions: PathMention[], found: Screenshot[], attached: Screenshot[]): { text: string; images: Screenshot[] } {
  const foundByPath = new Map(found.map((image) => [image.path, image]));
  const named = mentions
    .flatMap((mention) => {
      const image = foundByPath.get(mention.path);
      return image ? [{ ...mention, image }] : [];
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const images = [...attached];
  let result = "";
  let position = 0;
  for (const mention of named) {
    if (mention.start < position) continue;
    const isQuoted = QUOTES.includes(text[mention.start - 1]) && text[mention.end] === text[mention.start - 1] && mention.start - 1 >= position;
    const [start, end] = isQuoted ? [mention.start - 1, mention.end + 1] : [mention.start, mention.end];
    let index = images.findIndex((image) => image.path === mention.path);
    if (index < 0) {
      index = images.push(mention.image) - 1;
    }
    result += text.slice(position, start) + imageReference(index + 1);
    position = end;
  }
  return { text: result + text.slice(position), images };
}
