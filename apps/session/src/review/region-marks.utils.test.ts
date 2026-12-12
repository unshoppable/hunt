import { describe, expect, it } from "vitest";
import { holdsRegion, isRegion, MIN_REGION_SIDE, regionBetween, strokePath } from "./region-marks.utils.ts";

const VIEWPORT = { width: 1280, height: 800 };

describe("regionBetween", () => {
  it("spans the two corners of a drag, whichever way it went", () => {
    const region = { x: 100, y: 80, width: 640, height: 320 };
    expect(regionBetween({ x: 100, y: 80 }, { x: 740, y: 400 }, VIEWPORT)).toEqual(region);
    expect(regionBetween({ x: 740, y: 400 }, { x: 100, y: 80 }, VIEWPORT)).toEqual(region);
    expect(regionBetween({ x: 740, y: 80 }, { x: 100, y: 400 }, VIEWPORT)).toEqual(region);
  });

  it("is cut to the viewport and holds whole pixels", () => {
    expect(regionBetween({ x: -20, y: 10.4 }, { x: 1400, y: 900 }, VIEWPORT)).toEqual({ x: 0, y: 10, width: 1280, height: 790 });
    expect(regionBetween({ x: 10.6, y: 20.5 }, { x: 30.4, y: 40.2 }, VIEWPORT)).toEqual({ x: 11, y: 21, width: 19, height: 19 });
  });
});

describe("isRegion", () => {
  it("takes a drag whose sides both reach the shortest side", () => {
    expect(isRegion({ x: 0, y: 0, width: MIN_REGION_SIDE, height: MIN_REGION_SIDE })).toBe(true);
    expect(isRegion({ x: 0, y: 0, width: 400, height: MIN_REGION_SIDE - 1 })).toBe(false);
    expect(isRegion({ x: 0, y: 0, width: 0, height: 0 })).toBe(false);
  });
});

describe("holdsRegion", () => {
  const region = { x: 100, y: 80, width: 200, height: 100 };

  it("holds a region that lies inside the box or on its edges", () => {
    expect(holdsRegion({ left: 0, top: 0, right: 1280, bottom: 800 }, region)).toBe(true);
    expect(holdsRegion({ left: 100, top: 80, right: 300, bottom: 180 }, region)).toBe(true);
  });

  it("does not hold a region that crosses an edge", () => {
    expect(holdsRegion({ left: 101, top: 80, right: 300, bottom: 180 }, region)).toBe(false);
    expect(holdsRegion({ left: 100, top: 80, right: 300, bottom: 179 }, region)).toBe(false);
  });
});

describe("strokePath", () => {
  it("is empty without points and a dot for one", () => {
    expect(strokePath([])).toBe("");
    expect(strokePath([{ x: 4, y: 5 }])).toBe("M4 5L4 5");
  });

  it("is a line between two points", () => {
    expect(strokePath([{ x: 0, y: 0 }, { x: 10, y: 4 }])).toBe("M0 0L10 4");
  });

  it("curves through the middles of the points between its ends, with one decimal", () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10.26 }, { x: 0, y: 10 }];
    expect(strokePath(points)).toBe("M0 0Q10 0 10 5.1Q10 10.3 5 10.1L0 10");
  });
});
