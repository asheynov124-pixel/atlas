// Sanctum photo editor. Light, color, detail, crop and filters all run on this phone.
// The optional AI fixes send one chosen photo to a provider the user picked, after asking.
import * as E from './photo-engine.js';

const PREVIEW_MAX = 1280;
const EXPORT_MAX = 4032;

const TOOLS = [
  ['auto', 'Auto'],
  ['light', 'Light'],
  ['color', 'Color'],
  ['detail', 'Detail'],
  ['crop', 'Crop'],
  ['filters', 'Filters'],
  ['ai', 'AI Fix'],
];

const SLIDERS = {
  light: [
    ['exposure', 'Exposure', -100, 100],
    ['brightness', 'Brightness', -100, 100],
    ['contrast', 'Contrast', -100, 100],
    ['highlights', 'Highlights', -100, 100],
    ['shadows', 'Shadows', -100, 100],
  ],
  color: [
    ['warmth', 'Warmth', -100, 100],
    ['tint', 'Tint', -100, 100],
    ['saturation', 'Saturation', -100, 100],
    ['vibrance', 'Vibrance', -100, 100],
    ['vignette', 'Vignette', 0, 100],
  ],
  detail: [
    ['sharpen', 'Sharpen', 0, 100],
    ['clarity', 'Clarity', -100, 100],
    ['denoise', 'Noise reduction', 0, 100],
  ],
};

const ASPECTS = [['Original', 0], ['Square', 1], ['4:5', 4 / 5], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16]];

const AI_FIXES = [
  ['Fix blur', 'Sharpen this photo and remove motion and focus blur. Keep the people, faces, colors and composition exactly the same. Photorealistic, no artistic changes.'],
  ['Fix lighting', 'Correct the lighting of this photo: balanced exposure, recover shadows and highlights, natural white balance. Keep everything else exactly the same. Photorealistic.'],
  ['Remove noise', 'Remove grain and digital noise from this photo while keeping fine detail and sharp edges. Keep everything else exactly the same. Photorealistic.'],
  ['Restore old photo', 'Restore this old photograph: remove scratches, dust and fading, fix the colors and sharpen gently. Keep the people and faces exactly as they are. Photorealistic.'],
];

async function decode(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close && bmp.close() };
  } catch {
    const url = URL.createObjectURL(blob);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This photo format can’t be edited here.'));
      i.src = url;
    });
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  }
}

