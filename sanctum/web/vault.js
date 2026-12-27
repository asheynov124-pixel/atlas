// Sanctum Web: the vault. Everything stays on this device, encrypted with AES-GCM.
//
// Keys
//   master key  32 random bytes, generated once. Encrypts every photo, video, thumbnail and record.
//   PIN         PBKDF2-SHA256 (310k rounds) turns the PIN into a key that wraps the master key.
//   Recovery    a random 160-bit key shown once at setup; wraps the master key a second time.
//   Face ID     optional passkey with the WebAuthn PRF extension; its secret wraps the master key a third time.
// Only wrapped copies of the master key are stored. While unlocked the raw key lives in memory only.

const te = new TextEncoder();
const td = new TextDecoder();
const subtle = crypto.subtle;

const DB_NAME = 'sanctum';
const DB_VERSION = 1;
const PIN_ROUNDS = 310000;
const RECOVERY_ROUNDS = 100000;
export const CHUNK = 2 * 1024 * 1024;

// ---------- IndexedDB ----------

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
        if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('thumbs')) d.createObjectStore('thumbs', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('chunks')) d.createObjectStore('chunks', { keyPath: 'k' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('The vault is open in another tab. Close it and try again.'));
    });
  }
  return dbPromise;
}

function done(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Storage write was cancelled'));
  });
}

async function get(store, key) {
  const d = await db();
  return done(d.transaction(store).objectStore(store).get(key));
}

async function put(store, value, key) {
  const d = await db();
  const tx = d.transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  return txDone(tx);
}

async function getAll(store) {
  const d = await db();
  return done(d.transaction(store).objectStore(store).getAll());
}

// ---------- bytes ----------

