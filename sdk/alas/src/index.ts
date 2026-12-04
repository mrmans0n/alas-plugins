/**
 * SDK for Alas plugins, API 4 to 18: one `plugin.js` evaluated in a bare JavaScriptCore context.
 * Handles the JSON-RPC framing, the activation handshake and request ids. API 5 helpers
 * (commands, notify, session events, settings, `fetch`, timers, panels) need `"api": 5`; API 6
 * ones (more command slots, decorations, section panels, git/run/review events, runs, review
 * comments, processes, files) `"api": 6`; API 7 ones (message menu, slash prompts, context) `"api": 7`;
 * API 8 ones (commands that open a tab, `progress` and `link` view nodes) `"api": 8`; API 9 ones
 * (configure panels, plugin-scoped storage, runtime prompts, tab visibility, `markdown` view nodes)
 * `"api": 9`. API 10 tells the plugin which SSH host a remote project runs on (`host` on `activate`); API 11's
 * `remote: true` lets `file/*` and `process.*` run there, through the Alas helper on the host. API 12
 * adds web tabs (a page the plugin ships as `web`, talking to it through `webPost` and `webMessage`)
 * and the usage history (`usageTurns`, `usageLimits`, `turnFinished`). API 13 draws a `button`'s `tone` and
 * adds the `success` tone. API 14 adds the `progressBar` view node and an `hstack`'s `align`. API 15 lets `right` panels be `canvas` or `web` (`present`, `setRegions` and
 * `webPost` take a panel id), adds `setPanelBadge` and commands that open a panel, and lets pages load `https` images from
 * `network` hosts. API 16 exports exact ALAS_RUN_ID, ALAS_RUN_SCRIPT_KEY, ALAS_WORKTREE_ID and
 * ALAS_PROJECT_ID to run scripts before execution, for on-host capture wrappers. API 17 adds `requires`, which shows a
 * plugin only in projects with a recognized GitHub or GitLab remote. API 18 adds project-scoped
 * stack inventory, native action presentation, and mutation reservations in `@alas/plugin/stacks`.
 * API 19 adds workspace footer items with meters, deadlines and commands.
 * API 20 lets a plugin run in the No project entry: `noProject` there as well, `requires.noProject` there only.
 * For the page's side, see `@alas/plugin/page`.
 *
 * Inside Alas the only globals are the ECMAScript built-ins and `alas`: no `console`,
 * timers, `fetch`, `TextEncoder` or Node APIs. Every call must return within 250 ms
 * (1 s for activation), and JavaScriptCore runs without its JIT, so keep hot paths lean.
 */

/** The host functions Alas installs as the global `alas`. */
export interface Host {
  /** Queues one JSON-RPC message: at most 1 MiB, and 64 per call. */
  send(json: string): void;
  /** One RGBA8 frame (non-premultiplied, row-major) for canvas tab index, or canvas panel id (API 15). */
  present(target: number | string, pixels: Uint8Array, width: number): void;
}

declare global {
  var alas: Host;
  var handle: ((json: string) => void) | undefined;
}

/**
 * `plugin.json`, API 4 to 20. Unknown fields are ignored by Alas but rejected here, to catch typos.
 * Write `export default { ... } satisfies Manifest` to check a manifest against it.
 */
export interface Manifest {
  /** Reverse-DNS: `[a-z0-9-]+(\.[a-z0-9-]+)+`. */
  id: string;
  name: string;
  /** One line for the catalog. */
  summary?: string;
  /** Who made it, shown in the catalog: a display name, like a git author's. */
  author?: string;
  /** The author's GitHub login; the catalog shows its avatar beside `author`. */
  authorGitHub?: string;
  /** An SF Symbol name for the catalog, such as `"square.split.3x1"`; the name's initial without one. */
  icon?: string;
  version: string;
  api: 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20;
  /** The script, relative to the plugin folder. */
  entry: string;
  /**
   * API 12: the page script web tabs show, relative to the plugin folder (at most 8 MiB, not the entry).
   * Needed by, and only allowed with, a tab or panel of kind `web`.
   */
  web?: string;
  capabilities?: Capability[];
  /** API 5: each needs its capability (see `ManifestEvent`). */
  events?: ManifestEvent[];
  /** API 5, with capability `network`: exact lowercase host names. */
  network?: string[];
  /** API 5: at most 16. */
  settings?: SettingDecl[];
  /** API 6, with capability `process.exec`: at most 16 argv prefixes. */
  processes?: ProcessDecl[];
  /**
   * API 11: in projects on SSH hosts, run `file/*` and `process.*` on the host, as the user there, instead of
   * refusing them. Needs `files.read`, `files.write` or `process.exec`, and is approved with them.
   */
  remote?: boolean;
  /**
   * API 17: the plugin is shown only in projects whose git remotes include a recognized GitHub/GitLab one;
   * never in plain folders. API 20: `noProject` runs it only in the built-in No project entry (project id
   * `alas.no-project`), one instance for the home folder instead of one per project.
   */
  requires?: { codeHost?: "github" | "gitlab"; noProject?: boolean };
  /**
   * API 20: also run in the built-in No project entry (project id `alas.no-project`), beside the user's
   * projects. Plugins without it, or without `requires.noProject`, never run there.
   */
  noProject?: boolean;
  contributes?: {
    /** At most 4. */
    tabs?: TabDecl[];
    /** API 5: at most 16. */
    commands?: CommandDecl[];
    /** API 5: at most 2 (4 at API 6), and at most one `configure` (API 9). */
    panels?: PanelDecl[];
    /** API 7: at most 16. */
    prompts?: PromptDecl[];
  };
}

export type Capability =
  | "workspace.read" | "worktree.switch" | "session.focus" | "session.read" | "tasks.start"
  /** API 5. */
  | "notify" | "network" | "timers"
  /** API 6. */
  | "session.write" | "runs.read" | "runs.start" | "review.read" | "review.write" | "process.exec" | "files.read" | "files.write"
  /** API 7. */
  | "session.context"
  /** API 12: the usage history, in every project with `scope: "all"`. */
  | "usage.read"
  /** API 19: show status items and commands at the bottom of the workspace. */
  | "workspace.footer";

