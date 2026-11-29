//! `.hunt/vm`, the script through which an agent on this Mac runs a command line on the VM of its worktree's session:
//! a sub chat of a remote session works in the local worktree, while the session's app, services, containers and
//! databases run on the VM. The script is OpenSSH itself, so the command's output streams, its standard input passes
//! and its exit code comes back. Knows nothing about Tauri; `session/commands` writes the script as a local agent starts.

use std::path::{Path, PathBuf};

use super::ssh::Ssh;
use super::terminal::as_agent;
use super::RemoteTarget;
use crate::platform::shell::{shell_quote, write_if_changed};

/// The worktree's script, which the system prompt of a sub chat of a remote session names.
const WRAPPER_FILE: &str = ".hunt/vm";

/// Stands in the remote command for the base64 of the command line, which the script fills in at each call.
const ENCODED_PLACEHOLDER: &str = "HUNT_VM_COMMAND_BASE64";

/// The worktree's `.hunt/vm`.
pub fn wrapper_path(worktree: &Path) -> PathBuf {
    worktree.join(WRAPPER_FILE)
}

/// Writes `.hunt/vm` into the local worktree `worktree` of the remote session `target`; a current one stays untouched.
pub async fn prepare(worktree: &Path, target: &RemoteTarget, ssh_dir: &Path) -> Result<(), String> {
    let ssh = Ssh::open(&target.vm, ssh_dir).await?;
    let path = wrapper_path(worktree);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|error| format!("failed to create {}: {error}", dir.display()))?;
    }
    write_if_changed(&path, &wrapper_text(&ssh.joining_command(), &target.vm.instance, &target.worktree_path.to_string_lossy()), 0o755)
}

/// Removes the `.hunt/vm` of the local worktree `worktree`, whose session runs on no VM (any more).
pub fn remove(worktree: &Path) -> Result<(), String> {
    let path = wrapper_path(worktree);
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("failed to remove {}: {error}", path.display())),
    }
}

/// `.hunt/vm`: runs its arguments, joined to one command line, in bash on the VM `instance` as the user `agent` in the
/// folder `remote_worktree`, through `ssh_command` (`Ssh::joining_command`). The line travels as base64, whose
/// characters no shell on the way reads, so it needs no quoting beyond the caller's own. ssh's exit code 255 means the
/// VM was not reached.
fn wrapper_text(ssh_command: &str, instance: &str, remote_worktree: &str) -> String {
    let script = format!("cd {} && eval \"$(printf %s {ENCODED_PLACEHOLDER} | base64 -d)\"", shell_quote(remote_worktree));
    // The placeholder stands inside single quotes, which the replacement leaves for the script's variable.
    let remote = shell_quote(&as_agent(&["bash", "-c", &script])).replace(ENCODED_PLACEHOLDER, "'\"$encoded\"'");
    let instance = shell_quote(instance);
    format!(
        "#!/bin/sh\n\
         # Written by Hunt: runs a command line on the VM of this worktree's session, as its agent in its worktree there.\n\
         if [ $# -eq 0 ]; then\n  \
           echo \"usage: {WRAPPER_FILE} '<command line>'\" >&2\n  \
           exit 2\n\
         fi\n\
         encoded=$(printf '%s' \"$*\" | base64 | tr -d '\\n')\n\
         {ssh_command} {instance} {remote}\n\
         status=$?\n\
         if [ $status -eq 255 ]; then\n  \
           echo \"{WRAPPER_FILE}: ssh ended with 255: the VM \"{instance}\" was not reached (it may be off; the next prompt to its session in Hunt starts it), unless the command itself ended with 255\" >&2\n\
         fi\n\
         exit $status\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::process::Command;

    #[test]
    fn the_wrapper_sends_the_command_line_as_base64_to_the_agent_in_the_worktree() {
        let text = wrapper_text("ssh -T -o 'ControlPath=~/.ssh/hunt-%C'", "vm-hunt-s-ab12cd34", "/home/agent/work trees/app");
        assert!(text.starts_with("#!/bin/sh\n"), "{text}");
        assert!(text.contains(
            "\nssh -T -o 'ControlPath=~/.ssh/hunt-%C' vm-hunt-s-ab12cd34 \
             'sudo -n -iu agent bash -c '\\''cd '\\''\\'\\'''\\''/home/agent/work trees/app'\\''\\'\\'''\\'' && eval \"$(printf %s '\"$encoded\"' | base64 -d)\"'\\'''\n"
        ), "{text}");
    }

    /// Runs the wrapper with a fake `ssh` that runs the remote command here, with `sudo` reduced to the command it wraps.
    #[test]
    fn the_wrapper_runs_a_command_line_with_quotes_and_returns_its_output_and_exit_code() {
        let root = tempfile::tempdir().unwrap();
        let bin = root.path().join("bin");
        let remote_worktree = root.path().join("remote work");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::create_dir_all(&remote_worktree).unwrap();
        let executable = |name: &str, text: &str| {
            let path = bin.join(name);
            std::fs::write(&path, text).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path
        };
        // `ssh <instance> <command>` hands the command to the remote user's shell; `sudo -n -iu agent <words>` to the agent's.
        let ssh = executable("ssh", "#!/bin/sh\n[ \"$1\" = unreachable ] && exit 255\nexec sh -c \"$2\"\n");
        executable("sudo", "#!/bin/sh\nshift 3\nexec \"$@\"\n");
        let run = |instance: &str, args: &[&str]| {
            let wrapper = root.path().join(format!("vm-{instance}"));
            std::fs::write(&wrapper, wrapper_text(&shell_quote(&ssh.to_string_lossy()), instance, &remote_worktree.to_string_lossy())).unwrap();
            std::fs::set_permissions(&wrapper, std::fs::Permissions::from_mode(0o755)).unwrap();
            let path = format!("{}:{}", bin.display(), std::env::var("PATH").unwrap());
            let output = Command::new(&wrapper).args(args).env("PATH", path).output().unwrap();
            (output.status.code(), String::from_utf8_lossy(&output.stdout).into_owned(), String::from_utf8_lossy(&output.stderr).into_owned())
        };

        let (code, stdout, stderr) = run("vm-hunt", &[r#"basename "$PWD"; echo 'it'\''s' "a  b" $((1 + 2)) | tr a-z A-Z; exit 3"#]);
        assert_eq!((code, stdout.as_str(), stderr.as_str()), (Some(3), "remote work\nIT'S A  B 3\n", ""));
        let (code, stdout, _) = run("vm-hunt", &["echo", "two", "words"]);
        assert_eq!((code, stdout.as_str()), (Some(0), "two words\n"));
        let (code, _, stderr) = run("vm-hunt", &[]);
        assert_eq!(code, Some(2));
        assert!(stderr.contains("usage: .hunt/vm '<command line>'"), "{stderr}");
        let (code, _, stderr) = run("unreachable", &["true"]);
        assert_eq!(code, Some(255));
        assert!(stderr.contains("the VM unreachable was not reached"), "{stderr}");
    }

    #[test]
    fn remove_takes_the_wrapper_away_and_accepts_a_worktree_without_one() {
        let worktree = tempfile::tempdir().unwrap();
        assert_eq!(remove(worktree.path()), Ok(()));
        std::fs::create_dir_all(worktree.path().join(".hunt")).unwrap();
        std::fs::write(wrapper_path(worktree.path()), "").unwrap();
        assert_eq!(remove(worktree.path()), Ok(()));
        assert!(!wrapper_path(worktree.path()).exists());
    }
}
