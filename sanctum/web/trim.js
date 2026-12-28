// Sanctum video trimmer. Everything happens on this phone: the chosen part of the clip is
// played once into a recorder (picture through a canvas, sound through Web Audio) and the
// result is sealed into the vault. No video leaves the device.

function pickMime() {
  if (!window.MediaRecorder) return null;
  for (const t of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* keep looking */ }
  }
  return '';
}

const fmt = (s) => {
  if (!isFinite(s)) return '0:00';
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
};

// ctx: { V, h, icon, toast, sheet, confirmSheet, onLock, storeFile, removeItem, onDone }
export async function openTrimmer(meta, ctx) {
  const { h, icon, toast, V } = ctx;
  let closed = false;
  let url = null;
  let start = 0, end = 0, dur = 0;
  let exporting = null; // { cancel() } while saving

  const video = h('video', { class: 'tr-video', playsinline: true, preload: 'auto' });
  const startIn = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Start' });
  const endIn = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '1000', 'aria-label': 'End' });
  const startLbl = h('span', { class: 'ed-val' });
  const endLbl = h('span', { class: 'ed-val' });
  const lenLbl = h('div', { class: 'tr-len' });
  const band = h('div', { class: 'tr-band' });
  const playBtn = h('button', { class: 'chip', onclick: playRange }, icon('play', 'tiny'), ' Play selection');
  const saveBtn = h('button', { class: 'pill gold', text: 'Save', disabled: true, onclick: saveFlow });
  const root = h('div', { class: 'editor trimmer', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Trim video' },
    h('div', { class: 'ed-top' },
      h('button', { class: 'link', text: 'Cancel', onclick: () => close(false) }),
      h('div', { class: 'tr-title', text: 'Trim' }),
      saveBtn),
    h('div', { class: 'ed-stage' }, video),
    h('div', { class: 'ed-panel' },
      h('div', { class: 'ed-sliders' },
        h('div', { class: 'tr-track' }, band),
        h('div', { class: 'ed-row' }, h('label', { class: 'ed-label' }, 'Start', startLbl), startIn),
        h('div', { class: 'ed-row' }, h('label', { class: 'ed-label' }, 'End', endLbl), endIn),
        h('div', { class: 'ed-actions' }, lenLbl, playBtn),
        h('p', { class: 'muted small center', text: 'Trimming happens on this phone. Saving plays the part you keep once, so it takes as long as the clip.' }))));
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('open'));
  const offLock = ctx.onLock(() => close(true));

  function close(locked) {
    if (closed) return;
    closed = true;
    offLock();
    if (exporting) exporting.cancel();
    dropRig();
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (url) URL.revokeObjectURL(url);
    root.classList.remove('open');
    setTimeout(() => root.remove(), 220);
    if (!locked) ctx.onDone(null);
  }

  function paint() {
    startLbl.textContent = fmt(start);
    endLbl.textContent = fmt(end);
    lenLbl.textContent = `Keeps ${fmt(end - start)} of ${fmt(dur)}`;
    band.style.left = (start / dur) * 100 + '%';
    band.style.right = (100 - (end / dur) * 100) + '%';
    saveBtn.disabled = !(dur > 0 && (start > 0.05 || end < dur - 0.05) && end - start >= 0.3);
  }

  startIn.addEventListener('input', () => {
    start = Math.min((Number(startIn.value) / 1000) * dur, end - 0.3);
    start = Math.max(0, start);
    startIn.value = String(Math.round((start / dur) * 1000));
    video.currentTime = start;
    paint();
  });
  endIn.addEventListener('input', () => {
    end = Math.max((Number(endIn.value) / 1000) * dur, start + 0.3);
    end = Math.min(dur, end);
    endIn.value = String(Math.round((end / dur) * 1000));
    video.currentTime = end;
    paint();
  });

  let stopAt = null;
  function playRange() {
    video.currentTime = start;
    stopAt = end;
    video.play().catch(() => {});
  }
  video.addEventListener('timeupdate', () => {
    if (stopAt !== null && video.currentTime >= stopAt) { video.pause(); stopAt = null; }
  });

  async function saveFlow() {
    const choice = await new Promise((resolve) => {
      let picked = false;
      const pick = (v) => { picked = true; if (v) prime(); resolve(v); closeSheet(); };
      const closeSheet = ctx.sheet(h('div', { class: 'sheet-body center' },
        h('h3', { text: 'Save the trimmed video' }),
        h('button', { class: 'btn primary wide', text: 'Save as a copy', onclick: () => pick('copy') }),
        h('button', { class: 'btn ghost wide', text: 'Replace the original', onclick: () => pick('replace') }),
        h('button', { class: 'btn ghost', text: 'Cancel', onclick: () => pick(null) })),
      { onClose: () => { if (!picked) resolve(null); } });
    });
    if (!choice || closed) return;
    const p = ctx.progressSheet('Trimming');
    try {
      const blob = await exportRange((f) => p.set(f, `${Math.round(f * 100)}%  ·  keep Sanctum open`));
      if (closed) { p.close(); return; }
      p.set(1, 'Sealing');
      const type = (blob.type || 'video/mp4').split(';')[0];
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const baseName = (meta.name || 'Video').replace(/\.[^.]+$/, '');
      const file = new File([blob], `${baseName} trimmed.${ext}`, { type, lastModified: meta.taken || Date.now() });
      const saved = await ctx.storeFile(file, {
        taken: meta.taken || meta.added, albums: [...(meta.albums || [])], fav: !!meta.fav, editedFrom: meta.id, source: meta.source,
      });
      if (choice === 'replace') await ctx.removeItem(meta);
      p.close();
      toast(choice === 'replace' ? 'Trimmed. The original was replaced.' : 'Trimmed copy saved. The original is untouched.');
      if (!closed) {
        closed = true;
        offLock();
        video.pause();
        if (url) URL.revokeObjectURL(url);
        root.classList.remove('open');
        setTimeout(() => root.remove(), 220);
        ctx.onDone(saved);
      }
    } catch (e) {
      p.close();
      if (!closed) toast('Could not trim: ' + (e.message || e));
    }
  }

  // A separate, silent copy of the clip feeds the recorder. It is set up inside the tap on Save,
  // because iPhone only lets sound start from a tap.
  let rig = null;
  function prime() {
    if (rig) return;
    const v = document.createElement('video');
    v.playsInline = true;
    v.preload = 'auto';
    v.src = url;
    v.className = 'tr-hidden'; // kept in the page: some browsers won't decode a detached video into a canvas
    document.body.append(v);
    let ac = null, dest = null;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const src = ac.createMediaElementSource(v);
      dest = ac.createMediaStreamDestination();
      src.connect(dest); // not to the speakers: saving is silent
      ac.resume().catch(() => {});
    } catch { ac = null; dest = null; }
    rig = { v, ac, dest, started: false };
    const r = rig;
    v.play().then(() => { if (!r.started) v.pause(); }).catch(() => {}); // unlock only; don't pause a save that began meanwhile
  }
  function dropRig() {
    if (!rig) return;
    rig.v.pause();
    rig.v.removeAttribute('src');
    rig.v.load();
    rig.v.remove();
    if (rig.ac) rig.ac.close().catch(() => {});
    rig = null;
  }

  // Plays [start, end] once into a recorder. Picture: canvas; sound: Web Audio.
  function exportRange(onProgress) {
    prime();
    const { v: video, dest } = rig;
    return new Promise((resolve, reject) => {
      const mime = pickMime();
      if (mime === null || !HTMLCanvasElement.prototype.captureStream) { reject(new Error('this browser can’t record video')); return; }
      const vw = root.querySelector('.tr-video').videoWidth || 1280, vh = root.querySelector('.tr-video').videoHeight || 720;
      const k = Math.min(1, 1920 / Math.max(vw, vh));
      const c = document.createElement('canvas');
      c.width = Math.round(vw * k / 2) * 2; c.height = Math.round(vh * k / 2) * 2;
      const g = c.getContext('2d');
      const stream = c.captureStream(30);
      if (dest) dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      let rec;
      try { rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); } catch (e) { reject(e); return; }
      const chunks = [];
      let raf = 0, cancelled = false, finished = false, begun = false, failMsg = '', seekTimer = 0, watch = 0;
      let lastT = -1, lastMove = Date.now();
      // Stop cleanly, with a reason, instead of leaving the progress sheet up forever.
      const fail = (msg) => { if (finished || cancelled) return; failMsg = msg; cancelled = true; try { rec.state !== 'inactive' ? rec.stop() : rec.onstop(); } catch { rec.onstop(); } };
      const onHide = () => { if (document.hidden) fail('Sanctum left the screen, so trimming stopped. Tap Save to try again.'); };
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const cleanup = () => {
        cancelAnimationFrame(raf);
        clearTimeout(seekTimer);
        clearInterval(watch);
        document.removeEventListener('visibilitychange', onHide);
        video.removeEventListener('seeked', begin);
        stream.getVideoTracks().forEach((t) => t.stop());
        dropRig();
        exporting = null;
      };
      rec.onstop = () => {
        if (finished) return;
        finished = true;
        cleanup();
        if (cancelled) { reject(new Error(failMsg || 'cancelled')); return; }
        resolve(new Blob(chunks, { type: rec.mimeType || mime || 'video/mp4' }));
      };
      exporting = { cancel: () => { cancelled = true; try { rec.state !== 'inactive' ? rec.stop() : rec.onstop(); } catch { rec.onstop(); } } };
      const draw = () => {
        if (cancelled || finished) return;
        g.drawImage(video, 0, 0, c.width, c.height);
        const t = video.currentTime;
        onProgress(Math.min(0.99, Math.max(0, (t - start) / (end - start))));
        if (t >= end || video.ended) { try { rec.stop(); } catch { rec.onstop(); } return; }
        raf = requestAnimationFrame(draw);
      };
      function begin() {
        if (begun || cancelled) return;
        begun = true;
        clearTimeout(seekTimer);
        video.removeEventListener('seeked', begin);
        g.drawImage(video, 0, 0, c.width, c.height);
        rig.started = true;
        rec.start(500);
        video.play().then(() => { raf = requestAnimationFrame(draw); }).catch((e) => fail(e.message || 'the video would not play'));
        // Watchdog: nudge a paused clip back to playing; give up if it stops moving for good.
        watch = setInterval(() => {
          if (finished || cancelled) return;
          const t = video.currentTime;
          if (t !== lastT) { lastT = t; lastMove = Date.now(); return; }
          if (video.paused && !video.ended) video.play().catch(() => {});
          if (Date.now() - lastMove > 6000) fail('The video stopped playing, so trimming stopped. Tap Save to try again.');
        }, 1000);
      }
      document.addEventListener('visibilitychange', onHide);
      const seek = () => {
        if (Math.abs(video.currentTime - start) < 0.02) { begin(); return; }
        video.addEventListener('seeked', begin);
        seekTimer = setTimeout(begin, 2000); // iPhone can drop the seek event; start anyway
        video.currentTime = start;
      };
      if (video.readyState >= 1) seek(); else video.addEventListener('loadedmetadata', seek, { once: true });
    });
  }

  try {
    const blob = await V.itemBlob(meta);
    if (closed) return;
    url = URL.createObjectURL(blob);
    video.src = url;
    await new Promise((resolve, reject) => {
      video.addEventListener('loadedmetadata', resolve, { once: true });
      video.addEventListener('error', () => reject(new Error('this video can’t be opened here')), { once: true });
    });
    if (closed) return;
    dur = isFinite(video.duration) && video.duration > 0 ? video.duration : (meta.dur || 0);
    if (!isFinite(video.duration)) {
      // some recordings report no length until read to the end
      video.currentTime = 1e9;
      await new Promise((r) => video.addEventListener('durationchange', r, { once: true }));
      dur = isFinite(video.duration) ? video.duration : dur;
      video.currentTime = 0;
    }
    end = dur;
    paint();
  } catch (e) {
    toast('Could not open: ' + e.message);
    close(false);
  }
}
