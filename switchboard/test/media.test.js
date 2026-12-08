import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../server/index.js';
import { resolveHomeVoice } from '../server/engine.js';
import {
  forgetModels,
  generateImage,
  editImage,
  generateVideo,
  listModels,
  pinListedModel,
  prepareMediaRedirect,
  rejectPrivateServiceUrl,
  IMAGE_FAST,
  IMAGE_DETAIL,
  VIDEO_MODEL,
  VIDEO_AUDIO_MODEL,
} from '../server/providers.js';
import { isWorkspaceMediaSrc } from '../public/js/media-src.js';
import { startFakeAnthropic, startFakeChat, tempDir, waitFor } from './helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom')]);

function startMedia() {
  const requests = [];
  const jobs = new Map();
  let n = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const url = req.url.split('?')[0];
    let json = null;
    if (raw.length && (req.headers['content-type'] || '').includes('json')) {
      try {
        json = JSON.parse(raw.toString('utf8'));
      } catch {
        json = null;
      }
    }
    requests.push({ method: req.method, url, raw, json });
    const send = (code, body, type = 'application/json') => {
      const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
      res.writeHead(code, { 'content-type': type, 'content-length': buf.length });
      res.end(buf);
    };
    if (req.method === 'GET' && url.endsWith('/models')) {
      return send(200, {
        data: [
          { id: 'gpt-4o' },
          { id: 'gpt-image-2.6-flare' },
          { id: 'gpt-image-2.6-sunburst' },
          { id: 'grok-imagine-video-1.5' },
          { id: 'gemini-omni-1.2-flash' },
          { id: 'sora-2' },
        ],
      });
    }
    if (req.method === 'POST' && url.endsWith('/images/generations')) return send(200, { data: [{ b64_json: PNG.toString('base64') }], output_format: 'png' });
    if (req.method === 'POST' && url.endsWith('/images/edits')) return send(200, { data: [{ b64_json: PNG.toString('base64') }] });
    if (req.method === 'POST' && url.endsWith('/videos/generations')) {
      const id = `req_${++n}`;
      jobs.set(id, { waits: json?.prompt?.includes('wait') ? 1 : 0, prompt: json?.prompt || '' });
      return send(200, { request_id: id });
    }
    const videoGet = /^\/videos\/(req_\d+)$/.exec(url);
    if (req.method === 'GET' && videoGet) {
      const job = jobs.get(videoGet[1]);
      if (job?.waits > 0) {
        job.waits -= 1;
        return send(200, { status: 'pending' });
      }
      const port = server.address().port;
      const prompt = job?.prompt || '';
      let file = `http://127.0.0.1:${port}/download/clip.mp4`;
      if (prompt.includes('redirect-loopback')) file = `http://127.0.0.1:${port}/download/to-loopback`;
      else if (prompt.includes('redirect-link-local')) file = `http://127.0.0.1:${port}/download/to-link-local`;
      else if (prompt.includes('redirect-lan')) file = `http://127.0.0.1:${port}/download/to-lan`;
      return send(200, { status: 'done', model: 'grok-imagine-video-1.5', video: { url: file, duration: 8 } });
    }
    if (req.method === 'GET' && url === '/download/clip.mp4') return send(200, MP4, 'video/mp4');
    if (req.method === 'GET' && url === '/download/secret') return send(200, Buffer.from('secret-bytes'), 'video/mp4');
    if (req.method === 'GET' && (url === '/download/to-loopback' || url === '/download/to-link-local' || url === '/download/to-lan')) {
      const port = server.address().port;
      const location = {
        '/download/to-loopback': `http://127.0.0.1:${port}/download/secret`,
        '/download/to-link-local': 'http://169.254.169.254/latest/meta-data',
        '/download/to-lan': 'http://10.1.2.3/secret',
      }[url];
      res.writeHead(302, { location, 'content-length': 0 });
      return res.end();
    }
    if (req.method === 'POST' && url.endsWith('/interactions')) {
      if (String(json?.input || '').includes('wait')) return send(200, { id: 'v1_wait', status: 'in_progress', model: json.model });
      return send(200, {
        id: 'v1_clip',
        status: 'completed',
        model: json?.model,
        steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: MP4.toString('base64') }] }],
      });
    }
    if (req.method === 'GET' && url.endsWith('/interactions/v1_wait')) {
      return send(200, {
        id: 'v1_wait',
        status: 'completed',
        model: 'gemini-omni-1.2-flash',
        steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', data: MP4.toString('base64') }] }],
      });
    }
    return send(404, { error: { message: `no ${req.method} ${url}` } });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: () => new Promise((done) => {
          server.closeAllConnections?.();
          server.close(done);
        }),
      });
    });
  });
}

