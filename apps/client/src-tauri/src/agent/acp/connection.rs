//! One ACP connection per Hunt session: spawns `claude-agent-acp` as a child process,
//! forwards every `session/update` to the UI as a Tauri event and routes permission
//! requests through the UI.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use agent_client_protocol::schema::v1::{
    ClientCapabilities, ConfigOptionUpdate, EnvVariable, InitializeRequest, LoadSessionRequest, McpServer,
    McpServerStdio, Meta, NewSessionRequest, RequestPermissionOutcome, RequestPermissionRequest,
    RequestPermissionResponse, SelectedPermissionOutcome, SessionConfigOption, SessionId,
    SessionNotification, SessionUpdate, SubagentCapabilities,
};
use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::{
    on_receive_notification, on_receive_request, AcpAgent, AcpAgentConfig, Agent, Client,
    ConnectionTo, Error, ErrorCode, Handled, RequestCancellation, UntypedMessage,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::oneshot;
use uuid::Uuid;

use super::message_time::{self, Transcript};
use super::steering;
use super::subagents::{self, SubagentTree};
use super::turn::{self, OwnTurn, TurnTracker};
use crate::agent::accounts;
use crate::agent::browser::BrowserRegistry;
use crate::agent::claude_config::claude_dir;
use crate::graph;
use crate::platform::control;
use crate::platform::shell::find_on_path;
use crate::session::attribution;
use crate::session::store::Workspace;

pub(super) const ACP_SCRIPT: &str = "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js";
/// Turns on Claude in Chrome for a local agent, so that it drives the user's Chrome through Claude's extension. Claude
/// Code ignores it while `accounts::TOKEN_ENV` is set, since Claude in Chrome needs the login of `claude /login`.
const CLAUDE_IN_CHROME_ENV: &str = "CLAUDE_CODE_ENABLE_CFC";
/// The Playwright MCP wrapper of a local agent, which drives the session's Chrome (`crate::agent::browser`).
const BROWSER_MCP_SCRIPT: &str = "apps/client/scripts/browserMcp.mjs";
/// The name of the wrapper's MCP server, which prefixes its tools (`mcp__playwright__browser_navigate`).
const BROWSER_MCP_NAME: &str = "playwright";

/// A running agent process bound to one Hunt session.
pub struct LiveSession {
    pub connection: ConnectionTo<Agent>,
    pub acp_session_id: SessionId,
    /// Every `session/update` received so far plus the user's own prompts, in order. The UI
    /// rebuilds the chat of a still-running session from it after a webview reload.
    pub history: Arc<Mutex<Vec<SessionNotification>>>,
    /// Which turn the agent runs, to report the turns Claude Code runs on its own.
    pub turns: Arc<Mutex<TurnTracker>>,
    shutdown: Option<oneshot::Sender<()>>,
    finished: Option<oneshot::Receiver<()>>,
    /// Set by `restart`: the ending agent task leaves the session's Chrome open for the agent that follows.
    restarting: Arc<AtomicBool>,
}

/// Cloned handles of a running session, for use after the registry lock is released.
pub struct LiveHandles {
    pub connection: ConnectionTo<Agent>,
    pub acp_session_id: SessionId,
    pub history: Arc<Mutex<Vec<SessionNotification>>>,
    pub turns: Arc<Mutex<TurnTracker>>,
}

impl LiveSession {
    /// The handles of the session, cloned so a command can work with them outside the registry lock.
    pub fn handles(&self) -> LiveHandles {
        LiveHandles {
            connection: self.connection.clone(),
            acp_session_id: self.acp_session_id.clone(),
            history: self.history.clone(),
            turns: self.turns.clone(),
        }
    }

    /// Ends the connection; the agent process is killed when the connection is dropped.
    /// Returns a receiver that resolves once the connection task has fully finished.
    pub fn shutdown(&mut self) -> Option<oneshot::Receiver<()>> {
        if let Some(sender) = self.shutdown.take() {
            let _ = sender.send(());
        }
        self.finished.take()
    }

    /// Ends the connection like `shutdown` for an agent that is started again at once (`/clear`): the session's
    /// Chrome stays open, and the new agent's Playwright MCP connects to it on the session's port.
    pub fn restart(&mut self) -> Option<oneshot::Receiver<()>> {
        self.restarting.store(true, Ordering::Relaxed);
        self.shutdown()
    }
}

/// Live sessions keyed by Hunt session ID, plus the IDs currently being connected
/// so a double "Resume" cannot spawn two agents.
#[derive(Default)]
pub struct SessionRegistry {
    pub live: tokio::sync::Mutex<HashMap<Uuid, LiveSession>>,
    connecting: tokio::sync::Mutex<HashSet<Uuid>>,
    start_ended: tokio::sync::Notify,
}

impl SessionRegistry {
    /// Claims the start of the agent of `id`; while another start of it runs, waits for that one to end. Returns
    /// `false` when the agent is live, so there is nothing to start. A claim is given back with `end_start`.
    pub async fn claim_start(&self, id: Uuid) -> bool {
        loop {
            // Registered before the check, so an `end_start` between the check and the wait is not missed.
            let ended = self.start_ended.notified();
            {
                // The start inserts its live session before it ends its claim, so under this lock one of both is seen.
                let mut connecting = self.connecting.lock().await;
                if self.live.lock().await.contains_key(&id) {
                    return false;
                }
                if connecting.insert(id) {
                    return true;
                }
            }
            ended.await;
        }
    }

    /// Ends the start of `id`'s agent, successful or not, and wakes the starts waiting for it.
    pub async fn end_start(&self, id: Uuid) {
        self.connecting.lock().await.remove(&id);
        self.start_ended.notify_waiters();
    }

    /// Shuts every session down and waits (bounded) until their agent processes are gone.
    pub async fn shutdown_all(&self) {
        let mut receivers = Vec::new();
        for (_, mut session) in self.live.lock().await.drain() {
            if let Some(receiver) = session.shutdown() {
                receivers.push(receiver);
            }
        }
        for receiver in receivers {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(2), receiver).await;
        }
    }
}

