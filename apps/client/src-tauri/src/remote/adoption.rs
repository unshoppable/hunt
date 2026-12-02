//! Adopting session VMs no local session knows: VMs the gateway's poller started for `swf` issues, or that another
//! person's Hunt handed off. The gateway's listing of the sessions (`sessions.list`, from the labels and metadata of the
//! session VMs) is the directory of remote sessions: Hunt picks the ones to adopt, finds the local checkout of their
//! repository and reads where the session's worktree lies on the VM.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;
use uuid::Uuid;

use super::api::SessionSummary;
use super::ssh::Ssh;
use super::{handoff, RemoteOrigin, RemoteTarget, VmRef};
use crate::platform::shell::shell_command;
use crate::session::session_id::SessionId;

/// A session VM Hunt adopts or lists, as the gateway lists it (mirror of `SessionVm` in
/// src/sessions/remote/remote-session.types.ts).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AdoptableSession {
    pub id: Uuid,
    pub vm: VmRef,
    /// The session's title, or one made from the issue or the repository when the VM names none.
    pub title: String,
    /// `<owner>/<repo>` of the session's repository.
    pub repo: String,
    /// The branch the session started on; empty when the VM names none.
    pub branch: String,
    pub origin: RemoteOrigin,
    /// The OS Login user who handed a `desktop` session off; empty for a `swf` session.
    pub owner: String,
    /// The GitHub issue of a `swf` session.
    pub issue: Option<u64>,
    /// The Compute Engine status of the VM, e.g. `RUNNING` or `TERMINATED`.
    pub status: String,
    pub is_running: bool,
    pub created_at: Option<chrono::DateTime<chrono::Utc>>,
    /// The state of the session's agent as the gateway recorded it: the step of the poller's pipeline (`plan`,
    /// `implement`, `verify`, `review`, `pr`, `pr-gate`, `merge`), `question` (waits for an answer), `done`
    /// or `failed`; empty when unknown.
    pub agent: String,
}

/// The session VMs of `listed` Hunt can continue, in the order listed: every session whose VM is in `project` (in any
/// zone: the gateway creates session VMs in every zone of its session zones, which may span regions), whose VM is named
/// after it and whose repository is an `<owner>/<repo>`. Sessions that fail these checks stay alone.
pub fn list_session_vms(listed: &[SessionSummary], project: &str) -> Vec<AdoptableSession> {
    listed.iter().filter_map(|session| adoptable(session, project)).collect()
}

/// The sessions of `listed` to adopt: those of `list_session_vms` that none of `known` is.
pub fn sessions_to_adopt(listed: &[SessionSummary], project: &str, known: &HashSet<Uuid>) -> Vec<AdoptableSession> {
    list_session_vms(listed, project).into_iter().filter(|session| !known.contains(&session.id)).collect()
}

fn adoptable(listed: &SessionSummary, project: &str) -> Option<AdoptableSession> {
    let id = Uuid::parse_str(listed.id.trim()).ok()?;
    if listed.vm != SessionId(id).vm_name() {
        return None;
    }
    let repo = listed.repo.trim().to_string();
    if !is_repository_key(&repo) {
        return None;
    }
    let vm = VmRef { project: project.to_string(), zone: listed.zone.clone(), instance: listed.vm.clone() };
    vm.validate().ok()?;
    let origin = if listed.origin == "swf" { RemoteOrigin::Swf } else { RemoteOrigin::Desktop };
    let issue = listed.issue.filter(|issue| *issue > 0);
    let title = Some(listed.title.trim().to_string()).filter(|title| !title.is_empty()).unwrap_or_else(|| match issue {
        Some(issue) => format!("Issue #{issue} of {repo}"),
        None => format!("Remote session of {repo}"),
    });
    Some(AdoptableSession {
        id,
        vm,
        title,
        branch: listed.branch.trim().to_string(),
        repo,
        origin,
        owner: listed.owner.trim().to_string(),
        issue,
        status: listed.status.clone(),
        is_running: listed.status == "RUNNING",
        created_at: chrono::DateTime::parse_from_rfc3339(&listed.created_at).ok().map(|time| time.with_timezone(&chrono::Utc)),
        agent: listed.agent.trim().to_string(),
    })
}

