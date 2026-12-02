import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SERVER } from '../config';
import { LEAFLET_CSS, LEAFLET_JS } from '../vendor/leaflet';

// Mapa (Leaflet + OpenStreetMap, stejně jako na webu) v WebView.
// Leaflet je přibalený v aplikaci – bez sítě se trasa vykreslí aspoň na prázdném podkladu.
// coords: [[lat, lng], ...]; point: [lat, lng] pro výlet bez trasy; follow: centrovat na poslední bod.
const html = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>${LEAFLET_CSS}</style>
<script>${LEAFLET_JS}</script>
<style>html,body,#map{margin:0;height:100%;background:#0d1b26}</style>
</head><body><div id="map"></div><script>
var map = L.map('map', { zoomControl: true }).setView([49.8, 15.5], 7);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
var line = L.polyline([], { color: 'red', weight: 4 }).addTo(map);
var marker = null, fitted = false;
window.update = function (coords, point, follow) {
  line.setLatLngs(coords || []);
  var last = point || (coords && coords.length ? coords[coords.length - 1] : null);
  if (last) {
    if (!marker) marker = L.circleMarker(last, { radius: 7, color: '#fff', weight: 2, fillColor: '#3498db', fillOpacity: 1 }).addTo(map);
    else marker.setLatLng(last);
  }
  if (follow && last) {
    map.setView(last, fitted ? map.getZoom() : 16);
    fitted = true;
  } else if (!fitted) {
    if (coords && coords.length > 1) { map.fitBounds(line.getBounds(), { padding: [20, 20] }); fitted = true; }
    else if (last) { map.setView(last, 14); fitted = true; }
  }
};
</script></body></html>`;

export default function TrackMap({ coords, point, follow = false, style }) {
  const ref = useRef(null);
  const ready = useRef(false);

  const push = () => {
    if (!ready.current || !ref.current) return;
    ref.current.injectJavaScript(
      `window.update(${JSON.stringify(coords || [])}, ${JSON.stringify(point || null)}, ${follow}); true;`
    );
  };

  useEffect(push, [coords, point, follow]);

  return (
    <View style={[styles.wrap, style]}>
      <WebView
        ref={ref}
        originWhitelist={['*']}
        source={{ html, baseUrl: SERVER }}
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
