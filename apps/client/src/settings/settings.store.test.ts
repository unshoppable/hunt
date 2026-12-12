import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CODE_FONT_FAMILY,
  DEFAULT_DETACHED_POPUPS,
  DEFAULT_GRAPH_AGENT,
  DEFAULT_PANES,
  DEFAULT_GIT_LOG_COLUMNS,
  DEFAULT_POPUP_SIZES,
  DEFAULT_REMOTE,
  SETTINGS_VERSION,
  configuredVmSettings,
  mergeSettings,
  migrateSettings,
  normalizeRemote,
} from "./settings.store";

describe("migrateSettings", () => {
  it("moves the version 0 font sizes into the panes and fills the rest from the defaults", () => {
    const migrated = migrateSettings({ diffFontSize: 13, uiFontSize: 15, changelistView: "flat" }, 0);
    expect(migrated.panes?.diff).toEqual({ ...DEFAULT_PANES.diff, fontSize: 13 });
    expect(migrated.panes?.sidebar).toEqual({ ...DEFAULT_PANES.sidebar, fontSize: 15 });
    expect(migrated.panes?.chat).toEqual(DEFAULT_PANES.chat);
    expect(migrated.changelistView).toBe("flat");
  });

  it("keeps unknown keys and lifts the old defaults of versions 1 to 4", () => {
    const stored = { panes: { diff: { background: "#272c35", fontFamily: '"Code Monospace", ui-monospace, SFMono-Regular, Menlo, Monaco, "JetBrains Mono", monospace' }, changelist: { lineHeight: 1.5 }, chat: { lineHeight: 1.7 } }, later: true };
    const migrated = migrateSettings(stored, 1) as typeof stored & { later: boolean };
    expect(migrated.later).toBe(true);
    expect(migrated.panes?.diff).toEqual({ background: DEFAULT_PANES.diff.background, fontFamily: CODE_FONT_FAMILY });
    expect(migrated.panes?.changelist).toEqual({ lineHeight: DEFAULT_PANES.changelist.lineHeight });
    expect(migrated.panes?.chat).toEqual({ lineHeight: DEFAULT_PANES.chat.lineHeight });
  });

  it("lifts the old chat line height of versions 5 to 7 and leaves a user's own value alone", () => {
    const lifted = migrateSettings({ panes: { chat: { lineHeight: 1.7 } }, usagesPopupSize: { width: 900, height: 500 } }, 6);
    expect(lifted.panes?.chat).toEqual({ lineHeight: DEFAULT_PANES.chat.lineHeight });
    expect(lifted.popupSizes).toEqual({ usages: { width: 900, height: 500 } });
    const kept = migrateSettings({ panes: { chat: { lineHeight: 1.6 } } }, 7);
    expect(kept.panes?.chat).toEqual({ lineHeight: 1.6 });
  });

  it("leaves a user's own values of versions 1 to 4 alone", () => {
    const migrated = migrateSettings({ panes: { diff: { background: "#000000", fontFamily: "Menlo" } } }, 3);
    expect(migrated.panes?.diff).toEqual({ background: "#000000", fontFamily: "Menlo" });
  });

  it("gathers the popup sizes of versions 5 and 6 into one map", () => {
    const migrated = migrateSettings({ usagesPopupSize: { width: 900, height: 500 }, subChatPopoverSize: { width: 700, height: 800 }, aiLanguage: "English" }, 6);
    expect(migrated.popupSizes).toEqual({ usages: { width: 900, height: 500 }, subChat: { width: 700, height: 800 } });
    expect(migrated.aiLanguage).toBe("English");
    expect(migrated).not.toHaveProperty("usagesPopupSize");
  });

  it("points icon rules of version 8 that name a Catppuccin icon at its Atom Material counterpart", () => {
    const stored = { iconRules: [{ glob: "*.service.ts", icon: "nest-service" }, { glob: "*.spec.ts", icon: "typescript-test" }, { glob: "*.dto.ts", icon: "dto" }] };
    expect(migrateSettings(stored, 8).iconRules).toEqual([
      { glob: "*.service.ts", icon: "nestservice" },
      { glob: "*.spec.ts", icon: "testtsfiles" },
      { glob: "*.dto.ts", icon: "dto" },
    ]);
  });

  it("keeps only the project of the remote settings up to version 13", () => {
    expect(migrateSettings({ remote: { project: "p", filePatterns: ["**/.env.private"] }, aiLanguage: "English" }, 13)).toEqual({ remote: { project: "p" }, aiLanguage: "English" });
    const version12 = {
      project: "p",
      zone: "europe-west1-c",
      gatewayInstance: "vm-hunt",
      machineType: "e2-standard-8",
      filePatterns: ["**/.env.private"],
      swfRepos: ["acme/app"],
      swfMaxSessions: 3,
    };
    expect(migrateSettings({ remote: version12, aiLanguage: "English" }, 12)).toEqual({ remote: { project: "p" }, aiLanguage: "English" });
    const version11 = { project: "p", zone: "z", gatewayInstance: "vm-hunt", sessionTemplate: "tpl-hunt-session", previewDomain: "hunt.example.com" };
    expect(migrateSettings({ remote: version11 }, 11).remote).toEqual({ project: "p" });
    expect(migrateSettings({ remote: { project: "p", zone: "z", instance: "vm-hunt" } }, 6).remote).toEqual({ project: "p" });
    expect(migrateSettings({ aiLanguage: "English" }, 12)).toEqual({ aiLanguage: "English" });
  });

  it("starts the editor and the terminal of version 14 from the diff pane's font and keeps their own values", () => {
    const stored = { panes: { diff: { fontSize: 13, lineHeight: 1.5, fontFamily: "Menlo", background: "#000000" }, terminal: { fontSize: 11 } } };
    const migrated = migrateSettings(stored, 14);
    expect(migrated.panes?.editor).toEqual({ fontSize: 13, lineHeight: 1.5, fontFamily: "Menlo" });
    expect(migrated.panes?.terminal).toEqual({ fontSize: 11, fontFamily: "Menlo", background: "#000000" });
    expect(migrateSettings({ aiLanguage: "English" }, 14)).toEqual({ aiLanguage: "English" });
  });

  it("starts the Live Edits tab of version 16 from the editor's font and keeps its own values", () => {
    const migrated = migrateSettings({ panes: { editor: { fontSize: 13, fontFamily: "Menlo" }, liveEdits: { fontSize: 11 } } }, 16);
    expect(migrated.panes?.liveEdits).toEqual({ fontSize: 11, fontFamily: "Menlo" });
    expect(migrateSettings({ panes: { diff: { fontSize: 12 } } }, 16).panes?.liveEdits).toBeUndefined();
  });

  it("drops the guardrail folders of version 15", () => {
    expect(migrateSettings({ guardrailDirs: { rule: ".claude/rules", adr: "docs/adr" }, aiLanguage: "English" }, 15)).toEqual({ aiLanguage: "English" });
    expect(migrateSettings({ aiLanguage: "English" }, 15)).toEqual({ aiLanguage: "English" });
  });

  it("passes the current version through untouched", () => {
    const stored = { panes: { chat: { fontSize: 18 } }, aiLanguage: "English", later: true };
    expect(migrateSettings(stored, SETTINGS_VERSION)).toBe(stored);
  });
});