/// Pending permission requests waiting for an answer from the UI.
#[derive(Default)]
pub struct PermissionRegistry(pub Mutex<HashMap<Uuid, PendingPermission>>);

pub struct PendingPermission {
    pub hunt_session_id: Uuid,
    pub answer: oneshot::Sender<String>,
}

/// How Hunt reaches the agent: a `claude-agent-acp` process on this machine, or a relay on the VM of the remote session
/// `sync_owner` (its own, or one of its sub chat's), reached by running `ssh` with `ssh_args` (see
/// `remote::ssh::Ssh::stream_args`). The files of that session's worktree sync while the agent is connected.
pub enum AgentTransport {
    Local,
    Remote { ssh_args: Vec<String>, sync_owner: Uuid },
}

impl AgentTransport {
    /// The remote session whose files sync while the agent is connected; `None` for a local agent.
    pub fn sync_owner(&self) -> Option<Uuid> {
        match self {
            AgentTransport::Local => None,
            AgentTransport::Remote { sync_owner, .. } => Some(*sync_owner),
        }
    }
}

/// How the agent session is brought up: fresh, or loaded from Claude Code's transcript.
pub enum SessionStart {
    New { cwd: PathBuf },
    Load { cwd: PathBuf, acp_session_id: String },
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateEvent {
    hunt_session_id: Uuid,
    notification: SessionNotification,
}

/// The notifications a load replayed, sent at once when the load completes (see `end_replay`).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReplayEvent {
    hunt_session_id: Uuid,
    notifications: Vec<SessionNotification>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PermissionEvent {
    hunt_session_id: Uuid,
    request_id: Uuid,
    request: RequestPermissionRequest,
}

/// The agent withdrew a permission request with `$/cancel_request`; a relay does so once another client answered it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PermissionWithdrawnEvent {
    hunt_session_id: Uuid,
    request_id: Uuid,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClosedEvent {
    hunt_session_id: Uuid,
    error: Option<String>,
}

/// The session an agent brought up: its ID, its config options and whether it steers (see `steering`).
struct Established {
    acp_session_id: SessionId,
    config_options: Vec<SessionConfigOption>,
    steers: bool,
}

/// What `connect` needs once the session is usable: the established session and the connection to talk to it.
type Ready = (Established, ConnectionTo<Agent>);

/// Delivers the ready result to `connect` exactly once. Both the session setup and the end of the connection
/// try to fire it; whichever comes first wins and later calls are ignored.
#[derive(Clone)]
struct ReadyHandoff(Arc<Mutex<Option<oneshot::Sender<Result<Ready, String>>>>>);

impl ReadyHandoff {
    fn new() -> (Self, oneshot::Receiver<Result<Ready, String>>) {
        let (sender, receiver) = oneshot::channel();
        (Self(Arc::new(Mutex::new(Some(sender)))), receiver)
    }

