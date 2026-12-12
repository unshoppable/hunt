<h3 align="center">
  <img src="apps/client/src-tauri/icons/icon.png" width="100" alt="Hunt logo"/><br/>
  <img src="docs/assets/transparent.png" height="30" width="0px"/>
  Hunt
  <img src="docs/assets/transparent.png" height="30" width="0px"/>
</h3>

<h6 align="center">
  <a href="#-features">Features</a>
  ·
  <a href="#install">Install</a>
  ·
  <a href="#-how-it-works">How it works</a>
  ·
  <a href="https://github.com/unshoppable/hunt/releases">Releases</a>
</h6>

<p align="center">
  <a href="https://github.com/unshoppable/hunt/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/unshoppable/hunt?style=for-the-badge&labelColor=363a4f&color=a6da95&logo=github&logoColor=cad3f5"></a>
  <a href="https://www.apple.com/macos"><img alt="macOS" src="https://img.shields.io/badge/platform-macOS-b7bdf8?style=for-the-badge&labelColor=363a4f&logo=apple&logoColor=cad3f5"></a>
  <a href="https://tauri.app"><img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-91d7e3?style=for-the-badge&labelColor=363a4f&logo=tauri&logoColor=cad3f5"></a>
  <a href="https://react.dev"><img alt="React 19" src="https://img.shields.io/badge/React-19-8aadf4?style=for-the-badge&labelColor=363a4f&logo=react&logoColor=cad3f5"></a>
  <a href="https://agentclientprotocol.com"><img alt="ACP" src="https://img.shields.io/badge/protocol-ACP-c6a0f6?style=for-the-badge&labelColor=363a4f"></a>
</p>

&nbsp;

<p align="center">
  A native desktop client for Claude Code. One git worktree per session, a built-in IDE, pull request reviews and a
  dependency graph of every change.
</p>

&nbsp;

### 🧭 What is Hunt?

