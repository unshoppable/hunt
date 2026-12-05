//! The commands of a session's chat: sending a prompt with its images (and, in a sub chat about a file, the file's
//! current text) as a turn or into the running one, the conversation so far, cancelling a turn, the agent's permission mode and config options, the
//! answers to its permission requests, the screenshots, image files and other files a prompt attaches, the guardrails in the agent's
//! context, and declining a guardrail the agent suggested.

use std::path::{Path, PathBuf};

use agent_client_protocol::schema::v1::{
    CancelNotification, ConfigOptionUpdate, ContentBlock, ContentChunk, EmbeddedResource, EmbeddedResourceResource, ImageContent, Meta,
    MessageId, PromptRequest, SessionConfigId, SessionConfigOption, SessionId, SessionNotification, SessionUpdate,
    SetSessionConfigOptionRequest, TextContent, TextResourceContents,
};
use agent_client_protocol::{Agent, ConnectionTo};
use base64::Engine;
use tauri::{AppHandle, State};
use uuid::Uuid;

use super::{drop_pending_permissions, live_session, note_remote_activity, set_mode, worktree_file, worktree_session};
use crate::agent::acp::steering::{self, SteerOutcome};
use crate::agent::acp::{message_time, publish_update, remote_control, token_usage, turn, LiveHandles, PermissionRegistry, SessionRegistry};
use crate::agent::claude_config::claude_dir;
use crate::agent::{context_parts, declined_guardrails, loaded_context};
use crate::platform::screenshots::{self, Screenshot};
use crate::remote::sync::Direction;
use crate::remote::transcript::local_project;
use crate::session::attachments;
use crate::session::attribution;
use crate::session::link;
use crate::session::store::{self, SessionRecord};
use crate::session::summary;
use crate::session::sync;

/// Sends one user turn (the text plus the image files in `images`, see `prompt_content`) and resolves with the stop
/// reason once the agent finished. The finished turn is handed to the background summarizer, which refreshes the session's summary and title.
/// `message_id` is the id the chat shows the prompt under (see `run_turn`).
#[tauri::command]
pub async fn send_prompt(
    app: AppHandle,
    registry: State<'_, SessionRegistry>,
    id: Uuid,
    text: String,
    images: Vec<String>,
    message_id: String,
) -> Result<String, String> {
    let blocks = prompt_content(&app, id, &text, &images).await?;
    run_turn(&app, &registry, id, blocks, None, Some(message_id)).await
}

/// Sends a prompt like `send_prompt`, but into the turn the agent runs, which takes it in between its tool calls. Only a
/// prompt the turn took in (`Injected`) is recorded as the user's message; otherwise the caller sends it as a turn.
#[tauri::command]
pub async fn steer_prompt(
    app: AppHandle,
    registry: State<'_, SessionRegistry>,
    id: Uuid,
    text: String,
    images: Vec<String>,
    message_id: String,
) -> Result<SteerOutcome, String> {
    let blocks = prompt_content(&app, id, &text, &images).await?;
    let LiveHandles { connection, acp_session_id, history, .. } = live_session(&registry, id).await?;
    let outcome = steering::steer(&connection, &acp_session_id, blocks.clone()).await?;
    if outcome == SteerOutcome::Injected {
        note_remote_activity(&app, id, chrono::Utc::now());
        publish_prompt(&app, id, &history, &acp_session_id, &blocks, None, Some(message_id));
    }
    Ok(outcome)
}

