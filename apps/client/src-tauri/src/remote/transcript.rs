//! Claude Code transcripts on the move: a session's conversation lives in `~/.claude/projects/<slug of its working
//! directory>/<session id>.jsonl` plus a folder of the same name (subagent transcripts, tool results). Its text names
//! the working directory and that project folder, so both are rewritten when the session changes machines or moves
//! into another worktree.

use std::path::{Path, PathBuf};

use super::handoff::REMOTE_CLAUDE_DIR;

/// Claude Code's folder name below `~/.claude/projects` for a session working in `cwd`: every character other than
/// an ASCII letter or digit becomes `-`.
pub fn project_slug(cwd: &str) -> String {
    cwd.chars().map(|character| if character.is_ascii_alphanumeric() { character } else { '-' }).collect()
}

/// Claude Code's project folder of a session working in `worktree` on this Mac.
pub fn local_project(worktree: &Path, claude_dir: &Path) -> PathBuf {
    claude_dir.join("projects").join(project_slug(&worktree.display().to_string()))
}

/// Claude Code's project folder of a session working in `remote_worktree` on its VM.
pub fn remote_project(remote_worktree: &str) -> String {
    format!("{REMOTE_CLAUDE_DIR}/projects/{}", project_slug(remote_worktree))
}

/// The replacements that move the text of a transcript between this Mac and the VM: the worktree and the project
/// folder, each way. The default moves nothing.
#[derive(Default)]
pub struct Replacements {
    pub to_local: Vec<(String, String)>,
    pub to_remote: Vec<(String, String)>,
}

impl Replacements {
    pub fn new(worktree: &Path, claude_dir: &Path, remote_worktree: &str) -> Self {
        let to_local = vec![
            (remote_worktree.to_string(), worktree.display().to_string()),
            (remote_project(remote_worktree), local_project(worktree, claude_dir).display().to_string()),
        ];
        let to_remote = to_local.iter().map(|(from, to)| (to.clone(), from.clone())).collect();
        Replacements { to_local, to_remote }
    }
}

/// The replacements that move the text of the transcript `acp_session_id` from a session working in `from` to one
/// working in `to`, both on this Mac: the working directory and the transcript's own folder below the project folder.
/// The project folder of `from` keeps its name everywhere else, since the repository's memory stays in it. They are for
/// `rewrite_paths`: `from` is a folder the user named, and a sibling may start with its name.
pub fn local_move(from: &Path, to: &Path, claude_dir: &Path, acp_session_id: &str) -> Vec<(String, String)> {
    let folder = |worktree: &Path| local_project(worktree, claude_dir).join(acp_session_id).display().to_string();
    vec![(from.display().to_string(), to.display().to_string()), (folder(from), folder(to))]
}

/// `text` with every `from` of `replacements` replaced by its `to`, the longest `from` first so that a path is never
/// rewritten through a shorter one it contains.
pub fn rewrite(text: &str, replacements: &[(String, String)]) -> String {
    let mut ordered: Vec<&(String, String)> = replacements.iter().filter(|(from, _)| !from.is_empty()).collect();
    ordered.sort_by_key(|(from, _)| std::cmp::Reverse(from.len()));
    let mut result = text.to_string();
    for (from, to) in ordered {
        result = result.replace(from.as_str(), to);
    }
    result
}

/// `text` rewritten like `rewrite`, but only where a `from` ends as a path does: one followed by a letter, a digit, `-`
/// or `_` is the start of another name (`/code/app` in `/code/app-docs`) and stays.
pub fn rewrite_paths(text: &str, replacements: &[(String, String)]) -> String {
    let mut ordered: Vec<&(String, String)> = replacements.iter().filter(|(from, _)| !from.is_empty()).collect();
    ordered.sort_by_key(|(from, _)| std::cmp::Reverse(from.len()));
    let mut result = text.to_string();
    for (from, to) in ordered {
        result = replace_whole_paths(&result, from, to);
    }
    result
}

