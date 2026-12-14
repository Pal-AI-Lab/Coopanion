/*
 * Coopanion browser companion — page-side helper.
 *
 * The extension is a thin client: this script never sends anything by itself.
 * It shows a small selection toolbar, answers `coopanion:get-selection` with
 * the text the user selected plus the page title/URL, and, only when the user
 * asks for the whole page, answers `coopanion:get-page-text` with the title and
 * ordered visible text blocks. It never reads or sends raw HTML.
 */
(function () {
  'use strict';

  if (window.__coopanionPageHelper) return;
  window.__coopanionPageHelper = true;

  var Config = window.CoopanionConfig || null;
  var STORAGE_SETTINGS = Config ? Config.STORAGE.settings : 'coopanion.settings.v2';
  var MAX_SELECTION = Config ? Config.LIMITS.selection : 8000;
  var MAX_PAGE_TEXT = Config ? Config.LIMITS.pageText : 40000;
  var BLOCK_SELECTOR = 'h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,td,th,dd,dt';
  var SKIP_SELECTOR = 'script,style,noscript,template,svg,canvas,iframe,nav,header,footer,aside,form,button,select,textarea,[hidden],[aria-hidden="true"]';
  var settings = Config ? Config.normalizeSettings({}) : {
    selectionToolbar: true,
    selectionDisabledHosts: []
  };

  var HOST_ID = 'coopanion-selection-host';
  var BAR_ID = 'coopanion-selection-bar';
  var toolbarHost = null;
  var toolbarRoot = null;
  var toolbarBar = null;
  var currentSelection = '';
  var hideTimer = 0;
  var showTimer = 0;
  var visible = false;

  /* ---------------------------------------------------------------- */
  /* Settings                                                         */
  /* ---------------------------------------------------------------- */

  function applySettings(raw) {
    settings = Config ? Config.normalizeSettings(raw) : Object.assign({}, settings, raw || {});
    if (!isToolbarAllowed()) hideToolbar();
  }

  function loadSettings() {
    try {
      chrome.storage.local.get(STORAGE_SETTINGS, function (data) {
        if (data && data[STORAGE_SETTINGS]) applySettings(data[STORAGE_SETTINGS]);
      });
    } catch (err) {
      // Extension context can be invalidated after an update; keep defaults.
    }
  }

  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && changes[STORAGE_SETTINGS]) {
        applySettings(changes[STORAGE_SETTINGS].newValue || {});
      }
    });
  } catch (err) {
    // Ignore.
  }

  function hostname() {
    return String(location.hostname || '').toLowerCase().replace(/^www\./, '');
  }

  function isToolbarAllowed() {
    if (!settings.selectionToolbar) return false;
    var host = hostname();
    if (!host) return false;
    var disabled = settings.selectionDisabledHosts || [];
    for (var i = 0; i < disabled.length; i++) {
      var item = String(disabled[i] || '').toLowerCase();
      if (!item) continue;
      if (host === item || host.slice(-(item.length + 1)) === '.' + item) return false;
    }
    return true;
  }

  /* ---------------------------------------------------------------- */
  /* Selection toolbar                                                */
  /* ---------------------------------------------------------------- */

  function ensureToolbar() {
    if (toolbarHost) return;
    toolbarHost = document.createElement('div');
    toolbarHost.id = HOST_ID;
    toolbarHost.setAttribute('aria-hidden', 'true');
    toolbarHost.style.cssText = [
      'all: initial',
      'position: fixed',
      'left: 0',
      'top: 0',
      'z-index: 2147483647',
      'display: none',
      'width: max-content',
      'height: auto',
      'pointer-events: auto',
      'opacity: 0',
      'transform: translateY(4px)',
      'transition: opacity 110ms ease, transform 110ms ease'
    ].join(';');
    toolbarRoot = toolbarHost.attachShadow({ mode: 'closed' });
    toolbarRoot.innerHTML = [
      '<style>',
      ':host { all: initial; }',
      '.bar {',
      '  display: flex; align-items: center; gap: 1px; padding: 4px;',
      '  background: rgba(24, 24, 28, 0.94); color: #fff;',
      '  border: 1px solid rgba(255, 255, 255, 0.08);',
      '  border-radius: 12px;',
      '  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.26), 0 1px 2px rgba(0, 0, 0, 0.2);',
      '  font: 12px/1.2 "Segoe UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;',
      '  -webkit-font-smoothing: antialiased;',
      '  backdrop-filter: blur(14px);',
      '}',
      '.brand { width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; margin: 0 2px 0 3px; flex: 0 0 auto; }',
      '.brand svg { width: 18px; height: 18px; display: block; }',
      '.bar button {',
      '  appearance: none; -webkit-appearance: none; border: 0; background: transparent;',
      '  color: #f4f6ff; padding: 6px 8px; border-radius: 8px; font: inherit;',
      '  cursor: pointer; white-space: nowrap; line-height: 1;',
      '}',
      '.bar button:hover { background: rgba(255, 255, 255, 0.14); }',
      '.bar button:active { background: rgba(255, 255, 255, 0.2); }',
      '.bar button:focus-visible { outline: 2px solid #9db1ff; outline-offset: 1px; }',
      '.sep { width: 1px; height: 15px; background: rgba(255, 255, 255, 0.16); margin: 0 2px; flex: 0 0 auto; }',
      '</style>',
      '<div class="bar" id="' + BAR_ID + '" role="toolbar" aria-label="Coopanion 划词工具栏">',
      '  <span class="brand" aria-hidden="true">',
      '    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">',
      '      <path d="M4.6 14.7c0-4.2 3.3-7.1 7.5-7.1 3.5 0 6.2 2.1 7 5.1 1.5-.3 2.4-1.1 2.9-2.1.4 2.7-1 4.4-2.7 5.1-.8 3.1-3.5 5.2-7.2 5.2-4.2 0-7.5-2.5-7.5-6.2Z" fill="#7B93FF"/>',
      '      <circle cx="15.9" cy="13.2" r="1.15" fill="#121214"/>',
      '      <circle cx="16.25" cy="12.85" r=".36" fill="#fff"/>',
      '      <path d="M9.5 13.3c1.6-1 3.2-1 4.7 0" stroke="#121214" stroke-width="1" stroke-linecap="round"/>',
      '    </svg>',
      '  </span>',
      '  <button type="button" data-action="ask">问 Coo</button>',
      '  <span class="sep"></span>',
      '  <button type="button" data-action="explain">解释</button>',
      '  <button type="button" data-action="translate">翻译</button>',
      '  <button type="button" data-action="summarize">总结</button>',
      '</div>'
    ].join('');

    toolbarBar = toolbarRoot.getElementById(BAR_ID);
    toolbarRoot.addEventListener('mousedown', function (event) {
      event.preventDefault();
      event.stopPropagation();
    }, true);
    toolbarRoot.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button[data-action]') : null;
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      var action = button.getAttribute('data-action');
      var text = currentSelection || currentTextSelection();
      if (!text) {
        hideToolbar();
        return;
      }
      hideToolbar();
      try {
        var result = chrome.runtime.sendMessage({
          type: 'coopanion:selection-action',
          action: action,
          text: text
        });
        if (result && typeof result.catch === 'function') result.catch(function () {});
      } catch (err) {
        // Extension was reloaded; the user can use the toolbar button instead.
      }
    });
    (document.documentElement || document.body).appendChild(toolbarHost);
  }

  function currentTextSelection() {
    try {
      var sel = window.getSelection();
      return sel ? String(sel.toString() || '').trim() : '';
    } catch (err) {
      return '';
    }
  }

  function isEditableSelection(selection) {
    try {
      var node = selection && (selection.anchorNode || selection.focusNode);
      var element = node && (node.nodeType === 1 ? node : node.parentElement);
      if (!element || !element.closest) return false;
      return !!element.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
    } catch (err) {
      return false;
    }
  }

  function measureAndPlace(rect) {
    var width = toolbarHost.getBoundingClientRect().width || 180;
    var height = toolbarHost.getBoundingClientRect().height || 34;
    var gap = 9;
    var top = rect.top - height - gap;
    if (top < 8) top = rect.bottom + gap;
    if (top + height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - height - 8);
    var left = rect.left + rect.width / 2 - width / 2;
    var maxLeft = Math.max(8, window.innerWidth - width - 8);
    if (left < 8) left = 8;
    if (left > maxLeft) left = maxLeft;
    toolbarHost.style.left = Math.round(left) + 'px';
    toolbarHost.style.top = Math.round(top) + 'px';
  }

  function showToolbar(rect) {
    if (!isToolbarAllowed()) return;
    ensureToolbar();
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    toolbarHost.style.display = 'block';
    toolbarHost.style.pointerEvents = 'auto';
    toolbarHost.setAttribute('aria-hidden', 'false');
    measureAndPlace(rect);
    requestAnimationFrame(function () {
      if (!toolbarHost) return;
      toolbarHost.style.opacity = '1';
      toolbarHost.style.transform = 'translateY(0)';
      visible = true;
    });
  }

  function hideToolbar() {
    if (!toolbarHost) return;
    visible = false;
    currentSelection = '';
    toolbarHost.style.opacity = '0';
    toolbarHost.style.transform = 'translateY(4px)';
    toolbarHost.style.pointerEvents = 'none';
    toolbarHost.setAttribute('aria-hidden', 'true');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (!visible && toolbarHost) toolbarHost.style.display = 'none';
    }, 130);
  }

  function scheduleShowFromSelection() {
    if (!isToolbarAllowed()) return;
    clearTimeout(showTimer);
    showTimer = setTimeout(function () {
      var selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      if (isEditableSelection(selection)) return;
      var text = String(selection.toString() || '').trim();
      if (text.length < 2 || text.length > MAX_SELECTION) {
        hideToolbar();
        return;
      }
      var rect = selection.getRangeAt(0).getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) {
        var rects = selection.getRangeAt(0).getClientRects();
        if (!rects || !rects.length) return;
        rect = rects[rects.length - 1];
      }
      currentSelection = text;
      showToolbar(rect);
    }, 70);
  }

  function onMouseUp(event) {
    if (toolbarHost && (event.target === toolbarHost || toolbarHost.contains(event.target))) return;
    scheduleShowFromSelection();
  }

  function onKeyUp(event) {
    if (event.key === 'Escape') {
      hideToolbar();
      return;
    }
    if (event.shiftKey || event.key === 'Shift' || event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      || event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'Home' || event.key === 'End') {
      scheduleShowFromSelection();
    }
  }

  function onMouseDown(event) {
    if (toolbarHost && (event.target === toolbarHost || toolbarHost.contains(event.target))) return;
    hideToolbar();
  }

  function onScrollOrResize() {
    if (visible) hideToolbar();
  }

  document.addEventListener('mouseup', onMouseUp, true);
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('keyup', onKeyUp, true);
  document.addEventListener('selectionchange', function () {
    if (!visible) return;
    var selection = window.getSelection();
    if (!selection || selection.isCollapsed || !String(selection.toString() || '').trim()) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hideToolbar, 120);
    }
  }, true);
  window.addEventListener('scroll', onScrollOrResize, true);
  window.addEventListener('resize', onScrollOrResize, true);

  /* ---------------------------------------------------------------- */
  /* Whole-page text                                                  */
  /* ---------------------------------------------------------------- */

  function normalizeBlockText(value) {
    return String(value || '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * The title plus the visible text blocks of the page in document order.
   * Only rendered text leaves the page: no HTML, scripts, hidden nodes or
   * navigation chrome. The caller sends it only when the user asks for it.
   */
  function readPageText() {
    var title = String(document.title || '').trim();
    var text = '';
    try {
      var root = document.querySelector('article, main, [role="main"]') || document.body;
      if (root) {
        var blocks = root.querySelectorAll(BLOCK_SELECTOR);
        var seen = Object.create(null);
        var parts = [];
        var total = 0;
        for (var i = 0; i < blocks.length; i++) {
          var el = blocks[i];
          if (el.closest(SKIP_SELECTOR)) continue;
          // Keep the outermost matching block so nested paragraphs are not repeated.
          var parentBlock = el.parentElement && el.parentElement.closest(BLOCK_SELECTOR);
          if (parentBlock && root.contains(parentBlock)) continue;
          if (!el.getClientRects || el.getClientRects().length === 0) continue;
          var block = normalizeBlockText(el.innerText);
          if (!block || seen[block]) continue;
          seen[block] = true;
          parts.push(block);
          total += block.length;
          if (total >= MAX_PAGE_TEXT) break;
        }
        text = parts.join('\n\n');
      }
      if (text.length < 80 && document.body) text = normalizeBlockText(document.body.innerText);
    } catch (err) {
      text = '';
    }
    var full = (title ? title + '\n\n' : '') + text;
    return {
      ok: true,
      title: title.slice(0, 300),
      url: String(location.href || '').slice(0, 2000),
      text: full.slice(0, MAX_PAGE_TEXT),
      truncated: full.length > MAX_PAGE_TEXT
    };
  }

  /* ---------------------------------------------------------------- */
  /* Page actions                                                     */
  /* ---------------------------------------------------------------- */

  var MAX_ACT_WAIT_MS = Config ? Config.LIMITS.actWaitMs : 10000;

  function actPageAllowed() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  }

  function isVisibleElement(el) {
    if (!el || !el.isConnected) return false;
    try {
      if (!el.getClientRects() || !el.getClientRects().length) return false;
      var style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') return false;
      if (Number(style.opacity) === 0) return false;
      return true;
    } catch (err) {
      return false;
    }
  }

  function elementLabel(el) {
    var text = '';
    try {
      text = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    } catch (err) {
      text = '';
    }
    if (text) return text.length > 40 ? text.slice(0, 40) + '…' : text;
    return String(el.tagName || '元素').toLowerCase();
  }

  function fieldLabel(el) {
    return String(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || el.id
      || el.tagName || '').slice(0, 60);
  }

  /**
   * One shared table for password, card, captcha and payment widgets; fields and click targets
   * both use it. It lives in shared/config.js so the recorder reads exactly the same one.
   */
  var SENSITIVE_PATTERN = Config.SENSITIVE_PATTERN;

  /** One element, on its own: a password field, a card/payment field, or a control whose label names one. */
  function sensitiveNode(el, ownText) {
    var tag = String(el.tagName || '').toLowerCase();
    if (tag === 'input' && String(el.type || '').toLowerCase() === 'password') return '密码字段';
    var autocomplete = String(el.getAttribute('autocomplete') || '').toLowerCase();
    var tokens = autocomplete.split(/\s+/);
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i] === 'current-password' || tokens[i] === 'new-password' || tokens[i].indexOf('cc-') === 0) {
        return '密码或支付字段';
      }
    }
    var hay = [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'),
      el.getAttribute('title'), autocomplete];
    if (ownText) {
      var text = '';
      try {
        text = String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      } catch (err) {
        text = '';
      }
      // Only a short caption counts as a name; a wrapper's whole copy is not a button label.
      if (text && text.length <= 200) hay.push(text);
    }
    if (SENSITIVE_PATTERN.test(hay.join(' ').toLowerCase())) return '密码或支付字段';
    return '';
  }

  /**
   * Password, card and payment fields are never typed into, and their triggers are never clicked.
   * `ancestorLevels` also looks that many levels up (a button inside a payment form); `ownText`
   * reads the element's own caption — its ancestors only contribute attributes.
   */
  function sensitiveField(el, ancestorLevels, ownText) {
    var levels = Number(ancestorLevels) > 0 ? Math.min(Math.floor(Number(ancestorLevels)), 16) : 0;
    var node = el;
    for (var level = 0; node && level <= levels; level++) {
      var hit = sensitiveNode(node, ownText === true && level === 0);
      if (hit) return hit;
      node = node.parentElement || null;
    }
    return '';
  }

  /** The URL and DOM rules that stop a whole act on a login or payment page. */
  var ACT_LOGIN_PATH = /(?:^|\/)(login|signin|sign-in|auth|session)(?:\/|$)/i;
  var ACT_PAYMENT_PATH = /(?:^|\/)(checkout|pay|payment|billing|order)(?:\/|$)/i;
  var ACT_CARD_FIELD = /card|cvv|cvc|cc-|credit/i;

  function visiblePasswordField() {
    var fields = document.querySelectorAll('input');
    for (var i = 0; i < fields.length; i++) {
      if (String(fields[i].type || '').toLowerCase() === 'password' && isVisibleElement(fields[i])) return true;
    }
    return false;
  }

  function visibleCardField() {
    var fields = document.querySelectorAll('input, select, textarea');
    for (var i = 0; i < fields.length; i++) {
      var el = fields[i];
      if (!isVisibleElement(el)) continue;
      var hay = [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'),
        el.getAttribute('title'), el.getAttribute('autocomplete'), el.type].join(' ');
      if (ACT_CARD_FIELD.test(hay)) return true;
    }
    return false;
  }

  /** A login or payment page, from its URL or its visible fields; '' when it looks safe. */
  function unsafeActRule() {
    var path = String(location.pathname || '');
    if (ACT_LOGIN_PATH.test(path)) return 'login';
    if (ACT_PAYMENT_PATH.test(path)) return 'payment';
    if (visiblePasswordField()) return 'login';
    if (visibleCardField()) return 'payment';
    return '';
  }

  /** Compares origins, not full URLs: guard.origin may be stored with a trailing slash. */
  function sameOrigin(left, right) {
    try {
      return new URL(String(left)).origin === new URL(String(right)).origin;
    } catch (err) {
      return false;
    }
  }

  /** The guard origin as a usable http(s) origin; '' when the value is not one. */
  function guardOrigin(value) {
    if (typeof value !== 'string') return '';
    var trimmed = value.trim();
    if (!trimmed) return '';
    try {
      var parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.origin || '';
    } catch (err) {
      return '';
    }
  }

  /** A guard from a message must be a plain object; arrays and other values are malformed. */
  function isPlainGuard(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    try {
      var proto = Object.getPrototypeOf(value);
      return proto === Object.prototype || proto === null;
    } catch (err) {
      return false;
    }
  }

  /** Before a chain starts: refuse a login/payment page, and apply the act's origin guard. */
  function actGuardResult(guard) {
    var unsafe = unsafeActRule();
    if (unsafe) return { ok: false, code: 'unsafe_page', rule: unsafe };
    var origin = String(location.origin || '');
    if (guard !== null && guard !== undefined) {
      if (!isPlainGuard(guard)) {
        return { ok: false, code: 'guard_unavailable', reason: 'bad_guard', origin: origin };
      }
      var expected = guardOrigin(guard.origin);
      if (!expected) return { ok: false, code: 'guard_unavailable', reason: 'bad_origin', origin: origin };
      if (!sameOrigin(origin, expected)) {
        return {
          ok: false,
          code: guard.mismatch === 'refuse' ? 'origin_refused' : 'origin_mismatch',
          origin: origin
        };
      }
    }
    return { ok: true, origin: origin };
  }

  /** Words on a control that commit or destroy something the moment it is used. */
  var CONFIRM_WORDS = ['提交', '保存', '确定', '确认', '删除', '移除', '清空', '发布', '上传', '购买', '下单', '支付', '付款', '结算', '订阅', '退订', '注销', '取消订单', '转账', '发送'];
  var CONFIRM_WORDS_EN = /(?:^|[^a-z])(submit|save|confirm|delete|remove|clear|publish|upload|buy|purchase|pay|checkout|order|subscribe|unsubscribe|send)(?:[^a-z]|$)/;

  /** What a control says it does, as the page shows it. */
  function confirmHaystack(el) {
    var parts = [];
    try { parts.push(String(el.innerText || el.textContent || '')); } catch (err) { /* ignore */ }
    parts.push(String(el.getAttribute('aria-label') || ''));
    parts.push(String(el.getAttribute('title') || ''));
    if (typeof el.value === 'string') parts.push(el.value);
    parts.push(String(el.name || ''));
    return parts.join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  /** Whether using this control commits or destroys something here; a plain link only navigates. */
  function destructiveControl(el) {
    var tag = String(el.tagName || '').toLowerCase();
    var href = tag === 'a' ? String(el.getAttribute('href') || '') : '';
    if (href && href !== '#' && !/^javascript:/i.test(href)) return false;
    var hay = confirmHaystack(el);
    for (var i = 0; i < CONFIRM_WORDS.length; i++) {
      if (hay.indexOf(CONFIRM_WORDS[i]) >= 0) return true;
    }
    return CONFIRM_WORDS_EN.test(hay);
  }

  /** A small description of the control the person approved, checked again after they answer. */
  function targetFingerprint(el, label) {
    return { tag: String(el.tagName || '').toLowerCase(), label: String(label || elementLabel(el)) };
  }

  /** Whether the element still is the one the person approved; an absent fingerprint is not checked. */
  function fingerprintMatches(fingerprint, el, label) {
    if (!fingerprint || typeof fingerprint !== 'object') return true;
    var now = targetFingerprint(el, label);
    return String(fingerprint.tag || '') === now.tag && String(fingerprint.label || '') === now.label;
  }

  /** Every clickable element target resolution searches, in document order. */
  function clickElements() {
    try {
      return document.querySelectorAll('a,button,[role="button"],input[type="button"],input[type="submit"],summary,label');
    } catch (err) {
      return [];
    }
  }

  /** The first visible clickable element whose label contains `text`, exact matches first. */
  function visibleTextTarget(text) {
    var candidates = clickElements();
    var partial = null;
    for (var i = 0; i < candidates.length && i < 3000; i++) {
      var el = candidates[i];
      if (!isVisibleElement(el)) continue;
      var label = '';
      try {
        label = String(el.innerText || el.textContent || el.value || '').replace(/\s+/g, ' ').trim();
      } catch (err) {
        label = '';
      }
      if (!label) continue;
      if (label === text) return el;
      if (!partial && label.indexOf(text) >= 0) partial = el;
    }
    return partial;
  }

  /**
   * The click target and the strategies tried: selector, then visible text, then a lone visible
   * candidate. A retry tries the visible text first. When nothing is found, `reason` carries why:
   * `selector_invalid`, `found_hidden` or `not_found`.
   */
  function resolveClickTarget(step, preferText) {
    var selector = typeof step.selector === 'string' ? step.selector : '';
    var text = typeof step.text === 'string' ? step.text : '';
    var tried = [];
    var selectorInvalid = false;
    var foundHidden = false;
    var order = preferText ? ['text', 'selector'] : ['selector', 'text'];
    for (var i = 0; i < order.length; i++) {
      var mode = order[i];
      if (mode === 'selector') {
        if (!selector) continue;
        tried.push('selector');
        var el = null;
        try { el = document.querySelector(selector); } catch (err) { el = null; selectorInvalid = true; }
        if (el && isVisibleElement(el)) return { el: el, tried: tried };
        if (el) foundHidden = true;
      } else {
        if (!text) continue;
        tried.push('text');
        var byText = visibleTextTarget(text);
        if (byText) return { el: byText, tried: tried };
      }
    }
    // A selector that does not parse is a caller mistake, not a missing element: never guess
    // another control to click on its behalf.
    if (selectorInvalid) return { el: null, tried: tried, reason: 'selector_invalid' };
    tried.push('single-visible');
    var candidates = clickElements();
    var only = null;
    for (var j = 0; j < candidates.length; j++) {
      if (!isVisibleElement(candidates[j])) continue;
      if (only) return { el: null, tried: tried, reason: failureReason(selectorInvalid, foundHidden) };
      only = candidates[j];
    }
    return { el: only, tried: tried, reason: only ? '' : failureReason(selectorInvalid, foundHidden) };
  }

  /** Why a lookup with no target failed; the selector parse outranks a hidden match. */
  function failureReason(selectorInvalid, foundHidden) {
    if (selectorInvalid) return 'selector_invalid';
    if (foundHidden) return 'found_hidden';
    return 'not_found';
  }

  /** The type target: its selector, then the one visible editable field when the selector finds none. */
  function resolveTypeTarget(step) {
    var selector = typeof step.selector === 'string' ? step.selector : '';
    var tried = [];
    var selectorInvalid = false;
    var foundHidden = false;
    if (selector) {
      tried.push('selector');
      var el = null;
      try { el = document.querySelector(selector); } catch (err) { el = null; selectorInvalid = true; }
      if (el && isVisibleElement(el)) return { el: el, tried: tried };
      if (el) foundHidden = true;
    }
    if (selectorInvalid) return { el: null, tried: tried, reason: 'selector_invalid' };
    tried.push('single-visible');
    var fields = [];
    try {
      fields = document.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="image"]):not([type="reset"]),textarea,[contenteditable="true"]');
    } catch (err) {
      fields = [];
    }
    var only = null;
    for (var i = 0; i < fields.length; i++) {
      if (!isVisibleElement(fields[i])) continue;
      if (only) return { el: null, tried: tried, reason: failureReason(selectorInvalid, foundHidden) };
      only = fields[i];
    }
    return { el: only, tried: tried, reason: only ? '' : failureReason(selectorInvalid, foundHidden) };
  }

  /** An element painted over the target's centre, when the browser can hit-test it; null when clear. */
  function coveringElement(el) {
    if (typeof document.elementFromPoint !== 'function') return null;
    var rect = null;
    try { rect = el.getBoundingClientRect(); } catch (err) { return null; }
    if (!rect || (!rect.width && !rect.height)) return null;
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    var hit = null;
    try { hit = document.elementFromPoint(x, y); } catch (err) { return null; }
    if (!hit || hit === el) return null;
    if (el.contains && el.contains(hit)) return null;
    if (hit.contains && hit.contains(el)) return null;
    return hit;
  }

  /** The page as a failed step reports it: url, title, readyState and up to five nearby candidates. */
  function pageScene(selector, textHint) {
    var seen = [];
    function add(el) {
      if (!el || seen.length >= 5) return;
      for (var i = 0; i < seen.length; i++) if (seen[i] === el) return;
      seen.push(el);
    }
    if (selector) {
      try {
        var found = document.querySelectorAll(selector);
        for (var i = 0; i < found.length && seen.length < 5; i++) add(found[i]);
      } catch (err) { /* invalid selector */ }
    }
    if (seen.length < 5 && textHint) {
      var clickable = clickElements();
      for (var j = 0; j < clickable.length && seen.length < 5; j++) {
        if (elementLabel(clickable[j]).indexOf(textHint) >= 0) add(clickable[j]);
      }
    }
    if (seen.length < 5) {
      var all = clickElements();
      for (var k = 0; k < all.length && seen.length < 5; k++) add(all[k]);
    }
    return {
      url: String(location.href || '').slice(0, 2000),
      title: String(document.title || '').slice(0, 300),
      readyState: String(document.readyState || ''),
      candidates: seen.map(function (el) {
        return {
          tag: String(el.tagName || '').toLowerCase(),
          label: elementLabel(el),
          visible: isVisibleElement(el),
          id: el.id ? String(el.id).slice(0, 200) : null,
          name: (el.getAttribute && el.getAttribute('name')) ? String(el.getAttribute('name')).slice(0, 200) : null,
          ariaLabel: (el.getAttribute && el.getAttribute('aria-label')) ? String(el.getAttribute('aria-label')).slice(0, 120) : null
        };
      })
    };
  }

  /** Whether one expect condition holds right now; only visible elements count. */
  function expectHolds(expect) {
    var selector = String(expect && expect.selector || '');
    var found;
    try {
      found = document.querySelectorAll(selector);
    } catch (err) {
      return { invalid: true, ok: false, count: 0 };
    }
    var visible = [];
    for (var i = 0; i < found.length; i++) {
      if (isVisibleElement(found[i])) visible.push(found[i]);
    }
    var state = expect && expect.state === 'absent' ? 'absent' : 'present';
    var wanted = expect && typeof expect.count === 'number' ? expect.count : 1;
    var ok = state === 'absent' ? visible.length === 0 : visible.length >= wanted;
    if (expect && typeof expect.count === 'number') ok = ok && visible.length === expect.count;
    if (ok && expect && typeof expect.text === 'string' && expect.text) {
      var text = expect.text;
      ok = visible.some(function (el) {
        var content = '';
        try { content = String(el.innerText || el.textContent || ''); } catch (err) { content = ''; }
        return content.indexOf(text) >= 0;
      });
    }
    return { invalid: false, ok: ok, count: visible.length };
  }

  /**
   * Waits for an expect in the page: a MutationObserver plus a 250 ms poll, both stopped at the
   * timeout. Read-only; on failure it carries the scene.
   */
  function waitForExpect(expect) {
    return new Promise(function (resolve) {
      var started = Date.now();
      var timeoutMs = Math.round(Math.max(200, Math.min(10000, Number(expect && expect.timeoutMs) || 2500)));
      var settled = false;
      var observer = null;
      var poll = 0;
      var timer = 0;
      var settle = function (ok) {
        if (settled) return;
        settled = true;
        if (observer) observer.disconnect();
        clearInterval(poll);
        clearTimeout(timer);
        var check = expectHolds(expect);
        var passed = ok && check.ok && !check.invalid;
        var out = { ok: passed, waitedMs: Date.now() - started, matchedCount: check.count };
        if (!passed) {
          out.observed = pageScene(expect && expect.selector, expect && expect.text);
          out.reason = check.invalid ? 'selector_invalid' : 'timeout_state';
          out.note = check.invalid ? '选择器无效：' + String(expect && expect.selector || '') : '等待未成立';
        }
        resolve(out);
      };
      var evaluate = function (final) {
        var check = expectHolds(expect);
        if (check.invalid) { settle(false); return; }
        if (check.ok) { settle(true); return; }
        if (final) settle(false);
      };
      try {
        observer = new MutationObserver(function () { evaluate(false); });
        observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      } catch (err) {
        observer = null;
      }
      poll = setInterval(function () { evaluate(false); }, 250);
      timer = setTimeout(function () { evaluate(true); }, timeoutMs);
      evaluate(false);
    });
  }

  /** Writes through the native setter so frameworks see the change; never evaluates page strings. */
  function setFieldValue(el, text) {
    var tag = String(el.tagName || '').toLowerCase();
    if (el.isContentEditable) {
      el.textContent = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (tag !== 'input' && tag !== 'textarea') return false;
    try {
      var proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, text);
    } catch (err) {
      el.value = text;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  async function runActStep(step, confirmed, fingerprint, resolve) {
    if (!actPageAllowed()) return { ok: false, note: '只允许在 http(s) 页面操作，file:// 页面不允许。' };
    if (!step || typeof step !== 'object') return { ok: false, note: '步骤格式不正确。' };
    var type = String(step.type || '');

    if (type === 'wait') {
      var ms = Math.max(0, Math.min(MAX_ACT_WAIT_MS, Number(step.ms) || 0));
      await new Promise(function (resolve) { setTimeout(resolve, ms); });
      return { ok: true, note: '等待 ' + ms + 'ms' };
    }

    if (type === 'scroll') {
      var dy = Math.round(Number(step.dy) || 0);
      window.scrollBy(0, Math.max(-10000, Math.min(10000, dy)));
      return { ok: true, note: '滚动 ' + dy + 'px' };
    }

    if (type === 'back') {
      history.back();
      return { ok: true, note: '后退' };
    }

    if (type === 'forward') {
      history.forward();
      return { ok: true, note: '前进' };
    }

    if (type === 'click') {
      var selector = typeof step.selector === 'string' ? step.selector : '';
      var text = typeof step.text === 'string' ? step.text : '';
      var resolved = resolveClickTarget(step, resolve === 'text-first');
      var tried = resolved.tried;
      var target = resolved.el;
      if (!target) {
        var hint = selector ? '：' + selector : text ? '「' + text + '」' : '可点击的目标';
        return {
          ok: false, code: 'target_not_found', reason: resolved.reason || 'not_found',
          note: '没有找到' + hint, tried: tried, observed: pageScene(selector, text)
        };
      }
      if (target.disabled === true || target.getAttribute('aria-disabled') === 'true') {
        return {
          ok: false, reason: 'found_disabled', note: '目标已禁用：' + elementLabel(target), tried: tried,
          observed: pageScene(selector, text)
        };
      }
      if (sensitiveField(target, 4, true)) return { ok: false, note: 'sensitive target skipped', tried: tried };
      var label = elementLabel(target);
      if (coveringElement(target)) {
        return {
          ok: false, code: 'target_not_found', reason: 'found_covered',
          note: '目标被遮挡：' + label, tried: tried, observed: pageScene(selector, text)
        };
      }
      if (confirmed !== true && destructiveControl(target)) {
        return {
          ok: false,
          needConfirm: true,
          note: '需要确认：' + label,
          fingerprint: targetFingerprint(target, label),
          tried: tried,
          confirm: {
            question: '要点击「' + label + '」吗？',
            note: '这个操作会立即提交或改变页面上的数据。'
          }
        };
      }
      if (confirmed === true && fingerprint && !fingerprintMatches(fingerprint, target, label)) {
        return { ok: false, note: '页面在确认前发生了变化，目标已不是原来的控件，这次没有点击。', tried: tried };
      }
      try { target.scrollIntoView({ block: 'center', inline: 'center' }); } catch (err) { /* best effort */ }
      try {
        if (typeof target.click === 'function') target.click();
        else target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      } catch (err) {
        return { ok: false, note: '点击失败：' + label, tried: tried };
      }
      return { ok: true, note: '点击「' + label + '」', tried: tried };
    }

    if (type === 'type') {
      var fieldSelector = typeof step.selector === 'string' ? step.selector : '';
      if (!fieldSelector) return { ok: false, note: '缺少选择器。', tried: ['selector'] };
      var resolvedInput = resolveTypeTarget(step);
      var tried = resolvedInput.tried;
      var input = resolvedInput.el;
      if (!input) {
        return {
          ok: false,
          code: 'target_not_found',
          reason: resolvedInput.reason || 'not_found',
          note: confirmed === true && fingerprint
            ? '页面在确认前发生了变化，原来的输入框已不在，这次没有输入。'
            : '没有找到：' + fieldSelector,
          tried: tried,
          observed: pageScene(fieldSelector, '')
        };
      }
      if (input.disabled === true || input.getAttribute('aria-disabled') === 'true') {
        return {
          ok: false, reason: 'found_disabled', note: '目标已禁用：' + (fieldLabel(input) || fieldSelector),
          tried: tried, observed: pageScene(fieldSelector, '')
        };
      }
      var sensitive = sensitiveField(input);
      if (sensitive) return { ok: false, note: '已跳过' + sensitive + '：' + fieldSelector, tried: tried };
      var content = typeof step.text === 'string' ? step.text : '';
      var where = fieldLabel(input) || fieldSelector;
      if (confirmed === true && fingerprint && !fingerprintMatches(fingerprint, input, where)) {
        return { ok: false, note: '页面在确认前发生了变化，目标已不是原来的输入框，这次没有输入。', tried: tried };
      }
      if (step.submit === true && confirmed !== true) {
        return {
          ok: false,
          needConfirm: true,
          note: '需要确认后提交',
          fingerprint: targetFingerprint(input, where),
          tried: tried,
          confirm: {
            question: '要在「' + where + '」输入并提交吗？',
            note: '会输入 ' + content.length + ' 个字符并提交表单。'
          }
        };
      }
      try { input.focus(); } catch (err) { /* best effort */ }
      if (!setFieldValue(input, content)) return { ok: false, note: '目标不能输入文字：' + fieldSelector, tried: tried };
      var submitted = false;
      if (step.submit === true) {
        submitted = true;
        try {
          var form = input.form;
          if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
          else {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
          }
        } catch (err) {
          return { ok: false, note: '输入完成，但提交失败：' + fieldSelector, tried: tried };
        }
      }
      return { ok: true, note: '在「' + where + '」输入 ' + content.length + ' 个字符' + (submitted ? '并提交' : ''), tried: tried };
    }

    return { ok: false, note: '未知步骤：' + type };
  }

  /* ---------------------------------------------------------------- */
  /* Messages from the service worker                                 */
  /* ---------------------------------------------------------------- */

  /** The recorder module loaded before this script; answers the record-* messages. */
  function recorderCall(method, value) {
    var api = window.CoopanionRecorder;
    if (!api || typeof api[method] !== 'function') {
      return { ok: false, error: '录制模块没有加载，刷新页面后再试。' };
    }
    try {
      return api[method](value);
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }

  try {
    chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (!message || typeof message !== 'object') return false;
      if (message.type === 'coopanion:record-start') {
        sendResponse(recorderCall('start'));
        return false;
      }
      if (message.type === 'coopanion:record-stop') {
        sendResponse(recorderCall('stop'));
        return false;
      }
      if (message.type === 'coopanion:record-finalise') {
        sendResponse(recorderCall('finalise', message.reason || 'tab-hidden'));
        return false;
      }
      if (message.type === 'coopanion:record-state') {
        sendResponse(recorderCall('state'));
        return false;
      }
      if (message.type === 'coopanion:check-act-guard') {
        sendResponse(actGuardResult(message.guard));
        return false;
      }
      if (message.type === 'coopanion:act-step') {
        runActStep(message.step, message.confirmed === true, message.fingerprint || null, message.resolve).then(sendResponse).catch(function (err) {
          sendResponse({ ok: false, note: String(err && err.message ? err.message : err) });
        });
        return true;
      }
      if (message.type === 'coopanion:act-expect') {
        waitForExpect(message.expect).then(sendResponse).catch(function (err) {
          sendResponse({ ok: false, waitedMs: 0, matchedCount: 0, reason: 'timeout_state', note: String(err && err.message ? err.message : err) });
        });
        return true;
      }
      if (message.type === 'coopanion:check-act-expect') {
        var checkResult = expectHolds(message.expect);
        sendResponse({
          ok: checkResult.ok && !checkResult.invalid,
          ...(checkResult.invalid ? { reason: 'selector_invalid' } : {})
        });
        return false;
      }
      if (message.type === 'coopanion:get-page-text') {
        sendResponse(readPageText());
        return false;
      }
      if (message.type === 'coopanion:get-selection') {
        var selection = '';
        try {
          selection = String(window.getSelection() ? window.getSelection().toString() : '').trim().slice(0, MAX_SELECTION);
        } catch (err) {
          selection = '';
        }
        sendResponse({
          ok: true,
          selection: selection,
          title: String(document.title || '').slice(0, 300),
          url: String(location.href || '').slice(0, 2000)
        });
        return false;
      }
      return false;
    });
  } catch (err) {
    // Extension context invalidated.
  }

  loadSettings();
})();