/**
 * `session.*` need `session.read`, `run.*` `runs.read`, `review.changed` `review.read`, `turn.finished` `usage.read`,
 * the rest `workspace.read`.
 */
export type ManifestEvent =
  /** API 5. */
  | "session.state" | "session.finished"
  /** API 6. */
  | "worktree.created" | "worktree.removed" | "git.changed" | "focus.changed" | "run.started" | "run.finished" | "review.changed"
  /** API 12. */
  | "turn.finished";

export interface TabDecl {
  id: string;
  title: string;
  /** `web` (API 12) shows the manifest's `web` page. */
  kind?: "canvas" | "view" | "web";
}

export type CommandSlot =
  /** API 5. */
  | "palette" | "menubar" | "toolbar" | "repo.menu" | "worktree.menu"
  /** API 6. */
  | "changes.toolbar" | "changes.file.menu" | "changes.commit.menu" | "run.menu" | "run.report" | "session.menu"
  /** API 7. */
  | "message.menu";

export interface CommandDecl {
  /** `[a-z0-9-]+(\.[a-z0-9-]+)*`. */
  id: string;
  /** 1 to 40 characters. */
  title: string;
  /** An SF Symbol name. */
  icon?: string;
  slots: CommandSlot[];
  /** API 8: one of the manifest's tab ids, or from API 15 a `right` panel id, opened before `command/run`. */
  opens?: string;
}

/**
 * `right` (API 5), `changes.section` and `run.report.section` (API 6), or `configure` (API 9): the
 * sheet Settings → Plugins opens from the plugin's Configure… button.
 */
export type PanelLocation = "right" | "changes.section" | "run.report.section" | "configure";

export interface PanelDecl {
  id: string;
  title: string;
  icon?: string;
  location?: PanelLocation;
  /** API 15: `canvas` or `web` (needs `web`), only at `right`. */
  kind?: "view" | "canvas" | "web";
}

export interface PromptDecl {
  /** `[a-z0-9][a-z0-9-]{0,31}`. */
  name: string;
  /** At most 200 characters. */
  description?: string;
}

export type SettingDecl =
  | { key: string; title: string; type: "string"; default?: string }
  | { key: string; title: string; type: "bool"; default?: boolean }
  /** `hosts` must also be in `network`. */
  | { key: string; title: string; type: "secret"; hosts: string[] };

export interface ProcessDecl {
  id: string;
  command: string[];
  appendArgs?: boolean;
  longRunning?: boolean;
}

export interface Snapshot {
  worktrees: Worktree[];
}

export interface Worktree {
  id: string;
  branch: string;
  current: boolean;
  /** API 9: `true` on the project's main worktree. */
  main?: boolean;
  dirty?: Dirty | null;
  sessions: Session[];
}

export interface Dirty {
  files: number;
  conflicts: number;
}

export interface Session {
  id: string;
  agent: string;
  title: string;
  state: string;
  plan?: Plan | null;
}

export interface Plan {
  completed: number;
  total: number;
}

export interface Region {
  id: string;
  label: string;
  rect: [number, number, number, number];
}

export interface RpcError {
  code: number;
  message: string;
}

export interface Agent {
  id: string;
  name: string;
}

/**
 * What a command was chosen on. Ids are `workspace/snapshot`'s; `path` is relative to the worktree,
 * `script` a run script key (`repo:dev.sh`), `run` a run id. `file` to `session` need API 6, `message` API 7.
 */
export type CommandTarget =
  | { kind: "project" }
  | { kind: "worktree"; worktree: string }
  | { kind: "file"; worktree: string; path: string }
  | { kind: "commit"; worktree: string; sha: string }
  | { kind: "run"; worktree: string; script: string }
  | { kind: "runReport"; worktree: string; run: string }
  | { kind: "session"; session: string }
  /** `text` is the message's Markdown, cut to 32 KiB. */
  | { kind: "message"; session: string; text: string };

/** The fields each target kind carries, all strings. */
const targetFields: Record<CommandTarget["kind"], string[]> = {
  project: [],
  worktree: ["worktree"],
  file: ["worktree", "path"],
  commit: ["worktree", "sha"],
  run: ["worktree", "script"],
  runReport: ["worktree", "run"],
  session: ["session"],
  message: ["session", "text"],
};

/** API 6: the worktree a `changes.section` panel or the run a `run.report.section` panel is for. */
export type PanelPlace = { worktree: string; run?: undefined } | { run: string; worktree?: undefined };

export interface ReviewChecks {
  passed: number;
  failed: number;
  pending: number;
}

/** A request's decoded outcome: `error` when Alas refused it or it failed, `result` otherwise. */
export type Outcome<T> = { result: T; error?: undefined } | { result?: undefined; error: RpcError };

export interface RunOutput {
  /** The last 64 KiB of the run's output, or `null` when Alas did not keep it. */
  output: string | null;
  truncated: boolean;
}

export interface ProcessResult {
  /** The exit code, or 128 plus the signal number. */
  exit: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
}

export interface FileEntry {
  name: string;
  kind: "file" | "directory" | "symlink";
}

export interface FileList {
  entries: FileEntry[];
  truncated: boolean;
}

/**
 * Answers a request Alas sent the plugin (API 7) with `{text}`, or `fail` with an error. Only the
 * first answer is sent.
 */
export interface Responder<Text> {
  respond(text: Text): void;
  fail(message: string): void;
}

/** `string` and `bool` settings by key, defaults applied. Secrets are never included. */
export type SettingValues = Record<string, string | boolean>;

export interface HttpRequest {
  method: "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** `https` only, on a host the manifest's `network` lists. */
  url: string;
  /** A value may hold `{{secret:<key>}}`, which Alas substitutes for the secret's hosts. */
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  /** Lowercase names. */
  headers: Record<string, string>;
  body: string;
}

