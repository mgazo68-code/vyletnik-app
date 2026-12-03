import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fileUrl, getTrip, getTrips, getYears } from '../api';
import { CachedImage, formatSavedAt, loadCached, prefetchTrips, saveCached } from '../cache';
import Button from '../components/Button';
import { confirmDiscardDraft } from '../discardDraft';
import { formatKm, trackDistance } from '../geo';
import { removeItem, retryFailed, sync, useOutbox } from '../outbox';
import { colors } from '../theme';

const PAGE = 40;
const CACHE_MAX = 200; // kolik výletů ze seznamu držet v telefonu pro offline

// Malá písmena bez diakritiky – pro hledání v telefonu (server hledá bez diakritiky sám)
const FOLD = { á: 'a', ä: 'a', č: 'c', ď: 'd', é: 'e', ě: 'e', ë: 'e', í: 'i', ĺ: 'l', ľ: 'l', ň: 'n', ó: 'o', ô: 'o', ö: 'o', ŕ: 'r', ř: 'r', š: 's', ť: 't', ú: 'u', ů: 'u', ü: 'u', ý: 'y', ž: 'z', ß: 'ss' };
const fold = (s) => (s || '').toLowerCase().replace(/[^\x00-\x7f]/g, (ch) => FOLD[ch] ?? ch);

// Offline hledání v uloženém seznamu (jen název a lokalita – popis v seznamu není)
function filterLocal(list, { q, year }) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return list.filter((t) => {
    if (year && !t.date.startsWith(String(year))) return false;
    const text = fold(`${t.title} ${t.location || ''}`);
    return words.every((w) => text.includes(w));
  });
}

