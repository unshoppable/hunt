import { describe, expect, it } from "vitest";
import { edgeAt } from "./edge-hit.utils";

const routes = [
  { id: "a->b", points: [{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 200, y: 100 }] },
  { id: "a->c", points: [{ x: 10, y: 0 }, { x: 10, y: 300 }] },
  { id: "unrouted", points: [] },
];

describe("edgeAt", () => {
  it("finds the edge whose route passes within the tolerance", () => {
    expect(edgeAt(routes, { x: 120, y: 104 }, 5)).toBe("a->b");
    expect(edgeAt(routes, { x: 120, y: 110 }, 5)).toBeNull();
    expect(edgeAt(routes, { x: 120, y: 110 }, 12)).toBe("a->b");
  });

  it("takes the closest of several edges in reach", () => {
    expect(edgeAt(routes, { x: 3, y: 50 }, 8)).toBe("a->b");
    expect(edgeAt(routes, { x: 7, y: 50 }, 8)).toBe("a->c");
  });

  it("measures to the end of a route, not to the line beyond it", () => {
    expect(edgeAt(routes, { x: 10, y: 320 }, 8)).toBeNull();
  });
});
