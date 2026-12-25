// Build a signed, dependency-free APK using only the Android SDK build-tools + JDK.
// It does not need Gradle, AndroidX or any network access after the SDK is installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version || '1.0.0';

const toolJdk = path.join(root, 'tools', 'jdk', 'jdk17');
const toolSdk = path.join(root, 'tools', 'android-sdk');
const jdkHome = fs.existsSync(toolJdk) ? toolJdk : (process.env.JAVA_HOME || '');
const sdkRoot = fs.existsSync(toolSdk) ? toolSdk : (process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || '');
if (!jdkHome || !fs.existsSync(path.join(jdkHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'))) {
  throw new Error('找不到 JDK 17。请设置 JAVA_HOME，或把 JDK 解压到 tools/jdk/jdk17。');
}
const buildTools = path.join(sdkRoot, 'build-tools', '35.0.0');
const androidJar = path.join(sdkRoot, 'platforms', 'android-35', 'android.jar');
if (!fs.existsSync(androidJar) || !fs.existsSync(path.join(buildTools, 'aapt2' + (process.platform === 'win32' ? '.exe' : '')))) {
  throw new Error('找不到 Android SDK（platforms/android-35 与 build-tools/35.0.0）。请设置 ANDROID_SDK_ROOT。');
}

const env = {
  ...process.env,
  JAVA_HOME: jdkHome,
  ANDROID_SDK_ROOT: sdkRoot,
  PATH: `${path.join(jdkHome, 'bin')}${path.delimiter}${path.join(buildTools)}${path.delimiter}${process.env.PATH || ''}`,
};
const exe = (name) => path.join(buildTools, name + (process.platform === 'win32' ? '.exe' : ''));
const bat = (name) => path.join(buildTools, name + (process.platform === 'win32' ? '.bat' : ''));
const java = path.join(jdkHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java');
const javac = path.join(jdkHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac');
const keytool = path.join(jdkHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');

function run(label, cmd, args, options = {}) {
  console.log(`\n[${label}] ${path.basename(cmd)} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: root,
    env,
    stdio: 'inherit',
    shell: !!options.shell,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${label} failed with exit code ${res.status}`);
}

const androidRoot = path.join(root, 'android');
const srcAppMain = path.join(androidRoot, 'app', 'src', 'main');

// aapt2 on Windows does not accept non-ASCII paths, and the project may live under
// "文档". Always stage the inputs into an ASCII temporary directory, then copy the
// finished APK back. The signing keystore is preserved in android/keystore/.
// On Windows some locked-down TEMP directories confuse javac/aapt2; C:\Users\Public is
// ASCII, local and normally writable by every user. Override with MIMI_ANDROID_STAGE.
const stageBase = process.env.MIMI_ANDROID_STAGE
  || (process.platform === 'win32' ? 'C:\\Users\\Public' : os.tmpdir());
const stage = path.join(stageBase, 'mimiplay-android-build');
if (/[^\x00-\x7f]/.test(stage)) throw new Error('构建暂存目录路径包含非 ASCII 字符，请把 MIMI_ANDROID_STAGE 设为纯英文路径后重试。');
fs.rmSync(stage, { recursive: true, force: true });
const buildDir = path.join(stage, 'build');
fs.mkdirSync(path.join(buildDir, 'gen'), { recursive: true });
fs.mkdirSync(path.join(buildDir, 'assets'), { recursive: true });
fs.mkdirSync(path.join(stage, 'app'), { recursive: true });
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
// javac/d8/apksigner write into the workspace: some locked-down Windows profiles block
// Java child processes from writing to TEMP/Public even though Node itself can.
const classesDir = path.join(androidRoot, 'build', 'classes');
const dexDir = path.join(androidRoot, 'build', 'dex');
fs.rmSync(path.join(androidRoot, 'build'), { recursive: true, force: true });
fs.mkdirSync(classesDir, { recursive: true });
fs.mkdirSync(dexDir, { recursive: true });

// 1. Stage manifests, resources, Java sources and web assets.
fs.cpSync(path.join(srcAppMain, 'res'), path.join(stage, 'app', 'res'), { recursive: true });
fs.cpSync(path.join(srcAppMain, 'java'), path.join(stage, 'app', 'java'), { recursive: true });
fs.copyFileSync(path.join(srcAppMain, 'AndroidManifest.xml'), path.join(stage, 'app', 'AndroidManifest.xml'));
fs.cpSync(path.join(root, 'www'), path.join(buildDir, 'assets', 'www'), { recursive: true });
const stageJar = path.join(stage, 'android.jar');
fs.copyFileSync(androidJar, stageJar);
// Running aapt2 from its original non-ASCII SDK path can fail on some Windows setups;
// copy the self-contained binary into the ASCII staging directory.
const stageAapt2 = path.join(stage, 'aapt2.exe');
fs.copyFileSync(exe('aapt2'), stageAapt2);

// 2. Resources
const resZip = path.join(buildDir, 'res.zip');
run('aapt2 compile', stageAapt2, ['compile', '--dir', path.join(stage, 'app', 'res'), '-o', resZip]);
const unsignedApk = path.join(buildDir, 'unsigned.apk');
run('aapt2 link', stageAapt2, [
  'link', '-o', unsignedApk,
  '-I', stageJar,
  '--manifest', path.join(stage, 'app', 'AndroidManifest.xml'),
  '--java', path.join(buildDir, 'gen'),
  '--auto-add-overlay',
  '--min-sdk-version', '24',
  '--target-sdk-version', '34',
  '--version-code', '2',
  '--version-name', version,
  '-A', path.join(buildDir, 'assets'),
  resZip,
]);

// 3. Java
const javaSources = [];
(function collect(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full);
    else if (entry.name.endsWith('.java')) javaSources.push(full);
  }
})(path.join(buildDir, 'gen'));
const srcJavaRoot = path.join(stage, 'app', 'java', 'com', 'mimiplay', 'asmr');
for (const name of ['MainActivity.java', 'AssetServer.java', 'PlaybackService.java', 'MediaActionReceiver.java']) {
  javaSources.push(path.join(srcJavaRoot, name));
}
run('javac', javac, [
  '-encoding', 'UTF-8',
  '-source', '8', '-target', '8', '-Xlint:-options',
  '-classpath', stageJar,
  '-d', classesDir,
  ...javaSources,
]);

// 4. Dex
const classFiles = [];
(function collect(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full);
    else if (entry.name.endsWith('.class')) classFiles.push(full);
  }
})(classesDir);
run('d8', bat('d8'), [
  '--lib', stageJar,
  '--min-api', '24',
  '--output', dexDir,
  ...classFiles,
], { shell: process.platform === 'win32' });
const dexPath = path.join(dexDir, 'classes.dex');
if (!fs.existsSync(dexPath)) throw new Error('d8 没有生成 classes.dex');

// 5. Add classes.dex to the resource APK without rewriting existing entries.
function crc32(buffer) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buffer) >>> 0;
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function addFileToZip(zipBuffer, filename, data) {
  let eocd = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65557); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP EOCD not found');
  const entries = zipBuffer.readUInt16LE(eocd + 10);
  const cdSize = zipBuffer.readUInt32LE(eocd + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error('ZIP64 is not supported');
  const oldCd = zipBuffer.subarray(cdOffset, cdOffset + cdSize);
  const name = Buffer.from(filename, 'utf8');
  const compressed = zlib.deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
  const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(dosTime, 10);
  local.writeUInt16LE(dosDate, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  name.copy(local, 30);

  const localOffset = cdOffset;
  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE(dosTime, 12);
  central.writeUInt16LE(dosDate, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(0, 38);
  central.writeUInt32LE(localOffset, 42);
  name.copy(central, 46);

  const newCdOffset = cdOffset + local.length + compressed.length;
  const newCdSize = oldCd.length + central.length;
  const newEocd = Buffer.alloc(22);
  newEocd.writeUInt32LE(0x06054b50, 0);
  newEocd.writeUInt16LE(0, 4);
  newEocd.writeUInt16LE(0, 6);
  newEocd.writeUInt16LE(entries + 1, 8);
  newEocd.writeUInt16LE(entries + 1, 10);
  newEocd.writeUInt32LE(newCdSize, 12);
  newEocd.writeUInt32LE(newCdOffset, 16);
  newEocd.writeUInt16LE(0, 20);
  return Buffer.concat([zipBuffer.subarray(0, cdOffset), local, compressed, oldCd, central, newEocd]);
}
const withDex = addFileToZip(fs.readFileSync(unsignedApk), 'classes.dex', fs.readFileSync(dexPath));
const withDexPath = path.join(buildDir, 'with-dex.apk');
fs.writeFileSync(withDexPath, withDex);

// 6. Align + sign
const alignedApk = path.join(androidRoot, 'build', 'aligned.apk');
run('zipalign', exe('zipalign'), ['-f', '4', withDexPath, alignedApk]);

const keystoreDir = path.join(androidRoot, 'keystore');
fs.mkdirSync(keystoreDir, { recursive: true });
const keystore = path.join(keystoreDir, 'mimi-release.jks');
const storePass = process.env.MIMI_KEYSTORE_PASSWORD || 'mimiplay-local';
const keyAlias = process.env.MIMI_KEY_ALIAS || 'mimi';
if (!fs.existsSync(keystore)) {
  run('keytool', keytool, [
    '-genkeypair', '-v',
    '-keystore', keystore,
    '-alias', keyAlias,
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
    '-storepass', storePass, '-keypass', storePass,
    '-dname', 'CN=MimiPlay, OU=Personal, O=Mimi, L=Local, S=Local, C=CN',
  ]);
}
const finalApk = path.join(root, 'dist', `MimiPlay-${version}.apk`);
fs.rmSync(finalApk, { force: true });
run('apksigner sign', bat('apksigner'), [
  'sign',
  '--ks', keystore,
  '--ks-key-alias', keyAlias,
  '--ks-pass', `pass:${storePass}`,
  '--key-pass', `pass:${storePass}`,
  '--v4-signing-enabled', 'false',
  '--out', finalApk,
  alignedApk,
], { shell: process.platform === 'win32' });
run('apksigner verify', bat('apksigner'), ['verify', '--verbose', '--print-certs', finalApk], { shell: process.platform === 'win32' });

console.log(`\nAPK ready: ${finalApk}`);
console.log(`size: ${(fs.statSync(finalApk).size / 1048576).toFixed(2)} MB`);
