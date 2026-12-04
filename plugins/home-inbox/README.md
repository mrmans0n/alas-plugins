# Home Inbox

Your open pull requests, and the ones waiting for your review, across every GitHub repository,
in a right-rail panel of the **No project** entry. It reuses your `gh` login and asks for no token.

It runs only in No project (`requires.noProject`, plugin API 20): one instance for the home folder
rather than one per project. With the entry turned off in **Settings → General → Sidebar**, the
plugin is absent.

| Group | When |
|---|---|
| Review requested | Someone asked for your review |
| Needs attention | Yours, with failed checks, conflicts or changes requested |
| Ready to merge | Yours, checks passed (or the repository runs none) and no review pending |
| Waiting | Yours, with checks running or a required review missing |
| Drafts | Your drafts |

A row's title opens the pull request in the browser. The rail badge counts the first two groups.
The list refreshes every five minutes, from **Refresh**, and from **Refresh Home Inbox** in the
command palette. Each of the two searches returns at most 50 pull requests, most recently updated
first; the panel says how many more there are. A failed refresh keeps the last list under the error.

## Build and install

```bash
npm install
plugins/home-inbox/build.sh
```

`build.sh` installs into `~/Library/Application Support/Alas/Plugins/io.nlopez.home-inbox`
(`ALAS_APP_SUPPORT_DIR` picks another profile). Approve it in **Settings → Plugins**.

## Data and permissions

- **process.exec** runs one fixed command, `gh api graphql` with a query that searches
  `is:pr is:open author:@me` and `review-requested:@me`. It takes no arguments from the plugin.
- **workspace.read** finds the home folder's worktree to run it in.
- **timers** refreshes every five minutes.

It has no network access of its own and merges nothing: for that, open the repository's
[PR Inbox](../nacho-pr-inbox). GitLab is not covered yet.