/// The content blocks of a prompt to the agent of `id`. A sub chat about writing a file (a selection with a task) gets
/// the file's current content ahead of the text, so the agent always sees the version on disk; a remote session's local
/// edits and the attached files the text names reach its VM first.
async fn prompt_content(app: &AppHandle, id: Uuid, text: &str, images: &[String]) -> Result<Vec<ContentBlock>, String> {
    let mut blocks = prompt_blocks(text, images)?;
    if blocks.is_empty() {
        return Err("the prompt is empty".into());
    }
    let record = store::find_session(app, id)?;
    if let Some(selection) = record.selection.as_ref().filter(|selection| selection.task.is_some() && !selection.is_folder) {
        if let Ok(target) = worktree_file(&record, &selection.path) {
            // The agent on a VM knows the file by its path there; the local copy holds the same content once synced.
            let shown_as = match &record.remote {
                Some(host) => host.worktree_path.join(&selection.path),
                None => target.clone(),
            };
            if let Some(block) = file_context_block(&target, &shown_as) {
                blocks.insert(0, block);
            }
        }
    }
    // The agent on a VM sees the files saved here before it reads the prompt.
    sync::flush(app, id).await;
    if record.remote.is_some() {
        let named = attachments::named_in(&record.worktree_path, text);
        if !named.is_empty() {
            sync::copy_files(app, id, Direction::Push, &named).await?;
        }
    }
    Ok(blocks)
}

/// The current text of the file at `target` as an embedded resource block, which the agent receives as a context
/// block tagged with the URI of `shown_as` (the path the agent knows the file by); none when there is no readable file
/// there (yet).
fn file_context_block(target: &Path, shown_as: &Path) -> Option<ContentBlock> {
    let text = std::fs::read_to_string(target).ok()?;
    let uri = format!("file://{}", shown_as.display());
    Some(ContentBlock::Resource(EmbeddedResource::new(EmbeddedResourceResource::TextResourceContents(TextResourceContents::new(text, uri)))))
}

/// Records `blocks` as a user turn, sends them and resolves with the stop reason once the agent finished.
/// `hidden_meta` marks the recorded chunks and the request as a hidden turn; a visible turn is summarized afterwards.
/// `message_id` is the id the UI shows the prompt under, which the time of the prompt is announced for once the turn
/// ended (`acp::message_time::resolve`).
async fn run_turn(
    app: &AppHandle,
    registry: &SessionRegistry,
    id: Uuid,
    blocks: Vec<ContentBlock>,
    hidden_meta: Option<Meta>,
    message_id: Option<String>,
) -> Result<String, String> {
    let LiveHandles { connection, acp_session_id, history, turns } = live_session(registry, id).await?;
    note_remote_activity(app, id, chrono::Utc::now());

    // The turn's state goes into the history and to every window from here: a window that did not send the prompt shows
    // the running turn as well.
    let turn_start = history.lock().unwrap().len();
    publish_prompt(app, id, &history, &acp_session_id, &blocks, hidden_meta.clone(), message_id);
    turns.lock().unwrap().prompt_started();
    turn::report_turn(app, id, &history, &acp_session_id, true);

    // The adapter refuses `/remote-control` while Claude works; the turn waits until the adapter takes the prompt.
    let response = loop {
        let request = PromptRequest::new(acp_session_id.clone(), blocks.clone()).meta(hidden_meta.clone());
        match connection.send_request(request).block_task().await {
            Err(error) if remote_control::is_refused_for_now(&error) => tokio::time::sleep(remote_control::RETRY_INTERVAL).await,
            response => break response,
        }
    };
    turns.lock().unwrap().prompt_ended();
    turn::report_turn(app, id, &history, &acp_session_id, false);
    message_time::resolve(app.clone(), id, acp_session_id.to_string(), history.clone(), turn_start);
    let response = response.map_err(|error| format!("failed to send the prompt: {error}"))?;

    note_remote_activity(app, id, chrono::Utc::now());
    let tokens = token_usage::turn_tokens(response.meta.as_ref());
    if tokens > 0 {
        if let Err(error) = store::add_tokens_used(app, id, tokens) {
            eprintln!("recording the tokens of session {id} failed: {error}");
        }
    }
    if hidden_meta.is_none() {
        // The summary follows the main agent; a subagent's work reaches it through the main agent's own replies.
        let turn = history.lock().unwrap()[turn_start..].iter().filter(|notification| notification.session_id == acp_session_id).cloned().collect();
        summary::schedule(app.clone(), id, turn);
    }

    Ok(format!("{:?}", response.stop_reason))
}