Hunt wraps [Claude Code](https://claude.com/claude-code) in a desktop app built on the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP). The shell is Tauri 2 (Rust), the UI is React 19.

Every session runs in its own git worktree, so the changes of parallel sessions never mix; a session can instead run
in the repository's own checkout, where the changelist shows only what the session changed. Sub sessions share
their parent's worktree and are told apart by the files they touched. Around the chat sit the tools you need to
judge what the agent did: a changelist with diffs, a Monaco-based editor with a real language server, a GitHub pull
request review flow, a dependency graph of the change and an editor for the rules, skills and architectural
decision records that steer the agent.

&nbsp;

### ✨ Features

- **Isolated sessions.** Each session gets a `feat/general/<slug>-<id>` worktree; shelve, revert and commit per file.
  *Push* lands the commits on the branch the session's branch tracks, the base branch unless changed; a plain
  `git push` in the worktree lands there too.
- **Sub sessions.** Start a background agent in an existing worktree, or ask Claude about a selected diff range.
- **Change attribution.** Sessions sharing a worktree see only their own files; shared files carry a badge.
- **Built-in IDE.** Project tree, Monaco panes with tabs, breadcrumbs, go-to-declaration, usages, inlay hints and
  diagnostics from the TypeScript 7 language server, WebStorm-style semantic coloring and folder colors.
- **Live Edits tab.** Shows the files the agent changes while it changes them: one, two or four tiles, each with the
  changed lines of a file as unified diffs; the next file replaces the tile changed the longest ago.
- **Pull request reviews.** Pick an open PR, review its diff against the merge base, draft inline comments in the
  gutter and submit the review through `gh`.
- **Architecture diagrams.** The agent writes a dependency graph of the change to `.hunt/diagrams/dependencies.react-flow.json` and C4, state,
  ERD, process and freeform diagrams to `.hunt/diagrams/<type>.react-flow.json`; Hunt validates them and lays them out with ELK inside
  React Flow in its own style. A diagram flags itself as outdated when a file it was derived from changes. Shape
  diagrams are editable, can be saved into the repository, opened from there again ("Show in Architecture") and
  updated there.
- **Checks tab.** Runs the commands that `hunt.json` declares, such as lint, test and build, one by one or all at
  once, shows which pass and whether a result is outdated, and sends a failure to the agent.
- **Guardrails window.** Edit `CLAUDE.md`, `.claude/rules/*.md`, skills and ADRs in one place, with templates for
  new entries.
- **Native windows.** Editor, diff, guardrails and settings open as separate macOS windows that stay in sync.
  Usages, Go to File, Find in Files, sub chats, the rename preview, image views and the screenshot picker open as
  windows of their own too, which can be moved anywhere; the button in their title row or *Settings → Popups* puts
  them back into the app window.

&nbsp;

### 🚀 Getting started

#### Install

Download the latest DMG from the [releases page](https://github.com/unshoppable/hunt/releases/latest), open it and
drag Hunt into Applications. Hunt ships for Apple Silicon only.
The app is not signed yet: on first launch right-click it and choose *Open*, or run `xattr -cr /Applications/Hunt.app`.

#### Update

Hunt checks the releases page once per launch and shows a dot on the gear button when a newer version exists.
*Settings → Updates* downloads and installs it; the new version runs after *Restart now* or the next launch.

#### Requirements

- macOS
- Node 24 and npm 11 (the root `package.json` pins the exact versions for [Volta](https://volta.sh)) and a Rust
  toolchain (`rustup`)
- A Claude Code login (`claude /login`); the agent runs under your subscription
- Optional: the `gh` CLI, logged in, for pull request reviews
- Optional: WebStorm via JetBrains Toolbox, for "Open in WebStorm"

#### Run

```sh
npm install
npm run start:client
```

`npm run start:client` runs `nx run client:dev`: `tauri dev` in `apps/client`, which starts Vite first.
`npm run tauri -- <args>` runs any other Tauri CLI command there. After the checkout moved to another folder, `tauri
dev` fails on cached absolute paths ("failed to read plugin permissions") until `cargo clean` in
`apps/client/src-tauri`.

#### Verify

```sh
npm run check                            # tsc, eslint, vitest and cargo test of every project
npx nx affected -t lint test test-rust   # the same for the projects a change touches
npx nx run session:test                  # one target of one project
```

#### Release

```sh
npm run tauri -- build --bundles dmg   # local DMG in apps/client/src-tauri/target/release/bundle/dmg/
```

Every push to `master` runs [`ci-release.yml`](.github/workflows/ci-release.yml), as in app-framework. `nx release`
derives the next version of each app from the Conventional Commits that touch it (`feat` → minor, `fix`/`perf` →
patch, `!` or `BREAKING CHANGE` → major), independently per app: it writes the version into the app's `package.json`
(`apps/client/src-tauri/tauri.conf.json` reads `apps/client/package.json`) and a `CHANGELOG.md`, commits
`chore(release): …` and tags `<app>@<version>`. A release commit then

- deploys the VM apps (`gateway`, `session`) affected since the commit the VMs run, the tag `deployed/prod`
  ([`ci-nx-affected-deploy.yml`](.github/workflows/ci-nx-affected-deploy.yml),
  [`ci-build-and-deploy.yml`](.github/workflows/ci-build-and-deploy.yml)), and moves the tag; a deploy that fails with
  IAP `4003 failed to connect to backend` found the gateway VM stopped, which the deployer may not start;
- publishes the session release when it got a `session@<version>` tag
  ([`ci-publish-session.yml`](.github/workflows/ci-publish-session.yml), also `workflow_dispatch`): the built release
  (`dist/apps/session`) as the asset `session.tar.gz` on the GitHub Release `session@<version>`, never marked latest;
- builds the image new session VMs boot from, family `img-hunt-session`, out of the newest of these releases
  ([`ci-session-image.yml`](.github/workflows/ci-session-image.yml), also `workflow_dispatch`): as `sa-image-hunt`
  (Workload Identity Federation, master only) it creates a build VM from the session VM template in the first session
  zone with capacity; the VM's base setup, which the infrastructure repository keeps in the project metadata,
  downloads the asset, runs its `hunt-ctl install-tools`, cleans the disk and powers the VM off, and the job takes the
  image from its disk. Nobody logs in to that VM. Session VMs still run `install-tools` on every connect, which skips
  tools at their version;
- publishes the desktop app when it got a `client@<version>` tag
  ([`ci-publish-client.yml`](.github/workflows/ci-publish-client.yml)): the Apple Silicon DMG plus the updater
  artifacts (`Hunt.app.tar.gz`, its `.sig` and `latest.json`) on the GitHub Release `client@<version>`, published as
  the latest once the build is green. Publishing is what makes running installs offer the update: the in-app updater
  reads `latest.json` of the latest *published* release. The gateway release gets no GitHub Release.

`npx nx release --skip-publish --dry-run` shows what the next run would do. Pull requests run
[`ci-pull-request.yml`](.github/workflows/ci-pull-request.yml): `nx affected` lint, test and build (each test after `tsc`),
and the Rust tests on macOS.

The updater artifacts are signed with the key whose public half is in `apps/client/src-tauri/tauri.conf.json`
(`plugins.updater.pubkey`); the workflow reads the private key from the repository secrets `TAURI_SIGNING_PRIVATE_KEY`
and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Moving `deployed/prod` and creating and publishing the GitHub Release take
the token of the release GitHub App, from the secrets `RELEASE_APP_ID` and `RELEASE_APP_PRIVATE_KEY` (permissions
Contents and Workflows, read and write, installed on this repository), as in app-framework: `GITHUB_TOKEN` may not move a
ref across commits that change workflow files. A local build only produces them with the same two variables set and
`apps/client/src-tauri/tauri.release.conf.json` as an extra config
(`npm run tauri -- build --config src-tauri/tauri.release.conf.json`, relative to `apps/client`). Losing the key means
shipping a new key with a DMG that users install by hand.

See [CLAUDE.md](CLAUDE.md) for the conventions contributors and coding agents follow in this repository.

&nbsp;

### 🧩 How it works

#### Sessions and the agent

`apps/client/src-tauri/src/agent/acp/` spawns `@agentclientprotocol/claude-agent-acp` per session and forwards every
`session/update` to the UI as the `acp:update` event; permission requests become `acp:permission`, and one the agent
withdraws with `$/cancel_request` becomes `acp:permission-withdrawn`, which removes it from the chat.
A prompt sent while a turn runs goes into that turn, as in Claude Code's terminal: the agent takes it in between the
turn's tool calls (`_session/steering`, `agent/acp/steering.rs`, `steersPrompt` in `src/chat/chat.store-slice.ts`). It
queues for the end of the turn instead while the agent starts, the session moves, Hunt runs a turn of its own or a
prompt is queued already, for `/clear` and `/remote-control`, and with an agent or relay that cannot steer; ⌃↩ still
stops the turn and sends the prompt at once.
The adapter answers `/remote-control` itself and refuses it while Claude works, also in a turn Claude Code runs on its
own; `run_turn` sends it again every two seconds until the adapter takes it (`agent/acp/remote_control.rs`).
A local agent starts with `CLAUDE_CODE_ENABLE_CFC=1`, so it drives the user's own Chrome through Claude in Chrome when
the extension is installed and Claude Code runs with the login of `claude /login`; with another account picked in Hunt
(`CLAUDE_CODE_OAUTH_TOKEN`), Claude Code leaves Claude in Chrome off.

Subagents (Agent/Task tool) run as native subagent sessions of the adapter (`clientCapabilities.subagents`): each one
is a child session whose updates carry its own session ID, announced on its parent with `subagent_spawned` and ended
with `subagent_state_update`. `agent/acp/subagents.rs` turns both, and the `task_progress`/`task_notification` SDK
messages the adapter forwards as `_claude/sdkMessage`, into the protocol's `subagent_update` with Hunt's
`_meta.hunt.subagent` (state, prompt, usage); a load replays each child's history, whose usage it reads from
`<session>/subagents/agent-<id>.jsonl`. A child's output runs no turn of the session. The chat (`reduceChat` in
`src/chat/chat-reducer.utils.ts`) routes a child's updates into its own `SubagentChat` and puts a card into its parent's
chat; the agent strip below the session summary (`src/chat/subagents/`) switches the chat between the main agent and
each subagent, with their tokens (a subagent's last request, as Claude Code counts them). The composer always writes to
the main agent. The relay of a remote session passes the same traffic through (`apps/session/src/relay/subagent-sessions.domain.ts`).

#### Local browser

Every local session has a Google Chrome of its own, in a window of its own, which its agent drives through Playwright
MCP, as an agent on a session VM drives its Chromium (`apps/client/src-tauri/src/agent/browser.rs`). Two sessions never share
a Chrome, since Playwright MCP takes over every tab of the Chrome it connects to. A remote session has such a Chrome
too, for the user alone: "Browser" opens the preview URLs of its VM's frontend services in it, with the review widget
and its screenshots as below, while its agent stays on the VM's Chromium (the *Desktop* tab).

- **Agent side**: the agent starts with the MCP server `playwright`, the wrapper `apps/client/scripts/browserMcp.mjs`,
  run by the `node` on the PATH with the session's CDP port (reserved at the agent's start) and the control socket of
  this Hunt process in `HUNT_CONTROL_SOCKET` (see "Steering the UI", `agent/acp/connection.rs`). The wrapper runs
  `@playwright/mcp --cdp-endpoint` on that port and writes its output files to a temp folder per session, not into the
  worktree. `apps/client/prompts/session/browser.system-prompt.md` points the agent at these tools for the app it works on.
- **On demand**: Chrome starts with the agent's first browser tool call (the wrapper sends
  `{"type":"openBrowser","session":"<session id>"}` to the control socket and waits for `{"ok":true}`) or with
  "Browser" beside the inspector's Terminal tab
  (`browser_open`), which also brings a running Chrome's window to the front.
- **App tabs**: "Browser" can always be clicked; its tooltip names the services of the worktree's `hunt.json` marked
  `"frontend": true` that accept connections on their `port` (`agent/app_pages.rs`, polled every 5 s by
  `browser_pages`). A sub session of a remote session gets the previews of that session's VM. A click opens a tab at
  `http://localhost:<port>` (`https://` with `tls`) for each such service whose origin no tab shows yet: a new Chrome
  starts with them, a running one gets them over CDP (`Target.setDiscoverTargets` keeps each tab's URL), an empty tab
  is reused. For a remote session the services are those of its preview that answer on the VM (`preview_status` marks
  the frontend services of the worktree's hunt.json), each at its preview URL; the widget the review server adds to
  such a page finds the injected one and does nothing.
- **Profile per repository**: a new Chrome gets a copy of the repository's profile (`<app data>/browser/<repo hash>/
  profile`) in `<app data>/browser/sessions/<session id>`, without Chrome's locks and caches (the scripts and Cache
  storage of its service workers stay: without them the extensions' workers never start), so the sign-ins made in
  an earlier session of the repository are there. When the Chrome ends (its agent or session stops, Hunt quits, or the
  user quits Chrome), its copy replaces the repository's profile; `/clear` restarts the agent and leaves the Chrome
  open (`LiveSession::restart`), and the new agent's Playwright MCP connects to it on the same port; the session whose Chrome closed last wins. A Chrome
  that outlives its Hunt process (a crash, a restart of `tauri dev`) keeps its sign-ins too: the next Hunt ends it at
  its start and lets its copy replace the repository's profile (`recover_leftovers`, skipping a Chrome another Hunt
  process runs), and "Browser" does the same for the session before it starts a new Chrome. Hunt is not attached to
  such a Chrome, so its pages would report annotations through the VM, without a screenshot.
- **Review widget**: Hunt watches the Chrome's pages over CDP (`Target.setDiscoverTargets`) and attaches only to those
  that show an app of the session (`is_app_page`: a page this Mac serves, or an origin "Browser" opened, such as a
  preview host), detaching again while such a tab shows something else, such as the Google sign-in in front of a
  preview. Every other page, extension window and worker stays untouched: an attached debugger breaks a sign-in with a
  passkey and the windows of extensions. To an attached page Hunt adds the binding
  `__huntReview` and injects the review widget (`apps/client/src-tauri/resources/review.js`, built by
  `client:review-widget` from `apps/session/src/review/review-widget.main.ts`) before the page's own scripts. The widget hands an
  annotation to the binding instead of posting it; Hunt checks it like the review server does, gives it an ID and a time,
  captures the picked element with 8 px around it (`Page.getLayoutMetrics`, then `Page.captureScreenshot` clipped to the
  viewport; without an image after an error, a closed tab or 2 s), writes the PNG to
  `<app data>/annotations/<session id>/<annotation id>.png` (deleted with the session), sets its path as `screenshotPath`
  and emits `review:annotation`, so it lands as a chip above the session's composer as on a VM (see "Remote sessions").
  Neither the page nor a VM can set `screenshotPath`. Through the binding the widget also asks for the sessions an
  annotation can go to (`review_sessions` in `session/commands/browser.rs`: the main session of the Chrome's worktree
  and its sub sessions; Hunt answers through the page's `__huntReviewSessions`) and lists them in a dropdown below
  "New sub session", which starts at the session the Chrome belongs to. "Send" hands the annotation to the chosen
  session as a prompt of its own at once (queued or steered like a prompt typed while a turn runs); "Add to session" in
  the menu of the chevron beside it puts it above that session's composer instead. The choice travels with the
  annotation as `delivery`; Hunt takes a session the list does not hold as the Chrome's own and emits the event with
  `sends` and `createsSubSession`. The main window alone carries those out (`deliverAnnotation` in
  `chat/chat.store-slice.ts`), so the prompt is sent once: a new sub session starts with the parent's agent setup and
  the annotation as its first prompt, or with the annotation above its composer.
- **Screenshot tool**: on a page with the binding the widget shows a second button, "Screenshot" (a copy of the widget
  that mounted before Hunt attached, as the review server's on a preview host does, shows it once Hunt's copy runs into
  its guard). A drag selects an area of the viewport like ⇧⌘4; a pen and text notes in four colours mark it up on the
  page itself (undo with the button or ⌘Z; Enter ends a note, ⇧Enter starts its next line), and the comment box, which
  moves with a drag of its tool row, hands it over, with a comment or without. The widget reports a region
  (`kind: "region"`: the rect, the smallest element around it with its source location or component, the notes as
  `text`), takes its own controls off the page and leaves the marks; Hunt captures exactly the rect, so the marks are in
  the PNG, and tells the page through `__huntReviewCaptured` whether it did (`deliverRegion` in
  `apps/session/src/review/annotation-delivery.utils.ts`; the widget waits 3 s, then shows its controls again with the
  reason). A region Hunt could not capture is dropped instead of reported without its picture. The prompt names it as
  `- Region: …` with its notes (`formatAnnotation`); a region without a comment shows as "Screenshot" in the chip, the
  card and the title of a new sub session. A browser Hunt is not attached to has no "Screenshot" button, and the review
  server takes no region, since nobody could capture it there.

Claude in Chrome stays available next to it, with the user's own Chrome and sign-ins: the prompt sends the agent there
for every site other than the app it works on, and to Playwright when Claude in Chrome is off.

A session starts in the start view of the chat pane ("New" in the sidebar), which preselects the repository used
last. Choosing a repository there, from the folder dialog or the list of recently used ones, creates the session right
away, so the sidebar lists it and the diff, editor and graph panes work before anything was asked; such a session is
titled after its repository until its first prompt names it (`rename_session`). With the preselected repository the
first prompt creates the session and titles it. The view's header has "PR review" and "Remote sessions": each replaces
the view's body with a list in the chat pane (no popover), of the repository's open pull requests or of the session
VMs the gateway lists; choosing a pull request starts a review session on its branch, choosing a remote session shows
it, adopting it first when this Mac does not know it (`apps/client/src/sessions/PullRequestList.tsx`,
`SessionVmList.tsx`, `list_session_vms`). The bar under the composer picks the workspace (a worktree or the
repository's checkout) and the base branch; choosing a base branch starts the worktree session off it right away,
without a prompt, titled after the repository like one started by choosing a repository; text typed into the prompt
box but not sent stays unsent in the new session's box, whichever pick started it. The branch menu's "New branch…" names a branch the session creates instead
of the generated one (`newBranch` of `create_session`, checked by `sessions/new-branch.utils.ts` and `git::ensure_new_branch`):
off the base in a worktree, or at the checkout's own branch, which the checkout switches to. Such a branch is the
session's base like a reviewed pull request's: a push lands on it under its own name and deleting the session keeps it.

The sidebar groups the sessions by repository, each group under a heading with the repository's name
(`groupSessions` in `apps/client/src/sessions/session-labels.utils.ts`): groups in alphabetical order, inside a group the
sessions in creation order, each followed by its sub sessions. A session's row shows its title, its branch and the
branch on origin a push lands on, with the pull request or issue it works on as a badge. A right click on a session
offers "Change Push Target…", the Git tab's dialog.

The mark of a session in the sidebar (`apps/client/src/sessions/SessionMark.tsx`) shows what its agent is up to: an arc
runs around it while a turn runs; it turns amber with a `?` badge when the agent ended its turn with a question
(`hasPendingQuestion` in `src/chat/chat.store-slice.ts`: the chat is idle and its last item is an agent message that asks one,
so the state ends by itself once the user's answer follows and holds for a remote session's replayed conversation
too); it turns green when a turn finished while another session was active and the user has not opened the session
since. While the user does not look at a session (it is not the active one, or the main window has no focus), the
main window also sends a macOS notification when its agent ends a turn (with a reply, a question or a failure) or asks
for a permission (`useSessionNotifications` in `src/sessions/session-notifications.hook.ts`, the steps in
`statusNotification` of `session-notification.utils.ts`). The agent marks a question explicitly by ending its reply with `<!-- hunt:question -->` (`hasQuestionMarker`
in `libs/domain/src/shared/question.utils.ts`, which the relay uses as well); `libs/domain/prompts/question.system-prompt.md` tells it so and is part of every
session's system prompt, local and remote. The marker stands in for `AskUserQuestion`, which the ACP adapter disables
unless the client advertises `elicitation.form`, which Hunt does not. A last paragraph ending with a question mark
remains the fallback
(`endsWithQuestion`). The marker is hidden in the chat like the guardrail marker and dropped from the transcript the
guardrail agent gets. The chat pane shows the state as well: a "Question" chip in its header and a note under the
messages (`ChatPanel.tsx`). A reply that asks several questions carries answer fields (`src/chat/question/`): one
under each item of the numbered list it ends with, which the question prompt asks the agent to write several open
points as (`findQuestionItems` in `question-items.utils.ts`: the last top-level numbered list of at least two items,
followed by at most the closing question); a single question has none. "Send answers" in the note, or ⌘Enter in a
field, sends what the user wrote as one prompt, each answer led by its item's number (`composeAnswers`); the prompt
box answers as before.
The button beside a field opens a sub chat about that question (`useQuestionChat`), whose agent gets the question and
the conversation as its task; what the field holds goes there as the first message. The answers being written live in
`question-answers.store.ts` until they are sent. At its start Hunt loads the chat of every session (`loadAllChats` in `src/sessions/session.store-slice.ts`),
so every mark shows its state before the session is opened: it starts the agent of every local session, sub sessions
included, and rebuilds the chat of an agent that already runs. A remote session is connected only when it is opened,
since a connect would wake its VM and keep it awake; until then its mark shows what the relay on its VM reports through
the status channel (see "Remote sessions"), live while the VM runs and as last reported while it is suspended, and the
agent state the gateway recorded (`remote.agent`) where no relay reported yet (`src/sessions/session-mark-state.utils.ts`). Opening it
attaches to its relay, whose agent kept running while Hunt was closed ("Connecting to the agent on the VM…"); only a
relay that does not run, or one that runs with another Claude account than the one picked now and no turn, starts anew.

A sub session is a fresh agent session in the worktree of an existing session. "sub session" on a session in the
sidebar starts one with a title; selecting text on the right side of a diff and choosing "Ask Claude about
selection" in the context menu starts one as a sub chat with the selected lines in its system prompt. Sub sessions
run in the background, are listed under their parent in the sidebar and are removed together with it; those of a remote
session run on this Mac as well, in the session's local worktree (see *Remote sessions*). Every code
view of the worktree marks the first line of such a selection with a button right of the line number that reopens the
sub chat in its popover; the sub session's chat pane offers "Open in editor" for the selected lines.

The "Agent" page of the settings dialog holds what Hunt tells the agent on its own: the language of every output
Hunt asks for itself (session summaries and titles in `apps/client/src-tauri/src/session/summary.rs`, the dependency
graph), German by default, and the system prompt addition of every new session, by default the response-style
instructions in `apps/client/prompts/session/response-style.system-prompt.md` (plain language for software engineers). The frontend pushes
both to `apps/client/src-tauri/src/platform/preferences.rs` at start and on change; `apps/client/src-tauri/src/agent/acp/connection.rs`
appends the prompt and the selection context of a sub session to Claude Code's system prompt via the ACP `systemPrompt`
meta; the diagram instructions go only to the diagram agent (see "Architecture diagrams").

#### Steering the UI

The processes of a local agent steer this Hunt through its control socket, `<app data>/control/hunt-<pid>.sock` (one
per Hunt process, since a `tauri dev` beside the installed app shares the app data folder; mode 0600, folder 0700),
whose path the agent and its Playwright MCP wrapper get in `HUNT_CONTROL_SOCKET` (`apps/client/src-tauri/src/platform/control.rs`).
Each connection carries one JSON line of at most 4096 bytes and one answer, `{"ok":true}`, `{"ok":true,"result":…}` or
`{"error":"…"}`: `{"type":"openBrowser",…}` opens the session's Chrome, `{"type":"ui","session":…,"command":…}` runs a
command of `hunt-client`.

- **`hunt-client`**: `apps/client/scripts/huntClient.mjs`, which the agent runs through the worktree's
  `.hunt/hunt-client` (written when the agent starts, like `.hunt/tmux`) and which
  `apps/client/prompts/session/client.system-prompt.md` names, each for the agent's own session (`HUNT_SESSION_ID`) unless
  `--session` names another; `--help` lists them. It prints a command's result on stdout, a string as it is and
  anything else as JSON.
  - *Read*: `state` reports the tab the inspector shows (the Diff tab when the session lacks the remembered one) with
    that tab's state. `<tab>` reports one tab: `graph` (diagram type or repository file, hidden ERD tables with their
    change marks, excluded files, filter, whether the shown diagram is generating and its error), `diff`, `git`,
    `editor`, `pull-request`, `desktop`, `checks` (the checks of hunt.json with their last runs, a failed one with the end
    of its output, and the selected check), `terminal` and `factory`. `services` reports the services of hunt.json of a
    local session with their state, port, whether something listens there and the log of their window.
  - *Show*: `show`, `tab <name>`, `open file <path>` (`--line`, `--match` finds the line by its text, `--column`,
    `--window`), `open diff <path>`, `open settings [--page <page>]`, `open guardrails` and `open browser`.
  - *Set*: `<tab> <verb>` changes the view state of one tab and shows it: `graph type|file|tables|files|filter`,
    `diff select|subtab|scope|globs|view|lines|mode|collapse|check`, `git filter|select|select-file`,
    `editor close|activate|back|forward|reveal`, `checks select`, `terminal select`, `factory select`. The command
    object is `{"name":"<tab>","action":{…}}` (`src/control/tab-commands.utils.ts`); the view state it sets lives in
    stores (`useSessionViewStore`, `useSettingsStore`, `useIdeStore`), so it holds also for a session whose panel is
    not mounted.
  - *Act*: `checks run [<name>]` starts one or every check and, unless `--no-wait`, asks for `checks` every 2 s until
    those ended; `checks stop [<name>]` stops one or all. `services start [<name>]` starts one or every service of a
    local session and, unless `--no-wait`, asks for `services` every 2 s until each listens on its port or ended, at
    most 5 minutes; `services stop <name>` stops one. `graph generate [--instructions <text>]` generates the shown
    diagram and, unless `--no-wait`, asks for `graph` every 2 s until it is written, at most 15 minutes.
    `desktop reconnect`, `terminal new|rerun` and `factory refresh` do what their buttons do. Nothing commits, pushes,
    reverts, shelves, deletes or posts to GitHub.
- **Main window**: Rust passes the command on unchecked as `control:command` to the window `main`
  (`session/commands/control.rs`) and waits up to 15 s for `answer_control_command`. `useControlCommands`
  (`apps/client/src/control/`) checks it and runs it with the functions the UI uses itself, since every window and tab
  is opened from the main window.
- **No VM**: an agent on a session VM gets neither the variable nor the wrapper (`.hunt/` does not sync), so it cannot
  reach the Mac's Hunt.

#### Worktrees and changes

`apps/client/src-tauri/src/git/git.rs` creates `feat/general/<slug>-<id>` worktrees under the app data directory (the
`<type>/<scope>/<name>` form repositories check branch names against; a pull request review works on the pull
request's own branch, a session the user named a branch for on that one), lists their changes against the session's diff base (`HEAD`, or the merge base of a reviewed
pull request) and supports shelving and reverting them. The changelist's *Push* (`push_branch`) pushes `HEAD` to the
branch on `origin` the worktree's branch tracks, else to one of its own name (`push_target` in `session/commands/mod.rs`:
the base branch, a reviewed pull request's branch, the checkout's upstream), after a rebase onto it when it moved on;
a plain `git push` in a session's worktree goes to the same branch (`git::configure_push`: `push.default=upstream`
and `push.autoSetupRemote` in the worktree's own config); a conflict aborts the rebase and names the files. A first prompt that starts with the URL of a GitHub
issue or pull request titles the session `#<number> <title>` (`issueFromPrompt`, `issue_title` via `gh`).

A new worktree has none of the repository's ignored files either, which is where a service's `.env.private` lives. Each
service of the repository's `hunt.json` names the ones it needs as glob patterns under `worktreeInclude`
(`"worktreeInclude": ["apps/med/.env.private"]`; the contract below), and `apps/client/src-tauri/src/git/private_files.rs`
copies the matching ignored files of the repository's own checkout into every worktree Hunt creates, for a new session,
an adopted remote session and a retrieved one, files inside ignored folders included and `node_modules` left out; a file
the worktree has already stays. Claude Code and Conductor read the same kind of list from `.worktreeinclude`.

A new worktree has no `node_modules`, so `apps/client/src-tauri/src/session/dependencies.rs` prepares it in the
background: when the repository has an installed `node_modules`, it is cloned with one APFS `clonefile` call
(copy-on-write, seconds instead of minutes, no extra disk space); when the worktree's lockfile differs from the
repository's, or there is nothing to clone, the package manager the lockfile belongs to (npm, pnpm, yarn or bun)
installs on top. The editor shows the progress above its panes and the language server restarts once the modules exist.

Sessions sharing a worktree tell their changes apart by file: `apps/client/src-tauri/src/session/attribution.rs`
snapshots the worktree (`git write-tree` through a scratch index) when a tool call that may write starts and finishes,
and records the paths that differ as touched by that session. The changelist of a shared worktree shows only the
session's own files by default ("Show all" lifts the filter); a sub session's own files include those of its parent, so
it sees the parent's changelist plus its own and hides only sibling sub sessions. Unattributed changes count as the
top-level session's; files other sessions touched carry those sessions' marks. Committing, shelving or reverting a file
clears its attribution.

The changelist follows the disk: `apps/client/src-tauri/src/session/worktree_watch.rs` watches every live session's
worktree and the reflog of its `HEAD`, and after a change made outside Hunt — an editor, a terminal, another agent, a
commit or checkout — every session of that worktree reloads its changes (`worktree:changed`). Hunt's own folders and
paths git ignores stay silent, so a build does not reload the changelist. A worktree has one recursive file watch
(`apps/client/src-tauri/src/git/worktree_watcher.rs`), shared by its sessions and its language servers. The event names
the changed paths (at most 1000; none when the watcher lost track or `HEAD` moved, and then everything counts as
changed), so the project tree lists again only the folders whose entries changed and the editor reloads only the
documents of those paths.

Every snapshot that differs from the previous one also goes into the worktree's edit log with the session that made
the difference. Log and snapshot objects live in Hunt's app data (`edit-log/<id>/`, objects written through
`GIT_OBJECT_DIRECTORY` with the repository's objects as alternates), never in the repository, and are deleted with
the last session of the worktree. For a file other sessions changed too, the diff offers "All changes" and "This
session": the latter replays the file's versions from the log (`apps/client/src/diff/own-changes.utils.ts`) and shows,
read-only, only the lines the session and its parent changed.

#### Git log

The Git tab after Diff is the worktree's history, laid out like IntelliJ's log: the branch tree on the left (Local,
Remote and Tags, nested by the slashes in their names; a click shows one ref's history from the top with its head
selected, a second click every ref again, a double click keeps it shown), the commits in the middle with the graph, the branch and tag chips, author and date, and on the right the
files of the selected commit as a folder tree, its message, author, committer, refs and containing branches, and the
read-only diff of the selected file against the commit's first parent. The log pages through `git log --date-order`
500 commits at a time (`git_log`, `apps/client/src-tauri/src/git/git.rs`). The text field filters while typing: it keeps
the commits whose message contains the text, ignoring case, or whose hash starts with it, and rewrites each parent to
the nearest match on its first-parent line, so the graph still joins the matches. Commits no remote has yet carry an
arrow. `apps/client/src/git/commit-graph.utils.ts` lays the
lanes out from the parent lists, `CommitLog.tsx` renders only the visible rows, and the log reloads after every turn
of the agent and every local write. The log opens on the session's branch, which the tree marks with the branch its
push lands on (`→ master`). A right click on a branch opens its menu (`src/git/branch-actions.utils.ts`): rebase the
checked-out branch onto it or merge it in (a conflict aborts and names the files), compare the session with it
("Compare '<branch>' with '<other>'", or "Compare with Branch…" on the checked-out branch, which asks for the other one, sets the session's diff base to the commit the branch points at now, so the
changelist lists every difference to it, as after a soft reset to it), update it (the session's branch is
rebased onto the branch its push lands on, as the push does first; another local branch is fast-forwarded from its
upstream), push, rename and delete it (a branch with commits no other branch has only after a confirmation), and for
a remote branch fetch it or delete it on `origin`. A right click on a commit offers "Reset Current Branch to Here…", WebStorm's dialog
with Soft, Mixed, Hard and Keep (`git_reset`). A rebase, merge or update of a remote session's branch moves the
branch on its VM to the new commit, as the rebase before a push does; a reset repeats there in its mode
(`remote::commit::reset_vm_head`), so index and files on the VM change as they did here. The push target is the upstream of the session's
branch (`branch.<name>.merge`, set to the base branch when the session is created and changed with "Change push
target…", which also creates a branch `origin` lacks at the commit of the branch pushed to so far), so it travels
with the branch: the handoff copies it to the VM (`hunt-ctl prepare --upstream`), a change is written on both sides,
and every connect takes over what the VM records (`sync::take_over_vm_push_target`), so a Hunt that continues a
session another one handed off pushes where that one meant to. The upstream is the only place that names it: the
session list reads it into `pushTarget` (the window reads it again when it comes back to the front), and `baseRef`
only names what the session was created from. Without an active session the tab shows the repository checkout picked
in the start view (`GitScope` of kind `repo`); there "Checkout" is enabled and diffs render with `SplitDiffView`.

#### Pull request reviews

`apps/client/src-tauri/src/github/github.rs` lists the open pull requests of a repository and reads one with its conversation
through the `gh` CLI. The "PR review" button of the new-session view (`apps/client/src/sessions/PullRequestList.tsx`)
lists them in the chat pane with a search box; picking one starts the session right away, without a prompt: a worktree on the pull
request's own branch, titled after the pull request, with the pull request and the merge base with its target branch
stored in the session (`pullRequest` and `diffBase` in `sessions.json`). The worktree checks the local branch of that
name out, or creates it to track the branch on its remote; it fails when another worktree, the repository's checkout
included, has the branch checked out already. Deleting the session deletes the branch only when Hunt created it
(`keepsBranch` in `sessions.json` is set otherwise).

The changelist of such a session compares against that merge base, so it lists the pull request's changes, and its
"Submit review…" button posts a comment, approval or change request through `gh pr review`. The "PR Description" tab
(`apps/client/src/review/`) renders the pull request's description, comments and reviews like GitHub's conversation
view. In its code views hovering a line shows GitHub's "+" in the gutter (`apps/client/src/review/add-comment-glyph.monaco.ts`);
a click opens a comment box under the line, and drafted comments stay there as cards
(`apps/client/src/review/ReviewCommentZones.tsx`, stored as `reviewComments` in `sessions.json`) until the review goes
out. A draft on a line of a diff hunk (blue "+") is posted inline through the REST API
(`apps/client/src-tauri/src/session/review.rs`); a draft elsewhere (grey "+") becomes a note in the review summary with
the commented lines as a code block. "Comment on file" in the header of the diff views drafts a comment on the whole
file, shown above its first line; GitHub's REST API cannot take those with a review, so the review is then created
pending, gets them through GraphQL and is submitted there (`apps/client/src-tauri/src/github/github.rs`). The review threads
already on GitHub show as cards under their lines as well, with the avatar of whoever opened them before the lines and
every reply below; resolved threads stay collapsed. They are loaded through GraphQL (`list_review_threads`) into
`apps/client/src/review/review-threads.store.ts` when a file shows and they are older than 30 seconds, and right after a review
was submitted. A draft's card carries the avatar of the account `gh` is logged in as. Every card ends in GitHub's "Write
a reply". A reply is drafted like a comment ("Start a review" / "Add review comment", stored with `replyTo`) and shows
as "Pending" in its card until the review goes out: a reply to a draft joins the thread that draft opens (or its note),
a reply to a thread on GitHub is added to the pending review through GraphQL. While nothing is drafted, "Add single
comment" posts a reply to a GitHub thread right away. "Resolve conversation" resolves a GitHub thread (or unresolves it)
at once; a reply whose thread is gone keeps a card of its own.

#### Editor

The "Editor" tab is a small built-in IDE for the worktree: a lazily listed project tree
(`apps/client/src-tauri/src/ide/workspace.rs`) and Monaco editor panes with tabs and a symbol breadcrumb
(`apps/client/src/ide/`). A row's context menu creates a folder next to it (`create_dir`) and renames the file or folder with its
usages (⇧F6, `apps/client/src/ide/project-tree/RenamePathDialog.tsx`): tsgo's `workspace/willRenameFiles` rewrites the import
specifiers, the old path as text in every file is found like a rename's text occurrences, and after the move (`move_path`) the
open tabs, the documents and the folder colors follow the new path. A folder's context menu marks it with a color that tints it and everything below it, like
WebStorm's file colors; marks are kept per repository in `apps/client/src/ide/project-tree/folder-colors.store.ts`. Files live as
`file://<worktree>/…` models. Like an IDE's editors, every window shares one document per file: the backend holds its
text and saved state (`apps/client/src-tauri/src/ide/documents.rs`), each window's model is a replica
(`apps/client/src/ide/documents/documents.service.ts`), so an edit, the unsaved mark and a save show in every window at once. Closing a
tab or a window keeps unsaved edits: the backend holds them until a save or a rollback, and the project tree and the
change list mark the file with a blue dot. A save writes atomically (temp file and rename, `apps/client/src-tauri/src/ide/disk_file.rs`)
and never silently overwrites a file that changed on disk under unsaved edits: ⌘S asks once whether to overwrite all such files.
The editor refuses files above 50 MB before reading them and binary files (a NUL byte in the first 8000 bytes, or no
valid UTF-8; `apps/client/src-tauri/src/ide/workspace.rs`); a document longer than 5 MB (5 Mi UTF-16 code units) opens
without language servers.

*Annotate with Git Blame* in the editor's context menu, which also opens on a right click in the gutter, shows the day
and the author of each line's commit left of the line numbers (`apps/client/src/ide/blame/`, `blame_file`); the hover
names the commit, a click shows it in the Git tab, and *Close Annotations* hides them again. The blame is of the
editor's text (`git blame --contents -`), so unsaved lines show no commit.

Hover, inlay hints, diagnostics, the breadcrumb, go-to-declaration and usages come from the TypeScript 7 language
server (`tsgo --lsp`, from the worktree's `node_modules/.bin` or the PATH), one process per worktree managed by
`apps/client/src-tauri/src/ide/lsp.rs` and bridged through `apps/client/src/ide/lsp/`. The server reads loaded files from
the shared documents, which reload from disk after every agent edit, and every other file from disk; the worktree's
file watch reports the changes matching the globs the server registers (`workspace/didChangeWatchedFiles`), so usages
include files the agent created. Monaco's bundled TypeScript worker
only colors code: `apps/client/src/editor/webstorm-classifier.utils.ts` assigns every identifier the role WebStorm would (class,
interface, instance field, static method, parameter, global/local variable, …), colored by the user's WebStorm scheme
(`apps/client/src/editor/webstorm-scheme.monaco.ts`); opening a file also loads its relative imports so imported names get their
roles. In Angular projects the Angular language server adds the usages and renames in component templates, and in
templates and inline templates the hover (the component of a tag, the type of an input, a name or a pipe) and the
go-to-declaration (a tag or attribute to its component, directive, input or output; a name to the component member;
`templateUrl` to the template); it needs seconds per newly loaded project (about 8 s cold, 25 ms
warm), so its usages arrive after tsgo's. Hunt starts it in the background when the first TypeScript or template file
opens, so it has loaded the projects of the open files before the first request; it takes about 1 GB per worktree.
Class members nothing uses get a grey wavy underline like WebStorm's "Unused property" (`apps/client/src/ide/language/unused-member-markers.monaco.ts`):
the TypeScript worker names the public and protected members that may be unused, and a member is marked once
neither tsgo, nor the Angular server, nor tsgo again after loading the projects of every file mentioning the name find a
reference, and the template beside its file does not mention it (a base class's template used by subclasses elsewhere).

The shortcuts below and those of the sidebar, chat and changelist are defaults: *Settings → Keymap* binds each command
to other or additional keys, flags two commands that share one and keeps the changes in the settings store
(`apps/client/src/common/keymap/keymap-commands.data.ts` lists the commands, `apps/client/src/ui/shortcuts.utils.ts` matches a key press).

| Shortcut | Action |
| --- | --- |
| ⌘click | Go to declaration in the same pane (in the diff: in the editor window) |
| ⇧⌘click | Open the position in WebStorm |
| ⌘E / ⌘R | Move the active tab to the pane on the left / right, creating it when needed |
| ⇧⌘E / ⇧⌘R | Move the active tab to the pane above / below |
| ⌘W / ⇧⌘W | Close the active tab / every tab; the last tab leaves an empty area, and ⌘W without a tab closes the editor window |
| ⇧⌘2 | Select the file in the project tree; in the change list, open it in the editor |
| ⌃⇧C | Copy the absolute path: in the editor of the open file, in the change list and the project tree of the selected rows (also "Copy path" in their context menus) |
| ⌘S | Save every file with unsaved edits, also those of closed tabs and other windows; also with the focus in the project tree, the changelist or the chat |
| ⇧⌘G | Remove unused imports (tsgo), then format with the Prettier the worktree installs, its config and plugins included (`apps/client/scripts/prettier.mjs`); without Prettier with tsgo's formatter |
| ⌘Ü | "Rename…" (also in the context menu): renames the symbol at the caret across the project through tsgo, asked at its declaration so imports follow; optionally also the name in comments and strings and in non-code files, which always opens the preview with a check box per occurrence; touched files without unsaved edits are saved (`apps/client/src/ide/language/RenameDialog.tsx`) |
| ⇧F6 | "Rename…" in the project tree (also in the context menu): renames the selected file or folder with its usages; "New folder…" there creates a folder inside the selected one (unbound by default) |
| ⌘P or double shift | "Go to File": fuzzy search over `git ls-files`, ranked by the best alignment of the query in the file name (exact name, name without extension, prefix and word starts first), then in the path; `dir/name` matches both parts, spaces are ignored; `name:12` jumps to line 12; the preview edits the file like an editor tab |
| ⇧⌘F | "Find in Files": full-text search over the project files held in memory, a file with unsaved edits in its editor text (⌥C match case, ⌥W words, ⌥X regex, file mask); starts with the editor's selection; the preview edits the file like an editor tab |

#### Live Edits

The Live Edits tab (`live-edits/LiveEditsPanel.tsx`) follows the agent through the files it changes. Its changes are
the diffs of the chat's completed tool calls, those of its subagents included (`liveEdits` in
`live-edits/live-edits.utils.ts`), so a change a shell command made does not show. The exception is a deleted file:
`watchDeletedFiles` (`live-edits/live-edits.store.ts`) compares every path the worktree watch names as created, removed
or renamed during a turn with `HEAD` and records a file the worktree lacks; these are kept until the app quits, and a
deleted file `HEAD` never had does not show. The toolbar picks one tile, two side by side or two by two
(`liveEditTiles` of the session's inspector view). `placeTiles` gives a file the first free tile or else the one whose
latest change is the oldest; further changes of a shown file stack in its tile, the latest scrolled to the top. ⇧⌘2 opens the
picked tile's file (the clicked one, else the one changed last) in the editor window at its latest change and selects
it in the project tree, as in the Diff tab. The diffs take font family, size
and line height from *Settings → Live Edits*, which start from the editor's.

#### Checks

The `checks` section of the worktree's `hunt.json` names the commands that check a change, such as
`"lint": {"command": "npm run lint"}`. The Checks tab lists them in the file's order and runs one, or all of them at
once (`run_all_checks`). Each check runs in a tmux window `check-<name>` that stays open with its exit code
(`checks/host.rs`): a local session's in the family's tmux server, in an interactive login shell, a remote session's in
the tmux session `app` on its VM, in a login shell of the user `agent`. Like every window there, it logs its output to
`check-<name>.log` (`.hunt/logs/desktop/` here, `~/logs/` on the VM), where the agents of the family read it, and the
Checks tab shows the window like the Terminal tab, which leaves check windows out. `checks/checks.rs` keeps the last run
of every check with its state, exit code, window and the tree object of the worktree at its start
(`git::worktree_tree`); a result whose tree differs from the worktree's now reads as outdated. Hunt asks every second
whether a running check's program ended; *Stop* sends SIGHUP to its process group and keeps the window. The runs live as
long as Hunt; `checks:changed` reports them to the main window. A running check keeps its VM awake
(`apps/session/vm/hunt-idle-check`). *Send to agent* posts a failed check with the end of its window's text into the
chat (`check-failed.user-prompt.md`); a repository without checks gets *Set up checks*, which asks the agent to declare
them.

#### Services of a local session

The `services` section of the worktree's `hunt.json` names the long-running processes of the repository, such as a
backend or a dev server. On a session VM the VM runs them (`apps/session/src/session-config/`); in a local session the
Terminal tab lists them first, one tab each, and starts and stops them (`start_services`, `stop_service`; the agent
through `hunt-client services`). `services/services.rs` reads the section; each service runs in a window of the family's
tmux server named after it, with the window option `@hunt-service`, in the folder of its `cwd`, in an interactive login
shell, with its `env` (`tmux::service_command`). A variable that holds `${services.<name>.publicUrl}` is left out, so
that the app takes its own URL on this Mac. The window is the service's whole state: it stays open with the exit code
once the service ended, *Start again* runs the command in it again, and *Stop* sends SIGHUP to its process group. Like
every window, it logs to `.hunt/logs/desktop/<window name>.log`. `services_status` adds whether something accepts
connections on the service's port; `services:changed` tells the main window about every start and stop.

#### Guardrails

"Guardrails" in the chat header opens a window of its own over the repository's rules (`.claude/rules/*.md`,
`CLAUDE.md`), skills (`.claude/skills/<name>/SKILL.md`) and architectural decision records
(`.claude/resources/adrs/NNNN-title.md`, or the folder `adrDir` of `hunt.json` names), one tab each (`apps/client/src/guardrails/`). Instructions,
rules and skills are shown in a tree of the worktree's folders, since Claude Code also reads a `.claude/rules` or
`.claude/skills` below any folder once it works on a file there; the "+" of a folder creates an entry in that folder's
`.claude`. Entries open in a Markdown editor. "New …" and "+" open the page of a new file with the kind's template (ADRs
are numbered after the highest existing one) and its agent chat; the file is written only once the template was edited
or the agent wrote it, so no template file and no empty folder is ever left behind. ⌘S or "Save" writes an open file.

The "Guardrail" button in the composer's header records a lesson of the conversation through the repository's
guardrail skill, `.claude/skills/<name>/SKILL.md` with the name `guardrailSkill` of `hunt.json` (`guardrail` without
it; `apps/client/src-tauri/src/agent/guardrail_skill.rs`). Every session start writes the skill from
`apps/client/prompts/guardrails/guardrail.skill.md` into a worktree that lacks it, as a change of the session, and never touches
an existing one. The skill says when a lesson qualifies as a guardrail, how to check the declines and the existing
guardrails and where each kind goes. Its qualification criteria and its kinds, the text between its
`<!-- hunt:criteria -->` and between its `<!-- hunt:kinds -->` comments, are quoted in every agent's system prompt
(`guardrail-offer.system-prompt.md`), so the button lights up by the repository's own criteria and kinds: the agent ends a reply that holds such a lesson with
`<!-- hunt:guardrail KIND: SUMMARY Why: REASON -->`, which the chat hides and turns into a violet "Guardrail" button with
the kind. A click opens a sub chat that shows the kind with the reason, the session summary and the end of the
conversation, whose first message is prefilled with `/<name> KIND: SUMMARY` (or `/<name> ` without a suggestion) and whose task (`guardrail-chat.system-prompt.md`) carries the conversation as context. "Decline" appends
the suggestion to the repository's declines file, which the skill greps before it writes: `declinedGuardrailsFile` of
`hunt.json`, `.claude/declined-guardrails.jsonl` without it (`apps/client/src-tauri/src/agent/declined_guardrails.rs`).

The "Context" pill right of the mode pill lists the guardrails the session's agent holds in its context window, read
from its Claude Code transcript each time it opens (`loaded_context`, `apps/client/src-tauri/src/agent/loaded_context.rs`):
the instruction files and rules Claude Code loaded at the start or once a file matched their `paths:`, the skills the
agent invoked or the user called, its auto memory, and the ADRs and other `.claude/` files it read with `Read` or printed
with a shell command. A compaction starts the list over with what Claude Code attaches again. A file in the worktree
opens in the "Editor" tab. "Show as text" opens the whole context window as text, rebuilt from the transcript
(`context_parts`, `apps/client/src-tauri/src/agent/context_parts.rs`): the system prompt and tool definitions of the last
prompt snapshot, then everything since the last compaction, one collapsible section per part with its kind in color and
its estimated tokens; chips per kind show the totals and hide or show that kind.

The "Lint rules" tab lists the ESLint rules of every `eslint.config.*` in the worktree (`read_lint_rules`,
`apps/client/src-tauri/src/ide/lint_rules.rs`). `apps/client/scripts/eslintRules.mjs` imports the configs on the
worktree's `node`, so the ESLint and plugins it installs supply each rule's description and documentation link. The tab
shows every rule a config switches on, once, grouped by its origin: a plugin that lives in the repository, ESLint itself,
or an installed plugin. Selecting a rule shows what it checks and every place that sets it: the config, the file globs,
the severity and the options. A config that spreads another one adds only its own blocks, and a rule switched off after
an earlier block switched it on shows as `off` there. The tab only reads. Its "Agent" button opens a sub chat whose agent
changes the selected rule (`apps/client/prompts/guardrails/lint-rule.system-prompt.md`). The rules are read again after every
agent edit in the worktree and whenever the window comes back.

Opening a session checks that the worktree's root `CLAUDE.md` names the ADR folder and otherwise offers once to
append an "Architectural decisions" section with the `ls`/`grep` lookup
(`apps/client/src/guardrails/instruction-sections.utils.ts`); without it Claude Code never reads the records. A decline is
remembered until the app restarts.
Then, when the worktree's `hunt.json` has an `swf` section that names no skill for an agent step of the poller's swf
pipeline (see "Remote sessions") in `swf.steps.<step>.skill` or its alias `swf.skills.<step>`, or names one whose skill
file is missing, it asks once whether to add the missing entries to `hunt.json` (`swf-<step>`, as
`swf.steps.<step>.skill` when the section has `steps`, else under `swf.skills`) and to create the missing skill files from
`apps/client/prompts/swf/swf-<step>.skill.md` (`apps/client/src/guardrails/swf-skills.utils.ts`,
`apps/client/src-tauri/src/agent/swf_skills.rs`): Hunt has no default skill, so a session of the poller cannot start
until every step has one. Each file lands at `.claude/skills/<name>/SKILL.md` under the step's name as a change of the
session, says what its step does and leaves the repository's part as `TODO:` lines; the review skill starts with Hunt's
default criteria the diff is read against. Existing entries and skills stay as they are, and a decline is remembered
until the app restarts.

#### Architecture diagrams

The Architecture tab shows one of seven diagrams per session, picked in the dropdown of its toolbar and remembered per
session: *Dependencies* (the file-level component diagram of the change) and the six shape diagrams *C4 Context*,
*C4 Container*, *States* (UML state diagram), *ERD* (entity-relationship diagram), *Process* (UML activity
diagram) and *Freeform* (a drawing of basic shapes, usually made by hand). The dropdown lists these templates only;
those whose file exists in `.hunt/diagrams/` carry a *generated* badge, and generating one again overwrites that file,
so a version worth keeping goes into the repository with *Save…* first. Every diagram is content an agent writes into a git-excluded file of the worktree, and a view Hunt renders
from it; the generate button runs the standard prompt of the chosen type, and the chevron beside it opens a box for
additional instructions that go along with that one run. Each run is a headless `claude -p` process of its own in the
session's local worktree (`apps/client/src-tauri/src/session/diagram_agent.rs`), on the model and effort from
Settings → Agent (default `claude-opus-5-5` with `high`): the chat agent takes no part, so the chat can run a turn
meanwhile, its agent may be stopped, and several diagram types can generate at once. The process may only read the
worktree, run read-only git commands and write into `.hunt/diagrams/`; it denies everything else without asking. A remote
session's diagram is generated on the Mac as well, in the local worktree the file sync keeps in step with the VM. The
prompts name the session's diff base: `HEAD`, or the merge base of a reviewed pull
request. `apps/client/src-tauri/src/graph/graph.rs` owns the prompts, the files and their status; the React panels live in
`apps/client/src/graph/` (`ArchitecturePanel.tsx` picks the view, `GraphPanel.tsx` is the Dependencies view,
`ShapeDiagramPanel.tsx` the six others).

The Dependencies diagram is `.hunt/diagrams/dependencies.react-flow.json` (schema in `apps/client/src-tauri/src/graph/graph.schema.json`): one node
per changed file plus the unchanged files that explain the change, and one edge per dependency with a label stating
how the source uses the target (one to three words, a verb, a noun or both, in the AI language from the settings)
and a description of how it is used. Hunt validates it, fills pairs the agent left out with unlabeled edges read
from the import statements and lays it out with ELK inside React Flow. A diagram is generated only on a click. ⌘F
jumps to the matching files and highlights them. When labels are missing, look at the session's `.hunt/diagrams/dependencies.react-flow.json`
first: edge labels come only from the agent.

A shape diagram is `.hunt/diagrams/<type>.react-flow.json` (`c4-container.react-flow.json` and so on; schema in
`apps/client/src-tauri/src/graph/diagram.schema.json`, which the prompt also copies into `.hunt/diagrams/`): nodes with a kind
(`person`, `system`, `container`, `database`, `table`, `state`, `decision`, …), label and description, optional
boundary groups, and edges with a label, a description, the ERD's columns and cardinalities, plus a `change` mark on
everything the session added or altered. The file holds content and, once someone dragged an element, the `position`
of every element: shapes, colors and sizes are Hunt's (`ShapeNodes.tsx`, `shape-diagram.utils.ts`), ELK lays out
every element without a position, an element that overlaps another (or is dropped onto it) moves aside to the nearest
free spot (`graph/shapes/element-overlap.utils.ts`), and a manual layout routes its edges orthogonally around every
element, keeping some distance where there is room (`graph/shapes/edge-route.utils.ts`); while an element is dragged,
only its own edges follow it, rerouted in a deferred render. Dragging a segment of an edge moves it across
its direction and stores the edge's corners as `bends`; a double click on it lets Hunt route it again, and
*Auto-layout* drops the positions and bends again. Every shape diagram is editable in the tab: a click on an element, a
connection or a boundary label opens its editor (`ShapeElementEditor.tsx`, the ERD's tables `TableEditor.tsx`; the
edits are `shape-edit.utils.ts` and `erd-edit.utils.ts`), where a row of swatches gives the element one of eight
`color`s to segment the diagram, e.g. the tables of one domain (`shape-color.constants.ts`; Hunt owns the shades),
the toolbar adds elements and boundaries, and a drag from
the dot under an element connects it to the element it is dropped on. *Save…* writes a generated diagram into the
repository, into one of the folders the pattern of *Settings → Architecture* names (`apps/*/docs/diagrams` by
default, a `*` segment standing for every subfolder; `graph/diagram-save.utils.ts`), as `<name>.react-flow.json`, and
the tab then shows that file. Such a file is an ordinary worktree file: it can be moved anywhere, and the context
menus of every file tree of a session (project tree, the Diff tab's change list, the files of a commit in the Git tab) open
any `*.react-flow.json` with *Show in Architecture* (`sessions/diagram-file-requests.hook.ts`,
which also works from the editor window), where it stays editable and reloads when it changes on disk; the
Dependencies diagram describes the current diff and is neither saved nor edited. The prompts live in
`apps/client/prompts/diagram/`: `diagram.system-prompt.md` extends the diagram agent's system prompt with the rules shared by the six
types, `diagram-<type>.user-prompt.md` is the message of one type. A shape diagram is generated only on a click.

A shape diagram lists under `sources` the files the agent derived it from; after each run Hunt adds the SHA-256 of
each file's content (`graph::stamp_sources`), and the panel marks the diagram "Outdated" once one of them hashes
differently or is gone (`graph_status`, and `diagram_file_status` for a file saved into the repository, which keeps its
sources, so the check travels with it). *Update diagram* on an opened file has the agent rewrite that file in place.
A diagram without sources (the Dependencies diagram, older files) falls back to the modification time of its file:
every session records in `sessions.json` when it last changed worktree files (agent edits via the change attribution,
saves in Hunt panes, revert, shelve, unshelve), and such a change newer than the diagram marks it "Outdated".

The diagrams are React Flow, not tldraw: tldraw 5 needs a paid licence bound to the host name for a production build,
which a Tauri app cannot satisfy, and its elbow arrows cross other shapes.

#### Factory

A session of the gateway's swf poller (`mode: "swf"` in `sessions.json`, see "Remote sessions") has the Factory tab
after Terminal. It shows the pipeline of the session's issue: the steps plan → implement → verify → review → pr →
pr-gate → merge as a graph (`@xyflow/react`, laid out by ELK like the architecture diagrams), each with its run
count and how often it was repeated (`↻n`), the current step marked and every return to implement as an amber edge labelled
with the findings that caused it; the edge of the last transition (from the step of the last run but one to that of the
last run) is blue, drawn over the steps' tops when no edge connects them (such as merge → pr-gate), and the header names
it (`last Review → Implement`); below the graph the runs in order with outcome, start and duration, and under them the step result of the selected
run rendered as markdown and its conversation in the chat's rows (prompts, thoughts, replies, tool calls with their
results; `factory/run-transcript.utils.ts` reads the transcript); a run with either opens. The data is the record the poller mirrors into `.hunt/swf/pipeline.json` of the worktree on
the VM (`hunt-ctl swf-record`, schema in `libs/domain/src/swf/pipeline.domain.ts`) plus `.hunt/swf/steps/<nn>-<step>.md`
with the result that ended run `nn` and `.hunt/swf/transcripts/<nn>-<step>.jsonl` with the Claude Code transcript of its
conversation; Hunt pulls that folder into the local worktree when it opens the session, whenever
the VM's status helper reports `pipeline.json` written (`swfRecordAt` of its status, so the tab follows the pipeline live
while Hunt is connected; after every turn with an older helper) and before it brings the session back, so the tab reads
without the VM too (`read_swf_pipeline`, `read_swf_step`, `read_swf_transcript`). The tab says so when the pipeline has not reported yet. The
sidebar's chip of such a session names the pipeline's current step once the tab read the record, else the step the
gateway recorded; the chat of a connected swf session notes that it shows the current step's conversation, which starts
afresh with every step and reconnects by itself. The graph's top left corner shows the plan limits of the models the
runs used and below them an estimate of the VM's cost (`factory/vm-cost.utils.ts`): its running time, which the
gateway's `vms.usage` sums from Cloud Monitoring's `compute.googleapis.com/instance/uptime` for the VM's name over the
six weeks Monitoring keeps it, also across stops outside Hunt and moves between zones, at the list price of its machine
type (`machineTypeEurPerHour`), without disk; read every five minutes and whenever a turn starts or ends. The gateway's
service account needs `roles/monitoring.viewer` for it. `apps/client/src/factory/` holds the panel and
the pure derivation of the graph (`pipeline-graph.utils.ts`); the store of the read records and their types live in
`apps/client/src/sessions/swf-pipeline.*`, below the sidebar that reads them.

#### Remote sessions

A session can move to a Compute Engine VM of its own and keep working there while Hunt is closed ("Remote" in the chat
header, set up under *Settings → Remote VM*: the Google Cloud project of the gateway and the machine type of new session
VMs). The app
creates, starts and deletes no VM itself: it calls the gateway API (`libs/domain/src/gateway-api/gateway-api.types.ts`,
`apps/client/src-tauri/src/remote/api.rs`) as `hunt-api <method>` over its SSH connection to the gateway, with the
request as one JSON object on stdin; stdout streams NDJSON events, progress steps and log lines, then one result or
error. The app passes session IDs and, to `sessions.provision`, the chosen machine type: one of
`libs/domain/src/session/session-machine-type.types.ts`, which the gateway checks and uses only for a VM it creates, or none for the
template's. The gateway names the VM `vm-hunt-s-<short id>` (`<short id>` is the first 8 hex digits of the session ID)
and owns its project, zone, instance template and preview domain, which `hello` reports.
The first call to a gateway in an app run checks that its `hello.api` is the `api` of `libs/domain/protocol.json` and
otherwise asks to update Hunt or to wait for the next server deploy. The handoff calls `sessions.provision`; a connect
calls `vms.get` and reaches a running VM directly, since the gateway's `vms.start` also waits for the boot and checks
the release over `gcloud compute ssh`, which takes seconds, and calls `vms.start` only for a VM that is off or does
not answer; diffs call `vms.get`, the Factory tab `vms.usage`, deleting a session calls `vms.delete`, adoption calls `sessions.list`, and the remote
secrets of *Settings → Remote VM* call `secrets.list`, `secrets.set` and `secrets.delete`. So the
gcloud login needs no Compute Engine rights to change VMs: Hunt uses it for the IAP tunnel to the gateway and the
session VMs, for registering its SSH key with OS Login, and once per app run to find the gateway, the VM of the project
labelled `hunt-role=gateway`, with its zone (`gcloud compute instances list`, which needs `compute.instances.list`, e.g.
from `roles/compute.viewer`). The infrastructure repository sets that label and configures the gateway, the session
VMs' instance template with their default machine type and boot disk, and the poller below. The main window passes the remote settings to
the backend at its start and on every change (`set_remote_settings`); commands on stored remote sessions reach that gateway. After the
gateway started or provisioned a session VM, Hunt checks that the VM's release speaks the app's protocol (`hunt-ctl
version`, `apps/client/src-tauri/src/remote/release.rs`, numbered in `libs/domain/protocol.json`) and runs `hunt-ctl
install-tools`, which installs the agent's tools the VM image lacks in the versions the VM's release pins and skips
those at their version already. The app installs no release itself.

The VM side is released and deployed by CI, separately from the app. `scripts/buildVmArtifact.ts` builds the release
of each VM role (`nx run gateway:build`, `nx run session:build`): esbuild bundles every Node entry point into one
`.mjs` file that needs nothing but Node, and the script lays these out with `hunt-ctl`, the systemd units, the VM's
configuration files, `.version`, `protocol.json` and `.hash` (the first 16 hex digits of a SHA-256 over every other
file) as `/srv/hunt/current` expects (`gateway/`, `relay/`, `session/`, `vm/`) in `dist/apps/<role>`. The deploy
reaches the gateway over SSH: `hunt-ctl install <dir> --domain <domain>` installs the gateway's release (later installs
keep the stored preview domain without `--domain`), and `hunt-ctl stage-session <dir>` keeps the session release in
`/srv/hunt/session-releases/<hash>`, points `/srv/hunt/session-current` at it and keeps the one before. Each time the
gateway provisions or starts a session VM, it compares the VM's `/var/lib/hunt/installed-hash` with the staged
release's `.hash` and, when they differ, packs the staged release, unpacks it on the VM into
`/srv/hunt/incoming/<uuid>` and installs it there with its own `hunt-ctl install` (`apps/gateway/src/session-vm/session-vm-ssh.client.ts`).
`hunt-ctl install` and `stage-session` refuse a folder without `.version`, which is what older Hunt apps push. A relay
that runs keeps running and starts on the new release with its next start.

A session in the repository's own checkout shares its branch and files with the user and with other sessions, so its
handoff first moves it into a worktree of its own, after asking (`session/relocate.rs`): a new session branch at the
checkout's commit, which pushes where the checkout's branch does, with a copy of the checkout's uncommitted work (all of
it unstaged), of `.hunt/attachments` and `.hunt/diagrams`, and of the transcripts of the session and its sub chats, their
paths moved to the worktree. The checkout keeps its branch, its uncommitted work and its transcripts. The session stays
in that worktree, also when the handoff fails afterwards or the session comes back.

A handoff (`hand_off_session`) stops the local agent and pushes the branch plus a snapshot commit of the uncommitted
work (`refs/hunt/<id>/handoff`) into the session's repository on its VM, `/home/agent/<repository name>`, so the handoff
needs no access to GitHub. The Git LFS objects of the checkout, the private files the services of the worktree's
`hunt.json` name (`worktreeInclude`, listed as for a new worktree) and the Claude Code transcript follow, the transcript
with its paths moved to the VM. The
agent's `~/.claude` there (`/home/agent/.claude`) also gets the user's `CLAUDE.md`, `rules/`, `skills/`, `agents/`,
`commands/` and `output-styles/`, and the memory of the repository (`projects/<slug of the main checkout>/memory/`);
`settings.json` and plugins stay on the Mac. `libs/vm/hunt-ctl` checks the branch out there; `hunt-ctl
session-config` writes the session's services and preview proxy from the repository's `hunt.json` and returns the list
of services and the repository's `hunt.agent.md`, which Hunt appends to the agent's system prompt. Then `hunt-ctl`
installs the dependencies and starts the
relay with the OAuth token of the selected Claude account, which Hunt passes on stdin; the local login stays on the
Mac, so a remote session needs a token account. Every connect sends the token of the account selected now, and a relay
that runs with another one restarts with it between turns (`hunt-ctl start`), so a prompt from Hunt runs with the account
picked in Hunt, as it does locally; while a turn runs, the relay keeps its account until its next start. A failed handoff removes the session's worktree from the VM but keeps
the VM (`leftoverVm` in `sessions.json`): the next attempt skips the first boot, and deleting the session deletes it.

With a GitHub token under *Settings → Remote VM* (`apps/client/src-tauri/src/github/github_token.rs`, kept in the keychain),
the agent pushes and runs `gh` as the user: the token goes on stdin next to the Claude token, `hunt-ctl` keeps it in
`/etc/hunt/github-token` (root and `agent` read it), `/usr/local/bin/gh` is Hunt's wrapper (`apps/session/vm/hunt-gh`)
that exports it as `GH_TOKEN` for each run of the real gh, the repository there gets `origin` as
`https://github.com/<owner>/<repo>.git` with the branch's upstream, and git and Git LFS authenticate through gh's
credential helper. Nothing holds the token in its environment, so a token replaced on the VM counts from the next
`gh` or git call on. A repository's `core.hooksPath` inside the worktree (husky's `.husky`) comes along with its
ignored files, so commits and pushes on the VM run the same hooks; without one, Git LFS's hooks upload LFS files on
push. Everyone with root on the VM can read the token, so it should be a fine-grained token limited to the
repositories handed off. A session the gateway's poller started for a `swf` issue keeps the poller's tokens
(`RemoteOrigin::keeps_vm_tokens`): connecting to or clearing it runs `hunt-ctl start` and `clear` with `--keep-stored`,
which keeps the tokens stored on the VM and takes the ones Hunt sends only where the VM stores none, so everything its
agent does on GitHub happens as the poller's GitHub App, and so does a push from Hunt's changelist (`hunt-ctl push
--stored`). Connecting while the poller still sets the session up fails until its relay runs, since nothing is stored
yet.

Values a service needs that the repository does not hold, such as an API key, are remote secrets
(`libs/domain/src/remote-secrets/`): *Settings → Remote VM* lists them by name with the last four characters of
longer values, adds, replaces and deletes them through the gateway, and never reads a value back. The gateway keeps
all of them as one JSON object in the latest version of the Secret Manager secret `HUNT_REMOTE_SECRETS`
(`apps/gateway/src/remote-secrets/remote-secrets.service.ts`; a change adds a version and destroys the others) and puts the object on every
session VM it brings up for a handoff, a start or the poller (`hunt-ctl put-remote-secrets`,
`/etc/hunt/remote-secrets.json`, which only root reads). A service of `hunt.json` names the ones it needs under
`remoteSecrets` (`"OPENAI_API_KEY": "$MED_OPENAI_API_KEY"`), and `session-config` writes them into its environment file;
a name without a remote secret fails `session-config` like any other problem of `hunt.json`. Names are global across
repositories, so they carry the app as prefix (`MED_…`); single values go here, whole files into `worktreeInclude` (or
`HUNT_SWF_FILES_*` for poller sessions). A changed value reaches
the sessions that start or are handed off afterwards. While the gateway may not read the secret, the session VMs get
none and the journal says why.

The relay (`apps/session/src/relay/`) runs on the VM as the systemd service `hunt-relay` of the user `agent`: it owns
the ACP adapter, loads the conversation once and serves it over `/run/hunt/relay.sock`. Hunt's agent process for the
session is then `ssh … sudo -n -u agent socat - UNIX-CONNECT:/run/hunt/relay.sock`, so the chat works as before; a
client that connects later gets the conversation replayed, and the relay reports a running turn. Several clients, such
as the Hunt apps of different people, can be attached at once: each gets every update live, their prompts run one after
another (a prompt steered into the running turn goes to the adapter at once), and a permission request goes to all of them; the first answer counts, and the relay withdraws the request from
the others. The guardrails stay local and wait until the session comes back; diff, editor, graph and pull request work
on the local worktree, which Hunt keeps in sync with the VM (below). For every tool call the agent finishes, the relay
writes one line to the journal, which the Ops Agent ships to Cloud Logging (`tool-call-log.domain.ts`): tool, status, duration,
for a command its exit code and number of output lines, and the title, for Bash the whole command. The output stays
out. Its status file `/run/hunt/status.json`, which `hunt-ctl wait`, the idle check and the status channel read, also
tells whether the agent waits for an answer (`question`: no turn runs, no permission request is open and the
conversation ends with a reply that asks a question, laid out in items as the chat does, `trailing-reply.domain.ts`). A prompt's
`_meta` goes on the chunks the relay records for it, so a turn Hunt sent itself (`hunt.hidden`, a diagram refresh) is
left out of it as the chat leaves it out.

A sub chat of a remote session (sub session) runs on this Mac, in the session's local worktree, wherever its session
runs: its agent is a local one, what it changes reaches the VM through the session's file sync like an edit in the
editor, and its commits and pushes go through the VM like the session's. What runs on the VM (the app, its services,
containers and databases) it reaches through the worktree's `.hunt/vm '<command line>'`
(`apps/client/src-tauri/src/remote/vm_command.rs`), which Hunt writes when a local agent starts in the worktree of a
remote session and removes when the session runs here again: OpenSSH that runs the line in bash as `agent` in the
worktree on the VM, joins the shared connection while one is open (it never becomes its master), streams the output
and exits with the line's exit code, 255 when the VM was not reached; it does not start a VM that is off. The sub chat's
system prompt (`apps/client/prompts/session/vm.system-prompt.md`) names it. Its transcript lives in the local project
folder, so a handoff and a retrieval leave it alone; both stop the sub chats' agents while the worktree moves, and a sub
chat starts again when it is opened next. While a sub chat runs a turn, the chat header offers neither the handoff nor
bringing the session back, since either would cut the turn short. A sub chat that ran on a VM with an earlier release
(protocol 7 and before) continues here with its transcript as the sync backed it up after its last finished turn.

