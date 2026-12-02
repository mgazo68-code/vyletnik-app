import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { elevationProfile } from '../geo';
import { colors } from '../theme';

const MIN_RANGE = 30; // m – rovinu nezvětšovat tak, aby šum GPS vypadal jako kopce

// Výškový profil trasy ze sloupečků (výška podle ujeté vzdálenosti).
// points = body trasy, nebo rovnou hotový profile (pole výšek z elevationProfile).
// live: poslední sloupec zvýrazněný (aktuální poloha při záznamu); distanceKm: popisek délky.
export default function ElevationProfile({ points, profile: given, height = 64, live = true, distanceKm, style }) {
  const computed = useMemo(() => (given ? null : elevationProfile(points)), [points, given]);
  const profile = given || computed;
  if (!profile) return null;

  const vals = profile.filter((v) => v != null);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  if (hi - lo < MIN_RANGE) {
    const mid = (hi + lo) / 2;
    lo = mid - MIN_RANGE / 2;
    hi = mid + MIN_RANGE / 2;
  }
  const scale = (v) => Math.max(2, ((v - lo) / (hi - lo)) * height);

  return (
    <View style={[styles.wrap, style]}>
      <View style={[styles.chart, { height }]}>
        {profile.map((v, i) => (
          <View
            key={i}
            style={[
              styles.bar,
              v == null
                ? { height: 0 }
                : { height: scale(v), backgroundColor: live && i === profile.length - 1 ? colors.greenText : colors.blue },
            ]}
          />
        ))}
      </View>
      <Text style={[styles.label, styles.top]}>{Math.round(Math.max(...vals))} m</Text>
      <Text style={[styles.label, styles.bottom]}>{Math.round(Math.min(...vals))} m</Text>
      {distanceKm != null ? (
        <Text style={[styles.label, styles.bottom, styles.right]}>{String(distanceKm.toFixed(1)).replace('.', ',')} km</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: colors.card, borderRadius: 8, padding: 6 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 1 },
  bar: { flex: 1, borderTopLeftRadius: 1, borderTopRightRadius: 1 },
  label: { position: 'absolute', left: 8, color: colors.text, fontSize: 11, textShadowColor: '#000', textShadowRadius: 3 },
  top: { top: 4 },
  bottom: { bottom: 4 },
  right: { left: undefined, right: 8 },
});
