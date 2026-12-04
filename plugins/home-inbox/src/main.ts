// Home Inbox: runs only in No project (`requires.noProject`), where one `gh` search every five minutes
// lists the user's open pull requests and review requests across every repository.

import { definePlugin, processRun, renderPanel, requestSnapshot, setPanelBadge, setTimer, type Node } from "@alas/plugin";
import { GROUPS, parse, type Inbox } from "./inbox.ts";

const PANEL = "inbox";
/** No project's only worktree, the home folder: where `gh` runs. */
let worktree: string | undefined;
let inbox: Inbox | undefined;
let error: string | undefined;
let busy = false;

const caption = (id: string, text: string, tone: "dim" | "danger" = "dim"): Node => ({ kind: "text", id, text, tone, style: "caption" });

function render(): void {
  const rows: Node[] = [];
  if (error) rows.push(caption("error", error, "danger"));
  for (const [group, title] of GROUPS) {
    const pulls = inbox?.pulls.filter((p) => p.group === group) ?? [];
    if (!pulls.length) continue;
    rows.push({ kind: "text", id: group, text: `${title} · ${pulls.length}`, style: "title" });
    for (const p of pulls) {
      const id = `${group}-${p.repo}#${p.number}`;
      rows.push({ kind: "card", id, children: [
        { kind: "link", id: id + "-link", label: p.title.length > 90 ? p.title.slice(0, 89) + "…" : p.title, url: p.url },
        caption(id + "-where", `${p.repo}#${p.number}${p.note ? " · " + p.note : ""}`),
      ] });
    }
  }
  if (inbox?.more) rows.push(caption("more", `${inbox.more} more not shown`));
  if (inbox && !inbox.pulls.length) rows.push(caption("empty", "No open pull requests, and no review requests."));
  if (!inbox && !error) rows.push(busy || !worktree ? { kind: "progress", id: "loading", text: "Asking GitHub…" } : caption("empty", "Nothing loaded yet."));
  rows.push({ kind: "button", id: "refresh", label: busy ? "Refreshing…" : "Refresh", icon: "arrow.clockwise", disabled: busy || !worktree });
  renderPanel(PANEL, { kind: "scroll", id: "scroll", axis: "vertical", child: { kind: "vstack", id: "content", spacing: 8, children: rows } });
  const count = inbox?.pulls.filter((p) => p.group === "review" || p.group === "attention").length ?? 0;
  setPanelBadge(PANEL, count ? { count, tone: "warn" } : null);
}

function refresh(): void {
  if (worktree && !busy) {
    busy = true;
    processRun("list", worktree, {}, ({ result, error: refused }) => {
      busy = false;
      const loaded = result && result.exit === 0 && !result.truncated ? parse(result.stdout) : undefined;
      // A failed refresh keeps the last list on screen, under the error.
      if (loaded) inbox = loaded;
      error = loaded ? undefined : refused?.message ?? (result?.stderr.trim().split("\n")[0] || "gh did not return a pull request list");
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
        setTimer("poll", 300, true);
        render();
        break;
      case "snapshot":
      case "workspaceChanged":
        if (!worktree && (worktree = event.snapshot.worktrees[0]?.id)) refresh();
        break;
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
