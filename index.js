import { registerRootComponent } from 'expo';

// Úloha pro záznam polohy na pozadí musí být registrovaná hned při startu
import './src/tracking';

import App from './App';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
