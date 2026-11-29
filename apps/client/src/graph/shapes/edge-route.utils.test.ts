import { Position, type XYPosition } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { carryRoute, countCrossings, isMovableSegment, moveSegment, routeAroundObstacles, routeConnections, routeThroughBends, routedWire, STUB, stubRoute, type Obstacle } from "./edge-route.utils";

/** True when a segment of the route runs through the inside of `obstacle`. */
function crosses(points: XYPosition[], obstacle: Obstacle): boolean {
  return points.slice(1).some((point, index) => {
    const before = points[index];
    const [left, right] = [Math.min(before.x, point.x), Math.max(before.x, point.x)];
    const [top, bottom] = [Math.min(before.y, point.y), Math.max(before.y, point.y)];
    return left < obstacle.x + obstacle.width && right > obstacle.x && top < obstacle.y + obstacle.height && bottom > obstacle.y;
  });
}

/** Smallest distance between `obstacle` and a segment of the polyline through `points`. */
function distance(points: XYPosition[], obstacle: Obstacle): number {
  return Math.min(
    ...points.slice(1).map((point, index) => {
      const before = points[index];
      const dx = Math.max(obstacle.x - Math.max(before.x, point.x), 0, Math.min(before.x, point.x) - obstacle.x - obstacle.width);
      const dy = Math.max(obstacle.y - Math.max(before.y, point.y), 0, Math.min(before.y, point.y) - obstacle.y - obstacle.height);
      return Math.hypot(dx, dy);
    }),
  );
}

/** The smallest distance between two runs of different routes that run side by side, on different lines. */
function narrowestGap(routes: XYPosition[][]): number {
  const runs = routes.flatMap((points, route) => points.slice(1).map((point, index) => ({ a: points[index], b: point, route })));
  let narrowest = Infinity;
  for (const one of runs) {
    for (const other of runs) {
      if (one.route >= other.route) continue;
      for (const [axis, along] of [["x", "y"], ["y", "x"]] as const) {
        if (one.a[axis] !== one.b[axis] || other.a[axis] !== other.b[axis]) continue;
        const shared = Math.min(Math.max(one.a[along], one.b[along]), Math.max(other.a[along], other.b[along])) - Math.max(Math.min(one.a[along], one.b[along]), Math.min(other.a[along], other.b[along]));
        const gap = Math.abs(one.a[axis] - other.a[axis]);
        if (shared > 0 && gap > 0) narrowest = Math.min(narrowest, gap);
      }
    }
  }
  return narrowest;
}

function isOrthogonal(points: XYPosition[]): boolean {
  return points.slice(1).every((point, index) => point.x === points[index].x || point.y === points[index].y);
}

