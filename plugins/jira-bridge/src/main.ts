// Jira work items in a right-pane panel, through the Atlassian CLI (`acli`), which holds the login: this
// plugin has no token and makes no web request. Starting an item starts an agent in a new worktree; when
// that agent finishes a turn, its last message is posted on the item as a comment.

import {
  definePlugin, getSettings, lastMessage, notify, parseLastMessage, processRun, renderPanel, requestSnapshot,
  setTimer, storageGet, storageSet, taskStart, type Node, type Outcome, type ProcessResult,
} from "@alas/plugin";
import { DEFAULT_JQL, cut, parseDetails, parseItems, takeUtf8, type Item } from "./jira.ts";

const PANEL = "items";
const PROMPT_BYTES = 32 * 1024;
const COMMENT_CHARS = 4000;
const REMEMBERED_SESSIONS = 50;

/** Where `acli` runs: any worktree does, it never reads the folder. */
let worktree: string | undefined;
let jql = DEFAULT_JQL;
let comments = true;
let items: Item[] = [];
let message: string | undefined = "Loading…";
/** The work item key each started session works on, by session id. */
let sessions: Record<string, string> = {};
let loading = false;
let reloadAfter = false;
let starting = false;

/** What went wrong with an `acli` run, short enough for the panel; `undefined` when it exited 0. */
function failure({ result, error }: Outcome<ProcessResult>): string | undefined {
  if (result?.exit === 0) return undefined;
  if (result?.timedOut) return "acli timed out.";
  const said = result ? (result.stderr.trim() || result.stdout.trim()).split("\n")[0] : error?.message;
  return cut(said || "acli failed. Is it installed and logged in (acli jira auth login)?", 300);
}

function render(): void {
  const started = new Set(Object.values(sessions));
  const rows: Node[] = items.map((item) => ({
    kind: "hstack",
    id: `row-${item.key}`,
    spacing: 8,
    children: [
      { kind: "text", id: `key-${item.key}`, text: item.key, style: "monospaced", tone: "dim" },
      { kind: "text", id: `title-${item.key}`, text: cut(item.summary, 300) },
      { kind: "spacer", id: `gap-${item.key}` },
      { kind: "badge", id: `state-${item.key}`, text: cut(item.status, 40), tone: item.started ? "accent" : "normal" },
      started.has(item.key)
        ? { kind: "button", id: `start-${item.key}`, label: "Started", disabled: true }
        : { kind: "button", id: `start-${item.key}`, label: "Start", style: "primary", disabled: starting },
    ],
  }));
  const body: Node[] = [{
    kind: "hstack",
    id: "header",
    children: [
      { kind: "text", id: "heading", text: "Work items", style: "title" },
      { kind: "spacer", id: "header-gap" },
      { kind: "button", id: "refresh", label: "Refresh", icon: "arrow.clockwise", style: "plain" },
    ],
  }];
  if (message) body.push({ kind: "text", id: "message", text: message, tone: message === "Loading…" ? "dim" : "warn" });
  else if (!items.length) body.push({ kind: "text", id: "empty", text: "No work items match.", tone: "dim" });
  renderPanel(PANEL, { kind: "scroll", id: "scroll", axis: "vertical", child: { kind: "vstack", id: "list", spacing: 6, children: [...body, ...rows] } });
}

function refresh(): void {
  if (!worktree) return render();
  if (loading) {
    reloadAfter = true;
    return;
  }
  loading = true;
  processRun("search", worktree, { args: [jql] }, (outcome) => {
    loading = false;
    const found = outcome.result?.exit === 0 ? parseItems(outcome.result.stdout) : undefined;
    // A failed refresh keeps the list it had.
    if (found) items = found;
    message = found ? undefined : failure(outcome) ?? "acli answered something this plugin does not understand.";
    if (reloadAfter) {
      reloadAfter = false;
      return refresh();
    }
    render();
  });
}

function comment(key: string, body: string, done?: () => void): void {
  if (!comments || !worktree) return;
  // On stdin: an appended argument holds at most 1 KiB.
  processRun("comment", worktree, { args: [key], stdin: body }, (outcome) => {
    const failed = failure(outcome);
    if (failed) return notify(`Could not comment on ${key}`, failed);
    done?.();
  });
}

function start(key: string): void {
  const item = items.find((i) => i.key === key);
  if (!item || starting || !worktree) return;
  starting = true;
  render();
  // The description is not in the search; without it the agent still gets the key and the summary.
  processRun("view", worktree, { args: [key] }, ({ result }) => {
    const { description, url } = parseDetails(result?.exit === 0 ? result.stdout : "", key);
    const prompt = takeUtf8([`${key} ${item.summary}`, url, description].filter(Boolean).join("\n\n"), PROMPT_BYTES);
    const branch = key.toLowerCase();
    taskStart(`${key} ${item.summary}`, prompt, { branch }, ({ result, error }) => {
      starting = false;
      const reply = result as { sessionId?: unknown; branch?: unknown } | undefined;
      if (error || typeof reply?.sessionId !== "string") {
        notify(`Could not start ${key}`, error?.message);
        return render();
      }
      sessions[reply.sessionId] = key;
      const ids = Object.keys(sessions);
      for (const old of ids.slice(0, Math.max(0, ids.length - REMEMBERED_SESSIONS))) delete sessions[old];
      storageSet("sessions", sessions);
      comment(key, `Started an agent in Alas on branch ${typeof reply.branch === "string" ? reply.branch : branch}`);
      render();
    });
  });
}

definePlugin({
  handle(event) {
    switch (event.type) {
      case "activate":
        requestSnapshot();
        getSettings();
        storageGet("sessions");
        setTimer("refresh", 300, true);
        return render();
      case "snapshot":
      case "workspaceChanged": {
        // A removed worktree cannot run anything: move to one that is still there.
        const trees = event.snapshot.worktrees;
        if (worktree && trees.some((w) => w.id === worktree)) return;
        const had = worktree;
        worktree = (trees.find((w) => w.main) ?? trees[0])?.id;
        if (!had && worktree) refresh();
        return;
      }
      case "settings":
        jql = String(event.values.jql ?? "").trim() || DEFAULT_JQL;
        comments = event.values.comment !== false;
        return refresh();
      case "stored":
        // Sessions started before the stored ones arrived win.
        if (typeof event.value === "object" && event.value !== null) sessions = { ...(event.value as Record<string, string>), ...sessions };
        return render();
      case "timer":
        return refresh();
      case "command":
        return event.command === "refresh" ? refresh() : undefined;
      case "panelVisible":
        return event.panel === PANEL && event.visible ? refresh() : undefined;
      case "panelEvent":
        if (event.panel !== PANEL || event.kind !== "click") return;
        if (event.id === "refresh") return refresh();
        if (event.id.startsWith("start-")) return start(event.id.slice("start-".length));
        return;
      case "sessionFinished": {
        const key = sessions[event.session];
        if (!key || !comments) return;
        lastMessage(event.session, ({ result }) => {
          const text = parseLastMessage(result)?.trim();
          if (text) comment(key, cut(text, COMMENT_CHARS), () => notify(`Commented on ${key}`));
        });
        return;
      }
      case "taskFailed":
        delete sessions[event.sessionId];
        storageSet("sessions", sessions);
        notify("Could not start the agent", event.reason);
        return render();
    }
  },
});
