/**
 * Offline mezipaměť: poslední stažená data ze serveru (seznam výletů, detaily, lokality,
 * GPX) a náhledy fotek. Ukládá se do souborů v úložišti aplikace, ne do AsyncStorage –
 * ta má na Androidu limit 6 MB a drží se v ní body právě nahrávané trasy.
 */
import { useEffect, useMemo } from 'react';
import { Image } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';

const ROOT = new Directory(Paths.document, 'offline');
const DATA = new Directory(ROOT, 'data');
const IMG = new Directory(ROOT, 'img');
const MAX_IMAGES = 600; // ~40 kB na náhled → do ~25 MB

function ensure(dir) {
  try {
    dir.create({ intermediates: true, idempotent: true });
  } catch {
    // už existuje
  }
}

const safe = (key) => String(key).replace(/[^A-Za-z0-9_-]/g, '_');

// Krátký otisk adresy jako název souboru (djb2 + délka)
function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(36) + str.length.toString(36);
}

/** Vrátí { data, savedAt } nebo null. */
export async function loadCached(key) {
  try {
    const f = new File(DATA, safe(key) + '.json');
    if (!f.exists) return null;
    return JSON.parse(await f.text());
  } catch {
    return null;
  }
}

export async function saveCached(key, data) {
  try {
    ensure(DATA);
    const f = new File(DATA, safe(key) + '.json');
    await f.write(JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // mezipaměť není nutná pro funkci aplikace
  }
}

/** Po smazání výletu: zahodit jeho detail a vyřadit ho z uloženého seznamu. */
export async function forgetTrip(id, gpx) {
  const keys = ['trip-' + id];
  if (gpx) keys.push('track-' + gpx, 'motion-' + gpx, 'profile-' + gpx);
  for (const k of keys) {
    try {
      const f = new File(DATA, safe(k) + '.json');
      if (f.exists) f.delete();
    } catch {
      // nevadí
    }
  }
  const list = await loadCached('trips');
  if (list?.data) await saveCached('trips', list.data.filter((t) => t.id !== id));
}

/**
 * Stáhne do telefonu detaily výletů, které tam ještě nejsou (na pozadí, po jednom).
 * fetchTrip = getTrip z api.js. Při nedostupném serveru skončí.
 */
let prefetching = false;
export async function prefetchTrips(ids, fetchTrip) {
  if (prefetching) return;
  prefetching = true;
  try {
    for (const id of ids) {
      const f = new File(DATA, safe('trip-' + id) + '.json');
      if (f.exists) continue;
      try {
        await saveCached('trip-' + id, await fetchTrip(id));
      } catch (e) {
        if (e.temporary) break;
      }
    }
  } finally {
    prefetching = false;
  }
}

export function formatSavedAt(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// --- náhledy fotek ---

const imgFile = (url) => new File(IMG, hash(url) + '.jpg');
const downloading = new Set();

/** Lokální kopie obrázku, pokud ji máme, jinak původní adresa. */
export function localUri(url) {
  if (!url || !/^https?:/.test(url)) return url;
  try {
    const f = imgFile(url);
    if (f.exists) return f.uri;
  } catch {
    // ignorovat
  }
  return url;
}

/** Stáhne obrázek do mezipaměti (na pozadí, každý jen jednou). */
export async function prefetchImage(url) {
  if (!url || !/^https?:/.test(url) || downloading.has(url)) return;
  const f = imgFile(url);
  if (f.exists) return;
  downloading.add(url);
  try {
    ensure(IMG);
    await File.downloadFileAsync(url, f, { idempotent: true });
  } catch {
    try { if (f.exists) f.delete(); } catch { /* nic */ }
  } finally {
    downloading.delete(url);
  }
}

/** Image, který si obrázek uloží a příště (i offline) ho zobrazí z telefonu. */
export function CachedImage({ uri, ...props }) {
  const src = useMemo(() => localUri(uri), [uri]);
  useEffect(() => {
    if (src === uri) prefetchImage(uri);
  }, [src, uri]);
  return <Image source={{ uri: src }} {...props} />;
}

/** Smaže nejstarší náhledy nad limit. Volá se jednou při startu. */
export function pruneImages() {
  try {
    if (!IMG.exists) return;
    const files = IMG.list().filter((f) => f instanceof File);
    if (files.length <= MAX_IMAGES) return;
    files
      .map((f) => ({ f, t: f.modificationTime ?? 0 }))
      .sort((a, b) => a.t - b.t)
      .slice(0, files.length - MAX_IMAGES)
      .forEach(({ f }) => f.delete());
  } catch {
    // ignorovat
  }
}
