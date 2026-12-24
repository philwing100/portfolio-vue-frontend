#!/usr/bin/env node
// Native layer version guard for the Android app (T-023).
//
//   node scripts/native-version.js check   exit 1 if the native layer changed since the last bump
//   node scripts/native-version.js bump    versionCode + 1 (and versionName patch + 1), record the fingerprint
//   node scripts/native-version.js record  first setup: record the fingerprint without bumping
//   node scripts/native-version.js print   show the stored and current fingerprints
//
// native-version.json holds { versionCode, versionName, fingerprint }. android/app/build.gradle reads
// versionCode/versionName from it, and scripts/ota-bundle.js stamps versionCode into each OTA bundle
// as minNativeVersionCode. Rule: whenever the native layer changes, bump, so app shells without the
// change never receive web bundles that need it.
//
// The fingerprint covers what needs a new APK: android/ (tracked and new files, minus build output and
// files `cap sync` regenerates), capacitor.config.json, and the installed versions of @capacitor/* and
// @capgo/* packages.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const VERSION_FILE = path.join(ROOT, 'native-version.json');

const GENERATED = [
  /^android\/(.*\/)?build\//,
  /^android\/\.gradle\//,
  /^android\/\.idea\//,
  /^android\/local\.properties$/,
  /^android\/keystore\.properties$/,
  /\.(jks|keystore)$/,
  /^android\/app\/src\/main\/assets\/public\//,
  /^android\/app\/src\/main\/assets\/capacitor\.(config|plugins)\.json$/,
  /^android\/app\/src\/main\/res\/xml\/config\.xml$/,
  /^android\/capacitor-cordova-android-plugins\//,
];

function androidFiles(root = ROOT) {
  if (!fs.existsSync(path.join(root, 'android'))) return [];
  let list;
  try {
    list = execSync('git ls-files -co --exclude-standard -- android', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString().split('\n').filter(Boolean);
  } catch (e) {
    list = [];
  }
  return list.filter((f) => !GENERATED.some((re) => re.test(f)) && fs.existsSync(path.join(root, f))).sort();
}

function nativePackages(root = ROOT) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  return Object.entries(lock.packages || {})
    .filter(([k]) => /^node_modules\/@(capacitor|capgo)\/[^/]+$/.test(k))
    .map(([k, v]) => `${k.replace('node_modules/', '')}@${v.version}`)
    .sort();
}

function fingerprint(root = ROOT) {
  const h = crypto.createHash('sha256');
  for (const f of androidFiles(root)) {
    // Normalise line endings so a CRLF checkout fingerprints like an LF one.
    const data = fs.readFileSync(path.join(root, f));
    const text = /\.(png|jpg|jpeg|webp|jar|keystore|jks)$/i.test(f) ? data : Buffer.from(data.toString('utf8').replace(/\r\n/g, '\n'));
    h.update(`${f}\0`).update(text).update('\0');
  }
  const cfg = path.join(root, 'capacitor.config.json');
  if (fs.existsSync(cfg)) h.update('capacitor.config.json\0').update(JSON.stringify(JSON.parse(fs.readFileSync(cfg, 'utf8'))));
  h.update(nativePackages(root).join('\n'));
  return h.digest('hex');
}

const read = () => JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
const write = (v) => fs.writeFileSync(VERSION_FILE, `${JSON.stringify(v, null, 2)}\n`);

function check() {
  const stored = read();
  const current = fingerprint();
  if (stored.fingerprint === current) return { ok: true, stored, current };
  return { ok: false, stored, current };
}

if (require.main === module) {
  const cmd = process.argv[2] || 'check';
  if (cmd === 'bump') {
    const v = read();
    const [maj, min, patch] = String(v.versionName).split('.').map(Number);
    const next = { versionCode: v.versionCode + 1, versionName: `${maj}.${min}.${(patch || 0) + 1}`, fingerprint: fingerprint() };
    write(next);
    console.log(`native version -> ${next.versionName} (versionCode ${next.versionCode})`);
  } else if (cmd === 'record') {
    // First setup only (after `npx cap add android`): keep the version, record the fingerprint.
    const v = read();
    write({ ...v, fingerprint: fingerprint() });
    console.log(`native fingerprint recorded for versionCode ${v.versionCode}`);
  } else if (cmd === 'print') {
    console.log(JSON.stringify({ stored: read(), current: fingerprint(), files: androidFiles().length, packages: nativePackages() }, null, 2));
  } else {
    const r = check();
    if (r.ok) {
      console.log(`native layer unchanged (versionCode ${r.stored.versionCode})`);
    } else {
      console.error('Native layer changed (android/, capacitor.config.json or Capacitor plugin versions) without a version bump.');
      console.error('Run `npm run native:bump` and commit native-version.json, so older app shells never get bundles that need the new native code.');
      process.exit(1);
    }
  }
}

module.exports = { fingerprint, androidFiles, nativePackages, check };