fn replace_whole_paths(text: &str, from: &str, to: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(index) = rest.find(from) {
        let after = &rest[index + from.len()..];
        let continues = after.chars().next().is_some_and(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_');
        result.push_str(&rest[..index]);
        result.push_str(if continues { from } else { to });
        rest = after;
    }
    result.push_str(rest);
    result
}

/// Rejects a session id that could leave the project folder as a file name.
pub fn ensure_session_id(acp_session_id: &str) -> Result<(), String> {
    let is_valid = !acp_session_id.is_empty()
        && acp_session_id.chars().all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_');
    if !is_valid {
        return Err(format!("failed to move the transcript: {acp_session_id:?} is not a session id"));
    }
    Ok(())
}

/// Copies every file below `from_dir` into `to_dir` (created as needed), rewriting the text of UTF-8 files with
/// `replacements`; other files are copied as they are. Existing files in `to_dir` are overwritten. Symlinks and special
/// files stay behind: the files may come from the VM, and a link there could point anywhere on this machine.
pub fn copy_rewritten(from_dir: &Path, to_dir: &Path, replacements: &[(String, String)]) -> Result<(), String> {
    copy_rewritten_with(from_dir, to_dir, &|text| rewrite(text, replacements))
}

/// `copy_rewritten` with the text of UTF-8 files rewritten by `rewrite_text`.
fn copy_rewritten_with(from_dir: &Path, to_dir: &Path, rewrite_text: &dyn Fn(&str) -> String) -> Result<(), String> {
    std::fs::create_dir_all(to_dir).map_err(|error| format!("failed to create {}: {error}", to_dir.display()))?;
    let entries = std::fs::read_dir(from_dir).map_err(|error| format!("failed to read {}: {error}", from_dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let file_type = entry.file_type().map_err(|error| error.to_string())?;
        let source = entry.path();
        let target = to_dir.join(entry.file_name());
        if file_type.is_dir() {
            copy_rewritten_with(&source, &target, rewrite_text)?;
            continue;
        }
        if !file_type.is_file() {
            continue;
        }
        let bytes = std::fs::read(&source).map_err(|error| format!("failed to read {}: {error}", source.display()))?;
        let content = match String::from_utf8(bytes) {
            Ok(text) => rewrite_text(&text).into_bytes(),
            Err(error) => error.into_bytes(),
        };
        std::fs::write(&target, content).map_err(|error| format!("failed to write {}: {error}", target.display()))?;
    }
    Ok(())
}

/// Copies the transcript of `acp_session_id` (its `.jsonl` and the folder of the same name, when present) from the
/// project folder `from_dir` into `to_dir`, rewriting paths with `replacements`. Returns whether a transcript existed.
pub fn copy_session(from_dir: &Path, to_dir: &Path, acp_session_id: &str, replacements: &[(String, String)]) -> Result<bool, String> {
    copy_session_with(from_dir, to_dir, acp_session_id, &|text| rewrite(text, replacements))
}

/// `copy_session` with the text of the transcript rewritten by `rewrite_text`.
pub fn copy_session_with(from_dir: &Path, to_dir: &Path, acp_session_id: &str, rewrite_text: &dyn Fn(&str) -> String) -> Result<bool, String> {
    ensure_session_id(acp_session_id)?;
    let transcript = from_dir.join(format!("{acp_session_id}.jsonl"));
    if !std::fs::symlink_metadata(&transcript).is_ok_and(|metadata| metadata.is_file()) {
        return Ok(false);
    }
    std::fs::create_dir_all(to_dir).map_err(|error| format!("failed to create {}: {error}", to_dir.display()))?;
    let text = std::fs::read_to_string(&transcript).map_err(|error| format!("failed to read {}: {error}", transcript.display()))?;
    let target = to_dir.join(format!("{acp_session_id}.jsonl"));
    std::fs::write(&target, rewrite_text(&text)).map_err(|error| format!("failed to write {}: {error}", target.display()))?;
    let folder = from_dir.join(acp_session_id);
    if std::fs::symlink_metadata(&folder).is_ok_and(|metadata| metadata.is_dir()) {
        copy_rewritten_with(&folder, &to_dir.join(acp_session_id), rewrite_text)?;
    }
    Ok(true)
}

/// Rewrites the transcript of `acp_session_id` (its `.jsonl` and the folder of the same name, when present) in the
/// project folder `project` in place with `replacements`. Returns whether a transcript existed.
pub fn rewrite_session(project: &Path, acp_session_id: &str, replacements: &[(String, String)]) -> Result<bool, String> {
    copy_session(project, project, acp_session_id, replacements)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_slug_replaces_everything_but_letters_and_digits() {
        assert_eq!(
            project_slug("/Users/jane/Library/Application Support/info.medconomy.hunt/worktrees/0123abcd-1111"),
            "-Users-jane-Library-Application-Support-info-medconomy-hunt-worktrees-0123abcd-1111"
        );
        assert_eq!(project_slug("/srv/worktrees/a_b"), "-srv-worktrees-a-b");
    }

    #[test]
    fn replacements_move_the_worktree_and_the_project_folder_each_way() {
        let worktree = Path::new("/Users/jane/Library/Application Support/hunt/worktrees/x");
        let replacements = Replacements::new(worktree, Path::new("/Users/jane/.claude"), "/home/agent/app");
        let local = "cwd /Users/jane/Library/Application Support/hunt/worktrees/x, project /Users/jane/.claude/projects/-Users-jane-Library-Application-Support-hunt-worktrees-x";
        let remote = "cwd /home/agent/app, project /home/agent/.claude/projects/-home-agent-app";
        assert_eq!(rewrite(local, &replacements.to_remote), remote);
        assert_eq!(rewrite(remote, &replacements.to_local), local);
    }

    #[test]
    fn rewrite_prefers_the_longest_match_and_leaves_lookalikes_alone() {
        let replacements = vec![
            ("/Users/jane/wt".to_string(), "/srv/worktrees/x".to_string()),
            ("/Users/jane/wt/sub".to_string(), "/elsewhere".to_string()),
        ];
        assert_eq!(rewrite("cd /Users/jane/wt/sub && ls /Users/jane/wt/a", &replacements), "cd /elsewhere && ls /srv/worktrees/x/a");
        let back = vec![("/srv/worktrees/x".to_string(), "/Users/jane/wt".to_string())];
        assert_eq!(rewrite("edit .github/workflows/ci.yml in /srv/worktrees/x", &back), "edit .github/workflows/ci.yml in /Users/jane/wt");
    }

    #[test]
    fn rewrite_paths_leaves_a_folder_whose_name_only_starts_with_the_path() {
        let replacements = vec![("/code/app".to_string(), "/worktrees/x".to_string())];
        let text = "{\"cwd\":\"/code/app\"} ls /code/app/src /code/app-docs /code/app_old /code/app2, done in /code/app.";
        assert_eq!(
            rewrite_paths(text, &replacements),
            "{\"cwd\":\"/worktrees/x\"} ls /worktrees/x/src /code/app-docs /code/app_old /code/app2, done in /worktrees/x."
        );
    }

    #[test]
    fn a_local_move_renames_the_working_directory_and_the_transcripts_folder_but_not_the_memory() {
        let replacements = local_move(Path::new("/code/app"), Path::new("/worktrees/x"), Path::new("/Users/jane/.claude"), "abc");
        let text = "cwd /code/app, results /Users/jane/.claude/projects/-code-app/abc/tool-results/1.txt, memory /Users/jane/.claude/projects/-code-app/memory/MEMORY.md";
        assert_eq!(
            rewrite_paths(text, &replacements),
            "cwd /worktrees/x, results /Users/jane/.claude/projects/-worktrees-x/abc/tool-results/1.txt, memory /Users/jane/.claude/projects/-code-app/memory/MEMORY.md"
        );
    }

    #[test]
    fn copy_session_moves_the_transcript_and_its_folder_with_rewritten_paths() {
        let from = tempfile::tempdir().unwrap();
        let to = tempfile::tempdir().unwrap();
        std::fs::write(from.path().join("abc.jsonl"), "{\"cwd\":\"/Users/jane/wt\"}\n").unwrap();
        std::fs::create_dir_all(from.path().join("abc/tool-results")).unwrap();
        std::fs::write(from.path().join("abc/tool-results/1.txt"), "see /Users/jane/wt/README.md").unwrap();
        std::fs::write(from.path().join("abc/tool-results/2.bin"), [0xff, 0xfe, 0x00]).unwrap();
        std::fs::write(from.path().join("other.jsonl"), "untouched").unwrap();
        let replacements = vec![("/Users/jane/wt".to_string(), "/srv/worktrees/x".to_string())];

        assert!(copy_session(from.path(), to.path(), "abc", &replacements).unwrap());
        assert_eq!(std::fs::read_to_string(to.path().join("abc.jsonl")).unwrap(), "{\"cwd\":\"/srv/worktrees/x\"}\n");
        assert_eq!(std::fs::read_to_string(to.path().join("abc/tool-results/1.txt")).unwrap(), "see /srv/worktrees/x/README.md");
        assert_eq!(std::fs::read(to.path().join("abc/tool-results/2.bin")).unwrap(), vec![0xff, 0xfe, 0x00]);
        assert!(!to.path().join("other.jsonl").exists());
        assert!(!copy_session(from.path(), to.path(), "missing", &replacements).unwrap());
        assert!(copy_session(from.path(), to.path(), "../abc", &replacements).is_err());
    }

    #[test]
    fn rewrite_session_changes_the_transcript_and_its_folder_in_place() {
        let project = tempfile::tempdir().unwrap();
        std::fs::write(project.path().join("abc.jsonl"), "{\"permissionMode\":\"bypassPermissions\"}\n").unwrap();
        std::fs::create_dir_all(project.path().join("abc/subagents")).unwrap();
        std::fs::write(project.path().join("abc/subagents/agent-1.jsonl"), "{\"permissionMode\":\"bypassPermissions\"}\n").unwrap();
        std::fs::write(project.path().join("other.jsonl"), "{\"permissionMode\":\"bypassPermissions\"}\n").unwrap();
        let replacements = vec![("\"permissionMode\":\"bypassPermissions\"".to_string(), "\"permissionMode\":\"auto\"".to_string())];

        assert!(rewrite_session(project.path(), "abc", &replacements).unwrap());
        assert_eq!(std::fs::read_to_string(project.path().join("abc.jsonl")).unwrap(), "{\"permissionMode\":\"auto\"}\n");
        assert_eq!(std::fs::read_to_string(project.path().join("abc/subagents/agent-1.jsonl")).unwrap(), "{\"permissionMode\":\"auto\"}\n");
        assert_eq!(std::fs::read_to_string(project.path().join("other.jsonl")).unwrap(), "{\"permissionMode\":\"bypassPermissions\"}\n");
        assert!(!rewrite_session(project.path(), "missing", &replacements).unwrap());
    }

    #[test]
    fn copy_rewritten_leaves_symlinks_behind() {
        let from = tempfile::tempdir().unwrap();
        let to = tempfile::tempdir().unwrap();
        let secrets = tempfile::tempdir().unwrap();
        std::fs::write(secrets.path().join("id_ed25519"), "secret").unwrap();
        std::fs::write(from.path().join("note.txt"), "kept").unwrap();
        std::os::unix::fs::symlink(secrets.path(), from.path().join("keys")).unwrap();
        std::os::unix::fs::symlink(secrets.path().join("id_ed25519"), from.path().join("key.txt")).unwrap();

        copy_rewritten(from.path(), to.path(), &[]).unwrap();

        assert_eq!(std::fs::read_to_string(to.path().join("note.txt")).unwrap(), "kept");
        assert!(!to.path().join("keys").exists());
        assert!(!to.path().join("key.txt").exists());
    }
}