function provider(media, preset, id) {
  const baseUrl = preset === 'gemini' ? `${media.url}/v1beta/openai` : media.url;
  return { id, name: preset, preset, type: preset === 'gemini' ? 'chat' : 'responses', baseUrl, apiKey: 'test-key', extraModels: [] };
}

async function harness(t) {
  const dir = tempDir();
  const claude = await startFakeAnthropic({ models: ['claude-opus-5-5'] });
  const media = await startMedia();
  const app = createApp({ dataDir: dir });
  const stamp = crypto.randomBytes(4).toString('hex');
  const add = (key, fake, type, preset, baseUrl = fake.url) => {
    const row = { id: `p_${key}${stamp}`, name: key, preset, type, baseUrl, apiKey: 'test-key', extraModels: [] };
    app.store.config.providers.push(row);
    return row;
  };
  const providers = {
    claude: add('claude', claude, 'anthropic', 'anthropic'),
    openai: add('openai', media, 'responses', 'openai'),
    xai: add('xai', media, 'responses', 'xai'),
    gemini: add('gemini', media, 'chat', 'gemini', `${media.url}/v1beta/openai`),
  };
  t.after(claude.close);
  t.after(media.close);
  t.after(() => {
    for (const row of Object.values(providers)) forgetModels(row.id);
  });
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const voice = await resolveHomeVoice(app.store);
  const conv = app.engine.createConversation('chat', { model: voice });
  return { app, media, claude, providers, dir, conv };
}

async function sendAndWait(app, conv, text) {
  const run = await app.engine.send(conv, { text });
  const events = [];
  run.subscribe((event) => events.push(event));
  await waitFor(() => run.done, { timeout: 15_000 });
  return events;
}

function savedFile(dir, url) {
  return path.join(dir, 'media', path.basename(url));
}

test('a listed model id wins, and only a dated snapshot stands in for a missing id', () => {
  assert.equal(pinListedModel(['sora-2', IMAGE_FAST, `${IMAGE_FAST}-2026-12-01`], IMAGE_FAST), IMAGE_FAST);
  assert.equal(pinListedModel([`${VIDEO_MODEL}-2026-11-02`, `${VIDEO_MODEL}-2026-12-01`, 'sora-2'], VIDEO_MODEL), `${VIDEO_MODEL}-2026-12-01`);
  assert.equal(pinListedModel([`${VIDEO_MODEL}-lite`, `${VIDEO_MODEL}-2026-11-02`], VIDEO_MODEL), `${VIDEO_MODEL}-2026-11-02`);
  assert.equal(pinListedModel([`${VIDEO_MODEL}-lite`, `${VIDEO_MODEL}-ultra`], VIDEO_MODEL), VIDEO_MODEL);
  assert.equal(pinListedModel([`${VIDEO_MODEL}-lite-2026-12-01`], VIDEO_MODEL), VIDEO_MODEL);
  assert.equal(pinListedModel([`${IMAGE_FAST}.2026-12-01`, `${IMAGE_FAST}-mini`], IMAGE_FAST), `${IMAGE_FAST}.2026-12-01`);
  assert.equal(pinListedModel([], VIDEO_AUDIO_MODEL), VIDEO_AUDIO_MODEL);
  assert.equal(isWorkspaceMediaSrc('/media/med_0123456789abcdef.png'), true);
  assert.equal(isWorkspaceMediaSrc('/media/med_0123456789abcdef.mp4'), true);
  assert.equal(isWorkspaceMediaSrc('https://example.test/media/med_0123456789abcdef.png'), false);
  assert.equal(isWorkspaceMediaSrc('/media/../config.json'), false);
  assert.equal(isWorkspaceMediaSrc('/media/med_0123456789abcdef.png?x=1'), false);
});

