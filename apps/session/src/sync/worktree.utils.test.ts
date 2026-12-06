import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listFiles, readRemoteSyncInclude } from "./worktree.utils.ts";

let root: string;

function write(path: string, text = "x"): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hunt-worktree-"));
  execFileSync("git", ["-C", root, "init", "--quiet"]);
  write(".gitignore", "tmp\ndist\n");
  write("src/a.ts");
  write("tmp/notes.md");
  write("tmp/deep/b.log");
  write("dist/app.js");
  write("dist/reports/r.json");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("listFiles", () => {
  it("leaves the ignored files out without included folders", () => {
    expect(listFiles(root).sort()).toEqual([".gitignore", "src/a.ts"]);
  });

  it("adds the ignored files of the included folders", () => {
    expect(listFiles(root, [], ["tmp", "dist/reports", "missing"]).sort()).toEqual([".gitignore", "dist/reports/r.json", "src/a.ts", "tmp/deep/b.log", "tmp/notes.md"]);
  });

  it("narrows both to the folders asked for", () => {
    expect(listFiles(root, ["tmp/deep", "src"], ["tmp"]).sort()).toEqual(["src/a.ts", "tmp/deep/b.log"]);
    expect(listFiles(root, ["dist"], ["tmp", "dist/reports"])).toEqual(["dist/reports/r.json"]);
  });
});

describe("readRemoteSyncInclude", () => {
  it("is empty without hunt.json or the field", () => {
    expect(readRemoteSyncInclude(root)).toEqual([]);
    write("hunt.json", '{"version":3}');
    expect(readRemoteSyncInclude(root)).toEqual([]);
  });

  it("reads the folders and is null while the file is no JSON", () => {
    write("hunt.json", '{"version":3,"remoteSyncInclude":["tmp"]}');
    expect(readRemoteSyncInclude(root)).toEqual(["tmp"]);
    write("hunt.json", '{"version":3,"remoteSyncIn');
    expect(readRemoteSyncInclude(root)).toBeNull();
  });

  it("never reads through a link", () => {
    write("elsewhere.json", '{"remoteSyncInclude":["tmp"]}');
    symlinkSync("elsewhere.json", join(root, "hunt.json"));
    expect(readRemoteSyncInclude(root)).toEqual([]);
  });
});