/// Records `blocks` as the user's message `message_id` in the history and sends them to every window: the agent never
/// echoes a prompt back, and a window that did not send it shows it as well. `hidden_meta` marks a hidden turn's chunks.
fn publish_prompt(
    app: &AppHandle,
    id: Uuid,
    history: &std::sync::Mutex<Vec<SessionNotification>>,
    acp_session_id: &SessionId,
    blocks: &[ContentBlock],
    hidden_meta: Option<Meta>,
    message_id: Option<String>,
) {
    for block in blocks {
        let mut chunk = ContentChunk::new(block.clone()).meta(hidden_meta.clone());
        chunk.message_id = message_id.clone().map(MessageId::new);
        publish_update(app, id, history, SessionNotification::new(acp_session_id.clone(), SessionUpdate::UserMessageChunk(chunk)));
    }
}

/// The content blocks of one prompt: the text (left out when blank) followed by one image block per file.
fn prompt_blocks(text: &str, images: &[String]) -> Result<Vec<ContentBlock>, String> {
    let mut blocks = Vec::with_capacity(images.len() + 1);
    if !text.trim().is_empty() {
        blocks.push(ContentBlock::Text(TextContent::new(text.to_string())));
    }
    for path in images {
        let mime_type = screenshots::image_mime_type(path).ok_or_else(|| format!("{path} is not an image"))?;
        let bytes = std::fs::read(path).map_err(|error| format!("failed to read {path}: {error}"))?;
        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        blocks.push(ContentBlock::Image(ImageContent::new(data, mime_type).uri(format!("file://{path}"))));
    }
    Ok(blocks)
}

/// Every image in the macOS screenshot folder, newest first, for the prompt's screenshot picker.
#[tauri::command]
pub async fn list_screenshots() -> Result<Vec<Screenshot>, String> {
    screenshots::list_screenshots().await
}

/// The image files among `paths`, e.g. files dropped into the chat, as attachments; other files are left out.
#[tauri::command]
pub fn image_files(paths: Vec<String>) -> Vec<Screenshot> {
    screenshots::image_files(&paths)
}

/// The files and folders among `paths` (e.g. dropped into the start view), in the given order; paths that do not
/// exist are left out.
#[tauri::command]
pub fn attachable_paths(paths: Vec<String>) -> Vec<String> {
    paths.into_iter().filter(|path| Path::new(path).exists()).collect()
}

/// The absolute paths the agent of session `id` reads the dropped files and folders among `paths` by. A local session
/// reads them where they are, so the prompt names the path that was dropped; a remote session's VM does not see this
/// Mac's disk, so they are copied into the worktree (`attachments::attach`) and named by their path on the VM.
#[tauri::command]
pub fn attach_files(app: AppHandle, id: Uuid, paths: Vec<String>) -> Result<Vec<String>, String> {
    let record = worktree_session(&app, id)?;
    let Some(host) = &record.remote else {
        return Ok(paths.into_iter().filter(|path| Path::new(path).exists()).collect());
    };
    let attached = attachments::attach(&record.worktree_path, &paths)?;
    Ok(attached.iter().map(|path| host.worktree_path.join(path).display().to_string()).collect())
}

/// Every notification of a running session so far, for rebuilding its chat in the UI.
#[tauri::command]
pub async fn session_history(registry: State<'_, SessionRegistry>, id: Uuid) -> Result<Vec<SessionNotification>, String> {
    let history = live_session(&registry, id).await?.history;
    let history = history.lock().unwrap().clone();
    Ok(history)
}

/// The guardrails the agent of session `id` holds in its context window (`loaded_context`), read from the copy of its
/// transcript on this Mac; none before its first turn.
#[tauri::command]
pub async fn loaded_context(app: AppHandle, id: Uuid) -> Result<Vec<loaded_context::ContextFile>, String> {
    let record = worktree_session(&app, id)?;
    let Some(transcript) = local_transcript(&record)? else { return Ok(Vec::new()) };
    tauri::async_runtime::spawn_blocking(move || loaded_context::read(&transcript, &record.worktree_path))
        .await
        .map_err(|error| format!("failed to read the loaded context: {error}"))?
}

