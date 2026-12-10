import { describe, expect, it } from "vitest";
import { needsStart, previewPhase, type ServiceRun } from "./vibe-preview.utils";

const API: ServiceRun = { name: "api", state: "running", port: 3000, isListening: true };
const WEB: ServiceRun = { name: "web", state: "running", port: 4200, isListening: false };
const WORKER: ServiceRun = { name: "worker", state: "running", port: null, isListening: false };

describe("previewPhase", () => {
  it("shows the app as soon as a page runs, whatever else is wrong", () => {
    expect(previewPhase(1, null, "failed to read hunt.json")).toEqual({ kind: "ready" });
    expect(previewPhase(1, [{ ...API, state: "ended" }], null)).toEqual({ kind: "ready" });
  });

  it("reports a problem before anything about the services", () => {
    expect(previewPhase(0, [API], "failed to start the service web: no such folder")).toEqual({ kind: "failed", message: "failed to start the service web: no such folder" });
  });

  it("waits for the first read and tells a repository without services apart", () => {
    expect(previewPhase(0, null, null)).toEqual({ kind: "loading" });
    expect(previewPhase(0, [], null)).toEqual({ kind: "noServices" });
  });

  it("names the services that ended", () => {
    expect(previewPhase(0, [API, { ...WEB, state: "ended" }], null)).toEqual({ kind: "stopped", names: ["web"] });
  });

  it("is starting until every service runs and its port answers", () => {
    expect(previewPhase(0, [API, WEB], null)).toEqual({ kind: "starting" });
    expect(previewPhase(0, [API, { ...WEB, state: "stopped" }], null)).toEqual({ kind: "starting" });
  });

  it("says that no service shows a page once all of them are up", () => {
    expect(previewPhase(0, [API, WORKER], null)).toEqual({ kind: "noPage" });
  });
});

describe("needsStart", () => {
  it("is true while a service is stopped or ended", () => {
    expect(needsStart([API, WORKER])).toBe(false);
    expect(needsStart([API, { ...WEB, state: "stopped" }])).toBe(true);
    expect(needsStart([{ ...API, state: "ended" }])).toBe(true);
    expect(needsStart([])).toBe(false);
  });
});
