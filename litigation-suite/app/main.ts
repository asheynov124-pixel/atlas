// The desktop app. It is the same local service the command line starts, wrapped in a window: it creates the
// certificate Word insists on, registers the Word panel, keeps the API keys in the system keychain, and shows the
// PDF workspace. Nothing here listens on anything but this computer's own address.
import { app, BrowserWindow, dialog, ipcMain, Menu, powerSaveBlocker, safeStorage, shell, utilityProcess, type UtilityProcess } from "electron";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import https from "node:https";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type PanelResult, registerPanel } from "../src/wordpanel.ts";

const PORT = 3443, ORIGIN = `https://localhost:${PORT}`;
const HERE = dirname(fileURLToPath(import.meta.url));           // app/build
const ROOT = join(HERE, "..", "..");                              // the packaged litigation-suite folder
const settingsFile = () => join(app.getPath("userData"), "settings.json");
const practiceMatter = () => join(app.getPath("userData"), "Practice matter - Rivera v. Eastfield");

interface Settings { certTrusted?: boolean; matter?: string; claudeKey?: string; courtListener?: string; wordRegistered?: boolean }
let settings: Settings = {};
let server: https.Server | undefined, win: BrowserWindow | undefined, certPem = "", caPath = "";

// Keys are encrypted with the operating system's keychain before they touch the disk.
const seal = (v: string) => safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(v).toString("base64") : undefined;
const open = (v?: string) => { try { return v && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(v, "base64")) : ""; } catch { return ""; } };
const save = () => writeFile(settingsFile(), JSON.stringify(settings, null, 2));

async function startService(): Promise<string> {
  // The window and Word hold connections open; closing without cutting them would wait on them for as long as they last.
  await new Promise<void>((r) => { if (!server?.listening) return r(); server.close(() => r()); server.closeAllConnections(); });
  process.env.LS_ADDIN_DIR = join(ROOT, "addin");
  const [{ createHandler }, { providerFromEnv }, { liveSource }, { ensureCerts, trustOnMac }] = await Promise.all([import("../src/server.ts"), import("../src/model.ts"), import("../src/citator.ts"), import("../src/certs.ts")]);
  const tls = await ensureCerts(join(app.getPath("userData"), "certs"));
  // Only Word needs the certificate trusted (macOS asks for the login password), so nobody else is asked. This window accepts it by itself.
  if (tls.created) settings.certTrusted = false;
  caPath = tls.caPath;
  if (settings.wordRegistered && !settings.certTrusted && !process.env.LS_APP_SMOKE) settings.certTrusted = await trustOnMac(caPath).catch(() => false);
  certPem = tls.cert;
  const key = open(settings.claudeKey), token = open(settings.courtListener);
  const model = key ? await providerFromEnv({ LS_MODEL_PROVIDER: "anthropic", ANTHROPIC_API_KEY: key }) : undefined;
  // The library on this computer answers first; CourtListener, when a token is saved, covers what it does not hold.
  const { libraryMeta, librarySource } = await import("../src/library.ts");
  const live = token ? liveSource(token) : undefined;
  const source = (await libraryMeta()) ? await librarySource(undefined, live) : live;
  const handler = createHandler(settings.matter!, { model, source, print });
  server = https.createServer({ cert: tls.cert, key: tls.key }, handler);
  await new Promise<void>((resolve, reject) => { server!.once("error", reject); server!.listen(PORT, "127.0.0.1", resolve); });
  return `AI: ${model ? "on (personal key, testing only)" : "off"}. Citator: ${source ? source.name : "off"}.`;
}

/** Prints a page in a window nobody sees. It runs no scripts and loads nothing but the page itself. */
async function print(html: string): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), "ls-print-"));
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await writeFile(join(dir, "draft.html"), html);
    await w.loadFile(join(dir, "draft.html"));
    return await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
  } finally { w.destroy(); await rm(dir, { recursive: true, force: true }); }
}