/// The agent states to record anew: `(id, agent)` of every session of `listed` (see `list_session_vms`) that `remote`
/// holds as a remote session on a VM of the listed VM's name (a VM the gateway moved to another zone keeps its name) and
/// whose recorded agent state differs from the listed one, in the order listed. A session this Mac knows on another VM
/// keeps its state.
pub fn agent_updates(listed: &[AdoptableSession], remote: &HashMap<Uuid, &RemoteTarget>) -> Vec<(Uuid, String)> {
    listed
        .iter()
        .filter(|session| {
            remote.get(&session.id).is_some_and(|target| target.vm.instance == session.vm.instance && target.agent != session.agent)
        })
        .map(|session| (session.id, session.agent.clone()))
        .collect()
}

/// The branches to record anew: `(id, branch)` of every poller session of `listed` that `remote` holds on a VM of the
/// listed VM's name and whose recorded branch differs from the one the listing names, in the order listed. The poller's
/// plan step creates the branch its VM pushes, so a session adopted before that still records the branch it started
/// on. Any other session's branch is the one Hunt itself checked out, which the listing does not overrule.
pub fn branch_updates(listed: &[AdoptableSession], remote: &HashMap<Uuid, &RemoteTarget>) -> Vec<(Uuid, String)> {
    listed
        .iter()
        .filter(|session| !session.branch.is_empty())
        .filter(|session| {
            remote.get(&session.id).is_some_and(|target| {
                target.origin.keeps_vm_tokens() && target.vm.instance == session.vm.instance && target.branch != session.branch
            })
        })
        .map(|session| (session.id, session.branch.clone()))
        .collect()
}

/// The VMs to record anew: `(id, vm)` of every session of `listed` that `remote` holds on a VM of the listed VM's name
/// in another zone or project, since the gateway moved it there, in the order listed.
pub fn vm_updates(listed: &[AdoptableSession], remote: &HashMap<Uuid, &RemoteTarget>) -> Vec<(Uuid, VmRef)> {
    listed
        .iter()
        .filter(|session| {
            remote.get(&session.id).is_some_and(|target| target.vm.instance == session.vm.instance && target.vm != session.vm)
        })
        .map(|session| (session.id, session.vm.clone()))
        .collect()
}

/// The sessions whose turn ended with their VM: `id` of every session of `listed` whose VM is not running and that
/// `remote` holds on a VM of the listed VM's name with a running turn recorded from its relay, in the order listed. A VM
/// can stop, crash or power off mid-turn, and its relay then reports no end of the turn.
pub fn stopped_turns(listed: &[AdoptableSession], remote: &HashMap<Uuid, &RemoteTarget>) -> Vec<Uuid> {
    listed
        .iter()
        .filter(|session| !session.is_running)
        .filter(|session| {
            remote.get(&session.id).is_some_and(|target| {
                target.vm.instance == session.vm.instance && target.relay_activity.is_some_and(|activity| activity.is_turn_running)
            })
        })
        .map(|session| session.id)
        .collect()
}

/// The VMs whose relay status to watch: `(id, vm)` of every session of `listed` whose VM runs and that `remote` holds on
/// a VM of the listed VM's name, with the VM as listed, which names the zone it runs in, in the order listed.
pub fn running_session_vms(listed: &[AdoptableSession], remote: &HashMap<Uuid, &RemoteTarget>) -> Vec<(Uuid, VmRef)> {
    listed
        .iter()
        .filter(|session| session.is_running && remote.get(&session.id).is_some_and(|target| target.vm.instance == session.vm.instance))
        .map(|session| (session.id, session.vm.clone()))
        .collect()
}