The agents that share a worktree learn of one another from `.hunt/sessions.md`, which Hunt writes there
(`apps/client/src-tauri/src/session/related.rs`) and the system prompt points at
(`libs/domain/prompts/sessions.system-prompt.md`, with the agent's own Hunt session id filled in): every session of the
worktree (the session and its sub chats) with its Hunt session id, role (the session, or a sub chat with the selection
or task it was opened from), title, whether its agent works right now, where it runs, the path of its transcript on
each machine that has a copy, its current or last request (the last prompt of that transcript, read from its end), the
summary bullets and the uncommitted changes its tool calls made (`apps/client/src-tauri/src/session/attribution.rs`);
then the uncommitted changes no session made (in a remote session also those of the agent on the VM, which Hunt does
not attribute yet) and the folders of the family's terminal logs on each machine. The file is written anew a moment
after the stored sessions change, a session gets its title, an agent starts or stops, a turn starts or ends or a
session changes files, once for every burst of these, and a connected remote session's copy goes to its VM a moment
later (`sync::copy_files`, as the diagram does). `.hunt/` is excluded from Git and left out of the
file sync, so the file never reaches the repository.

Every session has a VM of its own, which is the isolation boundary: the agent works there as the user `agent`, with
Docker and Docker Compose, and starts the services of the repository's `hunt.json` its task needs. `libs/vm/hunt-ctl`
runs every git, tar
or file operation in the session's files as `agent`, so the agent's hooks, Git config and symlinks act with no more
rights than the agent has anyway. Files that come back from the VM are copied without following symlinks.

`/etc/hunt/role` tells `hunt-ctl` whether it runs on a session VM or on the gateway, and so which release it installs.
On a session VM, `hunt-ctl install` puts the release under `/srv/hunt/releases/<hash>`, and `hunt-ctl install-tools`
adds what the agent works with besides the VM's base image: build tools, gh, Terraform, Volta for the Node and npm
versions a repository pins, the ACP adapter in the version `apps/session/acp-version` pins, with the native Claude Code
CLI, Playwright's MCP server with Chromium (`apps/session/playwright/`, offered to Claude Code through
`apps/session/mcp-servers.json`) and the desktop's sway, FFmpeg, Noto CJK fonts and Waymote (pinned like gh); a tool
that is at its version already is skipped. The image build of the session VMs
runs it, so an image holds the tools; the app and the poller run it on every VM they set up, for an image that lacks
some. The relay runs as `hunt-relay.service` (`apps/session/vm/systemd/`) with the agent's
environment (`apps/session/vm/agent.env`), `HUNT_PREVIEW_URL_TEMPLATE` and the Claude Code token and Git identity of
`/etc/hunt/secrets.env`, which only root reads. A restart of the relay, such as `/clear`, leaves the services and the
tmux session running. Login shells of `agent`, such as the terminal's tmux session, get the same environment without
the Claude Code token (`/etc/profile.d/hunt.sh`); `gh` and git reach GitHub from them as from the agent, through the
wrapper and `/etc/hunt/github-token`.