/// The text of the context window of session `id`'s agent as parts (`context_parts`), read like `loaded_context`.
#[tauri::command]
pub async fn context_parts(app: AppHandle, id: Uuid) -> Result<Vec<context_parts::ContextPart>, String> {
    let record = worktree_session(&app, id)?;
    let Some(transcript) = local_transcript(&record)? else { return Ok(Vec::new()) };
    tauri::async_runtime::spawn_blocking(move || context_parts::read(&transcript))
        .await
        .map_err(|error| format!("failed to read the context: {error}"))?
}

/// The copy on this Mac of the transcript of `record`'s agent; `None` before the agent started.
fn local_transcript(record: &SessionRecord) -> Result<Option<PathBuf>, String> {
    let Some(acp_session_id) = &record.acp_session_id else { return Ok(None) };
    Ok(Some(local_project(&record.worktree_path, &claude_dir()?).join(format!("{acp_session_id}.jsonl"))))
}

/// Cancels the turn the agent runs. A turn Claude Code runs on its own ends in the chat at once, since its end is known
/// only from its result, which a cancel may cut off.
#[tauri::command]
pub async fn cancel_prompt(
    app: AppHandle,
    registry: State<'_, SessionRegistry>,
    permissions: State<'_, PermissionRegistry>,
    id: Uuid,
) -> Result<(), String> {
    drop_pending_permissions(&permissions, id);

    let LiveHandles { connection, acp_session_id, history, turns } = live_session(&registry, id).await?;
    connection
        .send_notification(CancelNotification::new(acp_session_id.clone()))
        .map_err(|error| format!("failed to cancel the prompt: {error}"))?;
    if turns.lock().unwrap().stop_own_turn() {
        turn::report_turn(&app, id, &history, &acp_session_id, false);
    }
    Ok(())
}

#[tauri::command]
pub async fn set_session_mode(registry: State<'_, SessionRegistry>, id: Uuid, mode_id: String) -> Result<(), String> {
    set_mode(&registry, id, mode_id).await
}

/// Changes one session config option (model, effort, …). The agent answers with the full option
/// list, which is published as a `config_option_update` so the UI has a single code path.
#[tauri::command]
pub async fn set_session_config_option(
    app: AppHandle,
    registry: State<'_, SessionRegistry>,
    id: Uuid,
    config_id: String,
    value: String,
) -> Result<(), String> {
    let LiveHandles { connection, acp_session_id, history, .. } = live_session(&registry, id).await?;

    let options = set_config_option(&connection, &acp_session_id, &config_id, &value).await?;
    let update = SessionUpdate::ConfigOptionUpdate(ConfigOptionUpdate::new(options));
    publish_update(&app, id, &history, SessionNotification::new(acp_session_id, update));
    Ok(())
}

/// Sets the session config option `config_id` to `value` and returns the agent's full option list.
async fn set_config_option(
    connection: &ConnectionTo<Agent>,
    acp_session_id: &SessionId,
    config_id: &str,
    value: &str,
) -> Result<Vec<SessionConfigOption>, String> {
    let request = SetSessionConfigOptionRequest::new(acp_session_id.clone(), SessionConfigId::new(config_id), value);
    let response = connection
        .send_request(request)
        .block_task()
        .await
        .map_err(|error| format!("failed to set the session config option {config_id}: {error}"))?;
    Ok(response.config_options)
}

#[tauri::command]
pub fn answer_permission(permissions: State<'_, PermissionRegistry>, request_id: Uuid, option_id: String) -> Result<(), String> {
    let pending = permissions.0.lock().unwrap().remove(&request_id).ok_or("permission request is no longer pending")?;
    pending.answer.send(option_id).map_err(|_| "agent stopped waiting for the permission answer".to_string())
}

