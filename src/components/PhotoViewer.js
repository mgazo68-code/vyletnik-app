import { Dimensions, FlatList, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

// Fotky přes celou obrazovku, listování přejetím prstem.
export default function PhotoViewer({ uris, index, onClose }) {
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
          showsHorizontalScrollIndicator={false}
          renderItem={({ item }) => (
            <Image source={{ uri: item }} style={{ width, height }} resizeMode="contain" />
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
