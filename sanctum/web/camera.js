// Sanctum's private camera. Shots go straight into the encrypted vault and never touch
// the Camera Roll. The stream stops the moment the camera closes or the vault locks.

function pickMime() {
  if (!window.MediaRecorder) return null;
  for (const t of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* keep looking */ }
  }
  return '';
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
};

// ctx: { h, icon, toast, storeFile, onLock, onDone, pickFiles, state }
export async function openCamera(ctx) {
  const { h, icon, toast } = ctx;
  let stream = null;
  let facing = 'environment';
  let mode = 'photo';
  let grid = false;
  let timer = 0;
  let zoom = 1;
  let recorder = null;
  let recStart = 0;
  let recTick = null;
  let busy = false;
  let closed = false;
  let count = 0;
  let lastURL = null;
  let startGen = 0;          // only the newest camera start may keep its stream
  const pending = new Set(); // saves still running, so closing waits for them

  const video = h('video', { class: 'cam-video', playsinline: true, muted: true, autoplay: true });
  video.muted = true;
  const flashEl = h('div', { class: 'cam-flash' });
  const gridEl = h('div', { class: 'cam-grid' });
  const countdown = h('div', { class: 'cam-countdown' });
  const recBadge = h('div', { class: 'cam-rec' });
  const msg = h('div', { class: 'cam-msg' });
  const thumb = h('button', { class: 'cam-thumb', 'aria-label': 'Done', onclick: () => close() });
  const shutter = h('button', { class: 'cam-shutter', 'aria-label': 'Take photo', onclick: shoot }, h('span'));
  const zoomRow = h('div', { class: 'cam-zoom' });
  const sealed = h('div', { class: 'cam-sealed' });
  const modeRow = h('div', { class: 'cam-modes' });
  const gridBtn = h('button', { class: 'iconbtn', 'aria-label': 'Grid', onclick: () => { grid = !grid; gridEl.classList.toggle('on', grid); gridBtn.classList.toggle('on', grid); } }, icon('grid'));
  const timerBtn = h('button', { class: 'pill dark', text: 'Timer off', onclick: cycleTimer });
  const root = h('div', { class: 'camera', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Private camera' },
    h('div', { class: 'cam-view' }, video, gridEl, flashEl, countdown, recBadge, msg),
    h('div', { class: 'cam-top' },
      h('button', { class: 'iconbtn', 'aria-label': 'Close camera', onclick: () => close() }, icon('close')),
      sealed,
      h('div', { class: 'cam-top-right' }, timerBtn, gridBtn)),
    h('div', { class: 'cam-bottom' },
      zoomRow, modeRow,
      h('div', { class: 'cam-controls' },
        thumb, shutter,
        h('button', { class: 'cam-switch', 'aria-label': 'Switch camera', onclick: switchCam }, icon('switch')))));
  document.body.append(root);
  requestAnimationFrame(() => root.classList.add('open'));
  let finishRec = null;  // settles the current recording's wait, also when a lock cuts it off
  let released = false; // set once a lock has stopped everything
  const offLock = ctx.onLock(() => close(true));

  function paintModes() {
    modeRow.replaceChildren(...[['photo', 'Photo'], ['video', 'Video']].map(([id, name]) => h('button', {
      class: mode === id ? 'on' : '', text: name, disabled: !!recorder,
      onclick: async () => { if (mode === id || recorder) return; mode = id; paintModes(); shutter.classList.toggle('video', mode === 'video'); await start(); },
    })));
  }

  function paintSealed() {
    sealed.textContent = count ? `${count} sealed · not in Camera Roll` : 'Private camera';
  }

  function cycleTimer() {
    timer = timer === 0 ? 3 : timer === 3 ? 10 : 0;
    timerBtn.textContent = timer ? `Timer ${timer}s` : 'Timer off';
  }

  function stop() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  }

  async function start() {
    const gen = ++startGen;
    stop();
    msg.textContent = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fallback('This browser can’t open the camera inside Sanctum.'); return; }
    let got = null;
    const keep = (s0) => {
      if (closed || gen !== startGen) { s0.getTracks().forEach((t) => t.stop()); return false; } // a newer start or a close won
      stream = s0;
      return true;
    };
    try {
      got = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 4032 }, height: { ideal: 3024 } },
        audio: mode === 'video',
      });
    } catch (e) {
      if (gen !== startGen || closed) return;
      if (mode === 'video') {
        try {
          got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false });
          if (gen === startGen && !closed) toast('No microphone access, so videos will be silent.');
        } catch { /* fall through */ }
      }
      if (!got) {
        if (gen !== startGen || closed) return;
        fallback(e && e.name === 'NotAllowedError'
          ? 'Camera access is off for Sanctum. Turn it on in Settings → Safari → Camera, or use the system camera below.'
          : 'The camera could not start.');
        return;
      }
    }
    if (!keep(got)) return;
    zoom = 0;
    video.srcObject = stream;
    video.classList.toggle('mirror', facing === 'user');
    try { await video.play(); } catch { /* autoplay will start it */ }
    paintZoom();
  }

  function paintZoom() {
    zoomRow.replaceChildren();
    const track = stream && stream.getVideoTracks()[0];
    const caps = track && track.getCapabilities ? track.getCapabilities() : {};
    if (!caps.zoom) return;
    if (!zoom) zoom = (track.getSettings && track.getSettings().zoom) || caps.zoom.min; // a fresh stream starts at its own zoom
    const options = [caps.zoom.min, 2, 3].filter((z, i, a) => z >= caps.zoom.min && z <= caps.zoom.max && a.indexOf(z) === i);
    zoomRow.replaceChildren(...options.map((z) => h('button', {
      class: zoom === z ? 'on' : '', text: `${Math.round(z * 10) / 10}×`,
      onclick: async () => {
        const gen = startGen;
        try {
          await track.applyConstraints({ advanced: [{ zoom: z }] });
          if (gen !== startGen || closed) return; // the camera restarted meanwhile: this zoom belongs to an old stream
          zoom = z;
          paintZoom();
        } catch { /* not supported */ }
      },
    })));
  }

  function fallback(text) {
    msg.replaceChildren(h('p', { text }), h('button', {
      class: 'btn primary', text: 'Use the system camera', onclick: async () => {
        const files = await ctx.pickFiles(mode === 'video' ? 'video/*' : 'image/*', false, 'environment');
        for (const f of files) await seal(f, f.type || 'image/jpeg');
      },
    }));
  }

  async function switchCam() {
    if (recorder) return;
    facing = facing === 'environment' ? 'user' : 'environment';
    zoom = 1;
    await start();
  }

  function seal(blob, type) {
    const job = sealNow(blob, type);
    pending.add(job);
    job.finally(() => pending.delete(job));
    return job;
  }

  async function sealNow(blob, type) {
    const isVideo = type.startsWith('video/');
    const ext = isVideo ? (type.includes('mp4') ? 'mp4' : 'webm') : 'jpg';
    const file = new File([blob], `Sanctum ${stamp()}.${ext}`, { type: type.split(';')[0], lastModified: Date.now() });
    try {
      await ctx.storeFile(file, { source: 'camera' });
      count++;
      paintSealed();
      if (!isVideo) {
        if (lastURL) URL.revokeObjectURL(lastURL);
        lastURL = URL.createObjectURL(blob);
        thumb.style.backgroundImage = `url("${lastURL}")`;
      } else {
        thumb.style.backgroundImage = '';
        thumb.classList.add('vid');
      }
    } catch (e) {
      toast('Could not save: ' + (e.message || 'storage may be full'));
    }
  }

  async function wait(sec) {
    for (let s = sec; s > 0; s--) {
      countdown.textContent = String(s);
      countdown.classList.add('on');
      await new Promise((r) => setTimeout(r, 1000));
      if (closed) return false;
    }
    countdown.classList.remove('on');
    return true;
  }

  function shoot() {
    if (mode === 'video') { recorder ? stopRec() : startRec(); return; }
    if (busy || !stream || !video.videoWidth) return;
    const job = shootPhoto(); // tracked so closing waits for a shot already under way
    pending.add(job);
    job.finally(() => pending.delete(job));
  }

  async function shootPhoto() {
    busy = true;
    try {
      if (timer && !(await wait(timer))) return;
      if (facing === 'user') { flashEl.classList.add('front'); await new Promise((r) => setTimeout(r, 120)); }
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      const g = c.getContext('2d');
      if (facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
      g.drawImage(video, 0, 0);
      flashEl.classList.remove('front');
      flashEl.classList.add('on');
      setTimeout(() => flashEl.classList.remove('on'), 160);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      if (blob) await seal(blob, 'image/jpeg');
    } finally {
      busy = false;
    }
  }

  function startRec() {
    const mime = pickMime();
    if (mime === null || !stream) { toast('Video recording isn’t available here. Try the system camera.'); return; }
    const chunks = [];
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      toast('Video recording isn’t available here.');
      return;
    }
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    let finished;
    const done = new Promise((r) => { finished = r; });
    finishRec = finished;
    pending.add(done);
    done.then(() => pending.delete(done));
    recorder.onstop = async () => {
      try {
      const type = recorder.mimeType || mime || 'video/mp4';
      recorder = null;
      clearInterval(recTick);
      recBadge.classList.remove('on');
      shutter.classList.remove('recording');
      paintModes();
      if (chunks.length) await seal(new Blob(chunks, { type }), type); // also finishes when the camera was just closed
      } finally { finished(); }
    };
    try {
      recorder.start(1000);
    } catch {
      recorder = null;
      finished(); // onstop will never run, so release the wait here
      toast('Video recording could not start.');
      return;
    }
    recStart = Date.now();
    recBadge.classList.add('on');
    shutter.classList.add('recording');
    paintModes();
    const tick = () => {
      const s = Math.floor((Date.now() - recStart) / 1000);
      recBadge.textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    tick();
    recTick = setInterval(tick, 500);
  }

  function stopRec() {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  function hardStop() {
    // Lock: everything stops now, including a recording, and nothing more is saved.
    if (recorder) { try { recorder.ondataavailable = null; recorder.onstop = null; recorder.stop(); } catch { /* ignore */ } recorder = null; }
    released = true;
    if (finishRec) { finishRec(); finishRec = null; }
    pending.clear();
    stop();
    offLock();
  }

  function close(locked) {
    if (closed) {
      if (locked) hardStop(); // a lock during the wait after closing still turns the camera off at once
      return;
    }
    closed = true;
    if (recorder && !locked) stopRec();
    clearInterval(recTick);
    window.removeEventListener('resize', fitGrid);
    if (lastURL) setTimeout(() => URL.revokeObjectURL(lastURL), 1000);
    root.classList.remove('open');
    setTimeout(() => root.remove(), 220);
    if (locked) { hardStop(); return; }
    // Keep the stream until shots under way are captured and sealed, then stop it and report.
    // The lock hook stays registered until then.
    Promise.allSettled([...pending]).then(() => {
      if (released) return;
      stop();
      offLock();
      ctx.onDone(count);
    });
  }

  // The grid follows the visible picture, which is letterboxed inside the screen.
  function fitGrid() {
    const vw = video.videoWidth, vh = video.videoHeight;
    const box = video.parentElement;
    if (!vw || !vh || !box) return;
    const cw = box.clientWidth, ch = box.clientHeight;
    const k = Math.min(cw / vw, ch / vh);
    const w = vw * k, h0 = vh * k;
    Object.assign(gridEl.style, { left: `${(cw - w) / 2}px`, top: `${(ch - h0) / 2}px`, width: `${w}px`, height: `${h0}px`, right: 'auto', bottom: 'auto' });
  }
  video.addEventListener('loadedmetadata', fitGrid);
  video.addEventListener('resize', fitGrid);
  window.addEventListener('resize', fitGrid);

  paintModes();
  paintSealed();
  await start();
}
