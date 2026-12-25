/* MimiPlay / Mimi — ASMR audio player logic (UI, playback, local library, imports). */
(function () {
  'use strict';

  const U = window.VSUtils;
  const Sub = window.VoiceShelfSubtitles;
  const Id3 = window.VoiceShelfId3;
  const DB = window.VoiceShelfDB;
  if (!U || !Sub || !Id3 || !DB) {
    console.error('[VoiceShelf] missing modules');
    return;
  }

  const $ = (id) => document.getElementById(id);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const esc = U.escapeHtml;
  const APP_VERSION = '1.0.1';
  const APP_ICON_URL = new URL('./icons/icon-512.png', document.baseURI).href;

  const SETTING = {
    view: 'voiceshelf.view',
    sort: 'voiceshelf.sort',
    speed: 'voiceshelf.speed',
    volume: 'voiceshelf.volume',
    loopLine: 'voiceshelf.loopLine',
    stageMode: 'voiceshelf.stageMode',
    dim: 'voiceshelf.dim',
    earBalance: 'voiceshelf.earBalance',
  };
  const SORTS = ['recent', 'title', 'duration', 'plays'];
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const COMMON_TAGS = ['助眠', '耳语', '轻语', '掏耳', '清洁', '按摩', '咀嚼', '角色扮演', '白噪音', '雨声', '环境音', '陪伴', '治愈', '学习', '日常'];

  // Violet night palette (echo of the Violet Eclipse Halo icon).
  const COVER_PALETTES = [
    ['#1a0b33', '#39205f'], ['#120a24', '#2c1c50'], ['#1d1038', '#432c6b'], ['#160c2b', '#35205a'],
    ['#211343', '#4b3175'], ['#130b26', '#2f1e52'], ['#1c1136', '#3d2763'], ['#100a1e', '#2a1b48'],
    ['#241647', '#52377e'], ['#140c28', '#32215a'], ['#1b1034', '#3a255f'], ['#160d29', '#301f51'],
  ];
  const AVATAR_PALETTES = [
    ['#4b3a7a', '#211735'], ['#5a3f86', '#2c1b42'], ['#3f326e', '#191328'], ['#63498f', '#2f1e45'],
    ['#4c3f80', '#221a39'], ['#604388', '#301e46'], ['#3a2f66', '#171128'], ['#584684', '#2a1e40'],
  ];

  const audio = $('audioEl');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const desktopQuery = window.matchMedia('(min-width: 961px)');

  const state = {
    db: null,
    tracks: [],
    subsByTrack: new Map(),
    subCache: new Map(),

    filters: { query: '', voiceActor: '', tags: new Set(), favorite: false },
    sort: 'recent',
    view: 'grid',

    selecting: false,
    selected: new Set(),

    currentId: null,
    queue: [],
    queueIndex: -1,
    isPlaying: false,
    duration: 0,
    currentTime: 0,
    loadSeq: 0,
    rafId: 0,
    seeking: false,
    playCountedFor: null,
    currentObjectUrl: null,

    cues: [],
    cueIndex: -1,
    activeSubId: null,
    cueLoading: false,
    cueSeq: 0,
    loopLine: false,
    loopCueIndex: null,

    stageOpen: false,
    stageMode: 'focus',
    transcriptSubId: null,
    transcriptCount: -1,

    subTargetId: null,
    editTrackId: null,
    actionsTrackId: null,
    confirmAction: null,
    importInProgress: false,
    speed: 1,
    volume: 1,
    lastVolume: 1,
    dim: 0,
    earBalance: 0,
    sleepEndsAt: 0,
    sleepMinutes: 0,
    sleepTrackId: null,
  };

  let audioCtx = null;
  let mediaSource = null;
  let leftEarGain = null;
  let rightEarGain = null;
  let sleepIntervalId = 0;

  const coverUrlCache = new Map();
  const coverPending = new Map();

  // -------------------------------------------------------------------------
  // Preferences, theme, small UI helpers
  // -------------------------------------------------------------------------
  function readSetting(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value == null ? fallback : value;
    } catch (_) { return fallback; }
  }

  function writeSetting(key, value) {
    try { localStorage.setItem(key, value); } catch (_) { /* private mode etc. */ }
  }

  function loadPreferences() {
    state.view = readSetting(SETTING.view) === 'list' ? 'list' : 'grid';
    const sort = readSetting(SETTING.sort);
    state.sort = SORTS.includes(sort) ? sort : 'recent';
    const speed = Number(readSetting(SETTING.speed));
    state.speed = SPEEDS.includes(speed) ? speed : 1;
    const volRaw = readSetting(SETTING.volume);
    const vol = Number(volRaw);
    state.volume = volRaw != null && Number.isFinite(vol) ? U.clamp(vol, 0, 1) : 1;
    state.lastVolume = state.volume > 0 ? state.volume : 1;
    state.loopLine = readSetting(SETTING.loopLine) === '1';
    state.stageMode = readSetting(SETTING.stageMode) === 'transcript' ? 'transcript' : 'focus';
    state.dim = U.clamp(Number(readSetting(SETTING.dim)) || 0, 0, 0.55);
    state.earBalance = U.clamp(Number(readSetting(SETTING.earBalance)) || 0, -1, 1);
  }

  function applyDim() {
    const dim = U.clamp(Number(state.dim) || 0, 0, 0.55);
    document.documentElement.style.setProperty('--dim-factor', String(1 - dim));
    const value = $('dimValue');
    if (value) value.textContent = `${Math.round(dim * 100)}%`;
    const range = $('dimRange');
    if (range) range.value = String(Math.round(dim * 100));
    const toggle = $('dimToggle');
    if (toggle) {
      toggle.classList.toggle('is-active', dim > 0.001);
      const label = dim > 0.001 ? `夜间暗度 ${Math.round(dim * 100)}%，点击切换` : '夜间暗度：点击调暗';
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
    }
  }

  function setDim(value, persist) {
    state.dim = U.clamp(Number(value) || 0, 0, 0.55);
    applyDim();
    if (persist !== false) writeSetting(SETTING.dim, String(state.dim));
  }

  function cycleDim() {
    const next = state.dim < 0.15 ? 0.2 : state.dim < 0.35 ? 0.4 : 0;
    setDim(next, true);
    showToast(next > 0 ? `夜间暗度 ${Math.round(next * 100)}%` : '夜间暗度已关闭');
  }

  // -------------------------------------------------------------------------
  // ASMR: left/right ear balance (Web Audio) and sleep timer
  // -------------------------------------------------------------------------
  function earBalanceSupported() {
    return !!(window.AudioContext || window.webkitAudioContext);
  }

  function ensureAudioGraph() {
    if (audioCtx) {
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return true;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return false;
    try {
      audioCtx = new AudioContextClass();
      mediaSource = audioCtx.createMediaElementSource(audio);
      const splitter = audioCtx.createChannelSplitter(2);
      const merger = audioCtx.createChannelMerger(2);
      leftEarGain = audioCtx.createGain();
      rightEarGain = audioCtx.createGain();
      leftEarGain.gain.value = 1;
      rightEarGain.gain.value = 1;
      mediaSource.connect(splitter);
      splitter.connect(leftEarGain, 0);
      splitter.connect(rightEarGain, 1);
      leftEarGain.connect(merger, 0, 0);
      rightEarGain.connect(merger, 0, 1);
      merger.connect(audioCtx.destination);
      applyEarGains();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return true;
    } catch (err) {
      console.warn('[Mimi] Web Audio unavailable', err);
      audioCtx = null;
      leftEarGain = null;
      rightEarGain = null;
      return false;
    }
  }

  function applyEarGains() {
    if (!audioCtx || !leftEarGain || !rightEarGain) return;
    const b = U.clamp(state.earBalance, -1, 1);
    const left = b > 0 ? 1 - b : 1;
    const right = b < 0 ? 1 + b : 1;
    const t = audioCtx.currentTime;
    leftEarGain.gain.setTargetAtTime(left, t, 0.03);
    rightEarGain.gain.setTargetAtTime(right, t, 0.03);
  }

  function updateEarBalanceUI() {
    const slider = $('earBalanceRange');
    const label = $('earBalanceLabel');
    const note = $('earBalanceNote');
    const reset = $('earBalanceResetBtn');
    const supported = earBalanceSupported();
    if (slider) {
      slider.disabled = !supported;
      slider.value = String(Math.round(state.earBalance * 100));
    }
    if (reset) reset.hidden = Math.abs(state.earBalance) < 0.005;
    if (label) {
      if (!supported) label.textContent = '当前环境不支持左右耳平衡';
      else if (Math.abs(state.earBalance) < 0.005) label.textContent = '居中 · 原始双耳声场';
      else if (state.earBalance > 0) label.textContent = `偏右耳 ${Math.round(state.earBalance * 100)}% · 更多声音送到右耳`;
      else label.textContent = `偏左耳 ${Math.round(-state.earBalance * 100)}% · 更多声音送到左耳`;
    }
    if (note) {
      note.textContent = supported
        ? '只改变左右声道的响度平衡，不改变语速与音高。'
        : '当前 WebView 或浏览器不支持 Web Audio，无法使用左右耳平衡。';
    }
  }

  function setEarBalance(value, persist) {
    const b = U.clamp(Number(value) || 0, -1, 1);
    if (b !== 0 || audioCtx) {
      if (!ensureAudioGraph()) {
        state.earBalance = 0;
        updateEarBalanceUI();
        return;
      }
    }
    state.earBalance = b;
    applyEarGains();
    updateEarBalanceUI();
    if (persist !== false) writeSetting(SETTING.earBalance, String(b));
  }

  function clearSleep() {
    if (sleepIntervalId) {
      clearInterval(sleepIntervalId);
      sleepIntervalId = 0;
    }
    state.sleepEndsAt = 0;
    state.sleepMinutes = 0;
    state.sleepTrackId = null;
    updateSleepUI();
  }

  function sleepTick() {
    if (state.sleepEndsAt && Date.now() >= state.sleepEndsAt) {
      const wasPlaying = !audio.paused;
      state.sleepEndsAt = 0;
      state.sleepMinutes = 0;
      if (sleepIntervalId) {
        clearInterval(sleepIntervalId);
        sleepIntervalId = 0;
      }
      if (wasPlaying) audio.pause();
      updateSleepUI();
      showToast('睡眠定时已到，已暂停播放');
    } else if (state.sleepEndsAt) {
      updateSleepUI();
    }
  }

  function updateSleepUI() {
    const status = $('sleepStatus');
    const indicator = $('stageSleepIndicator');
    const indText = $('stageSleepText');
    const pending = !!(state.sleepEndsAt || state.sleepTrackId);
    if (!pending) {
      if (status) status.textContent = '未设置定时。';
      if (indicator) indicator.hidden = true;
    } else if (state.sleepEndsAt) {
      const remaining = Math.max(0, Math.ceil((state.sleepEndsAt - Date.now()) / 1000));
      const mins = Math.floor(remaining / 60);
      const secs = remaining % 60;
      if (status) status.textContent = `还有 ${mins} 分 ${secs} 秒自动暂停。`;
      if (indText) indText.textContent = `${mins}:${String(secs).padStart(2, '0')}`;
      if (indicator) indicator.hidden = false;
    } else {
      const track = getTrack(state.sleepTrackId);
      if (status) status.textContent = track ? `将在《${track.title}》播放结束后暂停。` : '将在当前音频播放结束后暂停。';
      if (indText) indText.textContent = '本段结束';
      if (indicator) indicator.hidden = false;
    }
    $$('.sleep-option').forEach((btn) => {
      btn.classList.toggle('is-active', !!state.sleepEndsAt && Number(btn.dataset.sleepMinutes) === state.sleepMinutes);
    });
    const trackBtn = $('sleepTrackEndBtn');
    if (trackBtn) trackBtn.classList.toggle('is-active', !!state.sleepTrackId);
  }

  function setSleepMinutes(minutes) {
    const m = Number(minutes);
    if (!Number.isFinite(m) || m <= 0) { clearSleep(); return; }
    state.sleepTrackId = null;
    state.sleepMinutes = m;
    state.sleepEndsAt = Date.now() + m * 60000;
    if (!sleepIntervalId) sleepIntervalId = window.setInterval(sleepTick, 1000);
    updateSleepUI();
    showToast(`睡眠定时：${m} 分钟后自动暂停`);
  }

  function setSleepTrackEnd() {
    if (!state.currentId) { showToast('先播放一首音频，再选择「播完当前音频」'); return; }
    if (sleepIntervalId) {
      clearInterval(sleepIntervalId);
      sleepIntervalId = 0;
    }
    state.sleepEndsAt = 0;
    state.sleepMinutes = 0;
    state.sleepTrackId = state.currentId;
    updateSleepUI();
    showToast('将在当前音频播放结束后暂停');
  }

  function openAsmrDialog() {
    updateEarBalanceUI();
    updateSleepUI();
    openModal($('asmrDialog'));
  }

  function renderTagSuggestions() {
    for (const id of ['editTagSuggestions', 'batchTagSuggestions']) {
      const holder = $(id);
      if (!holder) continue;
      const target = id === 'editTagSuggestions' ? 'editTagsInput' : 'batchTagsInput';
      holder.innerHTML = COMMON_TAGS.map((tag) => (
        `<button type="button" class="tag-suggest" data-suggest-tag="${esc(tag)}" data-suggest-target="${target}">${esc(tag)}</button>`
      )).join('');
    }
  }

  function showToast(message, options) {
    const opts = options || {};
    const holder = $('toasts');
    if (!holder) return;
    while (holder.children.length >= 4) holder.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast' + (opts.type === 'error' ? ' is-error' : '');
    el.textContent = String(message);
    holder.appendChild(el);
    const timeout = opts.timeout == null ? 3600 : opts.timeout;
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    }, timeout);
  }

  function openModal(dialog) {
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === 'function') {
      try { dialog.showModal(); } catch (_) { dialog.setAttribute('open', ''); }
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeModal(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      try { dialog.close(); } catch (_) { dialog.removeAttribute('open'); }
    } else {
      dialog.removeAttribute('open');
    }
  }

  function openConfirm(options) {
    const opts = options || {};
    state.confirmAction = typeof opts.onOk === 'function' ? opts.onOk : null;
    $('confirmTitle').textContent = opts.title || '确认操作';
    $('confirmText').textContent = opts.text || '';
    const ok = $('confirmOkBtn');
    ok.textContent = opts.okText || '确认';
    ok.className = 'btn ' + (opts.danger === false ? 'btn-primary' : 'btn-danger');
    openModal($('confirmDialog'));
  }

  function showImportOverlay(title, detail) {
    $('importText').textContent = title || '正在导入…';
    $('importDetail').textContent = detail || '文件只会保存到这台设备';
    $('importBarFill').style.width = '0%';
    $('importOverlay').hidden = false;
  }

  function updateImportOverlay(title, current, total, detail) {
    $('importText').textContent = title || '正在导入…';
    const pct = total > 0 ? Math.round((Math.min(current, total) / total) * 100) : 0;
    $('importBarFill').style.width = pct + '%';
    $('importDetail').textContent = detail ? `第 ${Math.min(current + 1, total)} / ${total} 个文件 · ${detail}` : (detail || '文件只会保存到这台设备');
  }

  function hideImportOverlay() {
    $('importOverlay').hidden = true;
  }

  // -------------------------------------------------------------------------
  // Covers
  // -------------------------------------------------------------------------
  function coverPaletteFor(track) {
    const seed = `${track.title || ''}|${track.voiceActor || ''}`;
    return COVER_PALETTES[U.hashString(seed) % COVER_PALETTES.length];
  }

  function avatarPaletteFor(name) {
    return AVATAR_PALETTES[U.hashString(name || '?') % AVATAR_PALETTES.length];
  }

  function hexToRgba(hex, alpha) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  function firstGlyph(title) {
    const chars = Array.from(String(title || '').trim());
    return chars.length ? chars[0].toUpperCase() : '♪';
  }

  function coverPlaceholderHTML(track) {
    const bars = '<span class="cover-bars" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span>';
    return `<span class="cover-placeholder"><span class="cover-label">MIMI · ASMR</span><span class="cover-glyph">${esc(firstGlyph(track.title))}</span>${bars}</span>`;
  }

  async function getCoverUrl(track) {
    if (!track || !track.hasCover) return null;
    if (coverUrlCache.has(track.id)) return coverUrlCache.get(track.id);
    if (coverPending.has(track.id)) return coverPending.get(track.id);
    const promise = (async () => {
      try {
        const rec = await state.db.get('blobs', 'cover:' + track.id);
        if (!rec || !rec.blob) return null;
        const url = URL.createObjectURL(rec.blob);
        coverUrlCache.set(track.id, url);
        return url;
      } catch (err) {
        console.warn('[VoiceShelf] cover load failed', err);
        return null;
      } finally {
        coverPending.delete(track.id);
      }
    })();
    coverPending.set(track.id, promise);
    return promise;
  }

  function dropCachedCover(trackId) {
    const url = coverUrlCache.get(trackId);
    if (url) {
      try { URL.revokeObjectURL(url); } catch (_) { /* ignore */ }
      coverUrlCache.delete(trackId);
    }
  }

  function revokeAllCoverUrls() {
    for (const url of coverUrlCache.values()) {
      try { URL.revokeObjectURL(url); } catch (_) { /* ignore */ }
    }
    coverUrlCache.clear();
  }

  const coverObserver = ('IntersectionObserver' in window)
    ? new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        coverObserver.unobserve(entry.target);
        loadCoverInto(entry.target);
      }
    }, { rootMargin: '240px 0px' })
    : null;

  async function loadCoverInto(img) {
    const id = img.dataset.cover;
    const track = getTrack(id);
    if (!track || !track.hasCover) return;
    const url = await getCoverUrl(track);
    if (!url || !img.isConnected) return;
    img.onload = () => {
      const cover = img.closest('.cover');
      if (cover) cover.classList.add('has-image');
    };
    img.onerror = () => { img.removeAttribute('src'); };
    img.src = url;
  }

  function hydrateCovers(root) {
    $$('img[data-cover]:not([data-cover-observed])', root || document).forEach((img) => {
      img.dataset.coverObserved = '1';
      if (coverObserver) coverObserver.observe(img);
      else loadCoverInto(img);
    });
  }

  function setCoverElement(coverEl, imgEl, track, glyphEl) {
    if (!coverEl) return;
    coverEl.dataset.trackId = track.id;
    const palette = coverPaletteFor(track);
    coverEl.style.setProperty('--c1', palette[0]);
    coverEl.style.setProperty('--c2', palette[1]);
    if (glyphEl) glyphEl.textContent = firstGlyph(track.title);
    if (!imgEl) return;

    if (!track.hasCover) {
      coverEl.classList.remove('has-image');
      imgEl.hidden = true;
      imgEl.dataset.trackId = '';
      if (imgEl.getAttribute('src')) imgEl.removeAttribute('src');
      return;
    }
    if (imgEl.dataset.trackId === track.id && imgEl.getAttribute('src')) return;

    imgEl.dataset.trackId = track.id;
    coverEl.classList.remove('has-image');
    imgEl.hidden = false;
    getCoverUrl(track).then((url) => {
      if (!url || imgEl.dataset.trackId !== track.id || !imgEl.isConnected) return;
      imgEl.onload = () => {
        if (imgEl.dataset.trackId === track.id) coverEl.classList.add('has-image');
      };
      imgEl.onerror = () => {
        coverEl.classList.remove('has-image');
        imgEl.hidden = true;
      };
      imgEl.src = url;
    });
  }

  function setStageGlow(track) {
    const palette = coverPaletteFor(track);
    const glow = $('stageGlow');
    glow.style.setProperty('--stage-c1', hexToRgba(palette[1], 0.58));
    glow.style.setProperty('--stage-c2', hexToRgba(palette[0], 0.36));
  }

  // -------------------------------------------------------------------------
  // Library data
  // -------------------------------------------------------------------------
  function getTrack(id) {
    return id ? (state.tracks.find((t) => t.id === id) || null) : null;
  }

  function currentTrack() {
    return state.currentId ? getTrack(state.currentId) : null;
  }

  function getSubs(trackId) {
    return state.subsByTrack.get(trackId) || [];
  }

  function getSubMeta(trackId, subId) {
    return getSubs(trackId).find((s) => s.id === subId) || null;
  }

  function totalAudioBytes() {
    return state.tracks.reduce((sum, t) => sum + (Number(t.audioSize) || 0), 0);
  }

  function totalSubCount() {
    let n = 0;
    for (const subs of state.subsByTrack.values()) n += subs.length;
    return n;
  }

  function trackFingerprint(track) {
    return `${String(track.audioName || '').toLowerCase()}|${Number(track.audioSize) || 0}`;
  }

  function fileFingerprint(file) {
    return `${String(file.name || '').toLowerCase()}|${Number(file.size) || 0}`;
  }

  function cacheCues(subId, cues) {
    state.subCache.set(subId, cues);
    if (state.subCache.size > 18) {
      const first = state.subCache.keys().next().value;
      state.subCache.delete(first);
    }
  }

  function parseSubtitleText(text, hintName) {
    const format = Sub.detectFormat(hintName || '', text);
    const cues = format === 'vtt' ? Sub.parseVTT(text) : Sub.parseLRC(text);
    return { format, cues };
  }

  function cleanVoiceActor(value) {
    return String(value || '')
      .trim()
      .replace(/^(?:cv|声优|聲優)\s*[:：]\s*/i, '')
      .slice(0, 80);
  }

  function trackMatches(track) {
    const f = state.filters;
    if (f.favorite && !track.favorite) return false;
    if (f.voiceActor) {
      if (!track.voiceActor || track.voiceActor !== f.voiceActor) return false;
    }
    if (f.tags.size) {
      let found = false;
      for (const tag of track.tags || []) {
        if (f.tags.has(tag)) { found = true; break; }
      }
      if (!found) return false;
    }
    const q = f.query.trim().toLocaleLowerCase();
    if (q) {
      const haystack = [track.title, track.voiceActor, (track.tags || []).join(' '), track.album, track.artist, track.audioName]
        .join(' ')
        .toLocaleLowerCase();
      for (const term of q.split(/\s+/)) {
        if (term && !haystack.includes(term)) return false;
      }
    }
    return true;
  }

  function visibleTracks() {
    const list = state.tracks.filter(trackMatches);
    const byTitle = (a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
    switch (state.sort) {
      case 'title': list.sort(byTitle); break;
      case 'duration': list.sort((a, b) => (Number(a.duration) || 0) - (Number(b.duration) || 0) || byTitle(a, b)); break;
      case 'plays': list.sort((a, b) => (Number(b.playCount) || 0) - (Number(a.playCount) || 0) || byTitle(a, b)); break;
      default: list.sort((a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) || byTitle(a, b));
    }
    return list;
  }

  function filtersActive() {
    const f = state.filters;
    return !!(f.query.trim() || f.voiceActor || f.tags.size || f.favorite);
  }

  function findTrackForSubtitle(file) {
    const base = U.normalizeBaseName(file.name);
    if (!base) return null;
    const dir = U.dirOfRelative(file);
    const candidates = state.tracks.filter((t) => U.normalizeBaseName(t.audioName) === base);
    if (!candidates.length) return null;
    if (dir) {
      const sameDir = candidates.find((t) => t.sourceDir === dir);
      if (sameDir) return sameDir;
    }
    return candidates[0];
  }

  async function loadLibrary() {
    const [tracksRaw, subsRaw] = await Promise.all([
      state.db.getAll('tracks'),
      state.db.getAll('subs'),
    ]);
    state.tracks = tracksRaw.map((raw) => ({
      ...raw,
      title: String(raw.title || raw.audioName || '未命名音频'),
      voiceActor: String(raw.voiceActor || ''),
      tags: U.dedupeTags(Array.isArray(raw.tags) ? raw.tags : []),
      favorite: !!raw.favorite,
      duration: Number(raw.duration) || 0,
      playCount: Number(raw.playCount) || 0,
      lastPlayedAt: Number(raw.lastPlayedAt) || 0,
      addedAt: Number(raw.addedAt) || Date.now(),
      audioSize: Number(raw.audioSize) || 0,
      hasCover: !!raw.hasCover,
      defaultSubId: raw.defaultSubId || null,
      sourceDir: raw.sourceDir || '',
    }));

    const validIds = new Set(state.tracks.map((t) => t.id));
    const orphans = subsRaw.filter((s) => !validIds.has(s.trackId));
    for (const s of orphans) {
      state.db.del('subs', s.id).catch(() => {});
      state.db.del('subData', s.id).catch(() => {});
    }

    state.subsByTrack = new Map();
    for (const sub of subsRaw) {
      if (!validIds.has(sub.trackId)) continue;
      if (!state.subsByTrack.has(sub.trackId)) state.subsByTrack.set(sub.trackId, []);
      state.subsByTrack.get(sub.trackId).push(sub);
    }
    for (const subs of state.subsByTrack.values()) {
      subs.sort((a, b) => (Number(a.addedAt) || 0) - (Number(b.addedAt) || 0));
    }

    const fixes = [];
    for (const track of state.tracks) {
      const subs = getSubs(track.id);
      if (!subs.length) {
        if (track.defaultSubId) { track.defaultSubId = null; fixes.push(track); }
      } else if (!subs.some((s) => s.id === track.defaultSubId)) {
        track.defaultSubId = subs[0].id;
        fixes.push(track);
      }
    }
    if (fixes.length) {
      try { await state.db.putMany('tracks', fixes); } catch (err) { console.warn('[VoiceShelf] default subtitle fix failed', err); }
    }
  }

  async function requestPersistentStorage() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        const persisted = await navigator.storage.persisted();
        if (!persisted) await navigator.storage.persist();
      }
    } catch (_) { /* best effort */ }
  }

  // -------------------------------------------------------------------------
  // Rendering: sidebar, library, mini player, stage
  // -------------------------------------------------------------------------
  function icon(name, cls) {
    return `<svg class="icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

  function subBaseLabel(meta) {
    if (meta.source === 'embedded') return `内嵌歌词 · ${String(meta.format || '').toUpperCase()}`;
    if (meta.label) return `${meta.label} · ${String(meta.format || '').toUpperCase()}`;
    return `${String(meta.format || '').toUpperCase()} 字幕`;
  }

  function updateSidebarCounts() {
    $('countAll').textContent = String(state.tracks.length);
    $('countFav').textContent = String(state.tracks.filter((t) => t.favorite).length);
    const allActive = !state.filters.voiceActor && !state.filters.tags.size && !state.filters.favorite && !state.filters.query.trim();
    const navAll = document.querySelector('[data-nav="all"]');
    const navFav = document.querySelector('[data-nav="fav"]');
    if (navAll) navAll.classList.toggle('is-active', allActive);
    if (navFav) navFav.classList.toggle('is-active', !!state.filters.favorite);
  }

  function renderSidebar() {
    const voiceCounts = new Map();
    const tagCounts = new Map();
    for (const track of state.tracks) {
      if (track.voiceActor) voiceCounts.set(track.voiceActor, (voiceCounts.get(track.voiceActor) || 0) + 1);
      for (const tag of track.tags || []) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
    }

    updateSidebarCounts();
    $('sideStorage').textContent = `本地音频 · ${U.humanSize(totalAudioBytes())}`;

    const voices = [...voiceCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'));
    $('countVoiceActors').textContent = voices.length ? String(voices.length) : '';
    $('voiceList').innerHTML = voices.map(([name, count]) => {
      const av = avatarPaletteFor(name);
      return `<button type="button" class="voice-item${state.filters.voiceActor === name ? ' is-active' : ''}" data-voice="${esc(name)}" aria-pressed="${state.filters.voiceActor === name}">
        <span class="voice-avatar" style="--av1:${av[0]};--av2:${av[1]}">${esc(firstGlyph(name))}</span>
        <span class="voice-name">${esc(name)}</span>
        <span class="voice-count">${count}</span>
      </button>`;
    }).join('');
    $('voiceEmpty').hidden = voices.length > 0;

    const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'));
    $('tagList').innerHTML = tags.map(([tag, count]) => {
      const active = state.filters.tags.has(tag);
      return `<button type="button" class="tag-pill${active ? ' is-active' : ''}" data-tag="${esc(tag)}" aria-pressed="${active}" title="${esc(tag)} · ${count} 条">${esc(tag)}</button>`;
    }).join('');
    $('tagEmpty').hidden = tags.length > 0;
    $('clearTagsBtn').hidden = state.filters.tags.size === 0;

    const datalist = $('cvSuggestions');
    if (datalist) {
      datalist.innerHTML = voices.map(([name]) => `<option value="${esc(name)}"></option>`).join('');
    }
  }

  function renderActiveFilters() {
    const f = state.filters;
    const holder = $('activeFilters');
    const chips = [];
    if (f.query.trim()) chips.push({ key: 'query', value: '', label: `搜索 “${f.query.trim()}”` });
    if (f.voiceActor) chips.push({ key: 'voiceActor', value: '', label: `声优 · ${f.voiceActor}` });
    for (const tag of f.tags) chips.push({ key: 'tag', value: tag, label: `标签 · ${tag}` });
    if (f.favorite) chips.push({ key: 'favorite', value: '', label: '我的收藏' });
    if (!chips.length) { holder.innerHTML = ''; return; }
    holder.innerHTML = chips.map((chip) => (
      `<span class="filter-chip"><span>${esc(chip.label)}</span><button type="button" data-clear-filter="${chip.key}" data-value="${esc(chip.value)}" aria-label="移除筛选 ${esc(chip.label)}">${icon('x')}</button></span>`
    )).join('') + (chips.length > 1 ? `<button type="button" class="clear-filters-link" data-clear-filter="all">清除全部</button>` : '');
  }

  function renderFilterHeader(list) {
    const f = state.filters;
    let title = '全部音频';
    if (f.query.trim() && !f.voiceActor && !f.tags.size && !f.favorite) title = '搜索结果';
    else if (f.voiceActor && !f.tags.size && !f.favorite && !f.query.trim()) title = `声优 · ${f.voiceActor}`;
    else if (f.tags.size && !f.voiceActor && !f.favorite && !f.query.trim()) {
      const tags = [...f.tags];
      title = tags.length === 1 ? `标签 · ${tags[0]}` : `标签 · ${tags[0]} +${tags.length - 1}`;
    } else if (f.favorite && !f.voiceActor && !f.tags.size && !f.query.trim()) title = '我的收藏';
    else if (filtersActive()) title = '筛选结果';
    $('filterTitle').textContent = title;
    $('libraryEyebrow').textContent = filtersActive() ? 'ASMR · FILTERED' : 'ASMR LIBRARY';
    const total = list.reduce((sum, t) => sum + (Number(t.duration) || 0), 0);
    $('filterMeta').textContent = filtersActive()
      ? `显示 ${list.length} / ${state.tracks.length} 条音频 · ${U.formatTotalDuration(total)}`
      : `共 ${list.length} 条音频 · ${U.formatTotalDuration(total)}`;
  }

  function trackCardHTML(track) {
    const palette = coverPaletteFor(track);
    const tags = track.tags || [];
    const subs = getSubs(track.id);
    const current = state.currentId === track.id;
    const classes = ['track-card'];
    if (current) classes.push('is-current');
    if (current && state.isPlaying) classes.push('is-playing');
    if (state.selected.has(track.id)) classes.push('is-selected');
    if (track.favorite) classes.push('is-favorite');
    const playLabel = current && state.isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`;
    const tagHtml = tags.slice(0, 3).map((tag) => `<button type="button" class="tag-chip" data-action="tag" data-tag="${esc(tag)}" title="筛选标签：${esc(tag)}">${esc(tag)}</button>`).join('')
      + (tags.length > 3 ? `<span class="tag-more">+${tags.length - 3}</span>` : '');
    const coverImg = track.hasCover ? `<img class="cover-img" data-cover="${esc(track.id)}" alt="" loading="lazy">` : '';
    return `<article class="${classes.join(' ')}" data-id="${esc(track.id)}">
      <button type="button" class="card-cover cover" data-action="play" style="--c1:${palette[0]};--c2:${palette[1]}" aria-label="${esc(playLabel)}">
        ${coverPlaceholderHTML(track)}
        ${coverImg}
        <span class="cover-check" aria-hidden="true">${icon('check')}</span>
        <span class="card-hover" aria-hidden="true">${icon('play', 'icon-play')}${icon('pause', 'icon-pause')}</span>
      </button>
      <div class="card-info">
        <button type="button" class="card-title" data-action="open" title="播放并查看字幕">${esc(track.title)}</button>
        <div class="card-meta">
          <button type="button" class="card-cv${track.voiceActor ? '' : ' is-unset'}" data-action="cv" title="${track.voiceActor ? '筛选声优：' + esc(track.voiceActor) : '未分类声优'}">${esc(track.voiceActor || '未分类声优')}</button>
          ${subs.length ? `<span class="card-sub-indicator" title="${subs.length} 条字幕">${icon('captions')}</span>` : ''}
          <span class="duration">${U.formatTime(track.duration)}</span>
        </div>
        <div class="card-tags">${tagHtml}</div>
      </div>
      <button type="button" class="card-fav${track.favorite ? ' is-fav' : ''}" data-action="fav" aria-label="${track.favorite ? '取消收藏' : '收藏'} ${esc(track.title)}" aria-pressed="${!!track.favorite}">${icon('heart')}</button>
      <button type="button" class="card-menu" data-action="menu" aria-label="更多操作：${esc(track.title)}">${icon('more')}</button>
    </article>`;
  }

  function renderTracks() {
    const container = $('trackContainer');
    const head = document.querySelector('.content-head');
    const toolbar = document.querySelector('.toolbar');
    const empty = state.tracks.length === 0;
    if (head) head.hidden = empty;
    if (toolbar) toolbar.hidden = empty;
    $('emptyState').hidden = !empty;
    if (empty) {
      $('noResults').hidden = true;
      container.hidden = true;
      container.innerHTML = '';
      renderActiveFilters();
      updateSelectionUI();
      return;
    }

    $('emptyState').hidden = true;
    const list = visibleTracks();
    renderFilterHeader(list);
    renderActiveFilters();
    $('noResults').hidden = list.length > 0;
    container.hidden = list.length === 0;
    container.className = 'track-container view-' + state.view;
    if (list.length === 0) {
      container.innerHTML = '';
    } else {
      container.innerHTML = list.map(trackCardHTML).join('');
      hydrateCovers(container);
    }
    $('playAllBtn').disabled = list.length === 0;
    $('shuffleBtn').disabled = list.length === 0;
    $('manageBtn').disabled = state.tracks.length === 0;
    updateSelectionUI();
  }

  function syncCardState(id) {
    const track = getTrack(id);
    const card = Array.from($('trackContainer').children).find((el) => el.dataset.id === id);
    if (!track || !card) return;
    const current = state.currentId === id;
    card.classList.toggle('is-current', current);
    card.classList.toggle('is-playing', current && state.isPlaying);
    card.classList.toggle('is-selected', state.selected.has(id));
    card.classList.toggle('is-favorite', !!track.favorite);
    const fav = card.querySelector('.card-fav');
    if (fav) {
      fav.classList.toggle('is-fav', !!track.favorite);
      fav.setAttribute('aria-pressed', track.favorite ? 'true' : 'false');
      fav.setAttribute('aria-label', `${track.favorite ? '取消收藏' : '收藏'} ${track.title}`);
    }
    const cover = card.querySelector('.card-cover');
    if (cover) cover.setAttribute('aria-label', current && state.isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`);
  }

  function syncCardStates() {
    for (const card of Array.from($('trackContainer').children)) syncCardState(card.dataset.id);
  }

  function updateSelectionOffset() {
    const mini = $('miniPlayer');
    const miniHeight = mini && !mini.hidden ? mini.getBoundingClientRect().height : 0;
    document.documentElement.style.setProperty('--selection-bottom', `${miniHeight > 0 ? Math.round(miniHeight) + 14 : 16}px`);
  }

  function updateSelectionUI() {
    const bar = $('selectionBar');
    const manage = $('manageBtn');
    document.body.classList.toggle('selecting', state.selecting);
    if (manage) {
      const label = manage.querySelector('.btn-text');
      if (label) label.textContent = state.selecting ? '完成' : '管理';
      manage.setAttribute('aria-label', state.selecting ? '完成批量管理' : '批量管理');
      manage.setAttribute('aria-pressed', state.selecting ? 'true' : 'false');
    }
    if (!state.selecting) {
      bar.hidden = true;
      updateSelectionOffset();
      return;
    }
    for (const id of [...state.selected]) {
      if (!getTrack(id)) state.selected.delete(id);
    }
    bar.hidden = false;
    $('selectionCount').textContent = `已选择 ${state.selected.size} 项`;
    const none = state.selected.size === 0;
    $('batchEditBtn').disabled = none;
    $('batchFavBtn').disabled = none;
    $('batchDeleteBtn').disabled = none;
    const picked = [...state.selected].map(getTrack).filter(Boolean);
    const allFav = picked.length > 0 && picked.every((t) => t.favorite);
    const favLabel = $('batchFavBtn').querySelector('span');
    if (favLabel) favLabel.textContent = allFav ? '取消收藏' : '收藏';
    $('batchFavBtn').setAttribute('aria-label', allFav ? '取消收藏所选音频' : '收藏所选音频');
    updateSelectionOffset();
  }

  function enterSelectionMode() {
    if (!state.tracks.length) { showToast('先导入音频，再开始管理'); return; }
    state.selecting = true;
    state.selected.clear();
    updateSelectionUI();
    syncCardStates();
  }

  function exitSelectionMode() {
    if (!state.selecting) return;
    state.selecting = false;
    state.selected.clear();
    updateSelectionUI();
    syncCardStates();
  }

  function toggleSelect(id) {
    if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    syncCardState(id);
    updateSelectionUI();
  }

  function miniCueText() {
    if (!state.currentId) return '';
    const subs = getSubs(state.currentId);
    if (!subs.length) return '暂无字幕';
    if (state.cueLoading) return '正在加载字幕…';
    if (!state.cues.length) return state.activeSubId ? '暂无字幕' : '正在加载字幕…';
    if (state.cueIndex >= 0 && state.cues[state.cueIndex]) {
      return state.cues[state.cueIndex].text.replace(/\s*\n+\s*/g, ' / ');
    }
    return '♪';
  }

  function paintProgress(el, ratio) {
    if (!el) return;
    const safe = U.clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1);
    el.value = String(Math.round(safe * 1000));
    el.style.setProperty('--fill', `${(safe * 100).toFixed(2)}%`);
  }

  function updateProgressUI() {
    const track = currentTrack();
    if (!track) return;
    let dur = 0;
    if (Number.isFinite(audio.duration) && audio.duration > 0) dur = audio.duration;
    else if (Number.isFinite(state.duration) && state.duration > 0) dur = state.duration;
    else dur = Number(track.duration) || 0;
    const t = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    state.currentTime = t;
    if (state.seeking) return;
    const ratio = dur > 0 ? U.clamp(t / dur, 0, 1) : 0;
    paintProgress($('stageProgress'), ratio);
    paintProgress($('miniProgress'), ratio);
    $('stageCurTime').textContent = U.formatTime(t);
    $('stageDurTime').textContent = U.formatTime(dur);
  }

  function renderMini() {
    const track = currentTrack();
    const mini = $('miniPlayer');
    if (!track) {
      mini.hidden = true;
      mini.classList.remove('is-playing');
      document.documentElement.style.setProperty('--selection-bottom', '16px');
      return;
    }
    mini.hidden = false;
    $('miniTitle').textContent = track.title;
    $('miniCv').textContent = track.voiceActor || '';
    $('miniCue').textContent = miniCueText();
    $('miniOpenBtn').setAttribute('aria-label', `打开正在播放：${track.title}`);
    $('miniCoverBtn').setAttribute('aria-label', `打开正在播放：${track.title}`);
    setCoverElement($('miniCoverBtn'), $('miniCoverImg'), track, $('miniCoverGlyph'));
    mini.classList.toggle('is-playing', state.isPlaying);
    updateProgressUI();
    updateSelectionOffset();
  }

  function applyStageModeLabel() {
    const label = $('stageModeLabel');
    if (!label) return;
    label.textContent = state.stageMode === 'transcript' ? '专注模式' : '字幕列表';
    $('stageModeBtn').setAttribute('aria-label', state.stageMode === 'transcript' ? '切换到专注字幕模式' : '切换到字幕列表');
  }

  function renderSubtitleSelect() {
    const track = currentTrack();
    const select = $('stageSubSelect');
    if (!track) return;
    const subs = getSubs(track.id);
    if (!subs.length) {
      select.innerHTML = '<option value="">无字幕</option>';
      select.disabled = true;
      select.value = '';
      return;
    }
    const baseLabels = subs.map(subBaseLabel);
    const counts = new Map();
    for (const label of baseLabels) counts.set(label, (counts.get(label) || 0) + 1);
    select.innerHTML = subs.map((sub, i) => {
      let label = baseLabels[i];
      if (counts.get(label) > 1) label += ` · ${sub.name.replace(/\.[^.]+$/, '')}`;
      return `<option value="${esc(sub.id)}">${esc(label)}</option>`;
    }).join('');
    select.disabled = false;
    select.value = state.activeSubId || track.defaultSubId || subs[0].id;
  }

  function updateStageFavoriteButton() {
    const track = currentTrack();
    const btn = $('stageFavBtn');
    if (!btn) return;
    const on = !!(track && track.favorite);
    btn.classList.toggle('is-fav', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? '取消收藏' : '收藏');
    btn.title = on ? '取消收藏' : '收藏';
  }

  function renderStageMeta() {
    const track = currentTrack();
    if (!track) return;
    $('stageTitle').textContent = track.title;
    $('stageCv').textContent = track.voiceActor || '未分类声优';
    $('stageTags').innerHTML = (track.tags || []).map((tag) => (
      `<button type="button" class="stage-tag" data-stage-tag="${esc(tag)}">${esc(tag)}</button>`
    )).join('');
    setCoverElement($('stageCover'), $('stageCoverImg'), track, $('stageCoverGlyph'));
    setStageGlow(track);
    renderSubtitleSelect();
    updateStageFavoriteButton();
    $('stageSpeed').value = String(state.speed);
    const loop = $('stageLoopBtn');
    loop.setAttribute('aria-pressed', state.loopLine ? 'true' : 'false');
    loop.classList.toggle('is-on', state.loopLine);
    $('stage').classList.toggle('is-playing', state.isPlaying);
    applyStageModeLabel();
    updateProgressUI();
  }

  function ensureTranscript() {
    const container = $('stageTranscript');
    if (state.transcriptSubId === state.activeSubId && state.transcriptCount === state.cues.length) return;
    const frag = document.createDocumentFragment();
    state.cues.forEach((cue, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cue-row';
      btn.dataset.cue = String(index);
      btn.title = '点击跳转到这句字幕';
      const time = document.createElement('span');
      time.className = 'cue-time';
      time.textContent = U.formatTime(cue.start);
      const text = document.createElement('span');
      text.textContent = cue.text;
      btn.append(time, text);
      frag.appendChild(btn);
    });
    container.replaceChildren(frag);
    state.transcriptSubId = state.activeSubId;
    state.transcriptCount = state.cues.length;
  }

  function updateTranscriptActive(scroll) {
    const container = $('stageTranscript');
    const rows = container.children;
    const active = state.cueIndex;
    let activeRow = null;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const on = Number(row.dataset.cue) === active;
      row.classList.toggle('is-active', on);
      if (on) activeRow = row;
    }
    if (scroll && activeRow) {
      const cRect = container.getBoundingClientRect();
      const aRect = activeRow.getBoundingClientRect();
      const target = container.scrollTop + (aRect.top - cRect.top) - container.clientHeight / 2 + aRect.height / 2;
      container.scrollTo({ top: target, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    }
  }

  function updateFocusTexts() {
    const cues = state.cues;
    if (!cues.length) return;
    const idx = state.cueIndex;
    const currentEl = $('lyricsCurrent');
    const activeCue = idx >= 0 ? cues[idx] : null;
    $('lyricsPrev').textContent = idx > 0 ? cues[idx - 1].text : '';
    currentEl.textContent = activeCue ? activeCue.text : '';
    let nextCue = null;
    if (idx >= 0) nextCue = cues[idx + 1] || null;
    else {
      const upcoming = Sub.findUpcomingIndex(cues, audio.currentTime || 0);
      if (upcoming >= 0) nextCue = cues[upcoming];
    }
    $('lyricsNext').textContent = nextCue ? nextCue.text : '';
    currentEl.classList.toggle('is-long', !!activeCue && activeCue.text.length > 42 && activeCue.text.length <= 90);
    currentEl.classList.toggle('is-xlong', !!activeCue && activeCue.text.length > 90);
    currentEl.classList.toggle('is-replayable', !!activeCue);
    currentEl.title = activeCue ? '点击重播这句' : '';
    if (state.lastFocusCue !== idx) {
      currentEl.scrollTop = 0;
      state.lastFocusCue = idx;
    }
  }

  function updateStageCueUI(scroll) {
    if (!state.cues.length) return;
    updateFocusTexts();
    if (state.stageMode === 'transcript') {
      ensureTranscript();
      updateTranscriptActive(scroll);
    }
  }

  function renderStageLyrics() {
    const track = currentTrack();
    if (!track) return;
    const subs = getSubs(track.id);
    const ready = !!state.activeSubId;
    const hasCues = ready && state.cues.length > 0;
    const focus = $('stageFocus');
    const transcript = $('stageTranscript');
    const noSub = $('stageNoSub');

    if (!subs.length || (ready && !hasCues && !state.cueLoading)) {
      focus.hidden = true;
      transcript.hidden = true;
      noSub.hidden = false;
      return;
    }
    noSub.hidden = true;

    // Subtitle metadata exists but the cues are still being read from IndexedDB.
    if (!hasCues) {
      focus.hidden = false;
      transcript.hidden = true;
      $('lyricsPrev').textContent = '';
      $('lyricsNext').textContent = '';
      const currentEl = $('lyricsCurrent');
      currentEl.classList.remove('is-long', 'is-xlong', 'is-replayable');
      currentEl.textContent = '';
      state.lastFocusCue = -2;
      return;
    }

    if (state.stageMode === 'transcript') {
      focus.hidden = true;
      transcript.hidden = false;
      ensureTranscript();
      updateTranscriptActive(true);
    } else {
      focus.hidden = false;
      transcript.hidden = true;
      updateFocusTexts();
    }
  }

  function updateCueUI() {
    if (!state.currentId) return;
    $('miniCue').textContent = miniCueText();
    if (state.stageOpen) updateStageCueUI(false);
  }

  function updatePlayStateUI() {
    const playing = !!state.isPlaying;
    $('miniPlayer').classList.toggle('is-playing', playing);
    $('stage').classList.toggle('is-playing', playing);
    const label = playing ? '暂停' : '播放';
    for (const id of ['miniPlayBtn', 'stagePlayBtn']) {
      const btn = $(id);
      if (!btn) continue;
      btn.setAttribute('aria-label', label);
      btn.title = '播放 / 暂停';
    }
    syncCardStates();
    syncNativePlayback();
    try {
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    } catch (_) { /* ignore */ }
  }

  // -------------------------------------------------------------------------
  // Subtitle records
  // -------------------------------------------------------------------------
  async function addSubtitleRecord(track, data, activation) {
    const subs = state.subsByTrack.get(track.id) || [];
    const source = data.source || 'external';
    if (source !== 'embedded' && subs.some((s) => s.source !== 'embedded' && s.name === data.name && s.format === data.format)) {
      return null;
    }
    const currentDefault = subs.find((s) => s.id === track.defaultSubId) || null;
    const sub = {
      id: U.uid('sub'),
      trackId: track.id,
      name: data.name || '字幕',
      format: data.format,
      label: data.label || '',
      cueCount: data.cues.length,
      source,
      addedAt: Date.now(),
    };
    await state.db.put('subs', sub);
    await state.db.put('subData', { id: sub.id, cues: data.cues });
    cacheCues(sub.id, data.cues);
    subs.push(sub);
    state.subsByTrack.set(track.id, subs);

    let nextDefault = null;
    if (!track.defaultSubId || !subs.some((s) => s.id === track.defaultSubId)) nextDefault = sub.id;
    else if (activation === 'force') nextDefault = sub.id;
    else if (activation === 'auto' && sub.source === 'external' && currentDefault && currentDefault.source === 'embedded') nextDefault = sub.id;
    if (nextDefault) {
      track.defaultSubId = nextDefault;
      await state.db.put('tracks', track);
    }
    return sub;
  }

  async function readSubtitleFile(file) {
    const buffer = await file.arrayBuffer();
    const text = U.decodeTextBuffer(buffer, file.name);
    return parseSubtitleText(text, file.name);
  }

  async function importSubtitleForTrack(track, file) {
    try {
      const { format, cues } = await readSubtitleFile(file);
      if (!cues.length) return 'invalid';
      if (getSubs(track.id).some((s) => s.source !== 'embedded' && s.name === file.name && s.format === format)) return 'duplicate';
      const added = await addSubtitleRecord(track, {
        name: file.name,
        format,
        cues,
        label: U.inferLangLabel(file.name) || '',
        source: 'external',
      }, 'auto');
      return added ? 'added' : 'duplicate';
    } catch (err) {
      console.warn('[VoiceShelf] subtitle import failed', file && file.name, err);
      return 'error';
    }
  }

  async function deleteSubtitleRecord(trackId, subId) {
    const track = getTrack(trackId);
    if (!track) return;
    const subs = getSubs(trackId);
    const idx = subs.findIndex((s) => s.id === subId);
    if (idx < 0) return;
    try {
      await state.db.del('subs', subId);
      await state.db.del('subData', subId);
    } catch (err) {
      console.warn('[VoiceShelf] subtitle delete failed', err);
    }
    state.subCache.delete(subId);
    subs.splice(idx, 1);
    if (track.defaultSubId === subId) {
      track.defaultSubId = subs.length ? subs[0].id : null;
      try { await state.db.put('tracks', track); } catch (err) { console.warn(err); }
    }
    if (state.activeSubId === subId) state.activeSubId = null;
    if (state.currentId === trackId) {
      await loadCuesForActiveSub();
      renderMini();
      if (state.stageOpen) renderStageMeta();
    }
    if (state.subTargetId === trackId) renderSubsDialog();
    renderSidebar();
    renderTracks();
  }

  async function loadCuesForActiveSub() {
    const track = currentTrack();
    const seq = ++state.cueSeq;
    if (!track) {
      state.cueLoading = false;
      state.activeSubId = null;
      state.cues = [];
      state.cueIndex = -1;
      state.loopCueIndex = null;
      return;
    }
    const subs = getSubs(track.id);
    if (!subs.length) {
      state.cueLoading = false;
      state.activeSubId = null;
      state.cues = [];
      state.cueIndex = -1;
      state.loopCueIndex = null;
      renderSubtitleSelect();
      $('miniCue').textContent = miniCueText();
      if (state.stageOpen) renderStageLyrics();
      return;
    }
    const sub = subs.find((s) => s.id === track.defaultSubId) || subs[0];
    if (track.defaultSubId !== sub.id) {
      track.defaultSubId = sub.id;
      state.db.put('tracks', track).catch(() => {});
    }
    state.cueLoading = true;
    state.activeSubId = null;
    state.cues = [];
    state.cueIndex = -1;
    state.loopCueIndex = null;
    state.transcriptSubId = null;
    state.transcriptCount = -1;
    renderSubtitleSelect();
    $('miniCue').textContent = miniCueText();
    if (state.stageOpen) renderStageLyrics();

    let cues = state.subCache.get(sub.id);
    if (!cues) {
      try {
        const rec = await state.db.get('subData', sub.id);
        cues = rec && Array.isArray(rec.cues) ? rec.cues : [];
        if (rec) cacheCues(sub.id, cues);
      } catch (err) {
        console.warn('[VoiceShelf] subtitle read failed', err);
        cues = [];
      }
    }
    if (seq !== state.cueSeq || state.currentId !== track.id) return;

    state.cueLoading = false;
    state.activeSubId = sub.id;
    state.cues = cues;
    state.cueIndex = Sub.findCueIndex(cues, Number.isFinite(audio.currentTime) ? audio.currentTime : 0);
    state.loopCueIndex = state.loopLine ? state.cueIndex : null;
    renderSubtitleSelect();
    $('miniCue').textContent = miniCueText();
    if (state.stageOpen) renderStageLyrics();
  }

  async function selectSubtitle(subId) {
    const track = currentTrack();
    if (!track) return;
    if (!getSubs(track.id).some((s) => s.id === subId)) return;
    if (track.defaultSubId !== subId) {
      track.defaultSubId = subId;
      try { await state.db.put('tracks', track); } catch (err) { console.warn(err); }
    }
    await loadCuesForActiveSub();
    if (state.subTargetId === track.id) renderSubsDialog();
  }

  async function setSubtitleDefaultForTrack(trackId, subId) {
    const track = getTrack(trackId);
    if (!track) return;
    if (!getSubs(trackId).some((s) => s.id === subId)) return;
    if (track.defaultSubId === subId) return;
    track.defaultSubId = subId;
    try { await state.db.put('tracks', track); } catch (err) { console.warn(err); }
    if (state.currentId === trackId) {
      await loadCuesForActiveSub();
      renderMini();
      if (state.stageOpen) renderStageMeta();
    }
    renderSubsDialog();
  }

  function requestDeleteSubtitle(trackId, subId) {
    const sub = getSubMeta(trackId, subId);
    if (!sub) return;
    const track = getTrack(trackId);
    openConfirm({
      title: '删除字幕',
      text: `确定删除字幕「${sub.name}」吗？这只删除播放器里的字幕副本，不会影响原始文件。`,
      okText: '删除字幕',
      onOk: async () => {
        await deleteSubtitleRecord(trackId, subId);
        if (track) showToast(`已删除字幕「${sub.name}」`);
      },
    });
  }

  async function attachSubtitleFilesToTrack(trackId, files) {
    const track = getTrack(trackId);
    if (!track) return;
    let added = 0;
    let duplicate = 0;
    let failed = 0;
    for (const file of files) {
      if (!U.isSubtitleFile(file)) { failed++; continue; }
      const result = await importSubtitleForTrack(track, file);
      if (result === 'added') added++;
      else if (result === 'duplicate') duplicate++;
      else failed++;
    }
    if (added > 0) {
      if (state.currentId === trackId) await loadCuesForActiveSub();
      renderSubsDialog();
      renderSidebar();
      renderTracks();
      renderMini();
      if (state.stageOpen) renderStageMeta();
      const bits = [`已添加 ${added} 条字幕`];
      if (duplicate) bits.push(`跳过 ${duplicate} 条重复字幕`);
      if (failed) bits.push(`${failed} 个文件无法解析`);
      showToast(bits.join('，'));
    } else if (duplicate) {
      showToast('选中的字幕已经在这个音频里了');
    } else {
      showToast('没有可用的 VTT / LRC 字幕（文件为空或时间轴无法识别）', { type: 'error', timeout: 5000 });
    }
  }

  function renderSubsDialog() {
    const track = getTrack(state.subTargetId);
    if (!track) return;
    $('subsTrackName').textContent = track.title;
    const subs = getSubs(track.id);
    const defaultId = subs.some((s) => s.id === track.defaultSubId) ? track.defaultSubId : (subs[0] && subs[0].id);
    $('subsList').innerHTML = subs.map((sub) => {
      const isDefault = sub.id === defaultId;
      return `<div class="sub-row${isDefault ? ' is-default' : ''}" data-sub-id="${esc(sub.id)}">
        <button type="button" class="sub-radio" data-sub-action="default" aria-label="设为默认字幕" aria-pressed="${isDefault}" title="设为默认字幕">${icon('check')}</button>
        <div class="sub-main">
          <span class="sub-title">${esc(subBaseLabel(sub))}</span>
          <span class="sub-file">${esc(sub.name)} · ${Number(sub.cueCount) || 0} 句</span>
        </div>
        <button type="button" class="sub-del" data-sub-action="delete" aria-label="删除字幕" title="删除字幕">${icon('trash')}</button>
      </div>`;
    }).join('');
    $('subsEmpty').hidden = subs.length > 0;
  }

  function openSubsDialog(trackId) {
    const track = getTrack(trackId);
    if (!track) return;
    state.subTargetId = trackId;
    renderSubsDialog();
    openModal($('subsDialog'));
  }

  // -------------------------------------------------------------------------
  // Edit / batch / actions / settings dialogs
  // -------------------------------------------------------------------------
  function openEditDialog(trackId) {
    const track = getTrack(trackId);
    if (!track) return;
    state.editTrackId = trackId;
    $('editDialogTitle').textContent = '编辑信息';
    $('editTitleInput').value = track.title;
    $('editCvInput').value = track.voiceActor || '';
    $('editTagsInput').value = (track.tags || []).join(', ');
    $('editFileInfo').textContent = `${track.audioName} · ${U.humanSize(track.audioSize)} · ${getSubs(trackId).length} 条字幕 · 导入于 ${U.formatDate(track.addedAt)}`;
    openModal($('editDialog'));
    setTimeout(() => { try { $('editTitleInput').focus(); $('editTitleInput').select(); } catch (_) { /* ignore */ } }, 40);
  }

  function openBatchDialog() {
    if (!state.selected.size) { showToast('先选择要编辑的音频'); return; }
    $('batchCountText').textContent = `将对已选择的 ${state.selected.size} 项应用以下修改`;
    $('batchCvInput').value = '';
    $('batchTagsInput').value = '';
    openModal($('batchDialog'));
  }

  function openActionsDialog(trackId) {
    const track = getTrack(trackId);
    if (!track) return;
    state.actionsTrackId = trackId;
    $('actionsTitle').textContent = track.title;
    const favText = $('actionFav').querySelector('span');
    if (favText) favText.textContent = track.favorite ? '取消收藏' : '收藏';
    openModal($('actionsDialog'));
  }

  function updateSettingsStorage() {
    const audioBytes = totalAudioBytes();
    $('settingsStorage').textContent = `共 ${state.tracks.length} 首音频 · ${totalSubCount()} 条字幕 · 音频文件占用 ${U.humanSize(audioBytes)}`;
    $('aboutVersion').textContent = APP_VERSION;
  }

  function openSettingsDialog() {
    updateSettingsStorage();
    applyDim();
    openModal($('settingsDialog'));
  }

  // -------------------------------------------------------------------------
  // Selection / batch operations
  // -------------------------------------------------------------------------
  async function applyBatchEdit() {
    const picked = [...state.selected].map(getTrack).filter(Boolean);
    if (!picked.length) { showToast('还没有选择音频'); return; }
    const voice = cleanVoiceActor($('batchCvInput').value);
    const newTags = U.splitTags($('batchTagsInput').value);
    if (!voice && !newTags.length) { showToast('请填写「设置为声优」或「追加标签」中的至少一项'); return; }
    for (const track of picked) {
      if (voice) track.voiceActor = voice;
      if (newTags.length) track.tags = U.dedupeTags([...(track.tags || []), ...newTags]);
    }
    try { await state.db.putMany('tracks', picked); } catch (err) {
      console.warn(err);
      showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), { type: 'error' });
      return;
    }
    closeModal($('batchDialog'));
    exitSelectionMode();
    renderSidebar();
    renderTracks();
    if (state.currentId) {
      await refreshCurrentTrackUI();
    }
    showToast(`已更新 ${picked.length} 首音频的分类`);
  }

  async function toggleBatchFavorite() {
    const picked = [...state.selected].map(getTrack).filter(Boolean);
    if (!picked.length) return;
    const allFav = picked.every((t) => t.favorite);
    const next = !allFav;
    for (const track of picked) track.favorite = next;
    try { await state.db.putMany('tracks', picked); } catch (err) { console.warn(err); }
    const leavesFavView = state.filters.favorite && !next;
    if (leavesFavView) exitSelectionMode();
    renderSidebar();
    if (state.filters.favorite) renderTracks();
    else {
      syncCardStates();
      updateSelectionUI();
    }
    if (state.currentId && picked.some((t) => t.id === state.currentId)) updateStageFavoriteButton();
    showToast(`${next ? '已收藏' : '已取消收藏'} ${picked.length} 首音频`);
  }

  function requestBatchDelete() {
    const count = state.selected.size;
    if (!count) return;
    openConfirm({
      title: '删除所选音频',
      text: `确定删除选中的 ${count} 首音频吗？它们的音频文件、封面与已导入的字幕副本都会从本机应用中移除，且无法恢复。原始文件不会被修改。`,
      okText: `删除 ${count} 首`,
      onOk: async () => {
        await deleteTracks([...state.selected]);
        exitSelectionMode();
        showToast(`已删除 ${count} 首音频`);
      },
    });
  }

  function requestDeleteTrack(trackId) {
    const track = getTrack(trackId);
    if (!track) return;
    openConfirm({
      title: '删除音频',
      text: `确定删除「${track.title}」吗？音频文件、封面与字幕副本都会从本机应用中移除，且无法恢复。原始文件不会被修改。`,
      okText: '删除音频',
      onOk: async () => {
        await deleteTracks([trackId]);
        showToast(`已删除「${track.title}」`);
      },
    });
  }

  function resetFilters(keepQuery) {
    const query = keepQuery ? state.filters.query : '';
    state.filters = { query, voiceActor: '', tags: new Set(), favorite: false };
    if (!keepQuery) setSearchValues('');
  }

  async function refreshCurrentTrackUI() {
    const track = currentTrack();
    if (!track) return;
    renderMini();
    renderStageMeta();
    if (state.stageOpen) renderStageLyrics();
    updateMediaSession();
  }

  async function deleteTracks(ids) {
    const wanted = new Set((ids || []).filter((id) => getTrack(id)));
    if (!wanted.size) return;
    const deletingCurrent = state.currentId ? wanted.has(state.currentId) : false;
    if (deletingCurrent) {
      resetPlaybackForRemoval();
    }
    for (const id of wanted) {
      const subs = getSubs(id);
      try {
        await state.db.del('tracks', id);
        for (const sub of subs) {
          await state.db.del('subs', sub.id);
          await state.db.del('subData', sub.id);
          state.subCache.delete(sub.id);
        }
        await state.db.del('blobs', 'audio:' + id);
        await state.db.del('blobs', 'cover:' + id);
      } catch (err) {
        console.warn('[VoiceShelf] delete partially failed', err);
      }
      dropCachedCover(id);
      state.subsByTrack.delete(id);
      state.selected.delete(id);
      state.tracks = state.tracks.filter((t) => t.id !== id);
    }
    state.queue = state.queue.filter((id) => wanted.has(id) ? false : !!getTrack(id));
    state.queueIndex = state.currentId ? state.queue.indexOf(state.currentId) : -1;
    if (state.subTargetId && wanted.has(state.subTargetId)) state.subTargetId = null;
    if (state.editTrackId && wanted.has(state.editTrackId)) state.editTrackId = null;
    if (state.actionsTrackId && wanted.has(state.actionsTrackId)) state.actionsTrackId = null;
    if (state.sleepTrackId && !getTrack(state.sleepTrackId)) clearSleep();
    if (!state.tracks.length) resetFilters(false);
    renderSidebar();
    renderTracks();
    if (deletingCurrent) {
      renderMini();
      updatePlayStateUI();
      if (state.stageOpen) closeStage();
    } else if (state.currentId) {
      renderMini();
      if (state.stageOpen) renderStageMeta();
    }
    if (state.selecting) updateSelectionUI();
  }

  async function clearAllData() {
    try {
      clearSleep();
      resetPlaybackForRemoval();
      revokeAllCoverUrls();
      await state.db.clearAll();
    } catch (err) {
      console.warn('[VoiceShelf] clear failed', err);
      showToast('清空失败：' + (err && err.message ? err.message : '未知错误'), { type: 'error' });
      return;
    }
    state.tracks = [];
    state.subsByTrack = new Map();
    state.subCache.clear();
    state.selected.clear();
    state.selecting = false;
    state.subTargetId = null;
    state.editTrackId = null;
    state.actionsTrackId = null;
    resetFilters(false);
    renderSidebar();
    renderTracks();
    renderMini();
    updatePlayStateUI();
    updateSettingsStorage();
    closeModal($('settingsDialog'));
    showToast('已清空本机书架数据');
  }

  // -------------------------------------------------------------------------
  // Playback engine
  // -------------------------------------------------------------------------
  function stopTick() {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }

  function startTick() {
    if (state.rafId) return;
    state.rafId = requestAnimationFrame(tick);
  }

  function tick() {
    state.rafId = 0;
    if (!state.isPlaying) return;
    updateProgressUI();
    if (state.loopLine && checkLoopLine()) {
      // checkLoopLine already moved the playhead and updated the active cue.
    } else {
      updateCueFromTime(audio.currentTime);
    }
    state.rafId = requestAnimationFrame(tick);
  }

  function cueEndTime(cue) {
    let end = Number(cue.end);
    if (!Number.isFinite(end) || end <= cue.start) {
      end = state.duration > cue.start ? state.duration : Infinity;
    }
    return end;
  }

  function checkLoopLine() {
    if (!state.loopLine || !state.cues.length) return false;
    const t = Number(audio.currentTime) || 0;
    if (state.loopCueIndex == null || state.loopCueIndex < 0 || state.loopCueIndex >= state.cues.length) {
      state.loopCueIndex = Sub.findCueIndex(state.cues, t);
      return false;
    }
    const cue = state.cues[state.loopCueIndex];
    if (!cue) { state.loopCueIndex = null; return false; }
    const end = cueEndTime(cue);
    if (cue.start < end - 0.05 && t >= end - 0.025) {
      audio.currentTime = cue.start;
      state.cueIndex = state.loopCueIndex;
      updateCueUI();
      return true;
    }
    if (t < cue.start - 0.2) {
      state.loopCueIndex = Sub.findCueIndex(state.cues, t);
    }
    return false;
  }

  function updateCueFromTime(time) {
    if (!state.cues.length) {
      if (state.cueIndex !== -1) {
        state.cueIndex = -1;
        updateCueUI();
      }
      return;
    }
    const idx = Sub.findCueIndex(state.cues, Number(time) || 0);
    if (idx !== state.cueIndex) {
      state.cueIndex = idx;
      updateCueUI();
    }
  }

  function handleAudioEnded() {
    if (state.sleepTrackId && state.sleepTrackId === state.currentId) {
      state.sleepTrackId = null;
      state.sleepEndsAt = 0;
      state.sleepMinutes = 0;
      if (sleepIntervalId) {
        clearInterval(sleepIntervalId);
        sleepIntervalId = 0;
      }
      state.isPlaying = false;
      stopTick();
      updatePlayStateUI();
      updateProgressUI();
      updateSleepUI();
      showToast('已按定时在音频结束时暂停');
      return;
    }
    if (state.loopLine && state.loopCueIndex != null && state.cues[state.loopCueIndex]) {
      const cue = state.cues[state.loopCueIndex];
      const end = cueEndTime(cue);
      if (cue.start < end - 0.05 && end >= state.duration - 0.4) {
        audio.currentTime = cue.start;
        const p = audio.play();
        if (p && p.catch) p.catch(() => {});
        return;
      }
    }
    const queue = state.queue.filter((id) => !!getTrack(id));
    const idx = queue.indexOf(state.currentId);
    if (idx >= 0 && idx + 1 < queue.length) {
      state.queue = queue;
      state.queueIndex = idx;
      startTrack(queue[idx + 1], { autoplay: true });
      return;
    }
    state.isPlaying = false;
    stopTick();
    updatePlayStateUI();
    updateProgressUI();
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const track = currentTrack();
    try {
      if (!track) { navigator.mediaSession.metadata = null; return; }
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.voiceActor || 'Mimi',
        album: 'Mimi · 本地书架',
        artwork: [{ src: APP_ICON_URL, sizes: '512x512', type: 'image/png' }],
      });
      navigator.mediaSession.playbackState = state.isPlaying ? 'playing' : 'paused';
    } catch (_) { /* Media Session is an enhancement */ }
  }

  function setupMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safe = (name, fn) => {
      try { ms.setActionHandler(name, fn); } catch (_) { /* action unsupported */ }
    };
    safe('play', () => { if (state.currentId) { const p = audio.play(); if (p && p.catch) p.catch(() => {}); } });
    safe('pause', () => { audio.pause(); });
    safe('previoustrack', () => previousTrack());
    safe('nexttrack', () => nextTrack(true));
    safe('seekbackward', (details) => seekBy(-(details && details.seekOffset ? details.seekOffset : 10)));
    safe('seekforward', (details) => seekBy(details && details.seekOffset ? details.seekOffset : 10));
    safe('seekto', (details) => {
      if (details && details.seekTime != null) {
        const dur = currentDuration();
        if (dur > 0) {
          audio.currentTime = U.clamp(details.seekTime, 0, dur);
          updateProgressUI();
        }
      }
    });
  }

  function currentDuration() {
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    const track = currentTrack();
    return Number(track && track.duration) || 0;
  }

  function syncNativePlayback() {
    try {
      const bridge = window.VoiceShelfAndroid;
      if (bridge && typeof bridge.setPlaying === 'function') {
        const track = currentTrack();
        bridge.setPlaying(!!(state.isPlaying && track), track ? track.title : '');
      }
    } catch (err) {
      console.warn('[VoiceShelf] native bridge error', err);
    }
  }

  function resetPlaybackForRemoval() {
    ++state.loadSeq;
    ++state.cueSeq;
    stopTick();
    try { audio.pause(); } catch (_) { /* ignore */ }
    try { audio.removeAttribute('src'); audio.load(); } catch (_) { /* ignore */ }
    if (state.currentObjectUrl) {
      try { URL.revokeObjectURL(state.currentObjectUrl); } catch (_) { /* ignore */ }
      state.currentObjectUrl = null;
    }
    state.currentId = null;
    state.isPlaying = false;
    state.queue = state.queue.filter((id) => !!getTrack(id));
    state.queueIndex = -1;
    state.cues = [];
    state.cueIndex = -1;
    state.activeSubId = null;
    state.cueLoading = false;
    state.loopCueIndex = null;
    state.duration = 0;
    state.currentTime = 0;
    state.seeking = false;
    state.playCountedFor = null;
    state.transcriptSubId = null;
    state.transcriptCount = -1;
    if (state.stageOpen) closeStage();
    renderMini();
    updatePlayStateUI();
  }

  async function startTrack(id, options) {
    const opts = options || {};
    const track = getTrack(id);
    if (!track) { showToast('这首音频已不在书架中'); return; }
    const seq = ++state.loadSeq;

    if (Array.isArray(opts.queue)) {
      state.queue = opts.queue.filter((qid) => !!getTrack(qid));
    } else if (!state.queue.includes(id) || !state.queue.length) {
      state.queue = visibleTracks().map((t) => t.id);
    }
    state.queue = [...new Set(state.queue.filter((qid) => !!getTrack(qid)))];
    if (!state.queue.includes(id)) state.queue.unshift(id);
    state.queueIndex = state.queue.indexOf(id);

    ++state.cueSeq;
    if (!audio.paused) audio.pause();
    stopTick();
    try { audio.removeAttribute('src'); audio.load(); } catch (_) { /* ignore */ }
    if (state.currentObjectUrl) {
      const old = state.currentObjectUrl;
      state.currentObjectUrl = null;
      try { URL.revokeObjectURL(old); } catch (_) { /* ignore */ }
    }

    state.currentId = id;
    if (state.sleepTrackId && state.sleepTrackId !== id) {
      state.sleepTrackId = null;
      updateSleepUI();
    }
    if (state.earBalance !== 0) ensureAudioGraph();
    state.isPlaying = false;
    state.duration = Number(track.duration) || 0;
    state.currentTime = 0;
    state.seeking = false;
    state.playCountedFor = null;
    state.cues = [];
    state.cueIndex = -1;
    state.activeSubId = null;
    state.loopCueIndex = null;
    state.cueLoading = getSubs(id).length > 0;
    state.transcriptSubId = null;
    state.transcriptCount = -1;
    state.lastFocusCue = undefined;

    renderMini();

    renderStageMeta();
    renderStageLyrics();
    syncCardStates();
    updatePlayStateUI();
    updateProgressUI();
    updateMediaSession();

    const cuesPromise = loadCuesForActiveSub();

    let rec = null;
    try {
      rec = await state.db.get('blobs', 'audio:' + id);
    } catch (err) {
      console.warn('[VoiceShelf] audio read failed', err);
    }
    if (seq !== state.loadSeq) return;
    if (!rec || !rec.blob) {
      showToast('找不到音频文件，可能已被移除，请重新导入。', { type: 'error', timeout: 5200 });
      if (state.currentId === id) {
        resetPlaybackForRemoval();
        renderTracks();
      }
      return;
    }
    const url = URL.createObjectURL(rec.blob);
    state.currentObjectUrl = url;
    audio.src = url;
    audio.load();
    audio.playbackRate = state.speed;
    audio.volume = state.volume;
    if (opts.autoplay !== false) {
      const p = audio.play();
      if (p && p.catch) {
        p.catch((err) => {
          if (err && err.name === 'AbortError') return;
          showToast('无法播放这首音频：' + (err && err.message ? err.message : '格式可能不受支持'), { type: 'error', timeout: 5000 });
        });
      }
    }
    if (opts.openStage) openStage();
    void cuesPromise;
  }

  function togglePlay() {
    if (!state.currentId) {
      const list = visibleTracks();
      if (!list.length) { showToast('还没有可播放的音频'); return; }
      startTrack(list[0].id, { queue: list.map((t) => t.id), autoplay: true });
      return;
    }
    if (audio.paused) {
      if (audio.ended) audio.currentTime = 0;
      const p = audio.play();
      if (p && p.catch) p.catch((err) => showToast('无法播放：' + (err && err.message ? err.message : '未知错误'), { type: 'error' }));
    } else {
      audio.pause();
    }
  }

  function nextTrack(manual) {
    if (!state.currentId) {
      if (manual) togglePlay();
      return;
    }
    let queue = state.queue.filter((qid) => !!getTrack(qid));
    if (!queue.length) queue = visibleTracks().map((t) => t.id);
    if (!queue.length) return;
    let idx = queue.indexOf(state.currentId);
    if (queue.length <= 1) { if (manual) audio.currentTime = 0; return; }
    if (idx < 0) { startTrack(queue[0], { queue, autoplay: true }); return; }
    let next = idx + 1;
    if (next >= queue.length) {
      if (!manual) return;
      next = 0;
    }
    startTrack(queue[next], { queue, autoplay: true });
  }

  function previousTrack() {
    if (!state.currentId) return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      updateProgressUI();
      return;
    }
    let queue = state.queue.filter((qid) => !!getTrack(qid));
    if (!queue.length) queue = visibleTracks().map((t) => t.id);
    if (!queue.length) return;
    if (queue.length <= 1) { audio.currentTime = 0; updateProgressUI(); return; }
    let idx = queue.indexOf(state.currentId);
    if (idx < 0) idx = 0;
    let prev = idx - 1;
    if (prev < 0) prev = queue.length - 1;
    if (prev === idx) { audio.currentTime = 0; return; }
    startTrack(queue[prev], { queue, autoplay: true });
  }

  function seekBy(delta) {
    const dur = currentDuration();
    if (!state.currentId || dur <= 0) return;
    audio.currentTime = U.clamp((Number(audio.currentTime) || 0) + delta, 0, dur);
    updateProgressUI();
  }

  function syncVolumeUI() {
    const slider = $('stageVolume');
    if (slider) slider.value = String(Math.round(state.volume * 100));
    const mute = $('stageMuteBtn');
    if (mute) {
      const muted = state.volume <= 0.0001;
      mute.setAttribute('aria-label', muted ? '取消静音' : '静音');
      mute.title = muted ? '取消静音' : '静音';
    }
  }

  function setVolume(value, persist) {
    const v = U.clamp(Number(value), 0, 1);
    if (!Number.isFinite(v)) return;
    state.volume = v;
    if (v > 0) state.lastVolume = v;
    audio.volume = v;
    if (persist !== false) writeSetting(SETTING.volume, String(v));
    syncVolumeUI();
  }

  function toggleMute() {
    if (state.volume > 0.0001) {
      state.lastVolume = state.volume;
      setVolume(0, true);
    } else {
      setVolume(state.lastVolume || 1, true);
    }
  }

  function setSpeed(value, persist) {
    const v = Number(value);
    if (!SPEEDS.includes(v)) return;
    state.speed = v;
    audio.playbackRate = v;
    const sel = $('stageSpeed');
    if (sel) sel.value = String(v);
    if (persist !== false) writeSetting(SETTING.speed, String(v));
  }

  function toggleLoopLine() {
    state.loopLine = !state.loopLine;
    if (state.loopLine) state.loopCueIndex = state.cueIndex >= 0 ? state.cueIndex : null;
    else state.loopCueIndex = null;
    writeSetting(SETTING.loopLine, state.loopLine ? '1' : '0');
    const btn = $('stageLoopBtn');
    btn.setAttribute('aria-pressed', state.loopLine ? 'true' : 'false');
    btn.classList.toggle('is-on', state.loopLine);
  }

  function jumpToCue(index) {
    const cue = state.cues[index];
    if (!cue) return;
    const dur = currentDuration();
    if (dur > 0) audio.currentTime = U.clamp(cue.start, 0, Math.max(0, dur - 0.02));
    else audio.currentTime = cue.start;
    if (state.loopLine) state.loopCueIndex = index;
    updateCueFromTime(cue.start);
    updateProgressUI();
    if (audio.paused) {
      const p = audio.play();
      if (p && p.catch) p.catch(() => {});
    }
  }

  function openStage() {
    if (!currentTrack()) { showToast('先选择一首音频'); return; }
    if (state.stageOpen) return;
    state.stageOpen = true;
    $('stage').hidden = false;
    document.body.classList.add('stage-open');
    renderStageMeta();
    renderStageLyrics();
    updateProgressUI();
    updatePlayStateUI();
    setTimeout(() => { try { $('stageCloseBtn').focus(); } catch (_) { /* ignore */ } }, 50);
  }

  function closeStage() {
    if (!state.stageOpen) return;
    state.stageOpen = false;
    $('stage').hidden = true;
    document.body.classList.remove('stage-open');
    if (currentTrack() && !$('miniPlayer').hidden) {
      try { $('miniOpenBtn').focus(); } catch (_) { /* ignore */ }
    }
  }

  function toggleStageMode() {
    state.stageMode = state.stageMode === 'focus' ? 'transcript' : 'focus';
    writeSetting(SETTING.stageMode, state.stageMode);
    applyStageModeLabel();
    renderStageLyrics();
    if (state.stageMode === 'transcript') updateTranscriptActive(true);
  }

  // -------------------------------------------------------------------------
  // Imports
  // -------------------------------------------------------------------------
  function probeDuration(file) {
    return new Promise((resolve) => {
      let settled = false;
      const url = URL.createObjectURL(file);
      const probe = document.createElement('audio');
      const finish = (duration) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { probe.removeAttribute('src'); probe.load(); } catch (_) { /* ignore */ }
        URL.revokeObjectURL(url);
        resolve(Number.isFinite(duration) && duration > 0 ? duration : 0);
      };
      const timer = setTimeout(() => finish(0), 15000);
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => finish(probe.duration);
      probe.onerror = () => finish(0);
      probe.src = url;
    });
  }

  function isQuotaError(err) {
    return !!err && (err.name === 'QuotaExceededError' || /quota/i.test(String(err.message || '')));
  }

  function importSummaryTitle(title, detail) {
    return title + (detail ? ` · ${detail}` : '');
  }

  async function importFiles(fileList) {
    if (state.importInProgress) { showToast('正在导入，请稍候…'); return; }
    const files = Array.from(fileList || []);
    const audioFiles = files.filter(U.isAudioFile);
    const subtitleFiles = files.filter(U.isSubtitleFile);
    const ignored = files.length - audioFiles.length - subtitleFiles.length;
    if (!audioFiles.length && !subtitleFiles.length) {
      showToast('没有找到可导入的音频或字幕。支持 MP3 / M4A / FLAC / WAV / OGG 与 VTT / LRC。', { type: 'error', timeout: 5600 });
      return;
    }
    state.importInProgress = true;
    const total = audioFiles.length + subtitleFiles.length;
    let processed = 0;
    showImportOverlay('准备导入…', '文件只会保存到这台设备');

    let audioAdded = 0, audioSkipped = 0, audioFailed = 0, embeddedAdded = 0;
    let subsAdded = 0, subsDuplicate = 0, subsInvalid = 0;
    const unmatched = [];
    const failedNames = [];
    let quotaHit = false;
    const baseTime = Date.now();
    const fingerprints = new Set(state.tracks.map(trackFingerprint));
    const touchedBySubs = new Set();
    const embeddedByTrack = new Set();

    try {
      for (let i = 0; i < audioFiles.length; i++) {
        const file = audioFiles[i];
        updateImportOverlay('正在整理音频', processed, total, file.name);
        const fp = fileFingerprint(file);
        if (fingerprints.has(fp)) {
          audioSkipped++;
          processed++;
          continue;
        }
        let id = null;
        let inserted = false;
        try {
          const meta = await Id3.parseId3(file);
          const nameInfo = U.stripCvFromFilename(file.name);
          const title = String(meta.title || nameInfo.title || U.stripExt(file.name) || '未命名音频').trim().slice(0, 160) || '未命名音频';
          const voiceActor = cleanVoiceActor(nameInfo.voiceActor || meta.cvTag || meta.artist || '');
          const tags = U.dedupeTags(meta.tags || []);
          const duration = await probeDuration(file);
          id = U.uid('tr');
          const track = {
            id,
            title,
            voiceActor,
            tags,
            album: meta.album || '',
            artist: meta.artist || '',
            audioName: file.name,
            audioType: file.type || '',
            audioSize: file.size,
            duration,
            favorite: false,
            addedAt: baseTime - i,
            playCount: 0,
            lastPlayedAt: 0,
            defaultSubId: null,
            hasCover: !!meta.coverBlob,
            sourceDir: U.dirOfRelative(file),
          };
          await state.db.put('blobs', { key: 'audio:' + id, blob: file });
          if (meta.coverBlob) await state.db.put('blobs', { key: 'cover:' + id, blob: meta.coverBlob });
          await state.db.put('tracks', track);
          inserted = true;
          state.tracks.push(track);
          state.subsByTrack.set(id, []);
          fingerprints.add(fp);
          audioAdded++;

          // Embedded USLT lyrics with a time axis become an "内嵌歌词" subtitle.
          if (meta.lyrics) {
            try {
              const parsed = parseSubtitleText(meta.lyrics, '');
              if (parsed.cues.length) {
                const sub = await addSubtitleRecord(track, {
                  name: '内嵌歌词', format: parsed.format, cues: parsed.cues, label: '', source: 'embedded',
                }, 'auto');
                if (sub) { embeddedAdded++; embeddedByTrack.add(track.id); }
              }
            } catch (err) {
              console.warn('[VoiceShelf] embedded lyrics skipped', err);
            }
          }
        } catch (err) {
          console.warn('[VoiceShelf] audio import failed', file.name, err);
          if (!inserted) {
            audioFailed++;
            failedNames.push(file.name);
            if (id) {
              state.db.del('blobs', 'audio:' + id).catch(() => {});
              state.db.del('blobs', 'cover:' + id).catch(() => {});
            }
          }
          if (isQuotaError(err)) {
            quotaHit = true;
            break;
          }
        }
        processed++;
        if (i % 3 === 0) await U.nextFrame();
      }

      if (!quotaHit) {
        for (let j = 0; j < subtitleFiles.length; j++) {
          const file = subtitleFiles[j];
          updateImportOverlay('正在匹配字幕', processed, total, file.name);
          const target = findTrackForSubtitle(file);
          if (!target) {
            unmatched.push(file.name);
          } else {
            const result = await importSubtitleForTrack(target, file);
            if (result === 'added') {
              subsAdded++;
              touchedBySubs.add(target.id);
            } else if (result === 'duplicate') subsDuplicate++;
            else subsInvalid++;
          }
          processed++;
          if (j % 4 === 0) await U.nextFrame();
        }
      }
    } catch (err) {
      console.error('[VoiceShelf] import failed', err);
      showToast('导入过程中出现错误：' + (err && err.message ? err.message : '未知错误'), { type: 'error', timeout: 6000 });
    } finally {
      state.importInProgress = false;
      hideImportOverlay();
    }

    if (audioAdded > 0) requestPersistentStorage();

    const currentWasTouched = !!(state.currentId && touchedBySubs.has(state.currentId));
    renderSidebar();
    renderTracks();
    if (state.currentId) {
      if (currentWasTouched) {
        await loadCuesForActiveSub();
      }
      renderMini();
      if (state.stageOpen) {
        renderStageMeta();
        if (currentWasTouched) renderStageLyrics();
      }
    } else {
      renderMini();
    }

    const bits = [];
    if (audioAdded) bits.push(`新增 ${audioAdded} 首音频`);
    if (subsAdded) bits.push(`匹配 ${subsAdded} 条字幕`);
    if (embeddedAdded) bits.push(`读取 ${embeddedAdded} 条内嵌歌词`);
    if (!bits.length) bits.push('没有新增内容');
    const notes = [];
    if (audioSkipped) notes.push(`跳过 ${audioSkipped} 个重复音频`);
    if (audioFailed) notes.push(`${audioFailed} 个音频读取失败`);
    if (subsDuplicate) notes.push(`跳过 ${subsDuplicate} 条重复字幕`);
    if (subsInvalid) notes.push(`${subsInvalid} 条字幕无法解析`);
    if (unmatched.length) notes.push(`${unmatched.length} 条字幕未找到同名音频`);
    if (ignored) notes.push(`忽略 ${ignored} 个不支持的文件`);
    let message = bits.join('，');
    if (notes.length) message += '；' + notes.join('，');
    if (unmatched.length) {
      const sample = unmatched.slice(0, 2).join('、') + (unmatched.length > 2 ? ' 等' : '');
      if (bits[0] !== '没有新增内容') message += `（${sample}）`;
    }
    if (audioAdded === 0 && subsAdded === 0 && embeddedAdded === 0 && (unmatched.length || audioFailed || audioSkipped || subsInvalid || subsDuplicate)) {
      message = '没有新增内容；' + notes.join('，');
    }
    if (quotaHit) message = '设备存储空间不足，导入提前停止。';
    showToast(message, { type: (quotaHit || audioFailed) ? 'error' : '', timeout: 6500 });
  }

  async function readDroppedEntry(entry, path) {
    const prefix = path || '';
    if (entry.isFile) {
      return await new Promise((resolve) => {
        entry.file((file) => {
          try { file._vsRelPath = prefix + file.name; } catch (_) { /* ignore */ }
          resolve(file);
        }, () => resolve(null));
      });
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      let all = [];
      while (true) {
        const batch = await new Promise((resolve) => reader.readEntries((entries) => resolve(entries || []), () => resolve([])));
        if (!batch.length) break;
        all = all.concat(batch);
      }
      const out = [];
      for (const child of all) {
        const nested = await readDroppedEntry(child, prefix + entry.name + '/');
        if (Array.isArray(nested)) out.push(...nested);
        else if (nested) out.push(nested);
      }
      return out;
    }
    return [];
  }

  async function collectDroppedFiles(dataTransfer) {
    if (!dataTransfer) return [];
    const items = Array.from(dataTransfer.items || []);
    const entries = items.map((item) => {
      try { return typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null; } catch (_) { return null; }
    }).filter(Boolean);
    if (!entries.length) return Array.from(dataTransfer.files || []);
    const out = [];
    for (const entry of entries) {
      const got = await readDroppedEntry(entry, '');
      if (Array.isArray(got)) out.push(...got);
      else if (got) out.push(got);
    }
    return out.length ? out : Array.from(dataTransfer.files || []);
  }

  // -------------------------------------------------------------------------
  // Search / drawer helpers and filter changes
  // -------------------------------------------------------------------------
  function updateSearchClear() {
    for (const [inputId, clearId] of [['searchInput', 'searchClear'], ['searchInputMobile', 'searchClearMobile']]) {
      const input = $(inputId);
      const clear = $(clearId);
      if (input && clear) clear.hidden = !input.value;
    }
  }

  function setSearchValues(value) {
    for (const id of ['searchInput', 'searchInputMobile']) {
      const input = $(id);
      if (input && input.value !== value) input.value = value;
    }
    updateSearchClear();
  }

  function onSearchInput(value, sourceId) {
    if (state.selecting) exitSelectionMode();
    state.filters.query = value;
    for (const id of ['searchInput', 'searchInputMobile']) {
      if (id === sourceId) continue;
      const input = $(id);
      if (input && input.value !== value) input.value = value;
    }
    updateSearchClear();
    if (typeof scheduleSearchRender === 'function') scheduleSearchRender();
  }

  function afterFilterChange(closeDrawer) {
    if (state.selecting) exitSelectionMode();
    if (closeDrawer && !desktopQuery.matches) closeSidebar();
    renderSidebar();
    renderTracks();
  }

  function isSidebarOpen() {
    return $('sidebar').classList.contains('is-open');
  }

  function openSidebar() {
    $('sidebar').classList.add('is-open');
    $('sidebarBackdrop').hidden = false;
    $('menuBtn').setAttribute('aria-expanded', 'true');
    setTimeout(() => { try { $('sidebarCloseBtn').focus(); } catch (_) { /* ignore */ } }, 50);
  }

  function closeSidebar() {
    if (!isSidebarOpen()) return;
    $('sidebar').classList.remove('is-open');
    $('sidebarBackdrop').hidden = true;
    $('menuBtn').setAttribute('aria-expanded', 'false');
  }

  function showMobileSearch() {
    $('mobileSearch').hidden = false;
    $('mobileSearchBtn').setAttribute('aria-expanded', 'true');
    setTimeout(() => { try { $('searchInputMobile').focus(); } catch (_) { /* ignore */ } }, 30);
  }

  function hideMobileSearch() {
    $('mobileSearch').hidden = true;
    $('mobileSearchBtn').setAttribute('aria-expanded', 'false');
  }

  function focusSearch() {
    if (desktopQuery.matches) {
      try { $('searchInput').focus(); } catch (_) { /* ignore */ }
    } else {
      showMobileSearch();
    }
  }

  function browseByTag(tag) {
    if (state.stageOpen) closeStage();
    resetFilters(false);
    state.filters.tags = new Set([tag]);
    afterFilterChange(false);
    window.scrollTo({ top: 0, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
  }

  function syncViewButtons() {
    $('viewGridBtn').setAttribute('aria-pressed', state.view === 'grid' ? 'true' : 'false');
    $('viewListBtn').setAttribute('aria-pressed', state.view === 'list' ? 'true' : 'false');
    const container = $('trackContainer');
    if (container) container.className = 'track-container view-' + state.view;
  }

  function toggleFavoriteTrack(trackId) {
    const track = getTrack(trackId);
    if (!track) return;
    track.favorite = !track.favorite;
    try { state.db.put('tracks', track).catch(() => {}); } catch (_) { /* ignore */ }
    renderSidebar();
    if (state.filters.favorite && !track.favorite) {
      renderTracks();
    } else {
      syncCardStates();
      if (state.selecting) updateSelectionUI();
    }
    if (state.currentId === trackId) updateStageFavoriteButton();
  }

  function seekFromRange(value) {
    const dur = currentDuration();
    if (!state.currentId || dur <= 0) return;
    state.seeking = true;
    const target = U.clamp(Number(value) / 1000, 0, 1) * dur;
    audio.currentTime = target;
    state.currentTime = target;
    paintProgress($('stageProgress'), target / dur);
    paintProgress($('miniProgress'), target / dur);
    $('stageCurTime').textContent = U.formatTime(target);
  }

  function finishRangeSeek() {
    state.seeking = false;
    if (state.loopLine) state.loopCueIndex = Sub.findCueIndex(state.cues, Number(audio.currentTime) || 0);
    updateProgressUI();
    updateCueFromTime(audio.currentTime);
  }

  function applyVolumeFromSlider(value, persist) {
    setVolume(Number(value) / 100, persist);
  }

  // -------------------------------------------------------------------------
  // Event binding
  // -------------------------------------------------------------------------
  let scheduleSearchRender = null;
  let dragDepth = 0;
  let androidNative = false;

  function bindEvents() {
    scheduleSearchRender = U.debounce(() => {
      if (!state.db) return;
      renderSidebar();
      renderTracks();
    }, 100);

    window.addEventListener('resize', () => {
      updateSelectionOffset();
      if (desktopQuery.matches) {
        if (isSidebarOpen()) closeSidebar();
        if (!$('mobileSearch').hidden) hideMobileSearch();
      }
    });
    // Drag and drop over the whole window.
    const hasFiles = (event) => !!(event.dataTransfer && Array.from(event.dataTransfer.types || []).includes('Files'));
    window.addEventListener('dragenter', (event) => {
      if (!hasFiles(event) || state.importInProgress) return;
      event.preventDefault();
      dragDepth++;
      $('dropOverlay').hidden = false;
    });
    window.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    window.addEventListener('dragleave', (event) => {
      if (!hasFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) $('dropOverlay').hidden = true;
    });
    window.addEventListener('drop', async (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth = 0;
      $('dropOverlay').hidden = true;
      if (state.importInProgress) { showToast('正在导入，请稍候…'); return; }
      const files = await collectDroppedFiles(event.dataTransfer);
      if (files.length) importFiles(files);
    });

    // Generic clicks: close buttons, onboarding import buttons, dialog backdrops.
    document.addEventListener('click', (event) => {
      const closeBtn = event.target.closest && event.target.closest('[data-close]');
      if (closeBtn) {
        const dialog = closeBtn.closest('dialog');
        if (dialog) closeModal(dialog);
        return;
      }
      const importBtn = event.target.closest && event.target.closest('[data-import]');
      if (importBtn) {
        triggerImport(importBtn.dataset.import);
        return;
      }
      if (event.target && event.target.matches && event.target.matches('dialog.modal')) closeModal(event.target);
    });

    // Keyboard shortcuts.
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return;
        if (state.stageOpen) { event.preventDefault(); closeStage(); return; }
        if (isSidebarOpen()) { event.preventDefault(); closeSidebar(); return; }
        if (!$('mobileSearch').hidden) { event.preventDefault(); hideMobileSearch(); return; }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target && target.closest && target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      if (document.querySelector('dialog[open]')) return;
      if (event.key === ' ' || event.key === 'Spacebar') {
        if (!state.currentId) return;
        event.preventDefault();
        togglePlay();
      } else if (event.key === 'ArrowLeft') {
        if (!state.currentId) return;
        event.preventDefault();
        seekBy(-5);
      } else if (event.key === 'ArrowRight') {
        if (!state.currentId) return;
        event.preventDefault();
        seekBy(5);
      } else if (event.key === 'ArrowUp') {
        if (!state.currentId) return;
        event.preventDefault();
        setVolume(state.volume + 0.05, true);
      } else if (event.key === 'ArrowDown') {
        if (!state.currentId) return;
        event.preventDefault();
        setVolume(state.volume - 0.05, true);
      } else if (event.key === 'l' || event.key === 'L') {
        if (state.currentId) toggleLoopLine();
      } else if (event.key === 'f' || event.key === 'F') {
        if (state.currentId) toggleFavoriteTrack(state.currentId);
      } else if (event.key === '/') {
        event.preventDefault();
        focusSearch();
      }
    });

    // Header / navigation.
    $('menuBtn').addEventListener('click', openSidebar);
    $('sidebarCloseBtn').addEventListener('click', closeSidebar);
    $('sidebarBackdrop').addEventListener('click', closeSidebar);
    $('dimToggle').addEventListener('click', cycleDim);
    $('dimRange').addEventListener('input', (event) => setDim(Number(event.target.value) / 100, true));
    $('settingsBtn').addEventListener('click', openSettingsDialog);
    $('stageAsmrBtn').addEventListener('click', openAsmrDialog);
    $('stageSleepIndicator').addEventListener('click', openAsmrDialog);
    $('earBalanceRange').addEventListener('input', (event) => setEarBalance(Number(event.target.value) / 100, true));
    $('earBalanceResetBtn').addEventListener('click', () => setEarBalance(0, true));
    $('sleepTrackEndBtn').addEventListener('click', setSleepTrackEnd);
    $('sleepClearBtn').addEventListener('click', clearSleep);
    $('asmrDialog').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-sleep-minutes]');
      if (btn) setSleepMinutes(Number(btn.dataset.sleepMinutes));
    });
    document.addEventListener('click', (event) => {
      const btn = event.target.closest && event.target.closest('[data-suggest-tag]');
      if (!btn) return;
      const inputEl = $(btn.dataset.suggestTarget || '');
      if (!inputEl) return;
      const current = U.splitTags(inputEl.value);
      const tag = btn.dataset.suggestTag || '';
      if (tag && !current.some((t) => t.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
        if (current.length >= 20) { showToast('标签最多 20 个'); return; }
        current.push(tag);
        inputEl.value = current.join(', ');
      }
      try { inputEl.focus(); } catch (_) { /* ignore */ }
    });

    $('sidebar').addEventListener('click', (event) => {
      const clearTags = event.target.closest('#clearTagsBtn');
      if (clearTags) {
        if (!state.filters.tags.size) return;
        state.filters.tags.clear();
        afterFilterChange(false);
        return;
      }
      const voiceBtn = event.target.closest('.voice-item');
      if (voiceBtn) {
        if (state.selecting) exitSelectionMode();
        const name = voiceBtn.dataset.voice || '';
        state.filters.voiceActor = state.filters.voiceActor === name ? '' : name;
        afterFilterChange(true);
        return;
      }
      const tagBtn = event.target.closest('.tag-pill');
      if (tagBtn) {
        if (state.selecting) exitSelectionMode();
        const tag = tagBtn.dataset.tag || '';
        if (state.filters.tags.has(tag)) state.filters.tags.delete(tag);
        else state.filters.tags.add(tag);
        afterFilterChange(true);
        return;
      }
      const nav = event.target.closest('.side-nav');
      if (nav) {
        if (nav.dataset.nav === 'all') {
          resetFilters(false);
          afterFilterChange(true);
        } else if (nav.dataset.nav === 'fav') {
          if (state.selecting) exitSelectionMode();
          state.filters.favorite = !state.filters.favorite;
          afterFilterChange(true);
        }
      }
    });

    $('searchInput').addEventListener('input', (event) => onSearchInput(event.target.value, 'searchInput'));
    $('searchInputMobile').addEventListener('input', (event) => onSearchInput(event.target.value, 'searchInputMobile'));
    $('searchClear').addEventListener('click', () => { clearSearch('searchInput'); });
    $('searchClearMobile').addEventListener('click', () => { clearSearch('searchInputMobile'); });
    $('searchInput').addEventListener('keydown', (event) => { if (event.key === 'Enter') { renderSidebar(); renderTracks(); } });
    $('searchInputMobile').addEventListener('keydown', (event) => { if (event.key === 'Enter') { hideMobileSearch(); renderSidebar(); renderTracks(); } });
    $('mobileSearchBtn').addEventListener('click', () => {
      if ($('mobileSearch').hidden) showMobileSearch();
      else hideMobileSearch();
    });

    // Import buttons and hidden inputs.
    $('importAudioBtn').addEventListener('click', () => triggerImport('audio'));
    $('importSubBtn').addEventListener('click', () => triggerImport('sub'));
    $('importFolderBtn').addEventListener('click', () => triggerImport('folder'));
    $('audioInput').addEventListener('change', async (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) await importFiles(files);
    });
    $('subtitleInput').addEventListener('change', async (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) await importFiles(files);
    });
    $('folderInput').addEventListener('change', async (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) await importFiles(files);
    });
    $('trackSubInput').addEventListener('change', async (event) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      const targetId = state.subTargetId;
      if (files.length && targetId) await attachSubtitleFilesToTrack(targetId, files);
    });

    // Content actions and library.
    $('playAllBtn').addEventListener('click', () => {
      const list = visibleTracks();
      if (!list.length) { showToast('当前没有可播放的音频'); return; }
      startTrack(list[0].id, { queue: list.map((t) => t.id), autoplay: true });
    });
    $('shuffleBtn').addEventListener('click', () => {
      const list = visibleTracks();
      if (!list.length) { showToast('当前没有可播放的音频'); return; }
      const ids = list.map((t) => t.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      startTrack(ids[0], { queue: ids, autoplay: true });
    });
    $('manageBtn').addEventListener('click', () => {
      if (state.selecting) exitSelectionMode();
      else enterSelectionMode();
    });
    $('sortSelect').addEventListener('change', (event) => {
      state.sort = SORTS.includes(event.target.value) ? event.target.value : 'recent';
      writeSetting(SETTING.sort, state.sort);
      renderTracks();
    });
    $('viewGridBtn').addEventListener('click', () => {
      state.view = 'grid';
      writeSetting(SETTING.view, state.view);
      syncViewButtons();
    });
    $('viewListBtn').addEventListener('click', () => {
      state.view = 'list';
      writeSetting(SETTING.view, state.view);
      syncViewButtons();
    });
    $('clearFiltersBtn').addEventListener('click', () => {
      resetFilters(false);
      afterFilterChange(false);
    });
    $('activeFilters').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-clear-filter]');
      if (!btn) return;
      const key = btn.dataset.clearFilter;
      if (key === 'all') resetFilters(false);
      else if (key === 'query') { state.filters.query = ''; setSearchValues(''); }
      else if (key === 'voiceActor') state.filters.voiceActor = '';
      else if (key === 'favorite') state.filters.favorite = false;
      else if (key === 'tag') state.filters.tags.delete(btn.dataset.value || '');
      afterFilterChange(false);
    });

    $('trackContainer').addEventListener('click', (event) => {
      const card = event.target.closest('.track-card');
      if (!card) return;
      const id = card.dataset.id;
      const track = getTrack(id);
      if (!track) return;
      const actionEl = event.target.closest('[data-action]');
      const action = actionEl ? actionEl.dataset.action : '';
      if (state.selecting) {
        if (action) toggleSelect(id);
        return;
      }
      if (action === 'play') {
        if (state.currentId === id) togglePlay();
        else startTrack(id, { queue: visibleTracks().map((t) => t.id), autoplay: true });
      } else if (action === 'open') {
        if (state.currentId === id) {
          if (audio.paused) {
            const p = audio.play();
            if (p && p.catch) p.catch(() => {});
          }
          openStage();
        } else {
          startTrack(id, { queue: visibleTracks().map((t) => t.id), autoplay: true, openStage: true });
        }
      } else if (action === 'fav') {
        toggleFavoriteTrack(id);
      } else if (action === 'menu') {
        openActionsDialog(id);
      } else if (action === 'cv') {
        if (!track.voiceActor) { showToast('这则音频还没有设置声优，可以通过「⋯ → 编辑信息」补全'); return; }
        if (state.selecting) exitSelectionMode();
        state.filters.voiceActor = track.voiceActor;
        afterFilterChange(false);
      } else if (action === 'tag') {
        if (state.selecting) exitSelectionMode();
        const tag = actionEl.dataset.tag || '';
        if (state.filters.tags.has(tag)) state.filters.tags.delete(tag);
        else state.filters.tags.add(tag);
        afterFilterChange(false);
      }
    });

    // Selection bar.
    $('selectionCancelBtn').addEventListener('click', exitSelectionMode);
    $('batchEditBtn').addEventListener('click', openBatchDialog);
    $('batchFavBtn').addEventListener('click', toggleBatchFavorite);
    $('batchDeleteBtn').addEventListener('click', requestBatchDelete);

    // Dialogs: edit, batch, actions, subtitles, settings, confirm.
    $('editForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const track = getTrack(state.editTrackId);
      if (!track) { closeModal($('editDialog')); return; }
      const title = $('editTitleInput').value.trim();
      if (!title) { showToast('标题不能为空'); $('editTitleInput').focus(); return; }
      track.title = title.slice(0, 160);
      track.voiceActor = cleanVoiceActor($('editCvInput').value);
      track.tags = U.splitTags($('editTagsInput').value);
      try {
        await state.db.put('tracks', track);
      } catch (err) {
        showToast('保存失败：' + (err && err.message ? err.message : '未知错误'), { type: 'error' });
        return;
      }
      closeModal($('editDialog'));
      renderSidebar();
      renderTracks();
      if (state.currentId === track.id) await refreshCurrentTrackUI();
      showToast('已保存修改');
    });
    $('batchForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      await applyBatchEdit();
    });
    $('actionEdit').addEventListener('click', () => {
      const id = state.actionsTrackId;
      closeModal($('actionsDialog'));
      if (id) openEditDialog(id);
    });
    $('actionSubs').addEventListener('click', () => {
      const id = state.actionsTrackId;
      closeModal($('actionsDialog'));
      if (id) openSubsDialog(id);
    });
    $('actionFav').addEventListener('click', () => {
      const id = state.actionsTrackId;
      closeModal($('actionsDialog'));
      if (id) toggleFavoriteTrack(id);
    });
    $('actionDelete').addEventListener('click', () => {
      const id = state.actionsTrackId;
      closeModal($('actionsDialog'));
      if (id) requestDeleteTrack(id);
    });
    $('subsList').addEventListener('click', async (event) => {
      const row = event.target.closest('.sub-row');
      const btn = event.target.closest('[data-sub-action]');
      if (!row || !btn || !state.subTargetId) return;
      const trackId = state.subTargetId;
      const subId = row.dataset.subId;
      if (btn.dataset.subAction === 'default') await setSubtitleDefaultForTrack(trackId, subId);
      else if (btn.dataset.subAction === 'delete') requestDeleteSubtitle(trackId, subId);
    });
    $('subsAddBtn').addEventListener('click', () => {
      if (!state.subTargetId) return;
      $('trackSubInput').click();
    });
    $('clearDataBtn').addEventListener('click', () => {
      openConfirm({
        title: '清空所有数据',
        text: '这会删除本机应用中的全部音频、字幕、封面和分类信息，且无法恢复。原始文件不会被修改。确定继续吗？',
        okText: '清空所有数据',
        onOk: async () => {
          await clearAllData();
        },
      });
    });
    $('confirmOkBtn').addEventListener('click', async () => {
      const action = state.confirmAction;
      state.confirmAction = null;
      closeModal($('confirmDialog'));
      if (!action) return;
      try { await action(); } catch (err) {
        console.error('[VoiceShelf] confirm action failed', err);
        showToast('操作失败：' + (err && err.message ? err.message : '未知错误'), { type: 'error' });
      }
    });
    $('confirmDialog').addEventListener('close', () => { state.confirmAction = null; });

    // Audio engine events.
    audio.addEventListener('play', () => {
      if (!state.currentId) return;
      state.isPlaying = true;
      if (state.earBalance !== 0) ensureAudioGraph();
      startTick();
      updatePlayStateUI();
      if (state.playCountedFor !== state.currentId) {
        state.playCountedFor = state.currentId;
        const track = getTrack(state.currentId);
        if (track) {
          track.playCount = (Number(track.playCount) || 0) + 1;
          track.lastPlayedAt = Date.now();
          try { state.db.put('tracks', track).catch(() => {}); } catch (_) { /* ignore */ }
        }
      }
    });
    audio.addEventListener('pause', () => {
      state.isPlaying = false;
      stopTick();
      updatePlayStateUI();
      if (state.currentId) {
        updateProgressUI();
        updateCueFromTime(audio.currentTime);
      }
    });
    audio.addEventListener('ended', () => {
      state.isPlaying = false;
      stopTick();
      handleAudioEnded();
    });
    audio.addEventListener('error', () => {
      if (!state.currentId || !audio.getAttribute('src')) return;
      const err = audio.error;
      console.warn('[VoiceShelf] audio error', err);
      showToast('音频无法播放，可能是编码格式不受支持。', { type: 'error', timeout: 4500 });
      state.isPlaying = false;
      stopTick();
      updatePlayStateUI();
    });
    audio.addEventListener('timeupdate', () => {
      if (!state.isPlaying) {
        updateProgressUI();
        updateCueFromTime(audio.currentTime);
      }
    });
    audio.addEventListener('loadedmetadata', () => {
      const track = currentTrack();
      if (!track) return;
      const dur = audio.duration;
      if (Number.isFinite(dur) && dur > 0) {
        state.duration = dur;
        if (Math.abs((Number(track.duration) || 0) - dur) > 0.35) {
          track.duration = dur;
          try { state.db.put('tracks', track).catch(() => {}); } catch (_) { /* ignore */ }
        }
        updateProgressUI();
      }
    });
    audio.addEventListener('seeked', () => {
      if (!state.currentId) return;
      state.seeking = false;
      if (state.loopLine) state.loopCueIndex = Sub.findCueIndex(state.cues, Number(audio.currentTime) || 0);
      updateProgressUI();
      updateCueFromTime(audio.currentTime);
    });

    // Mini player.
    $('miniCoverBtn').addEventListener('click', openStage);
    $('miniOpenBtn').addEventListener('click', openStage);
    $('miniPlayBtn').addEventListener('click', togglePlay);
    $('miniPrevBtn').addEventListener('click', previousTrack);
    $('miniNextBtn').addEventListener('click', () => nextTrack(true));
    $('miniProgress').addEventListener('input', (event) => seekFromRange(event.target.value));
    $('miniProgress').addEventListener('change', finishRangeSeek);
    $('miniProgress').addEventListener('pointerdown', () => { state.seeking = true; });
    $('miniProgress').addEventListener('pointerup', finishRangeSeek);
    $('miniProgress').addEventListener('pointercancel', finishRangeSeek);

    // Stage.
    $('stageCloseBtn').addEventListener('click', closeStage);
    $('stageModeBtn').addEventListener('click', toggleStageMode);
    $('stageSubSelect').addEventListener('change', async (event) => {
      const value = event.target.value;
      if (value) await selectSubtitle(value);
    });
    $('stageSubManageBtn').addEventListener('click', () => { if (state.currentId) openSubsDialog(state.currentId); });
    $('stageNoSubAddBtn').addEventListener('click', () => { if (state.currentId) openSubsDialog(state.currentId); });
    $('stageFavBtn').addEventListener('click', () => { if (state.currentId) toggleFavoriteTrack(state.currentId); });
    $('stageSpeed').addEventListener('change', (event) => setSpeed(event.target.value, true));
    $('stageLoopBtn').addEventListener('click', toggleLoopLine);
    $('stagePrevBtn').addEventListener('click', previousTrack);
    $('stageBackBtn').addEventListener('click', () => seekBy(-10));
    $('stagePlayBtn').addEventListener('click', togglePlay);
    $('stageFwdBtn').addEventListener('click', () => seekBy(10));
    $('stageNextBtn').addEventListener('click', () => nextTrack(true));
    $('stageMuteBtn').addEventListener('click', toggleMute);
    $('stageVolume').addEventListener('input', (event) => applyVolumeFromSlider(event.target.value, false));
    $('stageVolume').addEventListener('change', (event) => applyVolumeFromSlider(event.target.value, true));
    $('stageProgress').addEventListener('input', (event) => seekFromRange(event.target.value));
    $('stageProgress').addEventListener('change', finishRangeSeek);
    $('stageProgress').addEventListener('pointerdown', () => { state.seeking = true; });
    $('stageProgress').addEventListener('pointerup', finishRangeSeek);
    $('stageProgress').addEventListener('pointercancel', finishRangeSeek);
    $('lyricsCurrent').addEventListener('click', () => {
      if (state.cueIndex >= 0) jumpToCue(state.cueIndex);
    });
    $('stageTranscript').addEventListener('click', (event) => {
      const row = event.target.closest('.cue-row');
      if (!row) return;
      const index = Number(row.dataset.cue);
      if (Number.isInteger(index)) jumpToCue(index);
    });
    $('stageTags').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-stage-tag]');
      if (btn) browseByTag(btn.dataset.stageTag || '');
    });
  }

  function clearSearch(sourceId) {
    if (state.selecting) exitSelectionMode();
    state.filters.query = '';
    setSearchValues('');
    renderSidebar();
    renderTracks();
    const focusId = sourceId === 'searchInputMobile' && !$('mobileSearch').hidden ? 'searchInputMobile' : (desktopQuery.matches ? 'searchInput' : 'searchInputMobile');
    try { $(focusId).focus(); } catch (_) { /* ignore */ }
  }

  function triggerImport(kind) {
    const map = { audio: 'audioInput', sub: 'subtitleInput', folder: 'folderInput' };
    const input = $(map[kind] || '');
    if (input) input.click();
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------
  function registerServiceWorker() {
    if (androidNative) return;
    if (!('serviceWorker' in navigator)) return;
    if (!(location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) return;
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('[VoiceShelf] service worker registration failed', err));
  }

  function exposeNativeHooks() {
    window.VoiceShelfHandleBack = function () {
      const dialogs = $$('dialog[open]');
      if (dialogs.length) {
        closeModal(dialogs[dialogs.length - 1]);
        return true;
      }
      if (state.stageOpen) { closeStage(); return true; }
      if (isSidebarOpen()) { closeSidebar(); return true; }
      if (!$('mobileSearch').hidden) { hideMobileSearch(); return true; }
      if (state.selecting) { exitSelectionMode(); return true; }
      return false;
    };
    window.VoiceShelfPause = function () {
      try { audio.pause(); } catch (_) { /* ignore */ }
    };
  }

  function showFatalError(message) {
    const head = document.querySelector('.content-head');
    const toolbar = document.querySelector('.toolbar');
    if (head) head.hidden = true;
    if (toolbar) toolbar.hidden = true;
    $('emptyState').hidden = true;
    $('trackContainer').hidden = true;
    const box = $('noResults');
    box.hidden = false;
    const h2 = box.querySelector('h2');
    const p = box.querySelector('p');
    const btn = $('clearFiltersBtn');
    if (h2) h2.textContent = '无法打开本机数据库';
    if (p) p.textContent = message;
    if (btn) btn.hidden = true;
  }

  async function init() {
    loadPreferences();
    applyDim();
    androidNative = !!(window.VoiceShelfAndroid && typeof window.VoiceShelfAndroid.setPlaying === 'function');
    if (androidNative) document.documentElement.classList.add('is-android');

    $('aboutVersion').textContent = APP_VERSION;
    $('sortSelect').value = state.sort;
    $('stageSpeed').value = String(state.speed);
    $('mobileSearchBtn').setAttribute('aria-expanded', 'false');
    $('stageLoopBtn').setAttribute('aria-pressed', state.loopLine ? 'true' : 'false');
    syncViewButtons();
    syncVolumeUI();
    renderTagSuggestions();
    updateEarBalanceUI();
    updateSleepUI();
    setSearchValues(state.filters.query);
    scheduleSearchRender = U.debounce(() => {
      if (!state.db) return;
      renderSidebar();
      renderTracks();
    }, 100);
    bindEvents();
    exposeNativeHooks();
    setupMediaSession();

    try {
      state.db = await DB.openDatabase();
    } catch (err) {
      console.error('[VoiceShelf] database open failed', err);
      showFatalError((err && err.message ? err.message : '浏览器存储不可用。') + ' 请检查是否开启了隐私模式或存储权限。');
      return;
    }
    try {
      await loadLibrary();
    } catch (err) {
      console.error('[VoiceShelf] library load failed', err);
      showFatalError('读取本机书架失败：' + (err && err.message ? err.message : '未知错误'));
      return;
    }
    renderSidebar();
    renderTracks();
    renderMini();
    updatePlayStateUI();
    updateSelectionUI();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
