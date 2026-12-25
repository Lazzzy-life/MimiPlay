// Downloads the build toolchains used to produce the Windows and Android packages.
// Everything is kept inside the project's tools/ folder (never installed globally).
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = path.resolve(import.meta.dirname, 'downloads');
fs.mkdirSync(root, { recursive: true });

const files = [
  ['dotnet-sdk-8.0.404-win-x64.zip', 'https://builds.dotnet.microsoft.com/dotnet/Sdk/8.0.404/dotnet-sdk-8.0.404-win-x64.zip'],
  ['jdk17.zip', 'https://aka.ms/download-jdk/microsoft-jdk-17-windows-x64.zip'],
  ['gradle-8.9-bin.zip', 'https://services.gradle.org/distributions/gradle-8.9-bin.zip'],
  ['commandlinetools-win.zip', 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip'],
];

async function download(name, url) {
  const target = path.join(root, name);
  if (fs.existsSync(target) && fs.statSync(target).size > 1024 * 1024) {
    console.log(`[skip] ${name} already present`);
    return;
  }
  console.log(`[get ] ${name}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`${name}: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') || 0);
  let done = 0;
  let last = 0;
  const body = Readable.fromWeb(res.body);
  body.on('data', (chunk) => {
    done += chunk.length;
    const pct = total ? Math.floor((done / total) * 100) : 0;
    if (pct >= last + 20 || (total && done === total)) {
      console.log(`       ${name}: ${pct}% (${(done / 1048576).toFixed(0)}MB / ${(total / 1048576).toFixed(0)}MB)`);
      last = Math.floor(pct / 20) * 20;
    }
  });
  await pipeline(body, fs.createWriteStream(target + '.part'));
  fs.renameSync(target + '.part', target);
  console.log(`[done] ${name}: ${(fs.statSync(target).size / 1048576).toFixed(0)}MB`);
}

const results = await Promise.allSettled(files.map(([name, url]) => download(name, url)));
for (const r of results) {
  if (r.status === 'rejected') console.error('[fail]', r.reason?.message || r.reason);
}
if (results.some((r) => r.status === 'rejected')) process.exitCode = 1;
