#!/usr/bin/env python3
"""Private Foundry end-to-end verification. Standard library only.

Starts a real server on a spare port with a throwaway data folder, then drives it the way the
phone and the engines will. Checks 1-8 are the original build spec's. Checks 9-20 test the
places this build departs from that spec, each one a hole the spec's own tests could not see.

  python3 verify.py          # exit 0 only if every check passes
"""

from __future__ import annotations

import http.client
import json
import os
import queue
import re
import shutil
import socket
import sqlite3
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
DIRECT = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class CheckFailed(AssertionError):
    pass


def expect(cond, msg: str) -> None:
    if not cond:
        raise CheckFailed(msg)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def alive(pid: int) -> bool:
    out = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True)
    stat = out.stdout.strip()
    return bool(stat) and not stat.startswith("Z")


class Foundry:
    """A server on a spare port, its data folder, and a tiny HTTP client for it."""

    def __init__(self, root: Path, name: str, extra_env: dict | None = None):
        self.port = free_port()
        self.data = root / name
        self.base = f"http://127.0.0.1:{self.port}"
        self.log_path = root / f"{name}.log"
        env = dict(os.environ, PORT=str(self.port), HOST="127.0.0.1", FOUNDRY_DATA_DIR=str(self.data),
                   **(extra_env or {}))
        env.pop("FOUNDRY_PIN", None)  # the spec's checks use the default PIN, 2027
        if "FOUNDRY_GOVERNOR_DIR" not in (extra_env or {}):
            env.pop("FOUNDRY_GOVERNOR_DIR", None)
        self.log = open(self.log_path, "w")
        self.proc = subprocess.Popen([sys.executable, str(HERE / "server.py")], cwd=HERE, env=env,
                                     stdout=self.log, stderr=subprocess.STDOUT,
                                     start_new_session=True)
        deadline = time.time() + 15
        while time.time() < deadline:
            try:
                if self.get("/api/health")[0] == 200:
                    return
            except OSError:
                pass
            if self.proc.poll() is not None:
                break
            time.sleep(0.15)
        raise RuntimeError(f"server did not start; log:\n{self.log_path.read_text()}")

    def call(self, method: str, path: str, body=None, headers=None, data: bytes | None = None):
        hdrs = {}
        payload = None
        if method == "POST":
            hdrs["Content-Type"] = "application/json"
            payload = data if data is not None else json.dumps(body if body is not None else {}).encode()
        hdrs.update(headers or {})
        req = urllib.request.Request(self.base + path, data=payload, headers=hdrs, method=method)
        try:
            with DIRECT.open(req, timeout=15) as r:
                return r.status, self._parse(r)
        except urllib.error.HTTPError as e:
            return e.code, self._parse(e)

    @staticmethod
    def _parse(r):
        raw = r.read()
        if "json" in (r.headers.get("Content-Type") or ""):
            return json.loads(raw or b"{}")
        return raw

    def get(self, path, **kw):
        return self.call("GET", path, **kw)

    def post(self, path, body=None, **kw):
        return self.call("POST", path, body, **kw)

    def state(self) -> dict:
        s, st = self.get("/api/state")
        expect(s == 200, f"/api/state returned {s}")
        return st

    def bay(self, bay_id: int) -> dict:
        return next(b for b in self.state()["bays"] if b["id"] == bay_id)

    def sql(self, query: str, args: tuple = ()):
        conn = sqlite3.connect(self.data / "foundry.db", timeout=10)
        try:
            cur = conn.execute(query, args)
            rows = cur.fetchall()
            conn.commit()
            return rows
        finally:
            conn.close()

    def stop(self) -> None:
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(5)
            except subprocess.TimeoutExpired:
                self.proc.kill()
        self.log.close()


# --------------------------------------------------------------------------- the checks

def card(key: str, **kw) -> dict:
    base = {"bay_slug": "schwab-desk", "idempotency_key": key, "title": f"Verify {key}",
            "thesis": "Two plain sentences. Checked by verify.py.", "side": "BUY", "qty": 100,
            "signal_bid": 0.41, "signal_ask": 0.43, "edge_pct": 10.0, "risk_usd": 43.0,
            "fee_drag_usd": 0.70, "ttl_sec": 600}
    base.update(kw)
    return base


