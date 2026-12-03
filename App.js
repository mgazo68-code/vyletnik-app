import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import DetailScreen from './src/screens/DetailScreen';
import EditScreen from './src/screens/EditScreen';
import HomeScreen from './src/screens/HomeScreen';
import RecordScreen from './src/screens/RecordScreen';
import SaveScreen from './src/screens/SaveScreen';
import StatsScreen from './src/screens/StatsScreen';
import { pruneImages } from './src/cache';
import { subscribeOutbox, sync } from './src/outbox';
import { loadDraft } from './src/storage';
import { colors } from './src/theme';

// Jednoduchá navigace: home → record → save → detail → edit; home → stats
export default function App() {
  const [screen, setScreen] = useState(null); // { name, ...params }
  const [draft, setDraft] = useState(null);

  const goHome = useCallback(async () => {
    setDraft(await loadDraft());
    setScreen({ name: 'home', key: Date.now() });
  }, []);

  useEffect(() => { goHome(); }, [goHome]);

  // Odesílání fronty: při startu, po návratu do aplikace a každou minutu, dokud něco čeká
  useEffect(() => {
    pruneImages();
    sync();
    let pending = false;
    const unsub = subscribeOutbox((s) => { pending = s.items.some((i) => !i.error); });
    const appSub = AppState.addEventListener('change', (st) => { if (st === 'active') sync(); });
    const timer = setInterval(() => {
      if (pending && AppState.currentState === 'active') sync();
    }, 60000);
    return () => {
      unsub();
      appSub.remove();
      clearInterval(timer);
    };
  }, []);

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
        onOpen={(id, summary) => setScreen({ name: 'detail', id, summary })}
        onDiscarded={goHome}
        onStats={() => setScreen({ name: 'stats' })}
      />
    );
  } else if (screen?.name === 'stats') {
    content = <StatsScreen onBack={goHome} />;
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
        onQueued={goHome}
        onDiscarded={goHome}
      />
    );
  } else if (screen?.name === 'detail') {
    content = (
      <DetailScreen
        id={screen.id}
        summary={screen.summary}
        onBack={goHome}
        onEdit={(trip) => setScreen({ name: 'edit', id: screen.id, summary: screen.summary, trip })}
      />
    );
  } else if (screen?.name === 'edit') {
    const back = () => setScreen({ name: 'detail', id: screen.id, summary: screen.summary });
    content = <EditScreen trip={screen.trip} onDone={back} onCancel={back} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {content}
    </SafeAreaProvider>
  );
}
