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

/** Stoupání v metrech – stejná metoda s prahem 7 m jako na serveru (gpx_utils.php). */
export function trackAscent(points, threshold = 7) {
  let ascent = 0;
  let ref = null;
  for (const p of points) {
    if (p.ele == null) continue;
    if (ref === null) { ref = p.ele; continue; }
    const d = p.ele - ref;
    if (d >= threshold) { ascent += d; ref = p.ele; }
    else if (d <= -threshold) ref = p.ele;
  }
  return Math.round(ascent);
}
