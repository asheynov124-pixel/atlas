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
  ['erase', 'Erase'],
  ['focus', 'Focus'],
  ['crop', 'Crop'],
  ['filters', 'Filters'],
  ['restyle', 'Restyle'],
  ['ai', 'AI Fix'],
];

const STYLES = [
  ['Oil painting', 'Repaint this photo as a rich classical oil painting with visible brush strokes and warm gallery lighting. Keep the composition, people and their likeness.'],
  ['Watercolor', 'Turn this photo into a delicate watercolor painting on textured paper, soft washes and gentle bleeding edges. Keep the composition and the people recognisable.'],
  ['Pencil sketch', 'Turn this photo into a detailed graphite pencil sketch with careful shading on cream paper. Keep the composition and likeness.'],
  ['Anime', 'Redraw this photo as a hand-drawn anime film frame with clean line art, soft cel shading and luminous skies. Keep the composition and make the people recognisable.'],
  ['3D animated', 'Re-render this photo as a frame from a modern 3D animated feature film: soft global illumination, expressive but recognisable characters. Keep the composition.'],
  ['Film still', 'Make this photo look like a still from a 35mm cinema film: anamorphic feel, gentle grain, filmic color grade, shallow depth of field. Keep everything in place.'],
  ['1970s', 'Make this photo look like a faded 1970s film print: warm cast, soft contrast, light grain and slightly rounded vignette. Keep everything else the same.'],
  ['Comic book', 'Redraw this photo as a bold comic book panel with inked outlines, halftone dots and punchy flat colors. Keep the composition and likeness.'],
  ['Neon noir', 'Restyle this photo as a moody neon-noir scene: deep shadows, wet reflections, magenta and cyan neon light. Keep the people and composition.'],
  ['Marble statue', 'Turn the people in this photo into polished white marble statues in a classical gallery, keeping their poses and likeness.'],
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
  ['Blur background', 'Keep the main subject perfectly sharp and blur the background like a portrait lens at f/1.8 with soft natural bokeh. Do not change the subject at all. Photorealistic.'],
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
  const overlay = h('canvas', { class: 'ed-overlay', 'aria-hidden': 'true' }); // brush marks for Erase and Focus
  const octx = overlay.getContext('2d');
  let brush = 34;            // brush size in screen points
  let marked = false;        // anything painted on the overlay
  let focus = { mode: 'radial', x: 0.5, y: 0.5, size: 40, strength: 60 };
  let focusPreview = null;   // cached keep-mask for the live preview
  const hint = h('div', { class: 'ed-hint', text: 'Hold the photo to compare with the original' });
  const stage = h('div', { class: 'ed-stage' }, h('div', { class: 'spinner' }));
  const wrap = h('div', { class: 'ed-wrap' }, canvas, overlay);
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
    window.removeEventListener('resize', fitCanvas);
    root.classList.remove('open');
    setTimeout(() => root.remove(), 220);
    if (!silent) ctx.onDone(result || null);
  }

  // On the Focus tab the blur shows live before Apply; Save keeps exactly what is on screen.
  const focusShowing = () => tool === 'focus' && (focus.mode === 'radial' || marked);
  function dirty() { return (original && image !== original) || autoOn || focusShowing() || !E.isIdentity(params, false) || params.rotate || params.flip || params.aspect; }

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
    overlay.width = g.width;
    overlay.height = g.height;
    marked = false;
    focusPreview = null;
    fitCanvas();
    schedule();
  }

  // Size the photo to the stage by hand so the brush layer sits exactly on top of it.
  function fitCanvas() {
    if (!canvas.width) return;
    const bw = stage.clientWidth - 24, bh = stage.clientHeight - 16;
    if (bw <= 0 || bh <= 0) return;
    const k = Math.min(bw / canvas.width, bh / canvas.height);
    const cw = Math.floor(canvas.width * k), ch = Math.floor(canvas.height * k);
    for (const el of [canvas, overlay, wrap]) { el.style.width = cw + 'px'; el.style.height = ch + 'px'; }
    if (tool === 'focus' && focus.mode === 'radial') drawFocusRing();
  }
  window.addEventListener('resize', fitCanvas);

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (closed || !base) return;
      rendered = E.isIdentity(params, autoOn) ? base : E.render(base, params, autoOn ? auto : null);
      cctx.putImageData(tool === 'focus' ? focusFrame(rendered) : rendered, 0, 0);
      saveBtn.disabled = !dirty();
    });
  }

  // Hold to compare
  const showOriginal = (on) => { if (base && rendered) cctx.putImageData(on ? base : rendered, 0, 0); hint.classList.toggle('on', on); };
  canvas.addEventListener('pointerdown', () => { if (!painting()) showOriginal(true); });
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
      class: 'ed-tab' + (tool === id ? ' on' : ''), text: name, onclick: () => {
        const was = tool;
        tool = id;
        if (was !== id && (was === 'erase' || was === 'focus' || id === 'erase' || id === 'focus')) clearMarks();
        paintTabs(); paintPanel(); schedule();
      },
    })));
  }

  // ---------- brush layer (Erase, Focus) ----------

  const painting = () => tool === 'erase' || tool === 'focus';
  function clearMarks() {
    octx.clearRect(0, 0, overlay.width, overlay.height);
    marked = false;
    focusPreview = null;
    overlay.classList.toggle('live', painting());
    overlay.classList.toggle('erase', tool === 'erase');
    if (tool === 'focus' && focus.mode === 'radial') drawFocusRing();
    paintMarkButtons();
  }
  let paintMarkButtons = () => {};
  let last = null;
  const toCanvas = (e) => {
    const r = overlay.getBoundingClientRect();
    return { x: (e.clientX - r.left) * overlay.width / r.width, y: (e.clientY - r.top) * overlay.height / r.height, k: overlay.width / r.width };
  };
  overlay.addEventListener('pointerdown', (e) => {
    if (!painting()) return;
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    const p = toCanvas(e);
    if (tool === 'focus' && focus.mode === 'radial') { setFocusPoint(p); last = 'drag'; return; }
    last = p;
    stroke(p, p);
  });
  overlay.addEventListener('pointermove', (e) => {
    if (!last) return;
    const p = toCanvas(e);
    if (last === 'drag') { setFocusPoint(p); return; }
    stroke(last, p);
    last = p;
  });
  const endStroke = () => {
    if (!last) return;
    const wasDrag = last === 'drag';
    last = null;
    if (!wasDrag) { marked = true; focusPreview = null; paintMarkButtons(); if (tool === 'focus') schedule(); }
  };
  overlay.addEventListener('pointerup', endStroke);
  overlay.addEventListener('pointercancel', endStroke);
  function stroke(a, b) {
    octx.strokeStyle = tool === 'erase' ? '#ff4a3d' : '#cfae74';
    octx.fillStyle = octx.strokeStyle;
    octx.lineCap = 'round';
    octx.lineJoin = 'round';
    octx.lineWidth = brush * b.k;
    octx.beginPath();
    octx.moveTo(a.x, a.y);
    octx.lineTo(b.x + 0.01, b.y);
    octx.stroke();
  }
  function setFocusPoint(p) {
    focus.x = p.x / overlay.width;
    focus.y = p.y / overlay.height;
    focusPreview = null;
    drawFocusRing();
    schedule();
  }
  function drawFocusRing() {
    octx.clearRect(0, 0, overlay.width, overlay.height);
    const m = Math.min(overlay.width, overlay.height);
    const r = Math.max(6, (focus.size / 100) * 0.55 * m);
    octx.strokeStyle = '#cfae74';
    octx.lineWidth = Math.max(1.5, m / 300);
    octx.setLineDash([m / 60, m / 90]);
    octx.beginPath();
    octx.ellipse(focus.x * overlay.width, focus.y * overlay.height, r, r / 0.85, 0, 0, Math.PI * 2);
    octx.stroke();
    octx.setLineDash([]);
  }

  // The brush layer's marks as a 0/1 mask at any size.
  function maskAt(w, h0, sx, sy, sw, sh, grow) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h0;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.drawImage(overlay, sx, sy, sw, sh, 0, 0, w, h0);
    const a = g.getImageData(0, 0, w, h0).data;
    const m = new Uint8Array(w * h0);
    for (let i = 0; i < w * h0; i++) m[i] = a[i * 4 + 3] > 20 ? 1 : 0;
    if (!grow) return m;
    // grow by a few pixels so the edges of what was painted are replaced too
    let cur = m;
    for (let g2 = 0; g2 < grow; g2++) {
      const nx = new Uint8Array(cur);
      for (let y = 0; y < h0; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (cur[i]) continue;
          if ((x > 0 && cur[i - 1]) || (x < w - 1 && cur[i + 1]) || (y > 0 && cur[i - w]) || (y < h0 - 1 && cur[i + w])) nx[i] = 1;
        }
      }
      cur = nx;
    }
    return cur;
  }

  // ---------- focus ----------

  function keepMask(w, h0) {
    if (focus.mode === 'radial') return E.radialKeep(w, h0, focus.x, focus.y, focus.size);
    if (!marked) return null;
    // painted subject: soften the edge of the brushed area
    const c = document.createElement('canvas');
    c.width = w; c.height = h0;
    const g = c.getContext('2d');
    g.drawImage(overlay, 0, 0, w, h0);
    const img = g.getImageData(0, 0, w, h0);
    const r = Math.max(2, Math.round(Math.min(w, h0) / 70));
    const soft = E.boxBlur(E.boxBlur(img.data.map((v, i) => (i % 4 === 3 ? 255 : img.data[i - (i % 4) + 3])), w, h0, r), w, h0, r);
    const keep = new Float32Array(w * h0);
    for (let i = 0; i < w * h0; i++) keep[i] = soft[i * 4] / 255;
    return keep;
  }
  const focusRadius = (w, h0) => (focus.strength / 100) * Math.min(w, h0) * 0.045;
  function focusFrame(img) {
    if (!focusPreview) focusPreview = keepMask(img.width, img.height);
    if (!focusPreview) return img;
    return E.focusBlur(img, focusPreview, focusRadius(img.width, img.height));
  }

  // ---------- baking a pixel change into a new picture ----------

  // Runs fn on the full-size photo (geometry applied, light and color still live), then makes
  // the result the new picture. Crop, rotate and flip are baked in; Undo brings everything back.
  async function bake(label, fn) {
    const p = ctx.progressSheet(label);
    p.set(0.05, 'Working at full size, on this phone');
    await frame();
    try {
      const geo = { ...E.DEFAULTS, rotate: params.rotate, flip: params.flip, aspect: params.aspect };
      const g = E.geometry(image.src, image.w, image.h, geo, EXPORT_MAX);
      const gc = g.getContext('2d', { willReadFrequently: true });
      await fn(g, gc, g.width / overlay.width, (f, t) => { p.set(0.05 + f * 0.85, t); return frame(); });
      if (closed) return false;
      const bmp = await createImageBitmap(g);
      const next = { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close && bmp.close() };
      snapshot();
      images.add(next);
      image = next;
      prune();
      params.rotate = 0; params.flip = false; params.aspect = 0;
      auto = E.analyze(sampleOf(image));
      rebuildBase();
      p.close();
      return true;
    } catch (e) {
      p.close();
      toast('That did not work: ' + (e.message || e));
      return false;
    }
  }

  async function eraseNow() {
    if (!marked) { toast('Paint over what you want gone first.'); return; }
    // the painted area plus generous surroundings to borrow texture from
    const a = octx.getImageData(0, 0, overlay.width, overlay.height).data;
    let x0 = overlay.width, y0 = overlay.height, x1 = -1, y1 = -1;
    for (let y = 0; y < overlay.height; y++) {
      for (let x = 0; x < overlay.width; x++) {
        if (a[(y * overlay.width + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) { toast('Paint over what you want gone first.'); return; }
    const pad = Math.max(24, Math.round(Math.max(x1 - x0, y1 - y0) * 0.8));
    const px0 = Math.max(0, x0 - pad), py0 = Math.max(0, y0 - pad);
    const px1 = Math.min(overlay.width - 1, x1 + pad), py1 = Math.min(overlay.height - 1, y1 + pad);
    const ok = await bake('Erasing', async (g, gc, k, step) => {
      const rx = Math.round(px0 * k), ry = Math.round(py0 * k);
      const rw = Math.min(g.width - rx, Math.round((px1 - px0 + 1) * k)), rh = Math.min(g.height - ry, Math.round((py1 - py0 + 1) * k));
      const ws = Math.min(1, 560 / Math.max(rw, rh)); // work size: quick, then scaled back up
      const ww = Math.max(16, Math.round(rw * ws)), wh = Math.max(16, Math.round(rh * ws));
      const work = document.createElement('canvas');
      work.width = ww; work.height = wh;
      const wc = work.getContext('2d', { willReadFrequently: true });
      wc.imageSmoothingQuality = 'high';
      wc.drawImage(g, rx, ry, rw, rh, 0, 0, ww, wh);
      const wd = wc.getImageData(0, 0, ww, wh);
      const m = maskAt(ww, wh, px0, py0, px1 - px0 + 1, py1 - py0 + 1, 2);
      await E.inpaint(wd.data, ww, wh, m, (f) => step(f * 0.8, 'Rebuilding from the surroundings'));
      wc.putImageData(wd, 0, 0);
      // back to full size, blended in only where painted (soft edge), with matching grain
      const orig = gc.getImageData(rx, ry, rw, rh);
      const up = document.createElement('canvas');
      up.width = rw; up.height = rh;
      const uc = up.getContext('2d', { willReadFrequently: true });
      uc.imageSmoothingQuality = 'high';
      uc.drawImage(work, 0, 0, rw, rh);
      const fill = uc.getImageData(0, 0, rw, rh).data;
      const fm = maskAt(rw, rh, px0, py0, px1 - px0 + 1, py1 - py0 + 1, Math.max(2, Math.round(2 / ws)));
      const soft = E.boxBlur(new Uint8ClampedArray(rw * rh * 4).map((_, i) => fm[i >> 2] * 255), rw, rh, Math.max(1, Math.round(1.5 / ws)));
      let noise = 0;
      if (ws < 1) {
        const bl = E.boxBlur(orig.data, rw, rh, 1);
        let s2 = 0, n = 0;
        for (let i = 0; i < rw * rh; i += 7) { if (fm[i]) continue; const d = orig.data[i * 4 + 1] - bl[i * 4 + 1]; s2 += d * d; n++; }
        noise = n ? Math.sqrt(s2 / n) * (1 - ws) : 0;
      }
      const o = orig.data;
      let seed = 99;
      for (let i = 0; i < rw * rh; i++) {
        const t = soft[i * 4] / 255;
        if (t <= 0) continue;
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const gr = noise ? ((seed / 0x7fffffff) - 0.5) * noise * 2.4 : 0;
        for (let c = 0; c < 3; c++) o[i * 4 + c] = o[i * 4 + c] * (1 - t) + (fill[i * 4 + c] + gr) * t;
      }
      gc.putImageData(orig, rx, ry);
      await step(1, 'Done');
    });
    if (ok) { clearMarks(); paintPanel(); toast('Erased. Not quite right? Undo, or paint again.'); }
  }

  async function applyFocus() {
    if (focus.mode === 'brush' && !marked) { toast('Paint over what should stay sharp first.'); return; }
    const ok = await bake('Blurring the background', async (g, gc, k, step) => {
      const img = gc.getImageData(0, 0, g.width, g.height);
      await step(0.2, 'Finding what stays sharp');
      const keep = keepMask(g.width, g.height);
      await step(0.4, 'Blurring');
      const out = E.focusBlur(img, keep, focusRadius(g.width, g.height));
      gc.putImageData(out, 0, 0);
      await step(1, 'Done');
    });
    if (ok) { tool = 'light'; clearMarks(); paintTabs(); paintPanel(); schedule(); toast('Background blurred. Undo to try again.'); }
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
    } else if (tool === 'erase') {
      paintErase();
    } else if (tool === 'focus') {
      paintFocus();
    } else if (tool === 'restyle') {
      paintRestyle();
    } else if (tool === 'ai') {
      paintAI();
    }
    overlay.classList.toggle('live', painting());
    overlay.classList.toggle('erase', tool === 'erase');
  }

  function brushSlider() {
    const input = h('input', { type: 'range', min: '10', max: '90', step: '1', value: String(brush), 'aria-label': 'Brush size' });
    const val = h('span', { class: 'ed-val', text: String(brush) });
    input.addEventListener('input', () => { brush = Number(input.value); val.textContent = String(brush); });
    return h('div', { class: 'ed-row' }, h('label', { class: 'ed-label' }, 'Brush size', val), input);
  }

  function paintErase() {
    const go = h('button', { class: 'btn primary', text: 'Erase', onclick: eraseNow });
    const clear = h('button', { class: 'chip', text: 'Clear marks', onclick: clearMarks });
    const providers = aiProviders();
    const ai = providers.length ? h('button', {
      class: 'chip', text: 'AI erase', onclick: () => {
        if (!marked) { toast('Paint over what you want gone first.'); return; }
        runAI(providers[0][0], 'Remove everything inside the marked area and fill it in naturally so it matches the surroundings, as if it was never there. Keep everything else exactly the same. Photorealistic.', 'AI erase', { marks: true });
      },
    }) : null;
    paintMarkButtons = () => { go.disabled = !marked; clear.disabled = !marked; if (ai) ai.disabled = !marked; };
    paintMarkButtons();
    panel.replaceChildren(h('div', { class: 'ed-sliders' },
      h('p', { class: 'muted small center', text: 'Paint over anything you want gone: a stranger, a sign, a stain. The phone rebuilds it from the surroundings, privately.' }),
      brushSlider(),
      h('div', { class: 'ed-actions' }, clear, ai, go)));
  }

  function paintFocus() {
    const seg = h('div', { class: 'segmented two' });
    const paintSeg = () => seg.replaceChildren(...[['radial', 'Circle'], ['brush', 'Paint subject']].map(([id, name]) => h('button', {
      class: focus.mode === id ? 'on' : '', text: name, onclick: () => { focus.mode = id; clearMarks(); paintSeg(); paintFocus(); schedule(); },
    })));
    paintSeg();
    const mk = (key, label, min, max) => {
      const input = h('input', { type: 'range', min: String(min), max: String(max), step: '1', value: String(focus[key]), 'aria-label': label });
      const val = h('span', { class: 'ed-val', text: String(focus[key]) });
      input.addEventListener('input', () => {
        focus[key] = Number(input.value); val.textContent = String(focus[key]);
        if (key === 'size') { focusPreview = null; if (focus.mode === 'radial') drawFocusRing(); }
        schedule();
      });
      return h('div', { class: 'ed-row' }, h('label', { class: 'ed-label' }, label, val), input);
    };
    const apply = h('button', { class: 'btn primary', text: 'Apply blur', onclick: applyFocus });
    paintMarkButtons = () => { if (focus.mode === 'brush') apply.disabled = !marked; };
    paintMarkButtons();
    panel.replaceChildren(h('div', { class: 'ed-sliders' },
      seg,
      h('p', { class: 'muted small center', text: focus.mode === 'radial' ? 'Tap or drag on the photo to place what stays sharp.' : 'Paint over your subject; everything else softens like a portrait lens.' }),
      focus.mode === 'radial' ? mk('size', 'Focus size', 8, 100) : brushSlider(),
      mk('strength', 'Blur', 5, 100),
      h('div', { class: 'ed-actions' }, apply)));
  }

  function paintRestyle() {
    const providers = aiProviders();
    if (!providers.length) {
      panel.replaceChildren(h('div', { class: 'ed-center' },
        h('p', { class: 'muted', text: 'Restyle turns a photo into a painting, film still, anime frame and more. It needs your own Gemini or OpenAI key: add one in Settings → AI Studio keys.' })));
      return;
    }
    let provider = providers[0][0];
    const seg = h('div', { class: 'segmented two' });
    const paintSeg = () => seg.replaceChildren(...providers.map(([id, name]) => h('button', {
      class: id === provider ? 'on' : '', text: name, onclick: () => { provider = id; paintSeg(); },
    })));
    paintSeg();
    const custom = h('input', { class: 'field small', placeholder: 'Or describe a style… “stained glass”' });
    panel.replaceChildren(h('div', { class: 'ed-ai' },
      providers.length > 1 ? seg : null,
      h('div', { class: 'ed-chips wrap' }, ...STYLES.map(([name, prompt]) =>
        h('button', { class: 'chip', text: name, onclick: () => runAI(provider, prompt, name, { verb: 'Restyle' }) }))),
      h('div', { class: 'ed-row inline' }, custom,
        h('button', {
          class: 'pill', text: 'Go', onclick: () => {
            const t = custom.value.trim();
            if (t) runAI(provider, `Restyle this photo as: ${t}. Keep the composition and the people recognisable.`, 'Your style', { verb: 'Restyle' });
          },
        })),
      h('p', { class: 'muted small', text: 'Only this one photo is sent, and only when you tap. Save keeps a copy; your original stays.' })));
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
    const blur = focusShowing();
    if (E.isIdentity(params, autoOn) && !blur) return g;
    const g2 = g.getContext('2d');
    let out = g2.getImageData(0, 0, g.width, g.height);
    if (!E.isIdentity(params, autoOn)) out = E.render(out, params, autoOn ? auto : null);
    if (blur) { const keep = keepMask(g.width, g.height); if (keep) out = E.focusBlur(out, keep, focusRadius(g.width, g.height)); }
    g2.putImageData(out, 0, 0);
    return g;
  }

  async function runAI(provider, prompt, label, opts = {}) {
    const name = provider === 'gemini' ? 'Gemini' : 'OpenAI';
    const yes = await ctx.confirmSheet({
      title: `Send this photo to ${name}?`,
      message: `${label}: ${name} receives this one photo${opts.marks ? ' and the area you marked' : ''}. Nothing else leaves your phone. The result comes back here for you to keep or discard.`,
      action: opts.verb ? `Send and ${opts.verb.toLowerCase()}` : 'Send and fix',
    });
    if (!yes) return;
    const p = ctx.progressSheet(`${label}…`);
    p.set(0.15, `Asking ${name}. This can take up to a minute.`);
    try {
      const c = await finalCanvas(2048);
      let maskPng = null;
      if (opts.marks) {
        if (provider === 'openai') {
          // OpenAI edits the transparent part of a mask the same size as the photo
          const mc = document.createElement('canvas');
          mc.width = c.width; mc.height = c.height;
          const mg = mc.getContext('2d');
          mg.fillStyle = '#000'; mg.fillRect(0, 0, mc.width, mc.height);
          mg.globalCompositeOperation = 'destination-out';
          mg.drawImage(overlay, 0, 0, mc.width, mc.height);
          maskPng = await new Promise((r) => mc.toBlob(r, 'image/png'));
        } else {
          // Gemini sees the marked area painted solid red, and is told to remove it
          c.getContext('2d').drawImage(overlay, 0, 0, c.width, c.height);
          prompt = prompt.replace('inside the marked area', 'covered by the solid red paint (and the red paint itself)');
        }
      }
      const jpeg = await toBlob(c, 0.9);
      const result = await aiEdit(provider, jpeg, prompt, ctx.settings(), maskPng);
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
      clearMarks();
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
    stage.replaceChildren(wrap, hint);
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

async function aiEdit(provider, jpeg, prompt, settings, maskPng) {
  const key = (settings.keys || {})[provider];
  const models = settings.models || {};
  let res;
  try {
    if (provider === 'openai') {
      const form = new FormData();
      form.append('model', models.openai || 'gpt-image-2.6-flare');
      form.append('prompt', prompt);
      form.append('image', new File([jpeg], 'photo.jpg', { type: 'image/jpeg' }));
      if (maskPng) form.append('mask', new File([maskPng], 'mask.png', { type: 'image/png' }));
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