/** A request's outcome: `error` when Alas refused it or it failed, `response` otherwise (any status). */
export type FetchResult = { response: HttpResponse; error?: undefined } | { response?: undefined; error: RpcError };

/** A reply handed to a request's callback: `result` on success, `error` on failure. */
export interface Reply {
  result?: unknown;
  error?: RpcError;
}

export type Event =
  /** `api` is the manifest's. */
  | {
      type: "activate";
      api: number;
      projectId: string;
      projectName: string;
      /** The SSH host of a remote project; absent for a local one. Remote worktrees refuse `process/*` and `file/*`. */
      host?: string;
      grants: string[];
    }
  | { type: "deactivate" }
  | { type: "workspaceChanged"; snapshot: Snapshot }
  /** API 18: native stack inventory or mutation ownership changed; refresh before relying on it. */
  | { type: "stacksChanged" }
  /** The reply to `requestSnapshot`. */
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "tick"; dt: number }
  /** A region of canvas tab `tab` or panel `panel` (API 15) was clicked. */
  | { type: "click"; tab?: number; panel?: string; region: string }
  /** A control in a view tab was used: `kind` is `click` (button, card), `submit` (text field) or `select` (menu). */
  | { type: "viewEvent"; tab: number; id: string; kind: string; value?: string }
  /** A task started with `taskStart` failed to launch in the background. */
  | { type: "taskFailed"; sessionId: string; reason: string }
  /** The reply to `storageGet`: `value` is `null` when the key is unset, `undefined` with `error`. */
  | { type: "stored"; id: number; value?: unknown; error?: RpcError }
  /** API 5: a manifest command was chosen. */
  | { type: "command"; command: string; target: CommandTarget }
  /** API 5, event `session.state`: a session appeared or changed state. */
  | { type: "sessionState"; session: string; worktree: string; state: string }
  /** API 5, event `session.finished`: a session went from `running` to `idle`. */
  | { type: "sessionFinished"; session: string; worktree: string }
  /**
   * API 5: the reply to `getSettings`, or `changed` when the user edited a setting (a secret included).
   * `secretsSet` lists the secret settings that hold a value; their values never reach the plugin.
   */
  | { type: "settings"; values: SettingValues; secretsSet: string[]; changed: boolean }
  /** API 5: a timer set with `setTimer` is due. */
  | { type: "timer"; id: string }
  /** API 5: a control in a panel was used; see `viewEvent`. Section panels (API 6) carry their place. */
  | ({ type: "panelEvent"; panel: string; id: string; kind: string; value?: string } & Partial<PanelPlace>)
  /** API 5: a panel was shown or hidden. Section panels (API 6) carry their place. */
  | ({ type: "panelVisible"; panel: string; visible: boolean } & Partial<PanelPlace>)
  /** API 6, events `worktree.created`, `worktree.removed`, `git.changed` (dirty or conflict counts) and `focus.changed`. */
  | { type: "worktreeCreated" | "worktreeRemoved" | "gitChanged" | "focusChanged"; worktree: string }
  /** API 6, event `run.started`. */
  | { type: "runStarted"; worktree: string; script: string; run: string }
  /** API 6, event `run.finished`: `exitCode` is set for `succeeded` and `failed`. */
  | { type: "runFinished"; worktree: string; script: string; run: string; outcome: "succeeded" | "failed" | "stopped" | "unknown"; exitCode?: number }
  /** API 6, event `review.changed`: `state` is `none` when the branch has no pull request. */
  | { type: "reviewChanged"; worktree: string; state: "open" | "closed" | "merged" | "none"; number?: number; checks?: ReviewChecks }
  /** API 6: a process started with `processStart` exited. */
  | { type: "processExited"; run: string; exit: number }
  /**
   * API 7: the user sent `/name args` in a session. `respond` with the prompt (1 byte to 32 KiB) that
   * replaces the draft, in this call or a later one within 30 s, e.g. after a `fetch`.
   */
  | ({ type: "promptExpand"; name: string; args: string; session: string } & Responder<string>)
  /**
   * API 7, capability `session.context`: a session is about to send a prompt. `respond` within this
   * call, with text (up to 16 KiB) to add to it or `null` for none; a later answer is ignored.
   */
  | ({ type: "contextProvide"; session: string; worktree: string } & Responder<string | null>)
  /**
   * API 9: another instance of this plugin (in another project) set plugin-scoped `key`.
   * Not sent for the instance's own writes.
   */
  | { type: "storageChanged"; scope: "plugin"; key: string }
  /** API 9: view or canvas tab `tab` got its first view in this project (`true`) or lost its last one. */
  | { type: "tabVisible"; tab: number; visible: boolean }
  /** API 12: a page of web tab `tab` or web panel `panel` (API 15) called `alas.post(message)`. */
  | { type: "webMessage"; tab?: number; panel?: string; message: unknown }
  /** API 12, event `turn.finished`: a turn of this project was recorded. */
  | { type: "turnFinished"; session: string; worktree: string; turn: UsageTurn }
  /** Any other reply without a callback: `result` on success, `error` on failure. */
  | { type: "reply"; id: number; result?: unknown; error?: RpcError };

export interface Plugin {
  handle(event: Event): void;
}

function send(message: object): void {
  globalThis.alas.send(JSON.stringify(message));
}

/** Sends a JSON-RPC notification (a message without an id). */
export function sendNotification(method: string, params: unknown): void {
  send({ jsonrpc: "2.0", method, params });
}

export function log(level: "debug" | "info" | "warn" | "error", message: string): void {
  sendNotification("log", { level, message });
}

/** API 5, capability `notify`: an in-app notification. At most one every 2 s; others are dropped. */
export function notify(title: string, body?: string): void {
  sendNotification("notify", { title, body });
}

let nextId = 1;
/** Replies decoded into their own event instead of `reply`. */
const typed = new Map<number, "snapshot" | "storage" | "settings">();
/** Replies handed to the callback their request was sent with. */
const callbacks = new Map<number, (reply: Reply) => void>();

