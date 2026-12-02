import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getLocations } from '../api';
import { formatSavedAt, loadCached, saveCached } from '../cache';
import Button from '../components/Button';
import LocationPicker from '../components/LocationPicker';
import TrackMap from '../components/TrackMap';
import { formatDuration, photoMarkers, toGpx, todayIso, trackDistance } from '../geo';
import { pickPhotos, takePhoto } from '../photos';
import { createdTripId, enqueueTrip, getItem, sync, useOutbox } from '../outbox';
import { clearDraft, loadLastLocation, saveDraft, saveLastLocation } from '../storage';
import { colors } from '../theme';

// Uložení výletu: výlet se zařadí do fronty v telefonu (outbox.js) a hned se zkusí odeslat.
// Když server není dostupný, zůstane ve frontě a odešle se sám, jakmile to půjde.
export default function SaveScreen({ draft, onSaved, onQueued, onCancel }) {
  const points = draft?.points || [];
  const [photos, setPhotos] = useState(draft?.photos || []);
  const [locations, setLocations] = useState([]);
  const [locError, setLocError] = useState(null);
  const [locSavedAt, setLocSavedAt] = useState(null); // lokality z mezipaměti (offline)
  const [locationId, setLocationId] = useState(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayIso(draft?.startedAt || new Date()));
  const [placeName, setPlaceName] = useState('');
  const [description, setDescription] = useState('');
  const [distance, setDistance] = useState(
    points.length > 1 ? (trackDistance(points) / 1000).toFixed(2) : ''
  );
  const [busy, setBusy] = useState(null); // text průběhu
  const outbox = useOutbox();

  const coords = useMemo(() => points.map((p) => [p.lat, p.lng]), [points]);
  const mapPhotos = useMemo(() => photoMarkers(photos), [photos]);

  const loadLocs = () => {
    setLocError(null);
    const use = async (list) => {
      setLocations(list);
      const last = await loadLastLocation();
      if (last && list.some((l) => l.id === last)) setLocationId((v) => v ?? last);
    };
    (async () => {
      const cached = await loadCached('locations');
      if (cached) {
        await use(cached.data);
        setLocSavedAt(cached.savedAt);
      }
      try {
        const list = await getLocations();
        await use(list);
        setLocSavedAt(null);
        saveCached('locations', list);
      } catch (e) {
        if (!cached) setLocError(e.message);
      }
    })();
  };
  useEffect(loadLocs, []);

  // Fotky přidané zde uložit i do rozpracovaného záznamu
  const updatePhotos = (list) => {
    setPhotos(list);
    if (draft) saveDraft({ ...draft, photos: list });
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busy) return true;
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [busy, onCancel]);

  const addPhotos = async (fn) => {
    try {
      const list = await fn();
      if (list.length) updatePhotos([...photos, ...list]);
    } catch (e) {
      Alert.alert('Fotka', e.message);
    }
  };

  const removePhoto = (i) => updatePhotos(photos.filter((_, j) => j !== i));

  const save = async () => {
    if (!title.trim()) return Alert.alert('Chybí údaj', 'Vyplň název výletu.');
    if (!locationId) return Alert.alert('Chybí údaj', 'Vyber lokalitu.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Alert.alert('Chybí údaj', 'Datum zadej ve tvaru RRRR-MM-DD.');

    setBusy('Ukládám výlet do telefonu…');
    let itemId;
    try {
      const first = points[0];
      itemId = await enqueueTrip({
        fields: {
          title: title.trim(),
          date,
          location_id: locationId,
          place_name: placeName.trim(),
          description: description.trim(),
          distance: distance.replace(',', '.'),
          lat: first?.lat,
          lng: first?.lng,
        },
        gpxText: points.length > 1 ? toGpx(points, title.trim()) : '',
        photos,
      });
      saveLastLocation(locationId);
      if (draft) await clearDraft(); // výlet je bezpečně ve frontě (i s kopiemi fotek)
    } catch (e) {
      setBusy(null);
      return Alert.alert('Uložení se nepovedlo', e.message);
    }

    setBusy('Odesílám na server…');
    await sync();
    setBusy(null);
    const item = getItem(itemId); // null = vše odesláno
    const tripId = createdTripId(itemId) ?? item?.tripId;
    if (tripId) {
      if (item) {
        Alert.alert(
          'Fotky čekají',
          item.error || 'Výlet je na serveru, ale některé fotky se zatím neodeslaly. Odešlou se automaticky.'
        );
      }
      return onSaved(tripId);
    }

    const failed = item?.error;
    Alert.alert(
      failed ? 'Server výlet nepřijal' : 'Uloženo v telefonu',
      failed
        ? `${failed}\n\nVýlet zůstal v telefonu na úvodní obrazovce mezi neodeslanými.`
        : 'Server teď není dostupný. Výlet se odešle automaticky, jakmile bude spojení.'
    );
    onQueued();
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Button title="←" small color={colors.card} onPress={onCancel} disabled={!!busy} />
            <Text style={styles.h1}>Uložit výlet</Text>
          </View>

          {coords.length > 1 && (
            <>
              <TrackMap coords={coords} photos={mapPhotos} style={styles.map} />
              <Text style={styles.info}>
                {points.length} bodů trasy · čas v pohybu {formatDuration(draft?.activeMs || 0)}
              </Text>
            </>
          )}

          <Text style={styles.label}>Název výletu *</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="např. Rohy, Oslavička, Hodov" placeholderTextColor="#888" />

          <Text style={styles.label}>Lokalita *</Text>
          {locError ? (
            <View style={styles.errorBox}>
              <Text style={styles.error}>{locError}</Text>
              <Button title="Zkusit znovu" small color={colors.blue} onPress={loadLocs} />
            </View>
          ) : (
            <LocationPicker locations={locations} value={locationId} onChange={setLocationId} />
          )}
          {locSavedAt ? <Text style={styles.info}>Offline – seznam lokalit z {formatSavedAt(locSavedAt)}</Text> : null}

          <Text style={styles.label}>Datum * (RRRR-MM-DD)</Text>
          <TextInput style={styles.input} value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />

          <Text style={styles.label}>Vzdálenost (km)</Text>
          <TextInput style={styles.input} value={distance} onChangeText={setDistance} keyboardType="decimal-pad" />

          <Text style={styles.label}>Místo / bod (hotel, parkoviště…)</Text>
          <TextInput style={styles.input} value={placeName} onChangeText={setPlaceName} />

          <Text style={styles.label}>Popis</Text>
          <TextInput style={[styles.input, styles.textarea]} value={description} onChangeText={setDescription} multiline />

          <Text style={styles.label}>Fotky ({photos.length})</Text>
          <View style={styles.grid}>
            {photos.map((p, i) => (
              <Pressable key={p.uri + i} onLongPress={() => removePhoto(i)}>
                <Image source={{ uri: p.uri }} style={styles.thumb} />
              </Pressable>
            ))}
          </View>
          {photos.length > 0 && <Text style={styles.info}>Podržením prstu fotku odebereš.</Text>}
          <View style={styles.row}>
            <Button title="📷 Vyfotit" small color={colors.blue} onPress={() => addPhotos(takePhoto)} style={styles.flex} disabled={!!busy} />
            <Button title="🖼 Z galerie" small color={colors.blue} onPress={() => addPhotos(pickPhotos)} style={styles.flex} disabled={!!busy} />
          </View>

          {busy ? (
            <View style={styles.busy}>
              <ActivityIndicator color={colors.green} />
              <Text style={styles.busyText}>{outbox.progress || busy}</Text>
            </View>
          ) : (
            <Button title="💾 Uložit" onPress={save} style={{ marginTop: 20 }} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  h1: { color: colors.text, fontSize: 22, fontWeight: 'bold' },
  map: { height: 200 },
  info: { color: colors.muted, fontSize: 12, marginTop: 6 },
  label: { color: colors.text, marginTop: 10, marginBottom: 4 },
  input: { backgroundColor: 'white', borderRadius: 6, padding: 12, fontSize: 16, color: '#111' },
  textarea: { minHeight: 100, textAlignVertical: 'top' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  thumb: { width: 76, height: 76, borderRadius: 6 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  flex: { flex: 1 },
  errorBox: { gap: 8, marginBottom: 12 },
  error: { color: colors.red },
  busy: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  busyText: { color: colors.text, fontSize: 16 },
});
