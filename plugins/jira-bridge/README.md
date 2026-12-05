# Jira

Your Jira work items next to your worktrees. A **Jira** panel in the right pane
lists the work items a JQL query finds. **Start** on one starts an agent on it
in a new worktree and says so on the work item; when that agent finishes, its
last message is posted there as a comment.

It talks to Jira through the [Atlassian CLI](https://developer.atlassian.com/cloud/acli/guides/introduction/)
(`acli`), which holds your login: the plugin has no token, no site address and
makes no web request. Install it and log in once:

```bash
brew tap atlassian/homebrew-acli
brew install acli
acli jira auth login --web
```

## Build and install

From the repository root:

```bash
npm install
plugins/jira-bridge/build.sh
```

`build.sh` installs into `~/Library/Application Support/Alas/Plugins/io.nlopez.jira-bridge`.
Set `ALAS_APP_SUPPORT_DIR` to install into an isolated Alas profile instead.
Approve it in **Settings → Plugins**, then fill in its settings there.

## Settings

Each project has its own, so each repo can list its own Jira project.

| Setting | What it does |
|---|---|
| **JQL** | Which work items to list, e.g. `project = ENG AND assignee = currentUser() AND statusCategory != Done`. Empty lists your open work items in every project. |
| **Comment on the work item** | On by default. Off, starting and finishing agents leave the work item alone. |

## What it does

- **The list** shows up to 50 work items: key, summary, status and a **Start**
  button. It reloads when the panel is shown, every 5 minutes, on
  **Refresh Jira work items**, and when a setting changes. When `acli` fails
  (not installed, not logged in, bad JQL) the panel shows the first line it
  printed and keeps the list it had.
- **Start** reads the work item's description, then starts an agent in a new
  worktree on branch `<key>` in lower case (`eng-123`), titled `<KEY> <summary>`,
  with the summary, link and description as the prompt (cut to Alas's 32 KiB
  prompt limit). It comments "Started an agent in Alas on branch `<branch>`"
  and remembers which work item the session works on, so this survives a
  restart (the last 50 sessions).
- **When the agent finishes a turn** in one of those sessions, its last message
  (up to 4,000 characters) is posted on the work item as plain text, and Alas
  shows "Commented on `<KEY>`".

## Capabilities

| Capability | Why |
|---|---|
| `process.exec` | Run `acli jira workitem search`, `view` and `comment create`, and nothing else. |
| `workspace.read` | Find a worktree to run `acli` in. |
| `session.read` | Know when a started agent finishes, and read its last message for the comment. |
| `tasks.start` | Start an agent in a new worktree from a work item. |
| `timers` | Reload the list every 5 minutes. |
| `notify` | Say when a comment was posted, or why a start or a comment failed. |

Projects on SSH hosts are not supported: `acli` runs on this Mac.
