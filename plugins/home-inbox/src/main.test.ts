import { test } from "node:test";
import assert from "node:assert/strict";
import { testHost } from "@alas/plugin/test";
import "./main.ts";

test("lists pull requests from the home folder, badges the ones that need the user, and keeps them through a failed refresh", () => {
  testHost.dispatch({ jsonrpc: "2.0", id: 0, method: "alas/activate", params: { api: 20, project: { id: "alas.no-project", name: "No project" }, grants: [] } });
  const sent = (method: string) => testHost.takeSent().filter((m) => m.method === method);
  testHost.reply(sent("workspace/snapshot")[0].id, { snapshot: { worktrees: [{ id: "home", branch: "", current: true, sessions: [] }] } });
  const run = sent("process/run")[0];
  assert.deepEqual([run.params.id, run.params.worktree], ["list", "home"]);

  const pr = { number: 7, title: "Fix it", url: "https://github.com/o/r/pull/7", repository: { nameWithOwner: "o/r" }, mergeable: "CONFLICTING" };
  testHost.reply(run.id, { exit: 0, stdout: JSON.stringify({ data: { mine: { issueCount: 1, nodes: [pr] }, review: { issueCount: 0, nodes: [] } } }), stderr: "" });
  const messages = testHost.takeSent();
  assert.deepEqual(messages.find((m) => m.method === "panel/badge").params, { panel: "inbox", count: 1, tone: "warn" });
  const shown = JSON.stringify(messages.findLast((m) => m.method === "view/render").params.root);
  assert.match(shown, /Needs attention · 1/);
  assert.match(shown, /o\/r#7 · conflicts/);

  testHost.notify("timer/fired", { id: "poll" });
  testHost.reply(sent("process/run")[0].id, { exit: 1, stdout: "", stderr: "gh: not logged in\nmore" });
  const after = JSON.stringify(sent("view/render").at(-1).params.root);
  assert.match(after, /gh: not logged in"/);
  assert.match(after, /Fix it/);
});
