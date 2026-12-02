import { describe, expect, it } from "vitest";
import type { PullRequest } from "./pull-requests.types";
import type { SessionView } from "./session.types";
import { cycleSessionId, describeSubChatSource, filterSessionRows, groupSessions, issueFromPrompt, latestTopLevelSession, pushTargetReference, sessionMarks, sessionReference, sidebarTitle, titleFromPrompt } from "./session-labels.utils";

function session(id: string, title: string, branch: string, parentId: string | null = null, path?: string): SessionView {
  return {
    id,
    title,
    repoPath: "/repo",
    worktreePath: `/repo/${id}`,
    branch,
    baseRef: "main",
    baseCommit: "abc",
    acpSessionId: null,
    createdAt: "2026-10-11T00:00:00Z",
    isLive: false,
    parentId,
    selection: path ? { path, startLine: 1, endLine: 1, text: "" } : null,
    summary: [],
    touchedFiles: [],
    worktreeChangedAt: null,
    pullRequest: null,
    diffBase: null,
    reviewComments: [],
    workspace: "worktree",
    keepsBranch: false,
    remote: null,
    leftoverVm: null,
    dependencies: null,
    hasLocalWorktree: true,
    mode: "edit",
    pushTarget: "main",
    dismissedGuardrails: [],
    tokensUsed: 0,
  };
}

const sessions = [
  session("a", "Fix the login form", "feat/login"),
  session("a1", "Validate the email", "feat/login", "a", "src/auth/email.ts"),
  session("a2", "Password rules", "feat/login", "a", "src/auth/password.ts"),
  session("b", "Analyse the repo", "feat/analysis"),
  session("orphan", "Lost child", "feat/x", "gone"),
];

const ids = (rows: ReturnType<typeof groupSessions>) => rows.map(({ session, isSubChat }) => `${isSubChat ? "  " : ""}${session.id}`);

describe("sessionReference", () => {
  it("names the pull request a session reviews, else the issue of a swf session", () => {
    const review = { ...session("r", "Review", "feat/x"), pullRequest: { number: 1465, url: "https://github.com/o/r/pull/1465" } };
    expect(sessionReference(review)).toEqual({ kind: "pullRequest", label: "#1465", title: "Reviews pull request https://github.com/o/r/pull/1465", tone: "neutral" });
    const swf = session("s", "Issue", "feat/x");
    swf.remote = { origin: "swf", issue: 687, repo: "o/r", vm: { project: "p", zone: "z", instance: "vm-1" } } as SessionView["remote"];
    expect(sessionReference(swf)).toMatchObject({ kind: "issue", label: "#687", tone: "amber" });
    expect(sessionReference(sessions[0])).toBeNull();
  });

  it("colours a pull request by its state like GitHub", () => {
    const review = { ...session("r", "Review", "feat/x"), pullRequest: { number: 1, url: "https://github.com/o/r/pull/1" } };
    expect(sessionReference(review, { state: "OPEN", isDraft: false })).toMatchObject({ tone: "green", title: "Reviews pull request https://github.com/o/r/pull/1 (open)" });
    expect(sessionReference(review, { state: "OPEN", isDraft: true })).toMatchObject({ tone: "grey" });
    expect(sessionReference(review, { state: "MERGED", isDraft: false })).toMatchObject({ tone: "purple" });
    expect(sessionReference(review, { state: "CLOSED", isDraft: false })).toMatchObject({ tone: "red" });
  });
});

