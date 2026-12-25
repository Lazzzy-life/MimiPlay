// Build the Windows portable app with the .NET 8 SDK and WebView2.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';
const isWin = process.platform === 'win32';

const toolDotnet = path.join(root, 'tools', 'dotnet', isWin ? 'dotnet.exe' : 'dotnet');
const dotnet = fs.existsSync(toolDotnet) ? toolDotnet : 'dotnet';
const env = {
  ...process.env,
  DOTNET_ROOT: fs.existsSync(path.join(root, 'tools', 'dotnet')) ? path.join(root, 'tools', 'dotnet') : process.env.DOTNET_ROOT,
  DOTNET_CLI_HOME: path.join(root, 'tools', 'dotnet-home'),
  NUGET_PACKAGES: path.join(root, 'tools', 'nuget'),
  APPDATA: path.join(root, 'tools', 'appdata', 'Roaming'),
  LOCALAPPDATA: path.join(root, 'tools', 'appdata', 'Local'),
  TEMP: path.join(root, 'tools', 'tmpbuild'),
  TMP: path.join(root, 'tools', 'tmpbuild'),
  DOTNET_CLI_TELEMETRY_OPTOUT: '1',
  DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
  DOTNET_NOLOGO: '1',
};
fs.mkdirSync(env.APPDATA, { recursive: true });
fs.mkdirSync(env.LOCALAPPDATA, { recursive: true });
fs.mkdirSync(env.TEMP, { recursive: true });

function run(label, cmd, args, options = {}) {
  console.log(`\n[${label}] ${path.basename(cmd)} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { cwd: root, env, stdio: 'inherit', shell: !!options.shell });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${label} failed with exit code ${res.status}`);
}

const outDir = path.join(root, 'dist', 'windows', 'MimiPlay');
fs.rmSync(path.join(root, 'dist', 'windows'), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const publishArgs = [
  'publish', path.join('windows', 'MimiPlay.csproj'),
  '-c', 'Release',
  '-r', 'win-x64',
  '--self-contained', 'true',
  `-p:RestoreConfigFile=${path.join(root, 'windows', 'NuGet.Config')}`,
  '-o', outDir,
];
const localFeed = path.join(root, 'tools', 'nuget-local');
if (fs.existsSync(localFeed)) publishArgs.push(`-p:RestoreSources=${localFeed}`);
run('dotnet publish', dotnet, publishArgs);
if (!fs.existsSync(path.join(outDir, 'MimiPlay.exe'))) throw new Error('MimiPlay.exe was not published');
if (!fs.existsSync(path.join(outDir, 'www', 'index.html'))) throw new Error('www assets were not published');
fs.copyFileSync(path.join(root, 'windows', '使用说明.txt'), path.join(outDir, '使用说明.txt'));

const zipPath = path.join(root, 'dist', `MimiPlay-${version}-Windows-x64.zip`);
fs.rmSync(zipPath, { force: true });
if (isWin) {
  run('zip', 'powershell.exe', [
    '-NoProfile', '-Command',
    `Compress-Archive -Path '${outDir.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -CompressionLevel Optimal`,
  ]);
} else {
  run('zip', 'zip', ['-r', '-9', zipPath, 'MimiPlay'], { shell: false });
}
const size = fs.statSync(path.join(outDir, 'MimiPlay.exe')).size;
console.log(`\nWindows app ready: ${outDir}`);
console.log(`MimiPlay.exe: ${(size / 1048576).toFixed(1)} MB`);
console.log(`ZIP: ${zipPath} (${(fs.statSync(zipPath).size / 1048576).toFixed(1)} MB)`);
