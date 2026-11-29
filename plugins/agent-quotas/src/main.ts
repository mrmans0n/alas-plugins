import {
  definePlugin, getSettings, processRun, renderPanel, setFooter, setTimer,
  type FooterItem, type Node, type ProcessResult, type Tone,
} from "@alas/plugin";

const minute = 60_000;
const labels = ["5h", "7d", "Fable"] as const;
type Label = typeof labels[number];
interface Window { used: number; reset?: number | null }
interface Sample { observed: number; windows: Partial<Record<Label, Window>> }
interface Provider {
  id: string;
  name: string;
  sample?: Sample;
  lastAttempt?: number;
  busy?: boolean;
}

const providers: Provider[] = [{ id: "claude", name: "Claude" }, { id: "codex", name: "Codex" }];
let worktree: string | undefined;
let remote = false;
let showUsed = true;

function duration(ms: number): string {
  const minutes = Math.ceil(ms / minute);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + "d " + hours % 24 + "h";
  return hours ? hours + "h " + minutes % 60 + "m" : minutes + "m";
}

function tone(used: number): Tone {
  if (used >= 95) return "danger";
  return used >= 80 ? "warn" : "accent";
}

function caption(id: string, text: string): Node {
  return { kind: "text", id, text, tone: "dim", style: "caption" };
}

function render(): void {
  const items: FooterItem[] = [];
  const cards: Node[] = [];
  const now = Date.now();
  const mode = showUsed ? "used" : "remaining";
  for (const { id, name, sample } of providers) {
    if (!worktree || remote || !sample || sample.observed > now || now - sample.observed > 15 * minute) continue;
    const values: NonNullable<FooterItem["values"]> = [];
    const rows: Node[] = [{ id: id + "-title", kind: "text", text: name, style: "title" }];
    let meter = 0;
    let maxUsed = 0;
    for (const label of labels) {
      const w = sample.windows[label];
      if (!w || !Number.isFinite(w.used) || w.used < 0 || w.used > 100) continue;
      const deadline = typeof w.reset === "number" && Number.isSafeInteger(w.reset) ? w.reset : undefined;
      if (deadline !== undefined && deadline <= now) continue;
      const used = Math.round(w.used);
      const percent = showUsed ? used : 100 - used;
      if (!values.length) meter = percent / 100;
      maxUsed = Math.max(maxUsed, used);
      values.push({ label, text: percent + "%", deadline });
      const key = id + "-" + label;
      const reset = deadline === undefined ? "reset unknown" : "resets in " + duration(deadline - now);
      rows.push(caption(key + "-label", label + " · " + percent + "% " + mode + " · " + reset));
      rows.push({ id: key, kind: "progressBar", total: 100, done: percent, tone: tone(used) });
    }
    if (!values.length) continue;
    items.push({ id, label: name, command: "open", meter, values, tone: tone(maxUsed), help: "Quota " + mode });
    cards.push({ id, kind: "card", children: rows });
  }

  const busy = providers.some(p => p.busy);
  if (items.length) {
    items.unshift({ id: "mode", label: "% " + mode, tone: "dim" });
    items.push({ id: "refresh", label: busy ? "Refreshing…" : "Refresh quotas", command: "refresh",
      symbol: "arrow.clockwise", trailing: true, tone: busy ? "dim" : "normal" });
  } else {
    let status = "No active subscription quotas available.";
    if (!worktree || remote) status = "Select a local worktree to see subscription quotas.";
    else if (busy) status = "Checking subscription quotas…";
    cards.push(caption("status", status));
  }
  setFooter(items);
  cards.push({ id: "refresh", kind: "button", label: busy ? "Refreshing…" : "Refresh", icon: "arrow.clockwise",
    disabled: busy || !worktree || remote });
  renderPanel("quotas", { id: "scroll", kind: "scroll", axis: "vertical",
    child: { id: "content", kind: "vstack", spacing: 8, children: cards } });
}

function applyReading(provider: Provider, result: ProcessResult): void {
  if (result.exit !== 0 || result.timedOut || result.truncated) return;
  let reading;
  try { reading = JSON.parse(result.stdout); } catch { return; }
  if (!reading || typeof reading !== "object") return;
  // Keep the last measurement's original timestamp on a temporary failure.
  if (reading.active === false) provider.sample = undefined;
  else if (Number.isFinite(reading.observed) && reading.windows && typeof reading.windows === "object") {
    provider.sample = { observed: reading.observed, windows: reading.windows };
  }
}

function refresh(force = false): void {
  if (worktree && !remote) {
    const now = Date.now();
    for (const p of providers) {
      if (p.busy) continue;
      if (!force && p.lastAttempt !== undefined && now >= p.lastAttempt && now - p.lastAttempt < 5 * minute) continue;
      p.lastAttempt = now;
      p.busy = true;
      processRun("quota", worktree, { stdin: p.id }, ({ result }) => {
        p.busy = false;
        if (result) applyReading(p, result);
        if (worktree) render();
      });
    }
  }
  render();
}

definePlugin({
  handle(event) {
    switch (event.type) {
      case "activate":
        remote = !!event.host;
        getSettings();
        setTimer("clock", 60, true);
        render();
        break;
      case "workspaceChanged": {
        const selected = event.snapshot.worktrees.find(w => w.current)?.id;
        if (worktree !== selected) { worktree = selected; refresh(); }
        break;
      }
      case "settings":
        showUsed = event.values.showUsed !== false;
        render();
        break;
      case "command":
        if (event.command === "refresh") refresh(true);
        break;
      case "timer":
        if (event.id === "clock" && worktree) refresh();
        break;
      case "panelEvent":
        if (event.panel === "quotas" && event.id === "refresh" && event.kind === "click") refresh(true);
        break;
    }
  },
});
