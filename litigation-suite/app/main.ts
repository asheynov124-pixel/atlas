// The desktop app. It is the same local service the command line starts, wrapped in a window: it creates the
// certificate Word insists on, registers the Word panel, keeps the API keys in the system keychain, and shows the
// PDF workspace. Nothing here listens on anything but this computer's own address.
import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell } from "electron";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import https from "node:https";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 3443, ORIGIN = `https://localhost:${PORT}`;
const HERE = dirname(fileURLToPath(import.meta.url));           // app/build
const ROOT = join(HERE, "..", "..");                              // the packaged litigation-suite folder
const settingsFile = () => join(app.getPath("userData"), "settings.json");
const practiceMatter = () => join(app.getPath("userData"), "Practice matter - Rivera v. Eastfield");

interface Settings { certTrusted?: boolean; matter?: string; claudeKey?: string; courtListener?: string; wordRegistered?: boolean }
let settings: Settings = {};
let server: https.Server | undefined, win: BrowserWindow | undefined, certPem = "";

// Keys are encrypted with the operating system's keychain before they touch the disk.
const seal = (v: string) => safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(v).toString("base64") : undefined;
const open = (v?: string) => { try { return v && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(v, "base64")) : ""; } catch { return ""; } };
const save = () => writeFile(settingsFile(), JSON.stringify(settings, null, 2));

async function startService(): Promise<string> {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server?.closeAllConnections?.();
  process.env.LS_ADDIN_DIR = join(ROOT, "addin");
  const [{ createHandler }, { providerFromEnv }, { liveSource }, { ensureCerts, trustOnMac }] = await Promise.all([import("../src/server.ts"), import("../src/model.ts"), import("../src/citator.ts"), import("../src/certs.ts")]);
  const tls = await ensureCerts(join(app.getPath("userData"), "certs"));
  if ((tls.created || !settings.certTrusted) && !process.env.LS_APP_SMOKE) {
    // macOS asks for the login password here; Word will not load the panel until the certificate is trusted.
    settings.certTrusted = await trustOnMac(tls.caPath).catch(() => false);
  }
  certPem = tls.cert;
  const key = open(settings.claudeKey), token = open(settings.courtListener);
  const model = key ? await providerFromEnv({ LS_MODEL_PROVIDER: "anthropic", ANTHROPIC_API_KEY: key }) : undefined;
  const source = token ? liveSource(token) : undefined;
  const handler = createHandler(settings.matter!, { model, source });
  server = https.createServer({ cert: tls.cert, key: tls.key }, handler);
  await new Promise<void>((resolve, reject) => { server!.once("error", reject); server!.listen(PORT, "127.0.0.1", resolve); });
  return `AI: ${model ? "on (personal key, testing only)" : "off"}. Citator: ${source ? "on" : "off"}.`;
}

/** Word on a Mac loads a panel from a file in its own container folder. */
async function registerWord(): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  const docs = join(homedir(), "Library/Containers/com.microsoft.Word/Data/Documents");
  if (!existsSync(docs)) return false;
  await mkdir(join(docs, "wef"), { recursive: true });
  await copyFile(join(ROOT, "addin", "manifest.xml"), join(docs, "wef", "litigation-suite.xml"));
  return true;
}

async function chooseMatter() {
  const r = await dialog.showOpenDialog(win!, { title: "Choose the matter folder", properties: ["openDirectory"], message: "Pick the folder that holds this matter's exhibits, transcripts and filings." });
  if (r.canceled || !r.filePaths[0]) return;
  settings.matter = r.filePaths[0];
  await save(); await restart();
}
async function restart() { try { await startService(); win?.loadURL(`${ORIGIN}/workspace.html`); title(); } catch (e) { fatal(e); } }
const title = () => win?.setTitle(`Litigation Suite: ${settings.matter === practiceMatter() ? "practice matter" : settings.matter}`);
function fatal(e: unknown) {
  const msg = String((e as Error)?.message ?? e);
  console.error(`FATAL ${(e as Error)?.stack ?? msg}`);
  if (process.env.LS_APP_SMOKE) return;
  dialog.showErrorBox("Litigation Suite could not start", /EADDRINUSE/.test(msg) ? "Another copy is already running (or something else is using this computer's port 3443). Quit it and try again." : msg);
}

