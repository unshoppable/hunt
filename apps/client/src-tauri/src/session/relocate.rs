//! Moving a session out of the repository's own checkout into a worktree of its own, which a handoff to a VM needs: a
//! new branch at the checkout's commit, a copy of its uncommitted work, of the attachments and diagrams in its `.hunt/`
//! and of the session's Claude Code transcripts, whose paths follow. The checkout itself stays as it is, since the user
//! and other sessions work in it too.

use std::path::Path;

use crate::git;
use crate::graph::DIAGRAMS_DIR;
use crate::remote::handoff::{ensure_movable, movable_branch};
use crate::remote::retrieve::{create_worktree_from_snapshot, remove_worktree};
use crate::remote::transcript::{self, local_project};
use crate::session::attachments::ATTACHMENTS_DIR;

/// What moves: the session working in the checkout `repo` gets the worktree `worktree`, which does not exist yet.
pub struct Relocation<'a> {
    pub repo: &'a Path,
    pub worktree: &'a Path,
    pub claude_dir: &'a Path,
    /// The conversations of the session and of its sub chats.
    pub acp_session_ids: &'a [String],
}

/// Where the session works after the move: on `branch`, created at `base_commit`, the commit of the checkout, whose
/// branch `base_ref` it was.
#[derive(Debug)]
pub struct Relocated {
    pub branch: String,
    pub base_ref: String,
    pub base_commit: String,
}

/// Creates the worktree of `relocation` on a new session branch off the checkout's branch, whose push target on origin
/// it shares, with the checkout's uncommitted work as uncommitted changes (all of them unstaged), the private files its
/// hunt.json names and the transcripts. Refuses a checkout without a branch or in the middle of a merge or rebase. On
/// failure nothing of the worktree, its branch or the copied transcripts stays.
pub async fn move_to_worktree(relocation: &Relocation<'_>) -> Result<Relocated, String> {
    let Relocation { repo, worktree, .. } = *relocation;
    ensure_movable(repo).await?;
    let base_ref = movable_branch(repo).await?;
    let base_commit = git::rev_parse(repo, "HEAD").await?;
    let branch = git::next_session_branch(repo, &base_ref).await?;
    let snapshot = git::snapshot_commit(repo, "Hunt worktree snapshot").await?;
    create_worktree_from_snapshot(repo, worktree, &branch, &snapshot).await?;

    let filled = async {
        let push_target = git::origin_upstream(repo, &base_ref).await.unwrap_or_else(|| base_ref.clone());
        git::set_origin_upstream(repo, &branch, &push_target).await?;
        for folder in [ATTACHMENTS_DIR, DIAGRAMS_DIR] {
            if repo.join(folder).is_dir() {
                transcript::copy_rewritten(&repo.join(folder), &worktree.join(folder), &[])?;
            }
        }
        copy_transcripts(relocation)
    }
    .await;
    if let Err(error) = filled {
        discard(relocation, &branch).await;
        return Err(format!("failed to move the session into a worktree of its own: {error}"));
    }
    Ok(Relocated { branch, base_ref, base_commit })
}

/// Removes the worktree of `relocation`, its `branch` and the transcripts copied for it; failures are only logged.
pub async fn discard(relocation: &Relocation<'_>, branch: &str) {
    remove_worktree(relocation.repo, relocation.worktree, branch).await;
    let project = local_project(relocation.worktree, relocation.claude_dir);
    if project.is_dir() {
        if let Err(error) = std::fs::remove_dir_all(&project) {
            eprintln!("removing the transcripts in {} failed: {error}", project.display());
        }
    }
}

