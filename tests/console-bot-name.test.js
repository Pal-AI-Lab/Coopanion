// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { botName, named, rememberName, renameShown, withName } from '../shared/ui/bot-name.ts';

describe('the name in UI text', () => {
  beforeEach(() => localStorage.clear());

  it('shows the name in use for Coo, and leaves Coopanion alone', () => {
    rememberName('小鱼');
    expect(botName()).toBe('小鱼');
    expect(withName('让 Coo 操作，Coo’s，Coos Farben，Coopanion')).toBe('让 小鱼 操作，小鱼’s，小鱼s Farben，Coopanion');
  });

  it('keeps what a caller passes in, and the keys it is told to keep', () => {
    rememberName('Mimi');
    const S = named({ hide: (what) => `对 Coo 隐藏“${what}”？`, cry: 'Coo!', deep: { list: ['Coo'] } }, ['cry']);
    expect(S.hide('Coo Pet')).toBe('对 Mimi 隐藏“Coo Pet”？');
    expect(S.cry).toBe('Coo!');
    expect(S.deep.list[0]).toBe('Mimi');
  });

  it('rewrites a page that is open when the name changes', () => {
    rememberName('音');
    const S = named({ title: 'Coo 的名字', hint: (what) => `Coo 播放${what}`, effects: '音效' });
    document.body.innerHTML = `<p title="${S.title}">${S.title} · Coopanion</p><p>${S.effects}</p><p>${S.hint('Coo 之歌')}</p>`;
    for (const name of ['小花', 'Mimi']) {
      rememberName(name);
      renameShown(document.body);
      expect(document.body.innerHTML).toBe(`<p title="${name} 的名字">${name} 的名字 · Coopanion</p><p>音效</p><p>${name} 播放Coo 之歌</p>`);
    }
  });
});
