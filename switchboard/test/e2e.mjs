// Drives the real app in a real browser against stand-in model servers.
// Usage: node test/e2e.mjs [screenshot-dir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../server/index.js';
import { startFakeChat, startFakeResponses, startFakeAnthropic, startFakeWeb, tempDir } from './helpers.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const shots = path.resolve(process.argv[2] || path.join(tempDir(), 'shots'));
fs.mkdirSync(shots, { recursive: true });

const dir = tempDir();
const fakeA = await startFakeChat({ name: 'atlas', models: ['atlas-large', 'atlas-small'] });
const fakeB = await startFakeResponses({ name: 'grok', models: ['grok-test'] });
const fakeC = await startFakeAnthropic({ models: ['claude-test-1'] });
const fakeWeb = await startFakeWeb();
const app = createApp({ dataDir: dir });
await app.store.updateSettings({ terminal: { cwd: dir, shell: '/bin/bash' } });
await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${app.server.address().port}`;

const browser = await chromium.launch();
const problems = [];
const steps = [];
const step = (name) => { steps.push(name); console.log(`  ✓ ${name}`); };

async function newPage(viewport, scale = 1) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale });
  const page = await context.newPage();
  // 401s are expected: the deliberately wrong password, and the check after signing out.
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('401')) problems.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => { if (!r.url().includes('/events')) problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`); });
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });

