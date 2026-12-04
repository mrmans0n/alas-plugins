import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, parse } from "./inbox.ts";

const checks = (state: string) => ({ commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] } });

test("a pull request of mine goes where its worst state puts it", () => {
  assert.deepEqual(classify({ isDraft: true, ...checks("FAILURE") }), { group: "draft" });
  assert.deepEqual(classify({ ...checks("FAILURE"), mergeable: "CONFLICTING" }), { group: "attention", note: "checks failed, conflicts" });
  assert.deepEqual(classify({ ...checks("SUCCESS"), reviewDecision: "CHANGES_REQUESTED" }), { group: "attention", note: "changes requested" });
  assert.deepEqual(classify({ ...checks("PENDING"), reviewDecision: "REVIEW_REQUIRED" }), { group: "waiting", note: "checks running, review required" });
  assert.deepEqual(classify(checks("SUCCESS")), { group: "ready" });
  assert.deepEqual(classify({ commits: { nodes: [{ commit: { statusCheckRollup: null } }] } }), { group: "ready" }, "no checks at all");
});

test("the reply becomes review requests first, skips unreadable nodes and counts what GitHub held back", () => {
  const pr = (number: number) => ({ number, title: "T" + number, url: "https://github.com/o/r/pull/" + number, repository: { nameWithOwner: "o/r" }, ...checks("SUCCESS") });
  const inbox = parse(JSON.stringify({ data: {
    mine: { issueCount: 60, nodes: [pr(1), {}, { ...pr(2), url: "javascript:alert(1)" }] },
    review: { issueCount: 1, nodes: [pr(3)] },
  } }));
  assert.deepEqual(inbox?.pulls.map((p) => [p.number, p.group]), [[3, "review"], [1, "ready"]]);
  assert.equal(inbox?.more, 57);
  assert.equal(parse("gh: not logged in"), undefined);
  assert.equal(parse(JSON.stringify({ data: { mine: null } })), undefined);
});