const toBlob = (canvas, q = 0.92) => new Promise((resolve, reject) =>
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save the photo.'))), 'image/jpeg', q));

const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// ctx: { V, h, icon, toast, sheet, confirmSheet, progressSheet, storeFile, settings, onLock, onDone }
export async function openEditor(meta, ctx) {
  const { h, icon, toast, V } = ctx;
  let params = { ...E.DEFAULTS };
  let autoOn = false;
  let auto = null;
  let image = null;          // decoded source
  let base = null;           // ImageData after geometry, preview size
  let rendered = null;       // ImageData after edits
  let pending = false;
  let tool = 'auto';
  let closed = false;
  const history = [];        // undo stack of {params, autoOn, image, auto}: an AI fix is undoable like a slider
  let original = null;       // the photo as it was opened
  const images = new Set();  // every decoded picture, closed together when the editor closes

  const canvas = h('canvas', { class: 'ed-canvas', 'aria-label': 'Photo being edited' });
  const cctx = canvas.getContext('2d');
  const hint = h('div', { class: 'ed-hint', text: 'Hold the photo to compare with the original' });
  const stage = h('div', { class: 'ed-stage' }, h('div', { class: 'spinner' }));
  const panel = h('div', { class: 'ed-panel' });
  const tabs = h('div', { class: 'ed-tabs' });
  const undoBtn = h('button', { class: 'iconbtn', 'aria-label': 'Undo', disabled: true, onclick: undo }, icon('undo'));
  const saveBtn = h('button', { class: 'pill gold', text: 'Save', disabled: true, onclick: saveFlow });
  const root = h('div', { class: 'editor', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'ed-top' },
      h('button', { class: 'link', text: 'Cancel', onclick: cancel }),
      undoBtn,
      saveBtn),
    stage, panel, tabs);
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('open'));
  const offLock = ctx.onLock(() => close(true));

  function close(silent, result) {
    if (closed) return;
    closed = true;
    offLock();
    for (const im of images) im.close();
    images.clear();
    root.classList.remove('open');
    setTimeout(() => root.remove(), 220);
    if (!silent) ctx.onDone(result || null);
  }

  function dirty() { return (original && image !== original) || autoOn || !E.isIdentity(params, false) || params.rotate || params.flip || params.aspect; }

  async function cancel() {
    if (dirty()) {
      const yes = await ctx.confirmSheet({ title: 'Discard your edits?', action: 'Discard', destructive: true });
      if (!yes) return;
    }
    close(false);
  }

  function snapshot() {
    history.push({ params: { ...params }, autoOn, image, auto });
    if (history.length > 40) { history.shift(); prune(); }
    undoBtn.disabled = false;
  }

  // Close pictures nothing can return to any more (undone or aged-out AI results).
  function prune() {
    for (const im of [...images]) {
      if (im === image || im === original || history.some((e) => e.image === im)) continue;
      im.close();
      images.delete(im);
    }
  }

  function undo() {
    const last = history.pop();
    if (!last) return;
    const geoChanged = last.image !== image || last.params.rotate !== params.rotate || last.params.flip !== params.flip || last.params.aspect !== params.aspect;
    params = last.params;
    autoOn = last.autoOn;
    image = last.image;
    auto = last.auto;
    prune();
    undoBtn.disabled = history.length === 0;
    if (geoChanged) rebuildBase(); else schedule();
    paintPanel();
  }

  function rebuildBase() {
    const g = E.geometry(image.src, image.w, image.h, params, PREVIEW_MAX);
    base = g.getContext('2d').getImageData(0, 0, g.width, g.height);
    canvas.width = g.width;
    canvas.height = g.height;
    schedule();
  }

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (closed || !base) return;
      rendered = E.isIdentity(params, autoOn) ? base : E.render(base, params, autoOn ? auto : null);
      cctx.putImageData(rendered, 0, 0);
      saveBtn.disabled = !dirty();
    });
  }

  // Hold to compare
  const showOriginal = (on) => { if (base && rendered) cctx.putImageData(on ? base : rendered, 0, 0); hint.classList.toggle('on', on); };
  canvas.addEventListener('pointerdown', () => showOriginal(true));
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => canvas.addEventListener(ev, () => showOriginal(false)));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function slider(key, label, min, max) {
    const value = h('span', { class: 'ed-val', text: String(params[key]) });
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(params[key]), 'aria-label': label });
    let started = false;
    input.addEventListener('pointerdown', () => { if (!started) { snapshot(); started = true; } });
    input.addEventListener('input', () => {
      if (!started) { snapshot(); started = true; }
      params[key] = Number(input.value);
      value.textContent = String(params[key]);
      schedule();
    });
    input.addEventListener('change', () => { started = false; });
    const reset = () => { snapshot(); params[key] = 0; input.value = '0'; value.textContent = '0'; schedule(); };
    return h('div', { class: 'ed-row' },
      h('label', { class: 'ed-label', ondblclick: reset }, label, value),
      input);
  }

  function paintTabs() {
    tabs.replaceChildren(...TOOLS.map(([id, name]) => h('button', {
      class: 'ed-tab' + (tool === id ? ' on' : ''), text: name, onclick: () => { tool = id; paintTabs(); paintPanel(); },
    })));
  }

  function paintPanel() {
    if (tool === 'auto') {
      panel.replaceChildren(h('div', { class: 'ed-center' },
        h('button', {
          class: 'ed-auto' + (autoOn ? ' on' : ''), onclick: () => {
            snapshot();
            autoOn = !autoOn;
            if (autoOn) {
              for (const [k, v] of Object.entries(auto.suggest)) if (params[k] === 0) params[k] = v;
            } else {
              for (const [k, v] of Object.entries(auto.suggest)) if (params[k] === v) params[k] = 0;
            }
            schedule();
            paintPanel();
          },
        }, icon('wand'), h('span', { text: autoOn ? 'Auto Enhance is on' : 'Auto Enhance' })),
        h('p', { class: 'muted small', text: 'One tap balances light and color, lifts shadows, and sharpens. Everything happens on this phone.' })));
    } else if (SLIDERS[tool]) {
      panel.replaceChildren(h('div', { class: 'ed-sliders' }, ...SLIDERS[tool].map((s) => slider(...s))));
    } else if (tool === 'crop') {
      const geo = (fn) => () => { snapshot(); fn(); rebuildBase(); paintPanel(); };
      panel.replaceChildren(h('div', { class: 'ed-crop' },
        h('div', { class: 'ed-chips' }, ...ASPECTS.map(([name, a]) => h('button', {
          class: 'chip' + (params.aspect === a ? ' on' : ''), text: name, onclick: geo(() => { params.aspect = a; }),
        }))),
        h('div', { class: 'ed-chips' },
          h('button', { class: 'chip', onclick: geo(() => { params.rotate = (params.rotate + 270) % 360; }) }, icon('rotate', 'tiny'), ' Rotate'),
          h('button', { class: 'chip' + (params.flip ? ' on' : ''), onclick: geo(() => { params.flip = !params.flip; }) }, icon('flip', 'tiny'), ' Flip'))));
    } else if (tool === 'filters') {
      panel.replaceChildren(h('div', { class: 'ed-filters' }, ...E.FILTERS.map((f) => h('button', {
        class: 'ed-filter' + (params.filter === f.id ? ' on' : ''), onclick: () => { snapshot(); params.filter = f.id; schedule(); paintPanel(); },
      }, h('span', { class: 'ed-swatch ' + f.id }), h('span', { text: f.name })))));
    } else if (tool === 'ai') {
      paintAI();
    }
  }

  function aiProviders() {
    const keys = ctx.settings().keys || {};
    return [['gemini', 'Gemini'], ['openai', 'OpenAI']].filter(([id]) => keys[id]);
  }

  function paintAI() {
    const providers = aiProviders();
    if (!providers.length) {
      panel.replaceChildren(h('div', { class: 'ed-center' },
        h('p', { class: 'muted', text: 'AI fixes can rebuild detail the phone alone can’t, like real blur. They need your own Gemini or OpenAI key: add one in Settings → AI Studio keys.' }),
        h('p', { class: 'muted small', text: 'Tip: Detail → Sharpen and Light → Shadows fix most photos without anything leaving your phone.' })));
      return;
    }
    let provider = providers[0][0];
    const seg = h('div', { class: 'segmented two' });
    const paintSeg = () => seg.replaceChildren(...providers.map(([id, name]) => h('button', {
      class: id === provider ? 'on' : '', text: name, onclick: () => { provider = id; paintSeg(); },
    })));
    paintSeg();
    const custom = h('input', { class: 'field small', placeholder: 'Or describe a fix… “brighten her face”' });
    panel.replaceChildren(h('div', { class: 'ed-ai' },
      providers.length > 1 ? seg : null,
      h('div', { class: 'ed-chips wrap' }, ...AI_FIXES.map(([name, prompt]) =>
        h('button', { class: 'chip', text: name, onclick: () => runAI(provider, prompt, name) }))),
      h('div', { class: 'ed-row inline' }, custom,
        h('button', {
          class: 'pill', text: 'Go', onclick: () => {
            const t = custom.value.trim();
            if (t) runAI(provider, `${t}. Keep everything else in the photo the same. Photorealistic.`, 'Your fix');
          },
        })),
      h('p', { class: 'muted small', text: 'Only this one photo is sent, and only when you tap. Nothing else leaves your phone.' })));
  }

  async function finalCanvas(maxSide) {
    const g = E.geometry(image.src, image.w, image.h, params, maxSide);
    if (E.isIdentity(params, autoOn)) return g;
    const g2 = g.getContext('2d');
    const data = g2.getImageData(0, 0, g.width, g.height);
    const out = E.render(data, params, autoOn ? auto : null);
    g2.putImageData(out, 0, 0);
    return g;
  }

  async function runAI(provider, prompt, label) {
    const name = provider === 'gemini' ? 'Gemini' : 'OpenAI';
    const yes = await ctx.confirmSheet({
      title: `Send this photo to ${name}?`,
      message: `${label}: ${name} receives this one photo to fix it. Nothing else leaves your phone. The result comes back here for you to keep or discard.`,
      action: 'Send and fix',
    });
    if (!yes) return;
    const p = ctx.progressSheet(`${label}…`);
    p.set(0.15, `Asking ${name}. This can take up to a minute.`);
    try {
      const c = await finalCanvas(2048);
      const jpeg = await toBlob(c, 0.9);
      const result = await aiEdit(provider, jpeg, prompt, ctx.settings());
      if (closed || !V.isUnlocked()) return;
      p.set(0.9, 'Applying');
      const next = await decode(result);
      if (closed) { next.close(); return; }
      snapshot(); // remember the photo before the fix, so Undo brings it back (before adding the new one, so pruning can't close it)
      images.add(next);
      image = next;
      prune();
      params = { ...E.DEFAULTS };
      autoOn = false;
      auto = E.analyze(sampleOf(image));
      rebuildBase();
      tool = 'light';
      paintTabs();
      paintPanel();
      saveBtn.disabled = false;
      p.close();
      toast(`${label} done. Keep editing, or Save.`);
    } catch (e) {
      p.close();
      toast(e.message || 'The AI fix did not work.');
    }
  }

  async function saveFlow() {
    const choice = await new Promise((resolve) => {
      let picked = false;
      const pick = (v) => { picked = true; resolve(v); closeSheet(); };
      const closeSheet = ctx.sheet(h('div', { class: 'sheet-body center' },
        h('h3', { text: 'Save your edit' }),
        h('button', { class: 'btn primary wide', text: 'Save as a copy', onclick: () => pick('copy') }),
        h('button', { class: 'btn ghost wide', text: 'Replace the original', onclick: () => pick('replace') }),
        h('button', { class: 'btn ghost', text: 'Cancel', onclick: () => pick(null) })),
      { onClose: () => { if (!picked) resolve(null); } });
    });
    if (!choice) return;
    const p = ctx.progressSheet('Sealing your edit');
    p.set(0.2, 'Working at full size');
    await frame();
    try {
      const c = await finalCanvas(EXPORT_MAX);
      p.set(0.7, 'Encrypting');
      const blob = await toBlob(c);
      const base = (meta.name || 'Photo').replace(/\.[^.]+$/, '');
      const file = new File([blob], `${base} edited.jpg`, { type: 'image/jpeg', lastModified: meta.taken || Date.now() });
      const saved = await ctx.storeFile(file, {
        taken: meta.taken || meta.added, albums: [...(meta.albums || [])], fav: !!meta.fav,
        editedFrom: meta.id, source: meta.source,
      });
      if (choice === 'replace') await ctx.removeItem(meta);
      p.close();
      toast(choice === 'replace' ? 'Saved. The original was replaced.' : 'Saved as a copy. The original is untouched.');
      close(false, saved);
    } catch (e) {
      p.close();
      toast('Could not save: ' + e.message);
    }
  }

  function sampleOf(img) {
    const g = E.geometry(img.src, img.w, img.h, E.DEFAULTS, 512);
    return g.getContext('2d').getImageData(0, 0, g.width, g.height);
  }

  // ---- start ---- (tools appear only once the photo is ready)
  try {
    const blob = await V.itemBlob(meta);
    if (closed) return;
    image = await decode(blob);
    if (closed) { image.close(); return; }
    original = image;
    images.add(image);
    auto = E.analyze(sampleOf(image));
    stage.replaceChildren(canvas, hint);
    rebuildBase();
    paintTabs();
    paintPanel();
  } catch (e) {
    stage.replaceChildren(h('p', { class: 'muted pad', text: 'Could not open this photo: ' + e.message }));
  }
}

