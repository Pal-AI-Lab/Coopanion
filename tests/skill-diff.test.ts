import { describe, expect, it } from 'vitest';
import { proposeParams } from '../core/skill-diff.ts';
import type { RecordedEvent } from '../core/skills.ts';

function click(selector: string, text = 'Go'): RecordedEvent {
  return { kind: 'click', at: 1, selector, text, tag: 'button', weak: false };
}

function input(length: 'short' | 'medium' | 'long', key = 'text1', extra: Record<string, unknown> = {}): RecordedEvent {
  return {
    kind: 'input', at: 2, selector: 'input[name=tag_name]', tag: 'input', inputType: 'text', weak: false, length, key,
    ...extra,
  } as RecordedEvent;
}

function navigate(url: string): RecordedEvent {
  return { kind: 'navigate', at: 3, url };
}

describe('recording diff proposals', () => {
  it('proposes one input param when the aligned input lengths differ', () => {
    const a = [click('[data-testid="new"]', 'New'), input('short'), click('.publish', 'Publish')];
    const b = [click('[data-testid="new"]', 'New'), input('long'), click('.publish', 'Publish')];
    const { proposals, notes } = proposeParams(a, b);
    expect(notes).toEqual([]);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ kind: 'input', at: 1, key: 'text1' });
    expect(proposals[0]!.evidence).toContain('short');
    expect(proposals[0]!.evidence).toContain('long');
  });

  it('returns no proposals and a different-flows note when the sequences do not align', () => {
    const a = [click('[data-testid="new"]', 'New'), input('short')];
    const b = [click('[data-testid="new"]', 'New'), click('.publish', 'Publish')];
    const { proposals, notes } = proposeParams(a, b);
    expect(proposals).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('流程不一样');
  });

  it('notes a possible branch when click targets differ and proposes nothing', () => {
    const a = [click('[data-testid="a"]', 'A'), click('.publish', 'Publish')];
    const b = [click('[data-testid="b"]', 'B'), click('.publish', 'Publish')];
    const { proposals, notes } = proposeParams(a, b);
    expect(proposals).toEqual([]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('分支');
  });

  it('proposes a url param for one differing path segment without echoing the values', () => {
    const a = [click('[data-testid="new"]', 'New'), navigate('https://example.test/releases/tag/v0.2.30')];
    const b = [click('[data-testid="new"]', 'New'), navigate('https://example.test/releases/tag/v0.2.31')];
    const { proposals, notes } = proposeParams(a, b);
    expect(notes).toEqual([]);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ kind: 'url', at: 1, key: 'seg1' });
    expect(proposals[0]!.evidence).toContain('第 3 段');
    const text = JSON.stringify(proposals);
    expect(text).not.toContain('v0.2.30');
    expect(text).not.toContain('v0.2.31');
  });

  it('proposes a url param for one differing query parameter', () => {
    const a = [click('[data-testid="new"]', 'New'), navigate('https://example.test/releases?tag=v1&page=1')];
    const b = [click('[data-testid="new"]', 'New'), navigate('https://example.test/releases?tag=v2&page=1')];
    const { proposals } = proposeParams(a, b);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ kind: 'url', at: 1, key: 'seg1' });
    expect(proposals[0]!.evidence).toContain('tag');
    expect(JSON.stringify(proposals)).not.toContain('v1');
    expect(JSON.stringify(proposals)).not.toContain('v2');
  });

  it('does not propose a url param when more than one segment differs', () => {
    const a = [navigate('https://example.test/a/b?x=1')];
    const b = [navigate('https://example.test/a/c?x=2')];
    const { proposals, notes } = proposeParams(a, b);
    expect(proposals).toEqual([]);
    expect(notes[0]).toContain('不止一段');
  });

  it('never carries a typed value or a key guessed from visible text', () => {
    const a = [input('short', 'text1', { value: 'secret-a' }), click('.save', 'Publish Now')];
    const b = [input('long', 'text1', { value: 'secret-b' }), click('.save', 'Publish Now')];
    const { proposals } = proposeParams(a, b);
    expect(proposals).toHaveLength(1);
    const text = JSON.stringify(proposals);
    expect(text).not.toContain('secret-a');
    expect(text).not.toContain('secret-b');
    expect(proposals[0]!.key).toBe('text1');
    expect(proposals[0]!.key.toLowerCase()).not.toContain('publish');
  });
});
