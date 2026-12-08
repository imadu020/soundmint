/* SoundMint storage — project JSON in localStorage, audio blobs in IndexedDB.
   Everything stays on the user's own device. Nothing is uploaded. */

import { sanitizeLibrary } from './core.js';

const LS_KEY = 'soundmint.project.v1';
const LS_LIBRARY = 'soundmint.library.v1';
const LS_VOICE = 'soundmint.voiceProfile.v1';

export function saveProject(project) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(project)); return true; }
  catch (e) { return false; }
}
export function loadProject() {
  try { const s = localStorage.getItem(LS_KEY); return s ? JSON.parse(s) : null; }
  catch (e) { return null; }
}
export function clearProject() { try { localStorage.removeItem(LS_KEY); } catch (e) {} }

/* ---- Saved-projects library: named projects, this device only ---- */
export function loadLibrary() {
  try {
    const s = localStorage.getItem(LS_LIBRARY);
    return sanitizeLibrary(s ? JSON.parse(s) : []);
  } catch (e) { return []; }
}
export function saveLibrary(list) {
  try { localStorage.setItem(LS_LIBRARY, JSON.stringify(sanitizeLibrary(list))); return true; }
  catch (e) { return false; }
}

export function saveVoiceProfile(profile) {
  try { localStorage.setItem(LS_VOICE, JSON.stringify(profile)); return true; } catch (e) { return false; }
}
export function loadVoiceProfile() {
  try { const s = localStorage.getItem(LS_VOICE); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
export function clearVoiceProfile() {
  try { localStorage.removeItem(LS_VOICE); } catch (e) {}
}

/* ---- IndexedDB blob store (recordings, transformed takes) ---- */
const DB_NAME = 'soundmint';
const STORE = 'blobs';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function putBlob(key, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function getBlob(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    req.onsuccess = () => { db.close(); resolve(req.result || null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function deleteBlob(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
