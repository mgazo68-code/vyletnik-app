import { Dimensions, FlatList, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

// Fotky přes celou obrazovku, listování přejetím prstem.
// thumbs: náhledy (už stažené z mřížky) – ukážou se hned, než se načte plná fotka.
export default function PhotoViewer({ uris, thumbs, index, onClose }) {
  const { width, height } = Dimensions.get('window');
  if (index === null || index === undefined) return null;
  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={onClose}>
      <View style={styles.bg}>
        <FlatList
          data={uris}
          horizontal
          pagingEnabled
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(u, i) => u + i}
          // plné fotky stahovat jen pro aktuální a sousední, ne pro celý výlet
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          windowSize={3}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item, index: i }) => (
            <View style={{ width, height }}>
              {thumbs?.[i] ? (
                <Image source={{ uri: thumbs[i] }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              ) : null}
              <Image source={{ uri: item }} style={StyleSheet.absoluteFill} resizeMode="contain" />
            </View>
          )}
        />
        <Pressable style={styles.close} onPress={onClose} hitSlop={20}>
          <Text style={styles.closeText}>✕</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: 'black' },
  close: { position: 'absolute', top: 40, right: 20, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: 'white', fontSize: 22 },
});