/**
 * Sends a request and returns its id. The reply arrives in a later call: to `callback` when one
 * is given, otherwise as a `reply` event.
 */
export function request(method: string, params: unknown = {}, callback?: (reply: Reply) => void): number {
  const id = nextId++;
  send({ jsonrpc: "2.0", id, method, params });
  if (callback) callbacks.set(id, callback);
  return id;
}

/** The reply arrives as a `snapshot` event. */
export function requestSnapshot(): number {
  const id = request("workspace/snapshot");
  typed.set(id, "snapshot");
  return id;
}

export function worktreeSwitch(id: string): number {
  return request("worktree/switch", { id });
}

export function sessionFocus(id: string): number {
  return request("session/focus", { id });
}

/** The reply (a `reply` event, or `callback`'s) decodes with `parseLastMessage`. */
export function lastMessage(sessionId: string, callback?: (reply: Reply) => void): number {
  return request("session/last_message", { id: sessionId }, callback);
}

/** The reply (a `reply` event) decodes with `parseAgents`. */
export function agentList(): number {
  return request("agent/list");
}

/** Starts a task in a new worktree. The reply holds `{sessionId, branch}`. `prompt` is at most 32 KiB of UTF-8. */
export function taskStart(
  title: string,
  prompt: string,
  options: { branch?: string; agent?: string } = {},
  callback?: (reply: Reply) => void,
): number {
  return request("task/start", { title, prompt, branch: options.branch, agent: options.agent }, callback);
}

/** API 5. The reply arrives as a `settings` event. */
export function getSettings(): number {
  const id = request("settings/get");
  typed.set(id, "settings");
  return id;
}

/**
 * API 5, capability `network`: an HTTPS request. Alas answers once it finishes, in a later call,
 * and `callback` gets the response or the reason it failed. Replies to a restarted plugin are dropped.
 */
export function fetch(req: HttpRequest, callback: (result: FetchResult) => void): number {
  return request("http/fetch", req, ({ result, error }) => {
    if (error) return callback({ error });
    const r = isObject(result) ? result : {};
    const ok = typeof r.status === "number" && typeof r.body === "string";
    callback(ok
      ? { response: { status: r.status, headers: isObject(r.headers) ? r.headers : {}, body: r.body } }
      : { error: { code: -32603, message: "malformed http/fetch reply" } });
  });
}

/** API 5, capability `timers`: a `timer` event after `seconds` (60 to 86,400). Replaces a timer with the same id. */
export function setTimer(id: string, seconds: number, repeat = false): number {
  return request("timer/set", { id, seconds, repeat });
}

export function cancelTimer(id: string): number {
  return request("timer/cancel", { id });
}

/** `{ tab }` or `{ panel }` from a message, or undefined. */
function targetOf(params: any): { tab: number } | { panel: string } | undefined {
  if (typeof params?.tab === "number") return { tab: params.tab };
  if (typeof params?.panel === "string") return { panel: params.panel };
  return undefined;
}

/** Sends a request whose reply `decode` turns into `T`; a malformed reply is a -32603 error. */
export function requestDecoded<T>(method: string, params: unknown, decode: (r: Record<string, any>) => T | undefined, callback: (outcome: Outcome<T>) => void): number {
  return request(method, params, ({ result, error }) => {
    if (error) return callback({ error });
    const value = isObject(result) ? decode(result) : undefined;
    callback(value === undefined ? { error: { code: -32603, message: `malformed ${method} reply` } } : { result: value });
  });
}

/** API 6, capability `session.write`: queues `text` (up to 32 KiB) as a prompt in an agent session. */
export function sessionSend(session: string, text: string, callback?: (reply: Reply) => void): number {
  return request("session/send", { session, text }, callback);
}

/** API 6, capability `runs.start`: starts run script `script`. Its run id comes with `runStarted`. */
export function runStart(worktree: string, script: string, callback?: (reply: Reply) => void): number {
  return request("run/start", { worktree, script }, callback);
}

/** API 6, capability `runs.read`: a finished run's output. */
export function runOutput(run: string, callback: (outcome: Outcome<RunOutput>) => void): number {
  return requestDecoded("run/output", { run }, (r) =>
    (typeof r.output === "string" || r.output === null) && typeof r.truncated === "boolean" ? { output: r.output, truncated: r.truncated } : undefined, callback);
}

/** API 6, capability `review.write`: a draft review comment on `line` (from 1) of `path`. `body` is Markdown. */
export function reviewComment(worktree: string, path: string, line: number, body: string, callback?: (reply: Reply) => void): number {
  return request("review/comment", { worktree, path, line, body }, callback);
}

/** API 6, capability `process.exec`: runs the manifest's process `id` to completion. `args` need `appendArgs`. */
export function processRun(
  id: string,
  worktree: string,
  options: { args?: string[]; stdin?: string },
  callback: (outcome: Outcome<ProcessResult>) => void,
): number {
  return requestDecoded("process/run", { id, worktree, args: options.args, stdin: options.stdin }, (r) =>
    typeof r.exit === "number" && typeof r.stdout === "string" && typeof r.stderr === "string"
      ? { exit: r.exit, stdout: r.stdout, stderr: r.stderr, truncated: r.truncated === true, timedOut: r.timedOut === true }
      : undefined, callback);
}

/** API 6, capability `process.exec`: starts the `longRunning` process `id`; the result is its run id. */
export function processStart(id: string, worktree: string, args: string[] | undefined, callback: (outcome: Outcome<string>) => void): number {
  return requestDecoded("process/start", { id, worktree, args }, (r) => (typeof r.run === "string" ? r.run : undefined), callback);
}

/** API 6: stops a process started with `processStart`. */
export function processStop(run: string, callback?: (reply: Reply) => void): number {
  return request("process/stop", { run }, callback);
}

/** API 6, capability `files.read`: a UTF-8 file of up to 512 KiB, by path relative to the worktree. */
export function fileRead(worktree: string, path: string, callback: (outcome: Outcome<string>) => void): number {
  return requestDecoded("file/read", { worktree, path }, (r) => (typeof r.content === "string" ? r.content : undefined), callback);
}

