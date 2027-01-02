// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { chatgptEntry } from 'cortico-provider-coo/src/vendors.ts';
import { LANGUAGE } from '../console/base/language.ts';
import { createConsoleUi } from '../console/base/ui/index.ts';
import { chipsOf, sessionsOf } from '../console/advanced/features/live/protocol.ts';
import { createConnectionButton } from '../console/advanced/features/live/status.ts';

afterEach(() => document.body.replaceChildren());

it('opens the current connection while the page is up and stops listening once it goes', () => {
  const life = new AbortController();
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, f) => f, set() {} } });
  const opened = [];
  const button = createConnectionButton(ui, (name) => opened.push(name));
  document.body.append(button.el);
  expect(button.el.className).toBe('live-connection');
  button.render({ modelConnection: { name: 'main', model: 'm', module: 'x', moduleTitle: 'X', baseUrl: 'https://example.test' } });
  button.el.click();
  expect(opened).toEqual(['main']);
  life.abort();
  button.el.click();
  expect(opened).toEqual(['main']);
});

it('names a ChatGPT plan and any other connection by its module', () => {
  const life = new AbortController();
  const ui = createConsoleUi({ doc: document, overlayHost: document.body, signal: life.signal, memo: { get: (_, f) => f, set() {} } });
  const button = createConnectionButton(ui, () => {});
  const { kind, baseUrl } = chatgptEntry();
  button.render({ modelConnection: { name: 'main', model: 'm', module: kind, moduleTitle: 'X', baseUrl } });
  expect(button.el.title).toBe('ChatGPT');
  button.render({ modelConnection: { name: 'main', model: 'm', module: kind, moduleTitle: 'X', baseUrl: 'https://example.test' } });
  expect(button.el.title).toBe('X');
  life.abort();
});

it('names chips and sessions in the interface language, and by their one label from an older Core', () => {
  const labels = { [LANGUAGE]: '主会话', fr: 'Principale' };
  expect(sessionsOf([{ id: 'main', label: 'Main', labels }, { id: 'f1', label: 'Fork' }, { id: 'f2' }]).map((s) => s.label)).toEqual(['主会话', 'Fork', 'f2']);
  expect(chipsOf({ chips: [{ label: 'Night', labels: { [LANGUAGE]: '夜间' }, tone: 'warn' }, { label: 'Day' }, { tone: 'warn' }] })).toEqual([{ label: '夜间', tone: 'warn' }, { label: 'Day' }]);
});
