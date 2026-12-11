/* AMTech AutoMarcador IG — Popup Controller */

(() => {
  'use strict';

  const STORAGE_KEYS = {
    RAW_PROFILES: 'amtech_raw_profiles',
    BLACKLIST: 'amtech_blacklist',
    SETTINGS: 'amtech_settings',
    PROGRESS: 'amtech_progress',
    TAGGED_HISTORY: 'amtech_tagged_history',
  };

  const DEFAULT_EMOJIS = ['🔥', '🚀', '👏', '🙌', '✨', '⚡', '🎯', '💥'];

  const DEFAULT_SETTINGS = {
    username: '',
    captureType: 'following',
    mentionsPerComment: 3,
    prefix: '',
    suffix: '',
    rotateEmojis: true,
    baseIntervalSec: 45,
    cooldownEvery: 10,
    cooldownMinutes: 10,
    skipAlreadyTagged: true,
    skipScope: 'post', // 'post' | 'global'
  };

  // State
  let state = {
    rawProfiles: [],
    blacklistText: '',
    taggedHistory: {},
    settings: { ...DEFAULT_SETTINGS },
    progress: null,
    isInstagramTab: false,
    activeTabId: null,
    currentPostKey: '',
    isCapturing: false,
    isRunning: false,
    isPaused: false,
    listSubtab: 'ready', // 'ready' | 'tagged'
    searchQuery: '',
    taggedSearchQuery: '',
  };

  // DOM References
  const el = {
    connectionPill: document.getElementById('connection-pill'),
    connectionText: document.getElementById('connection-text'),
    feedbackBanner: document.getElementById('feedback-banner'),
    feedbackIcon: document.getElementById('feedback-icon'),
    feedbackMsg: document.getElementById('feedback-msg'),

    tabs: document.querySelectorAll('.tab'),
    panels: document.querySelectorAll('.panel'),
    tabListCount: document.getElementById('tab-list-count'),

    // Capture tab
    btnDetectUser: document.getElementById('btn-detect-user'),
    inputUsername: document.getElementById('input-username'),
    segButtons: document.querySelectorAll('.seg-btn[data-type]'),
    btnCapture: document.getElementById('btn-capture'),
    btnCancelCapture: document.getElementById('btn-cancel-capture'),
    captureProgressBox: document.getElementById('capture-progress-box'),
    captureStatusText: document.getElementById('capture-status-text'),
    captureCountText: document.getElementById('capture-count-text'),
    inputBlacklist: document.getElementById('input-blacklist'),
    blacklistCount: document.getElementById('blacklist-count'),
    statRaw: document.getElementById('stat-raw'),
    statFiltered: document.getElementById('stat-filtered'),
    statReady: document.getElementById('stat-ready'),

    // List tab
    listSubtabs: document.querySelectorAll('.list-subtab'),
    subtabReadyCount: document.getElementById('subtab-ready-count'),
    subtabTaggedCount: document.getElementById('subtab-tagged-count'),
    manualAddCard: document.getElementById('manual-add-card'),
    readyListCard: document.getElementById('ready-list-card'),
    taggedListCard: document.getElementById('tagged-list-card'),
    inputManualProfiles: document.getElementById('input-manual-profiles'),
    btnAddManual: document.getElementById('btn-add-manual'),
    inputSearchList: document.getElementById('input-search-list'),
    btnCopyList: document.getElementById('btn-copy-list'),
    btnClearList: document.getElementById('btn-clear-list'),
    listSummary: document.getElementById('list-summary'),
    profileList: document.getElementById('profile-list'),
    listEmpty: document.getElementById('list-empty'),

    // Tagged history sub-tab
    inputSearchTagged: document.getElementById('input-search-tagged'),
    btnCopyTagged: document.getElementById('btn-copy-tagged'),
    btnClearTagged: document.getElementById('btn-clear-tagged'),
    btnClearPostTagged: document.getElementById('btn-clear-post-tagged'),
    taggedSummary: document.getElementById('tagged-summary'),
    taggedList: document.getElementById('tagged-list'),
    taggedEmpty: document.getElementById('tagged-empty'),

    // Run tab
    resumeCard: document.getElementById('resume-card'),
    resumeBadge: document.getElementById('resume-badge'),
    resumeInfo: document.getElementById('resume-info'),
    btnResumeStart: document.getElementById('btn-resume-start'),
    btnRestartStart: document.getElementById('btn-restart-start'),
    skippedTaggedBadge: document.getElementById('skipped-tagged-badge'),
    toggleSkipTagged: document.getElementById('toggle-skip-tagged'),
    skipScopeWrap: document.getElementById('skip-scope-wrap'),
    scopeButtons: document.querySelectorAll('.scope-btn'),
    blocksPreviewBadge: document.getElementById('blocks-preview-badge'),
    mentionChips: document.querySelectorAll('.chip[data-mentions]'),
    inputPrefix: document.getElementById('input-prefix'),
    inputSuffix: document.getElementById('input-suffix'),
    toggleEmojis: document.getElementById('toggle-emojis'),
    commentPreviewText: document.getElementById('comment-preview-text'),
    inputInterval: document.getElementById('input-interval'),
    inputCooldownEvery: document.getElementById('input-cooldown-every'),
    inputCooldownMin: document.getElementById('input-cooldown-min'),
    btnStartScreen: document.getElementById('btn-start-screen'),
    runningControls: document.getElementById('running-controls'),
    btnTogglePause: document.getElementById('btn-toggle-pause'),
    btnStopRun: document.getElementById('btn-stop-run'),
  };

  let feedbackTimer = null;

  // Helpers
  function normalizeUsername(raw) {
    let val = String(raw || '').trim();
    // Support full Instagram profile URLs (e.g. https://www.instagram.com/usuario/?hl=pt)
    const urlMatch = val.match(/instagram\.com\/([a-zA-Z0-9._]+)/i);
    if (urlMatch) {
      val = urlMatch[1];
    }
    return val
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '')
      .toLowerCase();
  }

  function extractPostKey(urlStr) {
    try {
      const u = new URL(urlStr || '');
      const m = u.pathname.match(/\/(p|reel|tv)\/([^/]+)/i);
      if (m) return `/${m[1].toLowerCase()}/${m[2]}/`;
      const p = u.pathname.replace(/\/+$/, '');
      return p ? `${p}/` : '/geral/';
    } catch (_) {
      return '';
    }
  }

  function formatShortDate(ts) {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const min = String(d.getMinutes()).padStart(2, '0');
      return `${dd}/${mm} ${hh}:${min}`;
    } catch (_) {
      return '';
    }
  }

  function parseUsernameList(text) {
    if (!text) return [];
    const tokens = String(text)
      .split(/[\s,;]+/)
      .map(normalizeUsername)
      .filter((u) => u.length > 0);
    return Array.from(new Set(tokens));
  }

  function getBlacklistSet() {
    return new Set(parseUsernameList(state.blacklistText));
  }

  function getTaggedEntriesFlattened() {
    const entries = [];
    const history = state.taggedHistory || {};
    for (const [postKey, record] of Object.entries(history)) {
      if (!record || !record.users || typeof record.users !== 'object') continue;
      for (const [username, taggedAt] of Object.entries(record.users)) {
        const norm = normalizeUsername(username);
        if (!norm) continue;
        entries.push({
          username: norm,
          postKey,
          taggedAt: Number(taggedAt) || 0,
        });
      }
    }
    entries.sort((a, b) => b.taggedAt - a.taggedAt);
    return entries;
  }

  function getAlreadyTaggedSet() {
    const set = new Set();
    const history = state.taggedHistory || {};
    if (state.settings.skipScope === 'global') {
      for (const record of Object.values(history)) {
        if (record && record.users) {
          for (const u of Object.keys(record.users)) set.add(normalizeUsername(u));
        }
      }
    } else if (state.currentPostKey && history[state.currentPostKey]?.users) {
      for (const u of Object.keys(history[state.currentPostKey].users)) {
        set.add(normalizeUsername(u));
      }
    }
    return set;
  }

  function getFilteredProfiles() {
    const blacklist = getBlacklistSet();
    const skipTagged = Boolean(state.settings.skipAlreadyTagged);
    const taggedSet = skipTagged ? getAlreadyTaggedSet() : null;
    return state.rawProfiles.filter((u) => {
      if (blacklist.has(u)) return false;
      if (taggedSet && taggedSet.has(u)) return false;
      return true;
    });
  }

  function showFeedback(message, type = 'info', durationMs = 4200) {
    const icons = {
      info: 'ℹ️',
      success: '✅',
      error: '⚠️',
    };
    el.feedbackBanner.className = `banner banner-${type}`;
    el.feedbackIcon.textContent = icons[type] || icons.info;
    el.feedbackMsg.textContent = message;

    if (feedbackTimer) clearTimeout(feedbackTimer);
    if (durationMs > 0) {
      feedbackTimer = setTimeout(() => {
        el.feedbackBanner.classList.add('hidden');
      }, durationMs);
    }
  }

  function setConnectionStatus(kind, text) {
    el.connectionPill.className = `pill pill-${kind}`;
    el.connectionText.textContent = text;
  }

  // Storage helpers
  async function loadFromStorage() {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.RAW_PROFILES,
      STORAGE_KEYS.BLACKLIST,
      STORAGE_KEYS.SETTINGS,
      STORAGE_KEYS.PROGRESS,
      STORAGE_KEYS.TAGGED_HISTORY,
    ]);

    state.rawProfiles = Array.isArray(data[STORAGE_KEYS.RAW_PROFILES])
      ? Array.from(new Set(data[STORAGE_KEYS.RAW_PROFILES].map(normalizeUsername).filter(Boolean)))
      : [];

    state.blacklistText = typeof data[STORAGE_KEYS.BLACKLIST] === 'string'
      ? data[STORAGE_KEYS.BLACKLIST]
      : '';

    state.taggedHistory = data[STORAGE_KEYS.TAGGED_HISTORY] && typeof data[STORAGE_KEYS.TAGGED_HISTORY] === 'object'
      ? data[STORAGE_KEYS.TAGGED_HISTORY]
      : {};

    state.settings = {
      ...DEFAULT_SETTINGS,
      ...(data[STORAGE_KEYS.SETTINGS] || {}),
    };

    state.progress = data[STORAGE_KEYS.PROGRESS] || null;
  }

  async function saveProfiles() {
    await chrome.storage.local.set({
      [STORAGE_KEYS.RAW_PROFILES]: state.rawProfiles,
    });
  }

  async function saveBlacklist() {
    await chrome.storage.local.set({
      [STORAGE_KEYS.BLACKLIST]: state.blacklistText,
    });
  }

  async function saveTaggedHistory() {
    await chrome.storage.local.set({
      [STORAGE_KEYS.TAGGED_HISTORY]: state.taggedHistory,
    });
  }

  async function saveSettings() {
    await chrome.storage.local.set({
      [STORAGE_KEYS.SETTINGS]: state.settings,
    });
  }

  async function clearProgress() {
    state.progress = null;
    await chrome.storage.local.remove(STORAGE_KEYS.PROGRESS);
  }

  // Active tab & messaging
  async function getActiveInstagramTab() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab || !tab.url || !tab.url.startsWith('https://www.instagram.com/')) {
      state.isInstagramTab = false;
      state.activeTabId = null;
      state.currentPostKey = '';
      return null;
    }
    state.isInstagramTab = true;
    state.activeTabId = tab.id;
    state.currentPostKey = extractPostKey(tab.url);
    return tab;
  }

  async function sendToContent(message) {
    const tab = await getActiveInstagramTab();
    if (!tab) {
      throw new Error('Abra uma aba do Instagram (instagram.com) primeiro.');
    }

    try {
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch (err) {
      // Fallback: inject content script & CSS if tab was opened before extension loaded
      try {
        await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ['overlay.css'] });
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
        return await chrome.tabs.sendMessage(tab.id, message);
      } catch (injectErr) {
        throw new Error('Não foi possível conectar à aba do Instagram. Recarregue a página e tente novamente.');
      }
    }
  }

  // Rendering
  function renderSettingsToUI() {
    el.inputUsername.value = state.settings.username || '';
    el.inputBlacklist.value = state.blacklistText || '';

    el.segButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.type === state.settings.captureType);
    });

    el.mentionChips.forEach((chip) => {
      chip.classList.toggle('active', Number(chip.dataset.mentions) === Number(state.settings.mentionsPerComment));
    });

    el.toggleSkipTagged.checked = state.settings.skipAlreadyTagged !== false;
    el.skipScopeWrap.classList.toggle('hidden', !el.toggleSkipTagged.checked);
    el.scopeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.scope === (state.settings.skipScope || 'post'));
    });

    el.inputPrefix.value = state.settings.prefix || '';
    el.inputSuffix.value = state.settings.suffix || '';
    el.toggleEmojis.checked = Boolean(state.settings.rotateEmojis);
    el.inputInterval.value = Math.max(20, Number(state.settings.baseIntervalSec) || 45);
    el.inputCooldownEvery.value = Math.max(1, Number(state.settings.cooldownEvery) || 10);
    el.inputCooldownMin.value = Math.max(1, Number(state.settings.cooldownMinutes) || 10);
  }

  function renderStatsAndPreview() {
    const blacklistSet = getBlacklistSet();
    const taggedSet = state.settings.skipAlreadyTagged !== false ? getAlreadyTaggedSet() : new Set();
    const filtered = getFilteredProfiles();
    const removedCount = state.rawProfiles.length - filtered.length;
    const skippedTaggedCount = state.rawProfiles.filter((u) => !blacklistSet.has(u) && taggedSet.has(u)).length;
    const allTaggedEntries = getTaggedEntriesFlattened();

    el.statRaw.textContent = String(state.rawProfiles.length);
    el.statFiltered.textContent = String(removedCount);
    el.statReady.textContent = String(filtered.length);
    el.tabListCount.textContent = String(filtered.length);
    el.subtabReadyCount.textContent = String(filtered.length);
    el.subtabTaggedCount.textContent = String(allTaggedEntries.length);
    el.blacklistCount.textContent = `${blacklistSet.size} na trava`;
    el.skippedTaggedBadge.textContent = `${skippedTaggedCount} ${skippedTaggedCount === 1 ? 'pulado' : 'pulados'}`;

    // Blocks preview
    const perComment = Math.max(1, Number(state.settings.mentionsPerComment) || 3);
    const totalBlocks = Math.ceil(filtered.length / perComment);
    el.blocksPreviewBadge.textContent = `${totalBlocks} ${totalBlocks === 1 ? 'comentário' : 'comentários'}`;

    // Comment sample preview
    const sampleProfiles = filtered.length > 0
      ? filtered.slice(0, perComment).map((u) => `@${u}`)
      : Array.from({ length: perComment }, (_, i) => `@perfil${i + 1}`);

    const parts = [];
    if (state.settings.prefix.trim()) parts.push(state.settings.prefix.trim());
    parts.push(sampleProfiles.join(' '));
    if (state.settings.suffix.trim()) parts.push(state.settings.suffix.trim());
    if (state.settings.rotateEmojis) parts.push(DEFAULT_EMOJIS[0]);

    el.commentPreviewText.textContent = parts.join(' ');
  }

  function renderProfileList() {
    const filtered = getFilteredProfiles();
    const query = state.searchQuery.trim().toLowerCase().replace(/^@/, '');
    const visible = query
      ? filtered.filter((u) => u.includes(query))
      : filtered;

    el.listSummary.textContent = query
      ? `Mostrando ${visible.length} de ${filtered.length} perfis prontos`
      : `${filtered.length} ${filtered.length === 1 ? 'perfil pronto' : 'perfis prontos'} para marcar`;

    el.profileList.innerHTML = '';

    if (visible.length === 0) {
      el.listEmpty.classList.remove('hidden');
      return;
    }

    el.listEmpty.classList.add('hidden');

    // Render up to 300 items in DOM for snappy performance on huge lists
    const maxRender = 300;
    const fragment = document.createDocumentFragment();

    visible.slice(0, maxRender).forEach((username) => {
      const li = document.createElement('li');
      li.className = 'profile-item';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'profile-item-name';
      nameSpan.textContent = `@${username}`;

      const removeBtn = document.createElement('button');
      removeBtn.className = 'profile-item-remove';
      removeBtn.type = 'button';
      removeBtn.title = `Remover @${username}`;
      removeBtn.textContent = '×';
      removeBtn.dataset.username = username;

      li.appendChild(nameSpan);
      li.appendChild(removeBtn);
      fragment.appendChild(li);
    });

    if (visible.length > maxRender) {
      const moreLi = document.createElement('li');
      moreLi.className = 'profile-item';
      moreLi.style.justifyContent = 'center';
      moreLi.style.color = '#94a3b8';
      moreLi.textContent = `+ ${visible.length - maxRender} perfis (use a busca para filtrar)`;
      fragment.appendChild(moreLi);
    }

    el.profileList.appendChild(fragment);
  }

  function renderTaggedList() {
    const allEntries = getTaggedEntriesFlattened();
    const query = state.taggedSearchQuery.trim().toLowerCase().replace(/^@/, '');
    const visible = query
      ? allEntries.filter((item) => item.username.includes(query) || item.postKey.toLowerCase().includes(query))
      : allEntries;

    const currentPostUsers = state.currentPostKey && state.taggedHistory[state.currentPostKey]?.users
      ? Object.keys(state.taggedHistory[state.currentPostKey].users).length
      : 0;

    el.btnClearPostTagged.classList.toggle('hidden', currentPostUsers === 0);

    el.taggedSummary.textContent = query
      ? `Mostrando ${visible.length} de ${allEntries.length} marcados`
      : `${allEntries.length} ${allEntries.length === 1 ? 'marcação salva' : 'marcações salvas'}${currentPostUsers > 0 ? ` (${currentPostUsers} neste post)` : ''}`;

    el.taggedList.innerHTML = '';

    if (visible.length === 0) {
      el.taggedEmpty.classList.remove('hidden');
      return;
    }

    el.taggedEmpty.classList.add('hidden');

    const maxRender = 300;
    const fragment = document.createDocumentFragment();

    visible.slice(0, maxRender).forEach((item) => {
      const li = document.createElement('li');
      li.className = 'profile-item';

      const info = document.createElement('div');
      info.className = 'profile-item-info';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'profile-item-name';
      nameSpan.textContent = `@${item.username}`;

      const subSpan = document.createElement('span');
      subSpan.className = 'profile-item-sub';
      const dateStr = formatShortDate(item.taggedAt);
      subSpan.textContent = `${item.postKey}${dateStr ? ` • ${dateStr}` : ''}`;

      info.appendChild(nameSpan);
      info.appendChild(subSpan);

      const removeBtn = document.createElement('button');
      removeBtn.className = 'profile-item-remove';
      removeBtn.type = 'button';
      removeBtn.title = `Liberar @${item.username} para marcar novamente`;
      removeBtn.textContent = '×';
      removeBtn.dataset.username = item.username;
      removeBtn.dataset.postKey = item.postKey;

      li.appendChild(info);
      li.appendChild(removeBtn);
      fragment.appendChild(li);
    });

    if (visible.length > maxRender) {
      const moreLi = document.createElement('li');
      moreLi.className = 'profile-item';
      moreLi.style.justifyContent = 'center';
      moreLi.style.color = '#94a3b8';
      moreLi.textContent = `+ ${visible.length - maxRender} registros (use a busca para filtrar)`;
      fragment.appendChild(moreLi);
    }

    el.taggedList.appendChild(fragment);
  }

  function renderListSubtab() {
    const isTagged = state.listSubtab === 'tagged';
    el.listSubtabs.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subtab === state.listSubtab);
    });
    el.manualAddCard.classList.toggle('hidden', isTagged);
    el.readyListCard.classList.toggle('hidden', isTagged);
    el.taggedListCard.classList.toggle('hidden', !isTagged);
  }

  function renderResumeCard() {
    const filtered = getFilteredProfiles();
    const perComment = Math.max(1, Number(state.settings.mentionsPerComment) || 3);
    const totalBlocks = Math.ceil(filtered.length / perComment);
    const p = state.progress;

    if (
      p &&
      typeof p.lastBlockIndex === 'number' &&
      p.lastBlockIndex > 0 &&
      p.lastBlockIndex < totalBlocks &&
      !state.isRunning
    ) {
      el.resumeCard.classList.remove('hidden');
      el.resumeBadge.textContent = `${p.lastBlockIndex}/${totalBlocks}`;
      el.resumeInfo.textContent = `Último envio: bloco ${p.lastBlockIndex} de ${totalBlocks} (${p.taggedCount || 0} perfis marcados). Deseja continuar ou reiniciar?`;
    } else {
      el.resumeCard.classList.add('hidden');
    }
  }

  function renderRunningState() {
    if (state.isRunning) {
      el.btnStartScreen.classList.add('hidden');
      el.runningControls.classList.remove('hidden');
      el.btnTogglePause.textContent = state.isPaused ? 'Retomar' : 'Pausar';
      el.btnTogglePause.className = state.isPaused ? 'btn btn-success' : 'btn btn-secondary';
      setConnectionStatus('active', state.isPaused ? 'Pausado' : 'Marcando');
    } else {
      el.btnStartScreen.classList.remove('hidden');
      el.runningControls.classList.add('hidden');
      if (state.isInstagramTab) {
        setConnectionStatus('ok', 'Instagram');
      } else {
        setConnectionStatus('warn', 'Fora do IG');
      }
    }

    if (state.isCapturing) {
      el.btnCapture.classList.add('hidden');
      el.btnCancelCapture.classList.remove('hidden');
      el.captureProgressBox.classList.remove('hidden');
    } else {
      el.btnCapture.classList.remove('hidden');
      el.btnCancelCapture.classList.add('hidden');
      el.captureProgressBox.classList.add('hidden');
    }

    renderResumeCard();
  }

  function renderAll() {
    renderStatsAndPreview();
    renderProfileList();
    renderTaggedList();
    renderListSubtab();
    renderRunningState();
  }

  // Actions
  async function syncWithContentScript() {
    const tab = await getActiveInstagramTab();
    if (!tab) {
      setConnectionStatus('warn', 'Fora do IG');
      return;
    }

    try {
      const res = await sendToContent({ type: 'AMTECH_PING' });
      if (res && res.ok) {
        state.isRunning = Boolean(res.isRunning);
        state.isPaused = Boolean(res.isPaused);
        state.isCapturing = Boolean(res.isCapturing);
        if (res.postKey) {
          state.currentPostKey = res.postKey;
        }

        if (!state.settings.username && res.detectedUsername) {
          state.settings.username = normalizeUsername(res.detectedUsername);
          el.inputUsername.value = state.settings.username;
          await saveSettings();
        }
        renderAll();
      }
    } catch (_) {
      setConnectionStatus('warn', 'Recarregue IG');
    }
  }

  async function handleDetectUser() {
    try {
      el.btnDetectUser.disabled = true;
      const res = await sendToContent({ type: 'AMTECH_DETECT_USER' });
      if (res && res.ok && res.username) {
        state.settings.username = normalizeUsername(res.username);
        el.inputUsername.value = state.settings.username;
        await saveSettings();
        showFeedback(`Usuário logado detectado: @${state.settings.username}`, 'success');
      } else {
        showFeedback(res?.error || 'Não foi possível detectar o @usuário logado. Digite manualmente.', 'error');
      }
    } catch (err) {
      showFeedback(err.message, 'error');
    } finally {
      el.btnDetectUser.disabled = false;
    }
  }

  async function handleStartCapture() {
    const username = normalizeUsername(el.inputUsername.value);
    if (!username) {
      showFeedback('Informe seu @usuario ou clique em "Detectar logado".', 'error');
      el.inputUsername.focus();
      return;
    }

    state.settings.username = username;
    el.inputUsername.value = username;
    await saveSettings();

    try {
      state.isCapturing = true;
      el.captureStatusText.textContent = `Buscando @${username}...`;
      el.captureCountText.textContent = '0';
      renderRunningState();

      const res = await sendToContent({
        type: 'AMTECH_START_CAPTURE',
        username,
        captureType: state.settings.captureType,
      });

      if (!res || !res.ok) {
        state.isCapturing = false;
        renderRunningState();
        showFeedback(res?.error || 'Falha ao iniciar captura.', 'error');
      }
    } catch (err) {
      state.isCapturing = false;
      renderRunningState();
      showFeedback(err.message, 'error');
    }
  }

  async function handleCancelCapture() {
    try {
      await sendToContent({ type: 'AMTECH_CANCEL_CAPTURE' });
      el.captureStatusText.textContent = 'Cancelando...';
    } catch (_) {
      state.isCapturing = false;
      renderRunningState();
    }
  }

  async function startTagging(startBlockIndex = 0) {
    const profiles = getFilteredProfiles();
    if (profiles.length === 0) {
      showFeedback(
        state.rawProfiles.length > 0 && state.settings.skipAlreadyTagged
          ? 'Todos os perfis da lista já foram marcados! Veja em Lista → Já Marcados.'
          : 'A lista de perfis está vazia. Capture ou adicione perfis antes de iniciar.',
        'error'
      );
      return;
    }

    // Validate safety settings
    const baseIntervalSec = Math.max(20, Number(el.inputInterval.value) || 45);
    const cooldownEvery = Math.max(1, Number(el.inputCooldownEvery.value) || 10);
    const cooldownMinutes = Math.max(1, Number(el.inputCooldownMin.value) || 10);

    state.settings.baseIntervalSec = baseIntervalSec;
    state.settings.cooldownEvery = cooldownEvery;
    state.settings.cooldownMinutes = cooldownMinutes;
    el.inputInterval.value = baseIntervalSec;
    el.inputCooldownEvery.value = cooldownEvery;
    el.inputCooldownMin.value = cooldownMinutes;
    await saveSettings();

    if (startBlockIndex === 0) {
      await clearProgress();
    }

    try {
      const res = await sendToContent({
        type: 'AMTECH_START_TAGGING',
        profiles,
        settings: {
          mentionsPerComment: Number(state.settings.mentionsPerComment) || 3,
          prefix: state.settings.prefix.trim(),
          suffix: state.settings.suffix.trim(),
          rotateEmojis: Boolean(state.settings.rotateEmojis),
          emojis: DEFAULT_EMOJIS,
          baseIntervalSec,
          cooldownEvery,
          cooldownMinutes,
          skipAlreadyTagged: state.settings.skipAlreadyTagged !== false,
          skipScope: state.settings.skipScope || 'post',
        },
        startBlockIndex,
      });

      if (res && res.ok) {
        state.isRunning = true;
        state.isPaused = false;
        renderRunningState();
        showFeedback('Automação iniciada! Acompanhe pelo painel flutuante na tela do Instagram.', 'success');
      } else {
        showFeedback(res?.error || 'Não foi possível iniciar na tela atual.', 'error', 6000);
      }
    } catch (err) {
      showFeedback(err.message, 'error', 6000);
    }
  }

  // Event Listeners
  function bindEvents() {
    // Tabs
    el.tabs.forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.tab;
        el.tabs.forEach((t) => {
          const active = t === tabBtn;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        el.panels.forEach((p) => {
          p.classList.toggle('active', p.id === `panel-${target}`);
        });
      });
    });

    // List sub-tabs (Prontos vs Já Marcados)
    el.listSubtabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.listSubtab = btn.dataset.subtab;
        renderListSubtab();
      });
    });

    // Capture controls
    el.btnDetectUser.addEventListener('click', handleDetectUser);
    el.inputUsername.addEventListener('change', async () => {
      state.settings.username = normalizeUsername(el.inputUsername.value);
      el.inputUsername.value = state.settings.username;
      await saveSettings();
    });

    el.segButtons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.settings.captureType = btn.dataset.type;
        el.segButtons.forEach((b) => b.classList.toggle('active', b === btn));
        await saveSettings();
      });
    });

    el.btnCapture.addEventListener('click', handleStartCapture);
    el.btnCancelCapture.addEventListener('click', handleCancelCapture);

    // Blacklist
    el.inputBlacklist.addEventListener('input', async () => {
      state.blacklistText = el.inputBlacklist.value;
      await saveBlacklist();
      renderStatsAndPreview();
      renderProfileList();
      renderResumeCard();
    });

    // List tab — Ready
    el.btnAddManual.addEventListener('click', async () => {
      const additions = parseUsernameList(el.inputManualProfiles.value);
      if (additions.length === 0) {
        showFeedback('Digite pelo menos um @perfil válido.', 'error');
        return;
      }
      const before = state.rawProfiles.length;
      state.rawProfiles = Array.from(new Set([...state.rawProfiles, ...additions]));
      const added = state.rawProfiles.length - before;
      el.inputManualProfiles.value = '';
      await saveProfiles();
      renderAll();
      showFeedback(`${added} ${added === 1 ? 'perfil adicionado' : 'perfis adicionados'} à lista.`, 'success');
    });

    el.inputManualProfiles.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.btnAddManual.click();
      }
    });

    el.inputSearchList.addEventListener('input', () => {
      state.searchQuery = el.inputSearchList.value;
      renderProfileList();
    });

    el.profileList.addEventListener('click', async (e) => {
      const btn = e.target.closest('.profile-item-remove');
      if (!btn) return;
      const username = btn.dataset.username;
      state.rawProfiles = state.rawProfiles.filter((u) => u !== username);
      await saveProfiles();
      renderAll();
    });

    el.btnCopyList.addEventListener('click', async () => {
      const filtered = getFilteredProfiles();
      if (filtered.length === 0) {
        showFeedback('Nenhum perfil para copiar.', 'error');
        return;
      }
      try {
        await navigator.clipboard.writeText(filtered.map((u) => `@${u}`).join('\n'));
        showFeedback(`${filtered.length} perfis copiados para a área de transferência.`, 'success');
      } catch (_) {
        showFeedback('Não foi possível copiar automaticamente.', 'error');
      }
    });

    el.btnClearList.addEventListener('click', async () => {
      if (state.rawProfiles.length === 0) return;
      state.rawProfiles = [];
      await saveProfiles();
      await clearProgress();
      renderAll();
      showFeedback('Lista de perfis limpa.', 'info');
    });

    // List tab — Already Tagged History
    el.inputSearchTagged.addEventListener('input', () => {
      state.taggedSearchQuery = el.inputSearchTagged.value;
      renderTaggedList();
    });

    el.taggedList.addEventListener('click', async (e) => {
      const btn = e.target.closest('.profile-item-remove');
      if (!btn) return;
      const { username, postKey } = btn.dataset;
      if (state.taggedHistory[postKey]?.users && username in state.taggedHistory[postKey].users) {
        delete state.taggedHistory[postKey].users[username];
        if (Object.keys(state.taggedHistory[postKey].users).length === 0) {
          delete state.taggedHistory[postKey];
        }
        await saveTaggedHistory();
        renderAll();
        showFeedback(`@${username} liberado para ser marcado novamente.`, 'info');
      }
    });

    el.btnCopyTagged.addEventListener('click', async () => {
      const entries = getTaggedEntriesFlattened();
      if (entries.length === 0) {
        showFeedback('Nenhum perfil marcado para copiar.', 'error');
        return;
      }
      const unique = Array.from(new Set(entries.map((item) => `@${item.username}`)));
      try {
        await navigator.clipboard.writeText(unique.join('\n'));
        showFeedback(`${unique.length} perfis já marcados copiados.`, 'success');
      } catch (_) {
        showFeedback('Não foi possível copiar automaticamente.', 'error');
      }
    });

    el.btnClearPostTagged.addEventListener('click', async () => {
      if (!state.currentPostKey || !state.taggedHistory[state.currentPostKey]) return;
      delete state.taggedHistory[state.currentPostKey];
      await saveTaggedHistory();
      renderAll();
      showFeedback('Histórico de marcados desta publicação limpo.', 'info');
    });

    el.btnClearTagged.addEventListener('click', async () => {
      if (Object.keys(state.taggedHistory).length === 0) return;
      state.taggedHistory = {};
      await saveTaggedHistory();
      renderAll();
      showFeedback('Todo o histórico de perfis marcados foi limpo.', 'info');
    });

    // Run tab — Anti-repeat settings
    el.toggleSkipTagged.addEventListener('change', async () => {
      state.settings.skipAlreadyTagged = el.toggleSkipTagged.checked;
      el.skipScopeWrap.classList.toggle('hidden', !state.settings.skipAlreadyTagged);
      await saveSettings();
      renderAll();
    });

    el.scopeButtons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        state.settings.skipScope = btn.dataset.scope;
        el.scopeButtons.forEach((b) => b.classList.toggle('active', b === btn));
        await saveSettings();
        renderAll();
      });
    });

    // Run tab settings
    el.mentionChips.forEach((chip) => {
      chip.addEventListener('click', async () => {
        state.settings.mentionsPerComment = Number(chip.dataset.mentions);
        el.mentionChips.forEach((c) => c.classList.toggle('active', c === chip));
        await saveSettings();
        renderStatsAndPreview();
        renderResumeCard();
      });
    });

    const onTextSettingChange = async () => {
      state.settings.prefix = el.inputPrefix.value;
      state.settings.suffix = el.inputSuffix.value;
      state.settings.rotateEmojis = el.toggleEmojis.checked;
      await saveSettings();
      renderStatsAndPreview();
    };

    el.inputPrefix.addEventListener('input', onTextSettingChange);
    el.inputSuffix.addEventListener('input', onTextSettingChange);
    el.toggleEmojis.addEventListener('change', onTextSettingChange);

    const onNumberSettingChange = async () => {
      state.settings.baseIntervalSec = Math.max(20, Number(el.inputInterval.value) || 45);
      state.settings.cooldownEvery = Math.max(1, Number(el.inputCooldownEvery.value) || 10);
      state.settings.cooldownMinutes = Math.max(1, Number(el.inputCooldownMin.value) || 10);
      await saveSettings();
    };

    el.inputInterval.addEventListener('change', () => {
      if (Number(el.inputInterval.value) < 20) el.inputInterval.value = 20;
      onNumberSettingChange();
    });
    el.inputCooldownEvery.addEventListener('change', onNumberSettingChange);
    el.inputCooldownMin.addEventListener('change', onNumberSettingChange);

    // Run buttons
    el.btnStartScreen.addEventListener('click', () => startTagging(0));
    el.btnResumeStart.addEventListener('click', () => {
      const idx = state.progress?.lastBlockIndex || 0;
      startTagging(idx);
    });
    el.btnRestartStart.addEventListener('click', () => startTagging(0));

    el.btnTogglePause.addEventListener('click', async () => {
      try {
        const res = await sendToContent({ type: 'AMTECH_TOGGLE_PAUSE' });
        if (res && res.ok) {
          state.isPaused = Boolean(res.isPaused);
          renderRunningState();
        }
      } catch (err) {
        showFeedback(err.message, 'error');
      }
    });

    el.btnStopRun.addEventListener('click', async () => {
      try {
        await sendToContent({ type: 'AMTECH_STOP_TAGGING' });
        state.isRunning = false;
        state.isPaused = false;
        await loadFromStorage();
        renderAll();
        showFeedback('Automação interrompida. Progresso salvo.', 'info');
      } catch (err) {
        showFeedback(err.message, 'error');
      }
    });

    // Listen for live updates from content.js
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || !msg.type) return;

      if (msg.type === 'AMTECH_CAPTURE_PROGRESS') {
        el.captureStatusText.textContent = msg.status || 'Capturando perfis...';
        el.captureCountText.textContent = String(msg.count || 0);

        if (msg.done) {
          state.isCapturing = false;
          if (Array.isArray(msg.profiles)) {
            state.rawProfiles = Array.from(new Set(msg.profiles.map(normalizeUsername).filter(Boolean)));
          }
          renderAll();
          if (msg.error) {
            showFeedback(msg.error, 'error', 6000);
          } else if (msg.cancelled) {
            showFeedback(`Captura cancelada. ${state.rawProfiles.length} perfis mantidos.`, 'info');
          } else {
            showFeedback(`Captura concluída! ${state.rawProfiles.length} perfis coletados.`, 'success');
          }
        }
      }

      if (msg.type === 'AMTECH_RUN_STATE') {
        state.isRunning = Boolean(msg.isRunning);
        state.isPaused = Boolean(msg.isPaused);
        if (msg.progress) {
          state.progress = msg.progress;
        }
        renderRunningState();
      }

      if (msg.type === 'AMTECH_HISTORY_UPDATED') {
        loadFromStorage().then(() => renderAll());
      }
    });
  }

  // Init
  async function init() {
    await loadFromStorage();
    renderSettingsToUI();
    renderAll();
    bindEvents();
    await syncWithContentScript();
  }

  init();
})();