let exitCode = 0;
try {
  const page = await newPage({ width: 1360, height: 860 });

  // --- sign in ---
  await page.goto(base);
  await page.waitForSelector('.login-card');
  await shot(page, '01-login');
  await page.fill('input[type=password]', 'not-the-password');
  await page.click('button[type=submit]');
  await page.waitForFunction(() => document.querySelector('.form-error')?.textContent.includes('not correct'));
  await page.fill('input[type=password]', app.auth.firstRunPassword);
  await page.click('button[type=submit]');
  await page.waitForSelector('.shell');
  step('sign in (wrong password refused, right one accepted)');

  // --- empty state leads to connections ---
  await page.waitForSelector('.empty h1');
  await shot(page, '02-empty');
  await page.click('.empty a.btn');
  await page.waitForSelector('form.card');

  const connect = async (name, type, url) => {
    await page.selectOption('form.card select >> nth=0', 'custom');
    await page.fill('form.card input[type=text]:not(.secret) >> nth=0', name);
    await page.fill('form.card input[type=text]:not(.secret) >> nth=1', url);
    await page.selectOption('form.card select >> nth=1', type);
    await page.fill('form.card input.secret', 'test-key-0000');
    await page.click('form.card button[type=submit]');
    await page.waitForFunction((n) => [...document.querySelectorAll('.conn b')].some((b) => b.textContent === n), name);
  };
  await connect('Atlas', 'chat', fakeA.url);
  await connect('Grok', 'responses', fakeB.url);
  await connect('Claude', 'anthropic', fakeC.url);
  await page.waitForFunction(() => document.querySelectorAll('.conn .chip.ok').length === 3);
  await shot(page, '03-connections');
  step('add three connections (chat, Responses and Anthropic styles)');

  // --- chat with markdown ---
  await page.click('a[data-nav=chat]');
  await page.waitForSelector('.composer textarea');
  await shot(page, '04-new-chat');
  await page.fill('.composer textarea', 'demo: which cache strategy fits?');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.msg.assistant:not(.live) .prose table');
  await page.waitForSelector('.conv-item');
  await shot(page, '05-chat');
  const title = await page.textContent('.view-head h2');
  if (!title.startsWith('demo: which cache')) throw new Error(`unexpected title: ${title}`);
  step('chat streams a Markdown reply and titles the conversation');

  // --- export: Word file and print view ---
  await page.click('.view-head .tools button');
  const [docx] = await Promise.all([page.waitForEvent('download'), page.click('.menu button:has-text("Export as Word")')]);
  const docxPath = path.join(shots, 'export-chat.docx');
  await docx.saveAs(docxPath);
  const docxBytes = fs.readFileSync(docxPath);
  if (docxBytes.subarray(0, 2).toString() !== 'PK' || !docx.suggestedFilename().endsWith('.docx')) throw new Error('the Word export is not a .docx file');
  if (!docxBytes.includes('cache strategy')) throw new Error('the Word export does not contain the conversation');
  // The print dialog cannot be driven here, so stand in for it and print the prepared sheet to PDF.
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('.view-head .tools button');
  await page.click('.menu button:has-text("Print or save as PDF")');
  await page.waitForSelector('.print-sheet .md table', { state: 'attached' });
  await page.emulateMedia({ media: 'print' });
  if (await page.isVisible('#app')) throw new Error('the app chrome would be printed');
  await page.pdf({ path: path.join(shots, 'export-chat.pdf'), format: 'Letter' });
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  if (await page.$('.print-sheet')) throw new Error('the print sheet was left behind');
  step('export: Word file downloads, and the print view holds only the conversation');

  // --- model picker ---
  await page.click('.composer .picker-btn');
  await page.waitForSelector('.popover .opt');
  await page.fill('.popover input', 'claude');
  await page.waitForFunction(() => document.querySelectorAll('.popover .opt').length === 1);
  await shot(page, '06-picker');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.composer .picker-btn .name').textContent.includes('claude-test-1'));
  step('model picker searches and switches model mid-conversation');

  // --- terminal approval ---
  await page.click('.composer .switch >> text=Terminal');
  await page.fill('.composer textarea', 'run: echo "approved by a human" && uname -s');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.tool.awaiting');
  await shot(page, '07-approval');
  const before = (await app.store.readAudit()).filter((e) => e.kind === 'ai_command').length;
  if (before !== 0) throw new Error('a command was logged before approval');
  await page.click('.tool.awaiting .btn.primary');
  await page.waitForSelector('.tool .chip.ok');
  await page.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 3 && !document.querySelector('.msg.live'));
  const out = await page.textContent('.tool pre.out');
  if (!out.includes('approved by a human')) throw new Error(`command output missing: ${out}`);
  await shot(page, '08-approved');
  step('a proposed command waits for approval, then runs and reports back (Claude adapter)');

  await page.fill('.composer textarea', 'run: touch should-not-exist.txt');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.tool.awaiting');
  await page.click('.tool.awaiting .btn.danger');
  await page.waitForFunction(() => [...document.querySelectorAll('.tool .chip')].some((c) => c.textContent === 'You declined'));
  if (fs.existsSync(path.join(dir, 'should-not-exist.txt'))) throw new Error('a declined command ran');
  step('a declined command does not run');

  // --- reload mid-conversation keeps everything ---
  await page.reload();
  await page.waitForSelector('.tool .chip.ok');
  if ((await page.locator('.msg').count()) < 6) throw new Error('messages missing after reload');
  step('reload restores the conversation from disk');

  // --- duet: side by side ---
  await page.click('a[data-nav=duet]');
  await page.waitForSelector('.modes');
  await shot(page, '09-duet');
  await page.click('.mode >> nth=0');
  await page.waitForSelector('.lanes');
  await page.fill('.composer textarea', 'demo: compare');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.lane .msg.assistant:not(.live) .prose').length === 2);
  await shot(page, '10-side-by-side');
  step('side by side: two models answer in parallel');

  // --- duet: a recipe seats the models and starts the session; the record keeps it ---
  await page.click('a[data-nav=duet]');
  await page.click('.recipe:has-text("Pre-mortem")');
  await page.waitForSelector('.launcher .cast-row');
  if ((await page.locator('.launcher .cast-row').count()) !== 2) throw new Error('the recipe did not show its two seats');
  await shot(page, '10a-recipe');
  await page.click('.launcher .btn.primary');
  await page.waitForSelector('.toast.bad');
  await page.fill('.launcher textarea', 'The plan: launch the newsletter in March.');
  await page.click('.launcher .btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live) .prose').length >= 4, null, { timeout: 60_000 });
  await page.click('a[data-nav=duet]');
  await page.click('.tabs button:has-text("Record")');
  await page.waitForSelector('.record-row');
  await page.click('.record-row:has-text("Pre-mortem") button:has-text("Write outcome")');
  await page.waitForSelector('.record-row:has-text("Pre-mortem") .record-outcome');
  await page.click('.record-row:has-text("Pre-mortem") button:has-text("Mark done")');
  await page.waitForSelector('.record-row:has-text("Pre-mortem") .chip.ok');
  await shot(page, '10b-record');
  await page.click('.tabs button:has-text("Start")');
  step('duet recipe: seats are cast, the session runs, and the record keeps its outcome');

  // --- channels and Make ---
  await page.click('button[aria-label="New channel"]');
  await page.fill('.modal input >> nth=0', 'garden');
  await page.fill('.modal input >> nth=1', 'Home');
  await page.click('.modal .btn.primary');
  await page.waitForSelector('.ch-head');
  await page.setInputFiles('.page input[type=file]', [{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('The quince tree by the north wall was planted in 2019.') }]);
  await page.waitForSelector('.ch-file');
  await page.fill('.page textarea', 'Answer in metric units.');
  await page.waitForFunction(() => [...document.querySelectorAll('.card .muted')].some((x) => x.textContent === 'Saved'));
  await shot(page, '10c-channel');
  await page.click('.ch-head .btn.primary');
  await page.waitForSelector('.empty .channel-chip');
  await page.fill('.composer textarea', 'lookup: quince planted');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => [...document.querySelectorAll('.tool .chip.ok')].some((c) => c.textContent === 'Done'));
  await page.waitForFunction(() => !document.querySelector('.msg.live'));
  if (!(await page.locator('.view-head .channel-chip').count())) throw new Error('the chat does not show its channel');
  await page.fill('.composer textarea', 'make: plan.md | # Plan\\n\\nPlant in May.');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.tool a[href^="#/make/"]');
  await page.click('a[data-nav=make]');
  await page.waitForSelector('.made');
  await shot(page, '10d-make');
  await page.click('.made >> nth=0');
  await page.waitForSelector('.made-body .prose h1');
  await shot(page, '10e-made-file');
  step('channels file a chat and lend it their files; Make keeps what a model hands over');

  // --- duet: round table ---
  await page.click('a[data-nav=duet]');
  await page.click('.mode >> nth=1');
  await page.waitForSelector('.speakers');
  await page.selectOption('.page select >> nth=0', 'panel');
  await page.selectOption('.page select >> nth=1', '1');
  await page.waitForFunction(() => document.querySelectorAll('.speaker-card').length === 3);
  // A fourth seat can be added and taken away again before anyone speaks.
  await page.click('text=Add a participant');
  await page.waitForFunction(() => document.querySelectorAll('.speaker-card').length === 4);
  await page.click('.speaker-card.d >> text=Remove');
  await page.waitForFunction(() => document.querySelectorAll('.speaker-card').length === 3);
  await shot(page, '11-round-table-setup');
  await page.fill('.composer textarea', 'Should we cache results in memory or on disk?');
  await page.click('.composer .btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length === 3 && !document.querySelector('.msg.live'));
  const names = await page.$$eval('.msg.assistant .who', (els) => els.map((e) => e.textContent));
  if (names.join('|') !== 'Optimist|Skeptic|Synthesizer') throw new Error(`speakers: ${names}`);
  await page.fill('.composer textarea', 'Now consider what happens after a restart.');
  await page.click('.composer .btn.primary');
  await page.waitForFunction(() => document.querySelectorAll('.msg.assistant:not(.live)').length >= 6 && !document.querySelector('.msg.live'));
  await page.click('text=Participants');
  await page.waitForSelector('.speaker-card');
  if (await page.locator('.speaker-card >> text=Remove').count()) throw new Error('a seat that has spoken offers Remove');
  await page.click('text=Back to the discussion');
  await shot(page, '12-round-table');
  step('round table: three named speakers take turns; seats can be added and removed; a note continues it');

  // --- duet: co-write ---
  await page.click('a[data-nav=duet]');
  await page.click('.mode >> nth=2');
  await page.waitForSelector('.doc-editor');
  await page.fill('.composer textarea', 'write: # Statement of Facts\n\nThe parties signed the agreement on March 3.');
  await page.click('.composer .btn.primary');
  await page.waitForFunction(() => document.querySelector('.doc-editor').value.includes('March 3'));
  await page.waitForFunction(() => !document.querySelector('.msg.live') && document.querySelectorAll('.tool .chip.ok').length === 1);
  await page.fill('.composer textarea', 'edit: March 3 => March 13');
  await page.click('.composer .btn.primary');
  await page.waitForFunction(() => document.querySelector('.doc-editor').value.includes('March 13'));
  await page.waitForFunction(() => !document.querySelector('.msg.live') && document.querySelectorAll('.tool .chip.ok').length === 2);
  await shot(page, '13-co-write');
  await page.click('.docbar .btn >> nth=0');
  await page.waitForFunction(() => document.querySelector('.doc-editor').value.includes('March 3.'));
  // Typing in the editor saves by itself.
  await page.locator('.doc-editor').pressSequentially('\n\nOwner addition.');
  await page.waitForFunction(() => [...document.querySelectorAll('.docbar .status')].some((s) => s.textContent === 'Saved'), null, { timeout: 8000 });
  const convs = app.store.listConversations().filter((c) => c.kind === 'cowrite');
  const stored = await app.store.getConversation(convs[0].id);
  if (!stored.doc.text.includes('Owner addition.')) throw new Error('typed text was not saved');
  step('co-write: the model writes and edits the document; undo and autosave work');

  // --- saved prompts and personas ---
  await page.goto(`${base}/#/settings/library`);
  await page.click('button:has-text("Skeptical reviewer")');
  await page.waitForSelector('.lib-item b:has-text("Skeptical reviewer")');
  const promptForm = page.locator('.card:has(h3:has-text("Saved prompts")) form.lib-form');
  await promptForm.locator('input[type=text]').fill('Summarise this');
  await promptForm.locator('textarea').fill('Summarise the following in five lines:');
  await promptForm.locator('button[type=submit]').click();
  await page.waitForSelector('.lib-item b:has-text("Summarise this")');
  await shot(page, '13a-library');
  await page.click('a[data-nav=chat]');
  await page.waitForSelector('.composer textarea');
  await page.selectOption('.composer select[title*="saved role"]', { label: 'Skeptical reviewer' });
  await page.click('.composer button:has-text("Prompts")');
  await page.click('.menu button:has-text("Summarise this")');
  if ((await page.inputValue('.composer textarea')) !== 'Summarise the following in five lines:') throw new Error('the saved prompt was not inserted');
  await page.keyboard.type(' the history of the transistor');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.view-head .persona-chip:has-text("Skeptical reviewer")');
  await page.waitForSelector('.msg.assistant:not(.live)');
  const personaRequest = fakeA.requests.at(-1).body.messages[0].content;
  if (!personaRequest.includes('given you a role, "Skeptical reviewer"')) throw new Error('the model was not told its persona');
  await shot(page, '13c-persona-chat');
  step('saved prompts drop into the message box; a persona is given to the model for the whole chat');

  // --- search across every conversation ---
  await page.fill('.side-search', 'cache strategy');
  await page.waitForSelector('.conv-item.hit mark');
  const hitTitles = await page.$$eval('.conv-item.hit .t', (els) => els.map((e) => e.textContent));
  if (!hitTitles.some((x) => x.startsWith('demo: which cache'))) throw new Error(`search missed the chat: ${hitTitles.join(' / ')}`);
  await shot(page, '13b-search');
  await page.fill('.side-search', 'zzzz-no-such-text');
  await page.waitForFunction(() => document.querySelector('.conv-empty')?.textContent.includes('Nothing mentions'));
  await page.fill('.side-search', '');
  await page.waitForFunction(() => !document.querySelector('.conv-item.hit') && !document.querySelector('.conv-empty')?.textContent.includes('Nothing mentions'));
  step('search finds a conversation by its text and shows where');

  // --- retry, edit, versions ---
  await page.goto(`${base}/#/chat`);
  await page.waitForSelector('.composer textarea');
  await page.fill('.composer textarea', 'Name a colour.');
  await page.click('.composer .btn.primary');
  await page.waitForSelector('.msg.assistant:not(.live) .msg-actions >> text=Retry');
  await page.click('.msg-actions >> text=Retry');
  await page.waitForSelector('.versions >> text=2 of 2');
  await page.click('.versions [aria-label="Earlier version"]');
  await page.waitForSelector('.versions >> text=1 of 2');
  await page.hover('.msg.user');
  await page.click('.msg.user .msg-actions >> text=Edit');
  await page.fill('.msg-edit textarea', 'Name a shape instead.');
  await page.click('.msg-edit >> text=Send again');
  await page.waitForFunction(() => { const reply = [...document.querySelectorAll('.msg.assistant:not(.live) .prose')].at(-1); return reply && reply.textContent.includes('Name a shape instead.'); });
  await page.waitForSelector('.msg.user .versions >> text=2 of 2');
  await shot(page, '13b-versions');
  await page.click('.msg.user .versions [aria-label="Earlier version"]');
  await page.waitForFunction(() => document.querySelector('.msg.user .bubble')?.textContent === 'Name a colour.');
  step('retry and edit: each makes a new version, and the arrows bring the old one back');

  // --- web search ---
  app.store.config.web = { engine: 'duckduckgo', apiKey: '', endpoint: `${fakeWeb.url}/ddg` };
  await app.store.updateSettings({ web: { allowLocal: true } });
  await page.goto(`${base}/#/chat`);
  await page.waitForSelector('.composer textarea');
  if (!(await page.locator('.composer .switch >> text=Web').count())) throw new Error('no Web switch on a new chat');
  await page.fill('.composer textarea', 'search: tide times');
  await page.click('.composer .btn.primary');
  await page.waitForSelector('.tool.web .chip.ok');
  await page.waitForFunction(() => document.querySelectorAll('.tool.web .web-results li a').length === 2);
  await page.fill('.composer textarea', `read: ${fakeWeb.url}/article`);
  await page.click('.composer .btn.primary');
  await page.waitForFunction(() => [...document.querySelectorAll('.tool.web .web-detail')].some((d) => d.textContent.includes('The Tide Table')));
  await page.waitForFunction(() => !document.querySelector('.msg.live'));
  await shot(page, '13e-web');
  await app.store.updateSettings({ web: { allowLocal: false } });
  await page.goto(`${base}/#/settings/web`);
  await page.waitForSelector('.card select');
  await shot(page, '13f-web-settings');
  step('web: a model searches and reads a page on its own; the reply shows what it looked at');

  // --- attachments ---
  await page.goto(`${base}/#/chat`);
  await page.waitForSelector('.composer textarea');
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNkYPhfz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
  await page.setInputFiles('.composer input[type=file]', [
    { name: 'swatch.png', mimeType: 'image/png', buffer: dot },
    { name: 'figures.csv', mimeType: 'text/csv', buffer: Buffer.from('quarter,sales\nQ1,120\nQ2,135\n') },
  ]);
  await page.waitForFunction(() => document.querySelectorAll('.file-chip.pending').length === 2);
  await page.click('.file-chip.pending >> nth=1 >> .x');
  await page.waitForFunction(() => document.querySelectorAll('.file-chip.pending').length === 1);
  await page.setInputFiles('.composer input[type=file]', [{ name: 'figures.csv', mimeType: 'text/csv', buffer: Buffer.from('quarter,sales\nQ1,120\nQ2,135\n') }]);
  await page.waitForFunction(() => document.querySelectorAll('.file-chip.pending').length === 2);
  await shot(page, '13c-attach-tray');
  await page.fill('.composer textarea', 'What do these show?');
  await page.click('.composer .btn.primary');
  await page.waitForSelector('.msg.assistant:not(.live)');
  await page.waitForFunction(() => { const img = document.querySelector('.attached .thumb img'); return img && img.complete && img.naturalWidth > 0; });
  if ((await page.locator('.attached a.file-chip').count()) !== 1) throw new Error('the text file is not shown on the message');
  const echoed = await page.locator('.msg.assistant .prose').last().textContent();
  if (!echoed.includes('Q2,135')) throw new Error('the text file did not reach the model');
  await shot(page, '13d-attached');
  step('attachments: files are picked, removed, sent, shown on the message and passed to the model');

  // --- terminal ---
  await page.click('a[data-nav=terminal]');
  await page.waitForSelector('.xterm');
  await page.waitForFunction(() => document.querySelector('.term-tab.active'));
  await page.waitForTimeout(700);
  await page.keyboard.type('echo "terminal says $((6*7))"\n');
  await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('terminal says 42'), null, { timeout: 10_000 });
  await shot(page, '14-terminal');
  step('terminal tab runs commands in a live shell');

  // --- usage and cost ---
  await page.goto(`${base}/#/settings/usage`);
  await page.waitForSelector('table.usage tbody tr');
  const firstRow = page.locator('table.usage tbody tr').first();
  await firstRow.locator('input').nth(0).fill('3');
  await firstRow.locator('input').nth(1).fill('15');
  await firstRow.locator('input').nth(1).dispatchEvent('change');
  await page.waitForFunction(() => /^\$\d/.test(document.querySelector('table.usage tbody tr td:last-child')?.textContent || ''));
  if (!(await page.locator('.usage-chart .bar').count())) throw new Error('usage chart is empty');
  await shot(page, '14b-usage');
  step('usage: replies are counted per model, and a price turns tokens into a cost');

  // --- settings ---
  for (const tab of ['preferences', 'terminal', 'security', 'activity']) {
    await page.goto(`${base}/#/settings/${tab}`);
    await page.waitForSelector('.tabs button.active');
    await page.waitForSelector('.card');
    await page.waitForTimeout(150);
    await shot(page, `15-settings-${tab}`);
  }
  const rows = await page.locator('.audit tbody tr').count();
  if (rows < 4) throw new Error('activity log looks empty');
  step('settings screens render; activity log lists the approved and declined commands');

  // --- dark mode ---
  await page.emulateMedia({ colorScheme: 'dark' });
  const chatId = app.store.listConversations().find((c) => c.kind === 'chat' && c.title.startsWith('demo:')).id;
  await page.goto(`${base}/#/chat/${chatId}`);
  await page.waitForSelector('.tool .chip.ok');
  await page.evaluate(() => (document.querySelector('.thread').scrollTop = 0));
  await shot(page, '16-dark');
  step('dark mode');

  // --- phone ---
  const phone = await newPage({ width: 390, height: 844 }, 2);
  await phone.context().addCookies((await page.context().cookies()).map((c) => ({ ...c })));
  await phone.goto(`${base}/#/chat/${chatId}`);
  await phone.waitForSelector('.tool .chip.ok');
  await shot(phone, '17-phone-chat');
  await phone.click('.topbar button');
  await phone.waitForSelector('.shell.drawer');
  await phone.waitForTimeout(250);
  await shot(phone, '18-phone-drawer');
  await phone.click('a[data-nav=terminal]');
  await phone.waitForSelector('.xterm');
  await phone.waitForTimeout(900);
  await shot(phone, '19-phone-terminal');
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) throw new Error('the phone layout scrolls sideways');
  step('phone layout: drawer navigation, no sideways scroll');

  // --- sign out ---
  await page.goto(`${base}/#/settings/security`);
  await page.click('text=Sign out here');
  await page.waitForSelector('.login-card');
  const me = await page.evaluate(() => fetch('/api/settings').then((r) => r.status));
  if (me !== 401) throw new Error('still signed in after sign out');
  step('sign out');

  if (problems.length) {
    console.log('\nBrowser problems:');
    for (const p of [...new Set(problems)]) console.log('  -', p);
    exitCode = 1;
  }
} catch (err) {
  console.error('\nFAILED after:', steps.at(-1) || '(start)');
  console.error(err);
  if (problems.length) console.log([...new Set(problems)].join('\n'));
  exitCode = 1;
  try {
    const pages = browser.contexts().flatMap((c) => c.pages());
    await pages[0]?.screenshot({ path: path.join(shots, 'failure.png') });
  } catch {}
} finally {
  await browser.close();
  await app.close();
  await Promise.all([fakeA.close(), fakeB.close(), fakeC.close(), fakeWeb.close()]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\nScreenshots: ${shots}`);
  process.exit(exitCode);
}
