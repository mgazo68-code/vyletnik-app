import { useState } from 'react';
import { Dimensions, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { FlatList, Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withDecay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const MAX_SCALE = 8;
const DOUBLE_TAP_SCALE = 2.5;
const SPRING = { damping: 20, stiffness: 200 };

// Jedna fotka s přiblížením: dva prsty = zoom, jeden prst na přiblížené fotce = posun,
// dvojí ťuknutí = přiblížit / zpět. Nepřiblíženou fotku listuje seznam přejetím.
function ZoomablePhoto({ uri, thumb, width, height, onZoomChange }) {
  const [zoomed, setZoomed] = useState(false);
  const [size, setSize] = useState(null); // skutečná velikost fotky kvůli mezím posunu

  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const start = useSharedValue({ s: 1, x: 0, y: 0, px: 0, py: 0 });

  // Rozměry fotky na obrazovce při měřítku 1 (resizeMode contain)
  let dispW = width, dispH = height;
  if (size) {
    const k = Math.min(width / size.w, height / size.h);
    dispW = size.w * k;
    dispH = size.h * k;
  }

  function setZoom(z) {
    setZoomed(z);
    onZoomChange(z);
  }

  // Jak daleko lze fotku posunout, aby za jejím okrajem nebylo víc černé, než je nutné
  const limits = (s) => {
    'worklet';
    return { x: Math.max(0, (dispW * s - width) / 2), y: Math.max(0, (dispH * s - height) / 2) };
  };
  const clamp = (v, m) => {
    'worklet';
    return Math.min(m, Math.max(-m, v));
  };

  const pinch = Gesture.Pinch()
    .onStart((e) => {
      // bod fotky pod prsty (souřadnice od středu) má zůstat pod prsty
      const fx = e.focalX - width / 2, fy = e.focalY - height / 2;
      start.value = { s: scale.value, x: tx.value, y: ty.value,
        px: (fx - tx.value) / scale.value, py: (fy - ty.value) / scale.value };
    })
    .onUpdate((e) => {
      const st = start.value;
      // lehce pod 1 a nad maximum povolit, po puštění se vrátí pružinou
      const s = Math.min(MAX_SCALE * 1.3, Math.max(0.7, st.s * e.scale));
      const fx = e.focalX - width / 2, fy = e.focalY - height / 2;
      scale.value = s;
      tx.value = fx - st.px * s;
      ty.value = fy - st.py * s;
    })
    .onEnd(() => {
      if (scale.value <= 1.02) {
        scale.value = withSpring(1, SPRING);
        tx.value = withSpring(0, SPRING);
        ty.value = withSpring(0, SPRING);
        scheduleOnRN(setZoom, false);
      } else {
        const s = Math.min(scale.value, MAX_SCALE);
        const l = limits(s);
        scale.value = withSpring(s, SPRING);
        tx.value = withSpring(clamp(tx.value, l.x), SPRING);
        ty.value = withSpring(clamp(ty.value, l.y), SPRING);
        scheduleOnRN(setZoom, true);
      }
    });

  const pan = Gesture.Pan()
    .enabled(zoomed) // nepřiblíženou fotku posouvá seznam (další/předchozí)
    .maxPointers(1)
    .onStart(() => {
      start.value = { ...start.value, x: tx.value, y: ty.value };
    })
    .onUpdate((e) => {
      tx.value = start.value.x + e.translationX;
      ty.value = start.value.y + e.translationY;
    })
    .onEnd((e) => {
      const l = limits(scale.value);
      tx.value = withDecay({ velocity: e.velocityX, clamp: [-l.x, l.x] });
      ty.value = withDecay({ velocity: e.velocityY, clamp: [-l.y, l.y] });
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((e) => {
      if (scale.value > 1.02) {
        scale.value = withTiming(1);
        tx.value = withTiming(0);
        ty.value = withTiming(0);
        scheduleOnRN(setZoom, false);
      } else {
        const fx = e.x - width / 2, fy = e.y - height / 2;
        const l = limits(DOUBLE_TAP_SCALE);
        scale.value = withTiming(DOUBLE_TAP_SCALE);
        tx.value = withTiming(clamp(-fx * (DOUBLE_TAP_SCALE - 1), l.x));
        ty.value = withTiming(clamp(-fy * (DOUBLE_TAP_SCALE - 1), l.y));
        scheduleOnRN(setZoom, true);
      }
    });

  const gesture = Gesture.Race(doubleTap, Gesture.Simultaneous(pinch, pan));

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width, height, overflow: 'hidden' }}>
        <Animated.View style={[StyleSheet.absoluteFill, animStyle]}>
          {thumb ? <Image source={{ uri: thumb }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="contain"
            onLoad={(e) => {
              const src = e.nativeEvent?.source;
              if (src?.width && src?.height) setSize({ w: src.width, h: src.height });
            }}
          />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

// Fotky přes celou obrazovku, listování přejetím prstem.
// thumbs: náhledy (už stažené z mřížky) – ukážou se hned, než se načte plná fotka.
export default function PhotoViewer({ uris, thumbs, index, onClose }) {
  const { width, height } = Dimensions.get('window');
  const [zoomed, setZoomed] = useState(false); // přiblížená fotka = nelistovat
  if (index === null || index === undefined) return null;
  const close = () => { setZoomed(false); onClose(); };
  return (
    <Modal visible transparent={false} animationType="fade" onRequestClose={close}>
      <GestureHandlerRootView style={styles.bg}>
        <FlatList
          data={uris}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          initialScrollIndex={index}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(u, i) => u + i}
          // plné fotky stahovat jen pro aktuální a sousední, ne pro celý výlet
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          windowSize={3}
          showsHorizontalScrollIndicator={false}
          renderItem={({ item, index: i }) => (
            <ZoomablePhoto uri={item} thumb={thumbs?.[i]} width={width} height={height} onZoomChange={setZoomed} />
          )}
        />
        <Pressable style={styles.close} onPress={close} hitSlop={20}>
          <Text style={styles.closeText}>✕</Text>
        </Pressable>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: 'black' },
  close: { position: 'absolute', top: 40, right: 20, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: 'white', fontSize: 22 },
});