`hunt-ctl session-config` reads the repository's `hunt.json` (contract version 3, `apps/session/src/session-config/hunt-json.value-object.ts`). It
lists every service of the repository, a monorepo all of its apps, with its `command`, an optional `cwd`, its `port`,
`tls` (the port speaks HTTPS), `guarded` (behind IAP, the default), `review` (the review widget on its pages, the
default; see below), `frontend` (it shows pages in a browser, such as a dev server: "Browser" opens
a tab for it; see "Local browser") and `env`, whose values may name a service's URL as
`${services.<name>.publicUrl}`, `remoteSecrets`, variables whose values are remote secrets (`"$<NAME>"`, see "Remote
sessions"), and `worktreeInclude`, the ignored files the service needs, as glob patterns, which every worktree and
session VM gets from the checkout (see "Worktrees and changes") and the VM only validates. An optional `swf` section
sets up the sessions the gateway's poller starts for the repository's issues and the steps of their pipeline (rules and
defaults: `apps/session/src/session-config/swf-settings.value-object.ts`, `libs/domain/src/swf/step-settings.value-object.ts`):

```json
"swf": {
  "model": "claude-opus-5-5", "effort": "high", "maxGateRuns": 5, "humanReviewPaths": ["**/migrations/**"],
  "questionPrefix": "❓ RÜCKFRAGE",
  "projectStatus": { "inProgress": "In Progress", "inReview": "In Review", "done": "Done" },
  "mergeMethod": "squash",
  "steps": {
    "plan": { "skill": "swf-plan" },
    "implement": { "skill": "swf-implement", "model": "claude-sonnet-5-5", "effort": "medium", "checks": ["lint", "test"] },
    "verify": { "skill": "swf-verify", "maxReturns": 5 },
    "review": { "skill": "acme-review", "effort": "max" },
    "pr": { "skill": "swf-pr" },
    "pr-gate": { "maxReturns": 3 }
  }
}
```

`model` and `effort` are the config options of every agent step's conversation that sets none of its own: the model as
a full model ID (an alias such as `opus` is rejected, since its model changes with Claude Code's releases), the effort
one of `low`, `medium`, `high`, `xhigh`, `max`; without them Claude Code's defaults apply, also for a model Claude Code
does not know (the relay's journal says so). `swf.steps.<step>` sets each step, each entry optional. An agent step
(`plan`, `implement`, `verify`, `review`, `pr`) takes `skill`, `model`, `effort` and `checks`; a step that sends the issue
back to `implement` (`verify`, `review`, `pr-gate`, `merge`) takes `maxReturns`, how often it may do so before the
agent escalates (1 to 20; Hunt's defaults `DEFAULT_MAX_RETURNS`: verify 5, review 3, pr-gate 3, merge 2); `verify` and `review`, whose findings carry a severity of 1 to 5, take `minSeverity`, the severity from which a
finding sends the issue back (a lesser one stays in the step result as a suggestion; `DEFAULT_MIN_SEVERITY` 3); the
poller steps take nothing else, and any other field of a step is a problem. Older files stay valid:
`swf.steps.human-review`, the former name of `pr-gate`, sets `pr-gate` (setting both is a problem), and
`swf.steps.checks`, the retired step that waited for the pull request's CI, is ignored whatever it holds. `skill` names the Claude Code
skill with which the repository refines the step (`.claude/skills/<name>/SKILL.md`, names like `guardrailSkill`);
`swf.skills.<step>` is its alias, as older files write it (`"skills": {"plan": "swf-plan", …}`), and a step may name its
skill in both places only when they agree. Every agent step must name one: Hunt has no default skill, so a step without
one is a problem of hunt.json (`swf.steps.<step>.skill: must name the skill of the step …`), as is each skill file the
worktree lacks. The client asks to add the missing entries (`swf-<step>`) and to create the missing skill files when a
session of the repository opens. The step's prompt tells the agent to invoke its skill first; see "Step settings" in
`libs/domain/prompts/swf/README.md`. A step's `checks` names the checks of hunt.json's `checks` the step's result must pass before
the pipeline accepts it, `"*"` for every check, `[]` for none; they run in the order of `checks`. Without it,
`implement`'s gate is every check and the other steps have none. `maxGateRuns` (at least 1, default 5) is how often one
step result may fail its gate before the agent is told to ask the people (see "Remote sessions"). Three fields hold
what the repository's workflow calls things: `questionPrefix` (one line of at most 40 characters without a trailing
colon, default `❓ RÜCKFRAGE`) is what the agent puts in front of the issue's title while a question is open
(`<prefix>: <title>`) and in bold at the start of the question's comment; `projectStatus` names the Status options the
poller sets on the issue in its GitHub Projects (v2), `inProgress` when the issue is claimed, `inReview` once its pull
request is open, `done` when it is merged (each one line of at most 60 characters, all three or none;
defaults `In Progress`, `In Review`, `Done`); `mergeMethod` is how the poller merges the pull request, `squash`,
`merge` or `rebase` (default `squash`). `session-config` reports the resolved settings, defaults applied, as
`swf_steps` (`{"maxGateRuns": 5, "questionPrefix": "…", "projectStatus": {"inProgress", "inReview", "done"},
"mergeMethod": "squash", "steps": {"plan": {"skill", "model", "effort", "maxReturns", "minSeverity", "gate"}, …}}`).
Under `humanReviewPaths` the section holds glob patterns with the
rules of `worktreeInclude`: a pull request of a poller session that touches a file matching one of them always needs a
human reviewer. Hunt only validates them; the repository's review workflow (app-framework's scorer action, for example;
see "Remote sessions") reads them from hunt.json. An optional
`checks` section names up to 32 commands such as the linter or the tests, each with a `command`
and an optional `cwd` (`"checks": {"test": {"command": "npm test", "cwd": "apps/web"}}`); `services` is optional too,
so a `hunt.json` may declare checks only. An optional `adrDir` names the folder of the repository's architectural
decision records (`"adrDir": "docs/adr"`, `.claude/resources/adrs` without it), which the guardrails window lists and
writes; the VM only validates it. An optional `guardrailSkill` names the Claude Code skill the chat's "Guardrail"
button invokes (`"guardrailSkill": "team-lessons"`, `guardrail` without it; see "Guardrails"); the VM only validates
the name. An optional `declinedGuardrailsFile` names the file "Decline" appends a guardrail suggestion to
(`"declinedGuardrailsFile": "docs/declined-guardrails.jsonl"`, `.claude/declined-guardrails.jsonl` without it); the VM
only validates it. An optional `remoteSyncInclude` names up to 16 folders whose ignored files a remote session syncs
like the files Git lists (`"remoteSyncInclude": ["tmp"]`), so that the editor shows what the agent writes there; the
client reads it from the local worktree and the VM's sync helper from the VM's, both also from a file with other
problems. An optional `modules` section names up to 64 modules of the repository with the folder of each
(`"modules": {"backend": "apps/backend", "web": "apps/web"}`), a module inside another allowed: the dependency diagram
of the Architecture tab draws one area per module around its files, labels their folders with its name and leaves a
file outside every module without an area. Without the section it derives the modules from the paths (the folder
before the first `src`, `lib` or `app`) and gives a folder outside every module an area of its own; the VM only
validates the section. The client's Checks tab runs the checks in tmux windows: in the worktree on the Mac, or on the session VM in
the tmux session `app`, as `agent` in a login shell (see "Checks"). `hunt-ctl check <worktree> <name>` runs a check
without tmux, as `agent` in a login shell with `FORCE_COLOR=1`, passes its output through and exits with its exit status.
`session-config` writes one environment file per service to
`/etc/hunt/services/<name>.env` (mode 0600, read by systemd only), the session's environment `/etc/hunt/session.env`
and the configuration of the VM's preview proxy, `hunt-proxy.service` (Caddy on port 8080), which serves `<short id>-<port>.<domain>` from that port on
localhost (servers bound to 127.0.0.1 or ::1) and `<short id>-<port>-open.<domain>` from the ports of services with
`"guarded": false` only, keeps the Host header and logs every request to `/var/log/hunt-proxy/access.log`. When nothing
listens on the port, it answers 503 with a line that names the service of that port. Every service
runs as `hunt-service@<name>.service` (`apps/session/vm/systemd/`) as the user `agent`, with its own variables, in a
terminal of its own: `apps/session/vm/hunt-service` starts a tmux server at `/run/hunt-service-<name>/tmux` (the unit's
`RuntimeDirectory`), whose session `<name>` holds the window `<name>` that runs the command, waits until the command
ends and exits with its exit code, which the window leaves in `/run/hunt-service-<name>/exit`. The tmux server runs in
the unit's cgroup and inherits its environment, so systemd still restarts a failed service, starts an enabled one with
the VM and stops the server with the unit. Exit code 130 and SIGINT, which Ctrl-C typed into the terminal causes, count
as success: the service stops and stays enabled. `/etc/tmux.conf` logs the window to `~/logs/<name>.log`, like every
window of the agent. The agent starts the services its task needs, as the repository's
`hunt.agent.md` groups them, with `sudo -n hunt-ctl service start|restart|stop|status <name>…`, the only commands
`/etc/sudoers.d/hunt-service` allows it. Right after the handoff of a session whose chat holds a prompt, when no prompt
is queued, hunt.json declares services and none of them runs, Hunt asks the agent in a turn of its own to start what its
task needs (`HANDOFF_START_PROMPT` in `apps/client/src/preview/preview-services.utils.ts`); when its task leaves that unclear, the
agent starts nothing. A started service stays enabled and starts again with the VM; bringing the
session back or deleting it stops and disables every service. `hunt-ctl preview-status` reports the state of every
service, whether its port answers on localhost, the `InvocationID` of its unit while it runs (`invocation`, which
changes with every start) and the ports that listen on all or the loopback addresses.

Every session VM runs a desktop, `hunt-desktop.service` (`apps/session/vm/desktop/`), as the user `agent`, which
`hunt-ctl start` enables and `stop` disables: a headless sway (Debian 12's; labwc, which Amp uses, would need Debian
13's libc), Playwright's Chromium with its profile in `~/.config/hunt-chromium`, so sign-ins survive restarts, and CDP
on 127.0.0.1:9222, and the [Waymote](https://github.com/rockorager/waymote) gateway on 127.0.0.1:9230, which streams
the desktop as H.264 over WebSockets. The agent's Playwright MCP server connects to that Chromium with
`--cdp-endpoint`, so the user watches every step of the agent in the *Desktop* tab and can take over, for a sign-in or
a CAPTCHA. The client reaches the gateway through an SSH port forward to `hunt-proxy`'s second server on
127.0.0.1:9231, which passes on only requests from the client's origins (`tauri://localhost`, the Vite dev server's
`http://localhost:1420`) as the gateway's own origin, because Waymote accepts a WebSocket only from its own origin, and
refuses every other request, such as one of a web page that found the forwarded port. Ports 9222, 9230 and 9231 are
reserved. The desktop has no clipboard: sway 1.7 lacks the `ext-data-control` protocol Waymote's clipboard needs.

The gateway, a VM that runs all the time, routes `https://<short id>-<port>.<domain>` to any port of the session VM; the
load balancer in front of it lets only IAP's access group through, and a request for a VM that is off starts it.
`https://<short id>-<port>-open.<domain>` reaches the services marked `"guarded": false` without IAP, so a UI behind IAP
can call its backend on a host of its own, as it does locally; only the app's own login protects them. The service bar
of a remote session's *Terminal* tab polls `preview_status`, which runs `hunt-ctl preview-status <id>` on the VM, and
shows every service with its state, preview URL and whether it answers, with *Start* and *Stop*; the VM reports the
other ports that listen too, except the reserved ones (`RESERVED_PORTS`: Caddy, Docker, the
preview proxy and its review server, the desktop, LLMNR and the Ops Agent), which no service may take and the preview proxy refuses; Hunt builds the URLs from the session ID and the preview domain the gateway reported at the handoff, the VM reports only
port numbers. While no service runs, *Start the app* sends the agent a normal prompt to start the services the task
needs, which starts a VM that is off. Services whose `env` names each other's `${services.<name>.publicUrl}` make up one
app (`uses` in meta.json, recorded by `session-config`): opening the session, the first status that finds the VM running
starts the stopped services of every app one of whose services runs (`servicesToComplete`), so a UI comes back with
its backend.

Every HTML page of a guarded port host carries a review widget, like Amp's: a *Review* button at the bottom starts
picking, the element under the pointer is outlined, a click picks it and opens a comment box, and *Add* posts the
annotation (the page's URL and title, a unique CSS selector, the element's text, shortened HTML, box and a few computed
styles, its source file and line where React's debug info or a `data-source`/`data-inspector-*` attribute tells it,
the owning component's class and host tag where Angular's dev-mode `ng` global tells it, and the comment; `libs/domain/src/review/browser-annotation.utils.ts`). The widget (`apps/session/src/review/review-widget.main.ts`, served as
`/__hunt/review.js`) lives in a closed shadow root. The preview proxy sends the page loads (GET with `text/html` in
Accept) and `/__hunt/*` of the port hosts to the review server `hunt-review.service` on 127.0.0.1:9232
(`apps/session/src/review/review-server.service.ts`), which fetches the page from the service's port as the proxy would and adds the
script tag before `</head>`; an answer it cannot reach becomes the proxy's usual 503. The `-open` hosts get neither
the widget nor `/__hunt/*`, so strangers cannot write into the session. A service opts out with `"review": false` in
hunt.json, a single page with the response header `x-hunt-review-widget: off`. The review server stores each
annotation as a file in `/run/hunt-review/annotations`; the status helper (below) takes them out and sends each once
to Hunt, which emits `review:annotation` and shows it as a chip above the session's composer
(`apps/client/src/chat/prompt/PromptInput.tsx`). An annotation of a preview page is not sent by itself (only the widget in a
Chrome Hunt is attached to offers "Send", the session dropdown and the screenshot tool, see "Review widget" above): the next prompt the user sends carries every chip,
formatted by `apps/client/src/chat/prompt/annotation-prompt.utils.ts` into `apps/client/prompts/chat/browser-annotations.user-prompt.md`,
also with an empty text, and clears them; an annotation's screenshot (local Chrome only, see "Review widget" above) goes
along as an image after the attached ones. The chat shows such a prompt as the user's own text with one card per
annotation, the element's screenshot above the whole comment (`SentAnnotationCard`, from `parseAnnotatedPrompt`, which reads the text alone, so it holds after a reload and a transcript replay). Annotations that arrive while Hunt does not run wait on the VM until the
session's status channel opens; `hunt-ctl stop` drops them.

The *Desktop* tab next to it (`apps/client/src/desktop/DesktopPanel.tsx`) shows the VM's desktop, where the agent drives
Chromium, through the Waymote SDK (`@rockorager/waymote`), with audio off. Vite patches the SDK
(`apps/client/scripts/waymote-patch.utils.ts`): unpatched it drops the burst of chunks the gateway sends a new client,
keyframe included, and a desktop that stands still sends no other, so the tab stayed black. The first time the tab shows, it calls
`desktop_open` (`apps/client/src-tauri/src/remote/desktop.rs`), which asks the gateway whether the VM runs (it is not
started), forwards a free port on this Mac's 127.0.0.1 to the VM's 127.0.0.1:9231 over the shared SSH connection
(`ssh -O forward`), checks `/healthz` with Hunt's origin and returns `http://127.0.0.1:<port>`, from which the SDK opens
its WebSockets (`/stream`, `/control`): SSH forward → `hunt-proxy`, which checks the origin → Waymote on 127.0.0.1:9230.
The forward is kept per session and reused while the desktop answers through it; it is cancelled (`ssh -O cancel`) when
the session's agent or the session ends and when Hunt quits, and otherwise ends with the SSH master. When the stream
loses its connection, the panel calls `desktop_open` again, which replaces a forward that no longer answers. The panel
stays mounted while another tab shows, so the stream survives tab switches. The VM's output stays at 1280×720, scaled
into the panel: Debian 12's sway 1.7 reports its headless output without modes, so Waymote's resize finds no output.
The stream carries no pointer, so this Mac's own, which does not lag, is the only one: the desktop's cursor theme
(`apps/session/vm/desktop/start`) makes every cursor of sway and Chromium one transparent pixel, at the price of the
hand and the text cursor; a VM whose release predates the theme shows its pointer too.
Clicking the stream gives it the keyboard: Escape and every ⌘ combination go to the VM instead of Hunt, since the stage
is a remote input that Hunt's shortcuts skip (`isRemoteInput` in `src/ui/shortcuts.utils.ts`); clicking outside gives the keys
back. The SDK sends each key as its Linux key code in the gateway's US layout, plus its character while no modifier is
held; ahead of it, `desktop/key-translator.domain.ts` sends ⌘ as Ctrl, a character typed with ⌥ (@, |, [ on a German Mac) as
text, and a ⌘ or ⌃ letter shortcut on the US key of the letter the Mac's layout typed, so ⌘Z on QWERTZ is Ctrl+Z.

The gateway keeps no sessions. Its edge proxy `hunt-edge` (Caddy in Docker on port 8080 behind the load balancer)
serves only the load balancer's address ranges, removes IAP's headers and cookies and forwards every preview host with
its Host header to `vm-hunt-s-<short id>.c.<project>.internal:8080`: the session VMs' global internal DNS names, which
carry no zone, are the whole routing table, so the edge finds a VM in whatever zone it is with one lookup.
A request it cannot deliver (502, 503 or 504, because the VM is off, still booting or in no session zone) goes to
`hunt-wake.service` on 127.0.0.1:9180 (`apps/gateway/src/wake/wake.main.ts`). It looks the VM up in every zone through the
Compute Engine API with the gateway's service account, starts or resumes it for a page load, at most once every 30
seconds and never for a script's request of a tab already open, and answers with a page that reloads every 5 seconds
until the VM answers. A VM the gateway is moving to another zone (below) gets a reloading page as well; hunt-wake
itself never moves a VM, and a start it requests in a zone without capacity fails quietly until the session is
started from Hunt.
A second listener on port 8081 serves the load balancer's backend without IAP: it forwards only
`<short id>-<port>-open.<domain>` the same way and answers 503 for a VM that is off, without starting it.

The gateway API (`hunt-api.service`, `apps/gateway/src/gateway-api/gateway-api.main.ts`) is the control plane of the session VMs, with the
contract of `libs/domain/src/gateway-api/gateway-api.types.ts`. It listens on the Unix socket `/run/hunt-api/api.sock`, which only the
system user `hunt-gw` opens. On the gateway, sshd forces `/usr/local/bin/hunt-api` (`apps/gateway/vm/hunt-api`) on
every user outside the group `google-sudoers` (`/etc/ssh/sshd_config.d/20-hunt-api.conf`, without a terminal, port or
socket forwarding, agent or X11 forwarding and `~/.ssh/rc`): it accepts only `hunt-api <method>` and runs the forwarder
`apps/gateway/src/gateway-api/gateway-api-forwarder.main.ts` as `hunt-gw` through sudo, the one command `/etc/sudoers.d/hunt-api` allows. The
forwarder sends one line `{caller, method, params}` over the socket, with sudo's `SUDO_USER` as the caller, and copies
the events to stdout; admins call `hunt-api <method>` the same way. `apps/gateway/src/gateway-api/gateway-api-protocol.utils.ts` checks the
method and parses the params into the value objects of `libs/domain/src/session/` and `libs/domain/src/remote-secrets/`
(session IDs are lowercase UUIDs, repositories `<owner>/<repo>`, branches valid Git branch names), which the server
passes on.
The VM methods go through `apps/gateway/src/session-vm/session-vm.service.ts`, which the poller uses as well: `sessions.provision`
creates `vm-hunt-s-<short id>` from `tpl-hunt-session` unless it exists in any zone. It tries the session zones in
order, `/etc/hunt/session-zones`, which `hunt-ctl install` writes from the gateway's instance metadata
`hunt-session-zones` (comma-separated, zones of any region; without it the gateway's own zone), and
moves on to the next only when Compute Engine reports a stockout (`ZONE_RESOURCE_POOL_EXHAUSTED`) for the machine type;
any other error of the creation ends the call. Every VM it creates goes on the subnet of its zone's region that bears
the name of the template's subnet (read once from the template), so each region of the list needs such a subnet with
Cloud NAT. When every zone is out of a C4D type, it tries the zones again with the same shape of C4 and then of C3D
(`fallbackMachineTypes` in `libs/domain/src/session/session-machine-type.types.ts`), and fails naming every type and
zone only when all are out. Changing the list takes effect with the next install. A stopped VM whose own zone reports a stockout for its start moves to the first other session zone with
capacity, in list order: the gateway snapshots its boot disk (`vm-hunt-s-<short id>-move`), renames the VM to
`vm-hunt-s-<short id>-moving` and creates a VM from the template in the other zone with a boot disk Compute Engine makes
from the snapshot and the old VM's labels, machine type and metadata (a creation a stockout refuses leaves no disk
behind, and the following zone is tried), then deletes the renamed VM and the snapshot; when every zone is out, the VM
gets its name back and the call fails naming the zones. A disk can be snapshotted six times an hour, so repeated starts
while every zone stays out fail on the snapshot after that. The VM keeps its name and disk contents but gets a new
internal IP and instance ID, which the client records from the call's result. A move a crash left unfinished is finished
or rolled back by the next `vms.start` or `sessions.provision` of the session, and `vms.delete` removes its leftovers.
A suspended VM whose zone is out of capacity for its resume is stopped first, which discards its saved memory, and then
moved the same way once it is off. The new VM is labelled `hunt-role=session`,
`hunt-session=<short id>`, `hunt-origin=desktop` and `hunt-owner=<caller>`, records the session's ID, repository,
branch and title in its metadata and refuses a VM that holds another session (`conflict`); it and `vms.start` start a
stopped VM, resume a suspended one, wait out a shutdown in progress, wait until the VM answers over SSH and its startup
script wrote `/var/lib/hunt/session-ready` (the same command puts the remote secrets on it), install the staged session release,
streaming `creatingVm`,
`startingVm`, `movingVm`, `waitingForVm` and `installingRuntime`. Concurrent calls of one method for one session share one
operation; the second hears its progress from the start. `vms.delete` deletes the VM with all its disks and answers
`alreadyGone` for a VM that does not exist; `sessions.list` lists the session VMs of every zone of the project.
`secrets.list` answers names and hints only, `secrets.set` and `secrets.delete` change one remote secret at a time, and
the journal names the secret, never its value.
Running requests go on when their caller disconnects, and a reload after
an install lets them finish before the new release starts. `journalctl -u hunt-api` shows one line per request with its
caller and its outcome, and one per Compute Engine call (method, resource, HTTP status, duration) and per command on a
session VM (what it does, outcome, duration, and the end of stderr when it failed).

`hunt-api`, `hunt-swf` and `hunt-wake` run as `hunt-gw`, which `hunt-ctl install` creates. `hunt-firewall.service`
keeps every other user on the gateway, containers and the edge proxy included, off the metadata server, whose token
can create, start and delete VMs; only root and `hunt-gw` reach it, and everyone keeps DNS and NTP through it.

The *Terminal* tab (`apps/client/src/terminal/TerminalPanel.tsx`, xterm.js) shows one tab per process of the app, like
the tabs of a local terminal. Each service of `hunt.json` gets a tab that takes input while the service runs: it
attaches, as `agent`, a view session grouped with the session `<name>` of the service's tmux server
(`tmux -S /run/hunt-service-<name>/tmux`), destroyed when it detaches; while no server runs, a failed service's tab
follows the log (`tail -F ~/logs/<name>.log`, which takes no input), and a stopped one's shows no terminal but its Start button, so that it
does not keep showing the last run's output (`terminalTabs` in `terminal/terminal-tabs.utils.ts`). Each window of the
tmux session `app`, in which the agent runs its other long-running processes, gets a tab that takes input: it attaches
to a tmux session of its own grouped with `app`
(`hunt-view-<terminal id>`, no status bar, mouse on for the wheel, while a drag selects in xterm.js; destroyed with the terminal), so several tabs show different windows
at once. Every window logs to `~/logs/<window name>.log` through the VM's `/etc/tmux.conf` (`apps/session/vm/tmux.conf`,
which `hunt-ctl install` puts there and loads into a running server), whose hooks are those of this Mac's configuration
(below). "+" opens a shell in a new window `shell`, `shell-2`, …, × ends a window after a confirmation, and a
package.json script run from the editor gets a window that stays after the script ended, with its exit code and *Run
again*, as on this Mac. The panel lists the windows
(`tmux list-windows`) and the services (`preview_status`) when it shows, then every 5 s while the session is connected.
The backend (`apps/client/src-tauri/src/remote/terminal.rs`) runs `ssh -tt … sudo -n -iu agent …` in a local pseudo
terminal (`portable-pty`), so the programs see a real TTY and keep their colors. A terminal joins the shared SSH
connection when one is open but never starts it, and streams its output to the window that opened it as base64 chunks
(`terminal:output`, then `terminal:exit`). It connects when its tab is first shown, stays connected while another tab
shows, and ends when its process is gone, with the session's panel, its window or a reload; the processes keep running.
A VM that is off is not started for it.

On this Mac the *Terminal* tab works the same way, with the bundled tmux 3.8 (`scripts/buildTmux.ts`, a static build
Hunt ships as a sidecar next to its executable; `client:tmux` builds it). Every family (a session and its sub chats) has
a tmux server of its own on the socket `$TMPDIR/hunt-tmux/<root session id>` (`hunt-tmux-dev` for a debug build), so
the windows of a local session and of its sub chats are one list. Whenever a local agent starts or a terminal opens,
Hunt writes the worktree's `.hunt/tmux`, a wrapper that starts that binary on that socket with `.hunt/tmux.conf`
(`apps/client/src-tauri/src/terminal/tmux.rs`); every tmux call of Hunt and of the agents goes through it, so the server always
starts with Hunt's configuration. A server that outlived an app run that ended without quitting (a crash, a restart of
`tauri dev`) loads the configuration the first time the app writes it in a run, and each of its live panes without a log
pipe gets one. The agents on this Mac get its path in their system prompt
(`apps/client/prompts/session/terminals.system-prompt.md`) and run their long-running processes as windows of its session `app`.
The configuration's hooks give every pane without a log pipe one into `.hunt/logs/desktop/<window name>.log`, after a
new window, pane or session and after any `pipe-pane`, so that a `pipe-pane -o`, which closes an open pipe, never ends
a log; a log moves to `.log.1` beyond 20 MiB when its window starts. Every window on this Mac names the Hunt session it
belongs to in its window option `@hunt-session`: Hunt sets it for a shell to the session whose panel opened it and for a
script window to the session that last ran its script, and `.hunt/tmux` sets it for a window an agent creates, from the
`HUNT_SESSION_ID` Hunt gives each local agent (the configuration keeps the variable out of the panes). A window on the
VM belongs to the session there. A tab of a window of another session of the family carries that session's mark, and
`.hunt/sessions.md` tells the agents how to list the owners. A local session's panel shows these windows and opens a shell when it first shows
without any; a remote session's panel adds them, marked "(Mac)", to the VM's. A sub session has no panel of its own: its
*Terminal* tab is its session's (`terminalSessionId` in `app/App.tsx`), which stays mounted between the two, so a sub
session of a remote session shows the VM's services and windows, its "+" and the scripts run from its editor open their
windows where its session's do, and `hunt-client terminal` reads and sets that panel. A package.json script run from the editor
gets a window named after it, which stays after the script ended (`remain-on-exit`) with its exit code and *Run again*
(`respawn-pane`, then an empty `pipe-pane`, after which the hook opens the log again); running the script again
reuses that window. The panel lists the windows
when it shows and every 5 s, also behind other tabs, which keeps the tab's green dot current: a script, a service or a
process of an agent runs. The servers end when Hunt quits, when their session is deleted and when it is handed to a VM;
a reload or another session leaves the processes running.

While a remote session is connected, Hunt syncs its files between the worktree on the VM and the local worktree in
both directions (`apps/client/src-tauri/src/remote/sync.rs`, triggered by `apps/client/src-tauri/src/session/sync.rs`),
so the *Diff*, *Editor*, *Architecture* and *PR Description* tabs work as for a local session, next to
*Terminal*, and edits made here reach the agent. Each side lists the files Git sees there (tracked and untracked, not
ignored, so no `node_modules` or `.env*`) and the ignored files in the folders the repository's `hunt.json` names as
`remoteSyncInclude` (`"remoteSyncInclude": ["tmp"]`; the contract below), with size, modification time, execute bit
and whether they are links; the
state after the last sync, kept in `remote-sync/<id>.json` in the app data folder, tells which side changed a file. A
file changed here goes to the VM, also when the agent changed it too (the local version wins), unless its content is
still the one of the last sync; a file changed only on the VM comes here; deletions follow the same rule; equal size,
modification second and mode count as in sync. Before the first sync, a file counts as changed here only when it
differs from the snapshot both sides started from (`refs/hunt/<id>/handoff`, or for an adopted session
`refs/hunt/<id>/adopted`) or is an ignored file of a `remoteSyncInclude` folder, which no snapshot holds; otherwise it
takes the VM's version. Later, a file without a recorded state counts as
changed here only when it exists here in another state than when the sync left it alone; one that is missing here comes
from the VM.
A file that exists on a side without being listed there (other ignore rules on the Mac and the VM) is never touched.
On a case-insensitive Mac the VM's spelling wins, and two VM files whose names differ only in case are reported instead
of synced. rsync (`hunt-ctl install-tools` installs it on the VM) copies the files over the session's SSH connection as
`agent`, links go to the VM as their text: files from the VM land in `.hunt/sync-staging` first (links last) and
replace a local file only while it is unchanged since the listing, never below a local link and never as a link that
could lead outside the worktree. A link the agent makes with an absolute target (`ln -s /…`), or one whose target
climbs after a name (`a/../b`), is not brought here: the chat names it on every sync, and bringing the session back
refuses until it is gone. Replace it in the terminal of the VM with a relative link that climbs only at its start
(`../shared/config.json`), with a copy of the file, or delete it. What completed is recorded even when a later step fails, and a file that cannot move (a folder on the
other side) is reported in the chat without stopping the rest. The listing and the deletions on the VM run as `agent`
through `sudo`, so they do not keep the VM awake. The sync is live (below): a change on either side reaches the other
within about 0.1 s. A full sync, which lists both sides, runs when the session connects, when the live channel
(re)opens or asks for one, after every turn that ends, and whenever a live sync cannot tell a change file by file (a
folder moved here); a save, move, delete, revert or shelve in Hunt has the local side listed anew, and a prompt and a
diagram refresh wait until local changes reached the VM. Without the channel (a VM on an older release, or while it
reconnects) a full sync also runs after every tool call and every 10 seconds while a turn runs. After every sync that
may have moved either, the session's branch points at the same commit here and on the VM
(`apps/client/src-tauri/src/remote/commit.rs`): when the agent committed on the VM, the local branch follows (the commit is
fetched as `refs/hunt/<id>/head`), and when a commit was made here, with Hunt's changelist or any tool in the local
worktree (seen through the worktree's `logs/HEAD`), the VM's branch follows (the commit goes there as
`refs/hunt/<id>/local`); the following side keeps its files, which the sync made equal already, so the diff shows what
is uncommitted on both sides, as for a local session. The VM's branch also follows a local branch rewritten meanwhile
(a rebase before a push while the session was not connected) as long as it still points at the commit both last agreed
on. When both sides committed since they last agreed, neither follows, and the chat says so with the reset to make.

The Claude Code transcripts move beside the files, live and both ways (`apps/client/src-tauri/src/session/transcripts.rs`,
`remote/transcript_sync.rs`): the transcript helper on the VM (`apps/session/src/sync/transcript-helper.main.ts`, started over the
same SSH connection as the sync helper) watches the agent's project folder `~/.claude/projects/<slug>` there and reports
every file the agent writes (the session's transcript, its subagent transcripts, tool results; the memory excepted) as
it grows, from the offset this Mac holds, and Hunt appends the complete lines, with their paths moved here, to a mirror in
the local project folder of the worktree, so a sub chat can read the running turn of its session. The other way, Hunt
watches the local project folder and sends the files this Mac owns, the transcripts of the session's sub chats, to the
VM's project folder the same way, so the agent on the VM can read what its sub chats did. Every offset is remembered per
side (`remote-sync/<id>.transcripts.json` in the app data folder), so a channel that reopens asks only for what is
missing; a mirror that changed under the stream is pulled from the start again, and a VM copy that is not as long as
expected is sent from the start again. The protocol is in `apps/session/src/sync/transcript-protocol.types.ts`. A second
stream of the same kind, on a second helper over the same connection, mirrors the terminal logs between `~/logs` on the
VM and `.hunt/logs` in the local worktree: this Mac owns `desktop/`, the logs of its tmux windows, which land in
`~/logs/desktop/` on the VM, and the VM everything else, the logs of its services and windows. Its offsets are kept in
`remote-sync/<id>.logs.json`, and forgetting the session's sync deletes the logs it brought. As with the transcripts,
only complete lines cross, so a progress bar without a line break shows with the next one. While the
stream has no channel (a VM on an older release, or while it reconnects), the sync after every turn that ends copies
the session's transcript from the VM into the local project folder instead, as a backup for a VM that gets lost
(`back_up_transcripts` in `apps/client/src-tauri/src/remote/retrieve.rs`); the backup and the retrieval leave the sub
chats' transcripts alone, whose copies on the VM are the stream's. The records from the VM keep its permission mode
until the session runs here again, and the memory stays on the VM for the merge below. The
changelist's *Commit* commits the checked files in the local worktree, with this Mac's Git, hooks and identity, as for
a local session, after a sync that sent the local edits to the VM and while no other sync runs; the VM's branch then
follows the commit. *Push* pushes the commits to the branch the session was created from on `origin` from this Mac
with its Git credentials, as for a local session, once the branch points at the same commit here and on the VM; when
that branch on `origin` moved on, the local branch is rebased onto it here, with the local Git identity, and the VM's
branch moves to the rebased commit (`remote::commit::move_vm_head`: the commit goes to the VM, whose worktree is reset
to it with its uncommitted changes stashed meanwhile). Only a poller session's branch is pushed from its VM
under its own name with the poller's stored token (`hunt-ctl push --stored`), so that the push shows the GitHub App
like its agent's commits. While the session is not connected to its VM, *Commit*, *Push* and the branch menu's rebase,
merge and update work on the local worktree alone, as for a local session, and the VM's branch follows at the next
connect.
*WebStorm* is switched off for a remote session and its sub chats. Its `node_modules` install leaves the lockfile alone (`npm ci`, `--frozen-lockfile`). The chat header
shows when the last sync succeeded, and the chat shows a failure. A diagram refresh runs on the agent on the VM,
against the session's diff base, and Hunt copies `.hunt/diagrams/dependencies.react-flow.json` back afterwards. Known limits: an edit that keeps
a file's size within the same second it was last synced in goes unnoticed until the next change, and line-ending
conversion (`core.autocrlf`) makes the two sides' contents differ, so it should stay off for remote sessions.

The live sync runs over a channel to a helper on the VM that the client starts over the session's shared SSH
connection and keeps open (`sudo -n -u agent /opt/hunt/node/bin/node /srv/hunt/current/session/syncHelper.mjs
<worktree>`, `apps/session/src/sync/`; client side `apps/client/src-tauri/src/remote/channel.rs`). The helper watches
every folder of the worktree that Git does not ignore, and those in or leading to a `remoteSyncInclude` folder of the
VM's `hunt.json`, and speaks NDJSON on stdin and stdout
(`apps/session/src/sync/sync-protocol.types.ts`): it reports changed files with their state and, up to 1 MiB, their content,
applies the writes, links and deletions the client sends and acknowledges them without echoing them back, says when
`HEAD` may have moved and asks for a full sync after a change of the ignore rules, of `remoteSyncInclude` or a failed
watch. The local watcher
reports paths after 50 ms. A live sync plans like a full one, from both listings as the last sync left them with only
the reported paths replaced, and moves small files through the channel and larger ones with rsync; measured with
7,373 files at the round trip of IAP, a change takes about 80 ms from the VM here and 50 ms the other way. When both
sides change the same file within that time, the local version wins and the chat names the file. The channel opens
again after it ended, waiting 1 to 30 seconds after each failure in a row, and the full sync after it brings what
changed meanwhile. Mutagen (no longer released) and Syncthing (a fixed delay of about 1.4 s) were measured against
this channel and left out.

Only one side writes while the two cannot sync (`apps/client/src-tauri/src/session/link.rs`). The local worktree may
change while the channel is open or the agent of the VM is connected, and while the gateway says the VM is off (the
next sync sends the changes). Otherwise it is locked: the VM runs without a connection here, or neither it nor the
gateway can be reached. Hunt then refuses its own writes (saves, moves, deletions, revert, shelve, unshelve, commit)
and its editors turn read-only; editors outside Hunt are not held back. A chat of the locked worktree (the session's or
a sub chat's, in the chat pane or the sub chat popover) connects the session to its running VM on its own
(`apps/client/src/sessions/remote/vm-connect.hook.ts`), which brings the sync back and lifts the lock, and shows the connect's step
meanwhile; only a failed connect offers *Connect* to try again, and a VM that cannot be reached offers *Continue
locally*. A locked session is checked again every 15 seconds. *Continue locally*
(`continue_locally`) makes the session local with the files as last synced and the conversation as of the agent's last
finished turn; once the VM can be reached (tried every minute and at each start of Hunt), Hunt stops the session
there, fetches a snapshot of what the agent left as `refs/hunt/<id>/abandoned` and deletes the VM.

Bringing it back (`retrieve_session`) stops the relay, syncs once more, snapshots the VM's worktree on top of the
agent's commits (`refs/hunt/<id>/retrieve`) and fetches it. Files only the VM has that this Mac ignores (global
excludes, files the agent added with `-f`) are brought here once nothing else differs, and only where this Mac has
no file of that name or the same one; another local version stays and is named. Files only this Mac has that the VM
ignores stay.
Only when the snapshot then holds the files of the local worktree, the local branch holds no commit the VM lacks and
nothing changed here meanwhile does the branch move to the agent's last commit; otherwise the retrieval names each
differing file with its side and the ignore rules that apply (or the local commits) and moves nothing.
The transcript returns and gets the session's permission mode from before the handoff in place of the VM's. Then Hunt has the gateway delete the
VM with its disks (`vms.delete`), as it does when a remote session is deleted. A session whose VM no longer exists
(deleted by the gateway after a week off, see below, or outside Hunt) comes back with what this Mac has, the local worktree as the file sync left it and the
conversation as of the agent's last finished turn, which the sync backed up, as soon as it is brought back or a prompt
tries to connect it; the chat says so, and the session can be handed off again. A deletion that fails, for example
offline, is kept in `remote-cleanups.json` in the app data folder and retried at the next start of Hunt, once the main
window passed the remote settings. Hunt deletes no VM whose recorded name is not the session's `vm-hunt-s-<short id>`.
What the agent changed in the memory is merged into the local one three-way against what the handoff sent
(`apps/client/src-tauri/src/remote/memory.rs`): a file only the VM changed takes its version, one both sides changed
keeps the local version with the VM's next to it as `<name>.remote-<id>.md`, and `MEMORY.md` takes the VM's added and
removed lines.

The gateway's poller `hunt-swf.service` (`apps/gateway/src/swf/swf.main.ts`, its `Poller` in `poller.service.ts`) starts a session for every open GitHub issue
labelled `swf` in the repositories that the gateway's instance metadata `hunt-swf-repos` lists (comma-separated
`<owner>/<repo>`), with at most `hunt-swf-max-sessions` (default 2, at most 10) at once. The infrastructure repository
sets both; the poller reads them from the metadata server at every poll, so a change needs no restart, and an invalid
value keeps it idle. Every 30 seconds it lists the open issues through GitHub's REST
API and, while fewer of its VMs
(label `hunt-origin=swf`, any status but `TERMINATED`, `STOPPED` and `SUSPENDED`) are up than the limit allows, claims the oldest
issue: `swf` becomes `swf:plan` (the labels `swf:<step>` for every step of the pipeline, `swf:question`, `swf:done` and
`swf:failed` are created when missing) and the poller posts its **pipeline record**, one comment on the issue that it
edits in place at every transition (a status line for people, `<!-- hunt:pipeline {…} -->` for the poller; the model
`libs/domain/src/swf/pipeline.domain.ts`, stored by `pipeline-record.client.ts`), so that a restart loses nothing. The record
keeps `runs`, one entry per run of a step in the order they ran, repeats and returns included (`n`, `step`, `startedAt`,
`endedAt`, `outcome` — `running`, `passed`, `returned` with the number of `findings`, `failed`, `restarted` — and `cause`,
the run whose findings sent the step back), the data of the pipeline graph the client renders, and the step settings the
poller found at the claim (`settings`), the returns per step that sent the issue back (`returns`) and the gate failures of
the current step result (`gateRuns`). The record names its own comment
(`recordId`) and its `version` (`RECORD_VERSION`, 4); a record of an older version is a problem the poller reports,
and its issue is left alone. On the VM `.hunt/swf/pipeline.json` in the worktree holds the pipeline and
`.hunt/swf/steps/<nn>-<step>.md` the step result each run ended with: the **swf runner** on the session VM (below) writes
both and the record comment mirrors `pipeline.json` (`hunt-ctl swf-record <id>` puts the pipeline there once, before the
runner starts; it never counts as activity). `hunt-ctl status` reports
the pipeline as `swf` (`null` without one), and `.hunt/` neither syncs nor
is committed, so a client that pulls the session gets the pipeline from the VM, not from GitHub: Hunt gives the adopted
session the mode `swf` (`SessionRecord.mode`, `store.rs`; `git-review` for a pull request review, else `edit`) and pulls
`.hunt/swf/` into its local worktree (`apps/client/src-tauri/src/session/swf.rs`) when the session is opened, after every turn
the status channel reports ended and with the retrieval, announcing each pull as `swf:pulled`; the Factory tab reads the
folder there (`read_swf_pipeline`, `read_swf_step`), also once the VM is gone; the issue moves to the `inProgress`
status of `swf.projectStatus` (`In Progress` by default) in every project (Projects v2) it is an item of (the
`Status` option matched case-insensitively; a project without one is left alone, and a failure, such as the app lacking
the organization permission "Projects: read and write", is only logged). Then it does what a handoff does, with the gateway's service account instead
of a Mac: the session VM service (`apps/gateway/src/session-vm/session-vm.service.ts`) creates `vm-hunt-s-<short id>`
from the configured instance template (labelled `hunt-origin=swf`, without an owner), records the session, repository,
title and issue in the VM's metadata (the branch follows once the plan step created it, through `hunt-ctl set-branch`),
waits for the startup script and installs the staged session release, over `gcloud compute ssh
--internal-ip` (OS Login as admin, one shared SSH connection per VM); `hunt-ctl install-tools` follows.
`hunt-ctl clone` clones the repository from GitHub as `agent` on its default branch (`--branch` checks an existing
branch out instead, as for a VM that replaces one of an issue in progress, below) with the App's bot as committer
(`<slug>[bot]`, `<id>+<slug>[bot]@users.noreply.github.com`, passed as `--git-name` and `--git-email`) and the issue's
first assignee as author (profile name, `<id>+<login>@users.noreply.github.com`, passed as `--git-author-name` and
`--git-author-email`), so GitHub shows the commits as the assignee's, committed by the App. An issue no person is
assigned to fails before a VM is created. Hunt names no
branch: the plan step creates it by the repository's branch rules. The repository's
private files follow through `put-files` when the Secret Manager secret `HUNT_SWF_FILES_<owner>_<repo>` (every
character a secret name cannot hold becomes `_`: `HUNT_SWF_FILES_unshoppable_app-framework`) holds a version: a gzipped
tar archive of the ignored files a handoff copies from the Mac, such as `.env.private`, with paths relative to the
repository's root and at most 64 KiB, which the infrastructure repository's README shows how to add. A secret without
a version, or one the gateway may not read, means no private files and a warning in the journal; a version that is no
such archive fails the setup. Then `session-config`,
`put-files --claude` with `hunt-session.json`, `deps`, `swf-record` with the pipeline, `start` (which enables the runner,
`hunt-swf-runner.service`, for a session of origin `swf`) and `wait` follow as in a handoff; `hunt-session.json`
holds the `model` and `effort` of the plan step (`swf.steps.plan`, else `swf.model` and `swf.effort`) as its
`configOptions`, which the relay applies to the session's conversation; before each step's fresh conversation the
runner writes that step's options there. Without them, or with a model Claude Code does not know (the relay's journal
says so), Claude Code's defaults apply. The system prompt is
the remote, Git and question parts a handoff appends (`libs/domain/prompts/`, which the app and the poller compile in),
the swf workflow `libs/domain/prompts/swf/0-system-prompt.md` with the issue's labels and branch, the repository's services and
its `hunt.agent.md`; the parts Hunt takes from its user's settings (response style, guardrail offer, diagram language)
do not exist on the gateway. The relay reads it from `hunt-session.json` for every conversation, so each step's fresh
conversation starts with it.

The **steps of the pipeline** (`libs/domain/prompts/swf/`, see its README) are split between the VM and the gateway:
`plan`, `implement`, `verify`, `review`, `pr` are agent steps, which the **swf runner** on the session VM drives
(`hunt-swf-runner.service`, `apps/session/src/swf-runner/swf-runner.main.ts`, as the user `agent`, enabled by
`hunt-ctl start` for a session of origin `swf` only); `pr-gate` and `merge` wait for GitHub and are the
poller's own, as is every wait for a person. The runner sends each agent step's prompt into a **fresh conversation**
(`sudo -n hunt-ctl clear <id> --keep-stored`, the agent's one sudo rule beside `hunt-ctl service`; the relay restarts
with a new ACP session and the tokens the VM stores), never while a turn runs; a connected desktop does not hold it
back: the restart drops the desktop's connection, and Hunt connects again on its own and loads the new conversation, so
that a person watches the pipeline live. It watches the
relay's `/run/hunt/status.json` (`fs.watch` with a poll every ten seconds, since the relay's runtime folder is created
anew with every restart) for the turn's end; it connects to the relay's socket only to send a prompt. What earlier
steps did is in `.hunt/swf/steps/`, which the prompts point the agent at. The agent ends an agent step with a **step
result**, the file `.hunt/swf/result.md` of the worktree that carries `<!-- hunt:step {…} -->`
(`libs/domain/src/swf/step-result.utils.ts`); once the turn ended, the runner moves the pipeline on (`acceptResult`), keeps the
file as `steps/<nn>-<step>.md`, posts it as a comment on the issue with `gh` (the wrapper reads the GitHub token the
poller refreshes), moves the label to the next step, saves the record comment and sends the next prompt, within seconds
instead of a poll. An unusable result is discarded and the agent told why in the same conversation. A turn that ends
without a result costs one `gh issue view` of the labels: `swf:question` means the agent asked and the runner waits
for the poller to bring the answer, `swf:failed` that it gave up, else one reminder (`nudge.user-prompt.md`), and the
issue is marked `swf:failed` when the next turn ends the same way. A person's slash command (`/compact`) ends the
agent's turn too, as its own prompt or steered into the running turn; the relay reports such a turn
(`lastTurnTookCommand` in `status.json`, `apps/session/src/relay/slash-command.utils.ts`), and the runner sends the
agent on with `continue.user-prompt.md` instead, which spends no reminder. Each run records the ACP session of its
conversation (`sessionId`, the Claude Code session ID), and the runner copies that conversation's transcript
(`$CLAUDE_CONFIG_DIR/projects/<slug>/<sessionId>.jsonl`) to `.hunt/swf/transcripts/<nn>-<step>.jsonl` whenever no turn
runs, and once more after the `clear` of the next step, when the stopped relay has written it completely; a failed copy
is logged and holds nothing up. The relay asks for summaries of the agent's thinking
(`thinking: { type: "adaptive", display: "summarized" }`), without which the transcript's thinking blocks stay empty.
`plan` reads the issue and the repository's guardrails (README, CLAUDE.md, rules, skills, ADRs, `hunt.agent.md`), asks
every question only a person can answer, creates and pushes the session's branch by the repository's branch naming
rules (its guardrails and the step's skill say which) and writes the plan with the acceptance criteria for the steps
that follow; its
result names the branch (`<!-- hunt:step {"step":"plan","branch":"<name>"} -->`), which Hunt checks the worktree is on
and records in the pipeline and the VM's metadata.
`implement` carries out the plan of `steps/01-plan.md` or fixes the findings the prompt names, runs the repository's
checks, commits and pushes. An agent step with a **gate** (by default `implement`, with every check of hunt.json) is
done only when the gate is green: once the agent wrote `result.md`, the runner runs the gate's checks and
`git status --porcelain`, logs each check under `.hunt/swf/gate/<nn>-<name>.log` and sends a red check or a dirty
working tree back to the agent in the same conversation (`gate-failed.user-prompt.md`) instead of moving on; that is no
return. After more than `swf.maxGateRuns` failures of the step's result the agent is told to ask the people instead
(`gate-escalate.user-prompt.md`). `verify` verifies every acceptance criterion (in the browser with the Playwright tools
for anything the user sees), running a check of hunt.json only where a criterion needs its output, since the gate ran
them; its findings at or above the step's `minSeverity` send the issue back to `implement`. `review`, whose conversation is fresh and did not write the change, reads the
diff as a code reviewer against the issue, the steps' results and the repository's review criteria (the review step's
skill): its findings at or above `minSeverity` send the issue back to `implement` too, the lesser ones stay in the step
result as suggestions. `pr` opens the pull request (`Closes #<issue>`)
and cleans up the VM. At its first poll after the pull request opened, the poller moves the issue once to the
`inReview` status of `swf.projectStatus` (`In Review` by default) in its projects (`inReview` in the record). The
poller decides `pr-gate` and `merge` from GitHub's state of the pull request alone: its `reviewDecision`, its merge
state and whether the head commit's checks are done; it knows no particular reviewer or workflow. `pr-gate` waits
until the head commit's checks are done (passed or failed). Then a person's change request goes back to `implement`
with the review's text; an approval goes on to `merge`, be it GitHub's `reviewDecision` `APPROVED` (set by a person or
by a review workflow of the repository, such as a scoring GitHub Action) or a person's approving review; without one
it requests the issue's assignees (or its author) as reviewers, mentions them once and waits. A pull request GitHub
reports as `BLOCKED` despite an approval waits at `pr-gate` too. A repository without a workflow that approves thus
has every pull request approved by a person, and one whose head commit never gets a check waits at `pr-gate` for
good. No step sends a failing check back: the gates, `verify` and `review` made sure of the change before. `merge`
updates the branch when it is behind the base, merges it with `swf.mergeMethod` (`squash` by default) when GitHub
reports it mergeable (it waits while the head's checks run), sends conflicts back to `implement`, and goes back to
`pr-gate` when GitHub reports the pull request `BLOCKED` once its checks are done (a withdrawn approval, a failed
required check). A record or label of an earlier release at the retired steps `checks` or `human-review` reads as
`pr-gate`, and is replaced at the next change of step. After every return to `implement` the pipeline runs `verify`
and `review` again before the pull request waits at `pr-gate` once more. Each return
counts for the step that sent the issue back (`returns` in the record, the status line says `return n of m (<step>)`);
once a step's returns exceed its `maxReturns`, the implement step is an escalation: the agent is told to ask the people
instead (`2-implement-escalate.user-prompt.md`), and that step's count starts anew, as every count does after the plan.
Every agent step has a skill the repository keeps (`.claude/skills/<name>/SKILL.md`) and names under
`swf.steps.<step>.skill` of its hunt.json: the step's prompt tells the agent to invoke it first (the review's names it as the criteria), and Hunt has no
fallback prompt for a missing one; the step's result, labels and questions stay Hunt's. A merged pull request ends the
pipeline: `swf:done`, the `done` status of `swf.projectStatus` (`Done` by default) in the projects and a comment. A pull
request closed without a merge, a missing pull request or an agent that
ends a step's turn twice without a result (one reminder in between) mark the issue `swf:failed` with a comment; a setup
that fails does so too, and its VM stays for inspection. A person resumes a failed issue whose VM is still there by
taking `swf:failed` off: the poller begins a new run of the failed step that `resumes` the failed one
(`Pipeline.resume`), sets the step's label and hands the pipeline to the runner, starting a stopped VM first; an agent
step goes on in the failed run's conversation with `continue.user-prompt.md` while the relay still serves it, else its
prompt goes into a fresh conversation. An issue without its VM resumes the way a lost VM is replaced (below), once a
person sets the step's label in place of `swf:failed`.

A session VM may disappear while its issue is in progress: the reaper deletes a VM that was off for seven days (see
below), which an issue waiting at `pr-gate` reaches, or a person deletes one. The poller finds such an issue with
one search of GitHub per repository and poll (the labels `swf:<step>` and `swf:question`, no VM of its own listed) and
keeps it going without the VM as far as GitHub takes it: the poller steps run as before, a question waits for its
answer. Once the pipeline needs the agent again (an agent step, or the answer arrived), the poller replaces the VM as it
sets a new session up, but without a new record: a new VM, a clone of the branch the record names, `.hunt/swf/` restored
from the record and the step results on the issue (one `swf-record` per run that has a result comment, so
`steps/<nn>-<step>.md` come back), the step's run ended as `restarted` with a new run of the step (`Pipeline.restart`),
and the runner started, which sends the step's prompt afresh into a fresh conversation; a comment on the issue names
the new VM.

Between the two drivers everything goes through the issue and `hunt-ctl`, never through GitHub polling on the VM, so
that a VM waiting for people can sleep. **Runner → poller**: the record comment, which the runner edits after every
change; the poller reads `pullRequest` and `step` from it and takes over at `pr-gate`. **Poller → runner**: `hunt-ctl
swf-inbox <id>` (root, a JSON object on stdin, no activity) puts a message into `.hunt/swf/inbox/` of the worktree
(`libs/domain/src/swf/swf-inbox.utils.ts`): the pipeline after a transition the poller made (findings of the review or
the merge that send the issue back to `implement`, a review it prepared), which the runner adopts when it is further
than its own or its own waits at a poller step, and the answers to a question (comments after the agent's
`swf:question`), which the runner sends into the agent's conversation. A VM that the idle check suspended meanwhile
the poller starts first (`sessionVmService.start`), as it does when a prompt is pending, and hands the message over at
the next poll. The poller still refreshes the GitHub token of every running VM at every poll and records the agent's
state in the VM's metadata.

Questions work at every step: the agent puts the repository's `swf.questionPrefix` and a colon (`❓ RÜCKFRAGE: ` by
default) in front of the issue's title and replaces the step's label with `swf:question`, so that GitHub's notification
mail carries it in its subject, comments every question at once, starting with the prefix in bold, with a mention of
the assignees and ends the turn with `<!-- hunt:question -->`. While the issue is labelled `swf:question`, the poller
watches it for the answer: a comment by someone other than the app's bot user after the agent's question goes to the agent as a prompt
(`answer.user-prompt.md`) that tells it to take the label back to the step; an answer given in a Hunt desktop needs
none of this. A VM that stopped meanwhile, or one whose step has a prompt pending, is started first through the
session VM service, and the next poll sends the prompt. No prompt goes to a session a Hunt desktop is connected to. Every
poll records the state the issue's labels report (the step, `question`, `done`, `failed`; a closed or deleted issue
counts as `done`) in the VM's metadata `hunt-agent` when it changed, which `sessions.list` reports as `agent` and the
desktop shows in its lists. Only the delivered answers live in the poller's memory, so after a restart a session may
get an answer a second time. Sessions started before the pipeline (issues labelled `swf:running`, no record comment)
are left alone with a warning in the journal.

