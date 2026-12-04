import { test } from "node:test";
import assert from "node:assert/strict";
import { testHost } from "@alas/plugin/test";
import "./main.ts";

test("probes each host from the home folder, badges the unreachable ones, and keeps the last reading through a failure", () => {
  testHost.dispatch({ jsonrpc: "2.0", id: 0, method: "alas/activate", params: { api: 20, project: { id: "alas.no-project", name: "No project" }, grants: [] } });
  const sent = (method: string) => testHost.takeSent().filter((m) => m.method === method);
  const first = testHost.takeSent();
  testHost.reply(first.find((m) => m.method === "workspace/snapshot").id, { snapshot: { worktrees: [{ id: "home", branch: "", current: true, sessions: [] }] } });
  testHost.replySettings(first.find((m) => m.method === "settings/get").id, { hosts: "me@mini.local, root@server" });
  const [mini, server] = sent("process/run");
  assert.deepEqual([mini.params, server.params].map((p) => [p.id, p.worktree, p.args]), [["probe", "home", ["me@mini.local"]], ["probe", "home", ["root@server"]]]);

  const ok = { exit: 0, stdout: "up, load averages: 1.00 1.00 1.00\ncores 10\n/dev/d 100 50 52428800 50% /home\n", stderr: "" };
  testHost.reply(mini.id, ok);
  testHost.reply(server.id, { exit: 255, stdout: "", stderr: "ssh: connect to host server port 22: Operation timed out\n" });
  const last = () => {
    const messages = testHost.takeSent();
    return { shown: JSON.stringify(messages.findLast((m) => m.method === "view/render").params.root), badge: messages.findLast((m) => m.method === "panel/badge").params };
  };
  let { shown, badge } = last();
  assert.deepEqual(badge, { panel: "machines", count: 1, tone: "danger" });
  assert.match(shown, /Load 1\.00 on 10 cores/);
  assert.match(shown, /Disk 50% used · 50 GiB free/);
  assert.match(shown, /Operation timed out/);

  testHost.notify("timer/fired", { id: "poll" });
  const again = sent("process/run");
  testHost.reply(again[0].id, { exit: 255, stdout: "", stderr: "ssh: no route\n" });
  testHost.reply(again[1].id, ok);
  ({ shown, badge } = last());
  assert.deepEqual(badge, { panel: "machines", count: 1, tone: "danger" });
  assert.match(shown, /Load 1\.00 on 10 cores.*ssh: no route/);
  assert.match(shown, /"me@mini\.local-state","text":"unreachable"/, "not the kept reading's badge");
  assert.match(shown, /"root@server-state","text":"up"/);
});