/// Whether `value` is an `<owner>/<repo>` as `hunt-ctl` accepts it: two parts of letters, digits, `-`, `_` and `.`,
/// neither starting with a dot.
pub fn is_repository_key(value: &str) -> bool {
    let is_part = |part: &str| {
        let is_allowed = |character: char| character.is_ascii_alphanumeric() || "-_.".contains(character);
        !part.is_empty() && !part.starts_with('.') && part.chars().all(is_allowed)
    };
    value.split_once('/').is_some_and(|(owner, repo)| is_part(owner) && is_part(repo))
}

/// The local repositories among `paths` with the `<owner>/<repo>` of their `origin`, in the order of `paths`; paths
/// without such a remote (or that are no repositories any more) and repeated paths are left out.
pub async fn repository_keys(paths: &[PathBuf]) -> Vec<(PathBuf, String)> {
    let mut seen = HashSet::new();
    let mut repositories = Vec::new();
    for path in paths {
        if path.as_os_str().is_empty() || !seen.insert(path.clone()) {
            continue;
        }
        if let Some(key) = handoff::origin_repository_key(path).await {
            repositories.push((path.clone(), key));
        }
    }
    repositories
}

/// The first of `repositories` whose `<owner>/<repo>` is `repo`; GitHub compares both parts without case.
pub fn matching_repository<'a>(repositories: &'a [(PathBuf, String)], repo: &str) -> Option<&'a Path> {
    repositories.iter().find(|(_, key)| key.eq_ignore_ascii_case(repo)).map(|(path, _)| path.as_path())
}

/// What `hunt-ctl` records about a session on its VM.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionMeta {
    /// The absolute path of the session's worktree on the VM.
    pub worktree: String,
    /// The branch the session's worktree was prepared on; `None` before `hunt-ctl prepare`.
    pub branch: Option<String>,
}

/// Reads `meta.json` of a session: `worktree` must be an absolute path on one line.
pub fn parse_session_meta(text: &str) -> Result<SessionMeta, String> {
    let meta: serde_json::Value = serde_json::from_str(text).map_err(|error| format!("failed to read the session's meta.json: {error}"))?;
    let worktree = meta["worktree"].as_str().unwrap_or_default();
    if !worktree.starts_with('/') || worktree.contains(['\n', '\r', '\0']) {
        return Err(format!("failed to read the session's meta.json: {worktree:?} is no worktree path"));
    }
    let branch = meta["branch"].as_str().map(str::trim).filter(|branch| !branch.is_empty()).map(str::to_string);
    Ok(SessionMeta { worktree: worktree.to_string(), branch })
}