/** Puts an open draft on disk before the page goes away. False means it could not be saved, or the page did not answer. */
async function flushDraft(): Promise<boolean> {
  if (!win || win.isDestroyed() || !win.webContents.getURL().includes("/write.html")) return true;
  return Promise.race([
    win.webContents.executeJavaScript("window.flushDraft ? window.flushDraft() : true").then(Boolean, () => false),
    new Promise<boolean>((r) => setTimeout(() => r(false), 10_000)),
  ]);
}
/** Asks before anything that would lose text that could not be saved. */
async function draftSafe(): Promise<boolean> {
  if (await flushDraft()) return true;
  const r = await dialog.showMessageBox(win!, { type: "warning", buttons: ["Go Back to the Draft", "Continue Without Saving"], defaultId: 0, cancelId: 0, message: "The draft on the page could not be saved.", detail: "The reason is shown above the page. Going on now loses what was typed since the last save." });
  return r.response === 1;
}
async function goTo(page: "workspace.html" | "write.html") { if (await draftSafe()) await win?.loadURL(`${ORIGIN}/${page}`); }

/** Word on a Mac loads a panel from a file in its own container folder. */
const registerWord = (): Promise<PanelResult> => process.platform === "darwin" ? registerPanel(process.env.LS_WORD_HOME ?? homedir(), join(ROOT, "addin", "manifest.xml")) : Promise.resolve({ state: "no-word" });

/** macOS said no. Say exactly which switch to turn on, and open that page. */
async function wordBlocked() {
  const r = await dialog.showMessageBox(win!, { type: "info", buttons: ["Open Privacy Settings", "Not Now"], defaultId: 0, cancelId: 1, message: "Your Mac has not let Litigation Suite add its panel to Word.",
    detail: "Everything else works without it. To add the panel:\n\n1. In System Settings, go to Privacy & Security > Files & Folders.\n2. Open Litigation Suite in the list and turn on Microsoft Word.\n3. Come back here and choose Help > Set Up the Word Panel again." });
  if (r.response === 0) await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders");
}

async function chooseMatter() {
  const r = await dialog.showOpenDialog(win!, { title: "Choose the matter folder", properties: ["openDirectory"], message: "Pick the folder that holds this matter's exhibits, transcripts and filings." });
  if (r.canceled || !r.filePaths[0] || !await draftSafe()) return;
  settings.matter = r.filePaths[0];
  await save(); await restart();
}
async function restart() { try {
  // The draft is saved to the matter it belongs to before the service moves on; then the same screen comes back.
  if (!await draftSafe()) { dialog.showMessageBox(win!, { message: "Nothing was reloaded.", detail: "Save the draft, then restart the app for the change to take effect." }); return; }
  const at = win?.webContents.getURL().includes("/write.html") ? "write.html" : "workspace.html";
  await startService(); win?.loadURL(`${ORIGIN}/${at}`); title(); } catch (e) { fatal(e); } }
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

// The case-law library: one long job in its own process. The computer is kept awake while it runs.
let libraryJob: UtilityProcess | undefined, libraryLine = "";
async function buildLibraryNow() {
  if (libraryJob) { dialog.showMessageBox(win!, { message: "The library is being built.", detail: libraryLine || "Starting…" }); return; }
  const go = await dialog.showMessageBox(win!, { type: "question", buttons: ["Build the Library", "Not Now"], defaultId: 0, cancelId: 1, message: "Build the case-law library on this computer?",
    detail: "Every New Jersey state and federal decision, the Third Circuit and the U.S. Supreme Court, from Free Law Project's public files. After this, finding authority, the citator and annotated statutes work with no account, no limits and nothing leaving this computer.\n\nIt reads about 63 GB as it downloads and keeps about 7 GB (allow 20 GB free while it works). A library you already have stays in use until the new one is finished. Expect several hours on a good connection; leave the app open and the computer plugged in. If it stops, choose this again and it picks up where it left off." });
  if (go.response !== 0) return;
  const awake = powerSaveBlocker.start("prevent-app-suspension");
  const job = libraryJob = utilityProcess.fork(join(HERE, "library-job.mjs"), [], { serviceName: "Litigation Suite library", execArgv: ["--max-old-space-size=6000"] });
  win?.setProgressBar(2); // indeterminate
  let reported = false;
  job.on("message", async (m: { log?: string; done?: string; error?: string }) => {
    // The helper does not end by itself once it has reported; left running, the menu would say "being built" until the app is restarted.
    if (m.done || m.error) { reported = true; job.kill(); }
    if (m.log) { libraryLine = m.log; console.log(`LIBRARY ${m.log}`); }
    if (m.done) { await restart(); dialog.showMessageBox(win!, { message: "The case-law library is ready.", detail: `${m.done}\n\nIn Word, the panel's Find me authority now reads it.` }); }
    if (m.error) dialog.showMessageBox(win!, { type: "warning", message: "The library build stopped.", detail: `${m.error}\n\nChoose Library > Build the Case-Law Library again; finished steps are kept.` });
  });
  job.on("exit", () => {
    libraryJob = undefined; powerSaveBlocker.stop(awake); win?.setProgressBar(-1);
    if (!reported && win && !win.isDestroyed()) dialog.showMessageBox(win, { type: "warning", message: "The library build stopped unexpectedly.", detail: `${libraryLine}\n\nChoose Library > Build the Case-Law Library again; finished steps are kept.` });
  });
}
async function libraryStatus() {
  const { libraryMeta, libraryDir } = await import("../src/library.ts");
  const m = await libraryMeta();
  dialog.showMessageBox(win!, { message: libraryJob ? "The library is being built." : m ? "The case-law library is on this computer." : "No case-law library yet.",
    detail: libraryJob ? libraryLine || "Starting…" : m ? `${m.clusters.toLocaleString()} decisions and ${m.edges.toLocaleString()} citing links, through ${m.snapshot}.\n${libraryDir()}` : "Choose Library > Build the Case-Law Library. Until then, the citator uses CourtListener when a token is saved in Settings, and Find me authority is off." });
}

