import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fileUrl, getTrip, getTrips } from '../api';
import { CachedImage, formatSavedAt, loadCached, prefetchTrips, saveCached } from '../cache';
import Button from '../components/Button';
import { formatKm, trackDistance } from '../geo';
import { removeItem, retryFailed, sync, useOutbox } from '../outbox';
import { colors } from '../theme';

const PAGE = 40;
const CACHE_MAX = 200; // kolik výletů ze seznamu držet v telefonu pro offline

export default function HomeScreen({ draft, onRecord, onManual, onOpen }) {
  const [trips, setTrips] = useState([]);
  const [error, setError] = useState(null);
  const [savedAt, setSavedAt] = useState(null); // seznam je z mezipaměti (offline)
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const outbox = useOutbox();

  const loadingRef = useRef(false);
  const tripsRef = useRef(trips);
  tripsRef.current = trips;

  const load = useCallback(async (reset) => {
    // onEndReached se může ozvat víckrát za sebou – načítat vždy jen jednu stránku najednou
    if (loadingRef.current && !reset) return;
    loadingRef.current = true;
    try {
      const offset = reset ? 0 : tripsRef.current.length;
      const page = await getTrips(offset, PAGE);
      let list;
      if (reset) list = page;
      else {
        const seen = new Set(tripsRef.current.map((t) => t.id));
        list = [...tripsRef.current, ...page.filter((t) => !seen.has(t.id))];
      }
      setTrips(list);
      setError(null);
      setSavedAt(null);
      setHasMore(page.length === PAGE);
      saveCached('trips', list.slice(0, CACHE_MAX));
      // detaily právě načtených výletů uložit do telefonu, aby šly otevřít i offline
      prefetchTrips(page.map((t) => t.id), getTrip);
    } catch (e) {
      if (e.temporary && tripsRef.current.length) {
        // bez serveru – zůstává seznam z telefonu
        setSavedAt((v) => v ?? Date.now());
        setHasMore(false);
      } else {
        setError(e.message);
      }
    } finally {
      loadingRef.current = false;
    }
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await sync();
    await load(true);
    setRefreshing(false);
  };

  // Nejdřív hned ukázat seznam z telefonu, pak ho obnovit ze serveru
  useEffect(() => {
    (async () => {
      const cached = await loadCached('trips');
      if (cached?.data?.length && !tripsRef.current.length) {
        setTrips(cached.data);
        setSavedAt(cached.savedAt);
      }
      load(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Když se z fronty odešle výlet, obnovit seznam
  const pendingCount = outbox.items.length;
  const prevPending = useRef(pendingCount);
  useEffect(() => {
    if (pendingCount < prevPending.current) load(true);
    prevPending.current = pendingCount;
  }, [pendingCount, load]);

  const confirmRemove = (item) =>
    Alert.alert(
      'Smazat z telefonu?',
      item.kind === 'trip' && !item.tripId
        ? `Výlet „${item.title}“ ještě není na serveru. Smazáním se ztratí i s trasou a fotkami.`
        : `Neodeslané fotky (${item.photos.filter((p) => !p.done).length}) se ztratí.`,
      [
        { text: 'Zrušit', style: 'cancel' },
        { text: 'Smazat', style: 'destructive', onPress: () => removeItem(item.id) },
      ]
    );

  const hasFailed = outbox.items.some((i) => i.error);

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

      {outbox.items.length > 0 && (
        <View style={styles.outbox}>
          <Text style={styles.outboxTitle}>Čeká na odeslání ({outbox.items.length})</Text>
          {outbox.items.map((item) => {
            const left = item.photos.filter((p) => !p.done).length;
            return (
              <Pressable
                key={item.id}
                onPress={() => item.tripId && onOpen(item.tripId)}
                onLongPress={() => confirmRemove(item)}
                style={styles.outboxItem}
              >
                <Text style={styles.outboxName} numberOfLines={1}>
                  {item.kind === 'photos' ? `📷 Fotky k výletu „${item.title}“` : `🥾 ${item.title}`}
                </Text>
                <Text style={item.error ? styles.error : styles.meta}>
                  {item.error ||
                    [
                      item.kind === 'trip' && !item.tripId ? 'výlet zatím jen v telefonu' : null,
                      left ? `fotek k odeslání: ${left}` : null,
                    ].filter(Boolean).join(' · ')}
                </Text>
              </Pressable>
            );
          })}
          <Text style={styles.meta}>
            {outbox.syncing
              ? outbox.progress || 'Odesílám…'
              : outbox.offline
                ? 'Server není dostupný – odešle se automaticky, jakmile bude spojení.'
                : ''}
          </Text>
          {!outbox.syncing && (
            <Button
              title={hasFailed ? 'Zkusit odeslat znovu' : 'Odeslat teď'}
              small
              color={colors.orange}
              onPress={async () => {
                if (hasFailed) await retryFailed();
                sync();
              }}
            />
          )}
          <Text style={styles.hint}>Podržením prstu položku smažeš.</Text>
        </View>
      )}

      {savedAt ? (
        <Text style={styles.offline}>
          Offline – seznam z {formatSavedAt(savedAt)}. Stažením dolů zkusíš obnovit.
        </Text>
      ) : null}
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
        onEndReached={() => hasMore && !error && !savedAt && trips.length && load(false)}
        onEndReachedThreshold={0.5}
        renderItem={({ item }) => (
          <Pressable style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]} onPress={() => onOpen(item.id, item)}>
            {item.thumb ? (
              <CachedImage uri={fileUrl(item.thumb)} style={styles.thumb} />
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
  outbox: { backgroundColor: colors.card, borderRadius: 8, padding: 12, gap: 8, marginTop: 12, borderWidth: 1, borderColor: colors.blue },
  outboxTitle: { color: colors.text, fontWeight: 'bold', fontSize: 16 },
  outboxItem: { borderTopWidth: 1, borderTopColor: colors.cardBorder, paddingTop: 6 },
  outboxName: { color: colors.text, fontSize: 15 },
  hint: { color: colors.muted, fontSize: 11 },
  offline: { color: colors.orange, marginTop: 12 },
  errorBox: { marginTop: 12, gap: 8 },
  error: { color: colors.red },
  card: { flexDirection: 'row', gap: 10, backgroundColor: colors.card, borderRadius: 8, padding: 8, marginBottom: 8, borderWidth: 1, borderColor: colors.cardBorder },
  thumb: { width: 72, height: 72, borderRadius: 6 },
  noThumb: { backgroundColor: '#0d1b26', alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 16, fontWeight: 'bold' },
  meta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  km: { color: colors.greenText, fontWeight: 'bold' },
});