The target repository takes part with: a `swf` section in hunt.json with the skills of the five agent steps (the
review's holds the criteria the diff is read against), optionally their models, efforts, gates and limits of returns,
its `questionPrefix`, `projectStatus` and `mergeMethod`, and `swf.humanReviewPaths`, which its review workflow reads;
its `checks`, which the gates run; branch naming rules the plan step's skill states; and CI checks on every pull
request, which `pr-gate` waits for. Optionally a **review workflow** (such as a scoring GitHub Action, app-framework's
`ai-pr-scorer.yml` for example) approves the pull requests no person has to review, together with a ruleset of the base
branch that requires an approval; without one, a person approves every pull request. The poller's GitHub App needs
`Checks: read` to see the checks of a head commit; without it the commit seems to have none, and `pr-gate` waits for
good.

The poller acts on GitHub as a GitHub App (`apps/gateway/src/swf/github-app.client.ts`): its App ID and private key come from
Secret Manager (`HUNT_SWF_GITHUB_APP_ID`, `HUNT_SWF_GITHUB_APP_KEY`), as do the Claude Code OAuth token its sessions
run with (`HUNT_SWF_CLAUDE_TOKEN`), the private files of its repositories (`HUNT_SWF_FILES_<owner>_<repo>`) and the
remote secrets (`HUNT_REMOTE_SECRETS`). The
key signs a JWT per request; the poller exchanges it for an installation token per repository, valid for an hour and
scoped to that repository, and renews it twenty minutes before it expires. Its own REST calls, `hunt-ctl clone` and
`hunt-ctl start` take the repository's current token, and every poll gives each running session VM whose token the
poller has renewed the new one (`hunt-ctl github-token`, which replaces `/etc/hunt/github-token` without touching the
relay), whatever the issue's state; a VM that was stopped gets it on the first poll after its start. So the comments,
commits (committer `<slug>[bot]`, author the issue's assignee), pushes and pull requests of a poller session show the
App; the first poll at pr-gate assigns the pull request to the issue's assignees (an issue without any by then fails),
so it is theirs in GitHub's lists even though the App opened it. A leaked token is worth
an hour on one repository. None of the key, tokens or files reaches a log line, a comment or a command line;
`journalctl -u hunt-swf` on the gateway shows one line per decision, Compute Engine call and command on a session VM. Since
the poller's Claude account is not the one of this Mac, `hunt-ctl plan-usage <id>` reads the plan limits of the account a
session VM's relay runs with, with the token stored on the VM (`apps/session/src/plan-usage/`, the token path of
`apps/client/scripts/planUsage.mjs`), for the Factory tab; it hands the token to Node in its environment only and never
counts as activity.

The same service suspends idle session VMs (`apps/gateway/src/session-vm/idle-sweeper.service.ts`): once a minute it lists the running VMs labelled
`hunt-role=session`, runs the idle check of each (`hunt-idle-check --dry-run`, below) over SSH and suspends every VM
whose check reports `idle` through the Compute Engine API, waiting until Compute Engine has saved the VM's memory. A VM
that fails (one still booting does not answer over SSH yet, a suspend Compute Engine refuses) is logged once per failure.
It also deletes forgotten session VMs (`apps/gateway/src/session-vm/reaper.service.ts`): once an hour it lists the VMs labelled
`hunt-role=session` and deletes, with all its disks, every one that Compute Engine reports as suspended or stopped for
more than 7 days (`lastSuspendedTimestamp`, `lastStopTimestamp`). Since a session VM is suspended half an hour after the
agent's, the client's or a preview's last activity, that is a week without anyone touching the session. Right before
deleting, it reads the VM once more and keeps one that was started meanwhile; a VM that names no session is only
reported. A session whose VM went this way continues on the Mac as described above, and `journalctl -u hunt-swf` shows
one line per suspend and deletion.

The labels and metadata of the session VMs are the directory of remote sessions. The start view's "Remote sessions"
button lists them as the gateway reports them (`list_session_vms`), sessions whose agent waits for an answer first,
then running ones. A row starts with the session's mark as the sidebar shows it: the sidebar's letter with its live
state for a session this Mac knows, else a `+` that runs an arc while the agent works and turns amber while it waits
for an answer, as the gateway recorded it; a chip names an agent that asks (amber), finished (green) or failed (red).
A click shows the session; the user chooses this way which session VMs the sidebar lists, since nothing adopts them on
its own. Opening a listed session this Mac does not know asks the gateway for it (`sessions.list`), keeps it when its
VM is in the gateway's project, in any of the session zones the gateway creates session VMs in (`adopt_session_vms`,
`apps/client/src-tauri/src/remote/adoption.rs`), is named after the session and no local session has it: VMs the
gateway's poller started for `swf` issues (`hunt-origin=swf`, `hunt-issue`) and other people's handoffs. An adopted
session gets a record with origin `swf` or
`desktop`, its title, branch, repository and agent state from the metadata and the local checkout among the recently
used repositories whose `origin` is that repository; the sidebar labels it `swf #<issue>` or `remote`. At its start,
every 30 seconds while the sidebar lists a remote session (as often as the poller updates the agent states) and from
the sidebar's *Refresh remote sessions* button Hunt runs the same listing without adopting anything, which brings the
agent state of the remote sessions this Mac has up to date (`remote.agent`), so the sidebar marks a session whose agent
works or asked on the issue before its conversation is loaded. Only the button shows the refresh running.