/** Saves a draft; if the lawyer edited the last one, that copy is kept and the note says where. */
async function saveDraft(file: string, bytes: Uint8Array, notes: string[]) {
  const { writeKeeping } = await import("../src/keep.ts");
  const kept = await writeKeeping(file, bytes);
  if (kept) notes.push(`You had edited the last "${basename(file)}". Your version is kept as "${kept}".`);
}

/** New matter, day one: pick the complaint, get the claim and defense map as a Word document in the matter folder. */
async function mapComplaint() {
  const pick = await dialog.showOpenDialog(win!, { title: "Choose the complaint", properties: ["openFile"], filters: [{ name: "Complaint", extensions: ["pdf", "docx"] }], defaultPath: settings.matter });
  if (pick.canceled || !pick.filePaths[0]) return;
  try {
    const [{ readParas, filedStamp }, { mapClaims, claimMapDocx }, { firstSet, firstSetDocx, forumOf }] = await Promise.all([import("../src/toa.ts"), import("../src/claimmap.ts"), import("../src/firstset.ts")]);
    const notes: string[] = [];
    const paras = await readParas(pick.filePaths[0], (n) => notes.push(n));
    // The court's own stamp gives the filing date, and with it the limitation look-back lines. No stamp, no guess.
    const stamp = await filedStamp(pick.filePaths[0]);
    const m = await mapClaims(paras, { filed: stamp?.date, filedFrom: stamp?.court });
    const out = join(settings.matter!, "Claim and Defense Map.docx");
    await saveDraft(out, await claimMapDocx(m), notes);
    // The same reading drafts the first discovery: questions keyed to the paragraphs, weakest elements first.
    const first = firstSet(m, forumOf(paras));
    if (first.interrogatories.length) await saveDraft(join(settings.matter!, "First Set of Discovery (draft).docx"), await firstSetDocx(first), notes);
    const { answerShell, answerDocx } = await import("../src/answer.ts");
    const answer = answerShell(paras, m, forumOf(paras));
    if (answer.lines.length) await saveDraft(join(settings.matter!, "Answer (draft shell).docx"), await answerDocx(answer), notes);
    const gaps = m.counts.reduce((n, c) => n + c.elements.filter((e) => !e.alleged.length).length, 0);
    const r = await dialog.showMessageBox(win!, { buttons: ["Open in Word", "Close"], defaultId: 0, message: `${m.counts.length} count${m.counts.length === 1 ? "" : "s"} mapped.`, detail: `${m.counts.filter((c) => c.claim).length} matched an element map; ${gaps} element${gaps === 1 ? " has" : "s have"} no paragraph behind ${gaps === 1 ? "it" : "them"}.\n\nSaved as "Claim and Defense Map.docx" in the matter folder.${first.interrogatories.length ? `\n\nAlso drafted: "First Set of Discovery (draft).docx", with ${first.interrogatories.length} interrogatories, ${first.requests.length} document requests and a deposition outline, each keyed to the complaint's paragraphs.` : ""}${answer.lines.length ? `\n\nAnd "Answer (draft shell).docx": a response line for each of the complaint's numbered paragraphs (${answer.counts.decide} need your decision) and ${answer.defenses.length} separate defenses.` : ""}\n\n${stamp ? `Limitation periods were measured from ${stamp.date}, the date on the ${stamp.court}. Confirm it.` : "No filing stamp was found, so limitation periods were not measured."}${notes.map((n) => `\n\n${n}`).join("")}` });
    if (r.response === 0) await shell.openPath(out);
  } catch (e) { dialog.showMessageBox(win!, { type: "warning", message: "The complaint could not be mapped.", detail: String((e as Error).message ?? e) }); }
}

