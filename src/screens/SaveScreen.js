import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createTrip, getLocations, uploadPhoto } from '../api';
import Button from '../components/Button';
import LocationPicker from '../components/LocationPicker';
import TrackMap from '../components/TrackMap';
import { formatDuration, toGpx, todayIso, trackDistance } from '../geo';
import { pickPhotos, takePhoto } from '../photos';
import { clearDraft, loadLastLocation, saveDraft, saveLastLocation } from '../storage';
import { colors } from '../theme';

// Uložení výletu na server: nejdřív výlet s trasou, pak fotky po jedné.
// Když nahrávání fotek selže, výlet už existuje – opakování pošle jen zbývající fotky.
export default function SaveScreen({ draft, onSaved, onCancel }) {
  const points = draft?.points || [];
  const [photos, setPhotos] = useState(draft?.photos || []);
  const [locations, setLocations] = useState([]);
  const [locError, setLocError] = useState(null);
  const [locationId, setLocationId] = useState(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayIso(draft?.startedAt || new Date()));
  const [placeName, setPlaceName] = useState('');
  const [description, setDescription] = useState('');
  const [distance, setDistance] = useState(
    points.length > 1 ? (trackDistance(points) / 1000).toFixed(2) : ''
  );
  const [busy, setBusy] = useState(null); // text průběhu
  const [tripId, setTripId] = useState(null);
  const [uploaded, setUploaded] = useState(0);

  const coords = useMemo(() => points.map((p) => [p.lat, p.lng]), [points]);

  const loadLocs = () => {
    setLocError(null);
    getLocations()
      .then(async (list) => {
        setLocations(list);
        const last = await loadLastLocation();
        if (last && list.some((l) => l.id === last)) setLocationId((v) => v ?? last);
      })
      .catch((e) => setLocError(e.message));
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

  const removePhoto = (i) => {
    if (tripId && i < uploaded) return; // už je na serveru
    updatePhotos(photos.filter((_, j) => j !== i));
  };

  const save = async () => {
    if (!title.trim()) return Alert.alert('Chybí údaj', 'Vyplň název výletu.');
    if (!locationId) return Alert.alert('Chybí údaj', 'Vyber lokalitu.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Alert.alert('Chybí údaj', 'Datum zadej ve tvaru RRRR-MM-DD.');

    let id = tripId;
    try {
      if (!id) {
        setBusy('Ukládám výlet…');
        const first = points[0];
        const res = await createTrip({
          title: title.trim(),
          date,
          location_id: locationId,
          place_name: placeName.trim(),
          description: description.trim(),
          distance: distance.replace(',', '.'),
          lat: first?.lat,
          lng: first?.lng,
          gpx_text: points.length > 1 ? toGpx(points, title.trim()) : '',
        });
        id = res.id;
        setTripId(id);
        saveLastLocation(locationId);
      }
      for (let i = uploaded; i < photos.length; i++) {
        setBusy(`Nahrávám fotku ${i + 1} z ${photos.length}…`);
        await uploadPhoto(id, photos[i].uri);
        setUploaded(i + 1);
      }
      await clearDraft();
      setBusy(null);
      onSaved(id);
    } catch (e) {
      setBusy(null);
      Alert.alert(
        'Uložení se nepovedlo',
        e.message + (id ? '\n\nVýlet je uložený, chybí jen část fotek. Zkus „Uložit“ znovu.' : '')
      );
    }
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
              <TrackMap coords={coords} style={styles.map} />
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
                {tripId && i < uploaded ? <Text style={styles.done}>✓</Text> : null}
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
              <Text style={styles.busyText}>{busy}</Text>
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
  done: { position: 'absolute', right: 4, bottom: 2, color: colors.greenText, fontWeight: 'bold', fontSize: 18 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  flex: { flex: 1 },
  errorBox: { gap: 8, marginBottom: 12 },
  error: { color: colors.red },
  busy: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  busyText: { color: colors.text, fontSize: 16 },
});
