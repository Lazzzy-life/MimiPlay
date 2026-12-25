import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const root = path.resolve(import.meta.dirname, '..');
const exe = path.join(root, 'dist', 'windows', 'MimiPlay', 'MimiPlay.exe');
const dataDir = path.join(path.dirname(exe), 'MimiPlayData');
const env = {
  ...process.env,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333 --mute-audio --autoplay-policy=no-user-gesture-required',
};
if (process.argv.includes('--reset')) fs.rmSync(dataDir, { recursive: true, force: true });
console.log('launching', exe, 'data', dataDir);
const child = spawn(exe, [], { cwd: path.dirname(exe), env, stdio: 'ignore' });
let exited = false;
child.on('exit', (code) => { exited = true; console.log('app exit', code); });
let cdp = null;
for (let i = 0; i < 10; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  if (exited) break;
  try {
    const res = await fetch('http://127.0.0.1:9333/json/list', { signal: AbortSignal.timeout(1200) });
    cdp = await res.json();
    console.log('CDP OK', cdp.map((x) => ({ title: x.title, url: x.url })));
    break;
  } catch (err) {
    // keep waiting
  }
}
console.log('startup log:');
try {
  console.log(fs.readFileSync(path.join(dataDir, 'startup.log'), 'utf8'));
} catch (err) {
  console.log('(no startup log)', err.message);
}
console.log('process still running:', !exited);
if (!exited) {
  spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
}
