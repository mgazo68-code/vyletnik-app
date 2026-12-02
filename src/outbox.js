/**
 * Fronta výletů a fotek k odeslání na server.
 *
 * Výlet se nejdřív uloží sem (údaje, GPX a kopie fotek v úložišti aplikace) a teprve
 * potom se odesílá. Když server není dostupný, zůstane ve frontě a odešle se při další
 * synchronizaci (start aplikace, návrat do aplikace, každou minutu, stažení seznamu dolů).
 *
 * Výlet i každá fotka mají ID z telefonu (client_id), takže opakované odeslání po
 * přerušeném spojení na serveru nic nezdvojí.
 *
 * Položka: { id, kind: 'trip' | 'photos', title, createdAt, tripId, fields?, hasGpx?,
 *            photos: [{ id, uri, lat, lng, takenAt, done, error? }], error }
 */
import { useEffect, useState } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import { createTrip, uploadPhoto } from './api';

const DIR = new Directory(Paths.document, 'outbox');
const LIST = new File(DIR, 'outbox.json');

let items = null; // načtený seznam
let state = { syncing: false, progress: null, offline: false, lastError: null };
const listeners = new Set();
const created = new Map(); // id položky → id výletu na serveru (pro obrazovku uložení)

export function newId() {
  const rnd = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rnd()}-${rnd()}`;
}

function ensureDir() {
  try {
    DIR.create({ intermediates: true, idempotent: true });
  } catch {
    // už existuje
  }
}

async function load() {
  if (items) return items;
  try {
    items = LIST.exists ? JSON.parse(await LIST.text()) : [];
  } catch {
    items = [];
  }
  return items;
}

async function persist() {
  ensureDir();
  await LIST.write(JSON.stringify(items));
  emit();
}

function emit() {
  const snap = { items: (items || []).slice(), ...state };
  listeners.forEach((fn) => fn(snap));
}

function setState(patch) {
  state = { ...state, ...patch };
  emit();
}

export function subscribeOutbox(fn) {
  listeners.add(fn);
  load().then(() => fn({ items: items.slice(), ...state }));
  return () => listeners.delete(fn);
}

/** Hook: { items, syncing, progress, offline, lastError } */
export function useOutbox() {
  const [snap, setSnap] = useState({ items: items ? items.slice() : [], ...state });
  useEffect(() => subscribeOutbox(setSnap), []);
  return snap;
}

const gpxFile = (id) => new File(DIR, `${id}.gpx`);

// Fotku zkopírovat do úložiště aplikace – soubory z fotoaparátu/úprav leží v mezipaměti,
// kterou může Android kdykoli vyčistit.
// Poloha a čas pořízení jdou s fotkou dál na server (mapa výletu).
async function keepPhoto({ uri, lat = null, lng = null, takenAt = null }) {
  const id = newId();
  ensureDir();
  const dest = new File(DIR, `${id}.jpg`);
  await new File(uri).copy(dest);
  return { id, uri: dest.uri, lat, lng, takenAt, done: false };
}

function removeFiles(item) {
  const del = (f) => { try { if (f.exists) f.delete(); } catch { /* nic */ } };
  if (item.hasGpx) del(gpxFile(item.id));
  item.photos.forEach((p) => del(new File(p.uri)));
}

/** Zařadí nový výlet. fields = pole pro trip_create.php; vrací id položky. */
export async function enqueueTrip({ fields, gpxText, photos }) {
  await load();
  const id = newId();
  ensureDir();
  if (gpxText) await gpxFile(id).write(gpxText);
  const kept = [];
  for (const p of photos || []) kept.push(await keepPhoto(p));
  items.push({
    id, kind: 'trip', title: fields.title, createdAt: Date.now(),
    tripId: null, fields, hasGpx: !!gpxText, photos: kept, error: null,
  });
  await persist();
  return id;
}

/** Zařadí fotky k výletu, který už je na serveru. */
export async function enqueuePhotos(tripId, title, photos) {
  await load();
  const id = newId();
  const kept = [];
  for (const p of photos) kept.push(await keepPhoto(p));
  items.push({ id, kind: 'photos', title, createdAt: Date.now(), tripId, photos: kept, error: null });
  await persist();
  return id;
}

export async function removeItem(id) {
  await load();
  const item = items.find((i) => i.id === id);
  if (!item) return;
  removeFiles(item);
  items = items.filter((i) => i.id !== id);
  await persist();
}

/** Po smazání výletu: zahodit fotky, které k němu ještě čekají na odeslání. */
export async function removeItemsForTrip(tripId) {
  await load();
  const drop = items.filter((i) => i.kind === 'photos' && i.tripId === tripId);
  if (!drop.length) return;
  drop.forEach(removeFiles);
  items = items.filter((i) => !drop.includes(i));
  await persist();
}

/** Zrušit chybu u položek, aby se příští synchronizace pokusila znovu. */
export async function retryFailed() {
  await load();
  items.forEach((i) => { i.error = null; i.photos.forEach((p) => { delete p.error; }); });
  await persist();
}

export const createdTripId = (itemId) => created.get(itemId) ?? null;
export const getItem = (itemId) => (items || []).find((i) => i.id === itemId) ?? null;

/** Fotky čekající na odeslání k danému výletu (pro detail). */
export const pendingPhotosFor = (snapItems, tripId) =>
  snapItems.filter((i) => i.tripId === tripId).flatMap((i) => i.photos.filter((p) => !p.done));

// Jedna synchronizace naráz; volání během běhu naplánuje ještě jeden běh po něm.
let chain = Promise.resolve();
let queued = null;

export function sync() {
  if (queued) return queued;
  queued = chain.then(() => {
    queued = null;
    return runSync();
  });
  chain = queued.catch(() => {});
  return queued;
}

async function runSync() {
  await load();
  const tried = new Set();
  const todo = () => items.find((i) => !i.error && !tried.has(i.id));
  if (!todo()) {
    setState({ offline: false });
    return { offline: false };
  }
  setState({ syncing: true, lastError: null });
  try {
    let item;
    while ((item = todo())) {
      tried.add(item.id);
      try {
        await sendItem(item);
      } catch (e) {
        if (e.temporary) {
          // server nedostupný – nemá smysl zkoušet další položky
          setState({ offline: true, lastError: e.message });
          return { offline: true };
        }
        item.error = e.message; // server položku odmítl – nechat na uživateli
        await persist();
      }
    }
    setState({ offline: false });
    return { offline: false };
  } finally {
    setState({ syncing: false, progress: null });
  }
}

async function sendItem(item) {
  const label = item.title ? `„${item.title}“` : 'výlet';
  if (item.kind === 'trip' && !item.tripId) {
    setState({ progress: `Odesílám ${label}…` });
    const fields = { ...item.fields };
    if (item.hasGpx) {
      try {
        fields.gpx_text = await gpxFile(item.id).text();
      } catch {
        // GPX soubor chybí – odeslat výlet bez trasy
      }
    }
    const res = await createTrip(fields, item.id);
    item.tripId = res.id;
    await persist();
  }
  const total = item.photos.length;
  for (let i = 0; i < total; i++) {
    const p = item.photos[i];
    if (p.done || p.error) continue;
    setState({ progress: `${label}: fotka ${i + 1} z ${total}…` });
    try {
      await uploadPhoto(item.tripId, p.uri, p.id, p);
      p.done = true;
    } catch (e) {
      if (!e.localFile) throw e;
      p.error = e.message; // soubor v telefonu zmizel – přeskočit
    }
    await persist();
  }
  if (item.photos.some((p) => p.error)) {
    item.error = 'Některé fotky se nepodařilo načíst z telefonu.';
    await persist();
    created.set(item.id, item.tripId);
    return;
  }
  created.set(item.id, item.tripId);
  removeFiles(item);
  items = items.filter((i) => i.id !== item.id);
  await persist();
}
