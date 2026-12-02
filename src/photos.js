import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Alert } from 'react-native';

const MAX_SIDE = 2000; // stejné jako webová verze (resizeImage)

// Zmenší fotku v telefonu a uloží ji jako JPEG se správně otočenými pixely,
// takže na server jde menší soubor a nezáleží na EXIF orientaci.
async function prepare(asset) {
  const { uri, width, height } = asset;
  const ctx = ImageManipulator.manipulate(uri);
  if (width && height && Math.max(width, height) > MAX_SIDE) {
    ctx.resize(width >= height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const ref = await ctx.renderAsync();
  const result = await ref.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  // některé verze vracejí holou cestu bez schématu – doplnit file://
  const out = result.uri.startsWith('/') ? 'file://' + result.uri : result.uri;
  return { uri: out };
}

export async function takePhoto() {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Fotoaparát', 'Bez oprávnění k fotoaparátu nelze fotit.');
    return [];
  }
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 });
  if (res.canceled) return [];
  return Promise.all(res.assets.map(prepare));
}

export async function pickPhotos() {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: 'images',
    allowsMultipleSelection: true,
    quality: 1,
  });
  if (res.canceled) return [];
  return Promise.all(res.assets.map(prepare));
}
