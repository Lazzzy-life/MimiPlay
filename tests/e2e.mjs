// End-to-end verification and screenshot capture for MimiPlay (web build).
// Usage: node tests/e2e.mjs
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const screenshots = path.join(root, 'docs', 'screenshots');
fs.mkdirSync(screenshots, { recursive: true });
const edgeCandidates = [
  process.env.MIMI_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);
const executablePath = edgeCandidates.find((p) => fs.existsSync(p));
if (!executablePath) throw new Error('找不到 Edge/Chrome，可通过 MIMI_BROWSER 指定浏览器路径');

const port = 4188;
const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve.mjs'), '--port', String(port)], {
  cwd: root, stdio: 'ignore',
});
const base = `http://127.0.0.1:${port}/`;
for (let i = 0; i < 40; i++) {
  try {
    const r = await fetch(base, { signal: AbortSignal.timeout(1000) });
    if (r.ok) break;
  } catch (_) { /* wait */ }
  await new Promise((r) => setTimeout(r, 150));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => console.log(...args);
const errors = [];

const browser = await chromium.launch({
  executablePath, headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, deviceScaleFactor: 1, locale: 'zh-CN' });
const page = await context.newPage();
page.on('pageerror', (err) => { errors.push(err.message); console.log('[pageerror]', err.message); });
page.on('console', (msg) => {
  if (msg.type() === 'error') { errors.push(msg.text()); console.log('[console error]', msg.text()); }
});
await page.addInitScript(() => {
  const Orig = window.AudioContext || window.webkitAudioContext;
  if (!Orig) return;
  window.__audioContexts = [];
  window.AudioContext = class extends Orig {
    constructor(...args) { super(...args); window.__audioContexts.push(this); }
  };
});

const audioDir = path.join(root, 'samples', 'audio');
const subDir = path.join(root, 'samples', 'subtitles');
const audioFiles = fs.readdirSync(audioDir).filter((f) => f.endsWith('.mp3')).map((f) => path.join(audioDir, f));
const subFiles = fs.readdirSync(subDir).filter((f) => /\.(vtt|lrc)$/i.test(f)).map((f) => path.join(subDir, f));
const card = (title) => page.locator('.track-card').filter({ has: page.locator('.card-title', { hasText: title }) }).first();
const clearToasts = () => page.evaluate(() => document.getElementById('toasts').replaceChildren());
const screenshot = async (name) => {
  await clearToasts();
  await page.screenshot({ path: path.join(screenshots, name), type: 'jpeg', quality: 86 });
  log('screenshot', name);
};
const stageCueText = async () => (await page.locator('#lyricsCurrent').textContent()) || '';
const setAudioTime = async (t) => {
  await page.locator('#audioEl').evaluate((el, value) => { el.currentTime = value; }, t);
  await wait(350);
};

try {
  // 1. Start / onboarding
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForSelector('#emptyState:not([hidden])');
  assert.equal(await page.title(), 'MimiPlay · ASMR 助眠音频播放器');
  assert.equal(await page.locator('#stage').isHidden(), true);
  await wait(500);
  await screenshot('01-onboarding.jpg');

  // 2. Import sample audio + subtitles
  await page.locator('#audioInput').setInputFiles(audioFiles);
  await page.waitForFunction(() => document.querySelectorAll('.track-card').length === 8, null, { timeout: 30000 });
  await page.locator('#subtitleInput').setInputFiles(subFiles);
  await page.waitForFunction(() => document.querySelectorAll('.card-sub-indicator').length === 7, null, { timeout: 20000 });
  log('imported: 8 tracks, 7 subtitles');

  // Metadata from ID3 tags: voices + tags
  assert.equal(await page.locator('.voice-item').count(), 4);
  assert.equal(await page.locator('#countAll').textContent(), '8');
  assert.equal(await page.locator('#countFav').textContent(), '0');
  assert.ok((await page.locator('#tagList .tag-pill').allTextContents()).includes('助眠'));
  assert.ok(await card('星夜的呢喃').isVisible());
  assert.ok(await card('雨后森林').isVisible());

  // 3. Play a track and open the stage
  await card('星夜的呢喃').locator('.card-title').click();
  await page.waitForSelector('#stage:not([hidden])');
  await page.waitForFunction(() => !document.querySelector('#audioEl').paused, null, { timeout: 10000 });
  await wait(900);
  assert.equal(await page.locator('#stageTitle').textContent(), '星夜的呢喃');
  assert.equal(await page.locator('#stageCv').textContent(), '夜澜');
  assert.ok((await page.locator('#stageSubSelect option').allTextContents())[0].includes('LRC'));
  await setAudioTime(6.0);
  assert.equal(await stageCueText(), '把今天的疲惫，轻轻放在枕边吧。');
  await page.locator('#stageProgress').evaluate((el) => { el.value = '600'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); });
  await wait(350);
  await page.locator('#audioEl').evaluate((el) => { el.currentTime = 6.0; });
  await wait(350);
  log('LRC sync + focus stage ok');
  await screenshot('03-player-focus.jpg');

  // 4. Transcript mode and click-to-seek
  await page.locator('#stageModeBtn').click();
  await page.waitForSelector('#stageTranscript:not([hidden])');
  await wait(300);
  const activeRow = page.locator('#stageTranscript .cue-row.is-active');
  assert.equal(await activeRow.getAttribute('data-cue'), '1');
  await page.locator('#stageTranscript .cue-row[data-cue="4"]').click();
  await wait(500);
  assert.ok(Math.abs((await page.locator('#audioEl').evaluate((el) => el.currentTime)) - 22) < 1.5);
  assert.equal(await page.locator('#stageTranscript .cue-row.is-active').getAttribute('data-cue'), '4');
  log('transcript + click-to-seek ok');
  await screenshot('04-player-transcript.jpg');

  // 5. Loop current line
  await page.locator('#stageLoopBtn').click();
  assert.equal(await page.locator('#stageLoopBtn').getAttribute('aria-pressed'), 'true');
  await setAudioTime(27.2);
  await wait(1500);
  const loopedTime = await page.locator('#audioEl').evaluate((el) => el.currentTime);
  assert.ok(loopedTime >= 21.5 && loopedTime < 27.4, `loop should wrap into cue 4, got ${loopedTime}`);
  await page.locator('#stageLoopBtn').click();
  log('single-line loop ok');

  // 6. ASMR sheet: ear balance, sleep timer UI, dim
  await page.locator('#stageAsmrBtn').click();
  await page.waitForSelector('#asmrDialog[open]');
  await page.locator('#earBalanceRange').evaluate((el) => { el.value = '50'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await wait(500);
  assert.ok((await page.locator('#earBalanceLabel').textContent()).includes('偏右耳 50%'));
  assert.equal(await page.locator('#earBalanceResetBtn').isVisible(), true);
  assert.ok((await page.evaluate(() => window.__audioContexts?.[0]?.state)) === 'running');
  assert.equal(await page.locator('#audioEl').evaluate((el) => el.paused), false);
  await page.locator('[data-sleep-minutes="15"]').click();
  assert.ok((await page.locator('#sleepStatus').textContent()).includes('自动暂停'));
  assert.equal(await page.locator('#stageSleepIndicator').isVisible(), true);
  await page.locator('#sleepClearBtn').click();
  assert.equal(await page.locator('#sleepStatus').textContent(), '未设置定时。');
  await screenshot('05-asmr-dialog.jpg');
  await page.locator('#asmrDialog [data-close]').first().click();
  await wait(200);
  await page.locator('#audioEl').evaluate((el) => el.pause());
  log('ear balance + sleep timer UI ok');

  // 7. Sleep "stop after this track" at real end
  await page.locator('#stageAsmrBtn').click();
  await page.locator('#sleepTrackEndBtn').click();
  assert.ok((await page.locator('#sleepStatus').textContent()).includes('播放结束后暂停'));
  await page.locator('#asmrDialog [data-close]').first().click();
  await page.locator('#audioEl').evaluate((el) => { el.currentTime = el.duration - 0.6; el.play(); });
  await wait(2300);
  assert.equal(await page.locator('#audioEl').evaluate((el) => el.paused), true);
  assert.equal(await page.locator('#stageSleepIndicator').isHidden(), true);
  assert.equal(await page.locator('#stageTitle').textContent(), '星夜的呢喃');
  log('sleep-at-track-end ok');

  // 8. Switch to a VTT track; voice tag and format label
  await page.locator('#stageCloseBtn').click();
  await wait(200);
  await card('雨后的耳语').locator('.card-title').click();
  await page.waitForSelector('#stage:not([hidden])');
  await page.waitForFunction(() => !document.querySelector('#audioEl').paused);
  await wait(600);
  assert.equal(await page.locator('#stageSubSelect option').first().textContent(), '中文 · VTT');
  if (await page.locator('#stageFocus').isHidden()) {
    await page.locator('#stageModeBtn').click();
    await wait(250);
  }
  await setAudioTime(1.0);
  assert.ok((await stageCueText()).startsWith('讲述者：雨停之后'));
  log('VTT + voice tag ok');
  await page.locator('#audioEl').evaluate((el) => el.pause());
  await page.locator('#stageCloseBtn').click();
  await wait(200);

  // 9. Library screenshot with mini player + mobile screenshots
  await screenshot('02-library.jpg');
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(500);
  await screenshot('06-mobile-library.jpg');
  await page.locator('#miniOpenBtn').click();
  await page.waitForSelector('#stage:not([hidden])');
  await wait(500);
  await screenshot('07-mobile-player.jpg');
  await page.locator('#stageCloseBtn').click();
  await page.setViewportSize({ width: 1440, height: 920 });
  await wait(500);

  // 10. Search / voices / tags / favorites / view / sort
  await page.locator('#searchInput').fill('雨');
  await wait(400);
  assert.equal(await page.locator('.track-card').count(), 2);
  assert.equal(await page.locator('#filterTitle').textContent(), '搜索结果');
  await page.locator('#searchClear').click();
  await wait(350);
  assert.equal(await page.locator('.track-card').count(), 8);
  await page.locator('.voice-item', { hasText: '夜澜' }).click();
  await wait(350);
  assert.equal(await page.locator('.track-card').count(), 2);
  assert.ok((await page.locator('#filterTitle').textContent()).includes('夜澜'));
  await page.locator('[data-nav="all"]').click();
  await wait(300);
  await page.locator('#tagList .tag-pill', { hasText: '助眠' }).click();
  await wait(350);
  assert.equal(await page.locator('.track-card').count(), 3);
  await page.locator('#clearTagsBtn').click();
  await wait(300);
  assert.equal(await page.locator('.track-card').count(), 8);
  await card('星夜的呢喃').locator('.card-fav').click({ force: true });
  await page.locator('[data-nav="fav"]').click();
  await wait(350);
  assert.equal(await page.locator('.track-card').count(), 1);
  assert.equal(await page.locator('#countFav').textContent(), '1');
  await page.locator('[data-nav="all"]').click();
  await wait(250);
  await page.locator('#viewListBtn').click();
  assert.equal(await page.locator('#trackContainer').evaluate((el) => el.classList.contains('view-list')), true);
  await page.locator('#viewGridBtn').click();
  await page.locator('#sortSelect').selectOption('title');
  await wait(250);
  assert.ok((await page.locator('.track-card .card-title').first().textContent()).length > 0);
  await page.locator('#sortSelect').selectOption('recent');
  log('search/filter/favorite/view/sort ok');

  // 11. Edit track + ASMR tag suggestion
  await card('清晨电台').locator('.card-menu').click();
  await page.locator('#actionEdit').click();
  await page.waitForSelector('#editDialog[open]');
  await page.locator('#editTagSuggestions [data-suggest-tag="耳语"]').click();
  assert.ok((await page.locator('#editTagsInput').inputValue()).includes('耳语'));
  await page.locator('#editForm button[type="submit"]').click();
  await page.waitForSelector('#editDialog', { state: 'hidden' });
  await wait(300);
  assert.ok((await page.locator('#tagList').textContent()).includes('耳语'));
  assert.ok((await card('清晨电台').locator('.card-tags').textContent()).includes('耳语'));
  log('edit + tag suggestion ok');

  // 12. Batch selection + batch edit
  await page.locator('#manageBtn').click();
  assert.equal(await page.locator('#selectionBar').isVisible(), true);
  await card('清晨电台').locator('.card-cover').click();
  await card('雨后森林').locator('.card-cover').click();
  assert.equal(await page.locator('#selectionCount').textContent(), '已选择 2 项');
  await page.locator('#batchEditBtn').click();
  await page.waitForSelector('#batchDialog[open]');
  await page.locator('#batchCvInput').fill('阿澈');
  await page.locator('#batchTagSuggestions [data-suggest-tag="陪伴"]').click();
  await page.locator('#batchForm button[type="submit"]').click();
  await page.waitForSelector('#batchDialog', { state: 'hidden' });
  await wait(350);
  assert.ok((await card('雨后森林').locator('.card-cv').textContent()).includes('阿澈'));
  assert.ok((await card('雨后森林').locator('.card-tags').textContent()).includes('陪伴'));
  log('batch edit ok');

  // 13. Persistence, service worker + offline reload
  await page.evaluate(() => navigator.serviceWorker.ready);
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.waitForFunction(() => document.querySelectorAll('.track-card').length === 8);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('.track-card').length === 8, null, { timeout: 15000 });
  assert.equal(await page.locator('.track-card').count(), 8);
  assert.ok((await page.locator('#tagList').textContent()).includes('耳语'));
  await context.setOffline(false);
  log('persistence + offline service worker ok');

  // 14. Delete one track
  await card('清晨电台').locator('.card-menu').click();
  await page.locator('#actionDelete').click();
  await page.waitForSelector('#confirmDialog[open]');
  await page.locator('#confirmOkBtn').click();
  await page.waitForSelector('#confirmDialog', { state: 'hidden' });
  await wait(500);
  assert.equal(await page.locator('.track-card').count(), 7);
  assert.equal(await page.locator('#countAll').textContent(), '7');
  log('delete track ok');

  assert.deepEqual(errors, [], 'No browser console/page errors were expected');
  log('\nE2E PASSED');
} catch (err) {
  console.error('\nE2E FAILED:', err);
  try { await page.screenshot({ path: path.join(screenshots, 'e2e-failure.jpg'), type: 'jpeg', quality: 80 }); } catch (_) { /* ignore */ }
  process.exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  server.kill();
}
