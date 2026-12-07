#!/usr/bin/env python3
"""The pattern every Foundry engine should follow, in under a hundred lines.

  python3 worker_example.py --bay schwab-desk
  python3 worker_example.py --bay wsop-dojo --spawn-solver --interval 2

A kill switch only works if the things it is meant to stop cooperate, or can be made to. Four rules:

  1. Check the halt lockfile at the top of every loop, before touching the network.
  2. Heartbeat with your PID, so the kill switch knows whom to signal.
  3. Lead your own process group (os.setpgrp). The server then signals the whole group, so the
     16 GB solver you spawned dies with you instead of running on as an orphan.
  4. Exit when the server says "halted", and on SIGTERM.

--spawn-solver starts a stand-in child process (it just sleeps) so you can watch rule 3 work.
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
HALT = Path(os.environ.get("FOUNDRY_DATA_DIR") or HERE / "data") / "FOUNDRY_HALT.lock"
DIRECT = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # localhost: no proxies


def call(api: str, path: str, body: dict | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(api + path, data=data, method="POST" if data else "GET",
                                 headers={"Content-Type": "application/json"} if data else {})
    with DIRECT.open(req, timeout=5) as r:
        return json.load(r)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--api", default=f"http://127.0.0.1:{os.environ.get('PORT', '8420')}")
    ap.add_argument("--bay", default="schwab-desk", help="bay slug, e.g. wsop-dojo or schwab-desk")
    ap.add_argument("--interval", type=float, default=5.0, help="seconds between heartbeats")
    ap.add_argument("--spawn-solver", action="store_true", help="start a stand-in child process")
    args = ap.parse_args()

    if hasattr(os, "setpgrp"):
        os.setpgrp()                                                    # rule 3
    signal.signal(signal.SIGTERM, lambda *_: (print("SIGTERM: stopping.", flush=True),
                                              sys.exit(0)))             # rule 4
    solver = None
    if args.spawn_solver:
        solver = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(3600)"])
        print(f"SOLVER_PID {solver.pid}", flush=True)

    try:
        bays = call(args.api, "/api/state")["bays"]
        bay = next((b for b in bays if b["slug"] == args.bay), None)
        if bay is None:
            print(f"No bay '{args.bay}'. Try: {', '.join(b['slug'] for b in bays)}")
            return 2
        latency = 0
        while True:
            if HALT.exists():                                           # rule 1
                print("Halt lockfile present: exiting.", flush=True)
                return 1
            t0 = time.monotonic()
            try:
                resp = call(args.api, f"/api/bays/{bay['id']}/heartbeat",   # rule 2
                            {"worker_pid": os.getpid(), "sensor_latency_ms": latency})
            except urllib.error.HTTPError as e:
                print(f"Heartbeat refused ({e.code}): {e.read().decode(errors='replace')}", flush=True)
                return 1
            except urllib.error.URLError as e:
                print(f"Foundry unreachable ({e.reason}); retrying.", flush=True)
                time.sleep(args.interval)
                continue
            latency = round((time.monotonic() - t0) * 1000)
            if resp.get("halted"):                                      # rule 4
                print("Server says halted: exiting.", flush=True)
                return 1
            print(f"HEARTBEAT ok · bay {bay['slug']} · mode {resp['mode']} · {latency} ms", flush=True)
            # ...real work goes here: read the feed, run the solver, POST /api/cards/ingest...
            time.sleep(args.interval)
    finally:
        if solver and solver.poll() is None:
            solver.terminate()


if __name__ == "__main__":
    sys.exit(main())
