// Registers the panel with Word on a Mac by placing a file in Word's own folder. macOS asks the person first, and may
// say no. That is an answer, not a failure of the app: everything outside Word still works without the panel.
import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

/** "blocked": macOS has not allowed this app into Word's folder. "failed": something else went wrong, with the reason. */
export type PanelResult = { state: "registered" | "no-word" | "blocked" } | { state: "failed"; why: string };

export async function registerPanel(home: string, manifest: string, fs = { existsSync, mkdir, copyFile }): Promise<PanelResult> {
  const docs = join(home, "Library/Containers/com.microsoft.Word/Data/Documents");
  if (!fs.existsSync(docs)) return { state: "no-word" };
  try {
    await fs.mkdir(join(docs, "wef"), { recursive: true });
    await fs.copyFile(manifest, join(docs, "wef", "litigation-suite.xml"));
    return { state: "registered" };
  } catch (e) {
    const err = e as NodeJS.ErrnoException;
    return err.code === "EPERM" || err.code === "EACCES" ? { state: "blocked" } : { state: "failed", why: err.message };
  }
}