describe("routeAroundObstacles", () => {
  it("runs straight between two facing handles with nothing in between", () => {
    const source: Obstacle = { x: 0, y: 0, width: 200, height: 100 };
    const target: Obstacle = { x: 400, y: 0, width: 200, height: 100 };
    const route = routeAroundObstacles({ x: 200, y: 50, side: Position.Right }, { x: 400, y: 50, side: Position.Left }, [source, target]);
    expect(route).toEqual([
      { x: 200, y: 50 },
      { x: 400, y: 50 },
    ]);
  });

  it("goes around a table that sits between the two it connects", () => {
    const source: Obstacle = { x: 0, y: 0, width: 300, height: 300 };
    const between: Obstacle = { x: 450, y: 0, width: 300, height: 400 };
    const target: Obstacle = { x: 900, y: 1000, width: 300, height: 300 };
    const obstacles = [source, between, target];
    const route = routeAroundObstacles({ x: 300, y: 180, side: Position.Right }, { x: 900, y: 1070, side: Position.Left }, obstacles)!;
    expect(route[0]).toEqual({ x: 300, y: 180 });
    expect(route[route.length - 1]).toEqual({ x: 900, y: 1070 });
    expect(isOrthogonal(route)).toBe(true);
    expect(crosses(route, between)).toBe(false);
  });

  it("leaves and enters each handle straight out of its side", () => {
    const source: Obstacle = { x: 0, y: 0, width: 200, height: 100 };
    const target: Obstacle = { x: 0, y: 300, width: 200, height: 100 };
    const route = routeAroundObstacles({ x: 200, y: 50, side: Position.Right }, { x: 0, y: 350, side: Position.Left }, [source, target])!;
    expect(route[1].y).toBe(50);
    expect(route[1].x).toBeGreaterThan(200);
    expect(route[route.length - 2].y).toBe(350);
    expect(route[route.length - 2].x).toBeLessThan(0);
    expect(crosses(route, source) || crosses(route, target)).toBe(false);
  });

  it("loops around the table of a relationship onto itself", () => {
    const table: Obstacle = { x: 0, y: 0, width: 200, height: 200 };
    const route = routeAroundObstacles({ x: 200, y: 60, side: Position.Right }, { x: 0, y: 120, side: Position.Left }, [table])!;
    expect(isOrthogonal(route)).toBe(true);
    expect(crosses(route, table)).toBe(false);
  });

  it("prefers fewer bends over a slightly shorter way", () => {
    const source: Obstacle = { x: 0, y: 0, width: 200, height: 100 };
    const target: Obstacle = { x: 400, y: 200, width: 200, height: 100 };
    const route = routeAroundObstacles({ x: 200, y: 50, side: Position.Right }, { x: 400, y: 250, side: Position.Left }, [source, target])!;
    expect(route).toHaveLength(4);
  });

  it("runs down the middle of a gap too narrow to keep the comfortable distance", () => {
    const source: Obstacle = { x: 0, y: 0, width: 200, height: 100 };
    const upper: Obstacle = { x: 300, y: -500, width: 200, height: 860 };
    const lower: Obstacle = { x: 300, y: 420, width: 200, height: 800 };
    const target: Obstacle = { x: 700, y: 600, width: 200, height: 100 };
    const route = routeAroundObstacles({ x: 200, y: 50, side: Position.Right }, { x: 700, y: 650, side: Position.Left }, [source, upper, lower, target])!;
    expect(route.some((point) => point.y === 390)).toBe(true);
    expect(crosses(route, upper) || crosses(route, lower)).toBe(false);
  });

  it("keeps the comfortable distance to the elements when there is room", () => {
    const source: Obstacle = { x: 0, y: 0, width: 200, height: 100 };
    const between: Obstacle = { x: 300, y: 150, width: 200, height: 400 };
    const target: Obstacle = { x: 800, y: 600, width: 200, height: 100 };
    const route = routeAroundObstacles({ x: 200, y: 50, side: Position.Right }, { x: 800, y: 650, side: Position.Left }, [source, between, target])!;
    expect(distance(route.slice(1, -1), between)).toBeGreaterThanOrEqual(48);
  });

  it("meets in the middle of a gap too narrow for both stubs instead of running into the element below", () => {
    const upper: Obstacle = { x: 0, y: 0, width: 200, height: 100 };
    const lower: Obstacle = { x: -30, y: 114, width: 260, height: 100 };
    const out = { x: 100, y: 100, side: Position.Bottom };
    expect(routeAroundObstacles(out, { x: 100, y: 114, side: Position.Top }, [upper, lower])).toEqual([{ x: 100, y: 100 }, { x: 100, y: 114 }]);
    const shifted = { x: 120, y: 114, side: Position.Top };
    const route = routeAroundObstacles(out, shifted, [upper, lower])!;
    expect(route).toEqual([{ x: 100, y: 100 }, { x: 100, y: 107 }, { x: 120, y: 107 }, { x: 120, y: 114 }]);
    expect(stubRoute(out, shifted)).toEqual(route);
  });

  it("finds no way when the target's handle is walled in", () => {
    const source: Obstacle = { x: 0, y: 0, width: 100, height: 100 };
    const walls: Obstacle[] = [
      { x: 300, y: 100, width: 300, height: 20 },
      { x: 300, y: 300, width: 300, height: 20 },
      { x: 300, y: 100, width: 20, height: 220 },
      { x: 580, y: 100, width: 20, height: 220 },
    ];
    expect(routeAroundObstacles({ x: 100, y: 50, side: Position.Right }, { x: 450, y: 210, side: Position.Left }, [source, ...walls])).toBeNull();
  });
});