/// Records in the session's worktree that the user declined the guardrail its agent suggested (`declined_guardrails`);
/// the change counts as the session's own. The session no longer offers the suggestion (`store::dismiss_guardrail`).
#[tauri::command]
pub async fn decline_guardrail(app: AppHandle, id: Uuid, kind: String, summary: String, reason: declined_guardrails::DeclineReason) -> Result<(), String> {
    if !declined_guardrails::KINDS.contains(&kind.as_str()) {
        return Err(format!("failed to record the declined guardrail: unknown kind {kind}"));
    }
    link::ensure_writable(&app, id, "record the declined guardrail")?;
    let record = worktree_session(&app, id)?;
    let entry = declined_guardrails::DeclinedGuardrail { kind, reason, summary, declined_at: chrono::Local::now().date_naive() };
    let mut changed = Vec::new();
    attribution::record_write(&app, &record.worktree_path, id, || {
        changed = declined_guardrails::record(&record.worktree_path, &entry).map_err(|error| format!("failed to record the declined guardrail: {error}"))?;
        Ok(())
    })
    .await?;
    store::add_touched_files(&app, id, &changed)?;
    store::dismiss_guardrail(&app, id, &entry.summary)?;
    sync::note_local_change(&app, id);
    store::note_worktree_changed(&app, id)
}

/// Notes that the user took up the guardrail `summary` the agent of the session suggested, so it is no longer offered.
#[tauri::command]
pub fn dismiss_guardrail(app: AppHandle, id: Uuid, summary: String) -> Result<(), String> {
    store::dismiss_guardrail(&app, id, &summary)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_context_block_embeds_the_file_text_and_skips_missing_files() {
        let directory = std::env::temp_dir().join(format!("hunt-file-context-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&directory).unwrap();
        let file = directory.join("rule.md");
        std::fs::write(&file, "# Rule\n").unwrap();
        let on_vm = Path::new("/home/agent/app/rule.md");

        let block = file_context_block(&file, on_vm).unwrap();
        match block {
            ContentBlock::Resource(resource) => match resource.resource {
                EmbeddedResourceResource::TextResourceContents(contents) => {
                    assert_eq!(contents.text, "# Rule\n");
                    assert_eq!(contents.uri, "file:///home/agent/app/rule.md");
                }
                _ => panic!("expected text contents"),
            },
            _ => panic!("expected a resource block"),
        }
        assert!(file_context_block(&directory.join("missing.md"), on_vm).is_none());
        assert!(file_context_block(&directory, on_vm).is_none());
        std::fs::remove_dir_all(&directory).unwrap();
    }

    #[test]
    fn prompt_blocks_skips_blank_text_and_rejects_non_images() {
        let blocks = prompt_blocks("  hello  ", &[]).unwrap();
        assert_eq!(blocks.len(), 1);
        assert!(matches!(&blocks[0], ContentBlock::Text(text) if text.text == "  hello  "));

        assert!(prompt_blocks("   \n", &[]).unwrap().is_empty());
        assert!(prompt_blocks("text", &["/tmp/notes.txt".to_string()]).is_err());
        assert!(prompt_blocks("text", &["/nowhere/missing.png".to_string()]).is_err());
    }

    #[test]
    fn prompt_blocks_attaches_images_after_the_text() {
        let directory = tempfile::tempdir().unwrap();
        let image = directory.path().join("shot.PNG");
        std::fs::write(&image, [1u8, 2, 3]).unwrap();
        let image = image.to_string_lossy().to_string();

        let blocks = prompt_blocks("look", &[image.clone()]).unwrap();
        assert_eq!(blocks.len(), 2);
        assert!(matches!(&blocks[0], ContentBlock::Text(_)));
        match &blocks[1] {
            ContentBlock::Image(content) => {
                assert_eq!(content.mime_type, "image/png");
                assert_eq!(content.data, "AQID");
                assert_eq!(content.uri.as_deref(), Some(format!("file://{image}").as_str()));
            }
            other => panic!("expected an image block, got {other:?}"),
        }
    }
}
