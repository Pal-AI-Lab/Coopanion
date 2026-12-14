import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SkillError, deleteSkill, listSkills, parseSkill, readSkill, rebuildIndex, renderSkill, writeDraft, writeSkill,
  type Skill, type SkillErrorCode,
} from '../core/skills.ts';

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coopanion-skills-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function validSkill(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 1,
    id: 'skill_20261214_001',
    name: '发版流程',
    description: '建 tag → 填说明 → 发布',
    origin: 'https://github.com/qinmuxue87-gif/Coopanion',
    recordedAgainst: {
      url: 'https://github.com/qinmuxue87-gif/Coopanion/releases/new',
      at: '2026-12-14T13:20:00+08:00',
      appVersion: '0.2.30',
    },
    inputs: [
      { key: 'tag', label: '版本号', example: 'v0.2.31' },
      { key: 'notes', label: '更新说明', multiline: true },
    ],
    steps: [
      { type: 'click', text: 'Draft a new release', say: '点右上角', expect: { selector: 'input[name=tag_name]', state: 'present', timeoutMs: 2500 } },
      { type: 'type', selector: 'input[name=tag_name]', text: '{{tag}}', expect: { selector: 'input[name=tag_name]', state: 'present' } },
      { type: 'type', selector: 'textarea[name=body]', text: '{{notes}}', expect: { selector: 'textarea[name=body]', state: 'present' } },
      { type: 'click', text: 'Publish release', expect: { selector: '.release-header', text: '{{tag}}', timeoutMs: 8000 } },
    ],
    guards: { maxSteps: 40, replay: { crossSite: 'confirm', loginPage: 'refuse', paymentPage: 'refuse' } },
    ...overrides,
  };
}

function codeOf(action: () => unknown): SkillErrorCode | 'no-throw' | 'not-skill-error' {
  try {
    action();
    return 'no-throw';
  } catch (err) {
    return err instanceof SkillError ? err.code : 'not-skill-error';
  }
}