describe("routeAroundObstacles with routed connections", () => {
  const source: Obstacle = { x: 0, y: 0, width: 200, height: 300 };
  const target: Obstacle = { x: 600, y: 0, width: 200, height: 300 };

  it("runs beside a connection on its way instead of on top of it", () => {
    const routed = { id: "other", source: { x: 200, y: 50, side: Position.Right }, target: { x: 600, y: 250, side: Position.Left }, points: [{ x: 200, y: 50 }, { x: 400, y: 50 }, { x: 400, y: 250 }, { x: 600, y: 250 }] };
    const route = routeAroundObstacles({ x: 200, y: 250, side: Position.Right }, { x: 600, y: 50, side: Position.Left }, [source, target], [routed])!;
    expect(isOrthogonal(route)).toBe(true);
    expect(route.some((point) => point.x === 400)).toBe(false);
  });

  it("counts a run through the corner of a connection as crossing it", () => {
    // The other connection turns at (400, 50): a run along y = 50 that reaches x = 400 from the left would cut its corner.
    const other = { id: "other", source: { x: 200, y: 50, side: Position.Right }, target: { x: 600, y: 250, side: Position.Left }, points: [{ x: 200, y: 50 }, { x: 400, y: 50 }, { x: 400, y: 250 }, { x: 600, y: 250 }] };
    const route = routeAroundObstacles({ x: 200, y: 150, side: Position.Right }, { x: 600, y: 50, side: Position.Left }, [source, target], [other])!;
    expect(route.some((point) => point.y === 50 && point.x < 400)).toBe(false);
  });

  it("runs beside a connection into the same handle and joins it on its last run, close to the handle", () => {
    const sibling = { id: "sibling", source: { x: 200, y: 20, side: Position.Right }, target: { x: 600, y: 50, side: Position.Left }, points: [{ x: 200, y: 20 }, { x: 400, y: 20 }, { x: 400, y: 50 }, { x: 600, y: 50 }] };
    const route = routeAroundObstacles({ x: 200, y: 80, side: Position.Right }, { x: 600, y: 50, side: Position.Left }, [source, target], [sibling])!;
    // The sibling runs along y = 50 from x = 400 to the handle; this route turns onto it once, where it keeps its distance to the table.
    expect(route).toEqual([{ x: 200, y: 80 }, { x: 552, y: 80 }, { x: 552, y: 50 }, { x: 600, y: 50 }]);
  });

  it("joins a connection into the same handle instead of taking a detour of bends around it", () => {
    // The sibling comes from below and turns onto y = 150 at x = 420; a route from further left passes that corner on y = 150.
    const sibling = { id: "sibling", source: { x: 200, y: 280, side: Position.Right }, target: { x: 600, y: 150, side: Position.Left }, points: [{ x: 200, y: 280 }, { x: 420, y: 280 }, { x: 420, y: 150 }, { x: 600, y: 150 }] };
    const route = routeAroundObstacles({ x: 200, y: 150, side: Position.Right }, { x: 600, y: 150, side: Position.Left }, [source, target], [sibling])!;
    expect(route).toEqual([{ x: 200, y: 150 }, { x: 600, y: 150 }]);
  });
});

