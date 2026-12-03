import { File } from 'expo-file-system';
import { API, SERVER } from './config';

// Chyba požadavku. temporary = server nebyl k dispozici (bez signálu, vypnutý počítač,
// vypnutý Tailscale, chyba 5xx) – má smysl to zkusit později znovu.
function apiError(message, temporary) {
  const e = new Error(message);
  e.temporary = temporary;
  return e;
}

async function request(path, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(API + path, { ...options, signal: controller.signal });
  } catch (e) {
    const reason = e?.name === 'AbortError' ? 'vypršel časový limit' : e?.message || String(e);
    throw apiError(`Server není dostupný (${reason}).`, true);
  } finally {
    clearTimeout(timer);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw apiError(`Server vrátil neplatnou odpověď (${res.status}).`, true);
  }
  if (!res.ok) throw apiError(data?.error || `Chyba serveru (${res.status}).`, res.status >= 500);
  return data;
}

export const fileUrl = (path) => (path ? SERVER + path : null);

// filter: { q, year } – hledaný text (bez ohledu na diakritiku) a rok
export function getTrips(offset = 0, limit = 40, filter = {}) {
  let url = `trips.php?limit=${limit}&offset=${offset}`;
  if (filter.q) url += `&q=${encodeURIComponent(filter.q)}`;
  if (filter.year) url += `&year=${filter.year}`;
  return request(url);
}
export const getYears = () => request('years.php');
export const getStats = () => request('stats.php');
export const getTrip = (id) => request(`trip.php?id=${id}`);
export const getLocations = () => request('locations.php');

/**
 * Úprava výletu (jen online). fields jako u createTrip – prázdná hodnota údaj smaže.
 * deletePhotos = id fotek ke smazání. Vrací aktuální detail výletu (jako getTrip).
 */
export function updateTrip(id, fields, deletePhotos = []) {
  const form = new FormData();
  form.append('id', String(id));
  Object.entries(fields).forEach(([k, v]) => form.append(k, v == null ? '' : String(v)));
  if (deletePhotos.length) form.append('delete_photos', deletePhotos.join(','));
  return request('trip_update.php', { method: 'POST', body: form });
}

/** Smaže celý výlet i s fotkami a trasou (jen online). */
export function deleteTrip(id) {
  const form = new FormData();
  form.append('id', String(id));
  return request('trip_delete.php', { method: 'POST', body: form });
}

// clientId: ID výletu z telefonu – server podle něj pozná opakované odeslání téhož výletu
export function createTrip(fields, clientId) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== '') form.append(k, String(v));
  });
  if (clientId) form.append('client_id', clientId);
  return request('trip_create.php', { method: 'POST', body: form }, 60000);
}

// Fotka se posílá jako base64 text – přikládání souboru do FormData na Androidu selhávalo
// ještě před odesláním požadavku.
// meta: { lat, lng, takenAt } – poloha a čas pořízení pro značku na mapě výletu
export async function uploadPhoto(tripId, uri, clientId, meta = {}) {
  let data;
  try {
    data = await new File(uri).base64();
  } catch (e) {
    const err = new Error(`Fotku se nepodařilo načíst z telefonu (${e?.message || e}).`);
    err.localFile = true;
    throw err;
  }
  const form = new FormData();
  form.append('trip_id', String(tripId));
  form.append('photo_base64', data);
  if (clientId) form.append('client_id', clientId);
  if (meta.lat != null && meta.lng != null) {
    form.append('lat', String(meta.lat));
    form.append('lng', String(meta.lng));
  }
  if (meta.takenAt) form.append('taken_at', String(meta.takenAt));
  return request('trip_photos.php', { method: 'POST', body: form }, 180000);
}

export async function getGpxText(path) {
  let res;
  try {
    res = await fetch(SERVER + path);
  } catch (e) {
    throw apiError(`Server není dostupný (${e?.message || e}).`, true);
  }
  if (!res.ok) throw apiError('GPX se nepodařilo načíst.', res.status >= 500);
  return res.text();
}
