import type { XYPosition } from "@xyflow/react";

/** Axis-aligned box. */
export type ClipRect = { left: number; top: number; right: number; bottom: number };

/**
 * The share of the segment from `from` to `to` that lies inside `rect`, as fractions of its length; null when none
 * does (Liang–Barsky).
 */
export function clipSegment(from: XYPosition, to: XYPosition, rect: ClipRect): { start: number; end: number } | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let start = 0;
  let end = 1;
  // Each pair is one border of the box: the segment's direction towards it and the room `from` has before it.
  for (const [direction, room] of [[-dx, from.x - rect.left], [dx, rect.right - from.x], [-dy, from.y - rect.top], [dy, rect.bottom - from.y]]) {
    if (direction === 0) {
      if (room < 0) return null;
      continue;
    }
    const crossing = room / direction;
    if (direction < 0) {
      start = Math.max(start, crossing);
    } else {
      end = Math.min(end, crossing);
    }
    if (start > end) return null;
  }
  return { start, end };
}

/** The parts of the polyline `route` inside `rect`, one polyline per stretch that stays inside. */
export function clipRoute(route: XYPosition[], rect: ClipRect): XYPosition[][] {
  const pieces: XYPosition[][] = [];
  let open: XYPosition[] | null = null;
  for (let index = 1; index < route.length; index++) {
    const from = route[index - 1];
    const to = route[index];
    const inside = clipSegment(from, to, rect);
    if (!inside) {
      open = null;
      continue;
    }
    const at = (share: number) => (share === 0 ? from : share === 1 ? to : { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
    if (open && inside.start === 0) {
      open.push(at(inside.end));
    } else {
      open = [at(inside.start), at(inside.end)];
      pieces.push(open);
    }
    if (inside.end < 1) {
      open = null;
    }
  }
  return pieces;
}

/** From this zoom on an edge that is unchanged context shows dashes; below it they are too small to read. */
const CONTEXT_DASH_MIN_ZOOM = 1;
/** The box dashed edges are cut to grows in steps of this many diagram units, so panning recuts them once per step and not with every frame. */
const DASH_CLIP_STEP = 1024;

/**
 * The part of the diagram dashed edges are drawn in, for a view of `width` × `height` pixels under the viewport
 * `transform` (`[x, y, zoom]`): the visible part, widened to the next `DASH_CLIP_STEP`; null while the view is zoomed
 * out too far for dashes. The webview cuts every dash of a path anew with each repaint, also those outside the view,
 * and a few dozen long dashed edges stall the whole window that way; cut to this box, an edge costs what the view
 * shows of it. A string, so a store selector returning it compares by value.
 */
export function dashClipOf([translateX, translateY, zoom]: [number, number, number], width: number, height: number): string | null {
  if (zoom < CONTEXT_DASH_MIN_ZOOM) return null;
  const down = (value: number) => Math.floor(value / DASH_CLIP_STEP) * DASH_CLIP_STEP;
  const up = (value: number) => Math.ceil(value / DASH_CLIP_STEP) * DASH_CLIP_STEP;
  return [down(-translateX / zoom), down(-translateY / zoom), up((width - translateX) / zoom), up((height - translateY) / zoom)].join(" ");
}

/** The box a `dashClipOf` string names. */
export function parseDashClip(clip: string): ClipRect {
  const [left, top, right, bottom] = clip.split(" ").map(Number);
  return { left, top, right, bottom };
}
