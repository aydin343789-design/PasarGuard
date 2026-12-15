import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const android = path.join(root, 'android');
const appGradle = path.join(android, 'app/build.gradle');
let gradle = fs.readFileSync(appGradle, 'utf8');
if (!gradle.includes('play-services-nearby')) {
  gradle = gradle.replace(/dependencies\s*\{/, (m) => `${m}\n    implementation 'com.google.android.gms:play-services-nearby:19.3.0'`);
  fs.writeFileSync(appGradle, gradle);
}
const mainActivity = path.join(android, 'app/src/main/java/app/gereh/messenger/MainActivity.java');
fs.mkdirSync(path.dirname(mainActivity), { recursive: true });
fs.writeFileSync(mainActivity, `package app.gereh.messenger;\n\nimport android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {\n  @Override public void onCreate(Bundle savedInstanceState) {\n    registerPlugin(GerehNearbyPlugin.class);\n    super.onCreate(savedInstanceState);\n  }\n}\n`);
fs.copyFileSync(path.join(root, 'native/android/GerehNearbyPlugin.java'), path.join(path.dirname(mainActivity), 'GerehNearbyPlugin.java'));
const manifest = path.join(android, 'app/src/main/AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8');
const permissions = [
  'android.permission.INTERNET', 'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_FINE_LOCATION', 'android.permission.BLUETOOTH',
  'android.permission.BLUETOOTH_ADMIN', 'android.permission.BLUETOOTH_SCAN',
  'android.permission.BLUETOOTH_CONNECT', 'android.permission.BLUETOOTH_ADVERTISE',
  'android.permission.NEARBY_WIFI_DEVICES'
];
for (const permission of permissions) {
  if (!xml.includes(`android:name="${permission}"`)) xml = xml.replace('<application', `    <uses-permission android:name="${permission}" />\n    <application`);
}
xml = xml.replace('<application', '<uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />\n    <application');
fs.writeFileSync(manifest, xml);
for (const density of ['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi']) {
  const src = path.join(root, `native/android/icons/mipmap-${density}/ic_launcher.png`);
  const dest = path.join(android, `app/src/main/res/mipmap-${density}/ic_launcher.png`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  const round = path.join(android, `app/src/main/res/mipmap-${density}/ic_launcher_round.png`);
  fs.copyFileSync(src, round);
}
console.log('Android app configured: Gereh Nearby Connections, permissions and Lion & Sun launcher icon.');
const drawableDir = path.join(android, 'app/src/main/res/drawable-nodpi');
fs.mkdirSync(drawableDir, { recursive: true });
fs.copyFileSync(path.join(root, 'native/android/icons/drawable-nodpi/gereh_icon_foreground.png'), path.join(drawableDir, 'gereh_icon_foreground.png'));
const adaptiveDir = path.join(android, 'app/src/main/res/mipmap-anydpi-v26');
fs.mkdirSync(adaptiveDir, { recursive: true });
for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) fs.copyFileSync(path.join(root, `native/android/icons/mipmap-anydpi-v26/${name}`), path.join(adaptiveDir, name));
const valuesDir = path.join(android, 'app/src/main/res/values');
fs.mkdirSync(valuesDir, { recursive: true });
fs.copyFileSync(path.join(root, 'native/android/icons/values/gereh_icon_background.xml'), path.join(valuesDir, 'gereh_icon_background.xml'));