describe("routeConnections", () => {
  it("routes every connection clear of the others and returns them by id", async () => {
    const left: Obstacle = { x: 0, y: 0, width: 200, height: 200 };
    const right: Obstacle = { x: 600, y: 0, width: 200, height: 200 };
    const routes = await routeConnections(
      [
        { id: "upper", source: { x: 200, y: 50, side: Position.Right }, target: { x: 600, y: 150, side: Position.Left } },
        { id: "lower", source: { x: 200, y: 150, side: Position.Right }, target: { x: 600, y: 50, side: Position.Left } },
        { id: "straight", source: { x: 200, y: 180, side: Position.Right }, target: { x: 600, y: 180, side: Position.Left } },
      ],
      [left, right],
    );
    expect([...routes.keys()].sort()).toEqual(["lower", "straight", "upper"]);
    const points = [...routes.values()].map((route) => route!);
    expect(points.every((route) => isOrthogonal(route))).toBe(true);
    // The two that swap rows must cross once; neither crosses the straight one below them.
    expect(countCrossings(points)).toBe(1);
    expect(routes.get("straight")).toEqual([
      { x: 200, y: 180 },
      { x: 600, y: 180 },
    ]);
  });

  it("keeps the gap between connections that run side by side, also where a grid line lies closer", async () => {
    // Six tables whose borders put grid lines a few px beside the connections that meet in front of one handle.
    const obstacles: Obstacle[] = [
      { x: -300, y: -200, width: 320, height: 426 },
      { x: 95, y: -200, width: 290, height: 482 },
      { x: 494, y: -200, width: 300, height: 343 },
      { x: 494, y: 229, width: 300, height: 400 },
      { x: 900, y: -200, width: 300, height: 600 },
      { x: -300, y: 420, width: 300, height: 300 },
    ];
    const shared = { x: 494, y: 300, side: Position.Left };
    const routes = await routeConnections(
      [
        { id: "near", source: { x: 385, y: 245, side: Position.Right }, target: shared },
        { id: "far", source: { x: 20, y: 189, side: Position.Right }, target: shared },
        { id: "around", source: { x: -300, y: 500, side: Position.Left }, target: shared },
        { id: "below", source: { x: 0, y: 600, side: Position.Right }, target: shared },
        { id: "past-1", source: { x: 20, y: 105, side: Position.Right }, target: { x: 900, y: 180, side: Position.Left } },
        { id: "past-2", source: { x: 0, y: 500, side: Position.Right }, target: { x: 900, y: 200, side: Position.Left } },
        { id: "past-3", source: { x: 385, y: 161, side: Position.Right }, target: { x: 900, y: 160, side: Position.Left } },
      ],
      obstacles,
    );
    const points = [...routes.values()].map((route) => route!);
    expect(points.every((route) => isOrthogonal(route))).toBe(true);
    expect(narrowestGap(points)).toBeGreaterThanOrEqual(12);
  });

  it("returns null for a connection the obstacles wall in", async () => {
    const walls: Obstacle[] = [
      { x: 300, y: 100, width: 300, height: 20 },
      { x: 300, y: 300, width: 300, height: 20 },
      { x: 300, y: 100, width: 20, height: 220 },
      { x: 580, y: 100, width: 20, height: 220 },
    ];
    const routes = await routeConnections([{ id: "in", source: { x: 100, y: 50, side: Position.Right }, target: { x: 450, y: 210, side: Position.Left } }], walls);
    expect(routes.get("in")).toBeNull();
  });

  it("rejects once the signal aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    const connections = Array.from({ length: 40 }, (_, index) => ({ id: String(index), source: { x: 0, y: index * 30, side: Position.Right }, target: { x: 2000, y: 1500 - index * 30, side: Position.Left } }));
    await expect(routeConnections(connections, [], controller.signal)).rejects.toThrow();
  });
});

describe("countCrossings", () => {
  it("counts a horizontal run of one route meeting a vertical run of another, not runs that merge", () => {
    const across = [{ x: 0, y: 50 }, { x: 100, y: 50 }];
    const down = [{ x: 50, y: 0 }, { x: 50, y: 100 }];
    const merging = [{ x: 0, y: 80 }, { x: 50, y: 80 }, { x: 50, y: 100 }];
    expect(countCrossings([across, down])).toBe(1);
    expect(countCrossings([down, merging])).toBe(0);
    expect(countCrossings([across])).toBe(0);
  });
});

describe("stubRoute", () => {
  it("leaves and enters the handles straight by a stub and joins the stubs with an elbow", () => {
    const route = stubRoute({ x: 100, y: 50, side: Position.Bottom }, { x: 400, y: 200, side: Position.Left });
    expect(route).toEqual([
      { x: 100, y: 50 },
      { x: 100, y: 50 + STUB },
      { x: 400 - STUB, y: 50 + STUB },
      { x: 400 - STUB, y: 200 },
      { x: 400, y: 200 },
    ]);
    expect(isOrthogonal(route)).toBe(true);
  });
});

