// SharePoint / OneDrive connection through Microsoft Graph. It copies a matter folder down to this computer so
// the rest of the suite can index it, and can upload work product back. Files move only between the firm's own
// Microsoft 365 tenant and this machine. It needs a Graph access token with Files.Read (or Files.ReadWrite to
// upload); getting that token is the firm's sign-in, which this module does not handle.
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

export interface GraphOptions { token: string; fetchFn?: typeof fetch; base?: string }
export interface RemoteFile { name: string; size: number; modified: string; downloadUrl?: string; id: string; folder: boolean }

/** A drive location: "me/drive/root:/Matters/Rivera" for OneDrive, or "sites/{site-id}/drive/root:/Matters/Rivera" for a SharePoint library. */
const children = (location: string) => (location.includes(":/") ? `${location}:/children` : `${location}/children`);
const safe = (name: string) => basename(name).replace(/[\\/:*?"<>|]/g, "_");

export function graph(opts: GraphOptions) {
  const f = opts.fetchFn ?? fetch, base = opts.base ?? "https://graph.microsoft.com/v1.0";
  const headers = { Authorization: `Bearer ${opts.token}` };
  const get = async (url: string) => { const r = await f(url, { headers }); if (!r.ok) throw new Error(`Microsoft Graph ${r.status} for ${url.split("?")[0].replace(base, "")}`); return r.json() as Promise<any>; };
  return {
    /** List a folder, following Graph's paging. */
    async list(location: string): Promise<RemoteFile[]> {
      const out: RemoteFile[] = [];
      let url: string | undefined = `${base}/${children(location)}?$select=id,name,size,lastModifiedDateTime,file,folder,@microsoft.graph.downloadUrl&$top=200`;
      while (url) {
        const page = await get(url);
        for (const it of page.value as any[]) out.push({ id: it.id, name: it.name, size: it.size ?? 0, modified: it.lastModifiedDateTime, downloadUrl: it["@microsoft.graph.downloadUrl"], folder: !!it.folder });
        url = page["@odata.nextLink"];
      }
      return out;
    },
    /** Copy a matter folder's files into `dir`, skipping files already present with the same size and a local copy at least as new. */
    async pull(location: string, dir: string): Promise<{ downloaded: string[]; skipped: string[] }> {
      await mkdir(dir, { recursive: true });
      const downloaded: string[] = [], skipped: string[] = [];
      for (const file of (await this.list(location)).filter((x) => !x.folder)) {
        const local = join(dir, safe(file.name));
        const have = await stat(local).catch(() => undefined);
        if (have && have.size === file.size && have.mtime >= new Date(file.modified)) { skipped.push(file.name); continue; }
        if (!file.downloadUrl) { skipped.push(file.name); continue; }
        // The download URL is pre-authenticated and short-lived; the bearer token is deliberately not sent to it.
        const r = await f(file.downloadUrl);
        if (!r.ok) throw new Error(`Download of ${file.name} failed (${r.status})`);
        await writeFile(local, new Uint8Array(await r.arrayBuffer()));
        downloaded.push(file.name);
      }
      return { downloaded, skipped };
    },
    /** Upload one file (up to 250 MB by simple upload) into the folder, replacing a file of the same name. */
    async push(location: string, file: string): Promise<string> {
      const sep = location.includes(":/") ? "/" : ":/";
      const r = await f(`${base}/${location}${sep}${encodeURIComponent(safe(file))}:/content`, { method: "PUT", headers: { ...headers, "content-type": "application/octet-stream" }, body: new Uint8Array(await readFile(file)) });
      if (!r.ok) throw new Error(`Upload of ${basename(file)} failed (${r.status})`);
      return ((await r.json()) as any).webUrl ?? "";
    },
  };
}
