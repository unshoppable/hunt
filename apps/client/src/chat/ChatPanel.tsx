import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useIdeStore } from "../ide/ide.store";
import { useAgentDefaultsStore } from "./agent-defaults.store";
import { useHuntStore } from "../sessions/hunt.store";
import { hasPendingQuestion, steersPrompt } from "./chat.store-slice";
import { findSelectOption, listChoiceOptions, listModes } from "./config-options.utils";
import { MessageList } from "./messages/MessageList";
import { PermissionPrompt } from "./PermissionPrompt";
import { PromptInput, type ConfigSelect } from "./prompt/PromptInput";
import { CLEAR_COMMAND } from "./prompt/slash-commands.utils";
import { SelectionCard } from "./SelectionCard";
import type { FileTarget } from "./change-references.utils";
import { useFileIndex } from "./file-index.hook";
import { useFileModelLoader } from "./file-model.hook";
import { FileModelContext } from "../editor/highlighted-code.hook";
import { useFollowScroll } from "./follow-scroll.hook";
import { SessionSummary, SessionSummaryToggle } from "./SessionSummary";
import type { SelectionRequest } from "../editor/selection-request.monaco";
import { useSessionViewStore } from "../sessions/inspector.store";
import { useSettingsStore } from "../settings/settings.store";
import { openGuardrailsWindow } from "../guardrails/guardrails-window.utils";
import { ensureInstructionSections } from "../guardrails/instruction-sections.utils";
import { ensureSwfSkills } from "../guardrails/swf-skills.utils";
import { ensureGuardrailReadmes } from "../guardrails/guardrail-readmes.utils";
import { KIND_LABELS } from "../guardrails/guardrail-kind.utils";
import { readGuardrailDirs, readGuardrailSkill } from "../guardrails/guardrail-listing.service";
import { GUARDRAIL_CHAT_PATH } from "../guardrails/guardrail-tasks.utils";
import { buildGuardrailRequest, buildTranscript, findGuardrailSuggestion, guardrailChatTask, transcriptTail, type GuardrailSuggestion } from "./guardrail/guardrail-suggestion.utils";
import { SubChatPopover } from "./sub-chat/SubChatPopover";
import { useSubChatPopover } from "./sub-chat/sub-chat-popover.hook";
import { QuestionBar } from "./question/QuestionBar";
import { answersTo, useQuestionAnswersStore } from "./question/question-answers.store";
import { useQuestionChat } from "./question/question-chat.hook";
import type { QuestionForm } from "./question/question-form.context";
import { composeAnswers, findQuestionItems, shownReply } from "./question/question-items.utils";
import { SaveGuardrailButton } from "./guardrail/SaveGuardrailButton";
import { ContextMeter } from "./ContextMeter";
import { AgentStrip } from "./subagents/AgentStrip";
import { SubagentHeader, SubagentUsageLine } from "./subagents/SubagentHeader";
import { useAgentViewStore } from "./subagents/agent-view.store";
import { listSubagents, steppedAgent, subagentName } from "./subagents/subagent-list.utils";
import { LoadedContextButton } from "./loaded-context/LoadedContextButton";
import { HEADER_BAR } from "../ui/bars.constants";
import { isShortcut } from "../ui/shortcuts.utils";
import { repoName } from "../common/path/path.utils";
import { AGENT_CHIP, Chip } from "../ui/Chip";
import { DANGER, ICON_BUTTON_BASE_SM, SECONDARY_BUTTON_MD, SECONDARY_BUTTON_XS } from "../ui/buttons.constants";
import { BranchIcon, FolderIcon, ShieldIcon, TrashIcon } from "../ui/Icons";
import { OpenInWebstormButton } from "./OpenInWebstormButton";
import { commands } from "../ipc/commands";
import { RemoteToggle } from "../sessions/remote/RemoteToggle";
import { remoteDeleteQuestion } from "../sessions/remote/remote-origin.utils";
import { confirmDestructive } from "../ui/confirm.utils";
import { continueLocallyQuestion, moveStatus, remoteOf } from "../sessions/remote/remote-session.utils";
import { RemoteStepProgress } from "../sessions/remote/RemoteProgress";
import { useVmConnect } from "../sessions/remote/vm-connect.hook";