The same listing keeps a status channel open to the VM of every remote session it reports running
(`apps/client/src-tauri/src/session/relay_watch.rs`, `remote/status_channel.rs`): over the VM's shared SSH connection
Hunt runs the status helper (`apps/session/src/relay/status-helper.main.ts`, `sudo -n -u agent … statusHelper.mjs`), which
reads the relay's `status.json` every second and reports whether a turn runs and whether the agent waits for an answer
whenever that changes (`status-report.utils.ts`), and hands over the annotations of the review widget (above). Hunt stores the report with the session (`remote.relayActivity`), so the
sidebar shows it before the session is opened, and for a suspended VM as last reported, also after a restart of Hunt.
The helper is neither `hunt-ctl` nor a client of the relay and has no terminal, so it does not count as activity: the
VM still suspends when idle, which ends the channel, and nothing here starts a VM. A channel that ends is opened again
by the next listing that reports the VM running; one that cannot be opened (a VM on an older release lacks the helper)
is tried again at the next listing, then after 2 and after 10 minutes. A VM the listing reports not running has no
running turn any more. Its worktree path on
the VM comes from `/srv/hunt/sessions/<id>/meta.json` once Hunt reaches the VM, and the relay replays its conversation
on `session/load`. Its first sync creates a new worktree in the local checkout on the branch the VM has checked out (a
numbered name when the checkout has that branch already), from a snapshot of the VM's worktree; until a checkout is
known it is not synced, and bringing it back is not offered. The × of a remote session in the sidebar (also ⌘W) only
takes it out of the sidebar (`close_session` with ending `forget`): its record, sync state and local worktree go, its
VM keeps running and the list of remote sessions brings it back; the dialog honours *Don't ask again* like a local
deletion. The red trash button beside the send button of a remote session's prompt box deletes the session with its VM
(ending `delete`), after a confirmation that for an adopted session names the other people working on it. Bringing an
adopted session back asks the same way; VMs this Mac deleted or still has to delete are never adopted again.

