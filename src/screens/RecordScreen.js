import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../components/Button';
import ElevationProfile from '../components/ElevationProfile';
import TrackMap from '../components/TrackMap';
import { formatDuration, formatKm, formatPace, photoMarkers, trackDistance, trackElevation } from '../geo';
import { takePhoto } from '../photos';
import { clearDraft, saveDraft } from '../storage';
import { isExpoGo, isTracking, loadPoints, MAX_ACCURACY, startTracking, stopTracking, subscribe } from '../tracking';
import { colors } from '../theme';

const KEEP_AWAKE_TAG = 'vyletnik-record';

// Stav záznamu (meta) se ukládá do draftu: status, resumedAt, activeMs, startedAt, photos.
// Díky tomu čas běží dál, i když aplikaci zavřeš a záznam pokračuje na pozadí.
export default function RecordScreen({ initialDraft, onFinish, onExit }) {
  const [points, setPoints] = useState(initialDraft?.points || []);
  const [photos, setPhotos] = useState(initialDraft?.photos || []);
  const [status, setStatus] = useState(initialDraft?.points?.length || initialDraft?.photos?.length ? 'paused' : 'idle');
  const [accuracy, setAccuracy] = useState(null);
  const [, setTick] = useState(0);

  const photosRef = useRef(photos);
  const activeMsRef = useRef(initialDraft?.activeMs || 0);
  const resumedAtRef = useRef(null);
  const startedAtRef = useRef(initialDraft?.startedAt || null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const elapsed = () => activeMsRef.current + (resumedAtRef.current ? Date.now() - resumedAtRef.current : 0);

  const persist = useCallback(
    (st = statusRef.current) =>
      saveDraft({
        status: st,
        photos: photosRef.current,
        activeMs: activeMsRef.current,
        resumedAt: resumedAtRef.current,
        startedAt: startedAtRef.current,
      }),
    []
  );

  // Po otevření obrazovky navázat na běžící záznam (např. po zavření a znovuotevření aplikace)
  useEffect(() => {
    let alive = true;
    const unsub = subscribe((pts, acc) => {
      if (!alive) return;
      setPoints(pts);
      setAccuracy(acc);
    });
    (async () => {
      const pts = await loadPoints();
      const running = await isTracking();
      if (!alive) return;
      setPoints(pts.slice());
      if (initialDraft?.status === 'recording' && initialDraft.resumedAt) {
        if (running) {
          resumedAtRef.current = initialDraft.resumedAt;
          setStatus('recording');
        } else {
          // záznam mezitím skončil (restart telefonu, ukončení systémem) – převést na pauzu
          activeMsRef.current += Date.now() - initialDraft.resumedAt;
          resumedAtRef.current = null;
          setStatus('paused');
          persist('paused');
        }
      }
    })();
    return () => {
      alive = false;
      unsub();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Poloha', 'Bez oprávnění k poloze nelze zaznamenávat trasu.');
      return;
    }
    try {
      if (!startedAtRef.current) startedAtRef.current = Date.now();
      await startTracking(points.length > 0); // po pauze začíná nový úsek
      if (isExpoGo) await activateKeepAwakeAsync(KEEP_AWAKE_TAG);
      resumedAtRef.current = Date.now();
      setStatus('recording');
      persist('recording');
    } catch (e) {
      Alert.alert('Záznam se nespustil', e.message);
    }
  };

  const pause = async () => {
    await stopTracking();
    if (isExpoGo) deactivateKeepAwake(KEEP_AWAKE_TAG);
    if (resumedAtRef.current) activeMsRef.current += Date.now() - resumedAtRef.current;
    resumedAtRef.current = null;
    setStatus('paused');
    await persist('paused');
  };

  const addPhoto = async () => {
    try {
      const shots = await takePhoto();
      if (!shots.length) return;
      photosRef.current = [...photosRef.current, ...shots];
      setPhotos(photosRef.current);
      if (!startedAtRef.current) startedAtRef.current = Date.now();
      persist();
    } catch (e) {
      Alert.alert('Fotka', e.message);
    }
  };

  const finish = () => {
    const go = async () => {
      if (statusRef.current === 'recording') await pause();
      const pts = await loadPoints();
      onFinish({
        points: pts.slice(),
        photos: photosRef.current,
        activeMs: activeMsRef.current,
        startedAt: startedAtRef.current,
        status: 'paused',
      });
    };
    if (points.length < 2) {
      Alert.alert('Dokončit', 'Trasa zatím nemá žádné body. Pokračovat k uložení bez trasy?', [
        { text: 'Zpět', style: 'cancel' },
        { text: 'Pokračovat', onPress: go },
      ]);
    } else go();
  };

  const leave = useCallback(() => {
    const exit = async (pauseFirst) => {
      if (pauseFirst) await pause();
      if (statusRef.current !== 'recording' && !points.length && !photosRef.current.length) await clearDraft();
      onExit();
    };
    if (statusRef.current === 'recording' && isExpoGo) {
      Alert.alert('Záznam běží', 'V Expo Go záznam na pozadí nefunguje – pozastaví se a dokončit ho můžeš později.', [
        { text: 'Zůstat', style: 'cancel' },
        { text: 'Pozastavit a odejít', onPress: () => exit(true) },
      ]);
    } else exit(false); // v APK záznam běží dál na pozadí
    return true;
  }, [onExit, points.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', leave);
    return () => sub.remove();
  }, [leave]);

  // Časovač na obrazovce
  useEffect(() => {
    if (status !== 'recording') return;
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  // Expo Go: při opuštění obrazovky vypnout rozsvícený displej
  useEffect(() => () => { if (isExpoGo) deactivateKeepAwake(KEEP_AWAKE_TAG); }, []);

  const coords = useMemo(() => points.map((p) => [p.lat, p.lng]), [points]);
  const distance = useMemo(() => trackDistance(points), [points]);
  const elev = useMemo(() => trackElevation(points), [points]);
  const mapPhotos = useMemo(() => photoMarkers(photos), [photos]); // pořízené fotky jako 📷 na mapě
  const ms = elapsed();
  const lastEle = points.length ? points[points.length - 1].ele : null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Button title="←" small color={colors.card} onPress={leave} />
        <Text style={styles.title}>
          {status === 'recording' ? '● Nahrávám' : status === 'paused' ? '❚❚ Pozastaveno' : 'Nový záznam'}
        </Text>
      </View>

      <View style={styles.stats}>
        <Stat label="Čas v pohybu" value={formatDuration(ms)} />
        <Stat label="Vzdálenost" value={formatKm(distance)} green />
        <Stat label="Tempo ⌀" value={formatPace(ms, distance)} />
        <Stat label="Výška" value={lastEle != null ? `${Math.round(lastEle)} m` : '–'} />
        <Stat label="Stoupání" value={`↑ ${elev.ascent} m`} />
        <Stat label="Klesání" value={`↓ ${elev.descent} m`} />
      </View>
      <ElevationProfile points={points} height={48} style={styles.profile} />
      <Text style={styles.gps}>
        GPS: {accuracy == null ? (status === 'recording' ? 'hledám signál…' : '–') : `přesnost ±${Math.round(accuracy)} m`}
        {accuracy != null && accuracy > MAX_ACCURACY ? ' (slabý signál, body se nezapisují)' : ''}
      </Text>

      <TrackMap coords={coords} photos={mapPhotos} follow={status === 'recording'} style={styles.map} />

      {photos.length > 0 && (
        <ScrollView horizontal style={styles.strip} contentContainerStyle={{ gap: 6 }}>
          {photos.map((p, i) => (
            <Image key={p.uri + i} source={{ uri: p.uri }} style={styles.thumb} />
          ))}
        </ScrollView>
      )}

      <View style={styles.buttons}>
        {status === 'recording' ? (
          <Button title="❚❚ Pauza" color={colors.orange} onPress={pause} style={styles.flex} />
        ) : (
          <Button title={status === 'idle' ? '▶ Start' : '▶ Pokračovat'} onPress={start} style={styles.flex} />
        )}
        <Button title="📷" color={colors.blue} onPress={addPhoto} style={styles.camera} />
        <Button
          title="✔ Dokončit"
          color={colors.red}
          onPress={finish}
          disabled={!points.length && !photos.length}
          style={styles.flex}
        />
      </View>
      {status === 'recording' && (
        <Text style={styles.hint}>
          {isExpoGo
            ? 'Expo Go: nech aplikaci otevřenou – obrazovka zůstane zapnutá.'
            : 'Záznam běží i se zhasnutým displejem nebo zavřenou aplikací.'}
        </Text>
      )}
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
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  title: { color: colors.text, fontSize: 20, fontWeight: 'bold' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stat: { width: '32%', flexGrow: 1, backgroundColor: colors.card, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 4, alignItems: 'center' },
  statLabel: { color: colors.muted, fontSize: 12 },
  statValue: { color: colors.text, fontSize: 18, fontWeight: 'bold', marginTop: 2 },
  profile: { marginTop: 6 },
  gps: { color: colors.muted, fontSize: 12, marginVertical: 6, textAlign: 'center' },
  map: { flex: 1, minHeight: 200 },
  strip: { flexGrow: 0, marginTop: 8 },
  thumb: { width: 64, height: 64, borderRadius: 6 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 10 },
  flex: { flex: 1 },
  camera: { width: 64 },
  hint: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 6, marginBottom: 4 },
});
