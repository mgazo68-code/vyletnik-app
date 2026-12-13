// Výpočty nad GPS body a převod na GPX.
// Bod: { lat, lng, ele, time, seg } – seg = číslo úseku (nový úsek po pauze).

export function haversine(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Délka trasy v metrech; úseky oddělené pauzou se nespojují. */
export function trackDistance(points) {
  let d = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].seg === points[i - 1].seg) d += haversine(points[i - 1], points[i]);
  }
  return d;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function toGpx(points, name) {
  const segs = [];
  points.forEach((p) => {
    if (!segs.length || segs[segs.length - 1].seg !== p.seg) segs.push({ seg: p.seg, pts: [] });
    segs[segs.length - 1].pts.push(p);
  });
  const trkseg = segs
    .map(
      (s) =>
        '    <trkseg>\n' +
        s.pts
          .map(
            (p) =>
              `      <trkpt lat="${p.lat.toFixed(7)}" lon="${p.lng.toFixed(7)}">` +
              (p.ele != null ? `<ele>${p.ele.toFixed(1)}</ele>` : '') +
              `<time>${new Date(p.time).toISOString()}</time></trkpt>`
          )
          .join('\n') +
        '\n    </trkseg>'
    )
    .join('\n');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<gpx version="1.1" creator="Výletník app" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    `  <trk>\n    <name>${esc(name || 'Výlet')}</name>\n${trkseg}\n  </trk>\n</gpx>\n`
  );
}

/** Body trasy z GPX s výškou a číslem úseku: [{ lat, lng, ele, seg }] (pro výškový profil). */
export function parseGpxPoints(text) {
  const out = [];
  text.split(/<trkseg\b/).slice(1).forEach((seg, i) => {
    const re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;
    let m;
    while ((m = re.exec(seg))) {
      const lat = /\blat="([-\d.]+)"/.exec(m[1]);
      const lon = /\blon="([-\d.]+)"/.exec(m[1]);
      if (!lat || !lon) continue;
      const ele = /<ele>\s*(-?[\d.]+)\s*<\/ele>/.exec(m[2]);
      out.push({ lat: parseFloat(lat[1]), lng: parseFloat(lon[1]), ele: ele ? parseFloat(ele[1]) : null, seg: i });
    }
  });
  return out;
}

function attr(tag, name) {
  const i = tag.indexOf(' ' + name + '="');
  if (i < 0) return NaN;
  const a = i + name.length + 3;
  return parseFloat(tag.slice(a, tag.indexOf('"', a)));
}

function inner(body, name) {
  const i = body.indexOf('<' + name + '>');
  if (i < 0) return null;
  const a = i + name.length + 2;
  const b = body.indexOf('</' + name + '>', a);
  return b < 0 ? null : body.slice(a, b).trim();
}

/**
 * Celá trasa z GPX jedním průchodem (bez regulárních výrazů – v Hermes jsou pomalé
 * a velký záznam z aplikace jinak na několik sekund zablokoval obrazovku).
 * Vrací { points: [{ lat, lng, ele, seg, t }], motion } – motion jako gpxMotion().
 */
export function parseGpxTrack(text, maxGap = 5 * 60 * 1000) {
  const points = [];
  let seg = -1;
  let pos = 0;
  let nextSeg = text.indexOf('<trkseg', pos);
  for (;;) {
    const s = text.indexOf('<trkpt', pos);
    if (s < 0) break;
    while (nextSeg >= 0 && nextSeg < s) { seg++; nextSeg = text.indexOf('<trkseg', nextSeg + 7); }
    const tagEnd = text.indexOf('>', s);
    if (tagEnd < 0) break;
    const tag = text.slice(s, tagEnd);
    const lat = attr(tag, 'lat');
    const lng = attr(tag, 'lon');
    let body = '';
    if (text[tagEnd - 1] === '/') pos = tagEnd + 1;
    else {
      const e = text.indexOf('</trkpt>', tagEnd);
      body = text.slice(tagEnd + 1, e < 0 ? text.length : e);
      pos = e < 0 ? text.length : e + 8;
    }
    if (!isFinite(lat) || !isFinite(lng)) continue;
    const ele = inner(body, 'ele');
    const time = inner(body, 'time');
    const t = time ? Date.parse(time) : NaN;
    points.push({ lat, lng, ele: ele != null && ele !== '' ? parseFloat(ele) : null, seg: Math.max(seg, 0), t: isFinite(t) ? t : null });
  }

  let movingMs = 0;
  let distance = 0;
  let first = null;
  let last = null;
  let prev = null;
  for (const p of points) {
    if (prev && prev.seg !== p.seg) prev = null;
    if (p.t == null) continue;
    if (first === null || p.t < first) first = p.t;
    if (last === null || p.t > last) last = p.t;
    if (prev) {
      const dt = p.t - prev.t;
      if (dt > 0 && dt <= maxGap) movingMs += dt;
      distance += haversine(prev, p);
    }
    prev = p;
  }
  const motion = first === null || movingMs < 60000 ? null : { movingMs, totalMs: last - first, distance };
  return { points, motion };
}

/**
 * Body pro mapu [[lat, lng], ...] – vynechá body bližší než minMeters k předchozímu
 * (stání na místě, hustý záznam), první a poslední bod zůstanou.
 */
