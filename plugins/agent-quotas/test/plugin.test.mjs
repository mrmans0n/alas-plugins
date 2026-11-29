import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = readFileSync(new URL("../dist/plugin.js", import.meta.url), "utf8");
const epoch = Date.parse("2026-11-28T12:00:00Z");
const minute = 60_000;

function host(project = { id: "project" }) {
  let time = epoch;
  const sent = [];
  const context = vm.createContext({
    Date: class extends Date { static now() { return time; } },
    alas: { send: json => sent.push(JSON.parse(json)) },
  });
  vm.runInContext(script, context);
  const deliver = data => context.handle(JSON.stringify({ jsonrpc: "2.0", ...data }));
  deliver({ id: 0, method: "alas/activate", params: { project: {name:"Project", ...project}, api:19 } });
  assert.deepEqual(sent[0], { jsonrpc: "2.0", id: 0, result: {} });
  const runs = () => sent.filter(msg => msg.method === "process/run");
  return {
    runs, deliver, sent,
    select: current => deliver({ method: "workspace/changed", params: { snapshot: { worktrees: [{ id: "w", current }] } } }),
    tick: elapsed => {
      time = epoch + elapsed;
      deliver({ method: "timer/fired", params: { id: "clock" } });
    },
    click: () => deliver({ method: "view/event", params: { panel: "quotas", id: "refresh", kind: "click" } }),
    footer: () => sent.findLast(msg => msg.method === "footer/set").params.items,
    panel: () => sent.findLast(msg => msg.method === "view/render").params.root.child.children,
    reply: (provider, usage, exit = 0) => {
      const id = runs().findLast(msg => msg.params.id === "quota" && msg.params.stdin === provider).id;
      deliver({ id, result: { exit, stderr:"", stdout: JSON.stringify({ observed: time, windows: usage, ...usage?.meta }) } });
    },
  };
}

function win(used, minutes) {
  return { used, reset: epoch + minutes * minute };
}

test("changing percent mode redraws all windows and keeps reset, severity and fetch count stable", () => {
  const h = host();
  h.select(true);
  h.reply("codex", { "7d": win(0, 900) });
  h.reply("claude", { "5h": win(82, 168), "7d": win(95, 1500), Fable: win(100, 1500) });
  const claude = () => h.footer().find(i => i.id === "claude");
  assert.deepEqual(claude().values.map(w => w.text), ["82%", "95%", "100%"]);
  assert.equal(h.footer()[0].label, "% used");
  const deadline = claude().values[0].deadline;
  h.deliver({ method: "settings/changed", params: { values: {showUsed: false} } });
  assert.equal(h.footer()[0].label, "% remaining");
  assert.equal(claude().meter, 0.18);
  assert.equal(claude().tone, "danger");
  assert.deepEqual(claude().values.map(w => w.text), ["18%", "5%", "0%"]);
  assert.equal(claude().values[0].deadline, deadline);
  assert.equal(h.panel()[0].children.find(n => n.kind === "progressBar").done, 18);
  assert.equal(h.runs().length, 2);
});

test("only subscriptions with current quotas appear, including zero usage", () => {
  const h = host();
  h.select(true);
  assert.deepEqual(h.footer(), []);
  h.reply("claude", null, 1);
  h.reply("codex", { "7d": win(0, 40) });
  assert.deepEqual(h.footer().map(i => i.id), ["mode", "codex", "refresh"]);
  assert.equal(h.footer()[1].values[0].text, "0%");
  assert.deepEqual(h.panel().map(i => i.id), ["codex", "refresh"]);
  h.click();
  h.reply("codex", { meta: { active: false } });
  assert.deepEqual(h.footer(), []);
  assert.equal(h.panel()[0].kind, "text");
  h.tick(5 * minute);
  h.reply("claude", { "5h": win(30, 6) });
  assert.equal(h.footer()[1].id, "claude");
  h.tick(6 * minute);
  assert.deepEqual(h.footer(), []);
});

test("a temporary refresh failure keeps a confirmed sample only while fresh", () => {
  const h = host();
  h.select(true);
  h.reply("codex", { "7d": win(42, 1500) });
  h.tick(5 * minute);
  h.reply("codex", null, 1);
  assert.equal(h.footer()[1].values[0].text, "42%");
  h.tick(16 * minute);
  assert.deepEqual(h.footer(), []);
});

test("switching projects clears the footer and background replies cannot restore it", () => {
  const h = host();
  h.select(true);
  h.click();
  assert.equal(h.runs().length, 2);
  h.select(false);
  h.reply("claude", { "5h": win(50, 300) });
  assert.deepEqual(h.footer(), []);
  h.select(true);
  assert.equal(h.footer()[1].values[0].text, "50%");
  h.deliver({ method: "command/run", params: {command: "refresh", target:{kind:"project"}} });
  assert.equal(h.runs().length, 3);
  const remote = host({id:"r",host:"ssh"});
  remote.select(true);
  assert.equal(remote.runs().length, 0);
});