/** API 6, capability `files.read`: a folder's entries, `""` for the worktree itself. */
export function fileList(worktree: string, dir: string, callback: (outcome: Outcome<FileList>) => void): number {
  return requestDecoded("file/list", { worktree, dir }, (r) =>
    Array.isArray(r.entries) && r.entries.every((e: unknown) => isObject(e) && typeof e.name === "string" && typeof e.kind === "string")
      ? { entries: r.entries.map((e: FileEntry) => ({ name: e.name, kind: e.kind })), truncated: r.truncated === true }
      : undefined, callback);
}

/** API 6, capability `files.write`: replaces a file (up to 512 KiB), creating missing folders. */
export function fileWrite(worktree: string, path: string, content: string, callback?: (reply: Reply) => void): number {
  return request("file/write", { worktree, path, content }, callback);
}

/**
 * Where a stored key lives: `project` (the default) is this project's own store; `plugin` (API 9)
 * is one app-wide store shared by the plugin's instances in every project.
 */
export type StorageScope = "project" | "plugin";

/** The reply arrives as a `stored` event. */
export function storageGet(key: string, scope?: StorageScope): number {
  const id = request("storage/get", { key, scope });
  typed.set(id, "storage");
  return id;
}

/** A `null` value deletes the key. A `plugin`-scoped write sends `storage/changed` to the plugin's other instances. */
export function storageSet(key: string, value: unknown, scope?: StorageScope): number {
  return request("storage/set", { key, value, scope });
}

/** The stored keys, sorted. */
export function storageKeys(callback: (outcome: Outcome<string[]>) => void, scope?: StorageScope): number {
  return requestDecoded("storage/keys", { scope }, (r) =>
    Array.isArray(r.keys) && r.keys.every((k: unknown) => typeof k === "string") ? r.keys : undefined, callback);
}

/** API 9: a slash prompt added at runtime, expanded through `promptExpand` like a manifest one. */
export interface RuntimePrompt {
  /** `[a-z0-9][a-z0-9-]{0,31}`, not one of the manifest's prompts. */
  name: string;
  /** At most 200 characters. */
  description?: string;
}

/**
 * API 9: replaces this instance's runtime slash prompts (at most 32). They end with the instance,
 * so send them again on activation.
 */
export function promptsSet(prompts: RuntimePrompt[], callback?: (reply: Reply) => void): number {
  return request("prompts/set", { prompts }, callback);
}

/** A tab index or, from API 15, a panel id, as message params. */
const targetParams = (target: number | string) => (typeof target === "string" ? { panel: target } : { tab: target });

/**
 * API 12: delivers `message` (any JSON value; the whole message at most 1 MiB) to every live page of web tab
 * `target`, or web panel `target` (API 15). Dropped without a live page; a target that isn't web stops the plugin.
 */
export function webPost(target: number | string, message: unknown): void {
  sendNotification("web/post", { ...targetParams(target), message });
}

/** API 15: a `right` panel's rail badge: a `count` (1 to 9,999) or a `dot`, in `tone`. */
export interface PanelBadge {
  count?: number;
  dot?: boolean;
  tone?: Tone;
}

/** API 15: sets `panel`'s rail badge, or clears it with `null`. It clears when the plugin stops, so set it on activation. */
export function setPanelBadge(panel: string, badge: PanelBadge | null): void {
  sendNotification("panel/badge", { panel, ...badge });
}

/** API 12: one recorded agent turn. Times are epoch milliseconds. */
export interface UsageTurn {
  /** Grows with each recorded turn. */
  id: number;
  session: string;
  /** Absent for sessions of a multi-project workspace. */
  project?: string;
  worktree?: string;
  agent: string;
  model?: string;
  startedAt: number;
  endedAt: number;
  result: "completed" | "failed" | "cancelled" | "limited";
  /** As the agent reported them; absent when it reported none. */
  tokens?: UsageTokens;
  /** What the turn added to the session's cost; absent when unknown. */
  cost?: { amount: number; currency: string };
}

/** Missing counts are 0. */
export interface UsageTokens {
  total: number;
  input: number;
  cachedInput: number;
  cachedWrite: number;
  output: number;
  reasoningOutput: number;
}

/** API 12: one usage-limit episode, from its first detection. */
export interface UsageLimit {
  session: string;
  project?: string;
  worktree?: string;
  agent: string;
  detectedAt: number;
  /** Absent when the reset time is not known. */
  resetsAt?: number;
  resetSource: "structured" | "parsed" | "unknown";
}

/** Where the next page starts; pass it back as `cursor` as is. */
export type UsageCursor = { before: number; beforeId: number };

export interface UsageQuery {
  /** Epoch ms: `endedAt` (turns) or `detectedAt` (limits) at or after it. */
  since: number;
  /** Epoch ms, exclusive; absent for no end. */
  until?: number;
  /** 1 to 1000, 200 when absent. */
  limit?: number;
  /** `project` (the default) or every project. */
  scope?: "project" | "all";
  /** A previous page's `next`, with the same other params. */
  cursor?: UsageCursor;
}

/** A page, newest first. `next` is set when older entries in the window were left out. */
export interface UsagePage<T> {
  items: T[];
  next?: UsageCursor;
}

/** API 12, capability `usage.read`: recorded turns, newest first. Malformed turns are skipped. */
export function usageTurns(query: UsageQuery, callback: (outcome: Outcome<UsagePage<UsageTurn>>) => void): number {
  return requestDecoded("usage/turns", query, (r) => usagePage(r.turns, r, parseUsageTurn), callback);
}

/** API 12, capability `usage.read`: usage-limit episodes, newest first. Malformed entries are skipped. */
export function usageLimits(query: UsageQuery, callback: (outcome: Outcome<UsagePage<UsageLimit>>) => void): number {
  return requestDecoded("usage/limits", query, (r) => usagePage(r.limits, r, parseUsageLimit), callback);
}