function openSettings() {
  const w = new BrowserWindow({ parent: win, modal: true, width: 560, height: 430, title: "Settings", webPreferences: { preload: join(ROOT, "app", "preload.cjs") } });
  w.setMenuBarVisibility(false);
  w.loadFile(join(ROOT, "app", "settings.html"));
}
ipcMain.handle("settings:get", () => ({ matter: settings.matter, hasClaude: !!open(settings.claudeKey), hasCourtListener: !!open(settings.courtListener), canStore: safeStorage.isEncryptionAvailable() }));
ipcMain.handle("settings:save", async (_e, v: { claudeKey?: string | null; courtListener?: string | null }) => {
  // null clears a key; undefined leaves it alone.
  if (v.claudeKey !== undefined) settings.claudeKey = v.claudeKey ? seal(v.claudeKey.trim()) : undefined;
  if (v.courtListener !== undefined) settings.courtListener = v.courtListener ? seal(v.courtListener.trim()) : undefined;
  await save(); await restart();
  return true;
});

function menu() {
  const word = async () => {
    const ok = await registerWord();
    dialog.showMessageBox(win!, ok
      ? { message: "The Word panel is registered.", detail: "Quit and reopen Word. Then: Insert > Add-ins > My Add-ins > Developer Add-ins > Litigation Suite.\n\nKeep this app open while you use the panel." }
      : { type: "warning", message: "Word was not found on this computer.", detail: "Open Microsoft Word once, then choose this menu item again." });
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { label: "File", submenu: [
      { label: "Open Matter Folder…", accelerator: "CmdOrCtrl+O", click: chooseMatter },
      { label: "Use the Practice Matter", click: async () => { settings.matter = practiceMatter(); await save(); await restart(); } },
      { label: "Show Matter Folder", click: () => shell.openPath(settings.matter!) },
      { type: "separator" }, { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings },
      { type: "separator" }, { role: process.platform === "darwin" ? "close" : "quit" },
    ] },
    { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
    { label: "Help", submenu: [
      { label: "Set Up the Word Panel…", click: word },
      { label: "Check for a Newer Version…", click: () => shell.openExternal("https://github.com/asheynov124-pixel/atlas/releases") },
    ] },
  ]));
}

// Only this app's own certificate on this computer's own address is accepted without question.
app.on("certificate-error", (event, _wc, url, _err, certificate, done) => {
  const ours = url.startsWith(`${ORIGIN}/`) && certPem.replace(/\s+/g, "").includes(certificate.data.replace(/-----[^-]+-----|\s+/g, ""));
  if (ours) { event.preventDefault(); done(true); } else done(false);
});

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  try {
    await mkdir(app.getPath("userData"), { recursive: true });
    settings = JSON.parse(await readFile(settingsFile(), "utf8").catch(() => "{}"));
    if (!existsSync(practiceMatter())) { const { makeSample } = await import("../scripts/make-sample.ts"); await makeSample(practiceMatter()); }
    if (!settings.matter || !existsSync(settings.matter)) settings.matter = practiceMatter();
    const status = await startService();
    if (!settings.wordRegistered && await registerWord()) { settings.wordRegistered = true; }
    await save();
    menu();
    win = new BrowserWindow({ width: 1280, height: 860, title: "Litigation Suite" });
    win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith(ORIGIN)) shell.openExternal(url); return { action: url.startsWith(ORIGIN) ? "allow" : "deny" }; });
    await win.loadURL(`${ORIGIN}/workspace.html`);
    title();
    console.log(`READY ${settings.matter} ${status}`);
    if (process.env.LS_APP_SMOKE) { const r = await win.webContents.executeJavaScript("fetch('/api/record').then(r=>r.json()).then(d=>d.map(x=>x.label).join(','))"); console.log(`SMOKE record=${r} title=${win.getTitle()}`); app.quit(); }
  } catch (e) { fatal(e); app.quit(); }
});
app.on("window-all-closed", () => app.quit());
app.on("second-instance", () => { win?.show(); win?.focus(); });
