// Machine Status: runs only in No project (`requires.noProject`). Every five minutes it asks each host in
// the settings, over ssh, for its load, core count and disk, and shows them in a right-rail panel.

import { definePlugin, getSettings, processRun, renderPanel, requestSnapshot, setPanelBadge, setTimer, type Node, type Tone } from "@alas/plugin";
import { level, parseHosts, parseReading, type Reading } from "./status.ts";

const PANEL = "machines";
interface Machine { reading?: Reading; error?: string; busy?: boolean }

/** No project's only worktree, the home folder: where `ssh` starts. */
let worktree: string | undefined;
let hosts: string[] = [];
const machines = new Map<string, Machine>();

const caption = (id: string, text: string, tone: Tone = "dim"): Node => ({ kind: "text", id, text, tone, style: "caption" });
const tones = { ok: "success", warn: "warn", danger: "danger" } as const;

function card(host: string): Node {
  const { reading, error, busy } = machines.get(host) ?? {};
  const name = host.replace(/^.*@/, "");
  const state = reading ? level(reading) : undefined;
  const head: Node[] = [{ kind: "text", id: host + "-name", text: name, style: "title" }, { kind: "spacer", id: host + "-gap" }];
  // The last probe decides the badge: a kept reading says how the machine was, not that it is up.
  if (error) head.push({ kind: "badge", id: host + "-state", text: "unreachable", tone: "danger" });
  else if (state) head.push({ kind: "badge", id: host + "-state", text: state === "ok" ? "up" : state === "warn" ? "busy" : "critical", tone: tones[state] });
  else if (busy) head.push({ kind: "progress", id: host + "-wait" });
  const rows: Node[] = [{ kind: "hstack", id: host + "-head", align: "center", children: head }];
  if (reading) {
    const disk = Math.min(100, Math.max(0, Math.round(reading.diskUsed)));
    rows.push(
      caption(host + "-load", `Load ${reading.load.toFixed(2)} on ${reading.cores} cores`),
      caption(host + "-disk-label", `Disk ${disk}% used · ${reading.diskFreeGiB.toFixed(0)} GiB free`),
      { kind: "progressBar", id: host + "-disk", total: 100, done: disk, tone: disk >= 95 ? "danger" : disk >= 85 ? "warn" : "accent" },
    );
  }
  // After a failed probe the last reading stays, under what went wrong.
  if (error) rows.push(caption(host + "-error", error, "danger"));
  return { kind: "card", id: host, children: rows };
}

function render(): void {
  const rows: Node[] = hosts.map(card);
  if (!hosts.length) rows.push(caption("empty", "Add SSH hosts in this plugin's settings, such as user@server, separated by commas."));
  const busy = hosts.some((h) => machines.get(h)?.busy);
  rows.push({ kind: "button", id: "refresh", label: busy ? "Checking…" : "Refresh", icon: "arrow.clockwise", disabled: busy || !worktree || !hosts.length });
  renderPanel(PANEL, { kind: "scroll", id: "scroll", axis: "vertical", child: { kind: "vstack", id: "content", spacing: 8, children: rows } });
  const down = hosts.filter((h) => machines.get(h)?.error).length;
  const troubled = hosts.filter((h) => { const r = machines.get(h); return !r?.error && r?.reading && level(r.reading) !== "ok"; }).length;
  setPanelBadge(PANEL, down ? { count: down, tone: "danger" } : troubled ? { count: troubled, tone: "warn" } : null);
}

function refresh(): void {
  for (const host of worktree ? hosts : []) {
    const machine = machines.get(host) ?? {};
    machines.set(host, machine);
    if (machine.busy) continue;
    machine.busy = true;
    processRun("probe", worktree!, { args: [host] }, ({ result, error }) => {
      machine.busy = false;
      const reading = result && result.exit === 0 ? parseReading(result.stdout) : undefined;
      if (reading) machine.reading = reading;
      machine.error = reading ? undefined
        : error?.message ?? (result?.timedOut ? "Timed out" : result?.stderr.trim().split("\n")[0] || "Unexpected reply");
      render();
    });
  }
  render();
}

definePlugin({
  handle(event) {
    switch (event.type) {
      case "activate":
        requestSnapshot();
        getSettings();
        setTimer("poll", 300, true);
        render();
        break;
      case "snapshot":
      case "workspaceChanged":
        if (!worktree && (worktree = event.snapshot.worktrees[0]?.id)) refresh();
        break;
      case "settings": {
        hosts = parseHosts(String(event.values.hosts ?? ""));
        for (const host of machines.keys()) if (!hosts.includes(host)) machines.delete(host);
        refresh();
        break;
      }
      case "timer":
        refresh();
        break;
      case "command":
        if (event.command === "refresh") refresh();
        break;
      case "panelEvent":
        if (event.id === "refresh" && event.kind === "click") refresh();
        break;
    }
  },
});
