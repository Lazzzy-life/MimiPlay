// Fetch only the Android SDK pieces needed for a dependency-free manual APK build.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = path.resolve(import.meta.dirname, 'downloads');
fs.mkdirSync(root, { recursive: true });
const base = 'https://dl.google.com/android/repository/';
const files = [
  ['platform-35-ext15_r01.zip', base + 'platform-35-ext15_r01.zip'],
  ['build-tools_r35_windows.zip', base + 'build-tools_r35_windows.zip'],
  ['platform-tools_r37.0.4-win.zip', base + 'platform-tools_r37.0.4-win.zip'],
];
for (const [name, url] of files) {
  const target = path.join(root, name);
  if (fs.existsSync(target) && fs.statSync(target).size > 1024 * 1024) {
    console.log('skip', name);
    continue;
  }
  console.log('get', name);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`${name} ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(target));
  console.log('done', name, (fs.statSync(target).size / 1048576).toFixed(0) + 'MB');
}
