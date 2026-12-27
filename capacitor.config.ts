import type { CapacitorConfig } from '@capacitor/cli';

// L'app Android affiche le site déployé (PWA) dans un WebView natif :
// toujours à jour, authentification et Supabase fonctionnent tels quels.
const config: CapacitorConfig = {
  appId: 'ci.avicultpro.app',
  appName: 'AvicultPro',
  webDir: 'public',
  server: {
    url: 'https://avicultpro.laminesytraore004.workers.dev',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