describe("carryRoute", () => {
  it("keeps the corners of the route and moves the runs at both ends onto the handles", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 100 },
      { x: 100, y: 100 },
    ];
    expect(carryRoute({ x: 0, y: 10, side: Position.Right }, { x: 100, y: 120, side: Position.Left }, points)).toEqual([
      { x: 0, y: 10 },
      { x: 50, y: 10 },
      { x: 50, y: 120 },
      { x: 100, y: 120 },
    ]);
  });

  it("falls back to the stub route when the route was straight", () => {
    const source = { x: 0, y: 10, side: Position.Right };
    const target = { x: 100, y: 120, side: Position.Left };
    expect(carryRoute(source, target, [{ x: 0, y: 0 }, { x: 100, y: 0 }])).toEqual(stubRoute(source, target));
  });
});

describe("routedWire", () => {
  it("puts the ends on the first and last point, on the sides the first and last run leave and enter", () => {
    const points = [
      { x: 100, y: 50 },
      { x: 72, y: 50 },
      { x: 72, y: 200 },
      { x: 100, y: 200 },
    ];
    expect(routedWire("a", points)).toEqual({ id: "a", source: { x: 100, y: 50, side: Position.Left }, target: { x: 100, y: 200, side: Position.Left }, points });
    expect(routedWire("b", [{ x: 0, y: 0 }, { x: 0, y: 40 }])).toEqual({ id: "b", source: { x: 0, y: 0, side: Position.Bottom }, target: { x: 0, y: 40, side: Position.Top }, points: [{ x: 0, y: 0 }, { x: 0, y: 40 }] });
    expect(routedWire("c", [{ x: 0, y: 0 }])).toBeNull();
  });
});

describe("routeThroughBends", () => {
  it("runs through the corners the user fixed", () => {
    const bends = [
      { x: 260, y: 50 },
      { x: 260, y: 400 },
    ];
    expect(routeThroughBends({ x: 200, y: 50, side: Position.Right }, { x: 500, y: 400, side: Position.Left }, bends)).toEqual([
      { x: 200, y: 50 },
      { x: 260, y: 50 },
      { x: 260, y: 400 },
      { x: 500, y: 400 },
    ]);
  });

  it("keeps leaving and entering the handles straight after the elements moved", () => {
    const bends = [
      { x: 260, y: 50 },
      { x: 260, y: 400 },
    ];
    expect(routeThroughBends({ x: 200, y: 80, side: Position.Right }, { x: 500, y: 300, side: Position.Left }, bends)).toEqual([
      { x: 200, y: 80 },
      { x: 260, y: 80 },
      { x: 260, y: 300 },
      { x: 500, y: 300 },
    ]);
  });

  it("adds a corner where a step is no longer horizontal or vertical", () => {
    const bends = [
      { x: 260, y: 50 },
      { x: 300, y: 200 },
      { x: 400, y: 400 },
    ];
    const route = routeThroughBends({ x: 200, y: 50, side: Position.Right }, { x: 500, y: 400, side: Position.Left }, bends);
    expect(isOrthogonal(route)).toBe(true);
  });
});

describe("moveSegment", () => {
  const route = [
    { x: 200, y: 50 },
    { x: 260, y: 50 },
    { x: 260, y: 400 },
    { x: 500, y: 400 },
  ];

  it("moves a vertical segment sideways and a horizontal one up or down", () => {
    expect(moveSegment(route, 1, { x: 40, y: 15 })).toEqual([
      { x: 200, y: 50 },
      { x: 300, y: 50 },
      { x: 300, y: 400 },
      { x: 500, y: 400 },
    ]);
    const stepped = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 100 }, { x: 140, y: 100 }, { x: 140, y: 200 }, { x: 200, y: 200 }];
    expect(moveSegment(stepped, 2, { x: 10, y: -30 })[2]).toEqual({ x: 40, y: 70 });
  });

  it("keeps the segments at the handles fixed", () => {
    expect([0, 1, 2].map((index) => isMovableSegment(route, index))).toEqual([false, true, false]);
  });
});
