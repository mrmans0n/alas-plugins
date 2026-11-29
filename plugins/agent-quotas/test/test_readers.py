import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "readers"))
import quotas


def cli(*messages):
    return SimpleNamespace(stdin=io.StringIO(), stdout=io.StringIO("".join(json.dumps(m) + "\n" for m in messages)))


class ReaderTests(unittest.TestCase):
    def test_manifest_runs_the_reviewed_helper_in_isolated_python(self):
        processes = json.loads((ROOT / "plugin.json").read_text())["processes"]
        self.assertEqual(processes, [{"id": "quota", "command": [
            "python3", "-I", "-c", (ROOT / "readers/quotas.py").read_text()]}])

    def test_provider_processes_start_in_an_empty_private_directory(self):
        with tempfile.TemporaryDirectory() as workspace:
            root = Path(workspace).resolve()
            log = root / "invocations"
            for name in ("claude", "codex"):
                stub = root / name
                stub.write_text(f"#!{sys.executable}\n" + """import json, os, sys
from pathlib import Path
with open(os.environ["PROBE_LOG"], "a") as log:
    print(json.dumps([Path(sys.argv[0]).name, sys.argv[1], os.getcwd(), os.environ["PWD"],
                      os.listdir(), os.stat(".").st_mode & 0o777]), file=log)
if sys.argv[1] == "auth":
    print(json.dumps({"loggedIn": True, "authMethod": "claude.ai", "subscriptionType": "max"}))
""")
                stub.chmod(0o700)
            env = dict(os.environ, PATH=str(root), PWD=str(root), PROBE_LOG=str(log))
            for provider in ("claude", "codex"):
                subprocess.run([sys.executable, "-I", str(ROOT / "readers/quotas.py")], input=provider,
                               cwd=root, env=env, text=True, capture_output=True, check=True, timeout=10)
            calls = [json.loads(line) for line in log.read_text().splitlines()]
            self.assertEqual([(c[0], c[1]) for c in calls],
                             [("claude", "auth"), ("claude", "-p"), ("codex", "app-server")])
            for _, _, cwd, pwd, entries, mode in calls:
                self.assertNotIn(cwd, ("/", str(root)))
                self.assertEqual((pwd, entries, mode), (cwd, [], 0o700))
                self.assertFalse(Path(cwd).exists())

    def test_claude_uses_only_the_usage_control_request_and_keeps_model_limits_distinct(self):
        limits = {"five_hour": {"utilization": 0}, "seven_day": {"utilization": 48}, "model_scoped": [
            {"display_name": "Sonnet", "utilization": 10},
            {"display_name": "Fable", "utilization": 55, "resets_at": "2026-11-28T00:00:00Z"}]}
        child = cli({"type": "system"}, {"type": "control_response", "response": {
            "request_id": "quota", "response": {"rate_limits": limits}}})
        auth = {"loggedIn": True, "authMethod": "claude.ai", "subscriptionType": "max"}
        with patch.object(quotas.subprocess, "run", return_value=SimpleNamespace(stdout=json.dumps(auth))) as status, \
             patch.object(quotas, "session", return_value=nullcontext(child)):
            windows = quotas.claude()["windows"]
        self.assertEqual(status.call_args.args[0], ["claude", "auth", "status", "--json"])
        self.assertEqual(json.loads(child.stdin.getvalue()), {"type": "control_request", "request_id": "quota",
                                                             "request": {"subtype": "get_usage", "skip_behaviors": True}})
        self.assertEqual(windows, {"5h": {"used": 0, "reset": None}, "7d": {"used": 48, "reset": None},
                                   "Fable": {"used": 55, "reset": 1795824000000}})

    def test_claude_signed_out_free_and_api_accounts_skip_usage(self):
        for auth in [{"loggedIn": False}, {"loggedIn": True, "authMethod": "apiKey"},
                     {"loggedIn": True, "authMethod": "claude.ai", "subscriptionType": "free"}]:
            with self.subTest(auth=auth), patch.object(quotas.subprocess, "run", return_value=SimpleNamespace(stdout=json.dumps(auth))), \
                 patch.object(quotas, "session") as start:
                self.assertEqual(quotas.claude(), {"active": False})
                start.assert_not_called()

    def test_codex_subscriptions_can_report_only_a_weekly_window_in_primary(self):
        for account in [None, {"type": "apiKey"}, {"type": "chatgpt", "planType": "free"},
                        {"type": "chatgpt", "planType": "plus"}]:
            limits = {"primary": {"windowDurationMins": 10080, "usedPercent": 0, "resetsAt": 123}}
            child = cli({"id": 1, "result": {}}, {"id": 2, "result": {"account": account}},
                        {"id": 3, "result": {"rateLimits": limits}})
            with self.subTest(account=account), patch.object(quotas, "session", return_value=nullcontext(child)):
                result = quotas.codex()
                methods = [json.loads(line)["method"] for line in child.stdin.getvalue().splitlines()]
                if account and account.get("planType") == "plus":
                    self.assertEqual(methods[-1], "account/rateLimits/read")
                    self.assertEqual(result["windows"], {"7d": {"used": 0, "reset": 123000}})
                else:
                    self.assertEqual(result, {"active": False})
                    self.assertNotIn("account/rateLimits/read", methods)
