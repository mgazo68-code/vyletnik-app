import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Image, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deleteTrip, fileUrl, getGpxText, getTrip } from '../api';
import { CachedImage, forgetTrip, formatSavedAt, loadCached, localUri, saveCached } from '../cache';
import Button from '../components/Button';
import ElevationProfile from '../components/ElevationProfile';
import PhotoViewer from '../components/PhotoViewer';
import TrackMap from '../components/TrackMap';
import {
  elevationProfile, formatDuration, formatPace, mapCoords, parseGpxTrack, photoMarkers, trackDistance,
} from '../geo';
import { enqueuePhotos, getItem, pendingPhotosFor, removeItemsForTrip, sync, useOutbox } from '../outbox';
import { pickPhotos, takePhoto } from '../photos';
import { colors } from '../theme';

export default function DetailScreen({ id, summary, onBack, onEdit }) {
  const [trip, setTrip] = useState(null);
  const [coords, setCoords] = useState([]);
  const [motion, setMotion] = useState(null); // čas v pohybu a tempo z časů v GPX
  const [profile, setProfile] = useState(null); // výškový profil { bars, km } z výšek v GPX
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [savedAt, setSavedAt] = useState(null); // údaje z mezipaměti (offline)
  const [partial, setPartial] = useState(false); // offline a bez uloženého detailu – jen údaje ze seznamu
  const outbox = useOutbox();
  const pending = pendingPhotosFor(outbox.items, id);

  // Trasa: ze serveru, jinak z telefonu (ukládají se rovnou body, ne celý GPX)
  const loadTrack = async (gpx) => {
    if (!gpx) {
      setMotion(null);
      setProfile(null);
      return setCoords([]);
    }
    const key = 'track-' + gpx;
    const motionKey = 'motion-' + gpx;
    const profileKey = 'profile-' + gpx;
    const showCached = async () => {
      const [cached, cachedMotion, cachedProfile] = await Promise.all([
        loadCached(key), loadCached(motionKey), loadCached(profileKey),
      ]);
      if (!cached) return false;
      setCoords(cached.data || []);
      setMotion(cachedMotion?.data || null);
      setProfile(cachedProfile?.data || null);
      return true;
    };
    // Trasu z telefonu ukázat hned, ze serveru ji jen obnovit
    const hadCache = await showCached();
    try {
      const text = await getGpxText(gpx);
      // nechat obrazovku nejdřív vykreslit, parsování velkého GPX chvíli trvá
      await new Promise((r) => setTimeout(r, 50));
      const { points, motion: mo } = parseGpxTrack(text);
      const c = mapCoords(points);
      const bars = elevationProfile(points);
      const pr = bars ? { bars, km: trackDistance(points) / 1000 } : null;
      setCoords(c);
      setMotion(mo);
      setProfile(pr);
      saveCached(key, c);
      saveCached(motionKey, mo);
      saveCached(profileKey, pr);
    } catch {
      if (!hadCache) setCoords([]);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const key = 'trip-' + id;
    const cached = await loadCached(key);
    if (cached) {
      setTrip((t) => t ?? cached.data);
      setSavedAt((v) => v ?? cached.savedAt);
    }
    try {
      const t = await getTrip(id);
      setTrip(t);
      setSavedAt(null);
      setPartial(false);
      saveCached(key, t);
      loadTrack(t.gpx);
    } catch (e) {
      if (cached && e.temporary) {
        setSavedAt(cached.savedAt);
        loadTrack(cached.data.gpx);
      } else if (summary && e.temporary) {
        setTrip((t) => t ?? { ...summary, photos: [] });
        setPartial(true);
      } else setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [id, summary]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  // Když se z fronty odešlou fotky k tomuto výletu, načíst detail znovu
  const prevPending = useRef(pending.length);
  useEffect(() => {
    if (pending.length < prevPending.current) load();
    prevPending.current = pending.length;
  }, [pending.length, load]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (viewer !== null) { setViewer(null); return true; }
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, viewer]);

  // Fotky jdou přes frontu – bez serveru počkají v telefonu a odešlou se později
  const addPhotos = async (fn) => {
    try {
      const list = await fn();
      if (!list.length) return;
      setBusy('Ukládám fotky…');
      const itemId = await enqueuePhotos(id, trip?.title || '', list);
      setBusy('Odesílám fotky…');
      await sync();
      const left = getItem(itemId);
      if (left?.error) {
        Alert.alert('Fotky se neodeslaly', `${left.error}\n\nZůstaly v telefonu na úvodní obrazovce mezi neodeslanými.`);
      } else if (left) {
        Alert.alert('Fotky čekají', 'Server teď není dostupný. Fotky se odešlou automaticky, jakmile bude spojení.');
      }
    } catch (e) {
      Alert.alert('Fotka', e.message);
    } finally {
      setBusy(null);
    }
  };

  // Smazání celého výletu – jen se spojením na server, po potvrzení
  const remove = () => {
    const count = partial ? trip?.photo_count || 0 : trip?.photos?.length || 0;
    const doDelete = async () => {
      setBusy('Mažu výlet…');
      try {
        await deleteTrip(id);
      } catch (e) {
        setBusy(null);
        // už smazaný (třeba na webu) – jen uklidit telefon
        if (!/nenalezen/i.test(e.message)) {
          return Alert.alert('Smazání se nepovedlo', e.temporary ? 'Server není dostupný. Výlet lze smazat jen online.' : e.message);
        }
      }
      await forgetTrip(id, trip?.gpx);
      await removeItemsForTrip(id);
      setBusy(null);
      onBack();
    };
    Alert.alert(
      'Smazat výlet?',
      `„${trip?.title || ''}“ se smaže ze serveru včetně ${count} fotek a GPX trasy. Nelze vrátit zpět.`,
      [
        { text: 'Zrušit', style: 'cancel' },
        { text: 'Smazat', style: 'destructive', onPress: doDelete },
      ]
    );
  };

  const photoUris = (trip?.photos || []).map((p) => fileUrl(p.url));
  // mřížka ukazuje malé náhledy, plná velikost se stahuje až v prohlížeči fotek
  const thumbUris = (trip?.photos || []).map((p) => fileUrl(p.thumb || p.url));
  const viewerThumbs = thumbUris.map(localUri); // v prohlížeči náhledy z telefonu, pokud je máme
  const point = trip?.lat != null && trip?.lng != null ? [trip.lat, trip.lng] : null;
  // fotky s polohou jako značky na mapě – klepnutí otevře fotku
  const mapPhotos = useMemo(() => photoMarkers(trip?.photos, (p) => fileUrl(p.thumb || p.url)), [trip]);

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
        {savedAt ? <Text style={styles.offline}>Offline – údaje z {formatSavedAt(savedAt)}</Text> : null}
        {partial ? (
          <Text style={styles.offline}>
            Offline – podrobnosti tohoto výletu nejsou v telefonu, zobrazuji jen údaje ze seznamu.
          </Text>
        ) : null}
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
            {motion ? (
              <Text style={styles.line}>
                <Text style={styles.b}>Čas: </Text>
                {formatDuration(motion.movingMs)} v pohybu
                {motion.totalMs - motion.movingMs >= 60000 ? ` (celkem ${formatDuration(motion.totalMs)})` : ''}
                {' · '}
                <Text style={styles.b}>Tempo ⌀: </Text>
                {formatPace(motion.movingMs, motion.distance)}
              </Text>
            ) : null}
            {trip.description ? <Text style={[styles.line, { marginTop: 8 }]}>{trip.description}</Text> : null}

            {(coords.length > 1 || point || mapPhotos.length > 0) && (
              <TrackMap
                coords={coords}
                point={coords.length > 1 ? null : point}
                photos={mapPhotos}
                onPhotoPress={setViewer}
                style={styles.map}
              />
            )}
            {profile ? (
              <ElevationProfile profile={profile.bars} distanceKm={profile.km} live={false} height={90} style={styles.profile} />
            ) : null}

            <Text style={styles.h2}>
              Fotky ({partial ? trip.photo_count || 0 : photoUris.length}){pending.length ? ` + ${pending.length} čeká na odeslání` : ''}
            </Text>
            {partial && trip.photo_count ? <Text style={styles.offline}>Fotky se zobrazí, až bude server dostupný.</Text> : null}
            <View style={styles.grid}>
              {thumbUris.map((u, i) => (
                <Pressable key={u} onPress={() => setViewer(i)} style={styles.cell}>
                  <CachedImage uri={u} style={styles.photo} />
                </Pressable>
              ))}
              {pending.map((p) => (
                <View key={p.id} style={styles.cell}>
                  <Image source={{ uri: p.uri }} style={[styles.photo, styles.pendingPhoto]} />
                  <Text style={styles.pendingMark}>⏳</Text>
                </View>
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
              title="✏️ Upravit výlet"
              color={colors.blue}
              onPress={() => onEdit(trip)}
              disabled={partial || !!busy}
              style={{ marginTop: 16 }}
            />
            <Button
              title="🗑 Smazat výlet"
              small
              color={colors.red}
              onPress={remove}
              disabled={!!busy}
              style={{ marginTop: 24 }}
            />
          </>
        )}
      </ScrollView>
      <PhotoViewer uris={photoUris} thumbs={viewerThumbs} index={viewer} onClose={() => setViewer(null)} />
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
  profile: { marginTop: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  cell: { width: '33.33%', padding: 3 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 6, backgroundColor: colors.card },
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  flex: { flex: 1 },
  error: { color: colors.red, marginVertical: 12 },
  offline: { color: colors.orange, marginBottom: 12 },
  pendingPhoto: { opacity: 0.5 },
  pendingMark: { position: 'absolute', right: 8, bottom: 6, fontSize: 18 },
  busy: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  busyText: { color: colors.text, fontSize: 16 },
});
