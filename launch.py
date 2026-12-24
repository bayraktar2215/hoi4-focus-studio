#!/usr/bin/env python3
"""Starts Focus Studio, starts it again when it stops, and takes a new version back when that one does not start.

    python launch.py [--log FILE] [options of server.py]

It knows nothing of server.py but its exit codes, because server.py is what an update replaces. While an update is
going on, this program is still the one from before it: the notes in .update/ must stay readable for older versions.
"""

import os
import signal
import subprocess
import sys
import threading
import time
from collections import deque
from pathlib import Path

import github

SERVER = Path(__file__).resolve().parent / "server.py"
RESTART = 75      # the exit code of a server that wants to be started again
RELINK = 76       # ... and whose mod was connected on the page, which counts more than the one it was started with
WRONG_USE = 2     # ... and of one that cannot start with these options
PATIENCE = 120    # seconds that a new version has for its first start
LOG_SIZE = 2 * 1024 * 1024


def tell(text: str, out) -> None:
    print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] {text}", file=out, flush=True)


def without_mod(args: list[str]) -> list[str]:
    left, skip = [], False
    for arg in args:
        if skip or arg == "--no-mod" or arg.startswith(("--mod=", "--mod-repo=", "--mod-branch=")):
            skip = False
        elif arg in ("--mod", "--mod-repo", "--mod-branch"):
            skip = True
        else:
            left.append(arg)
    return left


def run_once(args: list[str], out, updates: github.Updates, patience: float = PATIENCE) -> int:
    """One life of the server; returns its exit code."""
    env = {**os.environ, "STUDIO_LAUNCHER": str(os.getpid()), "PYTHONUTF8": "1", "PYTHONUNBUFFERED": "1"}
    server = subprocess.Popen([sys.executable, str(SERVER), *args], env=env, stdout=out if out is not sys.stdout else None,
                              stderr=subprocess.PIPE)
    tail: deque[str] = deque(maxlen=40)

    def listen() -> None:
        for raw in server.stderr:
            line = raw.decode("utf-8", errors="replace")
            tail.append(line)
            out.write(line)
            out.flush()
    listener = threading.Thread(target=listen, daemon=True)
    listener.start()
    try:
        if updates.pending():
            until = time.monotonic() + patience
            while server.poll() is None and updates.pending() and time.monotonic() < until:
                time.sleep(0.25)
            if updates.pending():
                if server.poll() is None:
                    tail.append(f"No answer within {patience:.0f} seconds.\n")
                    server.kill()
                server.wait()
                listener.join(3)
                try:
                    updates.roll_back("".join(tail))
                    tell("The new version did not start, the one before it is back. / Yeni surum acilmadi, onceki surum geri geldi.", out)
                except (github.Trouble, OSError) as exc:
                    tell(f"The new version did not start, and the old one could not be put back: {exc}", out)
                return RESTART
        return server.wait()
    except (KeyboardInterrupt, SystemExit) as exc:  # Ctrl+C reaches the server too, the end of only this program does not
        try:
            if isinstance(exc, SystemExit):
                server.terminate()
            server.wait(5)
        except (KeyboardInterrupt, subprocess.TimeoutExpired):
            server.kill()
        raise
    finally:
        listener.join(3)
        server.stderr.close()


def main() -> int:
    if sys.stdout:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    args, out = sys.argv[1:], sys.stdout
    if "--log" in args:
        i = args.index("--log")
        log = Path(args[i + 1]).resolve()
        del args[i:i + 2]
        if log.is_file() and log.stat().st_size > LOG_SIZE:
            os.replace(log, log.with_suffix(".old.log"))
        out = open(log, "a", encoding="utf-8", errors="replace")  # noqa: SIM115 - open as long as this program
    updates = github.Updates()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        while True:
            code = run_once(args, out, updates)
            args = [a for a in args if a != "--open"]  # the page is open already
            if code == WRONG_USE:
                return code
            if code == RELINK:
                args = without_mod(args)
            elif code != RESTART:
                tell(f"Server stopped ({code}), restarting in 3 seconds / Sunucu durdu, 3 saniye sonra yeniden baslayacak...", out)
                time.sleep(3)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
