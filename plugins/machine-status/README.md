# Machine Status

Whether your SSH machines are up, with their load and disk, in a right-rail panel of the
**No project** entry.

It runs only in No project (`requires.noProject`, plugin API 20): one instance for the home folder
rather than one per project. With the entry turned off in **Settings → General → Sidebar**, the
plugin is absent.

## Use

List the machines under the plugin's settings, as **SSH hosts**: `user@host` or a `Host` alias from
`~/.ssh/config`, separated by commas, at most eight. Each gets a card:

| Badge | When |
|---|---|
| up | It answered, and neither rule below applies |
| busy | Disk at 85% or more, or a one-minute load at or above its core count |
| critical | Disk at 95% or more, or load at twice its core count |
| unreachable | `ssh` failed or timed out; the reason shows under the card |

The card shows the one-minute load against the core count, and how full the volume holding the
home folder is, with the space left. The rail badge counts unreachable machines, or the busy and
critical ones when all answer. Machines are checked every five minutes, from **Refresh**, and from
**Refresh Machine Status** in the command palette. A failed check keeps the last reading.

`ssh` runs with `BatchMode`, so it never asks for a password or to trust a new host key: a machine
needs key-based login and an entry in `known_hosts` already. It gives up connecting after 5 seconds.

## Build and install

```bash
npm install
plugins/machine-status/build.sh
```

`build.sh` installs into `~/Library/Application Support/Alas/Plugins/io.nlopez.machine-status`
(`ALAS_APP_SUPPORT_DIR` picks another profile). Approve it in **Settings → Plugins**.

## Data and permissions

- **process.exec** runs one fixed command: `ssh` to a host, there `uptime`, the core count and
  `df` of the home folder. The plugin supplies only the host name, which must be letters, digits,
  `.`, `_`, `-` and one `@`, so it cannot pass `ssh` an option or a different command.
- **workspace.read** finds the home folder's worktree to start `ssh` in.
- **timers** checks every five minutes.

It has no network access of its own, reads nothing else on the machines and changes nothing there.