const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export function b64(bytes) {
  let s = '';
  const u = new Uint8Array(bytes);
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

export function unb64(str) {
  const s = atob(str);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U

function makeRecoveryKey() {
  const bytes = rand(20); // 160 bits -> 32 characters
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out.match(/.{4}/g).join('-');
}

export function normalizeRecoveryKey(s) {
  return s.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
}

// ---------- key wrapping ----------

async function pbkdf2Key(secret, salt, rounds) {
  const base = await subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function wrapWith(kek, raw) {
  const iv = rand(12);
  const wrapped = await subtle.encrypt({ name: 'AES-GCM', iv }, kek, raw);
  return { iv: b64(iv), wrapped: b64(wrapped) };
}

async function unwrapWith(kek, slot) {
  const raw = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(slot.iv) }, kek, unb64(slot.wrapped));
  return new Uint8Array(raw);
}

async function pinSlot(pin, raw) {
  const salt = rand(16);
  const kek = await pbkdf2Key(pin, salt, PIN_ROUNDS);
  return { salt: b64(salt), rounds: PIN_ROUNDS, ...(await wrapWith(kek, raw)) };
}

async function recoverySlot(key, raw) {
  const salt = rand(16);
  const kek = await pbkdf2Key(normalizeRecoveryKey(key), salt, RECOVERY_ROUNDS);
  return { salt: b64(salt), rounds: RECOVERY_ROUNDS, ...(await wrapWith(kek, raw)) };
}

// ---------- session ----------

let masterRaw = null;   // Uint8Array while unlocked
let masterKey = null;   // CryptoKey while unlocked
let header = null;      // the stored vault header

export const isUnlocked = () => masterKey !== null;

async function open(raw) {
  masterRaw = raw;
  masterKey = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export function lock() {
  if (masterRaw) masterRaw.fill(0);
  masterRaw = null;
  masterKey = null;
}

export async function loadHeader() {
  header = (await get('meta', 'vault')) || null;
  return header;
}

export const hasVault = () => header !== null;
export const hasPasskey = () => !!(header && header.passkey);
export const hasPin = () => !!(header && header.pin);

export async function createVault(pin) {
  const raw = rand(32);
  const recoveryKey = makeRecoveryKey();
  header = {
    v: 1,
    created: Date.now(),
    pin: await pinSlot(pin, raw),
    recovery: await recoverySlot(recoveryKey, raw),
    passkey: null,
  };
  await put('meta', header, 'vault');
  await open(raw);
  await saveRecord('albums', []);
  await saveRecord('settings', { autoLock: 0, keys: {} });
  return recoveryKey;
}

export async function unlockWithPin(pin) {
  const s = header.pin;
  if (!s) return false;
  const kek = await pbkdf2Key(pin, unb64(s.salt), s.rounds);
  try {
    await open(await unwrapWith(kek, s));
    return true;
  } catch {
    return false;
  }
}

export async function unlockWithRecovery(key) {
  const s = header.recovery;
  const kek = await pbkdf2Key(normalizeRecoveryKey(key), unb64(s.salt), s.rounds);
  try {
    await open(await unwrapWith(kek, s));
    return true;
  } catch {
    return false;
  }
}

export async function changePin(pin) {
  header.pin = await pinSlot(pin, masterRaw);
  await put('meta', header, 'vault');
}

export async function verifyPin(pin) {
  const s = header.pin;
  if (!s) return false;
  const kek = await pbkdf2Key(pin, unb64(s.salt), s.rounds);
  try {
    await unwrapWith(kek, s);
    return true;
  } catch {
    return false;
  }
}

export async function newRecoveryKey() {
  const key = makeRecoveryKey();
  header.recovery = await recoverySlot(key, masterRaw);
  await put('meta', header, 'vault');
  return key;
}

// ---------- Face ID (passkey + PRF) ----------

export async function passkeySupported() {
  if (!window.PublicKeyCredential || !navigator.credentials) return false;
  try {
    if (PublicKeyCredential.getClientCapabilities) {
      const caps = await PublicKeyCredential.getClientCapabilities();
      if (caps && caps['extension:prf'] === false) return false;
    }
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

async function prfSecret(credId, prfSalt) {
  const cred = await navigator.credentials.get({
    publicKey: {
      challenge: rand(32),
      allowCredentials: [{ type: 'public-key', id: credId }],
      userVerification: 'required',
      timeout: 60000,
      extensions: { prf: { eval: { first: prfSalt } } },
    },
  });
  const r = cred.getClientExtensionResults();
  const first = r && r.prf && r.prf.results && r.prf.results.first;
  if (!first) throw new Error('This device did not return a Face ID key.');
  return subtle.importKey('raw', first, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function enablePasskey() {
  const prfSalt = rand(32);
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Sanctum' },
      user: { id: rand(16), name: 'Sanctum vault', displayName: 'Sanctum' },
      challenge: rand(32),
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
      timeout: 60000,
      extensions: { prf: { eval: { first: prfSalt } } },
    },
  });
  const credId = new Uint8Array(cred.rawId);
  const ext = cred.getClientExtensionResults();
  if (!ext || !ext.prf || ext.prf.enabled === false) {
    throw new Error('Face ID unlock needs iOS 18 or later with iCloud Keychain turned on.');
  }
  let kek;
  if (ext.prf.results && ext.prf.results.first) {
    kek = await subtle.importKey('raw', ext.prf.results.first, 'AES-GCM', false, ['encrypt', 'decrypt']);
  } else {
    kek = await prfSecret(credId, prfSalt);
  }
  header.passkey = { credId: b64(credId), prfSalt: b64(prfSalt), ...(await wrapWith(kek, masterRaw)) };
  await put('meta', header, 'vault');
}

export async function disablePasskey() {
  header.passkey = null;
  await put('meta', header, 'vault');
}

export async function unlockWithPasskey() {
  const p = header.passkey;
  const kek = await prfSecret(unb64(p.credId), unb64(p.prfSalt));
  await open(await unwrapWith(kek, p));
}

// ---------- encrypted records ----------

async function seal(bytes) {
  const iv = rand(12);
  const data = await subtle.encrypt({ name: 'AES-GCM', iv }, masterKey, bytes);
  return { iv, data };
}

async function unseal(rec) {
  return subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, masterKey, rec.data);
}

export async function saveRecord(name, value) {
  const sealed = await seal(te.encode(JSON.stringify(value)));
  await put('meta', sealed, 'rec:' + name);
}

export async function loadRecord(name, fallback) {
  const rec = await get('meta', 'rec:' + name);
  if (!rec) return fallback;
  return JSON.parse(td.decode(await unseal(rec)));
}

// ---------- items ----------

export function newId() {
  return Array.from(rand(12), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Encrypts a File chunk by chunk so a large video never sits in memory twice.
export async function addItem(file, meta, thumbBlob, onProgress) {
  const id = newId();
  const d = await db();
  const total = Math.max(1, Math.ceil(file.size / CHUNK));
  try {
  for (let i = 0; i < total; i++) {
    const buf = await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer();
    const sealed = await seal(buf);
    const tx = d.transaction('chunks', 'readwrite');
    tx.objectStore('chunks').put({ k: id + ':' + i, iv: sealed.iv, data: sealed.data });
    await txDone(tx);
    if (onProgress) onProgress((i + 1) / total);
  }
  const full = { ...meta, id, chunks: total };
  // Encrypt everything first: an IndexedDB transaction closes itself at the first await.
  const sealedMeta = await seal(te.encode(JSON.stringify(full)));
  const st = thumbBlob ? await seal(await thumbBlob.arrayBuffer()) : null;
  const tx = d.transaction(['items', 'thumbs'], 'readwrite');
  tx.objectStore('items').put({ id, iv: sealedMeta.iv, data: sealedMeta.data });
  if (st) tx.objectStore('thumbs').put({ id, iv: st.iv, data: st.data });
  await txDone(tx);
  return full;
  } catch (e) {
    // Don't leave half a file behind: it would waste space and travel into backups.
    try {
      const clean = d.transaction(['chunks', 'items', 'thumbs'], 'readwrite');
      clean.objectStore('chunks').delete(IDBKeyRange.bound(id + ':', id + ':\uffff'));
      clean.objectStore('items').delete(id);
      clean.objectStore('thumbs').delete(id);
      await txDone(clean);
    } catch { /* best effort */ }
    throw e;
  }
}

export async function updateItem(meta) {
  const sealed = await seal(te.encode(JSON.stringify(meta)));
  await put('items', { id: meta.id, iv: sealed.iv, data: sealed.data });
}

export async function listItems() {
  const rows = await getAll('items');
  const out = [];
  for (const r of rows) {
    try {
      out.push(JSON.parse(td.decode(await unseal(r))));
    } catch {
      /* unreadable record: skip */
    }
  }
  return out;
}

export async function thumbBlob(id) {
  const rec = await get('thumbs', id);
  if (!rec) return null;
  return new Blob([await unseal(rec)], { type: 'image/jpeg' });
}

export async function itemBlob(meta, onProgress) {
  const parts = [];
  for (let i = 0; i < meta.chunks; i++) {
    const rec = await get('chunks', meta.id + ':' + i);
    if (!rec) throw new Error('Part of this file is missing.');
    parts.push(await unseal(rec));
    if (onProgress) onProgress((i + 1) / meta.chunks);
  }
  return new Blob(parts, { type: meta.mime || 'application/octet-stream' });
}

export async function deleteItem(meta) {
  const d = await db();
  const tx = d.transaction(['items', 'thumbs', 'chunks'], 'readwrite');
  tx.objectStore('items').delete(meta.id);
  tx.objectStore('thumbs').delete(meta.id);
  for (let i = 0; i < meta.chunks; i++) tx.objectStore('chunks').delete(meta.id + ':' + i);
  await txDone(tx);
}

export async function eraseEverything() {
  lock();
  header = null;
  const d = await db();
  d.close();
  dbPromise = null;
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
}

// ---------- backup ----------
// A backup is the vault exactly as stored: header plus ciphertext. It opens only with this vault's
// PIN or recovery key. Format: "SNCWB1", then records of [u32 json length][json][u32 bin length][bin].

const MAGIC = te.encode('SNCWB1');

function u32(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n);
  return b;
}

export async function exportBackup(onProgress) {
  const d = await db();
  const parts = [MAGIC];
  const add = (obj, bin) => {
    const j = te.encode(JSON.stringify(obj));
    parts.push(u32(j.length), j, u32(bin ? bin.byteLength : 0));
    if (bin) parts.push(new Uint8Array(bin));
  };
  // A backup leaves the device, so it keeps only the Recovery Key lock (160 bits, not guessable).
  // The PIN lock (a million possible PINs) and the Face ID lock stay on this phone.
  add({ s: 'meta', k: 'vault', v: { ...header, pin: null, passkey: null } }, null);
  const metaKeys = await done(d.transaction('meta').objectStore('meta').getAllKeys());
  for (const k of metaKeys) {
    if (k === 'vault') continue;
    const rec = await get('meta', k);
    add({ s: 'meta', k, iv: b64(rec.iv) }, rec.data);
  }
  for (const r of await getAll('items')) add({ s: 'items', id: r.id, iv: b64(r.iv) }, r.data);
  for (const r of await getAll('thumbs')) add({ s: 'thumbs', id: r.id, iv: b64(r.iv) }, r.data);
  const keys = await done(d.transaction('chunks').objectStore('chunks').getAllKeys());
  let n = 0;
  for (const k of keys) {
    const r = await get('chunks', k);
    add({ s: 'chunks', k, iv: b64(r.iv) }, r.data);
    if (onProgress) onProgress(++n / keys.length);
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}

function goodB64(v) {
  if (typeof v !== 'string' || !v) return false;
  try { unb64(v); return true; } catch { return false; }
}

function goodIv(v) {
  return goodB64(v) && unb64(v).length === 12;
}

async function checkBackup(file) {
  const bad = () => new Error('That backup is damaged or incomplete, so nothing was changed.');
  let pos = 6, records = 0, header = null;
  const u32At = async (at) => {
    if (at + 4 > file.size) throw bad();
    return new DataView(await file.slice(at, at + 4).arrayBuffer()).getUint32(0);
  };
  while (pos < file.size) {
    const jl = await u32At(pos); pos += 4;
    if (pos + jl > file.size) throw bad();
    let obj;
    try { obj = JSON.parse(td.decode(await file.slice(pos, pos + jl).arrayBuffer())); } catch { throw bad(); }
    pos += jl;
    const bl = await u32At(pos); pos += 4;
    if (pos + bl > file.size) throw bad();
    pos += bl;
    if (!obj || !['meta', 'items', 'thumbs', 'chunks'].includes(obj.s)) throw bad();
    if (obj.s === 'meta' && obj.k === 'vault') {
      header = obj.v;
    } else {
      if (!goodIv(obj.iv) || bl === 0) throw bad();
      if (obj.s === 'meta' && !(typeof obj.k === 'string' && obj.k.startsWith('rec:'))) throw bad();
      if ((obj.s === 'items' || obj.s === 'thumbs') && !/^[0-9a-f]{24}$/.test(obj.id || '')) throw bad();
      if (obj.s === 'chunks' && !/^[0-9a-f]{24}:\d+$/.test(obj.k || '')) throw bad();
    }
    records++;
  }
  const slot = (x, kdf) => x && goodB64(x.iv) && goodB64(x.wrapped) && (!kdf || (goodB64(x.salt) && Number.isInteger(x.rounds) && x.rounds > 0));
  if (!header || (header.pin && !slot(header.pin, true)) || !slot(header.recovery, true) || records < 2) throw bad();
  if (header.passkey && !(slot(header.passkey) && goodB64(header.passkey.credId) && goodB64(header.passkey.prfSalt))) throw bad();
}

export async function importBackup(file, onProgress) {
  const head = new Uint8Array(await file.slice(0, 6).arrayBuffer());
  if (td.decode(head) !== 'SNCWB1') throw new Error('That file is not a Sanctum backup.');
  await checkBackup(file); // read it end to end before touching the current vault
  await eraseEverything();
  const d = await db();
  let pos = 6;
  const readU32 = async () => {
    const v = new DataView(await file.slice(pos, pos + 4).arrayBuffer()).getUint32(0);
    pos += 4;
    return v;
  };
  while (pos < file.size) {
    const jl = await readU32();
    const obj = JSON.parse(td.decode(await file.slice(pos, pos + jl).arrayBuffer()));
    pos += jl;
    const bl = await readU32();
    const bin = bl ? await file.slice(pos, pos + bl).arrayBuffer() : null;
    pos += bl;
    const tx = d.transaction(obj.s, 'readwrite');
    const store = tx.objectStore(obj.s);
    if (obj.s === 'meta' && obj.k === 'vault') store.put(obj.v, 'vault');
    else if (obj.s === 'meta') store.put({ iv: unb64(obj.iv), data: bin }, obj.k);
    else if (obj.s === 'chunks') store.put({ k: obj.k, iv: unb64(obj.iv), data: bin });
    else store.put({ id: obj.id, iv: unb64(obj.iv), data: bin });
    await txDone(tx);
    if (onProgress) onProgress(pos / file.size);
  }
  await loadHeader();
}

export async function storageInfo() {
  const out = { usage: 0, quota: 0, persisted: false };
  try {
    if (navigator.storage && navigator.storage.estimate) Object.assign(out, await navigator.storage.estimate());
    if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted();
  } catch {
    /* not available */
  }
  return out;
}

export async function askPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {
    /* not available */
  }
  return false;
}
