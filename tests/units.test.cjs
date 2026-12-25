const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const U = require('../www/js/utils.js');
const Sub = require('../www/js/subtitles.js');
const Id3 = require('../www/js/id3.js');

test('utils: basename matching handles language suffixes and CV markers', () => {
  assert.equal(U.normalizeBaseName('雨后的耳语.zh.vtt'), '雨后的耳语');
  assert.equal(U.normalizeBaseName('雨后的耳语.mp3'), '雨后的耳语');
  assert.equal(U.normalizeBaseName('雨后的耳语.chs.lrc'), '雨后的耳语');
  assert.equal(U.normalizeBaseName('Night Rain [CV：夜澜].mp3'), 'night rain');
  assert.equal(U.normalizeBaseName('Track_Name_EN.vtt'), 'track_name');
  assert.deepEqual(U.stripCvFromFilename('雨夜 [CV：夜澜].mp3'), { title: '雨夜', voiceActor: '夜澜' });
  assert.equal(U.inferLangLabel('雨后的耳语.zh.vtt'), '中文');
  assert.equal(U.inferLangLabel('雨后的耳语.ja.lrc'), '日本語');
  assert.equal(U.inferLangLabel('track.CHT.vtt'), '中文（繁）');
  assert.equal(U.inferLangLabel('track.en.vtt'), 'English');
  assert.equal(U.inferLangLabel('track.vtt'), '');
});

test('utils: tags, time formatting and text decoding', () => {
  assert.deepEqual(U.splitTags(' 助眠, 耳语、疗愈；#轻语 '), ['助眠', '耳语', '疗愈', '轻语']);
  assert.equal(U.dedupeTags(['ASMR', 'asmr', ' 助眠 ', '助眠']).join(','), 'ASMR,助眠');
  assert.equal(U.formatTime(0), '0:00');
  assert.equal(U.formatTime(65.9), '1:05');
  assert.equal(U.formatTime(3661), '1:01:01');
  assert.equal(U.formatTotalDuration(0), '0 分钟');
  assert.equal(U.formatTotalDuration(240), '4 分钟');
  assert.equal(U.formatTotalDuration(3900), '1 小时 5 分钟');
  assert.equal(U.humanSize(2 * 1048576), '2.0 MB');
  assert.equal(U.decodeTextBuffer(Buffer.from('你好', 'utf8'), 'a.vtt'), '你好');
  assert.equal(U.decodeTextBuffer(Buffer.from([0xff, 0xfe, 0x60, 0x4f, 0x7d, 0x59]), 'a.vtt'), '你好');
  // GBK/GB18030 fallback for legacy LRC files
  const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]);
  assert.equal(U.decodeTextBuffer(gbk, 'legacy.lrc'), '你好');
});

test('subtitles: LRC parses, merges bilingual lines, strips enhanced timing and applies offset', () => {
  const text = [
    '[ti:测试]',
    '[ar:夜澜]',
    '[offset:500]',
    '[00:00.00]第一句',
    '[00:04.20][00:08.40]重复时间戳',
    '',
    '[00:04.20]第二语言',
    '[00:02.00]<00:01.00>第二句 <00:03.00>结束',
    '[00:06.50]',
  ].join('\n');
  const cues = Sub.parseLRC(text);
  assert.equal(cues.length, 4);
  assert.equal(cues[0].start, 0.5);
  assert.equal(cues[0].end, 2.5);
  assert.equal(cues[0].text, '第一句');
  assert.equal(cues[1].start, 2.5);
  assert.equal(cues[1].text, '第二句 结束');
  assert.equal(cues[2].start, 4.7);
  assert.equal(cues[2].text, '重复时间戳\n第二语言');
  assert.equal(cues[2].end, 8.9);
  assert.equal(cues[3].start, 8.9);
  assert.equal(cues[3].text, '重复时间戳');
  assert.equal(cues[3].end, Infinity);
});

test('subtitles: VTT handles header, notes, styles, cue ids, voice tags, settings and entities', () => {
  const vtt = `WEBVTT - demo

NOTE this is ignored
line two

STYLE
::cue { color: red }

1
00:00:01.000 --> 00:00:04.500 align:start position:10%
<v 讲述者>你好 &amp; 欢迎</v>

00:05.000 --> 00:09.250
<i>第二句</i>
<00:00:05.500>带词时间
`;
  const cues = Sub.parseVTT(vtt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 4.5);
  assert.equal(cues[0].text, '讲述者：你好 & 欢迎');
  assert.equal(cues[1].start, 5);
  assert.equal(cues[1].text, '第二句\n带词时间');
  assert.equal(cues[1].end, 9.25);
});

