/*
 * Coopanion recorder — opt-in page event recorder for skills.
 *
 * Loaded before content/page.js, but attaches no listeners until start(). page.js owns the
 * extension messages; this module only watches the DOM while a recording runs and keeps every
 * event in memory. Values typed into fields are never read: only a length bucket is kept, and
 * fields matching the sensitive table are skipped before anything is recorded.
 */
(function () {
  'use strict';

  if (window.__coopanionRecorder) return;
  window.__coopanionRecorder = true;

  var DEBOUNCE_MS = 800;
  /** The same table extension/content/page.js uses; it lives in shared/config.js, loaded first. */
  var Config = window.CoopanionConfig;
  var SENSITIVE = Config.SENSITIVE_PATTERN;
  var DOC_EVENTS = ['click', 'input', 'change', 'submit'];
  var eventListeners = [];
  var session = null;

  /** Tests set this to simulate a cross-origin history entry; jsdom cannot change location.origin. */
  function currentOrigin() {
    var override = window.__coopanionRecorderOrigin;
    return typeof override === 'string' ? override : String(location.origin || '');
  }

  function pageUrl() {
    return String(location.href || '').slice(0, 2000);
  }

  function pageTitle() {
    return String(document.title || '').slice(0, 300);
  }

  function tagOf(el) {
    return String(el && el.tagName || '').toLowerCase();
  }

  function visibleText(el) {
    var text = '';
    try {
      text = String(el.innerText || el.textContent || '');
    } catch (err) {
      text = '';
    }
    return text.replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  /** A target inside a contenteditable region must not carry the text the person typed. */
  function editableTarget(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    try { return !!(el.closest && el.closest('[contenteditable]')); } catch (err) { return false; }
  }

  function attrValue(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  function cssEscape(value) {
    var text = String(value);
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(text);
    return text.replace(/[^a-zA-Z0-9_-]/g, function (ch) { return '\\' + ch; });
  }

  function uniqueFor(selector) {
    try {
      var all = document.querySelectorAll(selector);
      return all.length === 1 ? all[0] : null;
    } catch (err) {
      return null;
    }
  }

  /** An id that does not look like a per-render hex/uuid. */
  function stableId(id) {
    if (!id || id.length > 120) return false;
    if (/^[0-9a-f]{8,}$/i.test(id)) return false;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return false;
    return true;
  }

  /** A tag path from body, using :nth-of-type only among same-tag siblings. */
  function tagPath(el) {
    var parts = [];
    var node = el;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      var tag = tagOf(node) || '*';
      var parent = node.parentElement;
      if (parent) {
        var index = 0;
        var same = 0;
        for (var i = 0; i < parent.children.length; i++) {
          if (parent.children[i].tagName === node.tagName) {
            same += 1;
            if (parent.children[i] === node) index = same;
          }
        }
        if (same > 1) tag += ':nth-of-type(' + index + ')';
      }
      parts.unshift(tag);
      node = parent;
    }
    return parts.length ? parts.join(' > ') : tagOf(el);
  }

  /**
   * The selector for one target: data-testid / data-test, a stable id, name, aria-label, then a
   * positional tag path marked weak. Only a selector that finds exactly this element is used.
   */
  function selectorFor(el) {
    var testid = el.getAttribute && el.getAttribute('data-testid');
    if (testid) {
      var byTestId = '[data-testid="' + attrValue(testid) + '"]';
      if (uniqueFor(byTestId) === el) return { selector: byTestId, weak: false };
    }
    var datatest = el.getAttribute && el.getAttribute('data-test');
    if (datatest) {
      var byDataTest = '[data-test="' + attrValue(datatest) + '"]';
      if (uniqueFor(byDataTest) === el) return { selector: byDataTest, weak: false };
    }
    var id = el.id;
    if (id && stableId(id)) {
      var byId = '#' + cssEscape(id);
      if (uniqueFor(byId) === el) return { selector: byId, weak: false };
    }
    var name = el.getAttribute && el.getAttribute('name');
    if (name) {
      var byName = '[name="' + attrValue(name) + '"]';
      if (uniqueFor(byName) === el) return { selector: byName, weak: false };
    }
    var aria = el.getAttribute && el.getAttribute('aria-label');
    if (aria) {
      var byAria = '[aria-label="' + attrValue(aria) + '"]';
      if (uniqueFor(byAria) === el) return { selector: byAria, weak: false };
    }
    return { selector: tagPath(el), weak: true };
  }

  function fieldText(el) {
    var parts = [];
    try {
      if (el.labels) {
        for (var i = 0; i < el.labels.length; i++) {
          parts.push(el.labels[i].innerText || el.labels[i].textContent || '');
        }
      }
    } catch (err) { /* ignore */ }
    parts.push(el.getAttribute && el.getAttribute('aria-label') || '');
    parts.push(el.getAttribute && el.getAttribute('placeholder') || '');
    parts.push(el.name || '');
    parts.push(el.id || '');
    return parts.join(' ').toLowerCase();
  }

  /** Password, card, captcha and one-time-code fields are skipped before anything is read. */
  function isSensitive(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = tagOf(el);
    if (tag === 'input' && String(el.type || '').toLowerCase() === 'password') return true;
    var autocomplete = String(el.getAttribute && el.getAttribute('autocomplete') || '').toLowerCase();
    var tokens = autocomplete.split(/\s+/);
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i].indexOf('cc-') === 0 || tokens[i] === 'one-time-code' || tokens[i] === 'one-time') return true;
    }
    if (SENSITIVE.test(fieldText(el))) return true;
    return SENSITIVE.test(visibleText(el));
  }

  function inputTypeOf(el) {
    var type = String(el.type || '');
    if (type) return type.toLowerCase();
    if (el.isContentEditable) return 'contenteditable';
    return tagOf(el);
  }

  function lengthBucket(length) {
    if (length <= 20) return 'short';
    if (length <= 200) return 'medium';
    return 'long';
  }

  function inputKey(el) {
    if (!session.inputKeys.has(el)) session.inputKeys.set(el, 'text' + (session.inputKeys.size + 1));
    return session.inputKeys.get(el);
  }

  function isSubmitControl(el) {
    var tag = tagOf(el);
    if (tag === 'button') return String(el.getAttribute('type') || 'submit').toLowerCase() === 'submit';
    if (tag === 'input') return String(el.type || '').toLowerCase() === 'submit';
    return false;
  }

  function appendInput(event, el) {
    var events = session.events;
    var last = events[events.length - 1];
    if (last && last.kind === 'input' && session.lastTarget === el) {
      last.at = event.at;
      last.selector = event.selector;
      last.tag = event.tag;
      last.inputType = event.inputType;
      last.weak = event.weak;
      last.length = event.length;
      return;
    }
    events.push(event);
    session.lastTarget = el;
  }

  function appendSubmitAt(control) {
    var at = Date.now();
    var selected = selectorFor(control);
    var editable = editableTarget(control);
    var event = {
      kind: 'submit',
      at: at,
      selector: selected.selector,
      text: editable ? '' : visibleText(control),
      weak: selected.weak,
    };
    if (editable) event.editable = true;
    var events = session.events;
    var last = events[events.length - 1];
    if (last && last.kind === 'submit' && session.lastSubmit
      && session.lastSubmit.form === control.form && at - last.at <= DEBOUNCE_MS) {
      last.at = at;
      return;
    }
    events.push(event);
    session.lastTarget = control;
    session.lastSubmit = { form: control.form, index: events.length - 1 };
  }

  function onClick(event) {
    if (!session || !session.recording) return;
    var el = event.target;
    if (!el || el.nodeType !== 1) return;
    if (isSensitive(el)) return;
    if (isSubmitControl(el) && el.form) {
      appendSubmitAt(el);
      return;
    }
    var at = Date.now();
    var selected = selectorFor(el);
    var editable = editableTarget(el);
    var record = {
      kind: 'click',
      at: at,
      selector: selected.selector,
      text: editable ? '' : visibleText(el),
      tag: tagOf(el),
      weak: selected.weak,
    };
    if (editable) record.editable = true;
    var events = session.events;
    var last = events[events.length - 1];
    if (last && last.kind === 'click' && session.lastTarget === el && at - last.at <= DEBOUNCE_MS) {
      last.at = at;
      last.selector = record.selector;
      last.text = record.text;
      last.tag = record.tag;
      last.weak = record.weak;
      if (record.editable) last.editable = true;
      else delete last.editable;
      return;
    }
    events.push(record);
    session.lastTarget = el;
  }

  function onInput(event) {
    if (!session || !session.recording) return;
    var el = event.target;
    if (!el || el.nodeType !== 1) return;
    if (isSensitive(el)) return;
    var selected = selectorFor(el);
    var raw = typeof el.value === 'string' ? el.value : String(el.textContent || '');
    var record = {
      kind: 'input',
      at: Date.now(),
      selector: selected.selector,
      tag: tagOf(el),
      inputType: inputTypeOf(el),
      weak: selected.weak,
      length: lengthBucket(raw.length),
      key: inputKey(el),
    };
    appendInput(record, el);
  }

  function onSubmit(event) {
    if (!session || !session.recording) return;
    var form = event.target;
    if (!form || form.nodeType !== 1) return;
    var at = Date.now();
    var events = session.events;
    var last = events[events.length - 1];
    if (last && last.kind === 'submit' && session.lastSubmit
      && session.lastSubmit.form === form && at - last.at <= DEBOUNCE_MS) {
      last.at = at;
      return;
    }
    var source = event.submitter && event.submitter.nodeType === 1 ? event.submitter : form;
    if (event.submitter && isSensitive(source)) return;
    var selected = selectorFor(source);
    var editable = editableTarget(source);
    var record = { kind: 'submit', at: at, selector: selected.selector, text: editable ? '' : visibleText(source), weak: selected.weak };
    if (editable) record.editable = true;
    events.push(record);
    session.lastTarget = source;
    session.lastSubmit = { form: form, index: events.length - 1 };
  }

  function onNavigate() {
    if (!session || !session.recording) return;
    if (currentOrigin() !== session.origin) {
      finalise('origin');
      return;
    }
    session.events.push({ kind: 'navigate', at: Date.now(), url: pageUrl() });
    session.lastTarget = null;
    session.lastSubmit = null;
  }

  function onVisibility() {
    if (!session || !session.recording) return;
    if (document.visibilityState === 'hidden' || document.hidden) finalise('tab-hidden');
  }

  /**
   * Hands what has been captured so far to the service worker. The page may be going away, so
   * the service worker can no longer ask this document for its buffer afterwards.
   */
  function flushToHost(reason) {
    if (!session) return;
    var payload = {
      events: session.events.slice(),
      origin: session.origin,
      url: pageUrl(),
      title: pageTitle(),
      reason: reason || session.stopped || '',
    };
    try {
      var sent = chrome.runtime.sendMessage({ type: 'coopanion:record-flush', payload: payload });
      if (sent && typeof sent.catch === 'function') sent.catch(function () { /* host gone */ });
    } catch (err) { /* the extension context is already gone */ }
  }

  function onPageHide() {
    if (!session) return;
    if (session.recording) finalise('page-left');
    else flushToHost(session.stopped || 'page-left');
  }

  function onBeforeUnload() {
    if (session) flushToHost(session.stopped || 'page-left');
  }

  function addListener(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    eventListeners.push({ target: target, type: type, handler: handler, options: options });
  }

  /** The unload hooks outlive detach(): a stopped session still flushes once more when the page leaves. */
  var unloadBound = false;

  function bindUnload() {
    if (unloadBound) return;
    unloadBound = true;
    window.addEventListener('pagehide', onPageHide, true);
    window.addEventListener('beforeunload', onBeforeUnload, true);
  }

  function attach() {
    if (eventListeners.length) return;
    for (var i = 0; i < DOC_EVENTS.length; i++) {
      addListener(document, DOC_EVENTS[i], DOC_EVENTS[i] === 'click' ? onClick
        : DOC_EVENTS[i] === 'submit' ? onSubmit : onInput, { capture: true, passive: true });
    }
    addListener(window, 'popstate', onNavigate, true);
    addListener(window, 'hashchange', onNavigate, true);
    addListener(document, 'visibilitychange', onVisibility, { capture: true, passive: true });
    bindUnload();
  }

  function detach() {
    for (var i = 0; i < eventListeners.length; i++) {
      var item = eventListeners[i];
      try { item.target.removeEventListener(item.type, item.handler, item.options); } catch (err) { /* ignore */ }
    }
    eventListeners = [];
  }

  function finalise(reason) {
    if (!session || !session.recording) return state();
    session.recording = false;
    session.stopped = reason || 'tab-hidden';
    detach();
    flushToHost(session.stopped);
    return state();
  }

  function start() {
    if (session && session.recording) return Object.assign({ ok: true }, state());
    session = {
      origin: currentOrigin(),
      events: [],
      recording: true,
      stopped: '',
      inputKeys: new Map(),
      lastTarget: null,
      lastSubmit: null,
    };
    attach();
    return { ok: true, recording: true, count: 0, origin: session.origin, url: pageUrl(), title: pageTitle() };
  }

  function stop() {
    if (!session) {
      return { ok: true, recording: false, events: [], origin: currentOrigin(), url: pageUrl(), title: pageTitle() };
    }
    detach();
    session.recording = false;
    var events = session.events.slice();
    var origin = session.origin;
    var reason = session.stopped || '';
    session = null;
    var result = { ok: true, recording: false, events: events, origin: origin, url: pageUrl(), title: pageTitle() };
    if (reason) result.reason = reason;
    return result;
  }

  function state() {
    if (!session) return { recording: false, count: 0, origin: currentOrigin(), stopped: false };
    if (session.recording && currentOrigin() !== session.origin) finalise('origin');
    if (session.recording && (document.visibilityState === 'hidden' || document.hidden)) finalise('tab-hidden');
    var result = {
      recording: session.recording === true,
      count: session.events.length,
      origin: session.origin,
      stopped: session.stopped !== '',
    };
    if (session.stopped) result.reason = session.stopped;
    return result;
  }

  window.CoopanionRecorder = { start: start, stop: stop, state: state, finalise: finalise };
})();
