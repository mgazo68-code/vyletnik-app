import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';
import Button from './Button';

// Výběr lokality s vyhledáváním.
export default function LocationPicker({ locations, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const selected = locations.find((l) => l.id === value);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return locations;
    return locations.filter((l) =>
      [l.name, l.region, l.country].some((x) => x && x.toLowerCase().includes(s))
    );
  }, [q, locations]);

  return (
    <>
      <Pressable style={styles.field} onPress={() => setOpen(true)}>
        <Text style={selected ? styles.value : styles.placeholder}>
          {selected ? selected.name : 'Vyber lokalitu…'}
        </Text>
        {selected?.region ? <Text style={styles.sub}>{selected.region}</Text> : null}
      </Pressable>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.modal}>
          <TextInput
            style={styles.search}
            placeholder="Hledat lokalitu…"
            placeholderTextColor={colors.muted}
            value={q}
            onChangeText={setQ}
            autoFocus
          />
          <FlatList
            data={filtered}
            keyExtractor={(l) => String(l.id)}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                style={[styles.row, item.id === value && styles.rowActive]}
                onPress={() => {
                  onChange(item.id);
                  setOpen(false);
                  setQ('');
                }}
              >
                <Text style={styles.value}>{item.name}</Text>
                <Text style={styles.sub}>{[item.region, item.country].filter(Boolean).join(', ')}</Text>
              </Pressable>
            )}
          />
          <Button title="Zavřít" color={colors.blue} onPress={() => setOpen(false)} style={{ margin: 12 }} />
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: { backgroundColor: 'white', borderRadius: 6, padding: 12, marginBottom: 12 },
  value: { fontSize: 16, color: '#111' },
  placeholder: { fontSize: 16, color: '#888' },
  sub: { fontSize: 13, color: '#666', marginTop: 2 },
  modal: { flex: 1, backgroundColor: colors.bg },
  search: { backgroundColor: 'white', margin: 12, borderRadius: 6, padding: 12, fontSize: 16 },
  row: { backgroundColor: '#e8edf1', marginHorizontal: 12, marginBottom: 6, borderRadius: 6, padding: 12 },
  rowActive: { backgroundColor: '#bfe3c8' },
});