test('subtitles: auto detection, active cue lookup and uncovered gaps', () => {
  assert.equal(Sub.detectFormat('x.vtt', ''), 'vtt');
  assert.equal(Sub.detectFormat('x.lrc', ''), 'lrc');
  assert.equal(Sub.detectFormat('x.txt', 'WEBVTT\n'), 'vtt');
  const cues = [{ start: 0, end: 2, text: 'a' }, { start: 2, end: 4, text: 'b' }, { start: 5, end: 7, text: 'c' }];
  assert.equal(Sub.findCueIndex(cues, -1), -1);
  assert.equal(Sub.findCueIndex(cues, 0), 0);
  assert.equal(Sub.findCueIndex(cues, 1.999), 0);
  assert.equal(Sub.findCueIndex(cues, 2), 1);
  assert.equal(Sub.findCueIndex(cues, 4.5), -1);
  assert.equal(Sub.findCueIndex(cues, 6), 2);
  assert.equal(Sub.findCueIndex(cues, 99), -1);
  assert.equal(Sub.findUpcomingIndex(cues, 4.5), 2);
  assert.equal(Sub.findUpcomingIndex([], 0), -1);
  const parsed = Sub.parse('WEBVTT\n\n00:00.000 --> 00:01.000\nhello', 'vtt');
  assert.equal(parsed.format, 'vtt');
  assert.equal(parsed.cues[0].text, 'hello');
  assert.deepEqual(Sub.parse('not a subtitle').cues, []);
});

function syncsafe(n) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}
function frame(id, payload, major) {
  const header = Buffer.alloc(10);
  header.write(id, 0, 'ascii');
  const size = Buffer.alloc(4);
  if (major === 4) syncsafe(payload.length).copy(size);
  else size.writeUInt32BE(payload.length, 0);
  size.copy(header, 4);
  return Buffer.concat([header, payload]);
}
function textFrame(id, text, major = 3) {
  return frame(id, Buffer.concat([Buffer.from([3]), Buffer.from(text, 'utf8')]), major);
}
function txxx(key, value, major = 3) {
  return frame('TXXX', Buffer.concat([Buffer.from([3]), Buffer.from(key, 'utf8'), Buffer.from([0]), Buffer.from(value, 'utf8')]), major);
}
function buildId3(major) {
  const frames = [
    textFrame('TIT2', '夜雨呢喃', major),
    textFrame('TPE1', '夜澜', major),
    textFrame('TALB', '夜间测试', major),
    textFrame('TCON', '助眠;治愈', major),
    txxx('CV', '夜澜', major),
    txxx('TAGS', '耳语,轻语', major),
    frame('USLT', Buffer.concat([Buffer.from([3]), Buffer.from('eng'), Buffer.from([0]), Buffer.from('[00:00.00]你好\n[00:05.00]晚安', 'utf8')]), major),
    frame('APIC', Buffer.concat([Buffer.from([0]), Buffer.from('image/png', 'ascii'), Buffer.from([0, 3, 0]), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(80, 1)]), major),
  ];
  const body = Buffer.concat(frames);
  const header = Buffer.concat([Buffer.from('ID3'), Buffer.from([major, 0, 0]), syncsafe(body.length)]);
  return Buffer.concat([header, body]);
}

test('ID3: v2.3 and v2.4 tags, TXXX, lyrics and cover', async () => {
  for (const major of [3, 4]) {
    const blob = new Blob([buildId3(major)]);
    const id3 = await Id3.parseId3(blob);
    assert.equal(id3.title, '夜雨呢喃', `v2.${major} title`);
    assert.equal(id3.artist, '夜澜');
    assert.equal(id3.album, '夜间测试');
    assert.equal(id3.cvTag, '夜澜');
    assert.deepEqual(id3.tags, ['助眠', '治愈', '耳语', '轻语']);
    assert.equal(id3.lyrics, '[00:00.00]你好\n[00:05.00]晚安');
    assert.equal(id3.coverMime, 'image/png');
    assert.equal(id3.coverBlob.size, 88);
    assert.equal(id3.hasId3v2, true);
  }
});

test('ID3: ID3v1 fallback for old files', async () => {
  const b = Buffer.alloc(128 + 300, 0);
  b.write('TAG', 300, 'ascii');
  b.write('Old Title', 303, 'ascii');
  b.write('Old Artist', 333, 'ascii');
  b.write('Old Album', 363, 'ascii');
  b.write('1999', 393, 'ascii');
  const id3 = await Id3.parseId3(new Blob([b]));
  assert.equal(id3.title, 'Old Title');
  assert.equal(id3.artist, 'Old Artist');
  assert.equal(id3.album, 'Old Album');
  assert.equal(id3.year, '1999');
  assert.equal(id3.hasId3v1, true);
});

test('ID3: demo MP3 metadata is readable', async () => {
  const file = path.join(__dirname, '..', 'samples', 'audio', '星夜的呢喃.mp3');
  const id3 = await Id3.parseId3(new Blob([fs.readFileSync(file)]));
  assert.equal(id3.title, '星夜的呢喃');
  assert.equal(id3.artist, '夜澜');
  assert.deepEqual(id3.tags, ['助眠', '治愈', '轻语']);
  assert.ok(id3.coverBlob && id3.coverBlob.size > 1000);
});