/** Order in which shift+tab cycles the session mode, as in the terminal; modes the agent does not offer are skipped. */
const MODE_CYCLE = ["default", "acceptEdits", "plan", "auto"];

/** Agent config options shown as dropdowns in the prompt toolbar, in display order. */
const TOOLBAR_CONFIG_IDS = ["model", "effort"];

/** Lines of this session's conversation the guardrail chat shows as the context its agent gets. */
const CONTEXT_PREVIEW_LINES = 8;

/** Gap between the guardrail chat and the "Guardrail" button below it when the chat opens at its default place. */
const GUARDRAIL_CHAT_GAP = 24;

/** Where the guardrail chat's bottom right corner goes: above the "Guardrail" button, moved by where the user last left it. */
function guardrailChatAnchor(bounds: DOMRect): SelectionRequest["anchor"] {
  const { x, y } = useSettingsStore.getState().guardrailChatOffset;
  return { x: bounds.right + x, y: bounds.top - GUARDRAIL_CHAT_GAP + y, corner: "bottomRight" };
}

export function ChatPanel({ sessionId }: { sessionId: string }) {
  const session = useHuntStore((state) => state.sessions.find((candidate) => candidate.id === sessionId));
  /** The VM the agent runs on; `null` for an agent on this Mac, which a sub chat's always is. */
  const remote = session?.remote ?? null;
  /** The VM the worktree lives on: the session's own, or its parent's for a sub chat; `null` for a local worktree. */
  const worktreeRemote = useHuntStore((state) => {
    const current = state.sessions.find((candidate) => candidate.id === sessionId);
    return current ? remoteOf(current, state.sessions) : null;
  });
  /** The connect to the VM of a locked worktree, which runs on its own (see `useVmConnect`); `lock` says why it is locked. */
  const { ownerId, lock, isConnecting, hasConnectFailed, stepLabel } = useVmConnect(sessionId);
  const chat = useHuntStore((state) => state.chats[sessionId]);
  const unreadAfterMessageId = useHuntStore((state) => (state.unreadLine?.sessionId === sessionId ? state.unreadLine.afterMessageId : null));
  const isCreating = useHuntStore((state) => state.creatingIds.includes(sessionId));
  const sendPrompt = useHuntStore((state) => state.sendPrompt);
  const sendPromptNow = useHuntStore((state) => state.sendPromptNow);
  const takeQueue = useHuntStore((state) => state.takeQueue);
  const unqueuePrompt = useHuntStore((state) => state.unqueuePrompt);
  const setPromptDraft = useHuntStore((state) => state.setPromptDraft);
  const annotations = useHuntStore((state) => state.annotations[sessionId]);
  const removeAnnotation = useHuntStore((state) => state.removeAnnotation);
  const clearAnnotations = useHuntStore((state) => state.clearAnnotations);
  const cancelPrompt = useHuntStore((state) => state.cancelPrompt);
  const closeSession = useHuntStore((state) => state.closeSession);
  const resumeSession = useHuntStore((state) => state.resumeSession);
  const continueLocally = useHuntStore((state) => state.continueLocally);
  const setMode = useHuntStore((state) => state.setMode);
  const setConfigOption = useHuntStore((state) => state.setConfigOption);
  const pickConfig = useAgentDefaultsStore((state) => state.pickConfig);
  const answerPermission = useHuntStore((state) => state.answerPermission);
  const selectSession = useHuntStore((state) => state.selectSession);
  const setTab = useSessionViewStore((state) => state.setTab);
  const openFile = useIdeStore((state) => state.openFile);
  const guardrailChat = useSubChatPopover();
  const [guardrailRequest, setGuardrailRequest] = useState("");
  /** The suggested guardrail the open guardrail chat takes up; its "Decline" button declines that suggestion. */
  const [guardrailOffer, setGuardrailOffer] = useState<GuardrailSuggestion | null>(null);
  /** The end of this session's conversation, shown in the guardrail chat as the context its agent gets. */
  const [guardrailContext, setGuardrailContext] = useState("");
  const setGuardrailChatOffset = useSettingsStore((state) => state.setGuardrailChatOffset);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const [isVerbose, setIsVerbose] = useState(false);
  const hasSession = Boolean(session);
  const isBusy = chat?.isBusy ?? false;
  const declineGuardrail = useHuntStore((state) => state.declineGuardrail);
  const acceptGuardrail = useHuntStore((state) => state.acceptGuardrail);
  const guardrailSuggestion = isBusy ? null : findGuardrailSuggestion(chat?.items ?? [], session?.dismissedGuardrails ?? []);
  const hasQuestion = !!chat && !isCreating && hasPendingQuestion(chat);
  const hasPermission = Boolean(chat?.permission);
  const subagents = chat?.subagents;
  const listedSubagents = useMemo(() => listSubagents(subagents ?? {}), [subagents]);
  const selectAgent = useAgentViewStore((state) => state.selectAgent);
  const selectedAgentId = useAgentViewStore((state) => state.selected[sessionId] ?? null);
  /** The subagent whose chat shows; the main agent's shows while none is picked or the picked one is gone. */
  const shownSubagent = selectedAgentId ? subagents?.[selectedAgentId] : undefined;
  /** The agent whose permission request waits: a subagent by its ID, the main agent as `null`; `undefined` while none waits. */
  const askingAgent = chat?.permission ? (subagents?.[chat.permission.sessionId] ? chat.permission.sessionId : null) : undefined;
  const moveText = chat ? moveStatus(chat) : null;
  const modeId = chat?.modeId ?? "default";
  const modes = listModes(chat?.configOptions ?? []);

  const configSelects: ConfigSelect[] = TOOLBAR_CONFIG_IDS.flatMap((id) => {
    const option = findSelectOption(chat?.configOptions ?? [], id);
    if (!option) return [];
    return [{ id, name: option.name, value: option.currentValue, choices: listChoiceOptions(option) }];
  });

  /** Applies a toolbar pick to the session one change after the other, so a model switch lands before the effort it brings back. */
  async function changeConfig(configId: string, value: string) {
    const model = configSelects.find((select) => select.id === "model")?.value ?? null;
    for (const [changedId, changedValue] of pickConfig(configId, value, model)) {
      await setConfigOption(sessionId, changedId, changedValue);
    }
  }

  function cycleMode() {
    if (!session?.isLive || remote) return;
    const cycle = MODE_CYCLE.filter((id) => modes.some((mode) => mode.id === id));
    const index = cycle.indexOf(modeId);
    void setMode(sessionId, cycle[(index + 1) % cycle.length]);
  }

  // Terminal shortcuts (keymap defaults): esc interrupts the turn, ctrl+o toggles verbose tool output, shift+tab cycles the mode.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isShortcut(event, "chat.interrupt") && isBusy && !hasPermission) {
        event.preventDefault();
        void cancelPrompt(sessionId);
      } else if (isShortcut(event, "chat.toggleVerbose")) {
        event.preventDefault();
        setIsVerbose((current) => !current);
      } else if (isShortcut(event, "chat.cycleMode") && !hasPermission) {
        event.preventDefault();
        cycleMode();
      } else if ((isShortcut(event, "chat.nextAgent") || isShortcut(event, "chat.previousAgent")) && listedSubagents.length) {
        event.preventDefault();
        selectAgent(sessionId, steppedAgent(listedSubagents, shownSubagent?.sessionId ?? null, isShortcut(event, "chat.nextAgent") ? 1 : -1));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Opening a session checks once that its CLAUDE.md explains the guardrails and points the agent at the ADR folder,
  // and then that a repository using Hunt's software factory keeps a skill for every swf step; each check offers to add
  // what is missing, one dialog after the other. A session still being created has no record in the backend yet; an
  // agent on a VM reads CLAUDE.md there only when it starts, so the offers wait until the session runs here again.
  const worktreePath = remote ? undefined : session?.worktreePath;
  useEffect(() => {
    if (!worktreePath || isCreating) return;
    void ensureInstructionSections(sessionId, worktreePath).then(() => ensureSwfSkills(sessionId, worktreePath));
  }, [sessionId, worktreePath, isCreating]);

  // Once an agent of this worktree (the session's own or a sub chat's) wrote the first rule or ADR, its folder gets the README.
  const worktreeEditVersion = useHuntStore((state) =>
    state.sessions.filter((candidate) => candidate.worktreePath === worktreePath).reduce((sum, candidate) => sum + (state.chats[candidate.id]?.editVersion ?? 0), 0),
  );
  useEffect(() => {
    if (!worktreePath || isCreating) return;
    void readGuardrailDirs(sessionId).then((dirs) => ensureGuardrailReadmes(sessionId, dirs));
  }, [sessionId, worktreePath, isCreating, worktreeEditVersion]);

  const followEnd = useFollowScroll(scrollRef, columnRef, `${sessionId}:${hasSession}:${shownSubagent?.sessionId ?? ""}`);

  // While the main agent's last reply asks several questions and shows, they carry answer fields: "Send answers"
  // sends what the user wrote there as one prompt, and the button of a field opens a sub chat about its question.
  // A single question has none; the prompt box answers it.
  const lastItem = chat?.items[chat.items.length - 1];
  const askingReply = hasQuestion && !shownSubagent && lastItem?.kind === "agent" ? lastItem : null;
  const questionItemId = useMemo(() => (askingReply && findQuestionItems(shownReply(askingReply.text)).length ? askingReply.id : null), [askingReply]);
  const questionChat = useQuestionChat(sessionId);
  const openQuestionChat = questionChat.open;
  const questionForm = useMemo<QuestionForm | null>(() => {
    if (!questionItemId) return null;
    return {
      sessionId,
      itemId: questionItemId,
      onAsk: (question, bounds) => openQuestionChat(questionItemId, question, bounds),
      onSend: () => {
        const reply = useHuntStore.getState().chats[sessionId]?.items.find((item) => item.id === questionItemId);
        if (reply?.kind !== "agent") return;
        const answers = useQuestionAnswersStore.getState();
        const text = composeAnswers(findQuestionItems(shownReply(reply.text)), answersTo(answers.drafts, sessionId, questionItemId));
        if (!text) return;
        answers.clear(sessionId);
        selectAgent(sessionId, null);
        followEnd();
        void sendPrompt(sessionId, text);
      },
    };
  }, [sessionId, questionItemId, openQuestionChat, selectAgent, followEnd, sendPrompt]);

  /** Shows the file of `target` in this session's "Editor" tab, with its lines selected. */
  const openInEditor = useCallback(
    (target: FileTarget) => {
      setTab(sessionId, "editor");
      openFile(sessionId, target.path, { line: target.startLine, endLine: target.endLine });
    },
    [sessionId, setTab, openFile],
  );
  const readFile = useCallback((path: string) => commands.readFile(sessionId, path), [sessionId]);
  const fileIndex = useFileIndex(sessionId);
  const loadFileModel = useFileModelLoader(sessionId, worktreePath);

  /** Deletes the remote session with its VM after confirmation (the trash button beside the title); the sidebar's × only takes it out of the sidebar. */
  async function deleteRemoteSession() {
    const current = useHuntStore.getState().sessions.find((candidate) => candidate.id === sessionId);
    if (!current?.remote || !(await confirmDestructive(remoteDeleteQuestion(current), "Delete"))) return;
    await closeSession(sessionId, "delete");
  }

  /** Continues the remote session, whose VM cannot be reached, on this Mac after confirmation. */
  async function continueOwnerLocally() {
    if (!(await confirmDestructive(continueLocallyQuestion(ownerId), "Continue locally"))) return;
    await continueLocally(ownerId);
  }

  if (!session) return null;
  /** The agent is being created or started: prompts sent meanwhile queue until it runs. */
  const isStarting = isCreating || Boolean(chat?.isLoading);

  /**
   * Opens the guardrail sub chat right above the "Guardrail" button, flush with its right edge: its first question is
   * prefilled with the repository's guardrail skill and the guardrail the agent suggested (or the bare skill call), and
   * its agent gets the whole conversation of this session as context.
   */
  async function openGuardrailChat(bounds: DOMRect) {
    const skill = await readGuardrailSkill(sessionId);
    const transcript = buildTranscript(chat?.items ?? []);
    const task = guardrailChatTask(skill, transcript);
    setGuardrailContext(transcriptTail(transcript, CONTEXT_PREVIEW_LINES));
    setGuardrailRequest(buildGuardrailRequest(guardrailSuggestion, guardrailSuggestion ? KIND_LABELS[guardrailSuggestion.kind].singular : "", skill));
    setGuardrailOffer(guardrailSuggestion);
    guardrailChat.open({ selection: { path: GUARDRAIL_CHAT_PATH, startLine: 1, endLine: 1, text: "", task }, anchor: guardrailChatAnchor(bounds) });
  }

  const permission = chat?.permission;

  return (
    <div ref={panelRef} className="chat flex h-full min-h-0 flex-col bg-(--chat-bg)">
      <header data-tauri-drag-region="" className={`${HEADER_BAR} gap-3 border-b border-(--line) px-4 in-data-leading:pl-11`}>
        <div data-tauri-drag-region="" className="flex-1" />
        {hasQuestion ? (
          <Chip className={AGENT_CHIP.question} title="The agent waits for your answer">
            Question
          </Chip>
        ) : null}
        {worktreeRemote ? null : <OpenInWebstormButton sessionId={sessionId} disabled={isCreating} />}
        <RemoteToggle sessionId={sessionId} />
        <button type="button" onClick={() => void openGuardrailsWindow(sessionId)} disabled={isCreating} className={SECONDARY_BUTTON_MD}>
          <ShieldIcon />
          Guardrails
        </button>
        <SessionSummaryToggle />
      </header>

      <SessionSummary
        session={session}
        onOpenFile={openInEditor}
        titleActions={
          session.remote && !session.parentId ? (
            <button type="button" onClick={() => void deleteRemoteSession()} title="Delete the session and its VM" aria-label="Delete the session and its VM" className={`${ICON_BUTTON_BASE_SM} ${DANGER}`}>
              <TrashIcon className="size-4" />
            </button>
          ) : null
        }
      />

      {listedSubagents.length ? (
        <AgentStrip
          listed={listedSubagents}
          selected={shownSubagent?.sessionId ?? null}
          mainTokens={chat?.contextUsage?.used ?? null}
          asking={askingAgent}
          onSelect={(agentId) => selectAgent(sessionId, agentId)}
        />
      ) : null}

      {/* Shadow the summary and the agent tabs cast on the messages that scroll under them; it takes no height and no clicks. */}
      <div aria-hidden="true" className="pointer-events-none relative z-10 h-0 shrink-0">
        <div className="absolute inset-x-0 top-0 h-3.5 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.4),rgba(0,0,0,0.14)_45%,transparent)]" />
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto py-5 pr-12 pl-5">
        <div ref={columnRef} className="chat-column">
          {shownSubagent ? (
            <SubagentHeader
              subagent={shownSubagent}
              parent={subagents?.[shownSubagent.parentSessionId] ?? null}
              onSelect={(agentId) => selectAgent(sessionId, agentId)}
            />
          ) : session.selection && !session.selection.isFolder ? (
            <div className="mb-5">
              <SelectionCard selection={session.selection} isOpen onOpen={openInEditor} />
            </div>
          ) : null}
          <FileModelContext value={loadFileModel}>
            <MessageList
              key={shownSubagent?.sessionId ?? "main"}
              items={shownSubagent ? shownSubagent.items : (chat?.items ?? [])}
              plan={shownSubagent ? shownSubagent.plan : (chat?.plan ?? [])}
              isBusy={shownSubagent ? shownSubagent.state === "running" : (isBusy && !chat?.isHiddenTurn) || (isCreating && Boolean(chat?.items.length))}
              isVerbose={isVerbose}
              basePath={remote?.worktreePath ?? session.worktreePath}
              fileIndex={fileIndex}
              onOpenFile={openInEditor}
              readFile={readFile}
              unreadAfterMessageId={shownSubagent ? null : unreadAfterMessageId}
              subagents={subagents}
              askingSessionId={chat?.permission?.sessionId ?? null}
              onOpenSubagent={(agentId) => selectAgent(sessionId, agentId)}
              questionForm={questionForm}
            />
          </FileModelContext>
          {chat?.isLoading ? (
            <div className="text-neutral-500">{chat.remoteStep ? <RemoteStepProgress chat={chat} showsDetail /> : <p>Loading session…</p>}</div>
          ) : null}
          {permission ? (
            <PermissionPrompt
              agentName={askingAgent && subagents?.[askingAgent] ? subagentName(subagents[askingAgent]) : null}
              permission={permission}
              onAnswer={(optionId) => void answerPermission(sessionId, permission.requestId, optionId)}
            />
          ) : null}
          {hasQuestion ? <QuestionBar form={questionForm} /> : null}
          {chat?.error ? <div className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 px-3 py-2 text-red-300 break-words">{chat.error}</div> : null}
          {session.remote && chat?.fileSync.error ? (
            <div className="mt-4 rounded-lg border border-red-400/40 bg-red-400/10 px-3 py-2 text-red-300 break-words">
              Syncing the files with the VM failed: {chat.fileSync.error}
            </div>
          ) : null}
          {session.remote && chat?.fileSync.conflicts.length ? (
            <div className="mt-4 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-amber-200 break-words">
              These files do not sync with the VM until both sides agree:
              <ul className="mt-1 list-disc pl-5">
                {chat.fileSync.conflicts.map((conflict) => (
                  <li key={conflict}>{conflict}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {isConnecting && !(ownerId === sessionId && chat?.isLoading) ? (
            <p className="mt-4 text-[13px] text-neutral-500">{stepLabel ?? "Connecting to the VM…"}</p>
          ) : null}
          {lock === "unreachable" || hasConnectFailed ? (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-amber-200">
              <span className="min-w-0 break-words">
                {lock === "vmRunning"
                  ? "Connecting to the VM failed. Local files are read-only while the agent may be working there."
                  : "The VM cannot be reached. Local files are read-only so that this Mac and the VM cannot diverge."}
              </span>
              <button
                type="button"
                onClick={() => void (lock === "vmRunning" ? resumeSession(ownerId) : continueOwnerLocally())}
                disabled={isStarting || Boolean(chat?.move)}
                className={SECONDARY_BUTTON_XS}
              >
                {lock === "vmRunning" ? "Connect" : "Continue locally"}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {moveText ? (
        <div className="px-9 pt-2">
          <div className="chat-column text-[13px] text-neutral-500">
            {chat?.remoteStep ? <RemoteStepProgress chat={chat} /> : null}
            <p className={chat?.remoteStep ? "mt-1.5" : ""}>{moveText}</p>
          </div>
        </div>
      ) : null}
      {session.isLive || isStarting ? null : remote ? (
        <div className="px-9 pt-2">
          <p className="chat-column text-[13px] text-neutral-500">
            Runs on the VM {remote.vm.instance}. Your next prompt starts the VM and connects again; files you change here meanwhile
            go to the VM then and win over the agent's changes to the same files.
          </p>
        </div>
      ) : (
        <div className="px-9 pt-2">
          <div className="chat-column flex items-center justify-between gap-3 text-[13px] text-neutral-500">
            <span>Agent is not running. Your next prompt starts it again.</span>
            <button type="button" onClick={() => void selectSession(sessionId)} className={SECONDARY_BUTTON_XS}>
              Resume
            </button>
          </div>
        </div>
      )}
      {/* Keyed by the session so that a switch shows the other session's own draft instead of carrying this one over. The
          draft is read, not subscribed to: the input reads it only when it mounts, and a subscription would render the
          whole panel, transcript included, on every keystroke. */}
      <PromptInput
        key={sessionId}
        initialDraft={useHuntStore.getState().promptDrafts[sessionId]}
        onDraftChange={(draft) => setPromptDraft(sessionId, draft)}
        isBusy={isBusy || Boolean(chat?.move) || isStarting}
        isStarting={isStarting}
        steers={steersPrompt(chat)}
        isBlocked={hasPermission}
        queue={chat?.queue ?? []}
        onTakeQueue={() => takeQueue(sessionId)}
        onUnqueue={(promptId) => unqueuePrompt(sessionId, promptId)}
        onAttachFiles={(paths) => commands.attachFiles(sessionId, paths)}
        placeholder={shownSubagent ? "Message the main agent" : undefined}
        header={
          session.isLive ? (
            <div className="flex items-center gap-3">
              {shownSubagent ? (
                <SubagentUsageLine subagent={shownSubagent} />
              ) : chat?.contextUsage ? (
                <ContextMeter usage={chat.contextUsage} tokensUsed={session.tokensUsed} />
              ) : null}
              <SaveGuardrailButton
                suggestion={guardrailSuggestion}
                isDisabled={hasPermission}
                onOpen={(bounds) => void openGuardrailChat(bounds)}
              />
            </div>
          ) : null
        }
        modeId={remote ? null : modeId}
        modes={modes}
        configSelects={configSelects}
        context={session.acpSessionId ? <LoadedContextButton sessionId={sessionId} onOpenFile={(path) => openInEditor({ path })} /> : null}
        commands={[CLEAR_COMMAND, ...(chat?.commands ?? [])]}
        onSend={(text, images) => {
          selectAgent(sessionId, null);
          followEnd();
          void sendPrompt(sessionId, text, images);
        }}
        onSendNow={(text, images) => {
          selectAgent(sessionId, null);
          followEnd();
          void sendPromptNow(sessionId, text, images);
        }}
        onClear={() => {
          followEnd();
          void sendPrompt(sessionId, "/clear");
        }}
        onCycleMode={cycleMode}
        onModeChange={(nextModeId) => void setMode(sessionId, nextModeId)}
        onConfigChange={(configId, value) => void changeConfig(configId, value)}
        pullRequest={session.pullRequest}
        extension={<SessionTargetBar repoPath={session.repoPath} branch={session.branch} />}
        dropZoneRef={panelRef}
        annotations={annotations}
        onRemoveAnnotation={(annotationId) => removeAnnotation(sessionId, annotationId)}
        onAnnotationsSent={() => clearAnnotations(sessionId)}
      />
      {guardrailChat.shown ? (
        <SubChatPopover
          key={guardrailChat.shown.key}
          parentSessionId={sessionId}
          request={guardrailChat.shown.request}
          title="New guardrail"
          placeholder="Describe the guardrail you want: what should Claude know or do, and where?"
          context={{ label: "This conversation", text: guardrailContext, summary: session.summary }}
          suggestedGuardrail={guardrailOffer ? { kind: guardrailOffer.kind, reason: guardrailOffer.reason } : undefined}
          initialText={guardrailRequest}
          onPlaced={(offset) => {
            const { x, y } = useSettingsStore.getState().guardrailChatOffset;
            setGuardrailChatOffset({ x: x + offset.x, y: y + offset.y });
          }}
          onDecline={guardrailOffer ? (reason) => declineGuardrail(sessionId, guardrailOffer, reason) : undefined}
          onAccept={guardrailOffer ? () => acceptGuardrail(sessionId, guardrailOffer) : undefined}
          onClose={guardrailChat.close}
        />
      ) : null}
      {questionChat.shown ? (
        <SubChatPopover
          key={`question:${questionChat.shown.key}`}
          parentSessionId={sessionId}
          request={questionChat.shown.request}
          subSessionId={questionChat.shown.subSessionId}
          title={questionChat.shown.title}
          placeholder="Ask about the question"
          context={{ label: "The agent's question", text: questionChat.shown.question }}
          initialText={questionChat.shown.initialText}
          sendsInitialText
          onClose={questionChat.close}
        />
      ) : null}
    </div>
  );
}

/**
 * Bar attached below the prompt box, shaped like the start view's repository and branch bar: the session's repository
 * and the branch it works on, as plain text since neither changes once the session exists.
 */
function SessionTargetBar({ repoPath, branch }: { repoPath: string; branch: string }) {
  return (
    <div className="mx-4 -mt-2 flex items-center justify-between gap-3 rounded-b-2xl border border-t-0 border-(--line) bg-(--surface-inset)/60 px-3 pb-2 pt-4 text-sm text-neutral-400">
      <span className="flex h-8 min-w-0 items-center gap-1.5 pl-2.5 pr-2" title={repoPath}>
        <FolderIcon />
        <span className="truncate">{repoName(repoPath)}</span>
      </span>
      <span className="flex h-8 min-w-0 max-w-72 items-center gap-1.5 pl-2.5 pr-2" title={branch}>
        <BranchIcon className="size-4 shrink-0" />
        <span className="truncate">{branch}</span>
      </span>
    </div>
  );
}
