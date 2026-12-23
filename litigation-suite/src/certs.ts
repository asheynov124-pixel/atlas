// Word will only load a panel over HTTPS from an address it trusts. This makes a private certificate authority and
// a certificate for this computer's own address (localhost), and asks macOS to trust that authority for this user.
// The authority's key never leaves the folder it is made in and is used for nothing else.
import { execFile } from "node:child_process";
import { X509Certificate } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export interface LocalCerts { cert: string; key: string; caPath: string; created: boolean }
const DAY = 864e5;

/** Returns the certificate for https://localhost, creating it (valid about two years) when missing or within 30 days of expiry. */
export async function ensureCerts(dir: string, now = Date.now()): Promise<LocalCerts> {
  const caPath = join(dir, "ca.crt"), certPath = join(dir, "localhost.crt"), keyPath = join(dir, "localhost.key");
  const have = await Promise.all([readFile(certPath, "utf8"), readFile(keyPath, "utf8")]).catch(() => undefined);
  if (have && new Date(new X509Certificate(have[0]).validTo).getTime() - now > 30 * DAY) return { cert: have[0], key: have[1], caPath, created: false };
  const { createCA, createCert } = await import("mkcert");
  const ca = await createCA({ organization: "Litigation Suite (this computer only)", countryCode: "US", state: "NJ", locality: "Local", validity: 800 });
  const leaf = await createCert({ domains: ["localhost", "127.0.0.1"], validity: 800, ca });
  await mkdir(dir, { recursive: true });
  await Promise.all([writeFile(caPath, ca.cert), writeFile(certPath, leaf.cert), writeFile(keyPath, leaf.key, { mode: 0o600 })]);
  return { cert: leaf.cert, key: leaf.key, caPath, created: true };
}

/** Asks macOS to trust the authority for this user only. macOS shows its own password prompt. Returns false elsewhere. */
export async function trustOnMac(caPath: string): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  await promisify(execFile)("/usr/bin/security", ["add-trusted-cert", "-r", "trustRoot", "-k", join(homedir(), "Library/Keychains/login.keychain-db"), caPath]);
  return true;
}

// `tsx src/certs.ts <dir>`: used by the launcher script. Prints the folder.
if (!process.versions.electron && process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? join(homedir(), ".litigation-suite", "certs");
  const c = await ensureCerts(dir);
  if (c.created) await trustOnMac(c.caPath);
  console.log(dir);
}
