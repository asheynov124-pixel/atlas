import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BlobPreconditionFailedError, BlobServiceRateLimited, BlobStoreSuspendedError, del, get, list, put } from "@vercel/blob";

// Where synced data is kept: a private Vercel Blob store, or a folder when WAYFOLD_SYNC_DIR is set
// (for trying it on your own computer). It arrives locked and is never opened here.

export class Moved extends Error {
  constructor() {
    super("Someone else saved first.");
  }
}
export class Full extends Error {} // the storage plan's free limit is used up
export class Busy extends Error {}

export type Found = { body: ReadableStream<Uint8Array> | Uint8Array<ArrayBuffer>; tag: string };
type Cupboard = {
  read(path: string, fresh: boolean, have?: string): Promise<Found | "same" | null>;
  /** `was`: only when it still has this tag. null: only when there is nothing yet. undefined: always. */
  write(path: string, data: Buffer, was: string | null | undefined): Promise<string>;
  remove(paths: string[]): Promise<void>;
  clear(folder: string): Promise<void>;
};

const token = process.env.BLOB_READ_WRITE_TOKEN;

function explain(e: unknown): never {
  if (e instanceof BlobPreconditionFailedError || /already exists/i.test((e as Error)?.message ?? "")) throw new Moved();
  if (e instanceof BlobStoreSuspendedError) throw new Full();
  if (e instanceof BlobServiceRateLimited) throw new Busy();
  throw e;
}

// Vercel compresses what it sends, and then marks the tag as weak (W/"…"). A save checked against a weak tag is always
// turned away, so ask for the plain file, and take the mark off if it's there anyway.
const PLAIN = { "Accept-Encoding": "identity" };
const strong = (tag: string) => tag.replace(/^W\//, "");

const blob: Cupboard = {
  async read(path, fresh, have) {
    const r = await get(path, { access: "private", token, useCache: !fresh, ifNoneMatch: have, headers: PLAIN }).catch(explain);
    if (!r) return null;
    if (r.statusCode === 304) return "same";
    return { body: r.stream as ReadableStream<Uint8Array>, tag: strong(r.blob.etag) };
  },
  async write(path, data, was) {
    const r = await put(path, data, {
      access: "private",
      token,
      contentType: "application/octet-stream",
      cacheControlMaxAge: 60,
      ...(was === null ? {} : was === undefined ? { allowOverwrite: true } : { allowOverwrite: true, ifMatch: strong(was) }),
    }).catch(explain);
    return strong(r.etag);
  },
  async remove(paths) {
    if (paths.length) await del(paths, { token }).catch(explain);
  },
  async clear(folder) {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: folder, limit: 1000, cursor, token }).catch(explain);
      await blob.remove(page.blobs.map((b) => b.pathname));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  },
};

let line: Promise<unknown> = Promise.resolve(); // one write at a time, so checking and saving can't be split

function folder(root: string): Cupboard {
  const tagOf = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const look = (path: string) => readFile(join(root, path)).catch(() => null);
  return {
    async read(path, _fresh, have) {
      const b = await look(path);
      if (!b) return null;
      return tagOf(b) === have ? "same" : { body: new Uint8Array(b), tag: tagOf(b) };
    },
    write(path, data, was) {
      const work = async () => {
        const b = await look(path);
        if (was !== undefined && (b ? tagOf(b) : null) !== was) throw new Moved();
        const file = join(root, path);
        await mkdir(dirname(file), { recursive: true });
        await writeFile(`${file}.new`, data);
        await rename(`${file}.new`, file);
        return tagOf(data);
      };
      const mine = line.then(work);
      line = mine.catch(() => {});
      return mine;
    },
    async remove(paths) {
      await Promise.all(paths.map((p) => rm(join(root, p), { force: true })));
    },
    async clear(path) {
      await rm(join(root, path), { recursive: true, force: true });
    },
  };
}

/** Null when this server has nowhere to keep synced data. */
export const cupboard = (): Cupboard | null => (process.env.WAYFOLD_SYNC_DIR ? folder(process.env.WAYFOLD_SYNC_DIR) : token ? blob : null);
