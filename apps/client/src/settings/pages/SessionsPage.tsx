import { useSettingsStore } from "../settings.store";
import { useShortcutLabel } from "../../ui/shortcut-label.hook";
import { PageHeader } from "../SettingsFields";

/** How much of Hunt the main window shows (vibe mode) and how the session sidebar deletes sessions; the delete dialog's "Don't ask again" lands here. */
export function SessionsPage() {
  const vibeMode = useSettingsStore((state) => state.vibeMode);
  const setVibeMode = useSettingsStore((state) => state.setVibeMode);
  const confirmSessionDelete = useSettingsStore((state) => state.confirmSessionDelete);
  const setConfirmSessionDelete = useSettingsStore((state) => state.setConfirmSessionDelete);
  const removeShortcut = useShortcutLabel("session.remove");
  const reset = () => {
    setVibeMode(false);
    setConfirmSessionDelete(true);
  };

  return (
    <section>
      <PageHeader title="Sessions" hint="What the main window shows and how the session sidebar behaves" isDefault={confirmSessionDelete && !vibeMode} onReset={reset} />
      <div className="flex flex-col gap-2">
        <label className="flex items-center gap-2 text-sm text-neutral-100">
          <input type="checkbox" checked={vibeMode} onChange={(event) => setVibeMode(event.target.checked)} className="hunt-checkbox" />
          Vibe mode
        </label>
        <p className="mb-3 text-[13px] leading-snug text-neutral-500">
          For people who do not work with code: the main window shows only the chat and, to its right, the running app of the session. Hunt starts the services of the
          repository&apos;s hunt.json itself; the Diff, Git, Editor, Architecture, Checks and Terminal tabs are hidden and the session list starts collapsed.
        </p>
        <label className="flex items-center gap-2 text-sm text-neutral-100">
          <input type="checkbox" checked={confirmSessionDelete} onChange={(event) => setConfirmSessionDelete(event.target.checked)} className="hunt-checkbox" />
          Ask before deleting a session
        </label>
        <p className="text-[13px] leading-snug text-neutral-500">Deleting a session also removes its sub sessions and its worktree. Without the question, the delete button{removeShortcut ? ` and ${removeShortcut}` : ""} act at once.</p>
      </div>
    </section>
  );
}
