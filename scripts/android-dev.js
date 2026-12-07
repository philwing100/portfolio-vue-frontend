#!/usr/bin/env node
// Phone dev loop with live reload (T-023): `npm run android:dev`.
// Runs `cap run android --live-reload --host <this PC's LAN IP> --port 8080`, so the app on the phone
// loads the dev server (npm run serve, already listening on 0.0.0.0:8080) and reloads on save.
// The app then calls the backend on http://<LAN IP>:3000 (src/apiBase.js); start it with `npm run dev`
// in portfolio-backend. Phone and PC must be on the same network. Pass --host <ip> to pick the address.
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const i = process.argv.indexOf('--host');
const host = i > 0 ? process.argv[i + 1] : Object.values(os.networkInterfaces()).flat()
  .find((a) => a && a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address;
if (!host) {
  console.error('No private LAN IPv4 address found; pass --host <ip>.');
  process.exit(1);
}
console.log(`Live reload from http://${host}:8080 (backend http://${host}:3000)`);
const cli = path.join(__dirname, '..', 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
const node = process.env.CAP_NODE || process.execPath;
const r = spawnSync(node, [cli, 'run', 'android', '--live-reload', '--host', host, '--port', '8080'], { stdio: 'inherit' });
process.exit(r.status || 0);