describe("mergeSettings", () => {
  const current = {
    panes: DEFAULT_PANES,
    graphAgent: DEFAULT_GRAPH_AGENT,
    popupSizes: DEFAULT_POPUP_SIZES,
    detachedPopups: DEFAULT_DETACHED_POPUPS,
    gitLogColumns: DEFAULT_GIT_LOG_COLUMNS,
    remote: DEFAULT_REMOTE,
    aiLanguage: "German",
    showSummary: true,
    confirmSessionDelete: true,
  };

  it("layers the persisted state over the defaults", () => {
    const merged = mergeSettings({ aiLanguage: "English", panes: { chat: { fontSize: 18 } } }, current);
    expect(merged.aiLanguage).toBe("English");
    expect(merged.showSummary).toBe(true);
    expect(merged.confirmSessionDelete).toBe(true);
    expect(merged.panes.chat).toEqual({ ...DEFAULT_PANES.chat, fontSize: 18 });
  });

  it("fills a missing pane, popup size and diagram agent value from the defaults", () => {
    const persisted = {
      panes: { chat: { fontSize: 18 } },
      graphAgent: { model: "fable" },
      popupSizes: { usages: { width: 900, height: 500 } },
    };
    const merged = mergeSettings(persisted, current);
    expect(merged.graphAgent).toEqual({ ...DEFAULT_GRAPH_AGENT, model: "fable" });
    expect(merged.panes.sidebar).toEqual(DEFAULT_PANES.sidebar);
    expect(merged.panes.diff).toEqual(DEFAULT_PANES.diff);
    expect(merged.popupSizes).toEqual({ ...DEFAULT_POPUP_SIZES, usages: { width: 900, height: 500 } });
    expect(mergeSettings({ gitLogColumns: { author: 200 } }, current).gitLogColumns).toEqual({ ...DEFAULT_GIT_LOG_COLUMNS, author: 200 });
  });

  it("keeps the stored popup modes and detaches the popups that have none yet", () => {
    const merged = mergeSettings({ detachedPopups: { usages: false } }, current);
    expect(merged.detachedPopups).toEqual({ ...DEFAULT_DETACHED_POPUPS, usages: false });
    expect(merged.detachedPopups.subChat).toBe(true);
  });

  it("falls back to the template's machine type for a stored one Hunt no longer offers", () => {
    expect(mergeSettings({ remote: { project: "p", machineType: "c4d-retired-8" } }, current).remote).toEqual({ ...DEFAULT_REMOTE, project: "p" });
    expect(mergeSettings({ remote: { project: "p", machineType: "c4d-standard-16" } }, current).remote.machineType).toBe("c4d-standard-16");
  });

  it("keeps the default machine type when only the VM fields were stored", () => {
    const merged = mergeSettings(migrateSettings({ remote: { project: "p", zone: "z", instance: "vm", sessionTemplate: "tpl" } }, 9), current);
    expect(merged.remote).toEqual({ ...DEFAULT_REMOTE, project: "p" });
  });

  it("returns the defaults when nothing is persisted", () => {
    const merged = mergeSettings(undefined, current);
    expect(merged.panes).toEqual(DEFAULT_PANES);
    expect(merged.graphAgent).toEqual(DEFAULT_GRAPH_AGENT);
    expect(merged.popupSizes).toEqual(DEFAULT_POPUP_SIZES);
  });
});

