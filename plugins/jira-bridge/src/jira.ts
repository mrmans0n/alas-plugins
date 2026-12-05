// What `acli --json` prints, read leniently: its shape is not documented, so anything unexpected is skipped.

export const DEFAULT_JQL = "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC";

export interface Item {
  key: string;
  summary: string;
  status: string;
  /** Jira's status category is `indeterminate` for work in progress. */
  started: boolean;
}

const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The work items of `search --json`: an array, or an object holding one under `issues`. `undefined` when it is neither. */
export function parseItems(stdout: string): Item[] | undefined {
  const data = json(stdout);
  const list = Array.isArray(data) ? data : isObject(data) && Array.isArray(data.issues) ? data.issues : undefined;
  if (!list) return undefined;
  const items: Item[] = [];
  for (const raw of list) {
    // The key goes into process arguments and node ids: only Jira's own form passes.
    if (!isObject(raw) || typeof raw.key !== "string" || !/^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/.test(raw.key)) continue;
    const fields = isObject(raw.fields) ? raw.fields : raw;
    const status = isObject(fields.status) ? fields.status : {};
    items.push({
      key: raw.key,
      summary: typeof fields.summary === "string" ? fields.summary : "",
      status: typeof status.name === "string" ? status.name : "",
      started: isObject(status.statusCategory) && status.statusCategory.key === "indeterminate",
    });
  }
  return items;
}

/** The description and browse URL of `view --json`, either empty when it has none. */
export function parseDetails(stdout: string, key: string): { description: string; url: string } {
  const data = json(stdout);
  if (!isObject(data)) return { description: "", url: "" };
  const fields = isObject(data.fields) ? data.fields : data;
  const site = typeof data.self === "string" ? /^https:\/\/[^/]+/.exec(data.self)?.[0] : undefined;
  const description = typeof fields.description === "string" ? fields.description : adfText(fields.description);
  return { description: description.replace(/\n{3,}/g, "\n\n").trim(), url: site ? `${site}/browse/${key}` : "" };
}

const BLOCKS = new Set(["paragraph", "heading", "listItem", "codeBlock", "blockquote", "rule", "tableRow"]);

/** The plain text of an Atlassian Document Format tree: marks are dropped, blocks end in a newline. */
function adfText(node: unknown): string {
  if (!isObject(node)) return "";
  if (typeof node.text === "string") return node.text;
  if (node.type === "hardBreak") return "\n";
  const inner = Array.isArray(node.content) ? node.content.map(adfText).join("") : "";
  return BLOCKS.has(node.type) ? inner.replace(/\n*$/, "\n") : inner;
}

/** At most `max` UTF-16 units, without splitting a surrogate pair. */
export function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const c = s.charCodeAt(max - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? max - 1 : max);
}

/** At most `max` bytes of UTF-8, without splitting a character. */
export function takeUtf8(s: string, max: number): string {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdfff ? 2 : 3;
    if (n > max) return cut(s, i);
  }
  return s;
}