/** The working papers, rebuilt from whatever is in the matter folder today. */
async function caseNotebook() {
  try {
    const [{ indexMatter }, { buildNotebook }] = await Promise.all([import("../src/record.ts"), import("../src/notebook.ts")]);
    const nb = await buildNotebook(settings.matter!, await indexMatter(settings.matter!), "nj-state");
    const r = await dialog.showMessageBox(win!, { buttons: ["Show the Notebook", "Close"], defaultId: 0, message: `Case notebook: ${nb.files.length} documents.`, detail: `${nb.summary.join("\n")}\n\nSaved in "Notebook" in the matter folder. Every entry carries its record cite; nothing was sent anywhere.` });
    if (r.response === 0) await shell.openPath(nb.dir);
  } catch (e) { dialog.showMessageBox(win!, { type: "warning", message: "The notebook could not be built.", detail: String((e as Error).message ?? e) }); }
}

/** Digests, impeachment and expert premises: the part of the notebook a model reads. Says where the documents go before it sends them. */
async function aiNotebook() {
  const key = open(settings.claudeKey);
  if (!key) { dialog.showMessageBox(win!, { message: "AI reading is off.", detail: "This step has a model read each transcript and expert report. Save a Claude API key in File > Settings to try it on the practice matter or on public filings. Client documents should wait for a model in the firm's own cloud." }); return; }
  const go = await dialog.showMessageBox(win!, { type: "warning", buttons: ["Cancel", "Send and Read"], defaultId: 0, cancelId: 0, message: "Send this matter's transcripts and expert reports to Anthropic?", detail: `Matter folder: ${settings.matter}\n\nThe personal API key is for the practice matter and public filings. It is not a firm-controlled cloud; do not use it on client documents.` });
  if (go.response !== 1) return;
  try {
    const [{ indexMatter }, { buildAiNotebook }, { providerFromEnv }] = await Promise.all([import("../src/record.ts"), import("../src/notebook.ts"), import("../src/model.ts")]);
    const model = (await providerFromEnv({ LS_MODEL_PROVIDER: "anthropic", ANTHROPIC_API_KEY: key }))!;
    win?.setProgressBar(2);
    const nb = await buildAiNotebook(settings.matter!, await indexMatter(settings.matter!), "nj-state", model, "the defendant");
    win?.setProgressBar(-1);
    const r = await dialog.showMessageBox(win!, { buttons: ["Show the Notebook", "Close"], defaultId: 0, message: `AI notebook: ${nb.files.length} document${nb.files.length === 1 ? "" : "s"}.`, detail: `${nb.summary.join("\n")}\n\nEvery quotation was checked against the exhibit before it was kept. Read by ${model.name}.` });
    if (r.response === 0) await shell.openPath(nb.dir);
  } catch (e) { win?.setProgressBar(-1); dialog.showMessageBox(win!, { type: "warning", message: "The AI notebook could not be built.", detail: String((e as Error).message ?? e) }); }
}

const pickFile = async (title: string, extensions: string[]) => { const r = await dialog.showOpenDialog(win!, { title, properties: ["openFile"], filters: [{ name: title, extensions }], defaultPath: settings.matter }); return r.canceled ? undefined : r.filePaths[0]; };
const oops = (what: string, e: unknown) => dialog.showMessageBox(win!, { type: "warning", message: what, detail: String((e as Error).message ?? e) });
const lines = (f: { severity: string; message: string; num?: string }[], label = "No.") => f.filter((x) => x.severity !== "info").slice(0, 14).map((x) => `• ${x.num ? `${label} ${x.num}: ` : ""}${x.message}`).join("\n") + (f.filter((x) => x.severity !== "info").length > 14 ? "\n…and more." : "");

