#!/usr/bin/env node
// Local CI for the website + Android app (T-023). Replaces GitHub Actions for now.
//
//   npm run ci                    tests, web build + OTA bundle, native guard, APK if native changed, install if a phone is attached
//   npm run ci -- --native        always build the APK
//   npm run ci -- --skip-e2e      skip the Playwright suite (quick check)
//   npm run ci -- --no-install    never adb install
//
// Steps:
//  1. Playwright suite (e2e/, starts the dev server on E2E_PORT, default 8080)
//  2. Web build into dist/ + OTA bundle (dist/ota/manifest.json + zip), verified by reading the zip back.
//     Vercel runs the same `npm run build`, so pushing to main publishes the OTA bundle to the app.
//  3. Native guard: android/ / capacitor.config.json / plugin versions changed without `npm run native:bump` -> fail
//  4. Native build, only when the native fingerprint differs from the last APK this script built (or --native):
//     `cap sync android` (scripts/cap-sync.js, without dist/ota) + gradlew assembleDebug (assembleRelease when android/keystore.properties exists)
//  5. Delivery: `adb install -r` + launch, when `adb devices` lists a device (USB or Wireless debugging)
//
// Needs for native steps: Node >= 24 for the Capacitor CLI (or CAP_NODE=<path to node.exe>), JAVA_HOME (JDK 21),
// ANDROID_HOME (SDK with platform-tools). Missing tools skip the native steps with a message; tests and the web
// build still run.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { capNode } = require('./cap-sync');
const { readZip } = require('./lib/zip');
const nativeVersion = require('./native-version');

const ROOT = path.join(__dirname, '..');
const STATE_FILE = path.join(ROOT, 'node_modules', '.cache', 'ci-local.json');
const APP_ID = JSON.parse(fs.readFileSync(path.join(ROOT, 'capacitor.config.json'), 'utf8')).appId;
const args = new Set(process.argv.slice(2));
const win = process.platform === 'win32';
const results = [];

function run(label, cmd, cmdArgs, opts = {}) {
  console.log(`\n=== ${label}: ${cmd} ${cmdArgs.join(' ')}`);
  const o = { cwd: ROOT, stdio: 'inherit', shell: win, ...opts };
  // With a shell (Windows: npm/npx/gradlew are .cmd/.bat), pass one quoted command line: Node >= 24 warns
  // (DEP0190) about separate args with shell: true.
  const quote = (a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
  const r = o.shell ? spawnSync([cmd, ...cmdArgs].map(quote).join(' '), o) : spawnSync(cmd, cmdArgs, o);
  if (r.status !== 0) {
    results.push([label, 'FAILED']);
    summary();
    process.exit(r.status || 1);
  }
  results.push([label, 'ok']);
}

function skip(label, why) {
  console.log(`\n=== ${label}: skipped (${why})`);
  results.push([label, `skipped: ${why}`]);
}

function summary() {
  console.log('\n=== CI summary');
  results.forEach(([label, status]) => console.log(`  ${status === 'ok' ? 'PASS' : status === 'FAILED' ? 'FAIL' : 'SKIP'}  ${label}${status.startsWith('skipped') ? ` (${status.slice(9)})` : ''}`));
}

const readState = () => { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return {}; } };
const writeState = (s) => { fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); };


function adbPath() {
  const home = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  const candidate = home && path.join(home, 'platform-tools', win ? 'adb.exe' : 'adb');
  return candidate && fs.existsSync(candidate) ? candidate : null;
}

// 1. Tests
if (args.has('--skip-e2e')) skip('Playwright e2e', '--skip-e2e');
else run('Playwright e2e', 'npx', ['playwright', 'test']);

// 2. Web build + OTA bundle
run('Web build + OTA bundle', 'npm', ['run', 'build']);
{
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', 'ota', 'manifest.json'), 'utf8'));
  const zip = fs.readFileSync(path.join(ROOT, 'dist', 'ota', manifest.url));
  const sum = crypto.createHash('sha256').update(zip).digest('hex');
  const names = readZip(zip).map((e) => e.name);
  if (sum !== manifest.checksum || !names.includes('index.html') || names.some((n) => n.startsWith('ota/'))) {
    console.error('OTA bundle check failed (checksum, index.html at the root, no nested ota/)');
    results.push(['OTA bundle check', 'FAILED']);
    summary();
    process.exit(1);
  }
  console.log(`OTA bundle ${manifest.version} ok (${names.length} files, needs native versionCode ${manifest.minNativeVersionCode})`);
  results.push(['OTA bundle check', 'ok']);
}

// 3. Native guard
const hasAndroid = fs.existsSync(path.join(ROOT, 'android'));
if (!hasAndroid) {
  skip('Native guard', 'no android/ yet: npm run android:add');
} else {
  run('Native guard', process.execPath, [path.join('scripts', 'native-version.js'), 'check'], { shell: false });
}

// 4. Native build
const fingerprint = hasAndroid ? nativeVersion.fingerprint() : null;
const state = readState();
const wantNative = hasAndroid && (args.has('--native') || state.lastNativeFingerprint !== fingerprint);
let apk = null;
if (!hasAndroid) skip('Android build', 'no android/');
else if (!wantNative) skip('Android build', 'native layer unchanged since the last APK; --native to force');
else if (!capNode()) skip('Android build', `Capacitor CLI needs Node >= 24 (this is ${process.versions.node}); set CAP_NODE`);
else if (!process.env.JAVA_HOME) skip('Android build', 'JAVA_HOME not set (JDK 21)');
else if (!(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT)) skip('Android build', 'ANDROID_HOME not set');
else {
  run('cap sync android', capNode(), [path.join('scripts', 'cap-sync.js')], { shell: false });
  const release = fs.existsSync(path.join(ROOT, 'android', 'keystore.properties'));
  const task = release ? 'assembleRelease' : 'assembleDebug';
  // Absolute path: cmd.exe skips the current directory when NoDefaultCurrentDirectoryInExePath is set.
  const gradlew = path.join(ROOT, 'android', win ? 'gradlew.bat' : 'gradlew');
  run(`Gradle ${task}`, gradlew, [task, '--console=plain'], { cwd: path.join(ROOT, 'android') });
  const variant = release ? 'release' : 'debug';
  apk = path.join(ROOT, 'android', 'app', 'build', 'outputs', 'apk', variant, `app-${variant}.apk`);
  writeState({ ...state, lastNativeFingerprint: fingerprint, lastApk: apk, builtAt: new Date().toISOString() });
  console.log(`APK: ${apk}`);
}

// 5. Delivery
if (!apk) skip('Install on phone', 'no new APK');
else if (args.has('--no-install')) skip('Install on phone', '--no-install');
else if (!adbPath()) skip('Install on phone', 'adb not found (ANDROID_HOME/platform-tools)');
else {
  const devices = spawnSync(adbPath(), ['devices'], { encoding: 'utf8' }).stdout.split('\n').slice(1).filter((l) => /\tdevice$/.test(l.trim() + ''));
  if (!devices.length) skip('Install on phone', 'no device in `adb devices` (USB, or Wireless debugging + adb connect)');
  else {
    run('adb install', adbPath(), ['install', '-r', apk], { shell: false });
    run('Launch app', adbPath(), ['shell', 'monkey', '-p', APP_ID, '1'], { shell: false });
  }
}

summary();
