import { Alert } from 'react-native';
import { clearDraft } from './storage';

// Zahodit rozpracovaný záznam (trasu i jeho seznam fotek) – po potvrzení.
export function confirmDiscardDraft(draft, onDone) {
  const n = draft?.photos?.length || 0;
  Alert.alert(
    'Zahodit záznam?',
    'Trasa se neuloží a nepůjde ji obnovit.' +
      (n ? `\n\nFotky vyfocené v aplikaci (${n}) se také zahodí – v galerii telefonu nejsou.` : ''),
    [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Zahodit',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearDraft(); // zastaví i případné nahrávání na pozadí
          } catch (e) {
            return Alert.alert('Zahodit záznam', e.message);
          }
          onDone();
        },
      },
    ]
  );
}
