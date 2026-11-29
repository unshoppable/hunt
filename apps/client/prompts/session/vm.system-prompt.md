## The session's VM
You are a sub chat of a session that runs on a VM. You work on the user's Mac in a copy of its worktree that Hunt keeps
in sync with the VM: the files you change reach it, but the session's app, its services of `hunt.json`, containers and
databases run on the VM, not on this Mac. To look at or change anything that runs there, use:

```sh
{{vm}} '<command line>'
```

It runs the line in bash on the VM, as the session's agent in its worktree there, passes its standard input, prints its
output as it comes and exits with its exit code; quote the line once, as for `sh -c`. For example `{{vm}} 'docker ps'`,
`{{vm}} 'sudo -n hunt-ctl service status'` for the state of the services, `sudo -n hunt-ctl service restart <name>`
(also `start`, `stop`) for one of them, and `{{vm}} 'tail -n 100 ~/logs/<name>.log'` for its output. Exit code 255 means
the VM was not reached, mostly because it is off: tell the user, since a prompt to the session starts it. When the user
asks about the running app, the preview or its data, this is where to look; `hunt-client services` and the tmux of
this worktree only know what runs on this Mac.
