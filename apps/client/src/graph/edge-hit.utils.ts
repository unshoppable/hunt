import type { XYPosition } from "@xyflow/react";

/** An edge with the polyline it is drawn along, in diagram coordinates. */
export type EdgeRoute = { id: string; points: XYPosition[] };

/**
 * The edge whose route passes closest to `point`, within `tolerance` (all in diagram coordinates); null when none
 * does. The diagram finds the edge under the mouse this way instead of letting the webview test the mouse against a
 * wide invisible stroke on every edge, which costs it a frame per mouse move once there are a few hundred edges.
 */
export function edgeAt(routes: readonly EdgeRoute[], point: XYPosition, tolerance: number): string | null {
  let nearest: string | null = null;
  let nearestDistance = tolerance;
  for (const route of routes) {
    for (let index = 1; index < route.points.length; index++) {
      const distance = distanceToSegment(point, route.points[index - 1], route.points[index]);
      if (distance <= nearestDistance) {
        nearest = route.id;
        nearestDistance = distance;
      }
    }
  }
  return nearest;
}

/** Distance from `point` to the segment between `from` and `to`. */
function distanceToSegment(point: XYPosition, from: XYPosition, to: XYPosition): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const along = lengthSquared ? Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared)) : 0;
  return Math.hypot(point.x - (from.x + along * dx), point.y - (from.y + along * dy));
}