export default function HomeScreen({ draft, onRecord, onManual, onOpen, onDiscarded, onStats }) {
  const [trips, setTrips] = useState([]);
  const [error, setError] = useState(null);
  const [savedAt, setSavedAt] = useState(null); // seznam je z mezipaměti (offline)
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const outbox = useOutbox();

  const [query, setQuery] = useState(''); // text v poli hledání
  const [year, setYear] = useState(null);
  const [years, setYears] = useState([]); // [{ year, count }]
  const [localSearch, setLocalSearch] = useState(false); // offline – hledá se jen v telefonu

  const loadingRef = useRef(false);
  const seqRef = useRef(0); // starší odpověď nesmí přepsat novější (rychlé psaní)
  const filterRef = useRef({ q: '', year: null });
  const tripsRef = useRef(trips);
  tripsRef.current = trips;

  const load = useCallback(async (reset) => {
    // onEndReached se může ozvat víckrát za sebou – načítat vždy jen jednu stránku najednou
    if (loadingRef.current && !reset) return;
    loadingRef.current = true;
    const seq = ++seqRef.current;
    const filter = filterRef.current;
    const filtered = !!(filter.q || filter.year);
    try {
      const offset = reset ? 0 : tripsRef.current.length;
      const page = await getTrips(offset, PAGE, filter);
      if (seq !== seqRef.current) return;
      let list;
      if (reset) list = page;
      else {
        const seen = new Set(tripsRef.current.map((t) => t.id));
        list = [...tripsRef.current, ...page.filter((t) => !seen.has(t.id))];
      }
      setTrips(list);
      setError(null);
      setSavedAt(null);
      setLocalSearch(false);
      setHasMore(page.length === PAGE);
      if (!filtered) saveCached('trips', list.slice(0, CACHE_MAX));
      // detaily právě načtených výletů uložit do telefonu, aby šly otevřít i offline
      prefetchTrips(page.map((t) => t.id), getTrip);
    } catch (e) {
      if (seq !== seqRef.current) return;
      if (e.temporary) {
        // bez serveru – seznam (případně hledání v něm) z telefonu
        const cached = await loadCached('trips');
        if (seq !== seqRef.current) return;
        if (cached?.data?.length) {
          if (reset) setTrips(filtered ? filterLocal(cached.data, filter) : cached.data);
          setSavedAt(cached.savedAt);
          setLocalSearch(filtered);
          setHasMore(false);
          setError(null);
          return;
        }
      }
      setError(e.message);
    } finally {
      if (seq === seqRef.current) loadingRef.current = false;
    }
  }, []);

  // Roky pro filtr: hned z telefonu, pak ze serveru
  useEffect(() => {
    (async () => {
      const cached = await loadCached('years');
      if (cached?.data) setYears(cached.data);
      try {
        const list = await getYears();
        setYears(list);
        saveCached('years', list);
      } catch {
        // offline – zůstanou roky z telefonu
      }
    })();
  }, []);

  // Změna hledání nebo roku → načíst znovu (text s krátkou prodlevou, ať se nehledá při každém písmenu)
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    const t = setTimeout(() => {
      filterRef.current = { q: query.trim(), year };
      load(true);
    }, 400);
    return () => clearTimeout(t);
  }, [query, year, load]);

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
  const filtered = !!(query.trim() || year);

  const header = (
    <View>
      <Text style={styles.h1}>🥾 Výletník</Text>
      <Text style={styles.version}>{versionText()}</Text>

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
          {draft.status !== 'recording' && (
            <Button
              title="🗑 Zahodit záznam"
              small
              color={colors.red}
              onPress={() => confirmDiscardDraft(draft, onDiscarded)}
            />
          )}
        </View>
      ) : (
        <Button title="● Nahrávat nový výlet" onPress={onRecord} style={styles.mainBtn} />
      )}
      <View style={styles.row2}>
        <Button title="+ Přidat výlet bez záznamu" small color={colors.blue} onPress={onManual} style={{ flex: 1 }} />
        <Button title="📊 Statistiky" small color={colors.card} onPress={onStats} style={styles.statsBtn} />
      </View>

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

      <View style={styles.searchRow}>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Hledat výlet, místo, lokalitu…"
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          autoCorrect={false}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} style={styles.clear} hitSlop={10}>
            <Text style={styles.clearText}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      {years.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chips}
        >
          <Chip label="Vše" active={!year} onPress={() => setYear(null)} />
          {years.map((y) => (
            <Chip
              key={y.year}
              label={`${y.year} (${y.count})`}
              active={year === y.year}
              onPress={() => setYear(year === y.year ? null : y.year)}
            />
          ))}
        </ScrollView>
      )}

      {savedAt ? (
        <Text style={styles.offline}>
          {localSearch
            ? `Offline – hledám jen ve výletech uložených v telefonu (podle názvu a lokality), stav z ${formatSavedAt(savedAt)}.`
            : `Offline – seznam z ${formatSavedAt(savedAt)}. Stažením dolů zkusíš obnovit.`}
        </Text>
      ) : null}
      {error && (
        <View style={styles.errorBox}>
          <Text style={styles.error}>{error}</Text>
          <Button title="Zkusit znovu" small color={colors.card} onPress={refresh} />
        </View>
      )}
      <Text style={styles.h2}>
        Výlety
        {filtered ? <Text style={styles.found}>{`  nalezeno ${trips.length}${hasMore ? '+' : ''}`}</Text> : null}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <FlatList
        data={trips}
        keyExtractor={(t) => String(t.id)}
        ListHeaderComponent={header}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          filtered && !error ? <Text style={styles.empty}>Nic nenalezeno.</Text> : null
        }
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
  row2: { flexDirection: 'row', gap: 8 },
  statsBtn: { borderWidth: 1, borderColor: colors.cardBorder },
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
  searchRow: { marginTop: 16, justifyContent: 'center' },
  search: { backgroundColor: 'white', borderRadius: 6, padding: 10, paddingRight: 40, fontSize: 16, color: '#111' },
  clear: { position: 'absolute', right: 10 },
  clearText: { color: '#555', fontSize: 18 },
  chips: { gap: 6, paddingVertical: 8 },
  chip: { borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder },
  chipActive: { backgroundColor: colors.green, borderColor: colors.green },
  chipText: { color: colors.text, fontSize: 13 },
  found: { color: colors.muted, fontSize: 14, fontWeight: 'normal' },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 20 },
  version: { color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: -8, marginBottom: 12 },
});

// „Výletník 1.0.3 · aktualizace 2. 12. 2026 17:05“ – podle toho poznáš, že se EAS Update stáhl
function versionText() {
  const v = `Výletník ${Constants.expoConfig?.version ?? ''}`;
  if (!Updates.isEnabled) return `${v} · vývojová verze`;
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) return `${v} · verze z instalace`;
  return `${v} · aktualizace ${formatSavedAt(Updates.createdAt.getTime())}`;
}

function Chip({ label, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  );
}