A remote session keeps its VM, which costs only its disk and its saved memory (about 0.15 EUR a day for 31 GB) while it is
off, until it is retrieved or deleted. Hunt records
when its agent last worked (a prompt it sent, a turn that ended, or the relay's last turn when it connects) and, once
that is seven days ago, asks in the main window whether to retrieve or delete it
(`apps/client/src/sessions/remote/StaleRemoteDialog.tsx`); "Later" asks again three days later. A session VM is suspended by
the gateway after 30 minutes without a running turn, client activity, terminal input or `hunt-ctl` run (15 minutes for
a session the software factory's poller cloned, which waits on people with nothing running; `hunt-ctl start` writes
`IDLE_MINUTES` of `/etc/hunt/idle.conf` by the session's origin): its idle check
(`apps/session/vm/hunt-idle-check`, every minute through `hunt-idle.timer`) decides and the gateway's sweeper (above)
asks it and suspends, but only once 15 runs of the check in a row found nothing that keeps the VM up (`IDLE_CHECKS` in
`/etc/hunt/idle.conf`), so that one run which misses an activity cannot get it suspended; a preview page view or a request other than GET counts too, for at most two hours after the agent
last worked. Services, dev servers and containers left running do not count. A VM cannot suspend itself, so when the
gateway has not suspended it 15 minutes after it first reported idle (`SUSPEND_WAIT_MINUTES` in `/etc/hunt/idle.conf`),
it powers itself off as a fallback. A suspended VM keeps its memory: the next prompt or preview page resumes it within
seconds, with its services, dev servers and containers as they were, and a resumed VM gets the same 15-minute grace as
a booted one (the check sees a resume as a gap between two of its runs). After a poweroff the disk keeps everything: the
next prompt or preview page starts the VM again, the services that were started come back by themselves, and the agent
restarts other dev servers and containers when its task needs them.

Logs: `hunt-ctl` runs over SSH outside systemd and logs its steps to the journal under the identifier `hunt-ctl`
(`journalctl -t hunt-ctl` on the VM): every command's start, its end with the duration, a failure with the exit status,
the functions and lines it failed in and the last 20 lines of its stderr, and the main steps of `install`,
`install-tools`, `stage-session`, `init`, `clone`, `prepare`, `deps` and `start`. The lines name the session ID,
repository, branch and release, never what arrives on stdin; the stderr lines have the tokens of the run and well-known
token formats replaced by `[redacted]`. `status`, `preview-status` and `service status`, which Hunt and the agent poll,
log only their failures. The services of `hunt.json` write their output to `/home/agent/logs/<name>.log`. The
Hunt units set `SyslogIdentifier` to their own name, so no log line repeats it. The infrastructure repository ships the
journal of the Hunt services to Cloud Logging with that identifier as the label `service`, where the steps of a handoff
show up with `labels.service="hunt-ctl" AND labels."compute.googleapis.com/resource_name"="vm-hunt-s-<short id>"`.

#### Command line (`hunt`)

`hunt` reaches the sessions on VMs from a terminal, whether Hunt runs or not (`apps/client/src-tauri/src/cli/`, built
as the second binary `hunt-cli` of the app, whose own binary is named `hunt`). *Settings → Updates → Install command
line tool* links it as `~/.local/bin/hunt` (`platform/cli_install.rs`); `hunt --help` lists the commands. A session is
named by its ID or a start of it of at least 4 hex digits that no other ID starts with, as `hunt sessions` shows it.

- **`hunt sessions [--json]`**: the stored sessions oldest first, each sub chat below its session, with the VM each
  runs on or `local`; `--json` prints them as stored.
- **`hunt vm start|stop|ssh <session>`**: starts the session's VM through the gateway as a connect does (moving it to
  another zone when its own has no capacity); stops it, refusing while the agent's turn runs unless `--force`; opens a
  shell on it as a new window of the tmux session `app`, which Hunt's Terminal tab shows too.
- **`hunt attach <session>`**: a line-based chat with the session's agent through its relay, which serves Hunt
  meanwhile: shows the last 40 lines of the conversation, sends each line typed as a prompt, shows the agent's text,
  a line per tool call and the prompts of other clients; Ctrl+C cancels the turn, Ctrl+D quits and leaves the turn
  running. It starts the relay with the same tokens as Hunt, so a running relay keeps running.

It reads `sessions.json` and `accounts.json` of the app data folder but never writes them, since their lock holds only
within the app: a VM the gateway moved to another zone is stored by Hunt's next connect. The gateway's project comes
from the session's `remote.vm.project`, since Hunt's settings live in the webview. Sessions on this Mac are listed
only. Data goes to stdout, progress and errors to stderr; a usage error exits with 2, any other failure with 1.

&nbsp;

### 📁 Project layout

The repository is an [Nx](https://nx.dev) workspace: every project has its own `project.json`, and builds write to
`dist/apps/<project>`.

| Path | Owns |
| --- | --- |
| `apps/client/` | Nx project `client`: the desktop app, with the Rust shell in `src-tauri/`, the React UI in `src/`, one HTML page per window and the system-prompt parts and prompts in `prompts/` |
| `apps/client/src-tauri/src/agent/acp/` | Agent process per session, ACP event forwarding |
| `apps/client/src-tauri/src/git/git.rs` | Worktrees, changelists, shelve, revert, commit, push and the commit log |
| `apps/client/src-tauri/src/github/github.rs` | Pull requests through `gh` |
| `apps/client/src-tauri/src/session/` | Session commands, store, attribution, summaries, reviews |
| `apps/client/src-tauri/src/ide/lsp.rs` | One `tsgo --lsp` process per worktree |
| `apps/client/src-tauri/src/ide/documents.rs` | The one shared text of every loaded worktree file, for all windows and the language server |
| `apps/client/src-tauri/src/ide/line_diff.rs` | The line diff of the change markers and the diff views, and the diff base content they compare with |
| `apps/client/src-tauri/src/ide/workspace.rs` | Project tree and file access |
| `apps/client/src-tauri/src/graph/graph.rs` | Architecture diagram prompts, files and status |
| `apps/client/src-tauri/src/remote/` | Session VMs, SSH to them, handoff and retrieval of remote sessions, previews, desktops, terminals |
| `apps/client/src/ipc/` | Every Tauri command and event; the types they carry live in the `*.types.ts` of the feature that owns them |
| `apps/client/src/windows/` | The bootstrap of each native window, whose root runs the hooks of `app/window-bootstrap.hook.ts` the window needs |
| `apps/client/src/` `chat/`, `desktop/`, `diff/`, `git/`, `ide/`, `graph/`, `guardrails/`, `preview/`, `review/`, `sessions/`, `settings/`, `terminal/` | One folder per tab or window, with its zustand stores (`*.store.ts`; the chat reducers in `chat/chat-reducer.utils.ts`) and the IPC types it owns (`*.types.ts`) |
| `apps/client/src/ui/` | Primitives shared by every feature |
| `apps/client/src/common/` | Logic and types several features share: paths, globs, trees, the keymap, changed files, diagram types, relative times |
| `apps/client/src/editor/` | The Monaco layer: setup, editor options, grammars, semantic tokens, line diffs |
| `apps/gateway/` | Nx project `gateway`: the gateway VM's API (`src/gateway-api/gateway-api.main.ts`, `src/session-vm/session-vm.service.ts`, `vm/hunt-api`), issue poller (`src/swf/swf.main.ts`, `src/swf/poller.service.ts`), wake service (`src/wake/wake.main.ts`) and systemd units (`vm/systemd/`) |
| `apps/session/` | Nx project `session`: the relay (`src/relay/`), the swf runner that drives the agent steps of the software factory on the VM (`src/swf-runner/`), the preview's review server and widget (`src/review/`), the `hunt.json` services contract (`src/session-config/hunt-json.value-object.ts`), the versions of the agent's tools and the session VM's files and systemd units (`vm/`) |
| `libs/domain/` | Nx project `domain`: the concepts the apps share, one folder each (`session/`: session ID, VM name, repository, branch; `swf/`: the pipeline, steps, step results, workflow labels, pull request state, the runner's inbox; `relay/`: the relay's status and the client that sends one prompt; `remote-secrets/`; `gateway-api/`; `review/`), the value-object and domain-model base classes in `model/`, JSON-RPC and NDJSON framing in `shared/`, the system-prompt parts of remote sessions in `prompts/` and the prompts of the swf pipeline's steps in `prompts/swf/` |
| `libs/vm/` | Nx project `vm`: `hunt-ctl`, which Hunt and the gateway run on the VMs |
| `scripts/` | Nx project `scripts`: the build of the VM release artifacts (`buildVmArtifact.ts`) |
| `docs/adr/` | Earlier architectural decision records, kept as history |

&nbsp;

### 🧠 Architectural decisions

Hunt keeps no new architectural decision records. The files in [`docs/adr/`](docs/adr) are history and do not
constrain changes; a one-time decision is planned and carried out like any other change, and its constraints go into
CLAUDE.md, the README or a code comment.

&nbsp;

### 📜 License

Hunt is released under the [MIT License](LICENSE).

The file icons in `apps/client/src/ui/file-icons/atom-icons/` are the [Atom Material
Icons](https://github.com/mallowigi/iconGenerator) in pastel colors (MIT, see the `LICENSE` file in that folder).
Release bundles ship the Claude Agent SDK and the ACP adapter from npm under their own terms:
`@anthropic-ai/claude-agent-sdk` is © Anthropic PBC and governed by the [Claude Code legal
agreements](https://code.claude.com/docs/en/legal-and-compliance); `@agentclientprotocol/*` is Apache-2.0; `zod` is MIT;
`diff` is BSD-3-Clause. Using Hunt requires a Claude account whose terms apply to the agent.

&nbsp;

<p align="center">
  <img src="docs/assets/footer.svg" alt=""/>
</p>

<p align="center">
  Copyright &copy; 2026-present Yannick Boetzkes
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-b7bdf8?style=for-the-badge&labelColor=363a4f"></a>
</p>
