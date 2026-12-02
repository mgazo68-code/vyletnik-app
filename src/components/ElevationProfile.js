import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { elevationProfile } from '../geo';
import { colors } from '../theme';

const MIN_RANGE = 30; // m – rovinu nezvětšovat tak, aby šum GPS vypadal jako kopce

// Výškový profil trasy ze sloupečků (výška podle ujeté vzdálenosti).
export default function ElevationProfile({ points, height = 64, style }) {
  const profile = useMemo(() => elevationProfile(points), [points]);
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
                : { height: scale(v), backgroundColor: i === profile.length - 1 ? colors.greenText : colors.blue },
            ]}
          />
        ))}
      </View>
      <Text style={[styles.label, styles.top]}>{Math.round(Math.max(...vals))} m</Text>
      <Text style={[styles.label, styles.bottom]}>{Math.round(Math.min(...vals))} m</Text>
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
});
