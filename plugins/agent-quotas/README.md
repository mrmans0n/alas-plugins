# Agent Quotas

See the current limits for your signed-in Claude and Codex subscriptions in the workspace footer. The footer shows utilization and reset times for each available five-hour and weekly window, including Claude's Fable allowance when reported. Click a provider for the details panel, or the refresh arrow to check again.

Requires Python 3 on the login PATH, the CLI for each subscription you want to see, and an Alas build with [plugin API 19](https://github.com/mrmans0n/alas/pull/2812). Install in **Settings → Plugins**, or run `plugins/agent-quotas/build.sh` after installing workspace dependencies. Under the plugin's settings, **Show % used** switches between used and remaining percentages.

## Data and permissions

- **workspace.read** selects the current local worktree. SSH projects do not start readers.
- **workspace.footer** lets the plugin put status items and commands at the bottom of the workspace. The Alas approval sheet lists this permission.
- **timers** checks for changes every minute. Each provider is polled at most once every five minutes unless you refresh manually.
- **process.exec** runs a fixed Python 3 helper. Claude Code handles authentication. The helper runs `claude auth status --json` and asks the CLI for `get_usage`. A CLI version that does not report quota windows leaves Claude hidden. Codex reads its subscription and limits through `codex app-server`. Each provider check starts its CLI in a fresh, private temporary directory, which the helper removes afterward. Both exchanges finish without starting a model turn. The quota reader needs no access to Photos or Music.

Only fresh measurements appear, including genuine 0% usage. A sign-out clears the provider. A transient error can retain its last reading until the quota resets or the sample reaches the 15-minute freshness limit. The footer disappears when no current quotas are available.

## Development

Alas's `process/run` accepts one stdin payload and returns output when the process exits. These CLIs use interactive JSON over stdio: for example, Codex must acknowledge initialization before the reader can check the account and request its limits. The helper handles these exchanges with Python's standard library, sets a timeout, and returns just the measurements or availability status.

The release contains `plugin.json` and the bundled `dist/plugin.js`. After editing `readers/quotas.py`, run `node embed-readers.mjs` here to regenerate the fixed manifest command. Run `npm test -w agent-quotas` from the repository root to check the bundle, CLI exchanges, and embedded helper.
