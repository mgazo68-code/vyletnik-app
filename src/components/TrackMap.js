import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SERVER } from '../config';
import { LEAFLET_CSS, LEAFLET_JS } from '../vendor/leaflet';

// Mapa (Leaflet + OpenStreetMap, stejně jako na webu) v WebView.
// Leaflet je přibalený v aplikaci – bez sítě se trasa vykreslí aspoň na prázdném podkladu.
// coords: [[lat, lng], ...]; point: [lat, lng] pro výlet bez trasy; follow: centrovat na poslední bod.
// photos: [{ lat, lng, thumb, index }] – fotky s polohou jako kulaté náhledy (bez náhledu ikona 📷);
// klepnutí zavolá onPhotoPress(index).
const html = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>${LEAFLET_CSS}</style>
<script>${LEAFLET_JS}</script>
<style>html,body,#map{margin:0;height:100%;background:#0d1b26}
.ph{width:34px;height:34px;box-sizing:border-box;border:2px solid #fff;border-radius:50%;overflow:hidden;
background:#3498db;box-shadow:0 1px 4px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;font-size:16px}
.ph img{width:100%;height:100%;object-fit:cover}</style>
</head><body><div id="map"></div><script>
var map = L.map('map', { zoomControl: true }).setView([49.8, 15.5], 7);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
var line = L.polyline([], { color: 'red', weight: 4 }).addTo(map);
var marker = null, fitted = false, fitKey = '', photoLayer = L.layerGroup().addTo(map), photoKey = '';
function photoIcon(p) {
  var el = document.createElement('div');
  el.className = 'ph';
  el.textContent = '📷';
  if (p.thumb) {
    var img = document.createElement('img');
    img.onload = function () { el.textContent = ''; el.appendChild(img); };
    img.src = p.thumb; // offline se nenačte – zůstane ikona
  }
  return L.divIcon({ html: el, className: '', iconSize: [34, 34], iconAnchor: [17, 17] });
}
function setPhotos(photos) {
  var key = JSON.stringify(photos || []);
  if (key === photoKey) return;
  photoKey = key;
  photoLayer.clearLayers();
  (photos || []).forEach(function (p) {
    L.marker([p.lat, p.lng], { icon: photoIcon(p), zIndexOffset: 500 }).addTo(photoLayer)
      .on('click', function () { window.ReactNativeWebView.postMessage(JSON.stringify({ photo: p.index })); });
  });
}
window.update = function (coords, point, follow, photos) {
  line.setLatLngs(coords || []);
  setPhotos(photos);
  var last = point || (coords && coords.length ? coords[coords.length - 1] : null);
  if (last) {
    if (!marker) marker = L.circleMarker(last, { radius: 7, color: '#fff', weight: 2, fillColor: '#3498db', fillOpacity: 1 }).addTo(map);
    else marker.setLatLng(last);
  }
  if (follow && last) {
    map.setView(last, fitted ? map.getZoom() : 16);
    fitted = true;
  } else if (!follow) {
    // Přizpůsobit výřez celému obsahu – znovu pokaždé, když obsah přibude
    // (detail nejdřív ukáže bod výletu a trasa se dotáhne až potom).
    var key = (coords ? coords.length : 0) + '|' + JSON.stringify(point || null) + '|' + photoKey;
    if (key === fitKey) return;
    var b = L.latLngBounds([]);
    if (coords && coords.length > 1) b.extend(line.getBounds());
    if (last) b.extend(last);
    (photos || []).forEach(function (p) { b.extend([p.lat, p.lng]); });
    if (b.isValid()) {
      map.invalidateSize(); // WebView mohl při startu mapy mít ještě jinou velikost
      map.fitBounds(b, { padding: [24, 24], maxZoom: 15 });
      fitted = true;
      fitKey = key;
    }
  }
};
</script></body></html>`;

export default function TrackMap({ coords, point, photos, onPhotoPress, follow = false, style }) {
  const ref = useRef(null);
  const ready = useRef(false);

  const push = () => {
    if (!ready.current || !ref.current) return;
    ref.current.injectJavaScript(
      `window.update(${JSON.stringify(coords || [])}, ${JSON.stringify(point || null)}, ${follow}, ${JSON.stringify(photos || [])}); true;`
    );
  };

  useEffect(push, [coords, point, follow, photos]);

  return (
    <View style={[styles.wrap, style]}>
      <WebView
        ref={ref}
        originWhitelist={['*']}
        source={{ html, baseUrl: SERVER }}
        // Mapa uvnitř posouvací stránky: dotyky (posun, zoom dvěma prsty) patří mapě, ne stránce
        nestedScrollEnabled
        onMessage={(e) => {
          try {
            const msg = JSON.parse(e.nativeEvent.data);
            if (msg.photo != null) onPhotoPress?.(msg.photo);
          } catch { /* nic */ }
        }}
        onLoadEnd={() => {
          ready.current = true;
          push();
        }}
        style={styles.web}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: 10, overflow: 'hidden', backgroundColor: '#0d1b26' },
  web: { flex: 1, backgroundColor: '#0d1b26' },
});
