/**
 * The geometry of the review widget's screenshot tool (`review-widget.main.ts`), without touching the DOM, so this runs
 * and is tested in Node: the region a drag selects, the box that holds it and the path of a pen stroke.
 */
import type { AnnotationRect } from "../../../../libs/domain/src/review/browser-annotation.utils.ts";

export interface Point {
  x: number;
  y: number;
}

/** The edges of a box in CSS pixels of the viewport, as `getBoundingClientRect` gives them. */
export interface Edges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The shortest side in CSS pixels of a region; a shorter drag is a slip of the hand and selects nothing. */
export const MIN_REGION_SIDE = 8;

/** The region between the two corners `start` and `end` of a drag, in whole CSS pixels and cut to `viewport`. */
export function regionBetween(start: Point, end: Point, viewport: { width: number; height: number }): AnnotationRect {
  const within = (value: number, limit: number) => Math.round(Math.min(Math.max(value, 0), limit));
  const left = within(Math.min(start.x, end.x), viewport.width);
  const top = within(Math.min(start.y, end.y), viewport.height);
  const right = within(Math.max(start.x, end.x), viewport.width);
  const bottom = within(Math.max(start.y, end.y), viewport.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Whether a drag selected `rect`: both of its sides reach `MIN_REGION_SIDE`. */
export function isRegion(rect: AnnotationRect): boolean {
  return rect.width >= MIN_REGION_SIDE && rect.height >= MIN_REGION_SIDE;
}

/** Whether `box` holds all of `region`. */
export function holdsRegion(box: Edges, region: AnnotationRect): boolean {
  return box.left <= region.x && box.top <= region.y && box.right >= region.x + region.width && box.bottom >= region.y + region.height;
}

/**
 * The SVG path data of a pen stroke through `points`: a dot for one point, a line for two, else a curve that passes the
 * middle of every two neighbours with the points between as control points, which rounds the corners the pointer's
 * samples leave. Empty without points.
 */
export function strokePath(points: readonly Point[]): string {
  const at = ({ x, y }: Point) => `${round(x)} ${round(y)}`;
  const [first, ...rest] = points;
  if (!first) return "";
  const last = rest[rest.length - 1] ?? first;
  const curves = rest.slice(0, -1).map((point, index) => `Q${at(point)} ${at(middle(point, rest[index + 1]))}`);
  return [`M${at(first)}`, ...curves, `L${at(last)}`].join("");
}

function middle(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** `value` with one decimal, which is all a stroke shows. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}