    /// Hands `result` to `connect`; a no-op once fired or when `connect` already gave up waiting.
    fn fire(&self, result: Result<Ready, String>) {
        if let Some(sender) = self.0.lock().unwrap().take() {
            let _ = sender.send(result);
        }
    }
}

/// Everything the background task of one agent process works with.
struct AgentTask {
    app: AppHandle,
    hunt_session_id: Uuid,
    /// The local worktree whose changes are attributed to this session; `None` for a remote session.
    worktree: Option<PathBuf>,
    /// The remote session whose sync the agent's tool calls and turns drive (`AgentTransport::sync_owner`).
    sync_owner: Option<Uuid>,
    history: Arc<Mutex<Vec<SessionNotification>>>,
    turns: Arc<Mutex<TurnTracker>>,
    start: SessionStart,
    system_prompt: String,
    /// The MCP servers the agent session gets: the browser wrapper for an agent on this Mac, none for a relay, which
    /// passes its own.
    mcp_servers: Vec<McpServer>,
    /// Whether a conversation the agent no longer has may be replaced by a new one; a relay never loses its session,
    /// so a remote session reports the error instead.
    may_start_over: bool,
    ready: ReadyHandoff,
    shutdown: oneshot::Receiver<()>,
    finished: oneshot::Sender<()>,
    /// Whether the agent ends to be started again at once (`LiveSession::restart`).
    restarting: Arc<AtomicBool>,
}

/// Records a notification in the session's history and forwards it to the UI.
pub fn publish_update(
    app: &AppHandle,
    hunt_session_id: Uuid,
    history: &Mutex<Vec<SessionNotification>>,
    notification: SessionNotification,
) {
    history.lock().unwrap().push(notification.clone());
    let _ = app.emit("acp:update", UpdateEvent { hunt_session_id, notification });
}

/// The replay of a loading conversation: the transcript its chunks take their times from and the notifications it sent
/// so far, which reach the UI only with `end_replay`.
struct Replay {
    transcript: Transcript,
    held: Vec<SessionNotification>,
}

/// Records `notification` in the session's history and forwards it to the UI, or holds it back while `replay` runs.
fn hold_or_publish(
    app: &AppHandle,
    hunt_session_id: Uuid,
    history: &Mutex<Vec<SessionNotification>>,
    replay: &Mutex<Option<Replay>>,
    notification: SessionNotification,
) {
    let mut guard = replay.lock().unwrap();
    if let Some(replay) = guard.as_mut() {
        history.lock().unwrap().push(notification.clone());
        replay.held.push(notification);
        return;
    }
    drop(guard);
    publish_update(app, hunt_session_id, history, notification);
}

/// Where the notifications of one agent connection go: the session's attribution and sync, its turn tracking and its
/// history and UI.
#[derive(Clone)]
struct NotificationSink {
    app: AppHandle,
    hunt_session_id: Uuid,
    worktree: Option<PathBuf>,
    sync_owner: Option<Uuid>,
    history: Arc<Mutex<Vec<SessionNotification>>>,
    turns: Arc<Mutex<TurnTracker>>,
    replay: Arc<Mutex<Option<Replay>>>,
    subagents: Arc<Mutex<SubagentTree>>,
}

impl NotificationSink {
    /// Takes one notification. A subagent's edits count for the session like the main agent's, but its output runs no
    /// turn of the session: a background subagent works while the main agent is idle.
    fn receive(&self, mut notification: SessionNotification) {
        let (app, hunt_session_id, history) = (&self.app, self.hunt_session_id, &self.history);
        graph::hide_replayed_refresh(&mut notification);
        let is_replaying = match self.replay.lock().unwrap().as_ref() {
            Some(replay) => {
                message_time::stamp_replayed(&mut notification, &replay.transcript);
                true
            }
            None => false,
        };
        if let Some(worktree) = &self.worktree {
            attribution::observe(app, hunt_session_id, worktree, &notification);
        }
        if let Some(owner) = self.sync_owner {
            crate::session::sync::observe(app, owner, hunt_session_id, &notification);
        }
        let is_subagent = self.subagents.lock().unwrap().is_child(&notification.session_id);
        let own_turn = if is_replaying || is_subagent { None } else { self.turns.lock().unwrap().observe(&notification.update) };
        let acp_session_id = notification.session_id.clone();
        if own_turn == Some(OwnTurn::Started) {
            turn::report_turn(app, hunt_session_id, history, &acp_session_id, true);
        }
        hold_or_publish(app, hunt_session_id, history, &self.replay, notification);
        if own_turn == Some(OwnTurn::Ended) {
            turn::report_turn(app, hunt_session_id, history, &acp_session_id, false);
        }
    }
}

/// Ends the replay of a load and sends what it held back in one event, before any update that follows: a chat that
/// applies thousands of replayed updates one event at a time renders for many seconds.
fn end_replay(app: &AppHandle, hunt_session_id: Uuid, replay: &Mutex<Option<Replay>>) {
    let mut guard = replay.lock().unwrap();
    if let Some(ended) = guard.take() {
        let _ = app.emit("acp:replay", ReplayEvent { hunt_session_id, notifications: ended.held });
    }
}

/// Spawns the agent (or the SSH stream to its relay), initializes the protocol and creates or loads the session.
/// Resolves once the session is usable; the connection keeps running in the background.
pub async fn connect(
    app: AppHandle,
    hunt_session_id: Uuid,
    start: SessionStart,
    context_prompt: Option<String>,
    transport: AgentTransport,
) -> Result<LiveSession, String> {
    let is_local = matches!(transport, AgentTransport::Local);
    let sync_owner = transport.sync_owner();
    let control_socket = control::socket_path(&crate::session::store::control_dir(&app)?);
    let mcp_servers = if is_local { vec![browser_mcp_server(&app, hunt_session_id, &control_socket)?] } else { Vec::new() };
    let agent = match transport {
        AgentTransport::Local => {
            let script = bundled_script_path(&app, ACP_SCRIPT)?;
            let mut config = AcpAgentConfig::new("node")
                .arg(script.to_string_lossy())
                .env(crate::terminal::tmux::SESSION_ENV, hunt_session_id.to_string())
                .env(control::SOCKET_ENV, control_socket.to_string_lossy())
                .env(CLAUDE_IN_CHROME_ENV, "1");
            if let Some(token) = accounts::active_token(&app).await? {
                config = config.env(accounts::TOKEN_ENV, token);
            }
            AcpAgent::new(config)
        }
        AgentTransport::Remote { ssh_args, .. } => AcpAgent::new(AcpAgentConfig::new("ssh").args(ssh_args)),
    };

    let (ready, ready_receiver) = ReadyHandoff::new();
    let (shutdown_sender, shutdown_receiver) = oneshot::channel::<()>();
    let (finished_sender, finished_receiver) = oneshot::channel::<()>();

    let worktree = match &start {
        SessionStart::New { cwd } | SessionStart::Load { cwd, .. } => is_local.then(|| cwd.clone()),
    };
    let history: Arc<Mutex<Vec<SessionNotification>>> = Arc::default();
    let turns: Arc<Mutex<TurnTracker>> = Arc::default();
    let restarting: Arc<AtomicBool> = Arc::default();
    let system_prompt = system_prompt_append(&app, hunt_session_id, context_prompt, worktree.as_deref());
    let task = AgentTask {
        app: app.clone(),
        hunt_session_id,
        worktree,
        sync_owner,
        history: history.clone(),
        turns: turns.clone(),
        start,
        system_prompt,
        mcp_servers,
        may_start_over: is_local,
        ready,
        shutdown: shutdown_receiver,
        finished: finished_sender,
        restarting: restarting.clone(),
    };
    tauri::async_runtime::spawn(run_agent_task(agent, task));

    let (Established { acp_session_id, config_options, steers }, connection) = ready_receiver
        .await
        .map_err(|_| "agent task ended before the session was ready".to_string())??;

    // The session response carries the model/effort/mode options; the UI consumes them like a live update.
    let options_update = SessionUpdate::ConfigOptionUpdate(ConfigOptionUpdate::new(config_options));
    publish_update(&app, hunt_session_id, &history, SessionNotification::new(acp_session_id.clone(), options_update));
    if steers {
        publish_update(&app, hunt_session_id, &history, steering::supported_update(&acp_session_id));
    }

    Ok(LiveSession { connection, acp_session_id, history, turns, shutdown: Some(shutdown_sender), finished: Some(finished_receiver), restarting })
}

/// Runs the agent process until it exits or the session is shut down: forwards its notifications and permission
/// requests, hands the established session to `connect`, and announces the end to the registries and the UI.
async fn run_agent_task(agent: AcpAgent, task: AgentTask) {
    let AgentTask {
        app,
        hunt_session_id,
        worktree,
        sync_owner,
        history,
        turns,
        start,
        system_prompt,
        mcp_servers,
        may_start_over,
        ready,
        shutdown,
        finished,
        restarting,
    } = task;
    let notify_app = app.clone();
    let permission_app = app.clone();
    let session_ready = ready.clone();
    // The replay of a load; `None` once the session is live.
    let replay: Arc<Mutex<Option<Replay>>> = Arc::new(Mutex::new(match &start {
        SessionStart::Load { acp_session_id, .. } => Some(Replay {
            transcript: claude_dir().map(|dir| Transcript::read(&dir, acp_session_id)).unwrap_or_default(),
            held: Vec::new(),
        }),
        SessionStart::New { .. } => None,
    }));
    let sink = NotificationSink {
        app: notify_app,
        hunt_session_id,
        worktree,
        sync_owner,
        history,
        turns,
        replay: replay.clone(),
        subagents: Arc::default(),
    };
    let untyped_sink = sink.clone();
    let session_app = app.clone();

    // The untyped handler runs first: it takes the notifications the typed `SessionNotification` cannot parse (see
    // `subagents`) and passes every other one on.
    let result = Client
        .builder()
        .name("hunt")
        .on_receive_notification(
            async move |message: UntypedMessage, connection: ConnectionTo<Agent>| {
                let translated = untyped_sink.subagents.lock().unwrap().translate(&message.method, &message.params, claude_dir().ok().as_deref());
                match translated {
                    Some(notification) => {
                        untyped_sink.receive(notification);
                        Ok(Handled::Yes)
                    }
                    None => Ok(Handled::No { message: (message, connection), retry: false }),
                }
            },
            on_receive_notification!(),
        )
        .on_receive_notification(
            async move |notification: SessionNotification, _connection| {
                sink.receive(notification);
                Ok(())
            },
            on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: RequestPermissionRequest, responder, connection: ConnectionTo<Agent>| {
                // Handlers run on the dispatch loop; waiting for the UI here would stall every other message.
                let app = permission_app.clone();
                let cancellation = responder.cancellation();
                connection.spawn(async move {
                    match ask_permission(&app, hunt_session_id, request, cancellation).await {
                        Some(outcome) => responder.respond(RequestPermissionResponse::new(outcome)),
                        None => responder.respond_with_error(Error::request_cancelled()),
                    }
                })
            },
            on_receive_request!(),
        )
        .connect_with(agent, |connection: ConnectionTo<Agent>| async move {
            let replay_end = || end_replay(&session_app, hunt_session_id, &replay);
            run_session(connection, start, system_prompt, mcp_servers, may_start_over, session_ready, replay_end, shutdown).await
        })
        .await;

    let error = result.err().map(|error| error.to_string());
    ready.fire(Err(match &error {
        Some(error) => format!("failed to start the agent session: {error}"),
        None => "agent exited before the session was ready".into(),
    }));
    forget_live_session(&app, hunt_session_id, restarting.load(Ordering::Relaxed)).await;
    let _ = app.emit("acp:closed", ClosedEvent { hunt_session_id, error });
    let _ = finished.send(());
}

/// Establishes the session on an open connection, ends the replay of a load (`end_replay`), hands the session over
/// through `ready` and then keeps the connection alive until `shutdown` fires or the agent closes its side.
async fn run_session(
    connection: ConnectionTo<Agent>,
    start: SessionStart,
    system_prompt: String,
    mcp_servers: Vec<McpServer>,
    may_start_over: bool,
    ready: ReadyHandoff,
    end_replay: impl FnOnce(),
    shutdown: oneshot::Receiver<()>,
) -> Result<(), Error> {
    // A failed setup is not fired here: it surfaces as the connection's result, which fires the handoff with it.
    let established = establish(&connection, start, &system_prompt, mcp_servers, may_start_over).await?;
    end_replay();
    ready.fire(Ok((established, connection.clone())));

    tokio::select! {
        _ = shutdown => {}
        _ = connection.incoming_closed() => {}
    }
    Ok(())
}

/// Removes a session whose agent process ended from the registries so it can be reopened. With `restarting`, the
/// session's Chrome stays open for the agent that is started next.
async fn forget_live_session(app: &AppHandle, hunt_session_id: Uuid, restarting: bool) {
    app.state::<SessionRegistry>().live.lock().await.remove(&hunt_session_id);
    app.state::<SessionRegistry>().end_start(hunt_session_id).await;
    crate::graph::unwatch(&app.state::<crate::graph::WatcherRegistry>(), hunt_session_id);
    crate::session::worktree_watch::unwatch(&app.state::<crate::session::worktree_watch::WorktreeWatchers>(), hunt_session_id);
    attribution::forget_session(app, hunt_session_id);
    crate::session::sync::detach(app, hunt_session_id);
    crate::session::commands::browser::close_desktop(app, hunt_session_id);
    if !restarting {
        crate::session::commands::browser::close_browser(app, hunt_session_id);
    }
    crate::session::related::agent_stopped(app, hunt_session_id);
    app.state::<PermissionRegistry>()
        .0
        .lock()
        .unwrap()
        .retain(|_, pending| pending.hunt_session_id != hunt_session_id);
}

/// Initializes the protocol and creates or loads the session with the MCP servers `mcp_servers`; returns its ID, its
/// config options and whether the agent steers. `system_prompt` is appended to the agent's own system prompt (see `system_prompt_append`).
/// With `may_start_over`, a conversation the agent no longer has (its transcript was cleaned up or never written) is
/// replaced by a new one, so the session stays usable; the caller stores the new ID.
async fn establish(
    connection: &ConnectionTo<Agent>,
    start: SessionStart,
    system_prompt: &str,
    mcp_servers: Vec<McpServer>,
    may_start_over: bool,
) -> Result<Established, Error> {
    let mut capability_meta = Meta::new();
    capability_meta.insert("terminal_output".into(), serde_json::Value::Bool(true));
    let capabilities = ClientCapabilities::new().meta(capability_meta).subagents(SubagentCapabilities::new());
    let initialized = connection
        .send_request(InitializeRequest::new(ProtocolVersion::V1).client_capabilities(capabilities))
        .block_task()
        .await?;
    let steers = steering::is_supported(initialized.meta.as_ref());

    let (acp_session_id, config_options) = match start {
        SessionStart::New { cwd } => new_session(connection, cwd, system_prompt, mcp_servers).await,
        SessionStart::Load { cwd, acp_session_id } => {
            let session_id = SessionId::new(acp_session_id);
            let request = LoadSessionRequest::new(session_id.clone(), cwd.clone())
                .mcp_servers(mcp_servers.clone())
                .meta(build_session_meta(system_prompt));
            match connection.send_request(request).block_task().await {
                Ok(response) => Ok((session_id, response.config_options.unwrap_or_default())),
                Err(error) if may_start_over && error.code == ErrorCode::ResourceNotFound => {
                    eprintln!("the agent no longer has the conversation {session_id}, starting a new one: {error}");
                    new_session(connection, cwd, system_prompt, mcp_servers).await
                }
                Err(error) => Err(error),
            }
        }
    }?;
    Ok(Established { acp_session_id, config_options, steers })
}

/// Creates a new session in `cwd` with the MCP servers `mcp_servers` on the initialized connection; returns its ID and
/// config options.
async fn new_session(
    connection: &ConnectionTo<Agent>,
    cwd: PathBuf,
    system_prompt: &str,
    mcp_servers: Vec<McpServer>,
) -> Result<(SessionId, Vec<SessionConfigOption>), Error> {
    let response = connection
        .send_request(NewSessionRequest::new(cwd).mcp_servers(mcp_servers).meta(build_session_meta(system_prompt)))
        .block_task()
        .await?;
    Ok((response.session_id, response.config_options.unwrap_or_default()))
}

/// Asks the agent to end a reply that changed files with the `<!-- hunt:changes -->` marker listing the most important
/// places, which the chat shows below the reply.
const CHANGE_REFERENCES_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/change-references.system-prompt.md"));

/// Asks the agent to put the file place of a code block that shows a file's lines on its opening fence, which the chat
/// shows as a header above the code, and to link the files and declarations it names to their places.
const CODE_LOCATIONS_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/code-locations.system-prompt.md"));

/// Asks the agent to end a reply that waits for the user's answer with the `<!-- hunt:question -->` marker; shared
/// with the gateway's poller, so a remote session marks its questions the same way.
const QUESTION_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../libs/domain/prompts/question.system-prompt.md"));

/// Points the agent at `.hunt/sessions.md`, the file on the sessions that share its worktree (`session::related`), with
/// its own Hunt session id filled in; shared with the gateway's poller.
const SESSIONS_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../libs/domain/prompts/sessions.system-prompt.md"));

/// Tells an agent on this Mac how to run long-running processes in the worktree's tmux (`crate::terminal::tmux`), with
/// the quoted path of its `.hunt/tmux` filled in.
const TERMINALS_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/terminals.system-prompt.md"));

/// Tells an agent on this Mac to use the Playwright tools of its session's Chrome (`crate::agent::browser`) for the app
/// it works on.
const BROWSER_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/browser.system-prompt.md"));

/// Tells an agent on this Mac how to show the user something in Hunt through `hunt-client` (`crate::platform::control`),
/// with the quoted path of its `.hunt/hunt-client` filled in.
const CLIENT_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/client.system-prompt.md"));

/// Tells a sub chat of a remote session, whose agent runs on this Mac, how to run a command on the session's VM
/// (`crate::remote::vm_command`), with the quoted path of its `.hunt/vm` filled in.
const VM_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/vm.system-prompt.md"));

/// Tells an agent on this Mac whose session works in a worktree Hunt created to keep all work in it, with the branch
/// filled in.
const WORKTREE_WORKSPACE_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/workspace-worktree.system-prompt.md"));

/// Tells an agent on this Mac whose session works in the repository's own checkout to keep all work in it.
const CHECKOUT_WORKSPACE_PROMPT: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../prompts/session/workspace-checkout.system-prompt.md"));

/// Everything Hunt appends to the system prompt of the agent of the Hunt session `hunt_session_id`: the user's
/// response-style prompt from the settings (if not cleared), the guardrail offer (with the criteria of the repository's
/// guardrail skill when `local_worktree` is known, see `crate::agent::guardrail_skill`), the change references, the code
/// block places, the question marker, the sessions file, for an agent on this Mac in the worktree `local_worktree` the
/// terminals, the browser, `hunt-client`, the VM's command when the worktree has a `.hunt/vm` (a sub chat of a remote
/// session) and the workspace the user chose for the session, and the optional selection context, each section separated from the next by a blank line.
pub fn system_prompt_append(app: &AppHandle, hunt_session_id: Uuid, context_prompt: Option<String>, local_worktree: Option<&Path>) -> String {
    let style = crate::platform::preferences::system_prompt(app);
    let mut append = String::new();
    if !style.is_empty() {
        append.push_str(&style);
        append.push_str("\n\n");
    }
    append.push_str(&crate::agent::guardrail_skill::offer_prompt(local_worktree));
    append.push('\n');
    append.push_str(CHANGE_REFERENCES_PROMPT);
    append.push('\n');
    append.push_str(CODE_LOCATIONS_PROMPT);
    append.push('\n');
    append.push_str(QUESTION_PROMPT);
    append.push('\n');
    append.push_str(&crate::graph::fill_prompt(SESSIONS_PROMPT, &[("huntSessionId", &hunt_session_id.to_string())]));
    if let Some(worktree) = local_worktree {
        append.push('\n');
        let tmux = crate::platform::shell::shell_quote(&crate::terminal::tmux::wrapper_path(worktree).to_string_lossy());
        append.push_str(&crate::graph::fill_prompt(TERMINALS_PROMPT, &[("tmux", &tmux)]));
        append.push('\n');
        append.push_str(BROWSER_PROMPT);
        append.push('\n');
        let client = crate::platform::shell::shell_quote(&control::client_wrapper_path(worktree).to_string_lossy());
        append.push_str(&crate::graph::fill_prompt(CLIENT_PROMPT, &[("huntClient", &client)]));
        let vm = crate::remote::vm_command::wrapper_path(worktree);
        if vm.is_file() {
            append.push('\n');
            append.push_str(&crate::graph::fill_prompt(VM_PROMPT, &[("vm", &crate::platform::shell::shell_quote(&vm.to_string_lossy()))]));
        }
        if let Some(workspace) = workspace_prompt(app, hunt_session_id) {
            append.push('\n');
            append.push_str(&workspace);
        }
    }
    append.push_str(context_prompt.as_deref().unwrap_or_default());
    append
}

/// The system prompt part that names the workspace the user chose for the Hunt session `hunt_session_id`, which its sub
/// chats share; `None` when the session's record cannot be read.
fn workspace_prompt(app: &AppHandle, hunt_session_id: Uuid) -> Option<String> {
    let record = match crate::session::store::find_session(app, hunt_session_id) {
        Ok(record) => record,
        Err(error) => {
            eprintln!("reading session {hunt_session_id} for its workspace prompt failed: {error}");
            return None;
        }
    };
    Some(match record.workspace {
        Workspace::Worktree => crate::graph::fill_prompt(WORKTREE_WORKSPACE_PROMPT, &[("branch", &record.branch)]),
        Workspace::Checkout => CHECKOUT_WORKSPACE_PROMPT.to_string(),
    })
}

/// The `session/new` and `session/load` meta the adapter reads the system prompt addition from, plus the raw SDK
/// messages that carry the usage of a subagent (`subagents::raw_sdk_messages`) and adaptive thinking with the API's
/// summaries of it, which the SDK otherwise asks to be omitted, so that the chat's thoughts are not empty (as the
/// relay's `THINKING` in apps/session/src/relay/relay.service.ts).
fn build_session_meta(system_prompt: &str) -> Meta {
    let mut meta = Meta::new();
    meta.insert("systemPrompt".into(), serde_json::json!({ "append": system_prompt }));
    meta.insert(
        "claudeCode".into(),
        serde_json::json!({
            "emitRawSDKMessages": subagents::raw_sdk_messages(),
            "options": { "thinking": { "type": "adaptive", "display": "summarized" } },
        }),
    );
    meta
}

/// The Playwright MCP server of the local agent of `hunt_session_id`: the wrapper `BROWSER_MCP_SCRIPT` run by the `node`
/// on the PATH, given the session's CDP port (reserved here) and the control socket `control_socket` through which it
/// opens the session's Chrome before the first browser tool.
fn browser_mcp_server(app: &AppHandle, hunt_session_id: Uuid, control_socket: &Path) -> Result<McpServer, String> {
    let node = find_on_path("node").ok_or("failed to start the agent: node is not on the PATH")?;
    let script = bundled_script_path(app, BROWSER_MCP_SCRIPT)?;
    let port = app.state::<BrowserRegistry>().reserve_port(hunt_session_id)?;
    let server = McpServerStdio::new(BROWSER_MCP_NAME, node)
        .args(vec![script.to_string_lossy().into_owned(), "--port".into(), port.to_string()])
        .env(vec![
            EnvVariable::new(control::SOCKET_ENV, control_socket.to_string_lossy()),
            EnvVariable::new(crate::terminal::tmux::SESSION_ENV, hunt_session_id.to_string()),
        ]);
    Ok(McpServer::Stdio(server))
}

/// Forwards the permission request to the UI and waits for `answer_permission`.
/// A dropped sender (cancel, closed session) resolves to `Cancelled`. When the agent withdraws the request first, the
/// UI drops it (`acp:permission-withdrawn`) and `None` is returned.
async fn ask_permission(
    app: &AppHandle,
    hunt_session_id: Uuid,
    request: RequestPermissionRequest,
    cancellation: RequestCancellation,
) -> Option<RequestPermissionOutcome> {
    let (answer, answer_receiver) = oneshot::channel::<String>();
    let request_id = Uuid::new_v4();
    app.state::<PermissionRegistry>()
        .0
        .lock()
        .unwrap()
        .insert(request_id, PendingPermission { hunt_session_id, answer });

    let emitted = app.emit("acp:permission", PermissionEvent { hunt_session_id, request_id, request });
    if emitted.is_err() {
        app.state::<PermissionRegistry>().0.lock().unwrap().remove(&request_id);
        return Some(RequestPermissionOutcome::Cancelled);
    }

    tokio::select! {
        answer = answer_receiver => Some(match answer {
            Ok(option_id) => RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(option_id)),
            Err(_) => RequestPermissionOutcome::Cancelled,
        }),
        () = cancellation.cancelled() => {
            app.state::<PermissionRegistry>().0.lock().unwrap().remove(&request_id);
            let _ = app.emit("acp:permission-withdrawn", PermissionWithdrawnEvent { hunt_session_id, request_id });
            None
        }
    }
}

/// Resolves a file shipped with the app by its path relative to the workspace root (`tauri.conf.json` bundles it under
/// the same path): the workspace's copy in development, the bundled resource copy in a release build.
pub fn bundled_script_path(app: &AppHandle, script: &str) -> Result<PathBuf, String> {
    let development_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..").join(script);
    if cfg!(debug_assertions) && development_path.exists() {
        return Ok(development_path);
    }

    let resource_path = app
        .path()
        .resolve(script, tauri::path::BaseDirectory::Resource)
        .map_err(|error| format!("failed to resolve the {script} resource: {error}"))?;
    if resource_path.exists() {
        return Ok(resource_path);
    }

    Err(format!("{script} is not installed at {}", resource_path.display()))
}