test('chat model lists keep image, video, omni and sora ids out, and the media catalog keeps them', async (t) => {
  const fake = await startFakeChat({ models: ['fake-small', 'gpt-image-2.6-flare', 'grok-imagine-video-1.5', 'gemini-omni-1.2-flash', 'sora-2'] });
  t.after(fake.close);
  const row = { id: `p_cat${crypto.randomBytes(3).toString('hex')}`, name: 'Mix', type: 'chat', baseUrl: fake.url, apiKey: 'k', extraModels: ['gpt-image-2.6-sunburst', 'my-private-model'] };
  t.after(() => forgetModels(row.id));
  const result = await listModels(row, { refresh: true });
  assert.deepEqual(result.models.map((m) => m.id), ['fake-small', 'my-private-model']);
  assert.ok(result.catalog.map((m) => m.id).includes('gpt-image-2.6-flare'));
  assert.ok(result.catalog.map((m) => m.id).includes('sora-2'));
  assert.ok(result.catalog.map((m) => m.id).includes('gemini-omni-1.2-flash'));
  assert.ok(result.catalog.map((m) => m.id).includes('gpt-image-2.6-sunburst'));
});

test('images generate on Flare, detail and markup edits on Sunburst, and OpenAI video is refused', async (t) => {
  const media = await startMedia();
  t.after(media.close);
  const openai = provider(media, 'openai', `p_img${crypto.randomBytes(3).toString('hex')}`);
  t.after(() => forgetModels(openai.id));
  const fast = await generateImage({ provider: openai, prompt: 'a red fox' });
  assert.equal(fast.model, IMAGE_FAST);
  assert.equal(fast.ext, 'png');
  assert.ok(fast.bytes.equals(PNG));
  const detail = await generateImage({ provider: openai, prompt: 'a red fox', detail: true });
  assert.equal(detail.model, IMAGE_DETAIL);
  const edited = await editImage({ provider: openai, prompt: 'make the fox blue', image: { bytes: PNG, mime: 'image/png' }, markup: { bytes: PNG, mime: 'image/png' } });
  assert.equal(edited.model, IMAGE_DETAIL);
  const quick = await editImage({ provider: openai, prompt: 'crop tighter', image: { bytes: PNG, mime: 'image/png' } });
  assert.equal(quick.model, IMAGE_FAST);
  const edit = media.requests.filter((r) => r.url.endsWith('/images/edits')).at(-2);
  const body = edit.raw.toString('utf8');
  assert.match(body, /gpt-image-2\.6-sunburst/);
  assert.match(body, /name="markup"/);
  assert.doesNotMatch(body, /name="mask"/);
  assert.equal(media.requests.some((r) => r.url.includes('/videos')), false);
  await assert.rejects(generateVideo({ provider: { ...openai, baseUrl: 'https://api.openai.com/v1' }, prompt: 'a film' }), /retired/);
  assert.equal(media.requests.some((r) => /sora/i.test(r.raw.toString('utf8'))), false);
});

