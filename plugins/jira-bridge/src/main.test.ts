import { test } from "node:test";
import assert from "node:assert/strict";
import { testHost } from "@alas/plugin/test";
import { DEFAULT_JQL, parseDetails, parseItems } from "./jira.ts";
import "./main.ts";

const search = JSON.stringify([
  { key: "CPCL-12", fields: { summary: "Fix the thing", status: { name: "In Progress", statusCategory: { key: "indeterminate" } } } },
  { key: "--jql", fields: { summary: "not a key" } },
  { key: "CPCL-13", fields: { summary: "Other", status: { name: "To Do", statusCategory: { key: "new" } } } },
]);
const view = JSON.stringify({
  key: "CPCL-12",
  self: "https://acme.atlassian.net/rest/api/3/issue/10012",
  fields: { description: { type: "doc", content: [
    { type: "heading", content: [{ type: "text", text: "Steps" }] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Open " }, { type: "text", text: "it", marks: [{ type: "strong" }] }] }] }] },
  ] } },
});

test("reads acli's JSON leniently", () => {
  assert.deepEqual(parseItems(search)?.map((i) => [i.key, i.status, i.started]), [["CPCL-12", "In Progress", true], ["CPCL-13", "To Do", false]]);
  assert.equal(parseItems(JSON.stringify({ issues: [{ key: "A-1", summary: "flat" }] }))?.[0].summary, "flat");
  assert.equal(parseItems("Error: unauthorized"), undefined);
  assert.deepEqual(parseDetails(view, "CPCL-12"), { description: "Steps\nOpen it", url: "https://acme.atlassian.net/browse/CPCL-12" });
  assert.deepEqual(parseDetails("nope", "CPCL-12"), { description: "", url: "" });
});

test("lists the work items, starts an agent on one, and comments when it starts and finishes", () => {
  testHost.dispatch({ jsonrpc: "2.0", id: 0, method: "alas/activate", params: { api: 6, project: { id: "p", name: "P" }, grants: [] } });
  const one = (method: string) => {
    const found = testHost.takeSent().filter((m) => m.method === method);
    assert.equal(found.length, 1, `one ${method}`);
    return found[0];
  };
  const ok = (stdout: string) => ({ exit: 0, stdout, stderr: "" });
  const first = testHost.takeSent();
  const by = (method: string) => first.find((m) => m.method === method);
  testHost.reply(by("storage/get").id, { value: null });
  testHost.replySettings(by("settings/get").id, { jql: " ", comment: true });
  testHost.reply(by("workspace/snapshot").id, { snapshot: { worktrees: [{ id: "feature", branch: "f", current: true, sessions: [] }, { id: "main", branch: "main", current: false, main: true, sessions: [] }] } });

  const run = one("process/run");
  assert.deepEqual(run.params, { id: "search", worktree: "main", args: [DEFAULT_JQL] });
  testHost.reply(run.id, { exit: 1, stdout: "", stderr: "✗ Error: unauthorized: use 'acli jira auth login' to authenticate\n" });
  assert.match(JSON.stringify(one("view/render").params.root), /use 'acli jira auth login'/);

  testHost.notify("timer/fired", { id: "refresh" });
  testHost.reply(one("process/run").id, ok(search));
  const shown = JSON.stringify(one("view/render").params.root);
  assert.match(shown, /CPCL-12.*Fix the thing.*In Progress.*CPCL-13/);
  assert.doesNotMatch(shown, /unauthorized|--jql/);

  testHost.notify("view/event", { panel: "items", id: "start-CPCL-12", kind: "click" });
  const viewed = one("process/run");
  assert.deepEqual([viewed.params.id, viewed.params.args], ["view", ["CPCL-12"]]);
  testHost.reply(viewed.id, ok(view));
  const task = one("task/start");
  assert.deepEqual(task.params, { title: "CPCL-12 Fix the thing", prompt: "CPCL-12 Fix the thing\n\nhttps://acme.atlassian.net/browse/CPCL-12\n\nSteps\nOpen it", branch: "cpcl-12" });
  testHost.reply(task.id, { sessionId: "s1", branch: "cpcl-12" });
  const sent = testHost.takeSent();
  assert.deepEqual(sent.find((m) => m.method === "storage/set").params.value, { s1: "CPCL-12" });
  const began = sent.find((m) => m.method === "process/run").params;
  assert.deepEqual([began.args, began.stdin], [["CPCL-12"], "Started an agent in Alas on branch cpcl-12"]);
  assert.match(JSON.stringify(sent.findLast((m) => m.method === "view/render").params.root), /"start-CPCL-12","label":"Started","disabled":true/);

  testHost.notify("session/finished", { session: "other", worktree: "w" });
  testHost.notify("session/finished", { session: "s1", worktree: "w" });
  testHost.reply(one("session/last_message").id, { message: "-- Done, opened a PR." });
  const posted = one("process/run");
  assert.deepEqual([posted.params.id, posted.params.args, posted.params.stdin], ["comment", ["CPCL-12"], "-- Done, opened a PR."]);
  testHost.reply(posted.id, ok(""));
  assert.equal(one("notify").params.title, "Commented on CPCL-12");
});
