import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const android = path.join(root, 'android');
const appGradle = path.join(android, 'app/build.gradle');
let gradle = fs.readFileSync(appGradle, 'utf8');
const hasNative = fs.existsSync(path.join(root, 'native/android/GerehNearbyPlugin.java'));

if (hasNative && !gradle.includes('play-services-nearby')) {
  gradle = gradle.replace(/dependencies\s*\{/, (m) => `${m}\n    implementation 'com.google.android.gms:play-services-nearby:19.3.0'`);
  fs.writeFileSync(appGradle, gradle);
}

const mainActivity = path.join(android, 'app/src/main/java/app/gereh/messenger/MainActivity.java');
fs.mkdirSync(path.dirname(mainActivity), { recursive: true });
if (hasNative) {
  fs.writeFileSync(mainActivity, `package app.gereh.messenger;\n\nimport android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {\n  @Override public void onCreate(Bundle savedInstanceState) {\n    registerPlugin(GerehNearbyPlugin.class);\n    super.onCreate(savedInstanceState);\n  }\n}\n`);
  fs.copyFileSync(path.join(root, 'native/android/GerehNearbyPlugin.java'), path.join(path.dirname(mainActivity), 'GerehNearbyPlugin.java'));
} else {
  fs.writeFileSync(mainActivity, `package app.gereh.messenger;\n\nimport com.getcapacitor.BridgeActivity;\n\npublic class MainActivity extends BridgeActivity {\n}\n`);
  console.log('GerehNearbyPlugin.java not found — skipping Nearby plugin.');
}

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
if (!xml.includes('android.hardware.bluetooth_le')) {
  xml = xml.replace('<application', '<uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />\n    <application');
}
fs.writeFileSync(manifest, xml);

for (const density of ['mdpi','hdpi','xhdpi','xxhdpi','xxxhdpi']) {
  const src = path.join(root, `native/android/icons/mipmap-${density}/ic_launcher.png`);
  if (!fs.existsSync(src)) continue;
  const dest = path.join(android, `app/src/main/res/mipmap-${density}/ic_launcher.png`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  const round = path.join(android, `app/src/main/res/mipmap-${density}/ic_launcher_round.png`);
  fs.copyFileSync(src, round);
}

const drawableSrc = path.join(root, 'native/android/icons/drawable-nodpi/gereh_icon_foreground.png');
if (fs.existsSync(drawableSrc)) {
  const drawableDir = path.join(android, 'app/src/main/res/drawable-nodpi');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.copyFileSync(drawableSrc, path.join(drawableDir, 'gereh_icon_foreground.png'));
}

const adaptiveSrcDir = path.join(root, 'native/android/icons/mipmap-anydpi-v26');
if (fs.existsSync(adaptiveSrcDir)) {
  const adaptiveDir = path.join(android, 'app/src/main/res/mipmap-anydpi-v26');
  fs.mkdirSync(adaptiveDir, { recursive: true });
  for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const s = path.join(adaptiveSrcDir, name);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(adaptiveDir, name));
  }
}

const bgSrc = path.join(root, 'native/android/icons/values/gereh_icon_background.xml');
if (fs.existsSync(bgSrc)) {
  const valuesDir = path.join(android, 'app/src/main/res/values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.copyFileSync(bgSrc, path.join(valuesDir, 'gereh_icon_background.xml'));
}

console.log('Android app configured (safe mode).');
const mirror = `maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") } maven { url = uri("https://maven.aliyun.com/repository/public") }`;
for (const rel of ["build.gradle", "app/build.gradle", "settings.gradle"]) { const f = path.join(android, rel); if (fs.existsSync(f)) { let g = fs.readFileSync(f, "utf8"); g = g.split("mavenCentral()").join(mirror); fs.writeFileSync(f, g); } }
const initDir = path.join(process.env.HOME || "/home/runner", ".gradle/init.d"); fs.mkdirSync(initDir, { recursive: true });
fs.writeFileSync(path.join(initDir, "mirror.gradle"), `allprojects { buildscript { repositories { ${mirror} } } repositories { ${mirror} } }`);
const gp = path.join(android, "gradle.properties"); let props = fs.existsSync(gp) ? fs.readFileSync(gp, "utf8") : ""; props += "\norg.gradle.internal.http.connectionTimeout=120000\norg.gradle.internal.http.socketTimeout=120000\n"; fs.writeFileSync(gp, props);
console.log("Maven mirrors configured");
