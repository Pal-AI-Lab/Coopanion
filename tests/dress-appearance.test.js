import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { bindAppearance, hostWorkshop } from '../packages/cortico-world-desktop-pet/web/appearance.js';

function fixture(referrer = 'http://127.0.0.1:17788/') {
  const dom = new JSDOM('<html data-theme="dark"></html>', { url: 'http://127.0.0.1:7797/dress', ...(referrer ? { referrer } : {}) });
  const { window: win } = dom;
  const colour = (name) => win.document.documentElement.style.getPropertyValue(`--host-${name}`);
  let turned = 0;
  const dispose = bindAppearance(win.document, win, () => { turned++; });
  const send = (origin, accent, source = win.parent, mode, colours) => win.dispatchEvent(new win.MessageEvent('message', { origin, source, data: { type: 'companion:appearance', accent: { light: accent, dark: '#2fd59b' }, mode, colours } }));
  return { dom, dispose, send, accent: () => colour('accent'), colour, mode: () => win.document.documentElement.dataset.window, turned: () => turned };
}

describe('embedded dressing appearance', () => {
  it('takes the settings window\'s accent for light and for dark, colours only, until it is disposed of', () => {
    const { dom, dispose, send, accent } = fixture();
    send('http://127.0.0.1:17788', '#d97757');
    send('http://127.0.0.1:17788', 'red;background:url(x)');
    expect(accent()).toBe('light-dark(#d97757, #2fd59b)');
    dispose();
    send('http://127.0.0.1:17788', '#112233');
    expect(accent()).toBe('light-dark(#d97757, #2fd59b)');
    dom.window.close();
  });
  it('takes the light or dark of the settings window beside the pet\'s own, and says when it turned', () => {
    const { dom, send, mode, turned } = fixture();
    for (const said of ['light', 'light', 'sepia', undefined]) send('http://127.0.0.1:17788', '#d97757', dom.window.parent, said);
    expect([mode(), turned()]).toEqual(['light', 1]);
    send('http://127.0.0.1:17788', '#d97757', dom.window.parent, 'dark');
    expect([mode(), turned()]).toEqual(['dark', 2]);
    expect(dom.window.document.documentElement.dataset.theme).toBe('dark');
    dom.window.close();
  });
  it('takes the window\'s other colours by name, and nothing that is no colour or that it does not know', () => {
    const { dom, send, colour } = fixture();
    send('http://127.0.0.1:17788', '#d97757', dom.window.parent, 'light', { surface: '#ffffff', text: 'red;x:y', bg: '#000000' });
    expect(['accent', 'surface', 'text', 'bg'].map(colour)).toEqual(['light-dark(#d97757, #2fd59b)', '#ffffff', '', '']);
    dom.window.close();
  });
  it('rejects other origins, ports and sources, and any without a settings window around it', () => {
    const { dom, send, accent } = fixture();
    send('http://evil.test', '#112233');
    send('http://127.0.0.1:9999', '#112233');
    send('http://127.0.0.1:17788', '#112233', null);
    expect(accent()).toBe('');
    dom.window.close();
    const alone = fixture('');
    alone.send('http://127.0.0.1:17788', '#112233');
    expect(alone.accent()).toBe('');
    alone.dom.window.close();
  });
});

describe('the way to the settings window\'s Workshop', () => {
  /** The page in a frame of the settings window; `address` is its own. */
  const framed = (address, onImport) => {
    const sent = [], parent = { postMessage: (message, origin) => sent.push([message, origin]) }, win = Object.assign(new EventTarget(), { parent, location: new URL(address) });
    const say = (from) => win.dispatchEvent(Object.assign(new Event('message'), { source: parent, origin: 'http://127.0.0.1:17788', data: { type: 'companion:import' }, ...from }));
    return { sent, say, host: hostWorkshop({ referrer: 'http://127.0.0.1:17788/' }, win, onImport) };
  };
  it('asks the window that embeds the page, and only that one', () => {
    const { host, sent } = framed('http://127.0.0.1:7797/dress?workshop=1');
    host.item('31');
    host.publish('robot');
    expect(sent).toEqual([[{ type: 'companion:workshop-item', item: '31' }, 'http://127.0.0.1:17788'], [{ type: 'companion:workshop-publish', pack: 'robot' }, 'http://127.0.0.1:17788']]);
  });
  it('imports a pack when that window asks, and tells it what came', () => {
    let asked = 0;
    const { host, sent, say } = framed('http://127.0.0.1:7797/dress?workshop=1', () => { asked++; });
    say({ origin: 'http://127.0.0.1:1' });
    say({ source: {} });
    expect(asked).toBe(0);
    say({});
    expect(asked).toBe(1);
    host.imported(['robot']);
    expect(sent).toEqual([[{ type: 'companion:imported', packs: ['robot'] }, 'http://127.0.0.1:17788']]);
  });
  it('is not there without a Workshop', () => {
    expect(framed('http://127.0.0.1:7797/dress').host).toBeNull();
  });
});
