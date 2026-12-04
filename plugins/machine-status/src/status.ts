// Machine Status: reads the settings' host list and the `probe` process's output.

export interface Reading {
  /** One-minute load average. */
  load: number;
  cores: number;
  /** Percent of the home folder's volume in use. */
  diskUsed: number;
  /** Free space on it, in GiB. */
  diskFreeGiB: number;
}

/**
 * The hosts worth probing: `user@host` or `host`, at most 8, no duplicates. Anything else is dropped,
 * so a host can never be read as an ssh option.
 */
export function parseHosts(setting: string): string[] {
  const hosts = setting.split(/[\s,]+/).filter((h) => /^[A-Za-z0-9_][A-Za-z0-9._-]*(@[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(h));
  return [...new Set(hosts)].slice(0, 8);
}

/** What `uptime`, the core count and `df -Pk` printed, or undefined when any of them is missing. */
export function parseReading(stdout: string): Reading | undefined {
  // "load average: 0.10, 0.20" on Linux, "load averages: 0.10 0.20" on macOS.
  const load = /load averages?:\s*([\d.]+)/.exec(stdout);
  const cores = /^cores (\d+)$/m.exec(stdout);
  // The last columns of the df line: available 1K blocks, capacity, and a mount point that may hold spaces.
  const disk = /(\d+)\s+(\d+)%\s+\/[^\n]*\s*$/.exec(stdout);
  if (!load || !cores || !disk || Number(cores[1]) < 1) return undefined;
  return { load: Number(load[1]), cores: Number(cores[1]), diskUsed: Number(disk[2]), diskFreeGiB: Number(disk[1]) / 1024 / 1024 };
}

export type Level = "ok" | "warn" | "danger";

/** A machine is in trouble when its disk is nearly full or it has more runnable work than cores. */
export function level(r: Reading): Level {
  const busy = r.load / r.cores;
  if (r.diskUsed >= 95 || busy >= 2) return "danger";
  return r.diskUsed >= 85 || busy >= 1 ? "warn" : "ok";
}
