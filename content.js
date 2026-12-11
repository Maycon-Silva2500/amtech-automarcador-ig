/* AMTech AutoMarcador IG — Content Script (Capture, HUD Overlay & Automation Engine) */

(() => {
  'use strict';

  if (window.__AMTECH_AUTOMARCADOR_LOADED__) {
    return;
  }
  window.__AMTECH_AUTOMARCADOR_LOADED__ = true;

  const IG_APP_ID = '936619743392459';
  const STORAGE_KEYS = {
    RAW_PROFILES: 'amtech_raw_profiles',
    PROGRESS: 'amtech_progress',
    TAGGED_HISTORY: 'amtech_tagged_history',
  };

  const BLOCK_PATTERNS = [
    /tente novamente mais tarde/i,
    /try again later/i,
    /action blocked/i,
    /ação bloqueada/i,
    /restringimos determinadas atividades/i,
    /we restrict certain activity/i,
    /não foi possível publicar/i,
    /couldn'?t post comment/i,
    /comentário não foi publicado/i,
    /limite de comentários/i,
    /comment limit/i,
    /suspicious activity/i,
    /atividade suspeita/i,
  ];

  // Runtime State
  const runtime = {
    isCapturing: false,
    captureCancelled: false,
    isRunning: false,
    isPaused: false,
    stopRequested: false,
    currentBlock: 0,
    totalBlocks: 0,
    taggedCount: 0,
    totalProfiles: 0,
    statusText: 'Ocioso',
    hud: null,
  };

  // =========================================================================
  // Utilities
  // =========================================================================

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : '';
  }

  function normalizeUsername(raw) {
    let val = String(raw || '').trim();
    const urlMatch = val.match(/instagram\.com\/([a-zA-Z0-9._]+)/i);
    if (urlMatch) {
      val = urlMatch[1];
    }
    return val
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '')
      .toLowerCase();
  }

  function formatCountdown(totalSeconds) {
    const sec = Math.max(0, Math.ceil(totalSeconds));
    if (sec < 60) {
      return `${sec}s`;
    }
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  function getIgHeaders() {
    const headers = {
      'x-ig-app-id': IG_APP_ID,
      'x-requested-with': 'XMLHttpRequest',
      'x-asbd-id': '129477',
      accept: '*/*',
    };
    const csrf = getCookie('csrftoken');
    if (csrf) {
      headers['x-csrftoken'] = csrf;
    }
    try {
      const claim = window.sessionStorage.getItem('www-claim-v2');
      if (claim) headers['x-ig-www-claim'] = claim;
    } catch (_) {
      // Ignore sessionStorage restrictions
    }
    return headers;
  }

  function safeSendMessage(payload) {
    try {
      chrome.runtime.sendMessage(payload, () => {
        // Ignore "Receiving end does not exist" when popup is closed
        void chrome.runtime.lastError;
      });
    } catch (_) {
      // Extension context may be invalidated on reload
    }
  }

  // =========================================================================
  // Logged-in User Detection & Multi-Fallback User ID Resolution
  // =========================================================================

  function detectUsernameFromDOM() {
    // Strategy 1: Profile picture alt text in navigation sidebar
    const imgs = document.querySelectorAll('nav img[alt], header img[alt], a[href^="/"] img[alt]');
    for (const img of imgs) {
      const alt = (img.getAttribute('alt') || '').trim();
      const ptMatch = alt.match(/^Foto do perfil de ([a-zA-Z0-9._]+)$/i);
      if (ptMatch) return normalizeUsername(ptMatch[1]);
      const enMatch = alt.match(/^([a-zA-Z0-9._]+)'s profile picture$/i);
      if (enMatch) return normalizeUsername(enMatch[1]);
    }

    // Strategy 2: Navigation link with profile avatar
    const reserved = new Set([
      '', 'explore', 'reels', 'direct', 'accounts', 'p', 'reel', 'stories', 'tv', 'notifications', 'create',
    ]);
    const navLinks = document.querySelectorAll('nav a[href^="/"], aside a[href^="/"]');
    for (const link of navLinks) {
      const href = link.getAttribute('href') || '';
      const m = href.match(/^\/([a-zA-Z0-9._]+)\/?$/);
      if (m && !reserved.has(m[1].toLowerCase()) && link.querySelector('img')) {
        return normalizeUsername(m[1]);
      }
    }

    // Strategy 3: Embedded JSON scripts in page (works even on mobile/collapsed nav)
    const scripts = document.querySelectorAll('script[type="application/json"]');
    for (const sc of scripts) {
      const txt = sc.textContent || '';
      if (txt.includes('"username"') && (txt.includes('"viewer"') || txt.includes('"viewerId"'))) {
        const m = txt.match(/"viewer"\s*:\s*\{[^}]*"username"\s*:\s*"([a-zA-Z0-9._]+)"/);
        if (m) return normalizeUsername(m[1]);
      }
    }

    return '';
  }

  async function detectLoggedInUsername() {
    const fromDom = detectUsernameFromDOM();
    if (fromDom) return fromDom;

    // Strategy 4: Query Instagram Web API using ds_user_id cookie
    const dsUserId = getCookie('ds_user_id');
    if (dsUserId) {
      try {
        const res = await fetch(`https://www.instagram.com/api/v1/users/${encodeURIComponent(dsUserId)}/info/`, {
          method: 'GET',
          credentials: 'include',
          headers: getIgHeaders(),
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.user?.username) {
            return normalizeUsername(json.user.username);
          }
        }
      } catch (_) {
        // Ignore network errors on fallback
      }
    }

    return '';
  }

  function extractUserIdFromText(htmlOrJson, cleanUser) {
    if (!htmlOrJson) return null;
    const escaped = cleanUser.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`"id"\\s*:\\s*"(\\d{5,})"\\s*,\\s*"username"\\s*:\\s*"${escaped}"`, 'i'),
      new RegExp(`"username"\\s*:\\s*"${escaped}"[^}]{0,220}?"id"\\s*:\\s*"(\\d{5,})"`, 'i'),
      new RegExp(`"pk"\\s*:\\s*"?(\\d{5,})"?[^}]{0,220}?"username"\\s*:\\s*"${escaped}"`, 'i'),
      /"profile_id"\s*:\s*"(\d{5,})"/,
      /"profilePage_(\d{5,})"/,
    ];
    for (const re of patterns) {
      const m = htmlOrJson.match(re);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  async function resolveUserId(cleanUser) {
    // 1. Fast path: if target is the logged-in account, use ds_user_id cookie directly
    const dsUserId = getCookie('ds_user_id');
    if (dsUserId) {
      const domUser = detectUsernameFromDOM();
      if (domUser && domUser === cleanUser) {
        return dsUserId;
      }
      // Verify via /users/{ds_user_id}/info/ if DOM didn't have it
      if (!domUser) {
        try {
          const meRes = await fetch(`https://www.instagram.com/api/v1/users/${encodeURIComponent(dsUserId)}/info/`, {
            method: 'GET',
            credentials: 'include',
            headers: getIgHeaders(),
          });
          if (meRes.ok) {
            const meJson = await meRes.json();
            if (normalizeUsername(meJson?.user?.username) === cleanUser) {
              return dsUserId;
            }
          }
        } catch (_) {
          // Continue to next strategies
        }
      }
    }

    // 2. Standard web_profile_info endpoint
    try {
      const profileUrl = `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(cleanUser)}`;
      const profileRes = await fetch(profileUrl, {
        method: 'GET',
        credentials: 'include',
        headers: getIgHeaders(),
      });
      if (profileRes.status === 401 || profileRes.status === 403) {
        throw new Error('Sessão expirada ou sem permissão. Verifique se você está logado no Instagram.');
      }
      if (profileRes.status === 429) {
        throw new Error('Instagram limitou temporariamente as requisições (429). Aguarde alguns minutos.');
      }
      if (profileRes.ok) {
        const profileJson = await profileRes.json();
        const id = profileJson?.data?.user?.id;
        if (id) return String(id);
      }
    } catch (err) {
      if (err.message && (err.message.includes('Sessão expirada') || err.message.includes('429'))) {
        throw err;
      }
    }

    // 3. Fallback: Instagram Web topsearch API (very reliable when web_profile_info returns 404)
    try {
      const searchUrl = `https://www.instagram.com/api/v1/web/search/topsearch/?context=blended&query=${encodeURIComponent(cleanUser)}`;
      const searchRes = await fetch(searchUrl, {
        method: 'GET',
        credentials: 'include',
        headers: getIgHeaders(),
      });
      if (searchRes.ok) {
        const searchJson = await searchRes.json();
        const users = Array.isArray(searchJson?.users) ? searchJson.users : [];
        const exact = users.find((item) => normalizeUsername(item?.user?.username) === cleanUser);
        if (exact?.user?.pk) {
          return String(exact.user.pk);
        }
      }
    } catch (_) {
      // Continue to HTML fallback
    }

    // 4. Fallback: Parse current page scripts if user is already viewing instagram.com/<cleanUser>/
    const currentPathUser = normalizeUsername(window.location.pathname.split('/').filter(Boolean)[0] || '');
    if (currentPathUser === cleanUser) {
      const scripts = document.querySelectorAll('script[type="application/json"]');
      for (const sc of scripts) {
        const foundId = extractUserIdFromText(sc.textContent || '', cleanUser);
        if (foundId) return foundId;
      }
    }

    // 5. Fallback: Fetch profile HTML directly and extract profile_id
    try {
      const pageRes = await fetch(`https://www.instagram.com/${encodeURIComponent(cleanUser)}/`, {
        method: 'GET',
        credentials: 'include',
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const foundId = extractUserIdFromText(html, cleanUser);
        if (foundId) return foundId;
      }
    } catch (_) {
      // Fall through to error
    }

    throw new Error(`Perfil @${cleanUser} não encontrado. Confira se o @ está correto (sem espaços) e se você está logado no Instagram.`);
  }

  // =========================================================================
  // Profile Capture via Instagram Web Session
  // =========================================================================

  async function captureProfiles(username, captureType) {
    if (runtime.isCapturing) {
      return { ok: false, error: 'Já existe uma captura em andamento.' };
    }

    const cleanUser = normalizeUsername(username);
    const type = captureType === 'followers' ? 'followers' : 'following';

    if (!cleanUser) {
      return { ok: false, error: 'Nome de usuário inválido.' };
    }

    runtime.isCapturing = true;
    runtime.captureCancelled = false;

    const collected = new Set();

    const report = (status, extra = {}) => {
      safeSendMessage({
        type: 'AMTECH_CAPTURE_PROGRESS',
        count: collected.size,
        status,
        ...extra,
      });
    };

    (async () => {
      try {
        report(`Consultando @${cleanUser}...`);

        const userId = await resolveUserId(cleanUser);

        const label = type === 'followers' ? 'seguidores' : 'seguindo';
        let nextMaxId = null;
        let page = 0;

        do {
          if (runtime.captureCancelled) break;

          page += 1;
          const qs = new URLSearchParams({ count: '50' });
          if (nextMaxId) qs.set('max_id', nextMaxId);

          const endpoint = `https://www.instagram.com/api/v1/friendships/${encodeURIComponent(userId)}/${type}/?${qs.toString()}`;
          report(`Capturando ${label} (página ${page})...`);

          const res = await fetch(endpoint, {
            method: 'GET',
            credentials: 'include',
            headers: getIgHeaders(),
          });

          if (res.status === 429) {
            throw new Error(`Limite de requisições atingido na página ${page}. ${collected.size} perfis salvos até o momento.`);
          }
          if (!res.ok) {
            throw new Error(`Erro ao paginar ${label} (HTTP ${res.status}).`);
          }

          const data = await res.json();
          const users = Array.isArray(data?.users) ? data.users : [];
          for (const u of users) {
            if (u && u.username) {
              const norm = normalizeUsername(u.username);
              if (norm) collected.add(norm);
            }
          }

          report(`Capturando ${label} (página ${page})...`);

          nextMaxId = data?.next_max_id || null;

          if (nextMaxId && !runtime.captureCancelled) {
            // Human-like delay between API pages to avoid 429
            await sleep(randomInt(850, 1550));
          }
        } while (nextMaxId && !runtime.captureCancelled);

        const list = Array.from(collected);
        await chrome.storage.local.set({ [STORAGE_KEYS.RAW_PROFILES]: list });

        runtime.isCapturing = false;
        report(
          runtime.captureCancelled ? 'Captura cancelada.' : 'Captura concluída!',
          {
            done: true,
            cancelled: runtime.captureCancelled,
            profiles: list,
          }
        );
      } catch (err) {
        const list = Array.from(collected);
        if (list.length > 0) {
          await chrome.storage.local.set({ [STORAGE_KEYS.RAW_PROFILES]: list });
        }
        runtime.isCapturing = false;
        report('Erro na captura.', {
          done: true,
          error: err.message || 'Erro inesperado durante a captura.',
          profiles: list.length > 0 ? list : undefined,
        });
      }
    })();

    return { ok: true };
  }

  // =========================================================================
  // Floating HUD Overlay
  // =========================================================================

  function ensureHUD() {
    let root = document.getElementById('amtech-hud-root');
    if (root && runtime.hud) {
      return runtime.hud;
    }

    if (root) root.remove();

    root = document.createElement('div');
    root.id = 'amtech-hud-root';
    root.innerHTML = `
      <div class="amtech-hud-header">
        <div class="amtech-hud-brand">
          <span class="amtech-hud-dot running" data-hud="dot"></span>
          <span class="amtech-hud-title">AMTech AutoMarcador</span>
        </div>
        <div class="amtech-hud-header-actions">
          <button type="button" class="amtech-hud-icon-btn" data-hud="minimize" title="Minimizar/Expandir">−</button>
          <button type="button" class="amtech-hud-icon-btn" data-hud="close" title="Fechar painel">×</button>
        </div>
      </div>
      <div class="amtech-hud-body">
        <div class="amtech-hud-status-box" data-hud="statusBox">
          <div class="amtech-hud-status-row">
            <span class="amtech-hud-status-text" data-hud="statusText">Preparando...</span>
            <span class="amtech-hud-timer" data-hud="timer">--</span>
          </div>
          <div class="amtech-hud-subtext" data-hud="subText">Inicializando motor de marcações</div>
        </div>
        <div class="amtech-hud-progress-wrap">
          <div class="amtech-hud-counter" data-hud="counter">Comentário 0 de 0 — 0/0 perfis marcados</div>
          <div class="amtech-hud-track">
            <div class="amtech-hud-bar" data-hud="bar"></div>
          </div>
        </div>
        <div class="amtech-hud-controls">
          <button type="button" class="amtech-hud-btn amtech-hud-btn-pause" data-hud="pause">Pausar</button>
          <button type="button" class="amtech-hud-btn amtech-hud-btn-stop" data-hud="stop">Parar</button>
        </div>
      </div>
      <div class="amtech-hud-footer">
        Desenvolvido por <strong>AMTech</strong> • @AMTech.ofc
      </div>
    `;

    document.body.appendChild(root);

    const hud = {
      root,
      dot: root.querySelector('[data-hud="dot"]'),
      minimizeBtn: root.querySelector('[data-hud="minimize"]'),
      closeBtn: root.querySelector('[data-hud="close"]'),
      statusBox: root.querySelector('[data-hud="statusBox"]'),
      statusText: root.querySelector('[data-hud="statusText"]'),
      timer: root.querySelector('[data-hud="timer"]'),
      subText: root.querySelector('[data-hud="subText"]'),
      counter: root.querySelector('[data-hud="counter"]'),
      bar: root.querySelector('[data-hud="bar"]'),
      pauseBtn: root.querySelector('[data-hud="pause"]'),
      stopBtn: root.querySelector('[data-hud="stop"]'),
    };

    hud.minimizeBtn.addEventListener('click', () => {
      const minimized = root.classList.toggle('amtech-hud-minimized');
      hud.minimizeBtn.textContent = minimized ? '+' : '−';
    });

    hud.closeBtn.addEventListener('click', () => {
      if (runtime.isRunning) {
        stopTagging();
      }
      root.remove();
      runtime.hud = null;
    });

    hud.pauseBtn.addEventListener('click', () => {
      togglePause();
    });

    hud.stopBtn.addEventListener('click', () => {
      stopTagging();
    });

    runtime.hud = hud;
    return hud;
  }

  function updateHUD({
    status,
    subText,
    timer,
    mode, // 'running' | 'paused' | 'cooldown' | 'success' | 'error'
    currentBlock,
    totalBlocks,
    taggedCount,
    totalProfiles,
  }) {
    const hud = ensureHUD();

    if (typeof status === 'string') {
      runtime.statusText = status;
      hud.statusText.textContent = status;
    }
    if (typeof subText === 'string') {
      hud.subText.textContent = subText;
    }
    if (typeof timer === 'string') {
      hud.timer.textContent = timer;
    }

    if (mode) {
      hud.dot.className = `amtech-hud-dot ${mode}`;
      hud.statusBox.classList.toggle('is-error', mode === 'error');
      hud.statusBox.classList.toggle('is-success', mode === 'success');
    }

    if (typeof currentBlock === 'number') runtime.currentBlock = currentBlock;
    if (typeof totalBlocks === 'number') runtime.totalBlocks = totalBlocks;
    if (typeof taggedCount === 'number') runtime.taggedCount = taggedCount;
    if (typeof totalProfiles === 'number') runtime.totalProfiles = totalProfiles;

    const pct = runtime.totalBlocks > 0
      ? Math.min(100, Math.round((runtime.currentBlock / runtime.totalBlocks) * 100))
      : 0;

    hud.counter.textContent = `Comentário ${runtime.currentBlock} de ${runtime.totalBlocks} — ${runtime.taggedCount}/${runtime.totalProfiles} perfis marcados`;
    hud.bar.style.width = `${pct}%`;

    hud.pauseBtn.disabled = !runtime.isRunning;
    hud.stopBtn.disabled = !runtime.isRunning;
    hud.pauseBtn.textContent = runtime.isPaused ? 'Retomar' : 'Pausar';
    hud.pauseBtn.classList.toggle('is-paused', runtime.isPaused);
  }

  // =========================================================================
  // Visual Detection of Comment Field & Post Button
  // =========================================================================

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 10 && rect.height > 10;
  }

  function findActiveCommentInput() {
    const selectors = [
      'textarea[aria-label*="comentário" i]',
      'textarea[aria-label*="comment" i]',
      'textarea[placeholder*="comentário" i]',
      'textarea[placeholder*="comment" i]',
      'div[role="textbox"][contenteditable="true"][aria-label*="comentário" i]',
      'div[role="textbox"][contenteditable="true"][aria-label*="comment" i]',
      'div[role="dialog"] textarea',
      'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
      'article form textarea',
      'form textarea',
      'div[role="textbox"][contenteditable="true"]',
    ];

    const candidates = [];
    const seen = new Set();

    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (seen.has(node)) continue;
        if (node.closest('#amtech-hud-root')) continue;
        if (!isElementVisible(node)) continue;
        seen.add(node);
        candidates.push(node);
      }
    }

    if (candidates.length === 0) return null;

    // Prioritize comment fields inside an active modal/dialog (post modal or Reel comment sheet)
    const inDialog = candidates.filter((c) => Boolean(c.closest('div[role="dialog"]')));
    const pool = inDialog.length > 0 ? inDialog : candidates;

    // Pick the one closest to the viewport center
    const vh = window.innerHeight / 2;
    const vw = window.innerWidth / 2;

    pool.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const da = Math.hypot((ra.left + ra.right) / 2 - vw, (ra.top + ra.bottom) / 2 - vh);
      const db = Math.hypot((rb.left + rb.right) / 2 - vw, (rb.top + rb.bottom) / 2 - vh);
      return da - db;
    });

    return pool[0];
  }

  function findPostButton(inputEl) {
    const containers = [];
    const form = inputEl.closest('form');
    if (form) containers.push(form);
    if (inputEl.parentElement) containers.push(inputEl.parentElement);
    if (inputEl.parentElement?.parentElement) containers.push(inputEl.parentElement.parentElement);
    const dialog = inputEl.closest('div[role="dialog"]');
    if (dialog) containers.push(dialog);

    const postTextRegex = /^(publicar|post|enviar|send)$/i;

    for (const container of containers) {
      // 1. Explicit submit button
      const submitBtns = container.querySelectorAll('button[type="submit"]');
      for (const btn of submitBtns) {
        if (!btn.disabled && btn.getAttribute('aria-disabled') !== 'true' && isElementVisible(btn)) {
          return btn;
        }
      }

      // 2. Button or role="button" with Publicar / Post label
      const clickable = container.querySelectorAll('button, div[role="button"]');
      for (const btn of clickable) {
        if (btn.closest('#amtech-hud-root')) continue;
        const text = (btn.textContent || '').trim();
        if (postTextRegex.test(text) && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true' && isElementVisible(btn)) {
          return btn;
        }
      }
    }

    return null;
  }

  // =========================================================================
  // Block / Rate-Limit Detection on Page
  // =========================================================================

  function detectInstagramBlockOnPage() {
    const scopes = document.querySelectorAll(
      'div[role="dialog"], div[role="alert"], div[role="status"], span, p'
    );

    // Check high-signal containers first (dialogs & alerts)
    const highSignal = document.querySelectorAll('div[role="dialog"], div[role="alert"]');
    for (const node of highSignal) {
      if (node.closest('#amtech-hud-root')) continue;
      if (!isElementVisible(node)) continue;
      const text = (node.innerText || node.textContent || '').trim();
      if (!text || text.length > 800) continue;
      for (const regex of BLOCK_PATTERNS) {
        const match = text.match(regex);
        if (match) {
          return match[0];
        }
      }
    }

    // Check inline error messages near comment forms
    const forms = document.querySelectorAll('form');
    for (const form of forms) {
      const container = form.parentElement || form;
      const text = (container.innerText || '').trim();
      if (!text || text.length > 600) continue;
      for (const regex of BLOCK_PATTERNS) {
        const match = text.match(regex);
        if (match) {
          return match[0];
        }
      }
    }

    void scopes;
    return null;
  }

  // =========================================================================
  // React-Compatible Typing & Submission Engine
  // =========================================================================

  function simulateClick(el) {
    const opts = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  }

  function setNativeValueFallback(el, text) {
    if (el.tagName === 'TEXTAREA') {
      const descriptor = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
      if (descriptor && descriptor.set) {
        descriptor.set.call(el, text);
      } else {
        el.value = text;
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.isContentEditable) {
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    }
  }

  function getFieldText(el) {
    if (!el) return '';
    return el.tagName === 'TEXTAREA' ? (el.value || '') : (el.textContent || '');
  }

  async function typeAndPostComment(commentText) {
    let inputEl = findActiveCommentInput();
    if (!inputEl) {
      throw new Error('Campo de comentário não encontrado na tela. Abra uma publicação ou os comentários do Reel.');
    }

    // 1. Scroll smoothly into view and focus
    inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    await sleep(350);

    simulateClick(inputEl);
    inputEl.focus();
    await sleep(280);

    // React on Instagram sometimes replaces the textarea node on focus
    if (!inputEl.isConnected) {
      inputEl = findActiveCommentInput();
      if (!inputEl) {
        throw new Error('O campo de comentário foi fechado ou recarregado.');
      }
      inputEl.focus();
      await sleep(200);
    }

    // 2. Clear existing text & insert via execCommand('insertText')
    try {
      if (inputEl.tagName === 'TEXTAREA') {
        inputEl.select();
      } else if (inputEl.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(inputEl);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      document.execCommand('insertText', false, commentText);
    } catch (_) {
      // Fall through to native setter check
    }

    await sleep(180);

    // 3. Fallback if execCommand did not update React controlled value
    if (getFieldText(inputEl).trim() !== commentText.trim()) {
      setNativeValueFallback(inputEl, commentText);
    }

    // 4. Wait ~1.5s for Instagram's "Publicar / Post" button to become enabled
    await sleep(randomInt(1400, 1750));

    if (runtime.stopRequested) return false;

    const postBtn = findPostButton(inputEl);
    if (postBtn) {
      simulateClick(postBtn);
    } else {
      // Fallback: press Enter on the comment input
      const enterOpts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      inputEl.dispatchEvent(new KeyboardEvent('keydown', enterOpts));
      inputEl.dispatchEvent(new KeyboardEvent('keypress', enterOpts));
      inputEl.dispatchEvent(new KeyboardEvent('keyup', enterOpts));
    }

    // 5. Wait for submission to settle
    await sleep(2000);
    return true;
  }

  // =========================================================================
  // Automation Loop (Blocks, Anti-Spam, Jitter, Cooldown, Smart Resume)
  // =========================================================================

  function buildBlocks(profiles, mentionsPerComment) {
    const size = Math.max(1, Number(mentionsPerComment) || 3);
    const blocks = [];
    for (let i = 0; i < profiles.length; i += size) {
      blocks.push(profiles.slice(i, i + size));
    }
    return blocks;
  }

  function composeComment(blockProfiles, blockIndex, settings) {
    const mentions = blockProfiles.map((u) => `@${u}`).join(' ');
    const parts = [];

    if (settings.prefix) parts.push(settings.prefix);
    parts.push(mentions);
    if (settings.suffix) parts.push(settings.suffix);

    if (settings.rotateEmojis) {
      const emojis = Array.isArray(settings.emojis) && settings.emojis.length > 0
        ? settings.emojis
        : ['🔥', '🚀', '👏', '🙌', '✨'];
      const emoji = emojis[blockIndex % emojis.length];
      parts.push(emoji);
    }

    return parts.join(' ');
  }

  function extractPostKey(urlStr) {
    try {
      const u = new URL(urlStr || window.location.href);
      const m = u.pathname.match(/\/(p|reel|tv)\/([^/]+)/i);
      if (m) return `/${m[1].toLowerCase()}/${m[2]}/`;
      const p = u.pathname.replace(/\/+$/, '');
      return p ? `${p}/` : '/geral/';
    } catch (_) {
      return '/geral/';
    }
  }

  async function loadTaggedHistory() {
    const data = await chrome.storage.local.get(STORAGE_KEYS.TAGGED_HISTORY);
    const raw = data[STORAGE_KEYS.TAGGED_HISTORY];
    return raw && typeof raw === 'object' ? raw : {};
  }

  async function getTaggedSet(scope, postKey) {
    const history = await loadTaggedHistory();
    const set = new Set();
    if (scope === 'global') {
      for (const entry of Object.values(history)) {
        if (entry && entry.users && typeof entry.users === 'object') {
          for (const u of Object.keys(entry.users)) set.add(normalizeUsername(u));
        }
      }
    } else {
      const entry = history[postKey];
      if (entry && entry.users && typeof entry.users === 'object') {
        for (const u of Object.keys(entry.users)) set.add(normalizeUsername(u));
      }
    }
    return set;
  }

  async function recordTaggedProfiles(usernames, postUrl) {
    if (!Array.isArray(usernames) || usernames.length === 0) return;
    const postKey = extractPostKey(postUrl);
    const history = await loadTaggedHistory();
    const existing = history[postKey] && typeof history[postKey] === 'object'
      ? history[postKey]
      : { postUrl, updatedAt: Date.now(), users: {} };

    const now = Date.now();
    for (const u of usernames) {
      const norm = normalizeUsername(u);
      if (norm) {
        existing.users[norm] = now;
      }
    }
    existing.postUrl = postUrl;
    existing.updatedAt = now;
    history[postKey] = existing;

    await chrome.storage.local.set({ [STORAGE_KEYS.TAGGED_HISTORY]: history });
    safeSendMessage({
      type: 'AMTECH_HISTORY_UPDATED',
      postKey,
    });
  }

  async function saveProgress(lastBlockIndex, totalBlocks, taggedCount, totalProfiles) {
    const progress = {
      lastBlockIndex,
      totalBlocks,
      taggedCount,
      totalProfiles,
      postUrl: window.location.href,
      updatedAt: Date.now(),
    };
    await chrome.storage.local.set({ [STORAGE_KEYS.PROGRESS]: progress });
    safeSendMessage({
      type: 'AMTECH_RUN_STATE',
      isRunning: runtime.isRunning,
      isPaused: runtime.isPaused,
      progress,
    });
  }

  async function waitWithCountdown(totalSeconds, statusLabel, mode, subText) {
    let remaining = Math.max(1, Math.ceil(totalSeconds));

    while (remaining > 0) {
      if (runtime.stopRequested) return false;

      // Check for Instagram block alerts even during wait
      const blockMsg = detectInstagramBlockOnPage();
      if (blockMsg) {
        throw new Error(`BLOQUEIO_IG:${blockMsg}`);
      }

      if (runtime.isPaused) {
        updateHUD({
          status: 'Pausado pelo usuário',
          subText: 'Clique em Retomar para continuar de onde parou.',
          timer: formatCountdown(remaining),
          mode: 'paused',
        });
        await sleep(400);
        continue;
      }

      updateHUD({
        status: statusLabel,
        subText,
        timer: formatCountdown(remaining),
        mode,
      });

      await sleep(1000);
      remaining -= 1;
    }

    return !runtime.stopRequested;
  }

  function togglePause() {
    if (!runtime.isRunning) return;
    runtime.isPaused = !runtime.isPaused;
    updateHUD({
      status: runtime.isPaused ? 'Pausado pelo usuário' : 'Retomando...',
      mode: runtime.isPaused ? 'paused' : 'running',
    });
    safeSendMessage({
      type: 'AMTECH_RUN_STATE',
      isRunning: runtime.isRunning,
      isPaused: runtime.isPaused,
    });
  }

  function stopTagging() {
    runtime.stopRequested = true;
    runtime.isRunning = false;
    runtime.isPaused = false;
    if (runtime.hud) {
      updateHUD({
        status: 'Execução interrompida',
        subText: 'Progresso salvo. Você pode retomar quando quiser.',
        timer: '--',
        mode: 'error',
      });
    }
    safeSendMessage({
      type: 'AMTECH_RUN_STATE',
      isRunning: false,
      isPaused: false,
    });
  }

  async function startTagging({ profiles, settings, startBlockIndex = 0 }) {
    if (runtime.isRunning) {
      return { ok: false, error: 'A automação já está em execução nesta aba.' };
    }

    const inputEl = findActiveCommentInput();
    if (!inputEl) {
      return {
        ok: false,
        error: 'Nenhum campo de comentário visível nesta tela. Abra uma publicação (/p/...) ou clique no ícone de comentários do Reel (/reel/...) e tente novamente.',
      };
    }

    const safeSettings = {
      mentionsPerComment: Math.max(1, Number(settings?.mentionsPerComment) || 3),
      prefix: String(settings?.prefix || '').trim(),
      suffix: String(settings?.suffix || '').trim(),
      rotateEmojis: Boolean(settings?.rotateEmojis),
      emojis: Array.isArray(settings?.emojis) ? settings.emojis : ['🔥', '🚀', '👏', '🙌', '✨'],
      baseIntervalSec: Math.max(20, Number(settings?.baseIntervalSec) || 45),
      cooldownEvery: Math.max(1, Number(settings?.cooldownEvery) || 10),
      cooldownMinutes: Math.max(1, Number(settings?.cooldownMinutes) || 10),
      skipAlreadyTagged: settings?.skipAlreadyTagged !== false,
      skipScope: settings?.skipScope === 'global' ? 'global' : 'post',
    };

    let cleanProfiles = Array.from(new Set((profiles || []).map(normalizeUsername).filter(Boolean)));
    const postKey = extractPostKey(window.location.href);

    if (safeSettings.skipAlreadyTagged) {
      const alreadyTagged = await getTaggedSet(safeSettings.skipScope, postKey);
      cleanProfiles = cleanProfiles.filter((u) => !alreadyTagged.has(u));
    }

    if (cleanProfiles.length === 0) {
      return {
        ok: false,
        error: safeSettings.skipAlreadyTagged
          ? 'Todos os perfis da lista já foram marcados! Veja na aba Lista → Já Marcados.'
          : 'Lista de perfis vazia.',
      };
    }

    const blocks = buildBlocks(cleanProfiles, safeSettings.mentionsPerComment);
    const startIdx = Math.max(0, Math.min(Number(startBlockIndex) || 0, blocks.length));

    if (startIdx >= blocks.length) {
      return { ok: false, error: 'Todos os blocos desta lista já foram enviados. Reinicie do zero.' };
    }

    runtime.isRunning = true;
    runtime.isPaused = false;
    runtime.stopRequested = false;

    const initialTagged = blocks.slice(0, startIdx).reduce((acc, b) => acc + b.length, 0);

    ensureHUD();
    updateHUD({
      status: 'Iniciando marcações...',
      subText: `${cleanProfiles.length} perfis divididos em ${blocks.length} comentários`,
      timer: '--',
      mode: 'running',
      currentBlock: startIdx,
      totalBlocks: blocks.length,
      taggedCount: initialTagged,
      totalProfiles: cleanProfiles.length,
    });

    // Run async engine
    (async () => {
      let sentSinceCooldown = 0;
      let taggedCount = initialTagged;

      try {
        for (let i = startIdx; i < blocks.length; i += 1) {
          if (runtime.stopRequested) break;

          // Respect pause before typing
          while (runtime.isPaused && !runtime.stopRequested) {
            updateHUD({
              status: 'Pausado pelo usuário',
              subText: 'Clique em Retomar para continuar.',
              timer: 'PAUSA',
              mode: 'paused',
            });
            await sleep(400);
          }
          if (runtime.stopRequested) break;

          // Pre-send block detection
          const preBlock = detectInstagramBlockOnPage();
          if (preBlock) {
            throw new Error(`BLOQUEIO_IG:${preBlock}`);
          }

          const block = blocks[i];
          const commentText = composeComment(block, i, safeSettings);

          updateHUD({
            status: 'Digitando marcações...',
            subText: commentText,
            timer: '...',
            mode: 'running',
            currentBlock: i,
            totalBlocks: blocks.length,
            taggedCount,
            totalProfiles: cleanProfiles.length,
          });

          const posted = await typeAndPostComment(commentText);
          if (!posted || runtime.stopRequested) break;

          // Post-send block detection
          const postBlock = detectInstagramBlockOnPage();
          if (postBlock) {
            throw new Error(`BLOQUEIO_IG:${postBlock}`);
          }

          taggedCount += block.length;
          sentSinceCooldown += 1;

          // Record tagged profiles in permanent history so they won't be tagged again
          await recordTaggedProfiles(block, window.location.href);

          // Save smart resume progress
          await saveProgress(i + 1, blocks.length, taggedCount, cleanProfiles.length);

          updateHUD({
            status: 'Comentário enviado!',
            subText: commentText,
            timer: 'OK',
            mode: 'running',
            currentBlock: i + 1,
            totalBlocks: blocks.length,
            taggedCount,
            totalProfiles: cleanProfiles.length,
          });

          // If this was the last block, finish!
          if (i + 1 >= blocks.length) {
            break;
          }

          // Check automatic Cooldown
          if (sentSinceCooldown >= safeSettings.cooldownEvery) {
            sentSinceCooldown = 0;
            const cooldownSec = safeSettings.cooldownMinutes * 60;
            const ok = await waitWithCountdown(
              cooldownSec,
              'Pausa de segurança (Cooldown)...',
              'cooldown',
              `Aguardando ${safeSettings.cooldownMinutes} min após ${safeSettings.cooldownEvery} comentários.`
            );
            if (!ok) break;
          } else {
            // Base interval + random jitter (-5s to +12s), minimum 15s
            const jitter = randomInt(-5, 12);
            const delaySec = Math.max(15, safeSettings.baseIntervalSec + jitter);
            const ok = await waitWithCountdown(
              delaySec,
              'Aguardando intervalo...',
              'running',
              `Próximo bloco (${i + 2}/${blocks.length}) com proteção anti-bloqueio.`
            );
            if (!ok) break;
          }
        }

        if (!runtime.stopRequested) {
          runtime.isRunning = false;
          runtime.isPaused = false;
          updateHUD({
            status: 'Marcações concluídas!',
            subText: `Todos os ${taggedCount} perfis foram marcados com sucesso.`,
            timer: '100%',
            mode: 'success',
            currentBlock: blocks.length,
            totalBlocks: blocks.length,
            taggedCount,
            totalProfiles: cleanProfiles.length,
          });
          safeSendMessage({
            type: 'AMTECH_RUN_STATE',
            isRunning: false,
            isPaused: false,
          });
        }
      } catch (err) {
        runtime.isRunning = false;
        runtime.isPaused = false;

        const isBlock = String(err.message || '').startsWith('BLOQUEIO_IG:');
        const cleanMsg = isBlock
          ? `Aviso detectado ("${err.message.replace('BLOQUEIO_IG:', '')}"). Execução interrompida para proteger sua conta.`
          : (err.message || 'Erro inesperado durante o envio.');

        updateHUD({
          status: isBlock ? 'Bloqueio detectado!' : 'Erro na execução',
          subText: cleanMsg,
          timer: 'PARADO',
          mode: 'error',
        });

        safeSendMessage({
          type: 'AMTECH_RUN_STATE',
          isRunning: false,
          isPaused: false,
        });
      }
    })();

    return { ok: true };
  }

  // =========================================================================
  // Message Listener (Popup <-> Content Script)
  // =========================================================================

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === 'AMTECH_PING') {
      sendResponse({
        ok: true,
        isRunning: runtime.isRunning,
        isPaused: runtime.isPaused,
        isCapturing: runtime.isCapturing,
        detectedUsername: detectUsernameFromDOM(),
        postKey: extractPostKey(window.location.href),
        statusText: runtime.statusText,
        currentBlock: runtime.currentBlock,
        totalBlocks: runtime.totalBlocks,
        taggedCount: runtime.taggedCount,
        totalProfiles: runtime.totalProfiles,
      });
      return false;
    }

    if (msg.type === 'AMTECH_DETECT_USER') {
      detectLoggedInUsername().then((username) => {
        if (username) {
          sendResponse({ ok: true, username });
        } else {
          sendResponse({ ok: false, error: 'Não foi possível detectar o @usuário logado.' });
        }
      });
      return true;
    }

    if (msg.type === 'AMTECH_START_CAPTURE') {
      captureProfiles(msg.username, msg.captureType).then(sendResponse);
      return true;
    }

    if (msg.type === 'AMTECH_CANCEL_CAPTURE') {
      runtime.captureCancelled = true;
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'AMTECH_START_TAGGING') {
      startTagging(msg).then(sendResponse);
      return true;
    }

    if (msg.type === 'AMTECH_TOGGLE_PAUSE') {
      togglePause();
      sendResponse({ ok: true, isPaused: runtime.isPaused });
      return false;
    }

    if (msg.type === 'AMTECH_STOP_TAGGING') {
      stopTagging();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