test('silent video is submitted, polled and saved from xAI; audio uses Gemini Omni', async (t) => {
  const media = await startMedia();
  t.after(media.close);
  const xai = provider(media, 'xai', `p_xai${crypto.randomBytes(3).toString('hex')}`);
  const gemini = provider(media, 'gemini', `p_gem${crypto.randomBytes(3).toString('hex')}`);
  t.after(() => {
    forgetModels(xai.id);
    forgetModels(gemini.id);
  });
  const clip = await generateVideo({ provider: xai, prompt: 'wait for the lake', pollMs: 20 });
  assert.equal(clip.model, VIDEO_MODEL);
  assert.equal(clip.ext, 'mp4');
  assert.ok(clip.bytes.equals(MP4));
  assert.equal(media.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/videos/')).length, 2);
  const posted = media.requests.find((r) => r.url.endsWith('/videos/generations')).json;
  assert.equal(posted.model, VIDEO_MODEL);
  assert.equal(posted.aspect_ratio, '16:9');
  assert.equal(posted.duration, 8);

  const voiced = await generateVideo({ provider: gemini, prompt: 'wait for the rain', audio: true, pollMs: 20 });
  assert.equal(voiced.model, VIDEO_AUDIO_MODEL);
  assert.equal(voiced.ext, 'mp4');
  const created = media.requests.find((r) => r.method === 'POST' && r.url.endsWith('/interactions'));
  assert.equal(created.json.model, VIDEO_AUDIO_MODEL);
  assert.equal(created.json.response_format.duration, '8s');
  assert.equal(created.raw.includes('sora'), false);
  assert.equal(media.requests.some((r) => r.url.includes('/v1/videos') && r.json?.model?.includes('sora')), false);
});

test('a thread saves a fast image, a markup edit, a silent clip and a clip with audio', async (t) => {
  const { app, media, claude, dir, conv } = await harness(t);
  await sendAndWait(app, conv, 'picture: a red fox');
  const image = conv.messages.find((m) => m.role === 'tool').results[0];
  assert.equal(image.isError, false);
  assert.equal(image.meta.media.kind, 'image');
  assert.equal(image.meta.media.model, IMAGE_FAST);
  assert.match(image.meta.media.url, /^\/media\/med_[a-z0-9]+\.png$/);
  assert.equal(conv.artifacts.at(-1).kind, 'image');
  assert.equal(conv.artifacts.at(-1).url, image.meta.media.url);
  assert.equal(conv.artifacts.at(-1).id, image.meta.artifactId);
  assert.ok(fs.readFileSync(savedFile(dir, image.meta.media.url)).equals(PNG));
  assert.match(conv.messages.at(-1).content, new RegExp(image.meta.media.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const system = claude.requests.filter((r) => r.method === 'POST').at(-1).body.system;
  assert.match(system, /gpt-image-2\.6-flare/);
  assert.match(system, /gpt-image-2\.6-sunburst/);
  assert.match(system, /grok-imagine-video-1\.5/);
  assert.match(system, /Gemini Omni 1\.2 Flash/);
  assert.match(system, /Do not use Sora/);

  const markupId = 'med_markupoverlay01';
  fs.writeFileSync(path.join(dir, 'media', `${markupId}.png`), PNG);
  await sendAndWait(app, conv, `retouch: ${image.output.match(/Media id: (\S+)/)[1]} shift the light markup:${markupId}`);
  const edit = conv.messages.filter((m) => m.role === 'tool').at(-1).results[0];
  assert.equal(edit.isError, false);
  assert.equal(edit.meta.media.model, IMAGE_DETAIL);
  const editBody = media.requests.filter((r) => r.url.endsWith('/images/edits')).at(-1).raw.toString('utf8');
  assert.match(editBody, /name="markup"/);
  assert.doesNotMatch(editBody, /name="mask"/);

  await sendAndWait(app, conv, 'clip: a quiet lake');
  const silent = conv.messages.filter((m) => m.role === 'tool').at(-1).results[0];
  assert.equal(silent.meta.media.kind, 'video');
  assert.equal(silent.meta.media.model, VIDEO_MODEL);
  assert.equal(conv.artifacts.at(-1).kind, 'video');
  assert.equal(conv.artifacts.at(-1).id, silent.meta.artifactId);
  assert.match(silent.output, /<video src="\/media\/med_[a-z0-9]+\.mp4" controls><\/video>/);
  assert.ok(fs.readFileSync(savedFile(dir, silent.meta.media.url)).equals(MP4));

  await sendAndWait(app, conv, 'clip: rain with audio');
  const voiced = conv.messages.filter((m) => m.role === 'tool').at(-1).results[0];
  assert.equal(voiced.meta.media.model, VIDEO_AUDIO_MODEL);
  assert.ok(media.requests.some((r) => r.method === 'POST' && r.url === '/v1beta/interactions' && r.json?.model === VIDEO_AUDIO_MODEL));
  assert.equal(media.requests.some((r) => /sora/i.test(r.url) || /sora/i.test(r.raw.toString('utf8'))), false);
});

test('image and video tools say which connection is missing', async (t) => {
  const { app, conv } = await harness(t);
  app.store.config.providers = app.store.config.providers.filter((p) => p.preset === 'anthropic');
  await sendAndWait(app, conv, 'picture: a red fox');
  assert.match(conv.messages.find((m) => m.role === 'tool').results[0].output, /OpenAI connection/);
  await sendAndWait(app, conv, 'clip: a quiet lake');
  assert.match(conv.messages.filter((m) => m.role === 'tool').at(-1).results[0].output, /xAI/);
  await sendAndWait(app, conv, 'clip: rain with audio');
  assert.match(conv.messages.filter((m) => m.role === 'tool').at(-1).results[0].output, /Gemini/);
});

test('saved media is served only to a signed-in browser', async (t) => {
  const dir = tempDir();
  const app = createApp({ dataDir: dir });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(dir, 'media'));
  const name = 'med_0123456789abcdef.png';
  fs.writeFileSync(path.join(dir, 'media', name), PNG);
  const open = await fetch(`${base}/media/${name}`);
  assert.equal(open.status, 401);
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: app.auth.firstRunPassword }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const authed = await fetch(`${base}/media/${name}`, { headers: { cookie } });
  assert.equal(authed.status, 200);
  assert.equal(authed.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await authed.arrayBuffer()).equals(PNG));
  const range = await fetch(`${base}/media/${name}`, { headers: { cookie, range: 'bytes=0-3' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('content-type'), 'image/png');
  assert.equal((await range.arrayBuffer()).byteLength, 4);
  const videoName = 'med_0123456789abcdef.mp4';
  fs.writeFileSync(path.join(dir, 'media', videoName), MP4);
  const video = await fetch(`${base}/media/${videoName}`, { headers: { cookie } });
  assert.equal(video.status, 200);
  assert.equal(video.headers.get('content-type'), 'video/mp4');
  assert.equal(video.headers.get('cache-control'), 'private');
  assert.equal(video.headers.get('accept-ranges'), 'bytes');
  assert.ok(Buffer.from(await video.arrayBuffer()).equals(MP4));
  const videoRange = await fetch(`${base}/media/${videoName}`, { headers: { cookie, range: 'bytes=4-7' } });
  assert.equal(videoRange.status, 206);
  assert.equal(videoRange.headers.get('cache-control'), 'private');
  assert.equal(videoRange.headers.get('content-range'), `bytes 4-7/${MP4.length}`);
  assert.equal((await videoRange.arrayBuffer()).byteLength, 4);
  assert.equal(authed.headers.get('cache-control'), 'private, no-store');
  assert.equal(range.headers.get('cache-control'), 'private, no-store');
  const escaped = await fetch(`${base}/media/../config.json`, { headers: { cookie } });
  assert.notEqual(escaped.headers.get('content-type'), 'application/json');
  const text = await escaped.text();
  assert.doesNotMatch(text, /scrypt\$/);
  assert.equal((await fetch(`${base}/media/not-a-file.png`, { headers: { cookie } })).status, 404);
});

test('a video download does not follow a private redirect or carry the api key downhill', async (t) => {
  const media = await startMedia();
  t.after(media.close);
  const xai = provider(media, 'xai', `p_redir${crypto.randomBytes(3).toString('hex')}`);
  t.after(() => forgetModels(xai.id));
  const refuse = async (prompt) => {
    await assert.rejects(
      generateVideo({ provider: xai, prompt, pollMs: 0, signal: AbortSignal.timeout(3000) }),
      /private address/,
    );
  };
  await refuse('redirect-loopback');
  await refuse('redirect-link-local');
  await refuse('redirect-lan');
  assert.equal(media.requests.some((r) => r.url === '/download/secret'), false);
  assert.equal(media.requests.some((r) => r.url === '/latest/meta-data'), false);

  const noDns = async () => {
    throw new Error('dns should not run for an address');
  };
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://127.0.0.1/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://2130706433/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://169.254.169.254/latest', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://10.0.0.8/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://192.168.1.20/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://172.16.5.5/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://[::1]/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://[fe80::1]/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://[fd00::1]/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://[::ffff:10.1.2.3]/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'http://localhost/x', { lookup: noDns }), /private address/);
  await assert.rejects(prepareMediaRedirect('https://8.8.8.8/a', 'file:///etc/passwd', { lookup: noDns }), /unsupported/);
  const outside = await prepareMediaRedirect('https://8.8.8.8/a', 'https://172.32.0.1/b', { lookup: noDns });
  assert.equal(outside.forwardHeaders, false);
  const same = await prepareMediaRedirect('https://8.8.8.8/a', 'https://8.8.8.8/b', { lookup: noDns });
  assert.equal(same.forwardHeaders, true);
  const downgrade = await prepareMediaRedirect('https://8.8.8.8/a', 'http://8.8.8.8/b', { lookup: noDns });
  assert.equal(downgrade.forwardHeaders, false);
  const otherPort = await prepareMediaRedirect('https://8.8.8.8/a', 'https://8.8.8.8:8443/b', { lookup: noDns });
  assert.equal(otherPort.forwardHeaders, false);

  const lookup = async () => [{ address: '8.8.8.8', family: 4 }];
  const kept = await prepareMediaRedirect('https://cdn.example/a', 'https://cdn.example/b', { lookup });
  assert.equal(kept.forwardHeaders, true);
  const clear = await prepareMediaRedirect('https://cdn.example/a', 'http://cdn.example/b', { lookup });
  assert.equal(clear.forwardHeaders, false);
  const otherHost = await prepareMediaRedirect('https://api.x.ai/a', 'https://cdn.example/b', { lookup });
  assert.equal(otherHost.forwardHeaders, false);
  await assert.rejects(
    prepareMediaRedirect('https://cdn.example/a', 'https://files.example/b', {
      lookup: async () => [{ address: '8.8.8.8', family: 4 }, { address: '169.254.169.254', family: 4 }],
    }),
    /private address/,
  );
});

test('a hosted service address cannot point at a private or link-local network', async () => {
  const noDns = async () => {
    throw new Error('dns should not run for an address');
  };
  for (const url of [
    'http://10.0.0.8/v1',
    'http://169.254.169.254/latest',
    'http://100.64.0.1/v1',
    'http://100.127.255.255/latest',
    'http://224.0.0.1/v1',
    'http://255.255.255.255/v1',
    'http://[fe80::1]/v1',
    'http://[ff02::1]/v1',
    'http://[::ffff:100.64.0.1]/v1',
    'http://localhost:11434/v1',
    'http://127.0.0.1:9/v1',
  ]) {
    await assert.rejects(rejectPrivateServiceUrl(url, { hosted: true, lookup: noDns }), /private or link-local/);
  }
  await assert.rejects(
    rejectPrivateServiceUrl('https://models.example/v1', {
      hosted: true,
      lookup: async () => [{ address: '10.1.2.3', family: 4 }],
    }),
    /private or link-local/,
  );
  const pinned = await rejectPrivateServiceUrl('https://8.8.8.8/v1', { hosted: true, lookup: noDns });
  assert.equal(pinned.address, '8.8.8.8');
  await rejectPrivateServiceUrl('http://100.63.255.255/v1', { hosted: true, lookup: noDns });
  await rejectPrivateServiceUrl('http://100.128.0.1/v1', { hosted: true, lookup: noDns });
  await rejectPrivateServiceUrl('http://223.255.255.255/v1', { hosted: true, lookup: noDns });
  await rejectPrivateServiceUrl('http://127.0.0.1:11434/v1', { hosted: false, lookup: noDns });
  await rejectPrivateServiceUrl('http://100.64.0.1/v1', { hosted: false, lookup: noDns });
  await rejectPrivateServiceUrl('', { hosted: true, lookup: noDns });
});
