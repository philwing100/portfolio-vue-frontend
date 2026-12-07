#!/usr/bin/env node
// Apply this app's changes to the generated Android project (T-023). Idempotent; run after
// `npx cap add android` (npm run android:add does both). Changes:
//  - app/build.gradle: versionCode/versionName from ../native-version.json; release signing from
//    android/keystore.properties when that (untracked) file exists
//  - AndroidManifest.xml: deep link com.phillipring.portfolio://auth for the login callback
//  - android/.gitignore: never commit keystores or keystore.properties
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ANDROID = path.join(ROOT, 'android');
const SCHEME = JSON.parse(fs.readFileSync(path.join(ROOT, 'capacitor.config.json'), 'utf8')).appId;

function patchFile(file, fn) {
  const full = path.join(ANDROID, file);
  const before = fs.readFileSync(full, 'utf8');
  const after = fn(before);
  if (after !== before) {
    fs.writeFileSync(full, after);
    console.log(`patched android/${file}`);
  }
}

function patchGradle(src) {
  let s = src;
  if (!s.includes('native-version.json')) {
    s = s.replace(/^android \{/m, `// T-023: native version lives in ../native-version.json (scripts/native-version.js), release
// signing in keystore.properties (never committed; debug signing when it is missing).
def nativeVersion = new groovy.json.JsonSlurper().parse(rootProject.file('../native-version.json'))
def keystorePropsFile = rootProject.file('keystore.properties')
def keystoreProps = new Properties()
if (keystorePropsFile.exists()) { keystorePropsFile.withInputStream { keystoreProps.load(it) } }

android {`);
    s = s.replace(/versionCode \d+/, 'versionCode nativeVersion.versionCode as int');
    s = s.replace(/versionName "[^"]*"/, 'versionName nativeVersion.versionName');
  }
  if (!s.includes('signingConfigs')) {
    s = s.replace(/(\n\s*)buildTypes \{/, `$1signingConfigs {
        release {
            if (keystorePropsFile.exists()) {
                storeFile rootProject.file(keystoreProps['storeFile'])
                storePassword keystoreProps['storePassword']
                keyAlias keystoreProps['keyAlias']
                keyPassword keystoreProps['keyPassword']
            }
        }
    }$1buildTypes {`);
    s = s.replace(/(release \{\r?\n\s*minifyEnabled)/, `release {
            if (keystorePropsFile.exists()) { signingConfig signingConfigs.release }
            minifyEnabled`);
  }
  return s;
}

function patchManifest(src) {
  if (src.includes(`android:scheme="${SCHEME}"`)) return src;
  const filter = `
            <!-- T-023: login callback from the system browser (src/native.js) -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${SCHEME}" android:host="auth" />
            </intent-filter>
`;
  return src.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>\r?\n)/, `$1${filter}`);
}

function patchGitignore(src) {
  if (src.includes('keystore.properties')) return src;
  return `${src.trimEnd()}\n\n# T-023: release signing secrets stay local\nkeystore.properties\n*.jks\n*.keystore\n`;
}

function main() {
  if (!fs.existsSync(ANDROID)) {
    console.error('android/ not found: run `npx cap add android` first (needs Node >= 24).');
    process.exit(1);
  }
  patchFile('app/build.gradle', patchGradle);
  patchFile('app/src/main/AndroidManifest.xml', patchManifest);
  patchFile('.gitignore', patchGitignore);

  const gradle = fs.readFileSync(path.join(ANDROID, 'app/build.gradle'), 'utf8');
  const manifest = fs.readFileSync(path.join(ANDROID, 'app/src/main/AndroidManifest.xml'), 'utf8');
  if (!gradle.includes('nativeVersion.versionCode') || !gradle.includes('signingConfigs') || !manifest.includes(`android:scheme="${SCHEME}"`)) {
    console.error('android-patch: the generated project no longer matches what this script expects; patch it by hand.');
    process.exit(1);
  }
  console.log('android project patched');
}

if (require.main === module) main();

module.exports = { patchGradle, patchManifest, patchGitignore };