describe('the skill store', () => {
  it('round-trips a valid skill through the store', () => {
    const dir = tempDir();
    const written = writeSkill(dir, validSkill() as unknown as Skill);
    const read = readSkill(dir, written.id);
    expect(read).toEqual(parseSkill(validSkill()));
    expect(read).toEqual(written);
    const text = readFileSync(join(dir, `${written.id}.json`), 'utf8');
    expect(text.startsWith('﻿')).toBe(false);
    expect(JSON.parse(text)).toEqual(read);
  });

  it('rejects a missing or wrong schema', () => {
    expect(codeOf(() => parseSkill(validSkill({ schema: 2 })))).toBe('bad_schema');
    expect(codeOf(() => parseSkill({ ...validSkill(), schema: undefined }))).toBe('bad_schema');
  });

  it('rejects a bad id', () => {
    expect(codeOf(() => parseSkill(validSkill({ id: 'draft_1' })))).toBe('bad_id');
  });

  it('rejects a step without expect', () => {
    expect(codeOf(() => parseSkill(validSkill({ steps: [{ type: 'click', text: 'Go' }] })))).toBe('step_missing_expect');
  });

  it('rejects an undeclared placeholder', () => {
    expect(codeOf(() => parseSkill(validSkill({
      inputs: [],
      steps: [{ type: 'click', text: '{{nope}}', expect: { selector: '.x' } }],
    })))).toBe('undeclared_placeholder');
  });

  it('rejects a positional-only selector', () => {
    expect(codeOf(() => parseSkill(validSkill({
      steps: [{ type: 'click', selector: 'div:nth-child(2)', expect: { selector: '.x' } }],
    })))).toBe('positional_selector');
  });

  it('rejects a sensitive target', () => {
    expect(codeOf(() => parseSkill(validSkill({
      steps: [{ type: 'type', selector: 'input[type=password]', text: 'x', expect: { selector: '.x' } }],
    })))).toBe('sensitive_target');
  });

  it('rejects too many steps', () => {
    expect(codeOf(() => parseSkill(validSkill({
      guards: { maxSteps: 2, replay: { crossSite: 'confirm', loginPage: 'refuse', paymentPage: 'refuse' } },
    })))).toBe('too_many_steps');
  });

  it('rejects a bad origin', () => {
    expect(codeOf(() => parseSkill(validSkill({ origin: 'not a url' })))).toBe('bad_origin');
  });

  it('allows and reports an unused input', () => {
    const warnings: string[] = [];
    parseSkill(validSkill({
      inputs: [...(validSkill().inputs as unknown[]), { key: 'extra', label: 'Extra' }],
      steps: [{ type: 'click', text: 'Go', expect: { selector: '.x' } }],
    }), warnings);
    expect(warnings).toContain('unused input: tag');
    expect(warnings).toContain('unused input: notes');
    expect(warnings).toContain('unused input: extra');
  });

  it('rebuilds the index by name and skips a corrupt file as a problem', () => {
    const dir = tempDir();
    writeSkill(dir, validSkill({ id: 'skill_a', name: 'B skill' }) as unknown as Skill);
    writeSkill(dir, validSkill({ id: 'skill_b', name: 'A skill' }) as unknown as Skill);
    const rebuilt = rebuildIndex(dir);
    expect(rebuilt.problems).toEqual([]);
    expect(rebuilt.skills.map((entry) => entry.name)).toEqual(['A skill', 'B skill']);
    expect(rebuilt.skills.every((entry) => entry.stale === false && entry.lastRun === null)).toBe(true);
    expect(listSkills(dir).skills).toEqual(rebuilt.skills);

    const broken = join(dir, 'skill_broken.json');
    writeFileSync(broken, '{ not json');
    const after = listSkills(dir);
    expect(after.skills.map((entry) => entry.id).sort()).toEqual(['skill_a', 'skill_b']);
    expect(after.problems).toHaveLength(1);
    expect(after.problems[0]).toMatchObject({ path: broken, code: 'corrupt_skill' });
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(index.skills.map((entry: { id: string }) => entry.id)).toEqual(['skill_b', 'skill_a']);
  });

  it('writes atomically and leaves no temporary files', () => {
    const dir = tempDir();
    const skill = parseSkill(validSkill());
    writeSkill(dir, skill);
    writeSkill(dir, skill);
    const names = readdirSync(dir);
    expect(names.filter((name) => name.endsWith('.tmp'))).toEqual([]);
    expect(names.filter((name) => name.endsWith('.json'))).toEqual([`${skill.id}.json`]);
  });

  it('renders placeholders, refuses missing values and does not mutate the skill', () => {
    const skill = parseSkill(validSkill({
      steps: [
        { type: 'click', text: 'Open {{tag}}', say: '点这里', expect: { selector: 'input[name="{{tag}}"]' } },
        { type: 'type', selector: 'input[name=tag]', text: '{{tag}}', expect: { selector: 'input[name=tag]' } },
      ],
    }));
    const before = structuredClone(skill);
    const rendered = renderSkill(skill, { tag: 'v1' });
    expect(rendered[0]).not.toHaveProperty('say');
    expect((rendered[0] as { text?: string }).text).toBe('Open v1');
    expect((rendered[0] as { expect: { selector: string } }).expect.selector).toBe('input[name="v1"]');
    expect((rendered[1] as { text?: string }).text).toBe('v1');
    expect(skill).toEqual(before);
    expect(codeOf(() => renderSkill(skill, {}))).toBe('missing_input');
  });

  it('reports missing and corrupt files, and deletes idempotently', () => {
    const dir = tempDir();
    expect(codeOf(() => readSkill(dir, 'skill_missing'))).toBe('not_found');
    writeFileSync(join(dir, 'skill_corrupt.json'), '{');
    expect(codeOf(() => readSkill(dir, 'skill_corrupt'))).toBe('corrupt_skill');
    const written = writeSkill(dir, validSkill() as unknown as Skill);
    expect(deleteSkill(dir, written.id)).toBe(true);
    expect(deleteSkill(dir, written.id)).toBe(false);
  });

  it('writes a recording draft beside the skills and never lists it as a skill', () => {
    const dir = tempDir();
    const draft = writeDraft(dir, {
      schema: 1,
      id: 'draft_abc123',
      origin: 'https://example.test',
      url: 'https://example.test/edit',
      title: 'Edit',
      at: '2026-12-14T13:20:00.000Z',
      events: [{ kind: 'click', at: 1, selector: '#go', text: 'Go', tag: 'button', weak: false }],
    });
    expect(JSON.parse(readFileSync(join(dir, '.drafts', 'draft_abc123.json'), 'utf8'))).toEqual(draft);
    expect(listSkills(dir)).toEqual({ skills: [], problems: [] });
  });

  it('skips a file whose id does not match its name', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'skill_wrong.json'), JSON.stringify(validSkill({ id: 'skill_other' })));
    const listed = listSkills(dir);
    expect(listed.skills).toEqual([]);
    expect(listed.problems[0]).toMatchObject({ code: 'id_mismatch' });
    expect(codeOf(() => readSkill(dir, 'skill_wrong'))).toBe('id_mismatch');
  });
});
