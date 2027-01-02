import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolDef } from 'cortico/core/types.ts';
import { CORMINI_CONTEXT_DEFAULTS } from 'cortico/bots/cormini/persona/persona.ts';
import { gitInstalled } from 'cortico/bots/cormini/persona/workspaceGit.ts';
import { ARCHIVE_DIR, AUTHOR_COO, PARTNER_DIR, PARTNER_FILE, PARTNER_NOTE, SNAPSHOT_TAG, CoopanionPersona, arrangePartner, deliveryLine } from '../src/persona.ts';

const ctx = { role: 'main', log: { emit: () => {}, warn: () => {}, error: () => {}, info: () => {}, debug: () => {} } } as never;
const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();

function persona() {
  const dir = mkdtempSync(join(tmpdir(), 'coo-persona-'));
  const p = new CoopanionPersona({ memoryDir: dir });
  const tool = (name: string): ToolDef => p.declareSessions()[0]!.tools().find((t) => t.name === name)!;
  return { dir, p, run: (name: string, args: Record<string, unknown>) => tool(name).handler(args, ctx) };
}

describe.skipIf(!gitInstalled())('Coo’s workspace history', () => {
  it('commits each write Coo makes, as Coo, and nothing for a write that failed', async () => {
    const { dir, run } = persona();
    await run('write_file', { path: 'notes/today.md', content: 'tea' });
    await run('edit_file', { path: 'notes/today.md', old_string: 'tea', new_string: 'coffee' });
    await run('edit_file', { path: 'notes/today.md', old_string: 'absent', new_string: 'x' });
    expect(git(dir, 'log', '--format=%an|%s').split('\n')).toEqual([
      `${AUTHOR_COO.name}|Coo edited notes/today.md`,
      `${AUTHOR_COO.name}|Coo wrote notes/today.md`,
      expect.stringContaining('checkpoint0'),
    ]);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });

  it('commits a move of whole files and a move of lines once each, naming the file moved from', async () => {
    const { dir, run } = persona();
    await run('write_file', { path: 'log/2026-09.md', content: 'one\ntwo\n' });
    await run('move_file', { from: 'log/2026-09.md', to: `${ARCHIVE_DIR}/log/2026-09.md` });
    await run('move_file', { from: `${ARCHIVE_DIR}/log/2026-09.md`, to: 'log/kept.md', offset: 1, limit: 1 });
    expect(git(dir, 'log', '--format=%s', '-2').split('\n')).toEqual([
      `Coo moved ${ARCHIVE_DIR}/log/2026-09.md`,
      'Coo moved log/2026-09.md',
    ]);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });

  it('snapshots the workspace once per version, with blobs/ out of the repository', async () => {
    const { dir, p } = persona();
    await p.snapshot('1.0.0');
    // a blob committed before blobs/ was ignored, and a change made while the app was not running
    mkdirSync(join(dir, 'blobs'));
    writeFileSync(join(dir, 'blobs', 'cat.png'), 'png');
    git(dir, 'add', '-f', 'blobs/cat.png');
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'blob');
    writeFileSync(join(dir, 'hand-edit.md'), 'edited by hand');
    await p.snapshot('1.0.1');
    expect(git(dir, 'tag', '--list')).toContain(SNAPSHOT_TAG('1.0.1'));
    expect(git(dir, 'ls-files')).not.toContain('blobs/cat.png');
    expect(readFileSync(join(dir, 'blobs', 'cat.png'), 'utf8')).toBe('png');
    expect(git(dir, 'show', `${SNAPSHOT_TAG('1.0.1')}:hand-edit.md`)).toBe('edited by hand');
    // the same version again commits what changed since and makes no second tag
    writeFileSync(join(dir, 'hand-edit.md'), 'again');
    await p.snapshot('1.0.1');
    expect(git(dir, 'tag', '--list').split('\n').filter((t) => t === SNAPSHOT_TAG('1.0.1'))).toHaveLength(1);
    expect(git(dir, 'status', '--porcelain')).toBe('');
    // blobs/ taken off the ignore list and committed since: out again at the next start, the version being the same
    writeFileSync(join(dir, '.gitignore'), '');
    git(dir, 'add', '-A');
    git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'blob again');
    await p.snapshot('1.0.1');
    expect(git(dir, 'ls-files')).not.toContain('blobs/cat.png');
  });

  it('tags the workspace as the version found it, though Coo writes before the snapshot is done', async () => {
    const { dir, p, run } = persona();
    await p.snapshot('1.0.0');
    writeFileSync(join(dir, 'hand-edit.md'), 'before');
    void p.snapshot('1.0.1');
    await run('write_file', { path: 'hand-edit.md', content: 'after' });
    expect(git(dir, 'show', `${SNAPSHOT_TAG('1.0.1')}:hand-edit.md`)).toBe('before');
    expect(git(dir, 'show', 'HEAD:hand-edit.md')).toBe('after');
  });

  it('starts, and tags the version, when partner/ is a link to a directory that is gone', async () => {
    const { dir, p } = persona();
    await p.snapshot('1.0.0');
    rmSync(join(dir, PARTNER_DIR), { recursive: true });
    symlinkSync(join(dir, 'gone'), join(dir, PARTNER_DIR), 'junction');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await p.snapshot('1.0.1');
    warn.mockRestore();
    expect(git(dir, 'tag', '--list')).toContain(SNAPSHOT_TAG('1.0.1'));
  });
});

