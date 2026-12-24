#!/usr/bin/env node
// Package the built web app as an over-the-air bundle for the Android app (T-023).
//
//   node scripts/ota-bundle.js [--dist dist] [--version 3.20261206.231455]
//
// Writes  <dist>/ota/<version>.zip   (the web app without source maps, index.html at the zip root)
//         <dist>/ota/manifest.json   { version, url, checksum (sha256 hex), minNativeVersionCode, size, builtAt, commit }
// `npm run build` runs this after vue-cli-service, so every Vercel deploy publishes a bundle. The backend's
// POST /api/app/update reads the manifest (see portfolio-backend routes/appUpdate.js).
//
// Version: <native versionCode>.<UTC yyyymmdd>.<UTC HHMMSS as a number>, valid semver and increasing over
// time. Override with --version or OTA_VERSION. minNativeVersionCode is the versionCode in native-version.json:
// a bundle is only offered to app shells built from that native version or later.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const { createZip } = require('./lib/zip');

const ROOT = path.join(__dirname, '..');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function defaultVersion(versionCode, date = new Date()) {
  const iso = date.toISOString(); // 2026-12-06T23:14:55.123Z
  const ymd = iso.slice(0, 10).replace(/-/g, '');
  const hms = Number(iso.slice(11, 19).replace(/:/g, ''));
  return `${versionCode}.${ymd}.${hms}`;
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return listFiles(full, base);
    return [path.relative(base, full).split(path.sep).join('/')];
  });
}

function commitSha() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
  try {
    return execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch (e) {
    return null;
  }
}

function buildOtaBundle({ dist, version, nativeVersion, now = new Date() }) {
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`${dist}/index.html not found: build the web app first`);
  const otaDir = path.join(dist, 'ota');
  fs.rmSync(otaDir, { recursive: true, force: true });
  // Source maps stay on the website only: they would triple the download to the phone.
  const files = listFiles(dist).filter((f) => !f.endsWith('.map')).sort();
  const entries = files.map((name) => ({ name, data: fs.readFileSync(path.join(dist, name)) }));
  const zip = createZip(entries);
  const v = version || defaultVersion(nativeVersion.versionCode, now);
  if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`bundle version must be MAJOR.MINOR.PATCH, got ${v}`);

  fs.mkdirSync(otaDir, { recursive: true });
  fs.writeFileSync(path.join(otaDir, `${v}.zip`), zip);
  const manifest = {
    version: v,
    url: `${v}.zip`,
    checksum: crypto.createHash('sha256').update(zip).digest('hex'),
    minNativeVersionCode: nativeVersion.versionCode,
    size: zip.length,
    files: files.length,
    builtAt: now.toISOString(),
    commit: commitSha(),
  };
  fs.writeFileSync(path.join(otaDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (require.main === module) {
  const dist = path.resolve(ROOT, arg('dist') || 'dist');
  const nativeVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'native-version.json'), 'utf8'));
  const manifest = buildOtaBundle({ dist, version: arg('version') || process.env.OTA_VERSION, nativeVersion });
  console.log(`OTA bundle ${manifest.version}: ${manifest.files} files, ${(manifest.size / 1024).toFixed(0)} KiB, sha256 ${manifest.checksum.slice(0, 12)}…`);
}

module.exports = { buildOtaBundle, defaultVersion };
