// Home Inbox: turns the `list` process's GraphQL reply into pull requests grouped by what they need.

export type Group = "review" | "attention" | "ready" | "waiting" | "draft";

/** In the order shown. */
export const GROUPS: [Group, string][] = [
  ["review", "Review requested"],
  ["attention", "Needs attention"],
  ["ready", "Ready to merge"],
  ["waiting", "Waiting"],
  ["draft", "Drafts"],
];

export interface PullRequest {
  repo: string;
  number: number;
  title: string;
  url: string;
  group: Group;
  /** Why it is in its group, when that says more than the group's name. */
  note?: string;
}

export interface Inbox {
  pulls: PullRequest[];
  /** Matches GitHub did not return: each search stops at 50. */
  more: number;
}

/** Where one of the viewer's own pull requests goes, and why. */
export function classify(pr: Record<string, any>): Pick<PullRequest, "group" | "note"> {
  if (pr.isDraft) return { group: "draft" };
  const checks: string | undefined = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
  const problems = [
    (checks === "FAILURE" || checks === "ERROR") && "checks failed",
    pr.mergeable === "CONFLICTING" && "conflicts",
    pr.reviewDecision === "CHANGES_REQUESTED" && "changes requested",
  ].filter(Boolean);
  if (problems.length) return { group: "attention", note: problems.join(", ") };
  const waits = [
    // No rollup means the repository runs no checks.
    checks !== undefined && checks !== "SUCCESS" && "checks running",
    pr.reviewDecision === "REVIEW_REQUIRED" && "review required",
  ].filter(Boolean);
  return waits.length ? { group: "waiting", note: waits.join(", ") } : { group: "ready" };
}

function pull(pr: any, placed: Pick<PullRequest, "group" | "note">): PullRequest | undefined {
  // An empty node is an issue, or a pull request the token may not read.
  if (typeof pr?.number !== "number" || typeof pr.url !== "string" || !pr.url.startsWith("https://")) return undefined;
  return { repo: String(pr.repository?.nameWithOwner ?? ""), number: pr.number, title: String(pr.title ?? ""), url: pr.url, ...placed };
}

/** The reply as an inbox, or undefined when it is not one. */
export function parse(stdout: string): Inbox | undefined {
  let data: any;
  try { data = JSON.parse(stdout).data; } catch { return undefined; }
  if (!Array.isArray(data?.mine?.nodes) || !Array.isArray(data?.review?.nodes)) return undefined;
  const pulls = [
    ...data.review.nodes.map((pr: any) => pull(pr, { group: "review" })),
    ...data.mine.nodes.map((pr: any) => pull(pr, classify(pr ?? {}))),
  ].filter((p): p is PullRequest => p !== undefined);
  const more = [data.mine, data.review].reduce((n, s) => n + Math.max(0, (Number(s.issueCount) || 0) - s.nodes.length), 0);
  return { pulls, more };
}
