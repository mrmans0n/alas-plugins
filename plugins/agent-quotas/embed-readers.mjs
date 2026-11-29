// Fixed process arguments in the published manifest are the exact code Alas approves.
import { readFileSync, writeFileSync } from "node:fs";
const local = path => new URL(path, import.meta.url);
const manifest = JSON.parse(readFileSync(local("plugin.json"), "utf8"));
manifest.processes = [{
  id: "quota",
  command: ["python3", "-I", "-c", readFileSync(local("readers/quotas.py"), "utf8")],
}];
writeFileSync(local("plugin.json"), JSON.stringify(manifest, null, 2) + "\n");