/// Copies the transcripts from the checkout's project folder into the worktree's, their paths moved along; the
/// checkout's folder keeps its own, next to the transcripts of the user's Claude Code sessions there.
fn copy_transcripts(relocation: &Relocation<'_>) -> Result<(), String> {
    let Relocation { repo, worktree, claude_dir, acp_session_ids } = *relocation;
    let (from_project, to_project) = (local_project(repo, claude_dir), local_project(worktree, claude_dir));
    for acp_session_id in acp_session_ids {
        let replacements = transcript::local_move(repo, worktree, claude_dir, acp_session_id);
        transcript::copy_session_with(&from_project, &to_project, acp_session_id, &|text| transcript::rewrite_paths(text, &replacements))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;

    async fn git(dir: &Path, args: &[&str]) -> String {
        git::run_git(dir, args).await.unwrap().trim().to_string()
    }

    fn read(dir: &Path, file: &str) -> Option<String> {
        std::fs::read_to_string(dir.join(file)).ok()
    }

    /// A checkout on `main` with a commit, uncommitted work (an edit, a new file, a deletion) and a folder beside it
    /// whose name starts with the checkout's.
    async fn checkout(directory: &Path) -> PathBuf {
        let repo = directory.join("app");
        std::fs::create_dir_all(&repo).unwrap();
        std::fs::create_dir_all(directory.join("app-docs")).unwrap();
        git(&repo, &["init", "-q", "-b", "main"]).await;
        git(&repo, &["config", "user.email", "test@example.com"]).await;
        git(&repo, &["config", "user.name", "Test"]).await;
        std::fs::write(repo.join("tracked.txt"), "one\n").unwrap();
        std::fs::write(repo.join("gone.txt"), "temporary\n").unwrap();
        git(&repo, &["add", "."]).await;
        git(&repo, &["commit", "-q", "-m", "init"]).await;
        git::exclude_hunt_dir(&repo).await.unwrap();
        std::fs::write(repo.join("tracked.txt"), "two\n").unwrap();
        std::fs::write(repo.join("new.txt"), "fresh\n").unwrap();
        std::fs::remove_file(repo.join("gone.txt")).unwrap();
        repo
    }

    #[tokio::test]
    async fn the_worktree_gets_the_checkouts_work_and_transcripts_and_the_checkout_keeps_its_own() {
        let directory = tempfile::tempdir().unwrap();
        let directory = directory.path().canonicalize().unwrap();
        let repo = checkout(&directory).await;
        git(&repo, &["config", "branch.main.remote", "origin"]).await;
        git(&repo, &["config", "branch.main.merge", "refs/heads/release"]).await;
        std::fs::create_dir_all(repo.join(ATTACHMENTS_DIR)).unwrap();
        std::fs::write(repo.join(ATTACHMENTS_DIR).join("report.csv"), "a;b\n").unwrap();
        let claude_dir = directory.join("claude");
        let from_project = local_project(&repo, &claude_dir);
        std::fs::create_dir_all(from_project.join("abc/tool-results")).unwrap();
        let (app, docs) = (repo.display().to_string(), directory.join("app-docs").display().to_string());
        std::fs::write(from_project.join("abc.jsonl"), format!("{{\"cwd\":\"{app}\"}} read {app}/tracked.txt and {docs}/a.md\n")).unwrap();
        std::fs::write(from_project.join("abc/tool-results/1.txt"), format!("{}/abc/tool-results/1.txt", from_project.display())).unwrap();
        std::fs::write(from_project.join("sub.jsonl"), format!("{{\"cwd\":\"{app}\"}}\n")).unwrap();
        std::fs::write(from_project.join("users-own.jsonl"), "not the session's\n").unwrap();
        let status_before = git(&repo, &["status", "--porcelain", "--untracked-files=all"]).await;

        let worktree = directory.join("worktrees").join("x");
        let ids = ["abc".to_string(), "sub".to_string(), "never-started".to_string()];
        let relocation = Relocation { repo: &repo, worktree: &worktree, claude_dir: &claude_dir, acp_session_ids: &ids };
        let relocated = move_to_worktree(&relocation).await.unwrap();

        assert_eq!(relocated.branch, "feat/general/main-1");
        assert_eq!(relocated.base_ref, "main");
        assert_eq!(relocated.base_commit, git(&repo, &["rev-parse", "HEAD"]).await);
        assert_eq!(git(&worktree, &["rev-parse", "--abbrev-ref", "HEAD"]).await, relocated.branch);
        assert_eq!(git(&worktree, &["rev-parse", "HEAD"]).await, relocated.base_commit);
        assert_eq!(git::origin_upstream(&repo, &relocated.branch).await.as_deref(), Some("release"));
        assert_eq!(read(&worktree, "tracked.txt").as_deref(), Some("two\n"));
        assert_eq!(read(&worktree, "new.txt").as_deref(), Some("fresh\n"));
        assert!(!worktree.join("gone.txt").exists());
        assert_eq!(git(&worktree, &["status", "--porcelain", "--untracked-files=all"]).await, status_before);
        assert_eq!(read(&worktree.join(ATTACHMENTS_DIR), "report.csv").as_deref(), Some("a;b\n"));

        let to_project = local_project(&worktree, &claude_dir);
        let moved = worktree.display().to_string();
        assert_eq!(read(&to_project, "abc.jsonl"), Some(format!("{{\"cwd\":\"{moved}\"}} read {moved}/tracked.txt and {docs}/a.md\n")));
        assert_eq!(read(&to_project, "abc/tool-results/1.txt"), Some(format!("{}/abc/tool-results/1.txt", to_project.display())));
        assert_eq!(read(&to_project, "sub.jsonl"), Some(format!("{{\"cwd\":\"{moved}\"}}\n")));
        assert!(!to_project.join("users-own.jsonl").exists());

        assert_eq!(git(&repo, &["rev-parse", "--abbrev-ref", "HEAD"]).await, "main");
        assert_eq!(git(&repo, &["status", "--porcelain", "--untracked-files=all"]).await, status_before);
        assert_eq!(read(&from_project, "abc.jsonl"), Some(format!("{{\"cwd\":\"{app}\"}} read {app}/tracked.txt and {docs}/a.md\n")));
    }

    #[tokio::test]
    async fn a_failed_move_leaves_no_worktree_branch_or_transcript() {
        let directory = tempfile::tempdir().unwrap();
        let directory = directory.path().canonicalize().unwrap();
        let repo = checkout(&directory).await;
        let claude_dir = directory.join("claude");
        let from_project = local_project(&repo, &claude_dir);
        std::fs::create_dir_all(&from_project).unwrap();
        std::fs::write(from_project.join("abc.jsonl"), "{}\n").unwrap();

        let worktree = directory.join("worktrees").join("x");
        let ids = ["abc".to_string(), "../outside".to_string()];
        let relocation = Relocation { repo: &repo, worktree: &worktree, claude_dir: &claude_dir, acp_session_ids: &ids };
        let error = move_to_worktree(&relocation).await.unwrap_err();

        assert!(error.starts_with("failed to move the session into a worktree of its own: "), "{error}");
        assert!(!worktree.exists());
        assert!(!git::local_branch_exists(&repo, "feat/general/main-1").await);
        assert!(!local_project(&worktree, &claude_dir).exists());
        assert_eq!(read(&repo, "tracked.txt").as_deref(), Some("two\n"));
    }

    #[tokio::test]
    async fn a_checkout_without_a_branch_does_not_move() {
        let directory = tempfile::tempdir().unwrap();
        let directory = directory.path().canonicalize().unwrap();
        let repo = checkout(&directory).await;
        git(&repo, &["checkout", "-q", "--detach"]).await;
        let (worktree, claude_dir) = (directory.join("worktrees").join("x"), directory.join("claude"));
        let relocation = Relocation { repo: &repo, worktree: &worktree, claude_dir: &claude_dir, acp_session_ids: &[] };

        assert!(move_to_worktree(&relocation).await.is_err());
        assert!(!worktree.exists());
    }
}
