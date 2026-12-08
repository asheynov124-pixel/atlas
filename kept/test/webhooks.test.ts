import { describe, expect, it, beforeEach } from "vitest";
import { receiveCourtListener, receiveExa, type NewDelivery, type ReceiveDeps, type KnownSource } from "@/lib/webhooks/receive";
import { signExaPayload, verifyExaSignature, clientIp, isAllowedIp } from "@/lib/webhooks/verify";
import { encryptSecret, decryptSecret } from "@/lib/crypto";
import completedRun from "./fixtures/exa-run-completed.json";
import clSearchAlert from "./fixtures/cl-search-alert.json";

const KEY = Buffer.alloc(32, 7).toString("base64");
const MONITOR_SECRET = "whsec_fictional_test_secret";
const CL_PATH_SECRET = "a".repeat(32);
const CL_IPS = ["34.210.230.218", "54.189.59.91"];

/** In-memory fake of the database the webhook routes use. */
function fakeDeps(known: { exa?: Record<string, KnownSource>; cl?: Record<string, KnownSource> } = {}) {
  const stored: NewDelivery[] = [];
  const problems: string[] = [];
  const deps: ReceiveDeps = {
    findExaMonitor: async (id) => known.exa?.[id] ?? null,
    findClAlert: async (id) => known.cl?.[id] ?? null,
    ownerUserId: async () => "owner-1",
    decrypt: (enc) => decryptSecret(enc, KEY),
    insertDelivery: async (d) => {
      if (stored.some((s) => s.idempotency_key === d.idempotency_key)) return null;
      stored.push(d);
      return `delivery-${stored.length}`;
    },
    logProblem: async (_route, message) => {
      problems.push(message);
    },
    now: () => performance.now(),
  };
  return { deps, stored, problems };
}

const activeThread: KnownSource = { userId: "owner-1", threadId: "thread-1", status: "active", secretEnc: encryptSecret(MONITOR_SECRET, KEY) };

function exaHeaders(body: string, secret = MONITOR_SECRET) {
  return new Headers({ "content-type": "application/json", "exa-signature": signExaPayload(body, secret) });
}

describe("Exa signature", () => {
  it("accepts a correctly signed body and rejects a tampered one", () => {
    const body = JSON.stringify(completedRun);
    const header = signExaPayload(body, MONITOR_SECRET, 1_765_000_000);
    expect(verifyExaSignature(body, header, MONITOR_SECRET)).toBe(true);
    expect(verifyExaSignature(body.replace("Appellate", "Appelate"), header, MONITOR_SECRET)).toBe(false);
    expect(verifyExaSignature(body, header, "wrong-secret")).toBe(false);
    expect(verifyExaSignature(body, null, MONITOR_SECRET)).toBe(false);
    expect(verifyExaSignature(body, "t=1,v1=zz", MONITOR_SECRET)).toBe(false);
  });
});

describe("Exa webhook route logic", () => {
  let f: ReturnType<typeof fakeDeps>;
  beforeEach(() => {
    f = fakeDeps({ exa: { [completedRun.data.monitorId]: activeThread } });
  });

  it("stores a verified delivery, keyed by run id, and schedules processing", async () => {
    const body = JSON.stringify(completedRun);
    const r = await receiveExa(body, exaHeaders(body), f.deps);
    expect(r.status).toBe(200);
    expect(r.followUp).toEqual({ kind: "process", deliveryId: "delivery-1" });
    expect(f.stored[0].idempotency_key).toBe(`exa:${completedRun.data.id}`);
    expect(f.stored[0].thread_id).toBe("thread-1");
    expect(f.stored[0].signature_ok).toBe(true);
  });

  it("rejects a delivery whose signature fails, storing nothing", async () => {
    const body = JSON.stringify(completedRun);
    const r = await receiveExa(body, exaHeaders(body, "attacker-secret"), f.deps);
    expect(r.status).toBe(401);
    expect(f.stored).toHaveLength(0);
    expect(f.problems[0]).toMatch(/Signature check failed/);
  });

  it("treats a second delivery of the same run as a duplicate", async () => {
    const body = JSON.stringify(completedRun);
    await receiveExa(body, exaHeaders(body), f.deps);
    const again = await receiveExa(body, exaHeaders(body), f.deps);
    expect(again.status).toBe(200);
    expect(again.body).toEqual({ duplicate: true });
    expect(again.followUp).toBeUndefined();
    expect(f.stored).toHaveLength(1);
  });

  it("drops deliveries for unknown monitors and asks for the monitor to be deleted", async () => {
    const empty = fakeDeps();
    const body = JSON.stringify(completedRun);
    const r = await receiveExa(body, exaHeaders(body), empty.deps);
    expect(r.status).toBe(200);
    expect(r.followUp).toEqual({ kind: "delete_exa_monitor", monitorId: completedRun.data.monitorId, reason: "unknown monitor" });
    expect(empty.stored).toHaveLength(0);
  });

  it("drops deliveries for Threads that are no longer active", async () => {
    const muted = fakeDeps({ exa: { [completedRun.data.monitorId]: { ...activeThread, status: "muted" } } });
    const body = JSON.stringify(completedRun);
    const r = await receiveExa(body, exaHeaders(body), muted.deps);
    expect(r.followUp?.kind).toBe("delete_exa_monitor");
    expect(muted.stored).toHaveLength(0);
  });

  it("ignores lifecycle events other than completed runs", async () => {
    const body = JSON.stringify({ ...completedRun, type: "monitor.created" });
    const r = await receiveExa(body, exaHeaders(body), f.deps);
    expect(r.status).toBe(200);
    expect(f.stored).toHaveLength(0);
  });
});