describe("pushTargetReference", () => {
  const pullRequest = (number: number, headRefName: string, isDraft = false) => ({ number, headRefName, baseRefName: "main", isDraft, url: `https://github.com/o/r/pull/${number}` }) as PullRequest;
  const open = [pullRequest(7, "feat/other"), pullRequest(8, "feat/target")];

  it("names the open pull request that merges the session's push target", () => {
    const pushing = { ...session("p", "Work", "feat/x"), pushTarget: "feat/target" };
    expect(pushTargetReference(pushing, open)).toEqual({ kind: "pullRequest", label: "#8", title: "A push updates pull request https://github.com/o/r/pull/8 (open)", tone: "green" });
    expect(pushTargetReference(pushing, [pullRequest(8, "feat/target", true)])).toMatchObject({ tone: "grey" });
  });

  it("names none without a push target, without a pull request of it, or for a session that reviews one", () => {
    expect(pushTargetReference({ ...session("p", "Work", "feat/x"), pushTarget: null }, open)).toBeNull();
    expect(pushTargetReference({ ...session("p", "Work", "feat/x"), pushTarget: "main" }, open)).toBeNull();
    const review = { ...session("r", "Review", "feat/x"), pushTarget: "feat/target", pullRequest: { number: 8, url: "https://github.com/o/r/pull/8" } };
    expect(pushTargetReference(review, open)).toBeNull();
  });
});

describe("sidebarTitle", () => {
  it("drops the pull request number an older session's title starts with", () => {
    const pullRequest = { number: 1465, url: "https://github.com/o/r/pull/1465" };
    expect(sidebarTitle({ ...session("r", "#1465 feat: compress images", "feat/x"), pullRequest })).toBe("feat: compress images");
    expect(sidebarTitle({ ...session("r", "feat: compress images", "feat/x"), pullRequest })).toBe("feat: compress images");
    expect(sidebarTitle(session("r", "#1465 not a review", "feat/x"))).toBe("#1465 not a review");
  });
});

describe("describeSubChatSource", () => {
  it("names the file and lines of a selection, or the folder of a chat about a whole folder", () => {
    expect(describeSubChatSource({ path: "src/state/store.ts", startLine: 10, endLine: 12, text: "x" })).toBe("store.ts:L10-L12");
    expect(describeSubChatSource({ path: "src/state/store.ts", startLine: 3, endLine: 3, text: "x" })).toBe("store.ts:L3");
    expect(describeSubChatSource({ path: "docs/adr", startLine: 1, endLine: 1, text: "", task: "t", isFolder: true })).toBe("adr/");
  });
});

describe("groupSessions", () => {
  it("lists each top-level session followed by its sub chats and orphans on top level", () => {
    expect(ids(groupSessions(sessions))).toEqual(["a", "  a1", "  a2", "b", "orphan"]);
    expect(groupSessions(sessions).map(({ repository }) => repository)).toEqual(["repo", "repo", "repo", "repo", "repo"]);
  });

  it("groups the sessions by repository, names in alphabetical order, creation order inside a group, no repository last", () => {
    const inZebra = { ...session("z", "Zebra", "main"), repoPath: "/work/zebra" };
    const inApple = { ...session("p", "Apple", "main"), repoPath: "/work/Apple" };
    const remoteOnly = { ...session("r", "Remote", "main"), repoPath: "", remote: { origin: "swf", issue: 1, repo: "o/beta", vm: null } as unknown as SessionView["remote"] };
    const unknown = { ...session("u", "Unknown", "main"), repoPath: "" };
    const rows = groupSessions([inZebra, unknown, ...sessions, inApple, remoteOnly]);
    expect(ids(rows)).toEqual(["p", "r", "a", "  a1", "  a2", "b", "orphan", "z", "u"]);
    expect(rows.map(({ repository }) => repository)).toEqual(["Apple", "o/beta", "repo", "repo", "repo", "repo", "repo", "zebra", ""]);
  });
});

