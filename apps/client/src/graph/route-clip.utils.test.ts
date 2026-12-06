import { describe, expect, it } from "vitest";
import { clipRoute, dashClipOf, parseDashClip } from "./route-clip.utils";

const rect = { left: 0, top: 0, right: 100, bottom: 100 };

describe("clipRoute", () => {
  it("keeps a route inside the box as it is", () => {
    const route = [{ x: 10, y: 10 }, { x: 10, y: 50 }, { x: 60, y: 50 }];
    expect(clipRoute(route, rect)).toEqual([route]);
  });

  it("cuts a route at the border of the box, however far it runs beyond", () => {
    expect(clipRoute([{ x: 50, y: -1_000_000 }, { x: 50, y: 40 }, { x: 1_000_000, y: 40 }], rect)).toEqual([[{ x: 50, y: 0 }, { x: 50, y: 40 }, { x: 100, y: 40 }]]);
  });

  it("gives one piece per stretch inside the box", () => {
    const route = [{ x: 20, y: 50 }, { x: 20, y: 200 }, { x: 80, y: 200 }, { x: 80, y: 50 }];
    expect(clipRoute(route, rect)).toEqual([[{ x: 20, y: 50 }, { x: 20, y: 100 }], [{ x: 80, y: 100 }, { x: 80, y: 50 }]]);
  });

  it("gives nothing for a route outside the box", () => {
    expect(clipRoute([{ x: 200, y: 0 }, { x: 200, y: 300 }], rect)).toEqual([]);
  });
});

describe("dashClipOf", () => {
  it("names the visible part widened to the next step, the same while the view moves within it", () => {
    expect(parseDashClip(dashClipOf([-1500, -100, 1], 1600, 900)!)).toEqual({ left: 1024, top: 0, right: 4096, bottom: 1024 });
    expect(dashClipOf([-1500, -100, 1], 1600, 900)).toBe(dashClipOf([-1700, -120, 1], 1600, 900));
  });

  it("is null while the view is zoomed out", () => {
    expect(dashClipOf([0, 0, 0.6], 1600, 900)).toBeNull();
  });
});