describe("remote settings", () => {
  it("offers a handoff only once the project is set", () => {
    expect(configuredVmSettings(DEFAULT_REMOTE)).toBeNull();
    expect(configuredVmSettings({ ...DEFAULT_REMOTE, project: " p " })).toEqual({ project: "p", machineType: null });
    expect(configuredVmSettings({ ...DEFAULT_REMOTE, project: "p", machineType: "c4d-highcpu-16" })).toEqual({ project: "p", machineType: "c4d-highcpu-16" });
    expect(configuredVmSettings({ ...DEFAULT_REMOTE, project: " " })).toBeNull();
  });

  it("trims the project", () => {
    expect(normalizeRemote({ ...DEFAULT_REMOTE, project: " p " }).project).toBe("p");
  });

  it("keeps only machine types Hunt offers", () => {
    expect(normalizeRemote({ ...DEFAULT_REMOTE, machineType: "c4d-standard-8" }).machineType).toBe("c4d-standard-8");
    expect(normalizeRemote({ ...DEFAULT_REMOTE, machineType: "e2-standard-8" }).machineType).toBe("");
  });

});

/**
 * Loads the store module afresh over an in-memory `window.localStorage`: `persist` reads it when the store is
 * created. Returns the store and the storage entries it writes.
 */
async function loadPersistedStore(entries = new Map<string, string>()) {
  const localStorage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
  vi.stubGlobal("window", { localStorage });
  vi.resetModules();
  const { useSettingsStore } = await import("./settings.store");
  return { useSettingsStore, entries, stored: () => JSON.parse(entries.get("hunt-settings") ?? "{}").state };
}

describe("persisted settings", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("keeps the split diff share across a restart", async () => {
    const { useSettingsStore, entries, stored } = await loadPersistedStore();
    useSettingsStore.getState().setSplitDiffShare(0.3);
    expect(stored().splitDiffShare).toBe(0.3);

    const restarted = await loadPersistedStore(entries);
    expect(restarted.useSettingsStore.getState().splitDiffShare).toBe(0.3);
  });

  it("writes the keymap in its stored form and reads it back as an equal Keymap", async () => {
    const { useSettingsStore, stored } = await loadPersistedStore();
    const { Keymap } = await import("../common/keymap/keymap.value-object");
    const { Shortcut } = await import("../common/keymap/shortcut.value-object");
    const save = Shortcut.parse("Meta+d");
    if (!save) throw new Error("no shortcut");

    useSettingsStore.getState().setKeyBindings("editor.save", [save]);
    useSettingsStore.getState().setKeyBindings("editor.closeTab", []);
    const keymap = useSettingsStore.getState().keymap;
    expect(stored().keymap).toEqual({ "editor.save": ["Meta+d"], "editor.closeTab": [] });

    await useSettingsStore.persist.rehydrate();
    const reloaded = useSettingsStore.getState().keymap;
    expect(reloaded).toBeInstanceOf(Keymap);
    expect(reloaded).not.toBe(keymap);
    expect(reloaded.isEqualTo(keymap)).toBe(true);
  });
});
