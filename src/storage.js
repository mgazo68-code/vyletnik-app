import AsyncStorage from '@react-native-async-storage/async-storage';
import { loadPoints, resetTrack } from './tracking';

// Rozpracovaný záznam – přežije zavření aplikace.
// Meta údaje (fotky, čas, stav) jsou zde; body trasy spravuje tracking.js.
const DRAFT = 'vyletnik.draft';
const LAST_LOCATION = 'vyletnik.lastLocation';

export async function loadDraft() {
  try {
    const raw = await AsyncStorage.getItem(DRAFT);
    const meta = raw ? JSON.parse(raw) : null;
    const points = await loadPoints();
    if (!meta && !points.length) return null;
    return { ...(meta || {}), points };
  } catch {
    return null;
  }
}

export function saveDraft(draft) {
  const { points, ...meta } = draft || {}; // eslint-disable-line no-unused-vars
  return AsyncStorage.setItem(DRAFT, JSON.stringify(meta));
}

export async function clearDraft() {
  await resetTrack();
  await AsyncStorage.removeItem(DRAFT);
}

export async function loadLastLocation() {
  const v = await AsyncStorage.getItem(LAST_LOCATION);
  return v ? parseInt(v, 10) : null;
}
export const saveLastLocation = (id) => AsyncStorage.setItem(LAST_LOCATION, String(id));