def run(f: Foundry, root: Path) -> list[tuple[str, str | None]]:
    ctx: dict = {}
    results: list[tuple[str, str | None]] = []

    def check(title):
        def wrap(fn):
            try:
                fn()
                results.append((title, None))
            except Exception as e:  # noqa: BLE001 - report everything, keep going
                results.append((title, f"{type(e).__name__}: {e}"))
            return fn
        return wrap

    @check("PNG icons are real PNGs (magic bytes, IHDR at 180/192/512) and served as image/png")
    def _1():
        for name, size in (("apple-touch-icon.png", 180), ("icon-192.png", 192), ("icon-512.png", 512)):
            b = (HERE / "public" / "icons" / name).read_bytes()
            expect(b[:8] == b"\x89PNG\r\n\x1a\n", f"{name}: bad signature {b[:8]!r}")
            expect(b[12:16] == b"IHDR" and struct.unpack(">II", b[16:24]) == (size, size),
                   f"{name}: IHDR is not {size}x{size}")
            expect(b[-8:-4] == b"IEND", f"{name}: no IEND chunk")
            req = urllib.request.Request(f.base + f"/icons/{name}")
            with DIRECT.open(req) as r:
                expect(r.status == 200 and r.headers["Content-Type"] == "image/png",
                       f"{name} not served as image/png")

    @check("manifest.json and sw.js return 200 with relative paths only; iOS tags present")
    def _2():
        s, m = f.get("/manifest.json")
        expect(s == 200, f"manifest {s}")
        expect(m["start_url"] == "./" and m["scope"] == "./" and m["display"] == "standalone",
               "manifest start_url/scope/display")
        expect(all(i["src"].startswith("./") for i in m["icons"]), "manifest icon src not relative")
        s, sw = f.get("/sw.js")
        expect(s == 200, f"sw.js {s}")
        text = sw.decode()
        shell = re.findall(r"'([^']*)'", re.search(r"SHELL\s*=\s*\[(.*?)\]", text, re.S).group(1))
        expect(shell and all(p.startswith("./") for p in shell), f"sw.js shell paths: {shell}")
        expect("includes('/api/')) return" in text, "sw.js must pass /api/ straight to the network")
        s, html = f.get("/")
        html = html.decode()
        for needle in ('rel="apple-touch-icon" href="./icons/apple-touch-icon.png"', "viewport-fit=cover",
                       'name="apple-mobile-web-app-capable" content="yes"',
                       'content="black-translucent"', 'name="apple-mobile-web-app-title" content="Foundry"',
                       'href="./manifest.json"'):
            expect(needle in html, f"index.html lacks {needle}")

    @check("GET /api/state: 5 bays, 1-2 SHADOW, 3-5 LOCKED; day counts computed from settled rows")
    def _3():
        st = f.state()
        modes = [b["mode"] for b in st["bays"]]
        expect(modes == ["SHADOW", "SHADOW", "LOCKED", "LOCKED", "LOCKED"], f"modes {modes}")
        days = [b["shadow_days_passed"] for b in st["bays"][:2]]
        expect(days == [4, 2], f"seeded profitable days should compute to [4, 2], got {days}")
        expect(len(st["pending_cards"]) == 2, "two seeded pending cards")
        expect(st["global_halted"] is False, "fresh boot should not be halted")

    @check("ingest creates a card, a retried webhook gets the same card, an over-cap card is 422")
    def _4():
        s, r = f.post("/api/cards/ingest", card("c4"))
        expect(s == 201, f"ingest {s} {r}")
        ctx["c4"] = r["card"]
        s, r = f.post("/api/cards/ingest", card("c4"))
        expect(s == 200 and r.get("duplicate") and r["card"]["id"] == ctx["c4"]["id"],
               "duplicate idempotency_key should return the same card")
        s, r = f.post("/api/cards/ingest", card("c4-big", risk_usd=300.0))
        expect(s == 422, f"over-cap card should be 422, got {s}")
        ev = [e for e in f.state()["recent_events"] if e["event_type"] == "CIRCUIT_BREAKER"]
        expect(ev and ev[0]["severity"] == "WARN", "422 must leave a WARN event behind")

    @check("APPROVE scores at the ask (not mid), charges the cap once, and replays idempotently")
    def _5():
        c = ctx["c4"]
        used0 = f.bay(2)["daily_used_usd"]
        body = {"action": "APPROVE", "idempotency_key": c["idempotency_key"],
                "live_bid": 0.42, "live_ask": 0.44}
        s, r = f.post(f"/api/cards/{c['id']}/decide", body)
        expect(s == 200, f"approve {s} {r}")
        led = r["ledger"]
        expect(led["worst_fill_price"] == 0.44, f"worst fill should be the ask 0.44, got "
               f"{led['worst_fill_price']} (mid would be 0.43)")
        expect(abs(led["raw_system_delta"] - 3.6) < 1e-9 and abs(led["approved_delta"] - 2.6) < 1e-9,
               f"raw 43*10%-0.70=3.60, approved 3.60-100*0.01=2.60; got {led}")
        used1 = f.bay(2)["daily_used_usd"]
        expect(abs(used1 - used0 - 43.0) < 1e-9, f"daily_used should rise by 43, {used0}->{used1}")
        s, r = f.post(f"/api/cards/{c['id']}/decide", body)
        expect(s == 200 and r.get("idempotent_replay"), "replay should be a 200 idempotent replay")
        expect(f.bay(2)["daily_used_usd"] == used1, "replay must not charge the cap again")
        n = f.sql("SELECT COUNT(*) FROM shadow_ledger WHERE card_id=?", (c["id"],))[0][0]
        expect(n == 1, f"one ledger row per card, found {n}")
        ctx["c5_ledger"] = led["id"]
        s, r = f.post("/api/cards/ingest", card("c5-sell", side="SELL", qty=50, signal_bid=0.50,
                                                 signal_ask=0.52, risk_usd=25.0))
        sc = r["card"]
        s, r = f.post(f"/api/cards/{sc['id']}/decide", {"action": "APPROVE",
                      "idempotency_key": sc["idempotency_key"], "live_bid": 0.49, "live_ask": 0.51})
        expect(s == 200 and r["ledger"]["worst_fill_price"] == 0.49,
               f"a SELL scores at the bid 0.49, got {r.get('ledger')}")

    @check("a ttl_sec=1 card turns EXPIRED by itself and is still graded (approved_delta 0.0)")
    def _6():
        s, r = f.post("/api/cards/ingest", card("c6", ttl_sec=1, risk_usd=5.0))
        expect(s == 201, f"ingest {s}")
        cid = r["card"]["id"]
        time.sleep(2.2)
        s, r = f.get(f"/api/cards/{cid}")
        expect(r["card"]["status"] == "EXPIRED", f"status {r['card']['status']}")
        expect(r["ledger"] and r["ledger"]["human_action"] == "EXPIRED"
               and r["ledger"]["approved_delta"] == 0.0, f"ledger {r['ledger']}")

    @check("POST /api/kill: lockfile on disk, bays HALTED, pending cards KILLED, ingest 423")
    def _7():
        s, r = f.post("/api/cards/ingest", card("c7"))
        pending = r["card"]
        s, r = f.post("/api/kill")
        expect(s == 200, f"kill {s}")
        lock = f.data / "FOUNDRY_HALT.lock"
        expect(lock.exists(), "lockfile missing")
        data = json.loads(lock.read_text())
        expect(data.get("reason") == "MANUAL_MASTER_KILL" and isinstance(data.get("halted_at"), int),
               f"lockfile contents {data}")
        st = f.state()
        expect(st["global_halted"] is True, "state not halted")
        expect([b["mode"] for b in st["bays"]] == ["HALTED", "HALTED", "LOCKED", "LOCKED", "LOCKED"],
               f"modes {[b['mode'] for b in st['bays']]}")
        expect(f.get(f"/api/cards/{pending['id']}")[1]["card"]["status"] == "KILLED", "card not KILLED")
        expect(f.post("/api/cards/ingest", card("c7-after"))[0] == 423, "ingest should be 423")
        expect(f.post(f"/api/cards/{pending['id']}/decide",
                      {"action": "APPROVE", "idempotency_key": pending["idempotency_key"]})[0] == 423,
               "decide should be 423")
        expect(f.post("/api/bays/2/toggle")[0] == 423, "toggle should be 423")

    @check("POST /api/rearm: 403 on PIN 0000, 200 on 2027, lockfile deleted, bays back in SHADOW")
    def _8():
        expect(f.post("/api/rearm", {"pin": "0000"})[0] == 403, "wrong PIN should be 403")
        s, r = f.post("/api/rearm", {"pin": "2027"})
        expect(s == 200, f"rearm {s} {r}")
        expect(not (f.data / "FOUNDRY_HALT.lock").exists(), "lockfile still there")
        expect([b["mode"] for b in f.state()["bays"]][:2] == ["SHADOW", "SHADOW"], "bays not restored")

    @check("[fix] trade governor: restricted ticker blocked (order or market), clean order passes, "
           "missing governor fails closed")
    def _9():
        s, r = f.post("/api/cards/ingest", card("c9-acme", order={
            "symbol": "ACME", "side": "buy", "qty": 1, "limit_price": 50}))
        expect(s == 409 and any(x["rule"] == "restricted-list" for x in r["governor"]["findings"]),
               f"ACME order should hit restricted-list, got {s} {r}")
        s, r = f.post("/api/cards/ingest", card("c9-mkt", related_symbols=["acme"]))
        expect(s == 409, f"a Kalshi market on a restricted company should be blocked, got {s}")
        s, r = f.post("/api/cards/ingest", card("c9-vti", risk_usd=30.0, order={
            "symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}))
        expect(s == 201 and r["card"]["governor"]["decision"] == "APPROVE", f"VTI {s} {r}")
        empty = root / "no-governor"
        empty.mkdir(exist_ok=True)
        g = Foundry(root, "nogov", {"FOUNDRY_GOVERNOR_DIR": str(empty)})
        try:
            s, r = g.post("/api/cards/ingest", card("c9-x", order={
                "symbol": "VTI", "side": "buy", "qty": 1, "limit_price": 300}))
            expect(s == 503, f"no governor should fail closed with 503, got {s}")
        finally:
            g.stop()

    @check("[fix] Bay 1 is post-session only: no session_ended_at or a future one is refused")
    def _10():
        dojo = card("c10", bay_slug="wsop-dojo", unit_label="BB", risk_usd=18.0, fee_drag_usd=0.0,
                    signal_bid=None, signal_ask=None, qty=None)
        s, r = f.post("/api/cards/ingest", dojo)
        expect(s == 409 and "465.075" in r["error"], f"live-play card should be refused, got {s} {r}")
        s, _ = f.post("/api/cards/ingest", {**dojo, "idempotency_key": "c10b",
                                            "session_ended_at": int(time.time()) + 600})
        expect(s == 409, f"a session that ends in the future is still live, got {s}")
        s, _ = f.post("/api/cards/ingest", {**dojo, "idempotency_key": "c10c",
                                            "session_ended_at": int(time.time()) - 600})
        expect(s == 201, f"a finished session should be accepted, got {s}")

    @check("[fix] the daily cap is re-checked at approval: two cards that each fit cannot both pass")
    def _11():
        b = f.bay(2)
        each = round((b["daily_cap_usd"] - b["daily_used_usd"]) * 0.6, 2)
        a = f.post("/api/cards/ingest", card("c11a", risk_usd=each))[1]["card"]
        c = f.post("/api/cards/ingest", card("c11b", risk_usd=each))[1]["card"]
        s, _ = f.post(f"/api/cards/{a['id']}/decide", {"action": "APPROVE",
                                                        "idempotency_key": a["idempotency_key"]})
        expect(s == 200, f"first approval {s}")
        s, r = f.post(f"/api/cards/{c['id']}/decide", {"action": "APPROVE",
                                                        "idempotency_key": c["idempotency_key"]})
        expect(s == 422, f"second approval should trip the breaker (422), got {s} {r}")

    @check("[fix] CSRF and DNS-rebinding guards; no path traversal out of public/")
    def _12():
        s, _ = f.post("/api/kill", data=b"{}", headers={"Content-Type": "text/plain"})
        expect(s == 415, f"text/plain kill should be 415, got {s}")
        s, _ = f.post("/api/kill", headers={"Origin": "https://evil.example"})
        expect(s == 403, f"cross-origin kill should be 403, got {s}")
        s, _ = f.post("/api/kill", headers={"Sec-Fetch-Site": "cross-site"})
        expect(s == 403, f"Sec-Fetch-Site cross-site should be 403, got {s}")
        expect(f.state()["global_halted"] is False, "a refused cross-site kill must not halt")
        s, _ = f.post("/api/cards/999999/quote", {"bid": 0.1, "ask": 0.2},
                      headers={"Origin": f.base, "Sec-Fetch-Site": "same-origin"})
        expect(s == 404, f"same-origin request should pass the guard (404 for no card), got {s}")
        expect(f.get("/api/state", headers={"Host": "evil.example"})[0] == 403, "evil Host allowed")
        expect(f.get("/api/state", headers={"Host": "mac-mini.tail1234.ts.net"})[0] == 200,
               "*.ts.net Host refused")
        for path in ("/../server.py", "/%2e%2e/db.py", "/icons/../../verify.py"):
            conn = http.client.HTTPConnection("127.0.0.1", f.port, timeout=5)
            conn.request("GET", path)
            resp = conn.getresponse()
            body = resp.read()
            conn.close()
            expect(resp.status == 404 and b"import" not in body, f"{path} leaked ({resp.status})")

    @check("[fix] bay breaker kills that bay's cards; a locked bay stays locked until Bay 1 hits 30")
    def _13():
        p = f.post("/api/cards/ingest", card("c13", risk_usd=1.0))[1]["card"]
        s, r = f.post("/api/bays/2/toggle")
        expect(s == 200 and r["mode"] == "HALTED", f"pause {s} {r}")
        expect(f.get(f"/api/cards/{p['id']}")[1]["card"]["status"] == "KILLED", "paused bay's card")
        expect(f.post("/api/cards/ingest", card("c13b"))[0] == 409, "paused bay should refuse cards")
        s, r = f.post("/api/bays/2/toggle")
        expect(s == 200 and r["mode"] == "SHADOW", "resume")
        s, r = f.post("/api/bays/3/toggle")
        expect(s == 409 and "4/30" in r["error"], f"locked bay should cite Bay 1 at 4/30: {s} {r}")

    @check("[fix] kill switch stops a real worker AND the solver it spawned; refuses to register "
           "the server's own PID")
    def _14():
        expect(f.post("/api/bays/2/heartbeat", {"worker_pid": f.proc.pid})[0] == 400,
               "registering the server's own PID must be refused")
        expect(f.post("/api/bays/2/heartbeat", {"worker_pid": 1})[0] == 400, "PID 1 must be refused")
        env = dict(os.environ, FOUNDRY_DATA_DIR=str(f.data))
        w = subprocess.Popen([sys.executable, str(HERE / "worker_example.py"), "--api", f.base,
                              "--bay", "schwab-desk", "--interval", "0.3", "--spawn-solver"],
                             env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        lines: queue.Queue = queue.Queue()
        threading.Thread(target=lambda: [lines.put(x) for x in w.stdout], daemon=True).start()
        solver, beat, deadline = None, False, time.time() + 10
        while time.time() < deadline and not (solver and beat):
            try:
                line = lines.get(timeout=0.5)
            except queue.Empty:
                continue
            if line.startswith("SOLVER_PID"):
                solver = int(line.split()[1])
            if line.startswith("HEARTBEAT"):
                beat = True
        try:
            expect(solver and beat, "worker never heartbeat")
            expect(f.bay(2)["worker_pid"] == w.pid, "worker PID not registered")
            s, r = f.post("/api/kill")
            res = [x["result"] for x in r["workers"] if x["pid"] == w.pid]
            expect(res and "process group" in res[0], f"kill result {r.get('workers')}")
            w.wait(timeout=5)
            time.sleep(0.3)
            expect(not alive(solver), f"solver PID {solver} outlived the kill")
            expect(f.bay(2)["worker_pid"] is None, "worker PID should be cleared")
        finally:
            if w.poll() is None:
                w.kill()
            if solver and alive(solver):
                os.kill(solver, 9)
            f.post("/api/rearm", {"pin": "2027"})

    @check("[fix] `touch data/FOUNDRY_HALT.lock` from a terminal is a full kill within a second")
    def _15():
        p = f.post("/api/cards/ingest", card("c15", risk_usd=1.0))[1]["card"]
        (f.data / "FOUNDRY_HALT.lock").write_text("")
        deadline, st = time.time() + 4, None
        while time.time() < deadline:
            st = f.state()
            if st["global_halted"] and st["bays"][1]["mode"] == "HALTED":
                break
            time.sleep(0.2)
        expect(st["bays"][1]["mode"] == "HALTED", "bays not halted by a bare lockfile")
        expect(f.get(f"/api/cards/{p['id']}")[1]["card"]["status"] == "KILLED", "card not killed")
        expect(f.post("/api/cards/ingest", card("c15b"))[0] == 423, "ingest should be 423")
        expect(f.post("/api/rearm", {"pin": "2027"})[0] == 200, "rearm after manual lockfile")

    @check("[fix] a profitable day is earned by a settled outcome, once: Bay 2 goes 2 -> 3")
    def _16():
        before = f.bay(2)["shadow_days_passed"]
        s, _ = f.post(f"/api/ledger/{ctx['c5_ledger']}/settle", {"outcome_net": 10.0})
        expect(s == 200, f"settle {s}")
        after = f.bay(2)["shadow_days_passed"]
        expect((before, after) == (2, 3), f"profitable days {before} -> {after}, expected 2 -> 3")
        expect(f.post(f"/api/ledger/{ctx['c5_ledger']}/settle", {"outcome_net": 99.0})[0] == 409,
               "a second settlement must be refused")

    @check("[fix] the daily cap resets at local midnight (derived from today's approvals)")
    def _17():
        expect(f.bay(2)["daily_used_usd"] > 0, "expected dollars used today")
        f.sql("UPDATE approval_cards SET decided_at = decided_at - 86400 "
              "WHERE bay_id=2 AND status='APPROVED'")
        expect(f.bay(2)["daily_used_usd"] == 0, "yesterday's approvals still count against today")

    @check("[fix] Clean Slate removes sample data only; real rows and the audit trail survive")
    def _18():
        events0 = f.state()["audit"]["events"]
        s, r = f.post("/api/admin/clean-slate")
        expect(s == 200 and r["cards_deleted"] >= 12, f"clean slate {s} {r}")
        expect(f.sql("SELECT COUNT(*) FROM approval_cards WHERE is_sample=1")[0][0] == 0, "samples left")
        expect(f.sql("SELECT COUNT(*) FROM approval_cards WHERE is_sample=0")[0][0] > 5, "real cards lost")
        expect(f.state()["audit"]["events"] > events0, "audit events were deleted")
        expect([b["shadow_days_passed"] for b in f.state()["bays"][:2]] == [0, 1],
               "after clean slate: Bay 1 has no real days, Bay 2 keeps its one settled day")
        try:
            f.sql("DELETE FROM shadow_ledger")
            raise CheckFailed("deleting real ledger rows should be blocked by the database")
        except sqlite3.IntegrityError as e:
            expect("sample" in str(e), str(e))

    @check("[fix] the audit trail really is tamper-evident: an edited event breaks the hash chain")
    def _19():
        s, r = f.get("/api/audit/verify")
        expect(s == 200 and r["ok"], f"chain should verify, got {r}")
        try:
            f.sql("UPDATE system_events SET message='nothing happened' WHERE id=2")
            raise CheckFailed("events table should refuse updates")
        except sqlite3.IntegrityError:
            pass
        f.sql("DROP TRIGGER events_no_update")  # someone with shell access, going around the app
        f.sql("UPDATE system_events SET message='nothing happened' WHERE id=2")
        s, r = f.get("/api/audit/verify")
        expect(r["ok"] is False and r["broken_at"] == 2, f"tampering not detected: {r}")

    @check("[fix] PIN guessing locks out: 5 wrong PINs, then even the right one gets 429")
    def _20():
        f.post("/api/kill")
        codes = [f.post("/api/rearm", {"pin": p})[0] for p in ("1111", "2222", "3333", "4444", "5555")]
        expect(codes == [403] * 5, f"wrong PINs {codes}")
        expect(f.post("/api/rearm", {"pin": "2027"})[0] == 429, "lockout should hold for the right PIN")

    return results


def main() -> int:
    root = Path(tempfile.mkdtemp(prefix="foundry-verify-"))
    f = None
    try:
        f = Foundry(root, "main")
        print(f"Private Foundry verification · server {f.base} · data {f.data}\n")
        results = run(f, root)
    finally:
        if f:
            f.stop()
    failed = 0
    for n, (title, err) in enumerate(results, 1):
        print(f" {'PASS' if err is None else 'FAIL'}  {n:>2}  {title}")
        if err:
            failed += 1
            print(f"          {err}")
    print(f"\n{len(results) - failed}/{len(results)} checks passed.")
    if failed:
        print("\nServer log (tail):\n" + "\n".join(
            (root / "main.log").read_text().splitlines()[-25:]))
    shutil.rmtree(root, ignore_errors=True)
    if failed:
        return 1
    print("\nStart it for real:\n  cd private-foundry && python3 server.py\n"
          "  tailscale serve --bg 8420     # then open the https://…ts.net link in Safari")
    return 0


if __name__ == "__main__":
    sys.exit(main())
