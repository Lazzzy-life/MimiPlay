// Cache the three NuGet packages needed for an offline, self-contained Windows build.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const out = path.resolve(import.meta.dirname, 'nuget-local');
fs.mkdirSync(out, { recursive: true });
const packages = [
  ['microsoft.web.webview2', '1.0.4370.26'],
  ['microsoft.netcore.app.runtime.win-x64', '8.0.11'],
  ['microsoft.windowsdesktop.app.runtime.win-x64', '8.0.11'],
  ['microsoft.aspnetcore.app.runtime.win-x64', '8.0.11'],
  ['microsoft.net.illink.tasks', '8.0.11'],
];
for (const [name, version] of packages) {
  const file = path.join(out, `${name}.${version}.nupkg`);
  if (fs.existsSync(file) && fs.statSync(file).size > 1024 * 1024) {
    console.log('skip', path.basename(file));
    continue;
  }
  const url = `https://api.nuget.org/v3-flatcontainer/${name}/${version}/${name}.${version}.nupkg`;
  console.log('get ', path.basename(file));
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`${name} ${version}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file));
  console.log('done', path.basename(file), (fs.statSync(file).size / 1048576).toFixed(1) + 'MB');
}