/** Opposing a summary judgment motion: the movant's statement in, a responding statement out with the record quoted under each paragraph. */
async function respondingStatement() {
  const file = await pickFile("Choose the movant's statement of material facts", ["docx"]);
  if (!file) return;
  try {
    const [{ readParas }, { draftResponse }, { indexMatter }] = await Promise.all([import("../src/toa.ts"), import("../src/respond.ts"), import("../src/record.ts")]);
    const out = join(settings.matter!, "Responding Statement (draft shell).docx");
    const notes: string[] = [];
    await saveDraft(out, await draftResponse(await readParas(file, (n) => notes.push(n)), await indexMatter(settings.matter!), "nj-state"), notes);
    const r = await dialog.showMessageBox(win!, { buttons: ["Open in Word", "Close"], defaultId: 0, message: "Responding statement drafted.", detail: `Each of the movant's paragraphs is set out with the passage it cites quoted beneath it, and a response line to complete.\n\nSaved as "Responding Statement (draft shell).docx" in the matter folder.${notes.map((n) => `\n\n${n}`).join("")}` });
    if (r.response === 0) await shell.openPath(out);
  } catch (e) { oops("The responding statement could not be drafted.", e); }
}

/** The adversary's written discovery responses: boilerplate objections, non-answers and missing certifications, and the deficiency letter. */
async function discoveryResponses() {
  const file = await pickFile("Choose the responses you received", ["docx"]);
  if (!file) return;
  const k = await dialog.showMessageBox(win!, { buttons: ["Interrogatory answers", "Responses to document requests", "Cancel"], cancelId: 2, message: "What are these?" });
  if (k.response === 2) return;
  try {
    const [{ readParas }, { checkResponses, deficiencyLetter }] = await Promise.all([import("../src/toa.ts"), import("../src/discovery.ts")]);
    const kind = k.response === 0 ? "rogs" : "rfp", f = checkResponses(await readParas(file), "nj-state", kind);
    const out = join(settings.matter!, "Deficiency Letter (draft).docx");
    const notes: string[] = [];
    await saveDraft(out, await deficiencyLetter(f, "nj-state", kind), notes);
    const n = f.filter((x) => x.severity !== "info").length;
    const r = await dialog.showMessageBox(win!, { buttons: ["Open the Letter", "Close"], defaultId: 0, message: `${n} deficienc${n === 1 ? "y" : "ies"} found.`, detail: `${lines(f)}\n\nSaved as "Deficiency Letter (draft).docx" in the matter folder.${notes.map((n) => `\n\n${n}`).join("")}` });
    if (r.response === 0) await shell.openPath(out);
  } catch (e) { oops("The responses could not be screened.", e); }
}

/** A privilege log as a spreadsheet export: entries that do not say enough to sustain the claim. */
async function privilegeLog() {
  const file = await pickFile("Choose the privilege log (CSV)", ["csv"]);
  if (!file) return;
  try {
    const { checkPrivilegeLog, parseCsv } = await import("../src/discovery.ts");
    const f = checkPrivilegeLog(parseCsv(await readFile(file, "utf8")), {});
    const n = f.filter((x) => x.severity !== "info").length;
    dialog.showMessageBox(win!, { type: n ? "warning" : "info", message: n ? `${n} entr${n === 1 ? "y" : "ies"} to challenge.` : "Nothing flagged.", detail: lines(f, "Entry") });
  } catch (e) { oops("The privilege log could not be read.", e); }
}