describe('PARTNER.md', () => {
  it('goes into the prefix whole and cannot be deleted', async () => {
    const { p, run } = persona();
    await run('write_file', { path: PARTNER_FILE, content: 'Likes cats. Works late.' });
    const prefix = (await p.systemSegments({ now: new Date(), timezone: 'UTC', worlds: [] })).map((s) => s.text).join('\n');
    expect(prefix).toContain(`${PARTNER_NOTE}

Likes cats. Works late.`);
    expect(String(await run('delete_file', { path: PARTNER_FILE }))).toContain('[delete failed]');
  });

  it('can have lines moved out of it but cannot be moved whole', async () => {
    const { dir, run } = persona();
    await run('write_file', { path: PARTNER_FILE, content: 'Likes cats.\n2026-09: moved house.\n' });
    expect(String(await run('move_file', { from: PARTNER_FILE, to: 'old.md' }))).toContain('[move failed]');
    await run('move_file', { from: PARTNER_FILE, to: `${PARTNER_DIR}/2026-09.md`, offset: 2 });
    expect(readFileSync(join(dir, PARTNER_FILE), 'utf8')).toBe('Likes cats.\n');
    expect(readFileSync(join(dir, PARTNER_DIR, '2026-09.md'), 'utf8')).toBe('2026-09: moved house.\n');
  });
});

describe('archive/', () => {
  it('shows in the prefix listing as one line however many files it holds', async () => {
    const { p, run } = persona();
    for (let i = 0; i < 12; i++) await run('write_file', { path: `${ARCHIVE_DIR}/log/2025-${String(i + 1).padStart(2, '0')}.md`, content: 'x' });
    const prefix = (await p.systemSegments({ now: new Date(), timezone: 'UTC', worlds: [] })).map((s) => s.text).join('\n');
    expect(prefix).toContain(`- ${ARCHIVE_DIR}/ (12 archived files;`);
    expect(prefix).not.toContain(`${ARCHIVE_DIR}/log/2025-01.md`);
  });
});

/** Whether this file system tells `a` and `A` apart; the case-variant merges only arise where it does. */
function caseSensitive(): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'coo-case-'));
  writeFileSync(join(dir, 'a'), '');
  return !existsSync(join(dir, 'A'));
}

describe('arranging the partner notes', () => {
  it('moves a file named partner into the partner directory and leaves PARTNER.md as it was', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coo-partner-'));
    writeFileSync(join(dir, PARTNER_FILE), 'Likes cats.');
    writeFileSync(join(dir, PARTNER_DIR), 'old notes');
    expect(arrangePartner(dir)).toBe(true);
    expect(statSync(join(dir, PARTNER_DIR)).isDirectory()).toBe(true);
    expect(readFileSync(join(dir, PARTNER_DIR, PARTNER_DIR), 'utf8')).toBe('old notes');
    expect(readFileSync(join(dir, PARTNER_FILE), 'utf8')).toBe('Likes cats.');
    expect(arrangePartner(dir)).toBe(false);
  });

  it('renames a partner.md Coo wrote before to PARTNER.md', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coo-partner-'));
    writeFileSync(join(dir, 'partner.md'), 'Works late.');
    expect(arrangePartner(dir)).toBe(true);
    expect(readdirSync(dir).sort()).toEqual([PARTNER_FILE, PARTNER_DIR].sort());
    expect(readFileSync(join(dir, PARTNER_FILE), 'utf8')).toBe('Works late.');
  });

  it.skipIf(!caseSensitive())('merges a partner.md and a Partner directory left beside the real ones', () => {
    const dir = mkdtempSync(join(tmpdir(), 'coo-partner-'));
    writeFileSync(join(dir, PARTNER_FILE), 'Likes cats.');
    writeFileSync(join(dir, 'partner.md'), 'Works late.');
    mkdirSync(join(dir, PARTNER_DIR));
    writeFileSync(join(dir, PARTNER_DIR, 'trips.md'), 'Kyoto');
    mkdirSync(join(dir, 'Partner'));
    writeFileSync(join(dir, 'Partner', 'trips.md'), 'Osaka');
    expect(arrangePartner(dir)).toBe(true);
    expect(readFileSync(join(dir, PARTNER_FILE), 'utf8')).toContain('Likes cats.');
    expect(readFileSync(join(dir, PARTNER_FILE), 'utf8')).toContain('Works late.');
    expect(readdirSync(dir).sort()).toEqual([PARTNER_FILE, PARTNER_DIR].sort());
    expect(readdirSync(join(dir, PARTNER_DIR)).sort()).toEqual(['Partner-trips.md', 'trips.md']);
  });

  it.skipIf(!gitInstalled())('commits the arranging after the start tag, so the tag keeps the workspace as it was', () => {
    const { dir, p } = persona();
    writeFileSync(join(dir, PARTNER_DIR), 'old notes');
    p.snapshot('2.0.0');
    expect(git(dir, 'show', `${SNAPSHOT_TAG('2.0.0')}:${PARTNER_DIR}`)).toBe('old notes');
    expect(git(dir, 'show', `HEAD:${PARTNER_DIR}/${PARTNER_DIR}`)).toBe('old notes');
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });
});