// ---------- AI edit with the user's own key ----------

function b64(buf) {
  let s = '';
  const u = new Uint8Array(buf);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

function unb64(str) {
  const s = atob(str);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

async function aiEdit(provider, jpeg, prompt, settings) {
  const key = (settings.keys || {})[provider];
  const models = settings.models || {};
  let res;
  try {
    if (provider === 'openai') {
      const form = new FormData();
      form.append('model', models.openai || 'gpt-image-2.6-flare');
      form.append('prompt', prompt);
      form.append('image', new File([jpeg], 'photo.jpg', { type: 'image/jpeg' }));
      res = await fetch('https://api.openai.com/v1/images/edits', {
        method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form,
      });
    } else {
      const model = models.gemini || 'gemini-3.1-flash-image';
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ inlineData: { mimeType: 'image/jpeg', data: b64(await jpeg.arrayBuffer()) } }, { text: prompt }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        }),
      });
    }
  } catch {
    throw new Error('Could not reach the AI service. Check your connection.');
  }
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = body && body.error && (body.error.message || body.error);
    throw new Error(`${provider === 'openai' ? 'OpenAI' : 'Gemini'}: ${typeof msg === 'string' ? msg : 'request failed'} (${res.status})`);
  }
  let data = null;
  if (provider === 'openai') {
    data = ((body.data || [])[0] || {}).b64_json;
  } else {
    const parts = (((body.candidates || [])[0] || {}).content || {}).parts || [];
    const part = parts.find((x) => x.inlineData || x.inline_data);
    data = part && (part.inlineData || part.inline_data).data;
  }
  if (!data) throw new Error('The AI sent back no photo. Try a different fix.');
  return new Blob([unb64(data)], { type: 'image/png' });
}