function usagePage<T>(list: unknown, r: Record<string, any>, parse: (value: unknown) => T | undefined): UsagePage<T> | undefined {
  if (!Array.isArray(list)) return undefined;
  const items: T[] = [];
  for (const value of list) {
    const item = parse(value);
    if (item) items.push(item);
  }
  const n = r.next;
  return r.truncated === true && isObject(n) && typeof n.before === "number" && typeof n.beforeId === "number"
    ? { items, next: { before: n.before, beforeId: n.beforeId } }
    : { items };
}

const turnResults = ["completed", "failed", "cancelled", "limited"];
const resetSources = ["structured", "parsed", "unknown"];

function optionalStrings(v: Record<string, any>, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of keys) if (typeof v[key] === "string") out[key] = v[key];
  return out;
}

/** A turn as `usage/turns` and `turn/finished` carry it, or `undefined` when malformed. */
function parseUsageTurn(v: unknown): UsageTurn | undefined {
  if (!isObject(v) || typeof v.id !== "number" || typeof v.session !== "string" || typeof v.agent !== "string"
    || typeof v.startedAt !== "number" || typeof v.endedAt !== "number" || !turnResults.includes(v.result)) return undefined;
  const turn: UsageTurn = {
    id: v.id, session: v.session, ...optionalStrings(v, ["project", "worktree", "model"]), agent: v.agent,
    startedAt: v.startedAt, endedAt: v.endedAt, result: v.result,
  };
  const t = v.tokens;
  if (isObject(t)) {
    const n = (key: string) => (typeof t[key] === "number" ? t[key] : 0);
    turn.tokens = { total: n("total"), input: n("input"), cachedInput: n("cachedInput"), cachedWrite: n("cachedWrite"), output: n("output"), reasoningOutput: n("reasoningOutput") };
  }
  const c = v.cost;
  if (isObject(c) && typeof c.amount === "number" && typeof c.currency === "string") turn.cost = { amount: c.amount, currency: c.currency };
  return turn;
}

function parseUsageLimit(v: unknown): UsageLimit | undefined {
  if (!isObject(v) || typeof v.session !== "string" || typeof v.agent !== "string" || typeof v.detectedAt !== "number") return undefined;
  return {
    session: v.session, ...optionalStrings(v, ["project", "worktree"]), agent: v.agent, detectedAt: v.detectedAt,
    ...(typeof v.resetsAt === "number" ? { resetsAt: v.resetsAt } : {}),
    resetSource: resetSources.includes(v.resetSource) ? v.resetSource : "unknown",
  };
}

/** `{message: "..."}` gives the text; `null` or a missing key gives `undefined`. */
export function parseLastMessage(result: unknown): string | undefined {
  const message = isObject(result) ? result.message : undefined;
  return typeof message === "string" ? message : undefined;
}

/** Malformed results give an empty list. */
export function parseAgents(result: unknown): Agent[] {
  const agents = isObject(result) ? result.agents : undefined;
  if (!Array.isArray(agents) || !agents.every((a) => isObject(a) && typeof a.id === "string" && typeof a.name === "string")) {
    return [];
  }
  return agents.map((a) => ({ id: a.id, name: a.name }));
}

/** Hands Alas one RGBA8 frame for canvas tab `target`, or canvas panel `target` (API 15). Alas copies it during this call. */
export function present(target: number | string, pixels: Uint8Array, width: number): void {
  globalThis.alas.present(target, pixels, width);
}

export function setRegions(target: number | string, regions: Region[]): void {
  sendNotification("canvas/regions", { ...targetParams(target), regions });
}

/** `success` needs API 13. */
export type Tone = "normal" | "dim" | "accent" | "warn" | "danger" | "success";
export type TextStyle = "body" | "caption" | "title" | "monospaced";
export type ButtonStyle = "normal" | "primary" | "plain";

export interface MenuItem {
  id: string;
  label: string;
}

/** A node of a view tab's tree. Ids must be unique within the tree. */
export type Node =
  /** `spacing` is 0 to 32 points, `width` 40 to 1000. */
  | { kind: "vstack"; id: string; children: Node[]; spacing?: number; width?: number }
  /** `align` (API 14; older Alas versions ignore it, so any API may send it) centers the items vertically instead of on their first text baseline. */
  | { kind: "hstack"; id: string; children: Node[]; spacing?: number; align?: "baseline" | "center" }
  | { kind: "scroll"; id: string; axis: "vertical" | "horizontal"; child: Node }
  | { kind: "text"; id: string; text: string; style?: TextStyle; tone?: Tone }
  | { kind: "badge"; id: string; text: string; tone?: Tone }
  /** API 13: `tone` fills a `primary` button, and colors the label of the others. */
  | { kind: "button"; id: string; label: string; icon?: string; style?: ButtonStyle; tone?: Tone; disabled?: boolean }
  | { kind: "textField"; id: string; value: string; placeholder?: string; multiline?: boolean }
  | { kind: "menu"; id: string; label: string; items: MenuItem[] }
  | { kind: "card"; id: string; children: Node[]; tone?: Tone; clickable?: boolean; width?: number }
  | { kind: "divider"; id: string }
  | { kind: "spacer"; id: string }
  /** API 8: a small indeterminate spinner with an optional dim caption. */
  | { kind: "progress"; id: string; text?: string }
  /**
   * API 14: a short bar of `done` steps in `tone` (`success` by default), `running` ones in the warning color and
   * the rest dim, with an optional dim caption. `total` is 1 to 10,000; `done + running` is at most `total`.
   */
  | { kind: "progressBar"; id: string; done?: number; running?: number; total: number; text?: string; tone?: Tone }
  /** API 8: link-styled text; Alas opens the https `url` in the browser on click, without an event. */
  | { kind: "link"; id: string; label: string; url: string }
  /**
   * API 9: up to 32 KiB of Markdown, rendered natively. `https` links open in the browser, images
   * are not loaded, HTML is not rendered, and nothing reaches the plugin.
   */
  | { kind: "markdown"; id: string; text: string };

