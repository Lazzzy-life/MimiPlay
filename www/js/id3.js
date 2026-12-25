/* Small ID3v2/ID3v1 reader: title, artist, album, genre, CV/tag TXXX frames, USLT lyrics, APIC cover. */
(function (global) {
  'use strict';
  const U = global.VSUtils || (typeof require === 'function' ? require('./utils.js') : null);

  const V22_TO_V23 = {
    TT2: 'TIT2', TP1: 'TPE1', TAL: 'TALB', TRK: 'TRCK', TYE: 'TYER', TCO: 'TCON',
    TXX: 'TXXX', ULT: 'USLT', PIC: 'APIC',
  };

  function ascii(bytes, start, length) {
    let out = '';
    for (let i = 0; i < length && start + i < bytes.length; i++) out += String.fromCharCode(bytes[start + i]);
    return out;
  }

  function readUint32(bytes, offset) {
    return ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
  }

  function readUint24(bytes, offset) {
    return (bytes[offset] << 16) + (bytes[offset + 1] << 8) + bytes[offset + 2];
  }

  function readSyncsafe(bytes, offset) {
    return ((bytes[offset] & 0x7f) << 21) | ((bytes[offset + 1] & 0x7f) << 14) | ((bytes[offset + 2] & 0x7f) << 7) | (bytes[offset + 3] & 0x7f);
  }

  function decodeWith(label, bytes, fatal) {
    try { return new TextDecoder(label, { fatal: !!fatal }).decode(bytes); } catch (_) { return null; }
  }

  function decodeLegacy(bytes) {
    if (!bytes.some((b) => b >= 0x80)) return new TextDecoder('windows-1252').decode(bytes);
    // Some Chinese taggers write UTF-8 into an "ISO-8859-1" frame. Prefer valid UTF-8 with
    // non-ASCII content; otherwise try the common CJK legacy encodings before falling back.
    const utf8 = decodeWith('utf-8', bytes, true);
    if (utf8 != null) return utf8;
    const gb = decodeWith('gb18030', bytes, true);
    if (gb != null && /[\u3400-\u9fff]/.test(gb)) return gb;
    const sjis = decodeWith('shift_jis', bytes, true);
    if (sjis != null && /[\u3040-\u30ff\u3400-\u9fff]/.test(sjis)) return sjis;
    if (gb != null) return gb;
    return new TextDecoder('windows-1252').decode(bytes);
  }

  function decodeUtf16(bytes, encoding) {
    if (!bytes.length) return '';
    if (bytes.length >= 2) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
    if (encoding === 2) return new TextDecoder('utf-16be').decode(bytes);
    // No BOM: guess endianness from where the zero high bytes sit.
    let zeroEven = 0;
    let zeroOdd = 0;
    for (let i = 0; i < Math.min(bytes.length, 64); i += 2) {
      if (bytes[i] === 0) zeroEven++;
      if (i + 1 < bytes.length && bytes[i + 1] === 0) zeroOdd++;
    }
    return zeroEven > zeroOdd ? new TextDecoder('utf-16be').decode(bytes) : new TextDecoder('utf-16le').decode(bytes);
  }

  function decodeTextBytes(bytes, encoding) {
    if (!bytes || !bytes.length) return '';
    if (encoding === 1) return decodeUtf16(bytes, 1);
    if (encoding === 2) return decodeUtf16(bytes, 2);
    if (encoding === 3) return decodeWith('utf-8', bytes, false) || '';
    return decodeLegacy(bytes);
  }

  function cleanText(text) {
    return String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\u0000+$/g, '')
      .replace(/\u0000/g, ' / ')
      .trim();
  }

  function findTerminator(bytes, start, encoding) {
    if (encoding === 1 || encoding === 2) {
      for (let i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
      }
      return -1;
    }
    for (let i = start; i < bytes.length; i++) {
      if (bytes[i] === 0) return i;
    }
    return -1;
  }

  function decodeTerminatedAt(bytes, start, encoding) {
    const end = findTerminator(bytes, start, encoding);
    if (end < 0) return { text: '', next: bytes.length };
    return {
      text: cleanText(decodeTextBytes(bytes.subarray(start, end), encoding)),
      next: end + (encoding === 1 || encoding === 2 ? 2 : 1),
    };
  }

  function decodeTextFrame(data) {
    if (!data.length) return '';
    return cleanText(decodeTextBytes(data.subarray(1), data[0]));
  }

  function normalizeMime(mime, data) {
    let m = String(mime || '').trim().toLowerCase();
    if (m === 'image/jpg' || m === 'jpg' || m === 'jpeg') m = 'image/jpeg';
    if (m === 'png') m = 'image/png';
    if (!m || m === 'application/octet-stream' || m === '--') {
      if (data[0] === 0xff && data[1] === 0xd8) m = 'image/jpeg';
      else if (data[0] === 0x89 && data[1] === 0x50) m = 'image/png';
      else if (data[0] === 0x47 && data[1] === 0x49) m = 'image/gif';
      else if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP') m = 'image/webp';
      else m = 'image/jpeg';
    }
    return m;
  }

  function parseAPIC(data, isV22) {
    if (data.length < 4) return null;
    const encoding = data[0];
    let pos = 1;
    let mime = '';
    if (isV22) {
      const three = ascii(data, pos, 3).toLowerCase();
      pos += 3;
      mime = three === 'png' ? 'image/png' : 'image/jpeg';
    } else {
      let end = pos;
      while (end < data.length && data[end] !== 0) end++;
      mime = ascii(data, pos, end - pos);
      pos = end + 1;
    }
    if (pos >= data.length) return null;
    pos++; // picture type
    const desc = decodeTerminatedAt(data, pos, encoding);
    pos = desc.next;
    if (pos >= data.length) return null;
    const image = data.subarray(pos);
    if (image.length < 32) return null;
    return { mime: normalizeMime(mime, image), data: image };
  }

  function parseUSLT(data) {
    if (data.length < 4) return null;
    const encoding = data[0];
    const desc = decodeTerminatedAt(data, 4, encoding); // 1 encoding byte + 3 language bytes
    const lyrics = cleanText(decodeTextBytes(data.subarray(desc.next), encoding));
    return lyrics || null;
  }

  function removeUnsync(bytes) {
    if (!bytes.includes(0xff)) return bytes;
    const out = new Uint8Array(bytes.length);
    let n = 0;
    for (let i = 0; i < bytes.length; i++) {
      out[n++] = bytes[i];
      if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) i++;
    }
    return out.subarray(0, n);
  }

  function isFrameId(id) {
    return /^[A-Z0-9]{3,4}$/.test(id);
  }

  function emptyResult() {
    return {
      title: '', artist: '', album: '', albumArtist: '', year: '', track: '', genre: '',
      cvTag: '', tags: [], lyrics: '', coverBlob: null, coverMime: '', hasId3v2: false, hasId3v1: false,
    };
  }

  function parseTagBody(body, major, flags, result) {
    let offset = 0;
    // Extended header
    if (flags & 0x40) {
      if (major === 3 && offset + 4 <= body.length) {
        const ext = readUint32(body, offset);
        offset += 4 + ext;
      } else if (major === 4 && offset + 4 <= body.length) {
        const ext = readSyncsafe(body, offset);
        offset += ext;
      }
    }
    if (offset < 0 || offset > body.length) return;

    const headerSize = major === 2 ? 6 : 10;
    while (offset + headerSize <= body.length) {
      let id;
      let size;
      let frameStart;
      if (major === 2) {
        id = ascii(body, offset, 3);
        if (!isFrameId(id)) break;
        size = readUint24(body, offset + 3);
        frameStart = offset + 6;
      } else {
        id = ascii(body, offset, 4);
        if (!isFrameId(id)) break;
        const rawSize = major === 4 ? readSyncsafe(body, offset + 4) : readUint32(body, offset + 4);
        size = rawSize;
        if (!size || frameStartUnsafe(offset, size, body.length, headerSize)) break;
        const frameFlags = (body[offset + 8] << 8) | body[offset + 9];
        frameStart = offset + 10;
        // Skip compressed/encrypted frames; handle grouping/data-length/unsync when present.
        if (major === 3) {
          if (frameFlags & 0x00c0) break;
          if (frameFlags & 0x0020) { frameStart += 1; size -= 1; }
        } else if (major === 4) {
          if (frameFlags & 0x000c) break;
          if (frameFlags & 0x0040) { frameStart += 1; size -= 1; }
          if (frameFlags & 0x0001) { frameStart += 4; size -= 4; }
        }
        if (size <= 0) { offset = frameStart + Math.max(0, size); continue; }
        let frameData = body.subarray(frameStart, frameStart + size);
        if (major === 4 && (frameFlags & 0x0002)) frameData = removeUnsync(frameData);
        handleFrame(major === 2 ? (V22_TO_V23[id] || id) : id, frameData, result, major === 2);
        offset = frameStart + size;
        continue;
      }
      if (!size || frameStart + size > body.length) break;
      handleFrame(major === 2 ? (V22_TO_V23[id] || id) : id, body.subarray(frameStart, frameStart + size), result, major === 2);
      offset = frameStart + size;
    }
  }

  function frameStartUnsafe(offset, size, length, headerSize) {
    return offset + headerSize + size > length;
  }

  function handleFrame(id, data, result, isV22) {
    if (!data || !data.length) return;
    switch (id) {
      case 'TIT2': result.title = decodeTextFrame(data); break;
      case 'TPE1': result.artist = decodeTextFrame(data); break;
      case 'TALB': result.album = decodeTextFrame(data); break;
      case 'TPE2': result.albumArtist = decodeTextFrame(data); break;
      case 'TRCK': result.track = decodeTextFrame(data); break;
      case 'TYER':
      case 'TDRC': if (!result.year) result.year = decodeTextFrame(data); break;
      case 'TCON': result.genre = decodeTextFrame(data); break;
      case 'TXXX': {
        if (data.length < 2) break;
        const encoding = data[0];
        const key = decodeTerminatedAt(data, 1, encoding);
        const value = cleanText(decodeTextBytes(data.subarray(key.next), encoding));
        const k = key.text.trim().toLowerCase();
        if (!value) break;
        if (['cv', 'voiceactor', 'voice actor', 'voice_actor', '声优', '聲優'].includes(k)) result.cvTag = value;
        else if (['tags', 'tag', '标签', '標籤'].includes(k)) {
          result.tags = (result.tags || []).concat(value.split(/[,，、;；|]+/).map((s) => s.trim()).filter(Boolean));
        }
        break;
      }
      case 'USLT': {
        if (!result.lyrics) {
          const lyrics = parseUSLT(data);
          if (lyrics) result.lyrics = lyrics;
        }
        break;
      }
      case 'APIC': {
        if (!result.coverBlob) {
          const pic = parseAPIC(data, isV22);
          if (pic && pic.data.length <= 16 * 1024 * 1024) {
            result.coverMime = pic.mime;
            result.coverBlob = new Blob([pic.data], { type: pic.mime });
          }
        }
        break;
      }
      default: break;
    }
  }

  async function readId3v1(file) {
    if (file.size < 128) return null;
    try {
      const buf = await file.slice(file.size - 128).arrayBuffer();
      const b = new Uint8Array(buf);
      if (ascii(b, 0, 3) !== 'TAG') return null;
      const dec = (start, len) => {
        const cut = b.subarray(start, start + len);
        let n = cut.length;
        while (n > 0 && cut[n - 1] === 0) n--;
        return cleanText(decodeLegacy(cut.subarray(0, n)));
      };
      return { title: dec(3, 30), artist: dec(33, 30), album: dec(63, 30), year: dec(93, 4) };
    } catch (_) {
      return null;
    }
  }

  async function parseId3(file) {
    const result = emptyResult();
    try {
      if (!file || file.size < 10) return result;
      const headBuf = await file.slice(0, 10).arrayBuffer();
      const head = new Uint8Array(headBuf);
      if (ascii(head, 0, 3) === 'ID3') {
        const major = head[3];
        const flags = head[5];
        const tagSize = readSyncsafe(head, 6);
        if (major >= 2 && major <= 4 && tagSize > 0) {
          result.hasId3v2 = true;
          const safeSize = Math.min(tagSize, 24 * 1024 * 1024);
          const buf = await file.slice(0, 10 + safeSize).arrayBuffer();
          let body = new Uint8Array(buf, 10, Math.min(safeSize, buf.byteLength - 10));
          if (major <= 3 && (flags & 0x80)) body = removeUnsync(body);
          parseTagBody(body, major, flags, result);
        }
      }
      const v1 = await readId3v1(file);
      if (v1) {
        result.hasId3v1 = true;
        if (!result.title) result.title = v1.title;
        if (!result.artist) result.artist = v1.artist;
        if (!result.album) result.album = v1.album;
        if (!result.year) result.year = v1.year;
      }
    } catch (err) {
      // A broken tag should never prevent importing the audio file.
      console.warn('[VoiceShelf] ID3 parse failed', err);
    }
    result.title = cleanText(result.title);
    result.artist = cleanText(result.artist);
    result.album = cleanText(result.album);
    result.albumArtist = cleanText(result.albumArtist);
    result.cvTag = cleanText(result.cvTag);
    result.year = cleanText(result.year).slice(0, 10);
    result.track = cleanText(result.track);
    if (result.genre) result.genre = cleanText(result.genre);
    if (U) {
      const tags = [];
      if (result.genre) tags.push(...U.splitTags(result.genre));
      if (result.tags) tags.push(...result.tags);
      result.tags = U.dedupeTags(tags);
    }
    return result;
  }

  const api = { parseId3, parseTagBody, emptyResult };
  global.VoiceShelfId3 = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
