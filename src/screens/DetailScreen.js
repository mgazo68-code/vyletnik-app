import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Image, Linking, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fileUrl, getGpxText, getTrip, uploadPhoto } from '../api';
import Button from '../components/Button';
import PhotoViewer from '../components/PhotoViewer';
import TrackMap from '../components/TrackMap';
import { SERVER } from '../config';
import { parseGpx } from '../geo';
import { pickPhotos, takePhoto } from '../photos';
import { colors } from '../theme';

export default function DetailScreen({ id, onBack }) {
  const [trip, setTrip] = useState(null);
  const [coords, setCoords] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [viewer, setViewer] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const t = await getTrip(id);
      setTrip(t);
      if (t.gpx) {
        getGpxText(t.gpx).then((txt) => setCoords(parseGpx(txt))).catch(() => setCoords([]));
      } else setCoords([]);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (viewer !== null) { setViewer(null); return true; }
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, viewer]);

  const addPhotos = async (fn) => {
    try {
      const list = await fn();
      for (let i = 0; i < list.length; i++) {
        setBusy(`Nahrávám fotku ${i + 1} z ${list.length}…`);
        await uploadPhoto(id, list[i].uri);
      }
      if (list.length) await load();
    } catch (e) {
      Alert.alert('Fotka', e.message);
    } finally {
      setBusy(null);
    }
  };

  const photoUris = (trip?.photos || []).map((p) => fileUrl(p.url));
  // mřížka ukazuje malé náhledy, plná velikost se stahuje až v prohlížeči fotek
  const thumbUris = (trip?.photos || []).map((p) => fileUrl(p.thumb || p.url));
  const point = trip?.lat != null && trip?.lng != null ? [trip.lat, trip.lng] : null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.green} />}
      >
        <View style={styles.header}>
          <Button title="←" small color={colors.card} onPress={onBack} />
          <Text style={styles.h1} numberOfLines={2}>{trip?.title || 'Výlet'}</Text>
        </View>

        {error && <Text style={styles.error}>{error}</Text>}
        {!trip && !error && <ActivityIndicator color={colors.green} style={{ marginTop: 40 }} />}

        {trip && (
          <>
            <View style={styles.stats}>
              <Stat label="Datum" value={trip.date.split('-').reverse().join('. ')} />
              <Stat label="Vzdálenost" value={trip.distance != null ? `${trip.distance} km` : '–'} green />
              <Stat label="Převýšení" value={trip.ascent != null ? `↑ ${trip.ascent} m` : '–'} />
            </View>

            <Text style={styles.line}>
              <Text style={styles.b}>Lokalita: </Text>
              {[trip.country, trip.region, trip.location].filter(Boolean).join(' → ')}
            </Text>
            {trip.place_name ? (
              <Text style={styles.line}><Text style={styles.b}>Místo: </Text>{trip.place_name}</Text>
            ) : null}
            {trip.ele_min != null ? (
              <Text style={styles.line}>
                <Text style={styles.b}>Výška: </Text>{trip.ele_min}–{trip.ele_max} m · ↓ {trip.descent} m
              </Text>
            ) : null}
            {trip.description ? <Text style={[styles.line, { marginTop: 8 }]}>{trip.description}</Text> : null}

            {(coords.length > 1 || point) && (
              <TrackMap coords={coords} point={coords.length > 1 ? null : point} style={styles.map} />
            )}

            <Text style={styles.h2}>Fotky ({photoUris.length})</Text>
            <View style={styles.grid}>
              {thumbUris.map((u, i) => (
                <Pressable key={u} onPress={() => setViewer(i)} style={styles.cell}>
                  <Image source={{ uri: u }} style={styles.photo} />
                </Pressable>
              ))}
            </View>

            {busy ? (
              <View style={styles.busy}>
                <ActivityIndicator color={colors.green} />
                <Text style={styles.busyText}>{busy}</Text>
              </View>
            ) : (
              <View style={styles.row}>
                <Button title="📷 Vyfotit" color={colors.blue} onPress={() => addPhotos(takePhoto)} style={styles.flex} />
                <Button title="🖼 Z galerie" color={colors.blue} onPress={() => addPhotos(pickPhotos)} style={styles.flex} />
              </View>
            )}

            <Button
              title="Otevřít na webu (editace)"
              small
              color={colors.card}
              onPress={() => Linking.openURL(`${SERVER}detail.php?id=${trip.id}`)}
              style={{ marginTop: 16 }}
            />
          </>
        )}
      </ScrollView>
      <PhotoViewer uris={photoUris} thumbs={thumbUris} index={viewer} onClose={() => setViewer(null)} />
    </SafeAreaView>
  );
}

function Stat({ label, value, green }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, green && { color: colors.greenText }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  h1: { color: colors.text, fontSize: 22, fontWeight: 'bold', flex: 1 },
  h2: { color: colors.text, fontSize: 18, fontWeight: 'bold', marginTop: 16, marginBottom: 8 },
  stats: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  stat: { flex: 1, backgroundColor: colors.card, borderRadius: 8, padding: 10, alignItems: 'center' },
  statLabel: { color: colors.muted, fontSize: 12 },
  statValue: { color: colors.text, fontSize: 16, fontWeight: 'bold', marginTop: 2 },
  line: { color: colors.text, fontSize: 15, marginBottom: 4 },
  b: { fontWeight: 'bold' },
  map: { height: 300, marginTop: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  cell: { width: '33.33%', padding: 3 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 6, backgroundColor: colors.card },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  flex: { flex: 1 },
  error: { color: colors.red, marginVertical: 12 },
  busy: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  busyText: { color: colors.text, fontSize: 16 },
});