/** Replaces the tree shown in view tab `tab`. */
export function render(tab: number, root: Node): void {
  sendNotification("view/render", { tab, root });
}

/** API 5: replaces the tree shown in the manifest's panel `panel`. API 6 section panels need their `place`. */
export function renderPanel(panel: string, root: Node, place?: PanelPlace): void {
  sendNotification("view/render", { panel, ...place, root });
}

/** API 19: an item in the selected project's workspace footer. */
export interface FooterItem {
  id: string;
  label: string;
  symbol?: string;
  /** Fraction from zero to one. */
  meter?: number;
  tone?: Tone;
  /** Optional reset or expiry deadline in Unix milliseconds. */
  values?: { label: string; text: string; deadline?: number }[];
  command?: string;
  help?: string;
  trailing?: boolean;
}

/** API 19, capability `workspace.footer`: replaces this instance's footer items. An empty array clears them. */
export function setFooter(items: FooterItem[]): void {
  sendNotification("footer/set", { items });
}

export type DecorationSlot = "repo.row" | "worktree.row" | "run.row" | "changes.file";

export interface Decoration {
  /** Cut to 24 characters. */
  text: string;
  tone?: Tone;
  tooltip?: string;
  /** One of the manifest's commands: the badge becomes a button that runs it on the row's target. */
  command?: string;
}

/**
 * API 6: replaces the plugin's badges (at most 2) on one row; `[]` clears them. `target` is the
 * project id for `repo.row`, a worktree id for `worktree.row`, a run script key for `run.row`
 * and a path for `changes.file`; the last two also need `worktree`. Set them again on activation.
 */
export function setDecorations(slot: DecorationSlot, target: string, items: Decoration[], worktree?: string): void {
  sendNotification("decorations/set", { slot, target, worktree, items });
}

