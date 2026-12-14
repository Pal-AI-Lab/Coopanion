// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

declare const document: any;
declare const window: any;

type RuntimeListener = (message: any, sender: unknown, sendResponse: (value: any) => void) => unknown;
const runtimeListeners: RuntimeListener[] = [];
const store: Record<string, unknown> = {};
const storage = {
  get(keys: unknown, callback?: (value: Record<string, unknown>) => void) {
    const result: Record<string, unknown> = {};
    const list = keys == null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys];
    for (const key of list as string[]) if (key in store) result[key] = store[key];
    if (typeof callback === 'function') { queueMicrotask(() => callback(result)); return; }
    return Promise.resolve(result);
  },
  set(values: Record<string, unknown>) {
    Object.assign(store, values);
    return Promise.resolve();
  },
};
(globalThis as any).chrome = {
  storage: { local: storage, onChanged: { addListener: () => {} } },
  runtime: {
    onMessage: { addListener: (fn: RuntimeListener) => runtimeListeners.push(fn) },
    sendMessage: async () => ({ ok: true }),
  },
  i18n: { getUILanguage: () => 'zh-CN' },
};
(window as any).chrome = (globalThis as any).chrome;
(window as any).eval(readFileSync(resolve(process.cwd(), 'extension/shared/config.js'), 'utf8'));
(window as any).eval(readFileSync(resolve(process.cwd(), 'extension/content/page.js'), 'utf8'));

function askPage(message: any): Promise<any> {
  return new Promise((resolveAsk, reject) => {
    if (!runtimeListeners.length) { reject(new Error('page registered no message listener')); return; }
    let answered = false;
    const timer = setTimeout(() => { if (!answered) reject(new Error('page did not answer')); }, 3000);
    for (const listener of runtimeListeners) {
      listener(message, {}, (value: any) => {
        if (answered) return;
        answered = true;
        clearTimeout(timer);
        resolveAsk(value);
      });
    }
  });
}

function actStep(step: any): Promise<any> {
  return askPage({
    type: 'coopanion:act-step', step, confirmed: false, fingerprint: null, resolve: 'selector-first',
  });
}

beforeAll(() => {
  // jsdom has no layout: visible elements report a rect; display:none reports none.
  (window as any).Element.prototype.getClientRects = function () {
    if (this.style && this.style.display === 'none') return [];
    return [{ width: 10, height: 10 }];
  };
});

afterAll(() => {
  delete (window as any).Element.prototype.getClientRects;
});

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('the failing step reason and candidates', () => {
  it('reports not_found for a valid selector on a missing element', async () => {
    const result = await actStep({ type: 'click', selector: '#missing', expect: { selector: '.done' } });
    expect(result).toMatchObject({ ok: false, code: 'target_not_found', reason: 'not_found' });
    expect(result.observed.candidates).toEqual([]);
  });

  it('reports selector_invalid for a malformed selector', async () => {
    const result = await actStep({ type: 'click', selector: 'div[', expect: { selector: '.done' } });
    expect(result).toMatchObject({ ok: false, code: 'target_not_found', reason: 'selector_invalid' });
  });

  it('refuses the lone-button fallback when the click selector is malformed', async () => {
    let clicks = 0;
    document.body.innerHTML = '<button id="onlyGo">Go</button>';
    document.getElementById('onlyGo').addEventListener('click', () => { clicks += 1; });
    const result = await actStep({ type: 'click', selector: 'div[', expect: { selector: '.done' } });
    expect(result).toMatchObject({ ok: false, code: 'target_not_found', reason: 'selector_invalid' });
    expect(result.tried).toEqual(['selector']);
    expect(clicks).toBe(0);
  });

  it('refuses the lone-field fallback when the type selector is malformed', async () => {
    document.body.innerHTML = '<input id="onlyField" name="nickname">';
    const field = document.getElementById('onlyField');
    const result = await actStep({ type: 'type', selector: 'div[', text: 'hello', expect: { selector: '.done' } });
    expect(result).toMatchObject({ ok: false, code: 'target_not_found', reason: 'selector_invalid' });
    expect(result.tried).toEqual(['selector']);
    expect(field.value).toBe('');
  });

  it('reports found_hidden for an element with display:none', async () => {
    document.body.innerHTML = '<button id="hiddenGo" style="display:none">Hidden</button>';
    const result = await actStep({ type: 'click', selector: '#hiddenGo', expect: { selector: '.done' } });
    expect(result).toMatchObject({ ok: false, code: 'target_not_found', reason: 'found_hidden' });
  });

  it('reports found_disabled for a disabled button', async () => {
    document.body.innerHTML = '<button id="save" disabled>Save</button>';
    const result = await actStep({ type: 'click', selector: '#save', expect: { selector: '.done' } });
    expect(result).toMatchObject({ ok: false, reason: 'found_disabled' });
    expect(result.note).toContain('目标已禁用');
  });

  it('reports found_covered when another element is on top of the click target', async () => {
    document.body.innerHTML = '<button id="go">Go</button><div id="overlay">overlay</div>';
    const button = document.getElementById('go');
    button.getBoundingClientRect = () => ({ left: 0, top: 0, width: 20, height: 20 });
    const overlay = document.getElementById('overlay');
    const original = document.elementFromPoint;
    document.elementFromPoint = () => overlay;
    try {
      const result = await actStep({ type: 'click', selector: '#go', expect: { selector: '.done' } });
      expect(result).toMatchObject({ ok: false, reason: 'found_covered' });
      expect(result.note).toContain('被遮挡');
    } finally {
      document.elementFromPoint = original;
    }
  });

  it('includes id, name and ariaLabel in candidates, null when absent', async () => {
    document.body.innerHTML = '<button id="pub" name="publish" aria-label="发布按钮">Publish</button><button>Other</button>';
    const named = await actStep({ type: 'click', selector: '#missing', expect: { selector: '.done' } });
    const candidate = named.observed.candidates.find((entry: any) => entry.id === 'pub');
    expect(candidate).toMatchObject({
      tag: 'button', label: 'Publish', visible: true,
      id: 'pub', name: 'publish', ariaLabel: '发布按钮',
    });

    document.body.innerHTML = '<button>Plain</button><button>Other</button>';
    const plain = await actStep({ type: 'click', selector: '#missing', expect: { selector: '.done' } });
    expect(plain.observed.candidates[0]).toMatchObject({
      tag: 'button', label: 'Plain', visible: true, id: null, name: null, ariaLabel: null,
    });
  });

  it('reports timeout_state when the state wait times out', async () => {
    const result = await askPage({
      type: 'coopanion:act-expect',
      expect: { selector: '.never-appears', state: 'present', timeoutMs: 200 },
    });
    expect(result).toMatchObject({ ok: false, reason: 'timeout_state' });
    expect(result.observed.url).toBe(window.location.href);
  });

  it('reports selector_invalid when the expect selector is malformed', async () => {
    const result = await askPage({
      type: 'coopanion:act-expect',
      expect: { selector: 'div[', state: 'present', timeoutMs: 200 },
    });
    expect(result).toMatchObject({ ok: false, reason: 'selector_invalid' });
  });

  it('answers the retry verification check immediately', async () => {
    document.body.innerHTML = '<div class="success-banner">Done</div>';
    const present = await askPage({
      type: 'coopanion:check-act-expect',
      expect: { selector: '.success-banner', state: 'present' },
    });
    expect(present).toEqual({ ok: true });
    const absent = await askPage({
      type: 'coopanion:check-act-expect',
      expect: { selector: '.success-banner', state: 'absent' },
    });
    expect(absent).toMatchObject({ ok: false });
  });
});
