/* VTT + LRC subtitle parsing. No dependencies; exposes VoiceShelfSubtitles. */
(function (global) {
  'use strict';

  function cleanText(text) {
    return String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  function toMs(part) {
    if (part == null || part === '') return 0;
    return Number(String(part).padEnd(3, '0').slice(0, 3));
  }

  function parseLRCTime(min, sec, frac) {
    return Number(min) * 60 + Number(sec) + toMs(frac) / 1000;
  }

  function parseLRC(input) {
    const text = cleanText(input);
    let offsetMs = 0;
    const lines = text.split('\n');
    const stampRe = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

    // First pass: find an offset tag (normally in the header). Positive moves subtitles later.
    for (const raw of lines) {
      const line = raw.trim();
      const m = /^\[offset\s*:\s*([+-]?\d+)\s*\]$/i.exec(line);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n)) offsetMs = n;
      }
    }

    const buckets = new Map(); // ms -> array of text lines
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (!line.includes('[')) continue;
      stampRe.lastIndex = 0;
      const stamps = [];
      let m;
      let lastEnd = 0;
      while ((m = stampRe.exec(line)) !== null) {
        const start = parseLRCTime(m[1], m[2], m[3]);
        if (Number.isFinite(start)) stamps.push(start);
        lastEnd = stampRe.lastIndex;
      }
      if (!stamps.length) continue;
      let body = line.slice(lastEnd);
      // Enhanced LRC word timing: <mm:ss.xx>, remove it and keep the words.
      body = body.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();
      // Inline metadata tags are occasionally appended; they are not lyric text.
      body = body.replace(/\[(?:ti|ar|al|by|offset|re|ve|length)\s*:[^\]]*\]/gi, '').trim();
      if (!body) continue;
      for (const start of stamps) {
        const ms = Math.round((start + offsetMs / 1000) * 1000);
        const clamped = Math.max(0, ms);
        let list = buckets.get(clamped);
        if (!list) {
          list = [];
          buckets.set(clamped, list);
        }
        if (!list.includes(body)) list.push(body);
      }
    }

    const times = [...buckets.keys()].sort((a, b) => a - b);
    const cues = [];
    for (let i = 0; i < times.length; i++) {
      const start = times[i] / 1000;
      const body = buckets.get(times[i]).join('\n').trim();
      if (!body) continue;
      const next = times[i + 1];
      cues.push({ start, end: next != null ? next / 1000 : Infinity, text: body });
    }
    return cues;
  }

  function looseTimestamp(value) {
    // Accept HH:MM:SS.mmm, MM:SS.mmm and the rare HH:MM:SS,mmm form.
    const s = String(value || '').trim().replace(',', '.');
    let m = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(s);
    if (!m) return NaN;
    const hasHours = m[1] != null;
    if (hasHours) {
      return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + toMs(m[4]) / 1000;
    }
    // Keep the hour capture optional so "01:02:03.000" means 1h2m3s, not 1m2s.
    const noHours = /^(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(s);
    if (!noHours) return NaN;
    return Number(noHours[1]) * 60 + Number(noHours[2]) + toMs(noHours[3]) / 1000;
  }

  function parseVttTimestamp(value) {
    const s = String(value || '').trim().replace(',', '.');
    const full = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(s);
    if (full) {
      if (full[1] != null) {
        return Number(full[1]) * 3600 + Number(full[2]) * 60 + Number(full[3]) + toMs(full[4]) / 1000;
      }
      return Number(full[2]) * 60 + Number(full[3]) + toMs(full[4]) / 1000;
    }
    const noHours = /^(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(s);
    if (noHours) return Number(noHours[1]) * 60 + Number(noHours[2]) + toMs(noHours[3]) / 1000;
    return NaN;
  }

  function decodeEntities(text) {
    return String(text || '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const cp = parseInt(hex, 16);
        try { return String.fromCodePoint(cp); } catch (_) { return ''; }
      })
      .replace(/&#(\d+);/g, (_, dec) => {
        const cp = parseInt(dec, 10);
        try { return String.fromCodePoint(cp); } catch (_) { return ''; }
      });
  }

  function cleanVttCueText(raw) {
    let text = String(raw || '');
    let speaker = '';
    text = text.replace(/<v(?:\.[^>\s]+)?\s+([^>]+)>/gi, (_, name) => {
      if (!speaker) speaker = decodeEntities(String(name).trim());
      return '';
    });
    // Timestamp tags such as <00:00:01.500>, then the WebVTT markup tags.
    text = text.replace(/<\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, '');
    text = text.replace(/<\/?(?:c|i|b|u|ruby|rt|v|lang)(?:\.[^>\s]+)?(?:\s+[^>]*)?>/gi, '');
    text = decodeEntities(text);
    text = text.split('\n').map((line) => line.replace(/[ \t]+$/g, '')).join('\n');
    text = text.replace(/\n{3,}/g, '\n\n').trim();
    if (speaker) text = `${speaker}：${text}`;
    return text;
  }

  function parseVTT(input) {
    const text = cleanText(input);
    const lines = text.split('\n');
    const cues = [];
    let i = 0;

    // Skip the WEBVTT header (and its optional header lines) up to the first blank line.
    if (/^\s*WEBVTT(?:[ \t].*)?$/i.test(lines[0] || '')) {
      i = 1;
      while (i < lines.length && lines[i].trim() !== '') i++;
    }

    while (i < lines.length) {
      let line = lines[i].trim();
      if (!line) { i++; continue; }
      if (/^(NOTE|STYLE|REGION)(?:\s|$)/i.test(line)) {
        // Skip this whole block.
        while (i < lines.length && lines[i].trim() !== '') i++;
        continue;
      }
      if (!line.includes('-->')) {
        // Cue identifier (or junk); the timing line should follow.
        i++;
        continue;
      }
      const timing = line;
      const arrow = timing.indexOf('-->');
      const left = timing.slice(0, arrow).trim();
      const right = timing.slice(arrow + 3).trim();
      const start = parseVttTimestamp(left.split(/\s+/).pop());
      const end = parseVttTimestamp((right.split(/\s+/)[0] || ''));
      i++;
      const bodyLines = [];
      while (i < lines.length) {
        const next = lines[i];
        if (next.trim() === '') break;
        if (next.includes('-->')) break; // tolerate a missing blank line before the next cue
        bodyLines.push(next.replace(/[ \t]+$/g, ''));
        i++;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      const body = cleanVttCueText(bodyLines.join('\n'));
      if (!body) continue;
      cues.push({ start, end, text: body });
    }

    cues.sort((a, b) => a.start - b.start || a.end - b.end);
    return cues;
  }

  function detectFormat(filename, text) {
    const ext = String(filename || '').split('.').pop().toLowerCase();
    if (ext === 'vtt') return 'vtt';
    if (ext === 'lrc') return 'lrc';
    return /^\s*WEBVTT\b/i.test(String(text || '').replace(/^\uFEFF/, '')) ? 'vtt' : 'lrc';
  }

  function parse(text, format) {
    const fmt = format === 'vtt' || format === 'lrc' ? format : detectFormat('', text);
    const cues = fmt === 'vtt' ? parseVTT(text) : parseLRC(text);
    return { format: fmt, cues };
  }

  // Latest-starting cue whose end is still in the future.
  function findCueIndex(cues, time) {
    if (!Array.isArray(cues) || !cues.length) return -1;
    const t = Number(time) || 0;
    let lo = 0;
    let hi = cues.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t + 1e-7) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    if (ans < 0) return -1;
    for (let i = ans; i >= Math.max(0, ans - 12); i--) {
      if (t + 1e-7 < cues[i].end) return i;
      // Only check back a little for odd overlapping VTT files; most files are monotonic.
      if (i < ans && cues[i].end <= t + 1e-7) break;
    }
    return -1;
  }

  function findUpcomingIndex(cues, time) {
    if (!Array.isArray(cues) || !cues.length) return -1;
    const t = Number(time) || 0;
    let lo = 0;
    let hi = cues.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start > t) { ans = mid; hi = mid - 1; } else { lo = mid + 1; }
    }
    return ans;
  }

  const api = {
    parseLRC, parseVTT, parse, detectFormat, findCueIndex, findUpcomingIndex,
    parseVttTimestamp, cleanVttCueText, decodeEntities,
  };
  global.VoiceShelfSubtitles = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
