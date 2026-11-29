"""Read subscription quota windows through the account's installed CLI."""
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import datetime


@contextmanager
def session(argv):
    with subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True, encoding="utf-8") as child:
        try:
            yield child
        finally:
            try:
                child.stdin.close()
                child.wait(timeout=1)
            except (BrokenPipeError, subprocess.TimeoutExpired):
                pass
            finally:
                if child.poll() is None:
                    child.kill()


def send(child, message):
    child.stdin.write(json.dumps(message) + "\n")
    child.stdin.flush()


def receive(child, matches):
    for line in child.stdout:
        message = json.loads(line)
        if matches(message):
            return message
    raise EOFError("CLI closed before replying")


def sample(windows):
    return {"windows": windows, "observed": int(time.time() * 1000)}


def codex():
    with session(["codex", "app-server", "--listen", "stdio://"]) as child:
        def request(number, method, params):
            send(child, {"id": number, "method": method, "params": params})
            return receive(child, lambda m: m.get("id") == number)["result"]

        request(1, "initialize", {"clientInfo": {"name": "alas_quotas", "version": "2"}})
        send(child, {"method": "initialized"})
        account = request(2, "account/read", {"refreshToken": False})["account"]
        if not account or account["type"] != "chatgpt" or account.get("planType") == "free":
            return {"active": False}
        limits = request(3, "account/rateLimits/read", {})["rateLimits"]
        if (limits.get("planType") or account.get("planType")) in (None, "free", "unknown"):
            return {"active": False}
        windows = {}
        for key in ("primary", "secondary"):
            window = limits.get(key) or {}
            label = {300: "5h", 10080: "7d"}.get(window.get("windowDurationMins"))
            if label:
                reset = window.get("resetsAt")
                windows[label] = {"used": window["usedPercent"], "reset": reset * 1000 if reset is not None else None}
        return sample(windows)


def claude_windows(limits):
    buckets = {"5h": limits.get("five_hour"), "7d": limits.get("seven_day")}
    for row in limits.get("model_scoped") or []:
        if str(row.get("display_name", "")).strip().casefold() == "fable":
            buckets["Fable"] = row
            break
    windows = {}
    for label, row in buckets.items():
        if not row or type(row.get("utilization")) not in (int, float):
            continue
        used = row["utilization"]
        if not 0 <= used <= 100:
            continue
        reset = row.get("resets_at")
        if isinstance(reset, str):
            reset = datetime.fromisoformat(reset.replace("Z", "+00:00")).timestamp()
        windows[label] = {"used": used, "reset": int(reset * 1000) if reset is not None else None}
    return windows


def claude():
    status = subprocess.run(["claude", "auth", "status", "--json"], stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=10)
    auth = json.loads(status.stdout)
    if not auth["loggedIn"] or auth.get("authMethod") != "claude.ai" or auth.get("subscriptionType") in (None, "", "free"):
        return {"active": False}
    argv = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
            "--no-session-persistence", "--strict-mcp-config", "--setting-sources", "user",
            "--settings", '{"disableAllHooks":true}', "--tools", ""]
    with session(argv) as child:
        send(child, {"type": "control_request", "request_id": "quota",
                     "request": {"subtype": "get_usage", "skip_behaviors": True}})
        reply = receive(child, lambda m: m.get("type") == "control_response" and
                        m.get("response", {}).get("request_id") == "quota")
        limits = reply["response"]["response"]["rate_limits"]
        if limits is None:
            return {"error": "Claude Code has no current quota reading."}
        return sample(claude_windows(limits))


def timeout(_signum, _frame):
    raise TimeoutError("CLI did not reply")


if __name__ == "__main__":
    signal.signal(signal.SIGALRM, timeout)
    signal.alarm(25)
    try:
        provider = {"claude": claude, "codex": codex}[sys.stdin.read().strip()]
        # The CLIs use their working directory for project discovery, even for account queries.
        with tempfile.TemporaryDirectory(prefix="alas-agent-quotas-") as directory:
            os.chdir(directory)
            os.environ["PWD"] = os.getcwd()
            result = provider()
    except FileNotFoundError:
        result = {"active": False}
    except (OSError, EOFError, KeyError, TypeError, ValueError, subprocess.SubprocessError):
        result = {"error": "The CLI could not report subscription usage."}
    finally:
        signal.alarm(0)
    print(json.dumps(result))
