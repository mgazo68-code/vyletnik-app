import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import DetailScreen from './src/screens/DetailScreen';
import HomeScreen from './src/screens/HomeScreen';
import RecordScreen from './src/screens/RecordScreen';
import SaveScreen from './src/screens/SaveScreen';
import { loadDraft } from './src/storage';
import { colors } from './src/theme';

// Jednoduchá navigace: home → record → save → detail
export default function App() {
  const [screen, setScreen] = useState(null); // { name, ...params }
  const [draft, setDraft] = useState(null);

  const goHome = useCallback(async () => {
    setDraft(await loadDraft());
    setScreen({ name: 'home', key: Date.now() });
  }, []);

  useEffect(() => { goHome(); }, [goHome]);

  let content = (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
      <ActivityIndicator color={colors.green} />
    </View>
  );

  if (screen?.name === 'home') {
    content = (
      <HomeScreen
        key={screen.key}
        draft={draft}
        onRecord={() => setScreen({ name: 'record', draft })}
        onManual={() => setScreen({ name: 'save', draft: null })}
        onOpen={(id) => setScreen({ name: 'detail', id })}
      />
    );
  } else if (screen?.name === 'record') {
    content = (
      <RecordScreen
        initialDraft={screen.draft}
        onExit={goHome}
        onFinish={(d) => setScreen({ name: 'save', draft: d })}
      />
    );
  } else if (screen?.name === 'save') {
    content = (
      <SaveScreen
        draft={screen.draft}
        onCancel={async () => {
          if (!screen.draft) return goHome();
          // vrátit se do záznamu i s fotkami přidanými na obrazovce uložení
          setScreen({ name: 'record', draft: (await loadDraft()) || screen.draft });
        }}
        onSaved={(id) => setScreen({ name: 'detail', id, fromSave: true })}
      />
    );
  } else if (screen?.name === 'detail') {
    content = <DetailScreen id={screen.id} onBack={goHome} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {content}
    </SafeAreaProvider>
  );
}