/// Reads `meta.json` of session `id` from its running VM behind `ssh`, as Hunt's user or, where that may not read it,
/// as the agent's user or root.
pub async fn read_session_meta(ssh: &Ssh, id: Uuid) -> Result<SessionMeta, String> {
    let path = format!("/srv/hunt/sessions/{id}/meta.json");
    let command = [
        shell_command("cat", &["--", &path]),
        shell_command("sudo", &["-n", "-u", "agent", "cat", "--", &path]),
        shell_command("sudo", &["-n", "cat", "--", &path]),
    ]
    .join(" 2>/dev/null || ");
    let text = ssh.run(&command).await.map_err(|error| format!("failed to find the worktree of session {id} on its VM: {error}"))?;
    parse_session_meta(&text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::RelayActivity;

    const ID: &str = "ab12cd34-0000-4000-8000-000000000001";
    const ZONE: &str = "europe-west1-c";

    fn swf_session() -> SessionSummary {
        SessionSummary {
            id: ID.into(),
            vm: "vm-hunt-s-ab12cd34".into(),
            zone: ZONE.into(),
            status: "TERMINATED".into(),
            origin: "swf".into(),
            owner: "".into(),
            repo: "acme/app".into(),
            branch: "fix/general/123-fix-login".into(),
            title: " Fix login ".into(),
            issue: Some(123),
            created_at: "2026-10-12T03:04:05.678-07:00".into(),
            agent: " question ".into(),
        }
    }

    #[test]
    fn sessions_to_adopt_reads_the_listing_of_unknown_sessions() {
        let desktop = SessionSummary {
            id: "00000000-1111-4000-8000-000000000002".into(),
            vm: "vm-hunt-s-00000000".into(),
            zone: "europe-west1-b".into(),
            status: "RUNNING".into(),
            origin: "desktop".into(),
            owner: " jane ".into(),
            branch: "".into(),
            title: "".into(),
            issue: None,
            created_at: "".into(),
            agent: "".into(),
            ..swf_session()
        };
        let adopted = sessions_to_adopt(&[swf_session(), desktop], "acme-hunt", &HashSet::new());

        assert_eq!(adopted.len(), 2);
        assert_eq!(adopted[0].id, Uuid::parse_str(ID).unwrap());
        let vm = VmRef { project: "acme-hunt".into(), zone: "europe-west1-c".into(), instance: "vm-hunt-s-ab12cd34".into() };
        assert_eq!(adopted[0].vm, vm);
        let (title, repo, branch) = (adopted[0].title.as_str(), adopted[0].repo.as_str(), adopted[0].branch.as_str());
        assert_eq!((title, repo, branch), ("Fix login", "acme/app", "fix/general/123-fix-login"));
        assert_eq!((adopted[0].origin, adopted[0].issue, adopted[0].is_running), (RemoteOrigin::Swf, Some(123), false));
        assert_eq!((adopted[0].status.as_str(), adopted[0].owner.as_str()), ("TERMINATED", ""));
        assert_eq!(adopted[0].created_at.map(|time| time.to_rfc3339()).as_deref(), Some("2026-10-12T10:04:05.678+00:00"));
        assert_eq!(adopted[0].agent, "question");
        assert_eq!((adopted[1].title.as_str(), adopted[1].branch.as_str()), ("Remote session of acme/app", ""));
        assert_eq!(adopted[1].vm.zone, "europe-west1-b");
        assert_eq!((adopted[1].origin, adopted[1].issue, adopted[1].is_running), (RemoteOrigin::Desktop, None, true));
        assert_eq!((adopted[1].status.as_str(), adopted[1].owner.as_str()), ("RUNNING", "jane"));
        assert_eq!(adopted[1].created_at, None);
        assert_eq!(adopted[1].agent, "");
    }

    #[test]
    fn branch_updates_names_the_poller_sessions_whose_vm_pushes_another_branch_than_recorded() {
        let listed = list_session_vms(&[swf_session()], "acme-hunt");
        let id = Uuid::parse_str(ID).unwrap();
        let target = |branch: &str, origin: RemoteOrigin, instance: &str| RemoteTarget {
            vm: VmRef { project: "acme-hunt".into(), zone: ZONE.into(), instance: instance.into() },
            worktree_path: PathBuf::new(),
            repo: "acme/app".into(),
            branch: branch.into(),
            handoff_head: String::new(),
            handed_off_at: chrono::Utc::now(),
            local_mode: None,
            last_active_at: None,
            cleanup_asked_at: None,
            preview_domain: None,
            origin,
            issue: Some(123),
            agent: String::new(),
            push_target_pending: false,
            relay_activity: None,
        };
        let updates = |target: &RemoteTarget| branch_updates(&listed, &HashMap::from([(id, target)]));

        assert_eq!(updates(&target("main", RemoteOrigin::Swf, "vm-hunt-s-ab12cd34")), vec![(id, "fix/general/123-fix-login".to_string())]);
        assert!(updates(&target("fix/general/123-fix-login", RemoteOrigin::Swf, "vm-hunt-s-ab12cd34")).is_empty());
        assert!(updates(&target("main", RemoteOrigin::Desktop, "vm-hunt-s-ab12cd34")).is_empty());
        assert!(updates(&target("main", RemoteOrigin::Swf, "vm-hunt-medc")).is_empty());
        let unnamed = list_session_vms(&[SessionSummary { branch: " ".into(), ..swf_session() }], "acme-hunt");
        assert!(branch_updates(&unnamed, &HashMap::from([(id, &target("main", RemoteOrigin::Swf, "vm-hunt-s-ab12cd34"))])).is_empty());
    }

    #[test]
    fn agent_updates_names_the_known_sessions_whose_agent_state_changed() {
        let listed = list_session_vms(&[swf_session(), SessionSummary { agent: "done".into(), ..swf_session() }], "acme-hunt");
        let id = Uuid::parse_str(ID).unwrap();
        let target = |agent: &str, instance: &str| RemoteTarget {
            vm: VmRef { project: "acme-hunt".into(), zone: ZONE.into(), instance: instance.into() },
            worktree_path: PathBuf::new(),
            repo: "acme/app".into(),
            branch: "fix/general/123-fix-login".into(),
            handoff_head: String::new(),
            handed_off_at: chrono::Utc::now(),
            local_mode: None,
            last_active_at: None,
            cleanup_asked_at: None,
            preview_domain: None,
            origin: RemoteOrigin::Swf,
            issue: Some(123),
            agent: agent.into(),
            push_target_pending: false,
            relay_activity: None,
        };

        let running = target("running", "vm-hunt-s-ab12cd34");
        let updates = agent_updates(&listed, &HashMap::from([(id, &running)]));
        assert_eq!(updates, vec![(id, "question".to_string()), (id, "done".to_string())]);

        let question = target("question", "vm-hunt-s-ab12cd34");
        assert_eq!(agent_updates(&listed, &HashMap::from([(id, &question)])), vec![(id, "done".to_string())]);

        let elsewhere = target("running", "vm-hunt-medc");
        assert!(agent_updates(&listed, &HashMap::from([(id, &elsewhere)])).is_empty());
        assert!(agent_updates(&listed, &HashMap::new()).is_empty());

        let mut moved = target("running", "vm-hunt-s-ab12cd34");
        moved.vm.zone = "europe-west1-b".into();
        assert_eq!(agent_updates(&listed, &HashMap::from([(id, &moved)])), vec![(id, "question".to_string()), (id, "done".to_string())]);
    }

    #[test]
    fn vm_updates_names_the_known_sessions_whose_vm_moved_to_another_zone() {
        let listed = list_session_vms(&[swf_session()], "acme-hunt");
        let id = Uuid::parse_str(ID).unwrap();
        let target = |zone: &str, instance: &str| RemoteTarget {
            vm: VmRef { project: "acme-hunt".into(), zone: zone.into(), instance: instance.into() },
            worktree_path: PathBuf::new(),
            repo: "acme/app".into(),
            branch: "fix/general/123-fix-login".into(),
            handoff_head: String::new(),
            handed_off_at: chrono::Utc::now(),
            local_mode: None,
            last_active_at: None,
            cleanup_asked_at: None,
            preview_domain: None,
            origin: RemoteOrigin::Swf,
            issue: Some(123),
            agent: "question".into(),
            push_target_pending: false,
            relay_activity: None,
        };

        let moved = target("europe-west1-b", "vm-hunt-s-ab12cd34");
        assert_eq!(vm_updates(&listed, &HashMap::from([(id, &moved)])), vec![(id, listed[0].vm.clone())]);
        assert_eq!(listed[0].vm.zone, ZONE);

        let same = target(ZONE, "vm-hunt-s-ab12cd34");
        assert!(vm_updates(&listed, &HashMap::from([(id, &same)])).is_empty());
        let elsewhere = target("europe-west1-b", "vm-hunt-medc");
        assert!(vm_updates(&listed, &HashMap::from([(id, &elsewhere)])).is_empty());
        assert!(vm_updates(&listed, &HashMap::new()).is_empty());
    }

    /// A remote session of `swf_session` on the VM `instance` in `zone`, whose relay reported `relay_activity`.
    fn known_target(zone: &str, instance: &str, relay_activity: Option<RelayActivity>) -> RemoteTarget {
        RemoteTarget {
            vm: VmRef { project: "acme-hunt".into(), zone: zone.into(), instance: instance.into() },
            worktree_path: PathBuf::new(),
            repo: "acme/app".into(),
            branch: "fix/general/123-fix-login".into(),
            handoff_head: String::new(),
            handed_off_at: chrono::Utc::now(),
            local_mode: None,
            last_active_at: None,
            cleanup_asked_at: None,
            preview_domain: None,
            origin: RemoteOrigin::Swf,
            issue: Some(123),
            agent: "running".into(),
            push_target_pending: false,
            relay_activity,
        }
    }

    #[test]
    fn stopped_turns_names_the_known_sessions_whose_vm_stopped_mid_turn() {
        let id = Uuid::parse_str(ID).unwrap();
        let stopped = list_session_vms(&[swf_session()], "acme-hunt");
        let running = list_session_vms(&[SessionSummary { status: "RUNNING".into(), ..swf_session() }], "acme-hunt");
        let activity = |is_turn_running: bool| Some(RelayActivity { is_turn_running, is_question: None });

        let in_turn = known_target("europe-west1-b", "vm-hunt-s-ab12cd34", activity(true));
        assert_eq!(stopped_turns(&stopped, &HashMap::from([(id, &in_turn)])), vec![id]);
        assert!(stopped_turns(&running, &HashMap::from([(id, &in_turn)])).is_empty());

        let idle = known_target(ZONE, "vm-hunt-s-ab12cd34", activity(false));
        assert!(stopped_turns(&stopped, &HashMap::from([(id, &idle)])).is_empty());
        let unreported = known_target(ZONE, "vm-hunt-s-ab12cd34", None);
        assert!(stopped_turns(&stopped, &HashMap::from([(id, &unreported)])).is_empty());
        let elsewhere = known_target(ZONE, "vm-hunt-medc", activity(true));
        assert!(stopped_turns(&stopped, &HashMap::from([(id, &elsewhere)])).is_empty());
        assert!(stopped_turns(&stopped, &HashMap::new()).is_empty());
    }

    #[test]
    fn running_session_vms_names_the_running_vms_of_known_sessions_in_the_zone_they_run_in() {
        let id = Uuid::parse_str(ID).unwrap();
        let moved = SessionSummary { status: "RUNNING".into(), zone: "europe-west1-b".into(), ..swf_session() };
        let running = list_session_vms(&[moved], "acme-hunt");
        let stopped = list_session_vms(&[swf_session()], "acme-hunt");

        let known = known_target(ZONE, "vm-hunt-s-ab12cd34", None);
        assert_eq!(running_session_vms(&running, &HashMap::from([(id, &known)])), vec![(id, running[0].vm.clone())]);
        assert_eq!(running[0].vm.zone, "europe-west1-b");
        assert!(running_session_vms(&stopped, &HashMap::from([(id, &known)])).is_empty());

        let elsewhere = known_target(ZONE, "vm-hunt-medc", None);
        assert!(running_session_vms(&running, &HashMap::from([(id, &elsewhere)])).is_empty());
        assert!(running_session_vms(&running, &HashMap::new()).is_empty());
    }

    #[test]
    fn sessions_to_adopt_skips_known_sessions_and_vms_that_do_not_belong_to_their_session() {
        let known = HashSet::from([Uuid::parse_str(ID).unwrap()]);
        assert!(sessions_to_adopt(&[swf_session()], "acme-hunt", &known).is_empty());
        assert_eq!(list_session_vms(&[swf_session()], "acme-hunt").len(), 1);

        let listed = [
            SessionSummary { vm: "vm-hunt-medc".into(), ..swf_session() },
            SessionSummary { vm: "vm-hunt-s-ffffffff".into(), ..swf_session() },
            SessionSummary { id: "".into(), ..swf_session() },
            SessionSummary { id: "not-a-uuid".into(), ..swf_session() },
            SessionSummary { repo: "".into(), ..swf_session() },
            SessionSummary { repo: "../etc".into(), ..swf_session() },
        ];
        assert!(sessions_to_adopt(&listed, "acme-hunt", &HashSet::new()).is_empty());
        let other_region = SessionSummary { zone: "europe-west4-a".into(), ..swf_session() };
        assert_eq!(sessions_to_adopt(&[other_region], "acme-hunt", &HashSet::new())[0].vm.zone, "europe-west4-a");
        assert!(sessions_to_adopt(&[swf_session()], "Acme Hunt", &HashSet::new()).is_empty());
    }

    #[test]
    fn a_swf_session_without_title_is_named_after_its_issue() {
        let untitled = SessionSummary { title: " ".into(), ..swf_session() };
        assert_eq!(sessions_to_adopt(&[untitled], "acme-hunt", &HashSet::new())[0].title, "Issue #123 of acme/app");
        let without_issue = SessionSummary { title: "".into(), issue: Some(0), ..swf_session() };
        let adopted = sessions_to_adopt(&[without_issue], "acme-hunt", &HashSet::new());
        assert_eq!((adopted[0].title.as_str(), adopted[0].issue), ("Remote session of acme/app", None));
    }

    #[test]
    fn is_repository_key_accepts_owner_and_repo_only() {
        assert!(is_repository_key("unshoppable/app-framework"));
        assert!(is_repository_key("a_b/c.d"));
        for value in ["", "app", "/app", "acme/", "acme/app/extra", ".hidden/app", "acme/.git", "ac me/app"] {
            assert!(!is_repository_key(value), "{value}");
        }
    }

    #[test]
    fn matching_repository_compares_owner_and_repo_without_case() {
        let repositories = vec![
            (PathBuf::from("/src/other"), "acme/other".to_string()),
            (PathBuf::from("/src/app"), "Acme/App".to_string()),
        ];
        assert_eq!(matching_repository(&repositories, "acme/app"), Some(Path::new("/src/app")));
        assert_eq!(matching_repository(&repositories, "acme/missing"), None);
        assert_eq!(matching_repository(&[], "acme/app"), None);
    }

    #[tokio::test]
    async fn repository_keys_reads_the_origin_of_each_repository_once() {
        let dir = tempfile::tempdir().unwrap();
        let (with_origin, without_origin) = (dir.path().join("app"), dir.path().join("scratch"));
        for (path, origin) in [(&with_origin, Some("git@github.com:acme/app.git")), (&without_origin, None)] {
            std::fs::create_dir_all(path).unwrap();
            crate::git::run_git(path, &["init", "-q"]).await.unwrap();
            if let Some(origin) = origin {
                crate::git::run_git(path, &["remote", "add", "origin", origin]).await.unwrap();
            }
        }
        let paths = [with_origin.clone(), without_origin, with_origin.clone(), PathBuf::new(), dir.path().join("missing")];
        assert_eq!(repository_keys(&paths).await, vec![(with_origin, "acme/app".to_string())]);
    }

    #[test]
    fn parse_session_meta_reads_the_worktree_and_branch() {
        let meta =
            parse_session_meta(r#"{"repo":"acme/app","worktree":"/home/agent/app","createdAt":1,"branch":"feat/general/x"}"#).unwrap();
        assert_eq!(meta, SessionMeta { worktree: "/home/agent/app".into(), branch: Some("feat/general/x".into()) });
        assert_eq!(parse_session_meta(r#"{"worktree":"/srv/worktrees/x","branch":" "}"#).unwrap().branch, None);
        assert!(parse_session_meta(r#"{"worktree":"relative"}"#).is_err());
        assert!(parse_session_meta(r#"{"repo":"acme/app"}"#).is_err());
        assert!(parse_session_meta("not json").is_err());
    }
}