/** An Appellate Division brief, screened for the point-heading rule and the parts the clerk looks for. */
async function appellateBrief() {
  const pick = await dialog.showOpenDialog(win!, { title: "Choose the appellate brief", properties: ["openFile"], filters: [{ name: "Brief", extensions: ["docx"] }], defaultPath: settings.matter });
  if (pick.canceled || !pick.filePaths[0]) return;
  try {
    const [{ readParas }, { checkAppellateBrief }] = await Promise.all([import("../src/toa.ts"), import("../src/appeal.ts")]);
    const f = checkAppellateBrief(await readParas(pick.filePaths[0]));
    dialog.showMessageBox(win!, { type: f.some((x) => x.severity === "error") ? "warning" : "info", message: f.length ? `${f.length} point${f.length === 1 ? "" : "s"} to fix before filing.` : "Nothing flagged.", detail: f.map((x) => `• ${x.message}`).join("\n\n") || "Every point heading says where the ruling is in the record, the required parts are there, and the standard of review is stated." });
  } catch (e) { dialog.showMessageBox(win!, { type: "warning", message: "The brief could not be read.", detail: String((e as Error).message ?? e) }); }
}

function menu() {
  const word = async () => {
    if (!settings.certTrusted) { const { trustOnMac } = await import("../src/certs.ts"); settings.certTrusted = await trustOnMac(caPath).catch(() => false); }
    const r = await registerWord();
    if (r.state === "blocked") return void wordBlocked();
    if (r.state === "registered") { settings.wordRegistered = true; await save(); }
    dialog.showMessageBox(win!, r.state === "registered"
      ? { message: "The Word panel is registered.", detail: "Quit and reopen Word. Then: Insert > Add-ins > My Add-ins > Developer Add-ins > Litigation Suite.\n\nKeep this app open while you use the panel." }
      : r.state === "failed" ? { type: "warning", message: "The Word panel could not be added.", detail: r.why }
      : { type: "warning", message: "Word was not found on this computer.", detail: "Open Microsoft Word once, then choose this menu item again." });
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    { label: "File", submenu: [
      { label: "Open Matter Folder…", accelerator: "CmdOrCtrl+O", click: chooseMatter },
      { label: "Use the Practice Matter", click: async () => { if (!await draftSafe()) return; settings.matter = practiceMatter(); await save(); await restart(); } },
      { label: "Show Matter Folder", click: () => shell.openPath(settings.matter!) },
      { type: "separator" }, { label: "Map a Complaint…", accelerator: "CmdOrCtrl+M", click: () => void mapComplaint() },
      { type: "separator" }, { label: "Settings…", accelerator: "CmdOrCtrl+,", click: openSettings },
      { type: "separator" }, { role: process.platform === "darwin" ? "close" : "quit" },
    ] },
    { label: "Matter", submenu: [
      { label: "Write", accelerator: "CmdOrCtrl+1", click: () => void goTo("write.html") },
      { label: "Record", accelerator: "CmdOrCtrl+2", click: () => void goTo("workspace.html") },
      { type: "separator" },
      { label: "Build the Case Notebook", accelerator: "CmdOrCtrl+B", click: () => void caseNotebook() },
      { label: "Add Digests, Impeachment and Expert Premises (AI)…", click: () => void aiNotebook() },
      { label: "Check an Appellate Brief…", click: () => void appellateBrief() },
    ] },
    { label: "Discovery", submenu: [
      { label: "Screen Responses and Draft a Deficiency Letter…", click: () => void discoveryResponses() },
      { label: "Screen a Privilege Log…", click: () => void privilegeLog() },
    ] },
    { label: "Summary Judgment", submenu: [
      { label: "Draft a Responding Statement…", click: () => void respondingStatement() },
    ] },
    { label: "Library", submenu: [
      { label: "Build the Case-Law Library…", click: () => void buildLibraryNow() },
      { label: "Library Status…", click: () => void libraryStatus() },
    ] },
    { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
    { label: "Help", submenu: [
      { label: "Set Up the Word Panel (optional)…", click: word },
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
    await save();
    menu();
    win = new BrowserWindow({ width: 1280, height: 860, title: "Litigation Suite" });
    // Quitting or closing waits for the draft on the page to reach the disk.
    let closing = false;
    win.on("close", (e) => { if (closing) return; e.preventDefault(); void draftSafe().then((ok) => { if (ok) { closing = true; win?.close(); } }); });
    // Spelling suggestions and the usual editing commands on a right click.
    win.webContents.on("context-menu", (_e, p) => {
      if (!p.isEditable && !p.selectionText) return;
      const wc = win!.webContents;
      Menu.buildFromTemplate([
        ...p.dictionarySuggestions.map((w) => ({ label: w, click: () => wc.replaceMisspelling(w) })),
        ...(p.misspelledWord ? [{ label: `Add "${p.misspelledWord}" to Dictionary`, click: () => { wc.session.addWordToSpellCheckerDictionary(p.misspelledWord); } }, { type: "separator" as const }] : []),
        ...(p.isEditable ? [{ role: "cut" as const }] : []), { role: "copy" as const }, ...(p.isEditable ? [{ role: "paste" as const }] : []),
      ]).popup();
    });
    win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith(ORIGIN)) shell.openExternal(url); return { action: url.startsWith(ORIGIN) ? "allow" : "deny" }; });
    await win.loadURL(`${ORIGIN}/workspace.html`);
    title();
    console.log(`READY ${settings.matter} ${status}`);
    if (process.env.LS_APP_SMOKE) { const r = await win.webContents.executeJavaScript("fetch('/api/record').then(r=>r.json()).then(d=>d.map(x=>x.label).join(','))"); console.log(`SMOKE record=${r} title=${win.getTitle()}`);
      // The same code the Matter menu runs, in the packaged app: build the notebook and screen a brief.
      const [{ indexMatter }, { buildNotebook }, { readParas }, { checkAppellateBrief }] = await Promise.all([import("../src/record.ts"), import("../src/notebook.ts"), import("../src/toa.ts"), import("../src/appeal.ts")]);
      const nb = await buildNotebook(settings.matter!, await indexMatter(settings.matter!), "nj-state");
      const brief = checkAppellateBrief(await readParas(join(settings.matter!, "Plaintiff SUMF.docx")));
      const [{ draftResponse }, { checkResponses, deficiencyLetter }] = await Promise.all([import("../src/respond.ts"), import("../src/discovery.ts")]);
      const sumf = await readParas(join(settings.matter!, "Plaintiff SUMF.docx"));
      const resp = await draftResponse(sumf, await indexMatter(settings.matter!), "nj-state"), letter = await deficiencyLetter(checkResponses(sumf, "nj-state", "rogs"), "nj-state", "rogs");
      const { checkPrivilegeLog, parseCsv } = await import("../src/discovery.ts");
      const rfp = checkResponses(await readParas(join(settings.matter!, "Plaintiff Responses to Document Requests (practice).docx")), "nj-state", "rfp").filter((x) => x.severity !== "info").length;
      const priv = checkPrivilegeLog(parseCsv(await readFile(join(settings.matter!, "Privilege Log (practice).csv"), "utf8")), {}).filter((x) => x.severity !== "info").length;
      console.log(`SMOKE notebook=${nb.files.join("|")} appeal-check=${brief.length} respond=${resp.length > 2000} letter=${letter.length > 2000} rfp=${rfp} privlog=${priv}`);
      console.log(`WORD ${(await registerWord()).state}`);
      // Draft on the Write screen, in the real window: type, save as Word, print with tables, and close without losing the last words.
      await win.loadURL(`${ORIGIN}/write.html`);
      const made = await win.webContents.executeJavaScript(`(async () => {
        const wait = async (f) => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error("timed out"); };
        await wait(() => document.getElementById("saved").textContent);
        const page = document.getElementById("page"); page.focus();
        document.execCommand("insertText", false, "Notice must be actual or constructive. Polzo v. Cnty. of Essex, 209 N.J. 51, 67 (2012).");
        await window.flushDraft();
        const name = document.getElementById("name").value;
        const r = await fetch("/api/drafts/pdf", { method: "POST", body: JSON.stringify({ name, blocks: [{ s: "body", r: [{ t: page.textContent }] }] }) });
        document.execCommand("insertText", false, " Last words.");
        return { name, pdf: await r.json() };
      })()`);
      await flushDraft();
      const { openDraft, textOf } = await import("../src/write.ts");
      const back = (await openDraft(settings.matter!, made.name)).blocks.map(textOf).join(" ");
      console.log(`SMOKE write=${/209 N\.J\. 51.*Last words\.$/.test(back)} pdf=${made.pdf.pages}+${made.pdf.front} authorities=${made.pdf.authorities}`);
      console.log("SMOKE done");
      app.quit(); }
  } catch (e) { fatal(e); app.quit(); }
});
app.on("window-all-closed", () => app.quit());
app.on("second-instance", () => { win?.show(); win?.focus(); });
