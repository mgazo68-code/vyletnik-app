import { API, SERVER } from './config';

async function request(path, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(API + path, { ...options, signal: controller.signal });
  } catch (e) {
    throw new Error('Server není dostupný. Je v telefonu zapnutý Tailscale?');
  } finally {
    clearTimeout(timer);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Server vrátil neplatnou odpověď (${res.status}).`);
  }
  if (!res.ok) throw new Error(data?.error || `Chyba serveru (${res.status}).`);
  return data;
}

export const fileUrl = (path) => (path ? SERVER + path : null);

export const getTrips = (offset = 0, limit = 40) => request(`trips.php?limit=${limit}&offset=${offset}`);
export const getTrip = (id) => request(`trip.php?id=${id}`);
export const getLocations = () => request('locations.php');

export function createTrip(fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== '') form.append(k, String(v));
  });
  return request('trip_create.php', { method: 'POST', body: form }, 60000);
}

export function uploadPhoto(tripId, uri) {
  const form = new FormData();
  form.append('trip_id', String(tripId));
  form.append('photo', { uri, name: 'photo.jpg', type: 'image/jpeg' });
  return request('trip_photos.php', { method: 'POST', body: form }, 120000);
}

export async function getGpxText(path) {
  const res = await fetch(SERVER + path);
  if (!res.ok) throw new Error('GPX se nepodařilo načíst.');
  return res.text();
}
