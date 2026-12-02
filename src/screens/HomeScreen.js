import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fileUrl, getTrips } from '../api';
import Button from '../components/Button';
import { formatKm, trackDistance } from '../geo';
import { colors } from '../theme';

const PAGE = 40;

export default function HomeScreen({ draft, onRecord, onManual, onOpen }) {
  const [trips, setTrips] = useState([]);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  const loadingRef = useRef(false);

  const load = useCallback(async (reset) => {
    // onEndReached se může ozvat víckrát za sebou – načítat vždy jen jednu stránku najednou
    if (loadingRef.current && !reset) return;
    loadingRef.current = true;
    try {
      setError(null);
      const offset = reset ? 0 : trips.length;
      const page = await getTrips(offset, PAGE);
      setTrips((prev) => {
        if (reset) return page;
        const seen = new Set(prev.map((t) => t.id));
        return [...prev, ...page.filter((t) => !seen.has(t.id))];
      });
      setHasMore(page.length === PAGE);
    } catch (e) {
      setError(e.message);
    } finally {
      loadingRef.current = false;
    }
  }, [trips.length]);

  const refresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  useEffect(() => { load(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <View>
      <Text style={styles.h1}>🥾 Výletník</Text>

      {draft ? (
        <View style={styles.draft}>
          <Text style={styles.draftText}>
            {draft.status === 'recording' ? '● Záznam právě běží' : 'Rozpracovaný záznam'}:{' '}
            {formatKm(trackDistance(draft.points || []))}, fotek {draft.photos?.length || 0}
          </Text>
          <Button
            title={draft.status === 'recording' ? 'Zobrazit záznam' : '▶ Pokračovat v záznamu'}
            color={colors.orange}
            onPress={onRecord}
          />
        </View>
      ) : (
        <Button title="● Nahrávat nový výlet" onPress={onRecord} style={styles.mainBtn} />
      )}
      <Button title="+ Přidat výlet bez záznamu" small color={colors.blue} onPress={onManual} />

      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.error}>{error}</Text>
          <Button title="Zkusit znovu" small color={colors.card} onPress={refresh} />
        </View>
      )}
      <Text style={styles.h2}>Výlety</Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <FlatList
        data={trips}
        keyExtractor={(t) => String(t.id)}
        ListHeaderComponent={header}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.green} />}
        onEndReached={() => hasMore && !error && trips.length && load(false)}
        onEndReachedThreshold={0.5}
        renderItem={({ item }) => (
          <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]} onPress={() => onOpen(item.id)}>
            {item.thumb ? (
              <Image source={{ uri: fileUrl(item.thumb) }} style={styles.thumb} />
            ) : (
              <View style={[styles.thumb, styles.noThumb]}><Text style={{ fontSize: 24 }}>🥾</Text></View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
              <Text style={styles.meta}>{item.date.split('-').reverse().join('. ')} · {item.location}</Text>
              <Text style={styles.meta}>
                {item.distance != null && <Text style={styles.km}>{item.distance} km</Text>}
                {item.ascent != null ? `  ↑ ${item.ascent} m` : ''}
                {item.photo_count ? `  📷 ${item.photo_count}` : ''}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  h1: { color: colors.text, fontSize: 26, fontWeight: 'bold', textAlign: 'center', marginVertical: 12 },
  h2: { color: colors.text, fontSize: 18, fontWeight: 'bold', marginTop: 20, marginBottom: 8 },
  mainBtn: { paddingVertical: 20, marginBottom: 8 },
  draft: { backgroundColor: colors.card, borderRadius: 8, padding: 12, gap: 10, marginBottom: 8, borderWidth: 1, borderColor: colors.orange },
  draftText: { color: colors.text },
  errorBox: { marginTop: 12, gap: 8 },
  error: { color: colors.red },
  card: { flexDirection: 'row', gap: 10, backgroundColor: colors.card, borderRadius: 8, padding: 8, marginBottom: 8, borderWidth: 1, borderColor: colors.cardBorder },
  thumb: { width: 72, height: 72, borderRadius: 6 },
  noThumb: { backgroundColor: '#0d1b26', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 16, fontWeight: 'bold' },
  meta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  km: { color: colors.greenText, fontWeight: 'bold' },
});
