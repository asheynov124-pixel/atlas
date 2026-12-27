import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

/**
 * Runtime configuration. Everything is overridable with environment variables so the
 * same build runs on a laptop, a Mac mini under launchd, or in a container.
 */
const home = os.homedir();

export const config = {
  // ATLAS_PORT wins; PORT is what most cloud hosts (Ample, Render, Fly…) assign.
  port: Number(process.env.ATLAS_PORT ?? process.env.PORT ?? 7777),
  host: process.env.ATLAS_HOST ?? '0.0.0.0',
  /** Where projects, the database, installed skills and the encryption key live. */
  dataDir: path.resolve(process.env.ATLAS_DATA_DIR ?? path.join(home, '.atlas-studio')),
  /** `off` disables the passcode gate (only sensible on a machine nobody else can reach). */
  auth: (process.env.ATLAS_AUTH ?? 'on') as 'on' | 'off',
  /** Optional passcode set from the environment instead of the first-run screen. */
  passcode: process.env.ATLAS_PASSCODE,
  /** Public URL (e.g. your Cloudflare Tunnel hostname). Used in links the platform hands out. */
  publicUrl: process.env.ATLAS_PUBLIC_URL ?? '',
  /** Expose the deterministic mock model (used by tests and the offline demo). */
  devMock: process.env.ATLAS_DEV_MOCK === '1',
  webDist: path.resolve(process.cwd(), 'dist/web'),
};

export const paths = {
  db: path.join(config.dataDir, 'atlas.db'),
  key: path.join(config.dataDir, 'master.key'),
  workspaces: path.join(config.dataDir, 'workspaces'),
  skills: path.join(config.dataDir, 'skills'),
  scratch: path.join(config.dataDir, 'scratch'),
  exports: path.join(config.dataDir, 'exports'),
  tests: path.join(config.dataDir, 'tests'),
};

export function ensureDirs() {
  for (const p of [config.dataDir, paths.workspaces, paths.skills, paths.scratch, paths.exports]) {
    fs.mkdirSync(p, { recursive: true });
  }
}
