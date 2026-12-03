import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../theme';

export default function Button({ title, onPress, color = colors.green, disabled, style, small }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        small && styles.small,
        { backgroundColor: color, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      <Text style={[styles.text, small && styles.smallText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  small: { paddingVertical: 9, paddingHorizontal: 12 },
  text: { color: 'white', fontSize: 16, fontWeight: 'bold', textAlign: 'center' },
  smallText: { fontSize: 14 },
});
