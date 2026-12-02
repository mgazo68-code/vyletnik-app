import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { Alert } from 'react-native';
import { loadPoints } from './tracking';

const MAX_SIDE = 2000; // stejné jako webová verze (resizeImage)
const FRESH_MS = 2 * 60 * 1000; // poloha starší než 2 minuty se k fotce nehodí

// Zmenší fotku v telefonu a uloží ji jako JPEG se správně otočenými pixely,
// takže na server jde menší soubor a nezáleží na EXIF orientaci.
// Zmenšením se EXIF ztratí – poloha a čas pořízení se proto vrací zvlášť:
// { uri, lat, lng, takenAt (ms) } (null = neznámé), server je uloží k fotce pro mapu výletu.
async function prepare(asset, meta = {}) {
  const { uri, width, height } = asset;
  const ctx = ImageManipulator.manipulate(uri);
  if (width && height && Math.max(width, height) > MAX_SIDE) {
    ctx.resize(width >= height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const ref = await ctx.renderAsync();
  const result = await ref.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  // některé verze vracejí holou cestu bez schématu – doplnit file://
  const out = result.uri.startsWith('/') ? 'file://' + result.uri : result.uri;
  const exif = exifMeta(asset.exif);
  return {
    uri: out,
    lat: meta.lat ?? exif.lat ?? null,
    lng: meta.lng ?? exif.lng ?? null,
    takenAt: meta.takenAt ?? exif.takenAt ?? null,
  };
}

// GPS v EXIFu: Android ji vrací jako číslo ve stupních, jinde bývá [st, min, s] nebo "50/1,3/1,…"
function gpsValue(v, ref) {
  let deg = null;
  if (typeof v === 'number') deg = v;
  else {
    const parts = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : null;
    if (parts && parts.length >= 3) {
      const n = (x) => {
        const [a, b] = String(x).split('/').map(Number);
        return b ? a / b : a;
      };
      deg = n(parts[0]) + n(parts[1]) / 60 + n(parts[2]) / 3600;
    } else if (typeof v === 'string') deg = parseFloat(v);
  }
  if (deg == null || !isFinite(deg)) return null;
  if ((ref === 'S' || ref === 'W') && deg > 0) deg = -deg;
  return deg;
}

/** Poloha a čas pořízení z EXIFu fotky z galerie. */
function exifMeta(exif) {
  if (!exif) return {};
  const lat = gpsValue(exif.GPSLatitude, exif.GPSLatitudeRef);
  const lng = gpsValue(exif.GPSLongitude, exif.GPSLongitudeRef);
  const okPos =
    lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);

  // "2026:12:02 14:05:33" je místní čas fotoaparátu; OffsetTimeOriginal "+01:00", pokud je
  let takenAt = null;
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(exif.DateTimeOriginal || exif.DateTime || '');
  if (m && +m[1] > 1990) {
    const off = /^[+-]\d{2}:\d{2}$/.test(exif.OffsetTimeOriginal || '') ? exif.OffsetTimeOriginal : null;
    takenAt = off
      ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${off}`)
      : new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    if (!isFinite(takenAt)) takenAt = null;
  }
  return okPos ? { lat, lng, takenAt } : { takenAt };
}

/**
 * Aktuální poloha pro fotku z fotoaparátu: poslední bod nahrávané trasy, jinak poslední
 * známá poloha telefonu, jinak krátké zjištění polohy. O oprávnění se znovu neptá.
 */
async function currentPosition() {
  try {
    const pts = await loadPoints();
    const last = pts[pts.length - 1];
    if (last && Date.now() - last.time < FRESH_MS) return { lat: last.lat, lng: last.lng };

    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return {};
    const known = await Location.getLastKnownPositionAsync({ maxAge: FRESH_MS, requiredAccuracy: 100 });
    const pos =
      known ||
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
      ]));
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : {};
  } catch {
    return {}; // bez polohy – fotka se uloží i tak
  }
}

export async function takePhoto() {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Fotoaparát', 'Bez oprávnění k fotoaparátu nelze fotit.');
    return [];
  }
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 });
  if (res.canceled) return [];
  const takenAt = Date.now();
  const pos = await currentPosition();
  return Promise.all(res.assets.map((a) => prepare(a, { ...pos, takenAt })));
}

export async function pickPhotos() {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    allowsMultipleSelection: true,
    quality: 1,
    exif: true, // poloha a čas pořízení
  });
  if (res.canceled) return [];
  return Promise.all(res.assets.map((a) => prepare(a)));
}
