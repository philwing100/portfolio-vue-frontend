#!/usr/bin/env node
// `cap sync android` without the OTA folder (T-023).
// `npm run build` writes dist/ota/ (the update zip + manifest Vercel serves). The APK's built-in web bundle
// does not need a copy of itself, so dist/ota is moved aside while Capacitor copies dist/ into android/
// (which also keeps it out of the updater's ota-builtin-hashes.json), then put back.
// Needs Node >= 24 for the Capacitor CLI, or CAP_NODE=<path to node.exe>.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

function capNode() {
  if (Number(process.versions.node.split('.')[0]) >= 24) return process.execPath;
  if (process.env.CAP_NODE && fs.existsSync(process.env.CAP_NODE)) return process.env.CAP_NODE;
  return null;
}

function syncAndroid({ root = ROOT, node = capNode(), stdio = 'inherit' } = {}) {
  if (!node) throw new Error(`Capacitor CLI needs Node >= 24 (this is ${process.versions.node}); set CAP_NODE`);
  const ota = path.join(root, 'dist', 'ota');
  const hold = path.join(root, 'node_modules', '.cache', 'ota-hold');
  fs.rmSync(hold, { recursive: true, force: true });
  const moved = fs.existsSync(ota);
  if (moved) {
    fs.mkdirSync(path.dirname(hold), { recursive: true });
    fs.renameSync(ota, hold);
  }
  try {
    const cli = path.join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
    return spawnSync(node, [cli, 'sync', 'android'], { cwd: root, stdio }).status;
  } finally {
    if (moved) fs.renameSync(hold, ota);
  }
}

module.exports = { capNode, syncAndroid };

if (require.main === module) {
  try {
    process.exit(syncAndroid() ?? 1);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
