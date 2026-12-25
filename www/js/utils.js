/* VoiceShelf shared helpers. Classic script (also loadable from Node for tests). */
(function (global) {
  'use strict';

  const AUDIO_EXTS = ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'oga', 'opus', 'mp4', 'webm'];
  const SUBTITLE_EXTS = ['vtt', 'lrc'];

  function getExt(name) {
    const base = String(name || '').split(/[\\/]/).pop();
    const i = base.lastIndexOf('.');
    return i > 0 ? base.slice(i + 1).toLowerCase() : '';
  }

  function stripExt(name) {
    const base = String(name || '').split(/[\\/]/).pop();
    const i = base.lastIndexOf('.');
    return i > 0 ? base.slice(0, i) : base;
  }

  function baseName(name) {
    return String(name || '').split(/[\\/]/).pop();
  }

  function dirOfRelative(file) {
    const rel = file ? String(file._vsRelPath || file.webkitRelativePath || '') : '';
    const i = rel.lastIndexOf('/');
    return i >= 0 ? rel.slice(0, i) : '';
  }

  function isAudioFile(file) {
    if (!file) return false;
    if (AUDIO_EXTS.includes(getExt(file.name))) return true;
    return false;
  }

  function isSubtitleFile(file) {
    if (!file) return false;
    return SUBTITLE_EXTS.includes(getExt(file.name));
  }

  // Remove extension, language suffix and a [CV: name] marker for matching audio <-> subtitle.
  function normalizeBaseName(name) {
    let base = stripExt(name).trim().toLowerCase();
    const cvRe = /[\[(（【]\s*(?:cv|声优)\s*[:：]\s*[^\]\)）】]+\s*[\]\)）】]/gi;
    base = base.replace(cvRe, ' ');
    base = base.replace(/\s+/g, ' ').trim();
    const langRe = /(?:[._\-\s]+)(?:zh(?:[_-](?:cn|tw|hk|hans|hant))?|chs|cht|sc|tc|ja|jp|jpn|en|eng|ko|kr|kor|ru|rus|vi|th|id|ms|es|fr|de|pt|it|translation|trans|字幕|中文|简体|繁体|日语|日文|英文)$/i;
    let prev;
    do {
      prev = base;
      base = base.replace(langRe, '').trim();
    } while (base !== prev);
    return base;
  }

  function stripCvFromFilename(name) {
    const raw = stripExt(name).replace(/_/g, ' ').trim();
    const cvRe = /[\[(（【]\s*(?:cv|声优)\s*[:：]\s*([^\]\)）】]+?)\s*[\]\)）】]/i;
    const m = raw.match(cvRe);
    let title = raw;
    let voiceActor = '';
    if (m) {
      voiceActor = m[1].trim();
      title = raw.replace(cvRe, ' ').replace(/\s+/g, ' ').trim();
      title = title.replace(/^[\s\-–—·]+|[\s\-–—·]+$/g, '');
    }
    return { title: title || raw, voiceActor };
  }

  // Language label from common suffixes such as "track.zh.vtt", "track_chs.lrc", "track.ja.lrc".
  function inferLangLabel(name) {
    const base = stripExt(name).toLowerCase();
    if (/(?:^|[._\-\s])(?:ja|jp|jpn)(?:$|[._\-\s])/.test(base) || /日语|日文|日本語/.test(base)) return '日本語';
    if (/(?:^|[._\-\s])(?:zh[_-](?:tw|hk|hant)|cht)(?:$|[._\-\s])/.test(base) || /繁体|繁體/.test(base)) return '中文（繁）';
    if (/(?:^|[._\-\s])(?:zh(?:[_-](?:cn|hans))?|chs|sc|cn)(?:$|[._\-\s])/.test(base) || /中文|简体|简体中文|国语/.test(base)) return '中文';
    if (/(?:^|[._\-\s])(?:en|eng)(?:$|[._\-\s])/.test(base) || /英文/.test(base)) return 'English';
    if (/(?:^|[._\-\s])(?:ko|kr|kor)(?:$|[._\-\s])/.test(base) || /韩语|韓語/.test(base)) return '한국어';
    if (/(?:^|[._\-\s])(?:ru|rus)(?:$|[._\-\s])/.test(base)) return 'Русский';
    return '';
  }

  function decodeTextBuffer(buffer, nameHint) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_) {
      // Legacy subtitle files are usually GBK/Big5/Shift_JIS. Use the filename as a hint,
      // then fall back to the other common encodings. The last one is non-fatal.
      const hint = String(nameHint || '').toLowerCase();
      const order = [];
      if (/(?:^|[._\-\s])(?:ja|jp|jpn)(?:$|[._\-\s])/.test(stripExt(hint)) || /日语|日文|日本語/.test(hint)) order.push('shift_jis');
      if (/(?:^|[._\-\s])(?:cht|zh[_-]tw|zh[_-]hk)(?:$|[._\-\s])/.test(stripExt(hint)) || /繁体|繁體/.test(hint)) order.push('big5');
      order.push('gb18030', 'shift_jis', 'big5', 'windows-1252');
      for (const enc of order) {
        try {
          return new TextDecoder(enc, { fatal: true }).decode(bytes);
        } catch (_) { /* try next */ }
      }
      return new TextDecoder('utf-8').decode(bytes);
    }
  }

  function splitTags(value) {
    if (Array.isArray(value)) value = value.join(',');
    const set = new Set();
    const out = [];
    for (const part of String(value || '').split(/[,，、;；|]+/)) {
      const tag = part.trim().replace(/^#+/, '').slice(0, 30);
      if (!tag) continue;
      const key = tag.toLocaleLowerCase();
      if (set.has(key)) continue;
      set.add(key);
      out.push(tag);
      if (out.length >= 20) break;
    }
    return out;
  }

  function dedupeTags(tags) {
    const seen = new Set();
    const out = [];
    for (const raw of tags || []) {
      const tag = String(raw || '').trim().replace(/^#+/, '').slice(0, 30);
      if (!tag) continue;
      const key = tag.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(tag);
      if (out.length >= 20) break;
    }
    return out;
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatTotalDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '0 分钟';
    if (seconds < 60) return '不到 1 分钟';
    if (seconds < 3600) {
      const mins = Math.round(seconds / 60);
      return mins <= 0 ? '不到 1 分钟' : `${mins} 分钟`;
    }
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
  }

  function humanSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
    if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
    return `${(bytes / 1073741824).toFixed(2)} GB`;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hashString(value) {
    const str = String(value || '');
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function uid(prefix) {
    let core;
    try {
      if (global.crypto && typeof global.crypto.randomUUID === 'function') core = global.crypto.randomUUID();
    } catch (_) { /* fall through */ }
    if (!core) core = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}_${core}`;
  }

  function debounce(fn, ms) {
    let timer = 0;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function nextFrame() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function toSeconds(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function formatDate(ms) {
    if (!ms) return '';
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  }

  const api = {
    AUDIO_EXTS, SUBTITLE_EXTS, getExt, stripExt, baseName, dirOfRelative,
    isAudioFile, isSubtitleFile, normalizeBaseName, stripCvFromFilename, inferLangLabel,
    decodeTextBuffer, splitTags, dedupeTags, formatTime, formatTotalDuration, humanSize,
    escapeHtml, hashString, uid, debounce, nextFrame, clamp, toSeconds, formatDate,
  };

  global.VSUtils = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
