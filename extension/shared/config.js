/*
 * Coopanion browser companion — shared constants and tiny helpers.
 *
 * Architecture note: this extension is a thin client. It never calls an
 * OpenAI-compatible endpoint or any cloud model. All answers come from the
 * local Coopanion agent over the loopback WebSocket below.
 *
 * Loaded as a classic script by the service worker (importScripts) and by
 * extension pages (before their module scripts). Keep it dependency-free.
 */
(function () {
  'use strict';

  // Must match BROWSER_CHANNEL_PATH in the desktop's core/browser-channel.ts.
  var LOCAL_CHANNEL_URL = 'ws://127.0.0.1:17789/coopanion/browser';
  var LOCAL_STATUS_URL = 'http://127.0.0.1:17788/api/status';
  var PROTOCOL_VERSION = 1;

  var LIMITS = {
    selection: 8000,
    question: 4000,
    pageText: 40000,
    title: 300,
    url: 2000,
    imageBytes: 4 * 1024 * 1024,
    actSteps: 20,
    actWaitMs: 10000
  };

  var DEFAULTS = {
    theme: 'system',
    selectionToolbar: true,
    selectionDisabledHosts: [],
    detectDesktop: true,
    allowCapture: true,
    allowPageActions: false,
    escalationSensitivity: 0.5,
    channelToken: ''
  };

  var STORAGE = {
    settings: 'coopanion.settings.v2',
    sessions: 'coopanion.sessions.v2',
    active: 'coopanion.activeSession.v2',
    pending: 'coopanion.pending.v2',
    channelReconnect: 'coopanion.channelReconnect.v1',
    // one key per side panel (suffix is the panel id), merged by the pages that read it
    channelState: 'coopanion.channelState.v1',
    lastRequest: 'coopanion.lastRequest.v1'
  };

  var THEMES = ['system', 'light', 'dark'];

  /**
   * Password, card, payment and one-time-code widgets. The page helper and the recorder both
   * read this one pattern, so a field skipped in one place is skipped in the other. A left
   * boundary keeps `card` and `otp` from matching inside longer words ("discard", "footprint").
   */
  var SENSITIVE_PATTERN = /(?<![a-z0-9])(?:card|otp)|password|passwd|pwd|cvv|cvc|credit|payment|billing|one[-_]?time|captcha|cc-|银行卡|信用卡|密码|支付|验证码/i;

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function normalizeHost(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '')
      .replace(/:\d+$/, '');
  }

  /* ------------------------------------------------------------------ */
  /* Desktop-pet portraits                                               */
  /* ------------------------------------------------------------------ */

  /**
   * The built-in whale figure's option ids, and the thumbnails bundled in assets/pet/.
   * `skin.scheme` is the figure manifest's axis picks joined by '-': colour then outfit.
   * Every colour thumbnail is drawn in the maid outfit; cape and crew have their own.
   */
  var PET_FIGURE = 'whale';
  var PET_SCHEMES = {
    deepseek: 'DeepSeek',
    harness: 'DeepSeek Harness',
    chatgpt: 'ChatGPT',
    claude: 'Claude',
    gemini: 'Gemini',
    qwen: '千问',
    kimi: 'Kimi',
    minimax: 'MiniMax'
  };
  var PET_OUTFITS = {
    maid: '女仆装',
    cape: '冬装',
    crew: '店员装'
  };

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  /**
   * The bundled portrait that best matches a read desktop-pet look. Never supplies a default:
   * without a figure and scheme from the desktop, or without a thumbnail that shows them, the
   * caller shows a message instead of a guessed picture.
   * Returns { portrait: <asset id or ''>, label: <known colour / outfit>, known }.
   */
  function petLook(figure, scheme) {
    if (figure !== PET_FIGURE) return { portrait: '', label: '', known: false };
    var value = String(scheme || '').trim();
    if (!value) return { portrait: '', label: '', known: false };
    var parts = value.split('-');
    var colour = parts[0] || '';
    var outfit = parts[1] || '';
    var colourName = hasOwn(PET_SCHEMES, colour) ? PET_SCHEMES[colour] : '';
    var outfitName = hasOwn(PET_OUTFITS, outfit) ? PET_OUTFITS[outfit] : '';
    var portrait = '';
    if (!outfit) {
      // A preset id, or a scheme set to a bare outfit option.
      if (colourName) portrait = colour;
      else if (hasOwn(PET_OUTFITS, colour)) portrait = colour;
    } else if (outfit === 'maid') {
      // The colour thumbnails already wear the maid outfit.
      portrait = colourName ? colour : 'maid';
    } else if (outfitName) {
      // Cape and crew show their own outfit; the label still names the colour when known.
      portrait = outfit;
    }
    var labels = [];
    if (colourName) labels.push(colourName);
    if (outfitName) labels.push(outfitName);
    else if (!outfit && hasOwn(PET_OUTFITS, colour)) labels.push(PET_OUTFITS[colour]);
    return { portrait: portrait, label: labels.join(' · '), known: !!portrait };
  }

  function normalizeSettings(raw) {
    var out = {};
    var i;
    for (i in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, i)) out[i] = DEFAULTS[i];
    }
    if (!isPlainObject(raw)) return out;

    if (THEMES.indexOf(raw.theme) >= 0) out.theme = raw.theme;
    if (typeof raw.selectionToolbar === 'boolean') out.selectionToolbar = raw.selectionToolbar;
    if (typeof raw.detectDesktop === 'boolean') out.detectDesktop = raw.detectDesktop;
    if (typeof raw.allowCapture === 'boolean') out.allowCapture = raw.allowCapture;
    if (typeof raw.allowPageActions === 'boolean') out.allowPageActions = raw.allowPageActions;
    if (typeof raw.escalationSensitivity === 'number' && Number.isFinite(raw.escalationSensitivity)) {
      out.escalationSensitivity = Math.min(1, Math.max(0, raw.escalationSensitivity));
    }
    // The desktop's channel token. It stays in local extension storage and is never logged.
    if (typeof raw.channelToken === 'string') out.channelToken = raw.channelToken.trim().slice(0, 512);

    if (Array.isArray(raw.selectionDisabledHosts)) {
      var seen = {};
      out.selectionDisabledHosts = [];
      for (i = 0; i < raw.selectionDisabledHosts.length; i++) {
        var host = normalizeHost(raw.selectionDisabledHosts[i]);
        if (!host || seen[host]) continue;
        seen[host] = true;
        out.selectionDisabledHosts.push(host);
        if (out.selectionDisabledHosts.length >= 200) break;
      }
    }
    return out;
  }

  /**
   * The only network endpoint the extension may open a WebSocket to.
   * Anything not explicitly loopback is rejected; there is no cloud
   * fallback, ever.
   */
  function isLoopbackWebSocketUrl(value) {
    try {
      var parsed = new URL(String(value || '').trim());
      if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return false;
      var host = String(parsed.hostname || '').toLowerCase();
      return host === '127.0.0.1'
        || host === 'localhost'
        || host === '[::1]'
        || host === '::1';
    } catch (err) {
      return false;
    }
  }

  function truncate(value, limit) {
    var text = String(value == null ? '' : value);
    return text.length > limit ? text.slice(0, limit) : text;
  }

  globalThis.CoopanionConfig = {
    VERSION: '0.2.0',
    LOCAL_CHANNEL_URL: LOCAL_CHANNEL_URL,
    LOCAL_STATUS_URL: LOCAL_STATUS_URL,
    PROTOCOL_VERSION: PROTOCOL_VERSION,
    LIMITS: LIMITS,
    DEFAULTS: DEFAULTS,
    STORAGE: STORAGE,
    SENSITIVE_PATTERN: SENSITIVE_PATTERN,
    normalizeSettings: normalizeSettings,
    normalizeHost: normalizeHost,
    isLoopbackWebSocketUrl: isLoopbackWebSocketUrl,
    PET_FIGURE: PET_FIGURE,
    petLook: petLook,
    truncate: truncate
  };
})();
