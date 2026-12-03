import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getStats } from '../api';
import { formatSavedAt, loadCached, saveCached } from '../cache';
import Button from '../components/Button';
import { colors } from '../theme';

const MONTHS = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];

// Co se kreslí do sloupců
const METRICS = [
  { key: 'km', label: 'Kilometry', color: colors.green, fmt: (v) => `${fmtNum(v)} km` },
  { key: 'ascent', label: 'Převýšení', color: colors.orange, fmt: (v) => `${fmtNum(v)} m` },
  { key: 'trips', label: 'Výlety', color: colors.blue, fmt: (v) => `${v}×` },
];

// 6695.2 → „6 695“, 12.4 → „12,4“
function fmtNum(v) {
  const n = Number(v) || 0;
  const s = n >= 100 ? Math.round(n).toString() : (Math.round(n * 10) / 10).toString();
  return s.replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export default function StatsScreen({ onBack }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [loading, setLoading] = useState(false);
  const [metric, setMetric] = useState(METRICS[0]);
  const [openYear, setOpenYear] = useState(null); // rok rozbalený po měsících (-1 = žádný)

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getStats();
      setStats(data);
      setSavedAt(null);
      setError(null);
      saveCached('stats', data);
    } catch (e) {
      const cached = await loadCached('stats');
      if (e.temporary && cached?.data) {
        setStats(cached.data);
        setSavedAt(cached.savedAt);
        setError(null);
      } else setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Hned ukázat statistiky z telefonu, pak je obnovit ze serveru
  useEffect(() => {
    (async () => {
      const cached = await loadCached('stats');
      if (cached?.data) setStats((s) => s || cached.data);
      await load();
    })();
  }, [load]);

  // na začátku rozbalit nejnovější rok
  useEffect(() => {
    if (stats && openYear == null) setOpenYear(stats.years[0]?.year ?? null);
  }, [stats, openYear]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const years = stats?.years || [];
  const maxYear = Math.max(1, ...years.map((y) => y[metric.key]));
  const total = stats?.total;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.green} />}
      >
        <View style={styles.header}>
          <Button title="←" small color={colors.card} onPress={onBack} />
          <Text style={styles.h1}>📊 Statistiky</Text>
        </View>

        {error && <Text style={styles.error}>{error}</Text>}
        {savedAt ? <Text style={styles.offline}>Offline – údaje z {formatSavedAt(savedAt)}</Text> : null}
        {!stats && !error && <ActivityIndicator color={colors.green} style={{ marginTop: 40 }} />}

        {total && (
          <View style={styles.tiles}>
            <Tile label="Výletů" value={fmtNum(total.trips)} />
            <Tile label="Kilometrů" value={fmtNum(total.km)} color={colors.greenText} />
            <Tile label="Převýšení" value={`${fmtNum(total.ascent)} m`} color={colors.orange} />
            <Tile label="Nejdelší" value={`${fmtNum(total.max_km)} km`} />
          </View>
        )}

        {stats && (
          <>
            <View style={styles.tabs}>
              {METRICS.map((m) => (
                <Pressable
                  key={m.key}
                  onPress={() => setMetric(m)}
                  style={[styles.tab, metric.key === m.key && { backgroundColor: m.color, borderColor: m.color }]}
                >
                  <Text style={styles.tabText}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
            {metric.key === 'ascent' && total.with_ascent < total.trips && (
              <Text style={styles.note}>
                Převýšení znají jen výlety s trasou ({total.with_ascent} z {total.trips}).
              </Text>
            )}
            <Text style={styles.note}>Klepnutím na rok zobrazíš měsíce.</Text>

            {years.map((y) => {
              const open = openYear === y.year;
              return (
                <View key={y.year} style={[styles.year, open && styles.yearOpen]}>
                  <Pressable onPress={() => setOpenYear(open ? -1 : y.year)} style={styles.row}>
                    <Text style={styles.yearLabel}>{y.year}</Text>
                    <Bar value={y[metric.key]} max={maxYear} color={metric.color} />
                    <Text style={styles.value}>{metric.fmt(y[metric.key])}</Text>
                  </Pressable>
                  {open && <YearDetail y={y} metric={metric} />}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function YearDetail({ y, metric }) {
  const maxMonth = Math.max(1, ...y.months.map((m) => m[metric.key]));
  return (
    <View style={styles.detail}>
      <Text style={styles.summary}>
        {y.trips} výletů · {fmtNum(y.km)} km · ↑ {fmtNum(y.ascent)} m · nejdelší {fmtNum(y.max_km)} km
        {y.trips ? ` · průměr ${fmtNum(y.km / y.trips)} km` : ''}
      </Text>
      {y.months.map((m, i) => (
        <View key={i} style={styles.row}>
          <Text style={styles.monthLabel}>{MONTHS[i]}</Text>
          <Bar value={m[metric.key]} max={maxMonth} color={metric.color} thin />
          <Text style={[styles.value, !m.trips && styles.zero]}>
            {m.trips ? metric.fmt(m[metric.key]) : '–'}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Bar({ value, max, color, thin }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <View style={[styles.barTrack, thin && styles.barThin]}>
      {pct > 0 && <View style={[styles.bar, { width: `${Math.max(pct, 1.5)}%`, backgroundColor: color }]} />}
    </View>
  );
}

function Tile({ label, value, color = colors.text }) {
  return (
    <View style={styles.tile}>
      <Text style={[styles.tileValue, { color }]}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 12, paddingBottom: 40 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  h1: { color: colors.text, fontSize: 22, fontWeight: 'bold', flex: 1 },
  error: { color: colors.red, marginBottom: 8 },
  offline: { color: colors.orange, marginBottom: 8 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    flexGrow: 1, flexBasis: '45%', backgroundColor: colors.card, borderRadius: 8, padding: 12,
    borderWidth: 1, borderColor: colors.cardBorder,
  },
  tileValue: { fontSize: 22, fontWeight: 'bold' },
  tileLabel: { color: colors.muted, fontSize: 13, marginTop: 2 },
  tabs: { flexDirection: 'row', gap: 6, marginTop: 16, marginBottom: 6 },
  tab: {
    flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 16,
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder,
  },
  tabText: { color: colors.text, fontSize: 14 },
  note: { color: colors.muted, fontSize: 12, marginBottom: 4 },
  year: { borderRadius: 8, marginTop: 4 },
  yearOpen: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.cardBorder },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 6 },
  yearLabel: { color: colors.text, fontWeight: 'bold', width: 44, fontSize: 15 },
  monthLabel: { color: colors.muted, width: 44, fontSize: 13 },
  value: { color: colors.text, width: 82, textAlign: 'right', fontSize: 13 },
  zero: { color: colors.muted },
  barTrack: { flex: 1, height: 14, backgroundColor: '#0d1b26', borderRadius: 4, overflow: 'hidden' },
  barThin: { height: 10 },
  bar: { height: '100%', borderRadius: 4 },
  detail: { paddingBottom: 8 },
  summary: { color: colors.muted, fontSize: 13, paddingHorizontal: 6, paddingBottom: 4 },
});
