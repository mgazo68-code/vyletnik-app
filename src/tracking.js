/**
 * Záznam polohy.
 * - V APK: služba na pozadí (foreground service s notifikací) – běží i se zhasnutým
 *   displejem a po zavření aplikace. Body zapisuje úloha TASK níže.
 * - V Expo Go: pozadí není k dispozici, poloha se sleduje jen s otevřenou aplikací.
 * Body se ukládají do AsyncStorage (klíč POINTS) hned po každé dávce,
 * aby se nic neztratilo, když Android aplikaci ukončí.
 * Výška bodu (ele) je nadmořská – GPS hlásí výšku nad elipsoidem, přepočet je v geoid.js.
 * Body s msl: 1 už jsou přepočtené (starší záznamy se přepočtou při načtení).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { haversine } from './geo';
import { mslAltitude } from './geoid';

export const TASK = 'vyletnik-location';
const POINTS = 'vyletnik.points';
const SEG = 'vyletnik.seg';
export const MAX_ACCURACY = 30; // body s horší přesností (m) se zahodí
export const MIN_STEP = 3; // menší posun (m) se nezapisuje

export const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let cache = null;
let seg = null;
let lastAccuracy = null;
let fgSub = null;
let queue = Promise.resolve();
const listeners = new Set();

export async function loadPoints() {
  if (!cache) {
    try {
      const raw = await AsyncStorage.getItem(POINTS);
      cache = raw ? JSON.parse(raw) : [];
      for (const p of cache) {
        if (!p.msl) {
          p.ele = mslAltitude(p.lat, p.lng, p.ele);
          p.msl = 1;
        }
      }
    } catch {
      cache = [];
    }
  }
  return cache;
}

async function currentSeg() {
  if (seg === null) seg = parseInt((await AsyncStorage.getItem(SEG)) || '0', 10);
  return seg;
}

export function appendLocations(locations) {
  queue = queue
    .then(async () => {
      const pts = await loadPoints();
      const s = await currentSeg();
      let added = false;
      for (const loc of locations) {
        const c = loc.coords;
        lastAccuracy = c.accuracy;
        if (c.accuracy != null && c.accuracy > MAX_ACCURACY) continue;
        const p = {
          lat: c.latitude,
          lng: c.longitude,
          ele: mslAltitude(c.latitude, c.longitude, c.altitude ?? null),
          msl: 1,
          time: loc.timestamp,
          seg: s,
        };
        const last = pts[pts.length - 1];
        if (last && last.seg === s && haversine(last, p) < MIN_STEP) continue;
        pts.push(p);
        added = true;
      }
      if (added) await AsyncStorage.setItem(POINTS, JSON.stringify(pts));
      const copy = pts.slice();
      listeners.forEach((fn) => fn(copy, lastAccuracy));
    })
    .catch(() => {});
  return queue;
}

// Úloha musí být definovaná při startu JS (import v index.js), i když aplikace běží bez UI.
TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error || !data?.locations?.length) return;
  await appendLocations(data.locations);
});

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function startTracking(newSegment) {
  if (newSegment) {
    seg = (await currentSeg()) + 1;
    await AsyncStorage.setItem(SEG, String(seg));
  }
  const base = {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 3000,
    distanceInterval: MIN_STEP,
  };
  if (isExpoGo) {
    fgSub = await Location.watchPositionAsync(base, (loc) => appendLocations([loc]));
    return;
  }
  await Location.startLocationUpdatesAsync(TASK, {
    ...base,
    activityType: Location.ActivityType.Fitness,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'Výletník nahrává trasu',
      notificationBody: 'Záznam běží i se zhasnutým displejem.',
      notificationColor: '#27ae60',
      killServiceOnDestroy: false,
    },
  });
}

export async function isTracking() {
  if (isExpoGo) return !!fgSub;
  try {
    return await Location.hasStartedLocationUpdatesAsync(TASK);
  } catch {
    return false;
  }
}

export async function stopTracking() {
  fgSub?.remove();
  fgSub = null;
  if (!isExpoGo && (await isTracking())) await Location.stopLocationUpdatesAsync(TASK);
  await queue;
}

export async function resetTrack() {
  await stopTracking();
  cache = [];
  seg = 0;
  await AsyncStorage.multiRemove([POINTS, SEG]);
}
