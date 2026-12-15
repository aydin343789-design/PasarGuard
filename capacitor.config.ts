import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'app.gereh.messenger',
  appName: 'Gereh Messenger',
  webDir: 'dist',
  android: { allowMixedContent: false, captureInput: true },
  server: { androidScheme: 'https' },
};
export default config;
