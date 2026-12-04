import { test } from "node:test";
import assert from "node:assert/strict";
import { level, parseHosts, parseReading } from "./status.ts";

test("hosts are split, deduplicated and anything ssh could read as an option is dropped", () => {
  assert.deepEqual(parseHosts("me@mini.local, server-1\nme@mini.local -oProxyCommand=x a@-b bad;host root@10.0.0.2"), ["me@mini.local", "server-1", "root@10.0.0.2"]);
  assert.deepEqual(parseHosts(""), []);
  assert.equal(parseHosts(Array.from({ length: 12 }, (_, i) => "h" + i).join(",")).length, 8);
});

test("readings parse from macOS and Linux output, and a partial reply is no reading", () => {
  const mac = "19:48  up 14 days,  7:07, 3 users, load averages: 5.30 3.16 3.84\ncores 10\n/dev/disk3s5  1948455240 1448133040 311244440    83%    /System/Volumes/Data\n";
  const linux = " 10:02:11 up 3 days,  1:02,  1 user,  load average: 0.08, 0.03, 0.01\ncores 2\n/dev/vda1       81106868 73000000   8106868      91% /\n";
  assert.deepEqual(parseReading(mac), { load: 5.3, cores: 10, diskUsed: 83, diskFreeGiB: 311244440 / 1024 / 1024 });
  assert.deepEqual({ ...parseReading(linux), diskFreeGiB: 0 }, { load: 0.08, cores: 2, diskUsed: 91, diskFreeGiB: 0 });
  assert.equal(parseReading(linux.replace("% /", "% /Volumes/My Disk 2"))?.diskUsed, 91, "a mount point with spaces");
  assert.equal(parseReading("load average: 0.08, 0.03, 0.01\ncores 2\n"), undefined);
  assert.equal(parseReading("Welcome to the server\n"), undefined);
});

test("a machine is in trouble by its disk or by load against its cores", () => {
  const r = { load: 1, cores: 8, diskUsed: 50, diskFreeGiB: 100 };
  assert.equal(level(r), "ok");
  assert.equal(level({ ...r, diskUsed: 85 }), "warn");
  assert.equal(level({ ...r, load: 8 }), "warn");
  assert.equal(level({ ...r, diskUsed: 95 }), "danger");
  assert.equal(level({ ...r, load: 16 }), "danger");
});