describe("filterSessionRows", () => {
  const rows = groupSessions(sessions);

  it("keeps everything for a blank query", () => {
    expect(filterSessionRows(rows, "   ")).toBe(rows);
  });

  it("keeps a matching top-level session with all its sub chats", () => {
    expect(ids(filterSessionRows(rows, "LOGIN form"))).toEqual(["a", "  a1", "  a2"]);
  });

  it("keeps the parent of a matching sub chat but drops its other sub chats", () => {
    expect(ids(filterSessionRows(rows, "password"))).toEqual(["a", "  a2"]);
  });

  it("matches the branch and the sub chat file name", () => {
    expect(ids(filterSessionRows(rows, "feat/analysis"))).toEqual(["b"]);
    expect(ids(filterSessionRows(rows, "email.ts"))).toEqual(["a", "  a1"]);
  });

  it("requires every word to match", () => {
    expect(ids(filterSessionRows(rows, "login repo"))).toEqual([]);
  });
});

describe("titleFromPrompt", () => {
  it("uses the first non-empty line and shortens it with an ellipsis", () => {
    expect(titleFromPrompt("\n  hello world \nsecond")).toBe("hello world");
    expect(titleFromPrompt("x".repeat(60))).toBe("x".repeat(60));
    expect(titleFromPrompt("x".repeat(240))).toBe(`${"x".repeat(199)}…`);
  });

  it("names a GitHub issue or pull request URL by its number", () => {
    expect(titleFromPrompt("https://github.com/unshoppable/app-framework/issues/527")).toBe("#527");
    expect(titleFromPrompt("https://github.com/unshoppable/app-framework/pull/1468#issuecomment-1 please review\nmore")).toBe("#1468 please review");
    expect(titleFromPrompt("see https://github.com/unshoppable/app-framework/issues/527")).toBe("see https://github.com/unshoppable/app-framework/issues/527");
  });
});

describe("issueFromPrompt", () => {
  it("reads the issue or pull request the first non-empty line starts with", () => {
    expect(issueFromPrompt("\n https://github.com/unshoppable/app-framework/issues/527 \n")?.toJSON()).toEqual({ repository: { owner: "unshoppable", name: "app-framework" }, number: 527 });
    expect(issueFromPrompt("fix it\nhttps://github.com/unshoppable/app-framework/issues/527")).toBeNull();
  });
});

describe("sessionMarks", () => {
  it("letters top-level sessions and numbers sub sessions per parent", () => {
    const marks = sessionMarks(sessions);
    expect(Object.fromEntries(marks)).toEqual({ a: "A", a1: "1", a2: "2", b: "B", orphan: "C" });
  });

  it("renumbers after a deletion", () => {
    const marks = sessionMarks(sessions.filter((candidate) => candidate.id !== "a1" && candidate.id !== "b"));
    expect(Object.fromEntries(marks)).toEqual({ a: "A", a2: "1", orphan: "B" });
  });

  it("continues past Z with two letters", () => {
    const many = Array.from({ length: 28 }, (_, index) => session(`s${index}`, "t", "b"));
    const marks = sessionMarks(many);
    expect([marks.get("s25"), marks.get("s26"), marks.get("s27")]).toEqual(["Z", "AA", "AB"]);
  });
});

describe("latestTopLevelSession", () => {
  it("returns the last top-level session, skipping sub chats and orphans with a parent id", () => {
    expect(latestTopLevelSession(sessions)?.id).toBe("b");
    expect(latestTopLevelSession([sessions[0], sessions[1]])?.id).toBe("a");
    expect(latestTopLevelSession([])).toBeNull();
  });
});

describe("cycleSessionId", () => {
  const rows = groupSessions(sessions);

  it("steps through the rows in sidebar order and wraps around", () => {
    expect(cycleSessionId(rows, "a2", 1)).toBe("b");
    expect(cycleSessionId(rows, "orphan", 1)).toBe("a");
    expect(cycleSessionId(rows, "a", -1)).toBe("orphan");
  });

  it("starts at the first or last row without an active row", () => {
    expect(cycleSessionId(rows, null, 1)).toBe("a");
    expect(cycleSessionId(rows, "hidden", -1)).toBe("orphan");
    expect(cycleSessionId([], null, 1)).toBeNull();
  });
});