function isObject(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rpcError(value: unknown): RpcError | undefined {
  return isObject(value) && typeof value.code === "number" && typeof value.message === "string"
    ? { code: value.code, message: value.message }
    : undefined;
}

function settingValues(payload: unknown): SettingValues | undefined {
  const values = isObject(payload) ? payload.values : undefined;
  if (!isObject(values)) return undefined;
  const out: SettingValues = {};
  for (const key of Object.keys(values)) {
    if (typeof values[key] === "string" || typeof values[key] === "boolean") out[key] = values[key];
  }
  return out;
}

function secretsSet(payload: unknown): string[] {
  const keys = isObject(payload) ? payload.secretsSet : undefined;
  return Array.isArray(keys) ? keys.filter((k: unknown): k is string => typeof k === "string") : [];
}

/** The `worktree` or `run` a section panel's message carries, if any. */
function placeOf(params: Record<string, any>): Partial<PanelPlace> {
  if (typeof params.worktree === "string") return { worktree: params.worktree };
  return typeof params.run === "string" ? { run: params.run } : {};
}

const worktreeEvents = {
  "worktree/created": "worktreeCreated",
  "worktree/removed": "worktreeRemoved",
  "git/changed": "gitChanged",
  "focus/changed": "focusChanged",
} as const;

function commandTarget(target: unknown): CommandTarget | undefined {
  if (!isObject(target) || !Object.hasOwn(targetFields, target.kind)) return undefined;
  const out: Record<string, string> = { kind: target.kind };
  for (const field of targetFields[target.kind as CommandTarget["kind"]]) {
    if (typeof target[field] !== "string") return undefined;
    out[field] = target[field];
  }
  return out as CommandTarget;
}

/** Answers Alas's request `id` once: `{result: {text}}`, or an error. */
function responder<Text extends string | null>(id: unknown): Responder<Text> {
  let answered = false;
  const answer = (reply: object) => {
    if (answered) return;
    answered = true;
    send({ jsonrpc: "2.0", id, ...reply });
  };
  return {
    respond: (text) => answer({ result: { text } }),
    fail: (message) => answer({ error: { code: -32000, message } }),
  };
}

function snapshotOf(payload: unknown): Snapshot | undefined {
  const snapshot = isObject(payload) ? payload.snapshot : undefined;
  return isObject(snapshot) && Array.isArray(snapshot.worktrees) ? (snapshot as Snapshot) : undefined;
}

/**
 * Parses one incoming message and hands it to `plugin`. Activation is answered before the
 * plugin sees it, so a plugin cannot forget the handshake. Malformed messages are dropped.
 */
export function dispatch(plugin: Plugin, json: string): void {
  let message: unknown;
  try {
    message = JSON.parse(json);
  } catch {
    return;
  }
  if (!isObject(message)) return;
  const params = isObject(message.params) ? message.params : undefined;
  switch (message.method) {
    case "alas/activate": {
      send({ jsonrpc: "2.0", id: message.id ?? null, result: {} });
      const project = params?.project;
      if (!isObject(project) || typeof project.id !== "string" || typeof project.name !== "string") return;
      const grants = Array.isArray(params!.grants) ? params!.grants.filter((g: unknown) => typeof g === "string") : [];
      const api = typeof params!.api === "number" ? params!.api : 4;
      const host = typeof project.host === "string" ? { host: project.host } : {};
      return plugin.handle({ type: "activate", api, projectId: project.id, projectName: project.name, ...host, grants });
    }
    case "alas/deactivate":
      return plugin.handle({ type: "deactivate" });
    case "workspace/changed": {
      const snapshot = snapshotOf(params);
      return snapshot && plugin.handle({ type: "workspaceChanged", snapshot });
    }
    case "tick":
      return typeof params?.dt === "number" ? plugin.handle({ type: "tick", dt: params.dt }) : undefined;
    case "canvas/click": {
      const target = targetOf(params);
      if (!params || !target || typeof params.region !== "string") return;
      return plugin.handle({ type: "click", ...target, region: params.region });
    }
    case "view/event": {
      if (typeof params?.id !== "string" || typeof params.kind !== "string") return;
      const value = typeof params.value === "string" ? params.value : undefined;
      if (typeof params.panel === "string") {
        return plugin.handle({ type: "panelEvent", panel: params.panel, ...placeOf(params), id: params.id, kind: params.kind, value });
      }
      if (typeof params.tab !== "number") return;
      return plugin.handle({ type: "viewEvent", tab: params.tab, id: params.id, kind: params.kind, value });
    }
    case "command/run": {
      const target = commandTarget(params?.target);
      if (typeof params?.command !== "string" || !target) return;
      return plugin.handle({ type: "command", command: params.command, target });
    }
    case "session/state":
      if (typeof params?.session !== "string" || typeof params.worktree !== "string" || typeof params.state !== "string") return;
      return plugin.handle({ type: "sessionState", session: params.session, worktree: params.worktree, state: params.state });
    case "session/finished":
      if (typeof params?.session !== "string" || typeof params.worktree !== "string") return;
      return plugin.handle({ type: "sessionFinished", session: params.session, worktree: params.worktree });
    case "settings/changed": {
      const values = settingValues(params);
      return values && plugin.handle({ type: "settings", values, secretsSet: secretsSet(params), changed: true });
    }
    case "timer/fired":
      return typeof params?.id === "string" ? plugin.handle({ type: "timer", id: params.id }) : undefined;
    case "panel/visible":
      if (typeof params?.panel !== "string" || typeof params.visible !== "boolean") return;
      return plugin.handle({ type: "panelVisible", panel: params.panel, ...placeOf(params), visible: params.visible });
    case "worktree/created":
    case "worktree/removed":
    case "git/changed":
    case "focus/changed": {
      const type = worktreeEvents[message.method as keyof typeof worktreeEvents];
      return typeof params?.worktree === "string" ? plugin.handle({ type, worktree: params.worktree }) : undefined;
    }
    case "run/started":
    case "run/finished": {
      if (typeof params?.worktree !== "string" || typeof params.script !== "string" || typeof params.run !== "string") return;
      const run = { worktree: params.worktree, script: params.script, run: params.run };
      if (message.method === "run/started") return plugin.handle({ type: "runStarted", ...run });
      if (!["succeeded", "failed", "stopped", "unknown"].includes(params.outcome)) return;
      const exitCode = typeof params.exitCode === "number" ? { exitCode: params.exitCode } : {};
      return plugin.handle({ type: "runFinished", ...run, outcome: params.outcome, ...exitCode });
    }
    case "review/changed": {
      if (typeof params?.worktree !== "string" || !["open", "closed", "merged", "none"].includes(params.state)) return;
      const c = params.checks;
      const checks = isObject(c) && typeof c.passed === "number" && typeof c.failed === "number" && typeof c.pending === "number"
        ? { checks: { passed: c.passed, failed: c.failed, pending: c.pending } }
        : {};
      const number = typeof params.number === "number" ? { number: params.number } : {};
      return plugin.handle({ type: "reviewChanged", worktree: params.worktree, state: params.state, ...number, ...checks });
    }
    case "stacks/changed":
      return plugin.handle({ type: "stacksChanged" });
    case "process/exited":
      if (typeof params?.run !== "string" || typeof params.exit !== "number") return;
      return plugin.handle({ type: "processExited", run: params.run, exit: params.exit });
    case "prompt/expand":
      if (typeof params?.name !== "string" || typeof params.args !== "string" || typeof params.session !== "string") return;
      return plugin.handle({ type: "promptExpand", name: params.name, args: params.args, session: params.session, ...responder<string>(message.id) });
    case "context/provide":
      if (typeof params?.session !== "string" || typeof params.worktree !== "string") return;
      return plugin.handle({ type: "contextProvide", session: params.session, worktree: params.worktree, ...responder<string | null>(message.id) });
    case "storage/changed":
      if (params?.scope !== "plugin" || typeof params.key !== "string") return;
      return plugin.handle({ type: "storageChanged", scope: "plugin", key: params.key });
    case "tab/visible":
      if (typeof params?.tab !== "number" || typeof params.visible !== "boolean") return;
      return plugin.handle({ type: "tabVisible", tab: params.tab, visible: params.visible });
    case "web/message": {
      const target = targetOf(params);
      if (!params || !target || !Object.hasOwn(params, "message")) return;
      return plugin.handle({ type: "webMessage", ...target, message: params.message });
    }
    case "turn/finished": {
      const turn = parseUsageTurn(params?.turn);
      if (typeof params?.session !== "string" || typeof params.worktree !== "string" || !turn) return;
      return plugin.handle({ type: "turnFinished", session: params.session, worktree: params.worktree, turn });
    }
    case "task/failed":
      if (typeof params?.sessionId !== "string" || typeof params.reason !== "string") return;
      return plugin.handle({ type: "taskFailed", sessionId: params.sessionId, reason: params.reason });
    case undefined:
      break;
    default:
      return;
  }

  const id = message.id;
  if (typeof id !== "number" || !Number.isInteger(id)) return;
  const kind = typed.get(id);
  typed.delete(id);
  const error = rpcError(message.error);
  const callback = callbacks.get(id);
  if (callback) {
    callbacks.delete(id);
    return callback(error ? { error } : { result: message.result ?? null });
  }
  if (kind === "storage") {
    if (error) return plugin.handle({ type: "stored", id, error });
    if (!isObject(message.result)) return;
    return plugin.handle({ type: "stored", id, value: message.result.value ?? null });
  }
  if (error) return plugin.handle({ type: "reply", id, error });
  if (kind === "snapshot") {
    const snapshot = snapshotOf(message.result);
    return snapshot && plugin.handle({ type: "snapshot", snapshot });
  }
  if (kind === "settings") {
    const values = settingValues(message.result);
    return values && plugin.handle({ type: "settings", values, secretsSet: secretsSet(message.result), changed: false });
  }
  plugin.handle({ type: "reply", id, result: message.result ?? null });
}

/** Installs `plugin` as the script's `handle`. Call it once, at the top level of the entry file. */
export function definePlugin<P extends Plugin>(plugin: P): P {
  globalThis.handle = (json) => dispatch(plugin, json);
  return plugin;
}