describe("CourtListener webhook route logic", () => {
  const body = JSON.stringify(clSearchAlert);
  const headers = (ip: string, key = "6c0b4e2a-1f0e-4a39-9a3e-0d8b6f7c2e11") =>
    new Headers({ "content-type": "application/json", "x-real-ip": ip, "idempotency-key": key });

  it("accepts an event from CourtListener's IP on the secret path", async () => {
    const f = fakeDeps({ cl: { "48151": { userId: "owner-1", threadId: "thread-9", status: "active" } } });
    const r = await receiveCourtListener(CL_PATH_SECRET, CL_PATH_SECRET, CL_IPS, body, headers("34.210.230.218"), f.deps);
    expect(r.status).toBe(200);
    expect(f.stored[0].idempotency_key).toBe("cl:6c0b4e2a-1f0e-4a39-9a3e-0d8b6f7c2e11");
    expect(f.stored[0].thread_id).toBe("thread-9");
  });

  it("rejects an event from any other IP", async () => {
    const f = fakeDeps();
    const r = await receiveCourtListener(CL_PATH_SECRET, CL_PATH_SECRET, CL_IPS, body, headers("203.0.113.9"), f.deps);
    expect(r.status).toBe(403);
    expect(f.stored).toHaveLength(0);
  });

  it("answers 404 on the wrong secret path, even from CourtListener's IP", async () => {
    const f = fakeDeps();
    const r = await receiveCourtListener("b".repeat(32), CL_PATH_SECRET, CL_IPS, body, headers("54.189.59.91"), f.deps);
    expect(r.status).toBe(404);
    expect(f.stored).toHaveLength(0);
  });

  it("uses the Idempotency-Key header so a retried event is stored once", async () => {
    const f = fakeDeps();
    await receiveCourtListener(CL_PATH_SECRET, CL_PATH_SECRET, CL_IPS, body, headers("54.189.59.91"), f.deps);
    const again = await receiveCourtListener(CL_PATH_SECRET, CL_PATH_SECRET, CL_IPS, body, headers("54.189.59.91"), f.deps);
    expect(again.body).toEqual({ duplicate: true });
    expect(f.stored).toHaveLength(1);
  });

  it("stores test events for unknown alerts without a Thread (dropped later, no AI call)", async () => {
    const f = fakeDeps();
    const r = await receiveCourtListener(CL_PATH_SECRET, CL_PATH_SECRET, CL_IPS, body, headers("34.210.230.218"), f.deps);
    expect(r.status).toBe(200);
    expect(f.stored[0].thread_id).toBeNull();
    expect(f.stored[0].user_id).toBe("owner-1");
  });

  it("answers well inside CourtListener's one-second limit", async () => {
    const f = fakeDeps();
    const t0 = performance.now();
    await receiveCourtListener(CL_PATH_SECRET, CL_PATH_SECRET, CL_IPS, body, headers("34.210.230.218"), f.deps);
    expect(performance.now() - t0).toBeLessThan(300);
  });
});

describe("IP helpers", () => {
  it("prefers x-real-ip, falls back to the first x-forwarded-for entry", () => {
    expect(clientIp(new Headers({ "x-real-ip": "34.210.230.218", "x-forwarded-for": "1.1.1.1" }))).toBe("34.210.230.218");
    expect(clientIp(new Headers({ "x-forwarded-for": "54.189.59.91, 10.0.0.1" }))).toBe("54.189.59.91");
    expect(clientIp(new Headers())).toBeNull();
    expect(isAllowedIp("::ffff:54.189.59.91", CL_IPS)).toBe(true);
    expect(isAllowedIp(null, CL_IPS)).toBe(false);
  });
});
