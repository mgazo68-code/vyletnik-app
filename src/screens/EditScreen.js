import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, KeyboardAvoidingView, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as Location from 'expo-location';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fileUrl, updateTrip } from '../api';
import { CachedImage, formatSavedAt, saveCached } from '../cache';
import Button from '../components/Button';
import LocationPicker from '../components/LocationPicker';
import { useLocations } from '../locations';
import { colors } from '../theme';

// GPS bod jako text: "49.4057747, 15.5602922" nebo "49.4057747N, 15.5602922E" (jako na webu)
function parseGps(text) {
  const m = text.trim().match(/^(-?\d+(?:[.,]\d+)?)\s*([NSns]?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)\s*([EWew]?)$/);
  if (!m) return null;
  let lat = parseFloat(m[1].replace(',', '.'));
  let lng = parseFloat(m[3].replace(',', '.'));
  if (m[2].toUpperCase() === 'S') lat = -Math.abs(lat);
  if (m[4].toUpperCase() === 'W') lng = -Math.abs(lng);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

const gpsText = (lat, lng) => (lat != null && lng != null ? `${lat}, ${lng}` : '');
const numText = (v) => (v != null ? String(v).replace('.', ',') : '');

// Úprava výletu – stejné údaje jako editace na webu, navíc mazání fotek.
// Ukládá se rovnou na server (bez spojení nejde), trip = detail z DetailScreen.
export default function EditScreen({ trip, onDone, onCancel }) {
  const { locations, error: locError, savedAt: locSavedAt, reload: loadLocs } = useLocations();
  const initial = useMemo(
    () => ({
      title: trip.title || '',
      locationId: trip.location_id,
      date: trip.date,
      distance: numText(trip.distance),
      placeName: trip.place_name || '',
      gps: gpsText(trip.lat, trip.lng),
      description: trip.description || '',
    }),
    [trip]
  );
  const [f, setF] = useState(initial);
  const [deleted, setDeleted] = useState([]); // id fotek označených ke smazání
  const [busy, setBusy] = useState(null);
  const [locating, setLocating] = useState(false);
  const set = (key) => (value) => setF((v) => ({ ...v, [key]: value }));

  const dirty = deleted.length > 0 || Object.keys(initial).some((k) => initial[k] !== f[k]);

  const cancel = () => {
    if (!dirty) return onCancel();
    Alert.alert('Zahodit změny?', 'Úpravy výletu nejsou uložené.', [
      { text: 'Pokračovat v úpravách', style: 'cancel' },
      { text: 'Zahodit', style: 'destructive', onPress: onCancel },
    ]);
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) cancel();
      return true;
    });
    return () => sub.remove();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const togglePhoto = (id) =>
    setDeleted((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]));

  const useCurrentPosition = async () => {
    setLocating(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return Alert.alert('Poloha', 'Bez oprávnění k poloze nelze zjistit aktuální bod.');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      set('gps')(gpsText(+pos.coords.latitude.toFixed(7), +pos.coords.longitude.toFixed(7)));
    } catch (e) {
      Alert.alert('Poloha', e.message);
    } finally {
      setLocating(false);
    }
  };

  const save = async () => {
    if (!f.title.trim()) return Alert.alert('Chybí údaj', 'Vyplň název výletu.');
    if (!f.locationId) return Alert.alert('Chybí údaj', 'Vyber lokalitu.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return Alert.alert('Chybí údaj', 'Datum zadej ve tvaru RRRR-MM-DD.');
    const distance = f.distance.trim().replace(',', '.');
    if (distance && !isFinite(Number(distance))) return Alert.alert('Chybný údaj', 'Vzdálenost zadej jako číslo v km.');
    const gps = f.gps.trim() ? parseGps(f.gps) : { lat: null, lng: null };
    if (!gps) return Alert.alert('Chybný údaj', 'GPS bod zadej např. jako 49.4057747, 15.5602922.');

    const go = async () => {
      setBusy('Ukládám…');
      try {
        const updated = await updateTrip(
          trip.id,
          {
            title: f.title.trim(),
            date: f.date,
            location_id: f.locationId,
            distance,
            place_name: f.placeName.trim(),
            description: f.description.trim(),
            lat: gps.lat,
            lng: gps.lng,
          },
          deleted
        );
        await saveCached('trip-' + trip.id, updated);
        onDone();
      } catch (e) {
        setBusy(null);
        Alert.alert(
          'Uložení se nepovedlo',
          e.temporary ? 'Server není dostupný. Upravit výlet lze jen online – zkus to znovu se spojením.' : e.message
        );
      }
    };

    if (deleted.length) {
      Alert.alert('Smazat fotky?', `Se změnami se smaže ${deleted.length} označených fotek. Nelze vrátit zpět.`, [
        { text: 'Zpět', style: 'cancel' },
        { text: 'Uložit a smazat', style: 'destructive', onPress: go },
      ]);
    } else go();
  };

  const photos = trip.photos || [];

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Button title="←" small color={colors.card} onPress={cancel} disabled={!!busy} />
            <Text style={styles.h1}>Upravit výlet</Text>
          </View>

          <Text style={styles.label}>Název výletu *</Text>
          <TextInput style={styles.input} value={f.title} onChangeText={set('title')} />

          <Text style={styles.label}>Lokalita *</Text>
          {locError ? (
            <View style={styles.errorBox}>
              <Text style={styles.error}>{locError}</Text>
              <Button title="Zkusit znovu" small color={colors.blue} onPress={loadLocs} />
            </View>
          ) : (
            <LocationPicker locations={locations} value={f.locationId} onChange={set('locationId')} />
          )}
          {locSavedAt ? <Text style={styles.info}>Offline – seznam lokalit z {formatSavedAt(locSavedAt)}</Text> : null}

          <Text style={styles.label}>Datum * (RRRR-MM-DD)</Text>
          <TextInput style={styles.input} value={f.date} onChangeText={set('date')} keyboardType="numbers-and-punctuation" />

          <Text style={styles.label}>Vzdálenost (km)</Text>
          <TextInput style={styles.input} value={f.distance} onChangeText={set('distance')} keyboardType="decimal-pad" />

          <Text style={styles.label}>Místo / bod (hotel, parkoviště…)</Text>
          <TextInput style={styles.input} value={f.placeName} onChangeText={set('placeName')} />

          <Text style={styles.label}>GPS bod (např. 49.4057747, 15.5602922)</Text>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, styles.flex]}
              value={f.gps}
              onChangeText={set('gps')}
              keyboardType="numbers-and-punctuation"
              placeholder="prázdné = bez bodu"
              placeholderTextColor="#888"
            />
            <Button title={locating ? '…' : '📍'} small color={colors.blue} onPress={useCurrentPosition} disabled={locating} />
          </View>
          <Text style={styles.info}>📍 vyplní aktuální polohu telefonu.</Text>

          <Text style={styles.label}>Popis</Text>
          <TextInput style={[styles.input, styles.textarea]} value={f.description} onChangeText={set('description')} multiline />

          {photos.length > 0 && (
            <>
              <Text style={styles.label}>
                Fotky ({photos.length}){deleted.length ? ` – ke smazání ${deleted.length}` : ''}
              </Text>
              <View style={styles.grid}>
                {photos.map((p) => {
                  const del = deleted.includes(p.id);
                  return (
                    <Pressable key={p.id} onPress={() => togglePhoto(p.id)} style={styles.cell}>
                      <CachedImage uri={fileUrl(p.thumb || p.url)} style={[styles.thumb, del && styles.thumbDeleted]} />
                      {del && <Text style={styles.delMark}>🗑</Text>}
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.info}>Klepnutím fotku označíš ke smazání (znovu klepnutím zrušíš). Přidat fotky jde v detailu výletu.</Text>
            </>
          )}

          {busy ? (
            <View style={styles.busy}>
              <ActivityIndicator color={colors.green} />
              <Text style={styles.busyText}>{busy}</Text>
            </View>
          ) : (
            <Button title="💾 Uložit změny" onPress={save} disabled={!dirty} style={{ marginTop: 20 }} />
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
  info: { color: colors.muted, fontSize: 12, marginTop: 6 },
  label: { color: colors.text, marginTop: 10, marginBottom: 4 },
  input: { backgroundColor: 'white', borderRadius: 6, padding: 12, fontSize: 16, color: '#111' },
  textarea: { minHeight: 100, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  cell: { width: '25%', padding: 3 },
  thumb: { width: '100%', aspectRatio: 1, borderRadius: 6, backgroundColor: colors.card },
  thumbDeleted: { opacity: 0.3 },
  delMark: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, textAlign: 'center', textAlignVertical: 'center', fontSize: 28 },
  errorBox: { gap: 8, marginBottom: 12 },
  error: { color: colors.red },
  busy: { flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  busyText: { color: colors.text, fontSize: 16 },
});