describe('the notice of a World coming and going', () => {
  it('tells a lost connection and its return apart from a restart, with what was missed', () => {
    const say = (event: object) => (persona().p as unknown as { worldLifecycleNotice(event: object): string }).worldLifecycleNotice({ worldId: 'phone', label: 'Phone', ...event });
    expect(say({ kind: 'disconnected' })).toBe('[system] The World "Phone" is disconnected; its tools fail until it is back.');
    expect(say({ kind: 'reconnected', replayed: 0, dropped: 0 })).toBe('[system] The World "Phone" is connected again.');
    expect(say({ kind: 'reconnected', replayed: 1, dropped: 2 })).toBe('[system] The World "Phone" is connected again; 1 event from the time apart follows; 2 more could not be kept.');
  });
});

describe('the delivery line', () => {
  it('dates every batch, spanning the earliest to the latest event whatever the delivery order', () => {
    const at = (ts: string) => ({ ts }) as never;
    expect(deliveryLine([at('2026-11-09T21:30:05.000+08:00')])).toBe('[system] 1 new event, 2026-11-09 Mon 21:30.');
    expect(deliveryLine([at('2026-11-09T21:42:00.000+08:00'), at('2026-11-09T21:30:00.000+08:00')]))
      .toBe('[system] 2 new events, 2026-11-09 Mon 21:30–21:42.');
    expect(deliveryLine([at('2026-11-10T00:03:00.000+08:00'), at('2026-11-09T23:58:00.000+08:00')]))
      .toBe('[system] 2 new events, 2026-11-09 Mon 23:58 – 2026-11-10 Tue 00:03.');
    // the person's offset, where it is known, not the one the app started in
    expect(deliveryLine([at('2026-11-10T00:03:00.000+08:00')], -5 * 60)).toBe('[system] 1 new event, 2026-11-09 Mon 11:03.');
  });
});

describe('the handoff note split', () => {
  it('keeps the moment a batch opened, so the note splits there and not at the batch end', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { p } = persona();
      const opened = new Date('2026-11-08T03:06:31.051+08:00').getTime();
      vi.setSystemTime(opened);
      p.onDelivery({ events: [] });
      // a delivery between two turns of the same batch
      vi.setSystemTime(opened + 4000);
      p.onDelivery({ events: [] });
      expect(p['batchOpenedAt']).toBe(opened);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('handoffs after the first', () => {
  it('reminds and asks again when the count passes the soft threshold a second time', async () => {
    const { p } = persona();
    const over = CORMINI_CONTEXT_DEFAULTS.maxTokens * CORMINI_CONTEXT_DEFAULTS.softRatio + 1;
    let estTokens = over;
    let asked = 0;
    p.attach({
      sessionInfo: (id: string) => ({ id, running: 0, snapshot: null, estTokens, hardTokens: null, openingTokens: 0 }),
      injectInternal: () => {},
      injectExternal: () => {},
      toolsTagged: () => new Set<string>(),
      requestContextHandoff: () => { asked++; return true; },
    } as never);
    p.onBatchEnd();
    p.onBatchEnd();
    expect(asked).toBe(1);

    // Core's order: the handoff runs, that batch ends, and the next batch is delivered into the new session
    await p.onHandoff([], { hardTokens: null });
    estTokens = 0;
    p.onBatchEnd();
    p.onDelivery({ events: [] });
    estTokens = over;
    p.onBatchEnd();
    p.onBatchEnd();
    expect(asked).toBe(2);
  });

  it('hands off once more when the first request after a handoff is still over the threshold, then stops', async () => {
    const { p } = persona();
    const over = CORMINI_CONTEXT_DEFAULTS.maxTokens * CORMINI_CONTEXT_DEFAULTS.softRatio + 1;
    let asked = 0;
    p.attach({
      sessionInfo: (id: string) => ({ id, running: 0, snapshot: null, estTokens: over, hardTokens: null, openingTokens: over }),
      injectInternal: () => {},
      injectExternal: () => {},
      toolsTagged: () => new Set<string>(),
      requestContextHandoff: () => { asked++; return true; },
      log: { warn: () => {}, error: () => {} },
    } as never);

    await p.onHandoff([], { hardTokens: null });
    p.onDelivery({ events: [] });
    p.onBatchEnd();
    expect(asked).toBe(1);

    await p.onHandoff([], { hardTokens: null });
    p.onDelivery({ events: [] });
    for (let k = 0; k < 4; k++) p.onBatchEnd();
    expect(asked).toBe(1);
  });
});