export function mapCoords(points, minMeters = 4) {
  const out = [];
  let prev = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (prev && i < points.length - 1 && haversine(prev, p) < minMeters) continue;
    out.push([p.lat, p.lng]);
    prev = p;
  }
  return out;
}

/** Body trasy z GPX textu jako [[lat, lng], ...]. */
export function parseGpx(text) {
  const out = [];
  const re = /<trkpt[^>]*?lat="([-\d.]+)"[^>]*?lon="([-\d.]+)"|<trkpt[^>]*?lon="([-\d.]+)"[^>]*?lat="([-\d.]+)"/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1]) out.push([parseFloat(m[1]), parseFloat(m[2])]);
    else out.push([parseFloat(m[4]), parseFloat(m[3])]);
  }
  return out;
}

/**
 * Značky fotek pro TrackMap: jen fotky s polohou; index = pořadí v původním seznamu.
 * thumb(p) vrací URL náhledu (nebo null – na mapě pak ikona 📷).
 */
export function photoMarkers(photos, thumb = () => null) {
  return (photos || [])
    .map((p, index) => (p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng, thumb: thumb(p), index } : null))
    .filter(Boolean);
}

/**
 * Čas a tempo z GPX s časy bodů (záznam z aplikace, hodinky…), jinak null.
 * Čas v pohybu = součet časů uvnitř úseků <trkseg> (pauza v aplikaci = nový úsek);
 * mezera mezi body delší než maxGap se počítá jako pauza – stejně jako při záznamu.
 * Vrací { movingMs, totalMs, distance (m) }.
 */
export function gpxMotion(text, maxGap = 5 * 60 * 1000) {
  const segs = text.split(/<trkseg\b/).slice(1);
  let movingMs = 0;
  let distance = 0;
  let first = null;
  let last = null;
  for (const seg of segs) {
    let prev = null;
    const re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g;
    let m;
    while ((m = re.exec(seg))) {
      const lat = /\blat="([-\d.]+)"/.exec(m[1]);
      const lon = /\blon="([-\d.]+)"/.exec(m[1]);
      const time = /<time>\s*([^<]+?)\s*<\/time>/.exec(m[2]);
      if (!lat || !lon || !time) continue;
      const p = { lat: parseFloat(lat[1]), lng: parseFloat(lon[1]), t: Date.parse(time[1]) };
      if (!isFinite(p.t)) continue;
      if (first === null || p.t < first) first = p.t;
      if (last === null || p.t > last) last = p.t;
      if (prev) {
        const dt = p.t - prev.t;
        if (dt > 0 && dt <= maxGap) movingMs += dt;
        distance += haversine(prev, p);
      }
      prev = p;
    }
  }
  if (first === null || movingMs < 60000) return null; // méně než minuta – nemá smysl
  return { movingMs, totalMs: last - first, distance };
}

export function formatDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const formatKm = (m) => (m / 1000).toFixed(2).replace('.', ',') + ' km';

export function todayIso(date = new Date()) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Stoupání a klesání v metrech – stejná metoda s prahem 7 m jako na serveru (gpx_utils.php):
 * změna se započítá, až když se výška od posledního bodu odchýlí aspoň o práh (potlačí šum GPS).
 */
export function trackElevation(points, threshold = 7) {
  let ascent = 0;
  let descent = 0;
  let ref = null;
  let min = null;
  let max = null;
  for (const p of points) {
    if (p.ele == null) continue;
    if (min === null || p.ele < min) min = p.ele;
    if (max === null || p.ele > max) max = p.ele;
    if (ref === null) { ref = p.ele; continue; }
    const d = p.ele - ref;
    if (d >= threshold) { ascent += d; ref = p.ele; }
    else if (d <= -threshold) { descent -= d; ref = p.ele; }
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent), min, max };
}

export const trackAscent = (points, threshold = 7) => trackElevation(points, threshold).ascent;

/** Průměrné tempo „m:ss /km“ z času v pohybu a vzdálenosti. */
export function formatPace(ms, meters) {
  if (meters < 50 || ms < 1000) return '–';
  const secPerKm = Math.round(ms / 1000 / (meters / 1000));
  if (secPerKm >= 6000) return '–'; // přes 100 min/km – stojíš
  return `${Math.floor(secPerKm / 60)}:${String(secPerKm % 60).padStart(2, '0')} /km`;
}

/**
 * Výškový profil: výška podle ujeté vzdálenosti, zprůměrovaná do `buckets` dílů.
 * Vrací pole výšek (null = díl bez údaje), nebo null, když výšky chybí.
 */
export function elevationProfile(points, buckets = 60) {
  const withEle = [];
  let d = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0 && points[i].seg === points[i - 1].seg) d += haversine(points[i - 1], points[i]);
    if (points[i].ele != null) withEle.push({ d, ele: points[i].ele });
  }
  if (withEle.length < 2 || d <= 0) return null;
  const sum = new Array(buckets).fill(0);
  const cnt = new Array(buckets).fill(0);
  for (const p of withEle) {
    const b = Math.min(buckets - 1, Math.floor((p.d / d) * buckets));
    sum[b] += p.ele;
    cnt[b]++;
  }
  // díly bez bodu doplnit předchozí hodnotou, ať profil nemá díry
  const out = [];
  let last = null;
  for (let i = 0; i < buckets; i++) {
    if (cnt[i]) last = sum[i] / cnt[i];
    out.push(last);
  }
  return out;
}
