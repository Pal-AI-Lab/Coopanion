import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorldHost } from 'cortico/core/types.ts';
import { getByPath } from 'cortico/core/config-schema.ts';
import { DESKTOP_PET_DEFAULTS, DESKTOP_PET_ID } from '../src/config.ts';
import { AppNotices, NOTICE_EVENTS, releaseLetter, releaseNotes, type AlarmsState, type PetAppAssembly } from '../src/notice.ts';
import { DesktopPetWorld } from '../src/world.ts';
import { FakeHost } from './helpers/fake-host.ts';

type Pushed = { type: string; render: () => string | null };

const dirs: string[] = [];
const stops: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const stop of stops.splice(0)) await stop();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** What an app lends over `dir`: a development run of a new install, with nothing to tell. */
const lent = (dir: string, over: Partial<PetAppAssembly> = {}): PetAppAssembly => ({
  version: 'dev', notesDir: dir, stateFile: join(dir, 'notice.json'), alarmsFile: join(dir, 'alarms.json'),
  newInstall: () => true, read: () => undefined, guiding: () => false, refreshTools: async () => {}, ...over,
});

/** The notices alone over a host that collects what they push. */
function notices(app: PetAppAssembly, petConnected = false): { started: AppNotices; pushed: Pushed[] } {
  const started = new AppNotices(app, { timezone: 'UTC', language: () => 'zh', petConnected: () => petConnected });
  const pushed: Pushed[] = [];
  started.start({ pushDeferred: (e: Pushed) => pushed.push(e) } as unknown as WorldHost);
  stops.push(() => started.stop());
  return { started, pushed };
}

/** A releases directory with one file per version, each `## 下载` section after its body. */
function releases(versions: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'coo-notes-'));
  for (const v of versions) writeFileSync(join(dir, `v${v}.md`), `# Coopanion v${v}\n\n本版 ${v}\n\n## 下载\n\n- 安装包 ${v}\n`);
  return dir;
}

describe('releaseNotes', () => {
  it('takes the versions after the last one run up to the running one, in version order', () => {
    // 0.1.9 sorts after 0.1.10 as text
    const dir = releases(['0.1.8', '0.1.9', '0.1.10', '0.1.11', '0.1.12']);
    expect(releaseNotes(dir, '0.1.8', '0.1.11').map((n) => n.version)).toEqual(['0.1.9', '0.1.10', '0.1.11']);
  });

  it('takes only the running version when the last one is unknown', () => {
    const dir = releases(['0.1.12', '0.1.13']);
    expect(releaseNotes(dir, null, '0.1.13').map((n) => n.version)).toEqual(['0.1.13']);
  });

  it('reads a version\'s English notes for English model text, its Chinese ones where there are none, each without its download list', () => {
    const dir = releases(['0.1.12', '0.1.13']);
    writeFileSync(join(dir, 'v0.1.13.en.md'), '# Coopanion v0.1.13\n\nThis release 0.1.13\n\n## Download\n\n- installer 0.1.13\n');
    const notes = releaseNotes(dir, '0.1.11', '0.1.13', 'en');
    expect(notes.map((n) => n.version)).toEqual(['0.1.12', '0.1.13']);
    expect(notes[0]!.text).toContain('本版 0.1.12');
    expect(notes[1]!.text).toContain('This release 0.1.13');
    expect(notes[1]!.text).not.toContain('installer');
  });

  it('leaves the download list out', () => {
    const [note] = releaseNotes(releases(['0.1.13']), null, '0.1.13');
    expect(note!.text).toContain('本版 0.1.13');
    expect(note!.text).not.toContain('安装包');
  });
});

describe('releaseLetter', () => {
  /** Releases 0.1.11 to 0.1.14, with letters for the versions given. */
  function lettered(versions: string[]): string {
    const dir = releases(['0.1.11', '0.1.12', '0.1.13', '0.1.14']);
    for (const v of versions) writeFileSync(join(dir, `v${v}.letter.md`), `给你的信 ${v}\n\n## 下载\n\n信里的段落\n`);
    return dir;
  }

  it('takes only the newest letter in the range, whole, and is not taken as notes', () => {
    const dir = lettered(['0.1.12', '0.1.13', '0.1.14']);
    const letter = releaseLetter(dir, '0.1.11', '0.1.13');
    expect(letter!.version).toBe('0.1.13');
    expect(letter!.text).toContain('信里的段落');
    expect(letter!.url).toBe('https://github.com/Pal-AI-Lab/Coopanion/blob/v0.1.13/docs/releases/v0.1.13.letter.md');
    expect(releaseNotes(dir, '0.1.11', '0.1.13').map((n) => n.version)).toEqual(['0.1.12', '0.1.13']);
    expect(releaseLetter(dir, '0.1.13', '0.1.13')).toBeNull();
  });

  it('reads the English letter for English model text, the Chinese one where there is none', () => {
    const dir = lettered(['0.1.12', '0.1.13']);
    writeFileSync(join(dir, 'v0.1.13.letter.en.md'), 'A letter 0.1.13\n');
    expect(releaseLetter(dir, '0.1.11', '0.1.13', 'en')!.url).toMatch(/v0\.1\.13\.letter\.en\.md$/);
    expect(releaseLetter(dir, '0.1.11', '0.1.12', 'en')!.text).toContain('给你的信 0.1.12');
  });
});

describe('the desktop-pet World with what the app lends', () => {
  /** The World started the way an app assembles it, its section readable as the live config; `pushed` is what it defers to Coo. */
  async function petWorld(app: (cfg: typeof DESKTOP_PET_DEFAULTS) => PetAppAssembly | undefined) {
    const cfg = structuredClone(DESKTOP_PET_DEFAULTS);
    cfg.enabled = true;
    cfg.port = 0;
    cfg.window.enabled = false;
    cfg.asr.enabled = false;
    const dir = tempDir('coo-notice-pet-');
    const world = new DesktopPetWorld({
      cfg, timezone: 'Asia/Shanghai', persist: (p) => { Object.assign(cfg, p); },
      runtimesRoot: () => join(dir, 'runtimes'), modelsDir: () => join(dir, 'models'), app: app(cfg),
    });
    const host = new FakeHost();
    const pushed: Pushed[] = [];
    host.pushDeferred = ((e: Pushed) => { pushed.push(e); }) as never;
    await world.start(host);
    stops.push(() => world.stop());
    const run = (name: string, args: Record<string, unknown>) => world.tools().find((t) => t.name === name)!.handler(args, { role: 'main', log: host.log } as never) as Promise<{ text: string }>;
    return { world, cfg, pushed, run };
  }

  it('lists Coo\'s alarms in a panel of their own, deletes one there and tells Coo which', async () => {
    const dir = tempDir('coo-notice-');
    const { world, pushed, run } = await petWorld(() => lent(dir));
    await run('alarm_set', { note: '提醒喝水', in_minutes: 30 });
    await run('alarm_set', { note: '提醒睡觉', in_minutes: 90 });
    const panel = world.webUi('zh');
    expect(panel.panels!.map((p) => p.id)).toEqual(['pet', 'voice', 'alarms']);
    const [first] = ((await panel.invoke!('alarms', 'list', [])) as AlarmsState).alarms;
    const after = (await panel.invoke!('alarms', 'cancel', [first!.id])) as AlarmsState;
    expect(after.alarms.map((a) => a.note)).toEqual(['提醒睡觉']);
    expect((await run('alarm_list', {})).text).not.toContain('提醒喝水');
    expect(pushed.map((e) => e.type)).toEqual([NOTICE_EVENTS.alarmCancelled]);
    expect(pushed[0]!.render()).toContain('提醒喝水');
    await expect(panel.invoke!('alarms', 'cancel', [first!.id])).rejects.toThrow();
  });

  it('delivers an alarm an earlier version left in the alarms file, due while the app was closed', async () => {
    const dir = tempDir('coo-notice-');
    const hour = 3_600_000;
    writeFileSync(join(dir, 'alarms.json'), JSON.stringify({ next: 4, alarms: [{ id: 'a3', at: Date.now() - hour, note: '提醒喝水', daily: false, setAt: Date.now() - 2 * hour }] }));
    const { pushed, run } = await petWorld(() => lent(dir));
    await expect.poll(() => pushed.map((e) => e.type)).toEqual([NOTICE_EVENTS.alarm]);
    expect(pushed[0]!.render()).toContain('提醒喝水');
    expect((await run('alarm_set', { note: '提醒睡觉', in_minutes: 5 })).text).toContain('a4');
  });

  it('does not tell Coo a setting it changed itself, and tells it one the person changed', async () => {
    const dir = tempDir('coo-notice-');
    const { cfg, pushed, run } = await petWorld((section) => lent(dir, { read: (path) => getByPath({ worlds: { [DESKTOP_PET_ID]: section } }, path) }));
    const told: string[] = [];
    let seen = 0;
    /** Renders each pushed event once, as delivery does. */
    const deliver = () => {
      for (const e of pushed.slice(seen)) { const text = e.render(); if (text !== null) told.push(text); }
      seen = pushed.length;
      return told.length;
    };
    const roam = cfg.roam === 'off' ? 'calm' : 'off';
    await run('pet_set', { roam });
    expect(cfg.roam).toBe(roam);
    // longer than one look at the settings
    await new Promise((r) => setTimeout(r, 1500));
    expect(deliver()).toBe(0);
    cfg.sound = !cfg.sound;
    await expect.poll(deliver).toBe(1);
    expect(pushed.at(-1)!.type).toBe(NOTICE_EVENTS.settingsChanged);
    expect(told[0]).toContain('音效');
    expect(told[0]).not.toContain('走动');
  });

  it('has neither the alarm tools nor the alarms panel when the app lends nothing', async () => {
    const { world } = await petWorld(() => undefined);
    expect(world.tools().map((t) => t.name).filter((name) => name.startsWith('alarm_'))).toEqual([]);
    expect(world.webUi('zh').panels!.map((p) => p.id)).toEqual(['pet', 'voice']);
  });

  it('runs the pet without the alarms when the alarms file cannot be read, and leaves the file', async () => {
    const dir = tempDir('coo-notice-');
    mkdirSync(join(dir, 'alarms.json'));
    const { world } = await petWorld(() => lent(dir));
    expect(world.tools().map((t) => t.name)).toContain('pet_say');
    expect(world.tools().map((t) => t.name)).not.toContain('alarm_set');
    expect(statSync(join(dir, 'alarms.json')).isDirectory()).toBe(true);
  });
});

describe('notice state recovery', () => {
  it.each(['', '{"version":', 'null', '{"version":7}'])('starts with invalid state %j', (content) => {
    const dir = tempDir('coo-notice-state-');
    const stateFile = join(dir, 'notice.json');
    writeFileSync(stateFile, content);
    notices(lent(dir, { version: '0.2.6' }));
    expect(readFileSync(`${stateFile}.bad`, 'utf8')).toBe(content);
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toMatchObject({ version: '0.2.6' });
  });
});

describe('the right-click menu showing the hover buttons alone', () => {
  /** A deployment directory, with the state an earlier version left when `last` is given. */
  function deployment(last?: string): string {
    const dir = tempDir('coo-notice-menu-');
    if (last) writeFileSync(join(dir, 'notice.json'), JSON.stringify({ version: last }));
    return dir;
  }

  /** One run of the app over `dir` with the pet page connected: how many times Coo is told the menu changed. */
  function told(dir: string, opts: { newInstall?: boolean; hover?: string } = {}): number {
    vi.useFakeTimers();
    const { started, pushed } = notices(lent(dir, {
      version: '0.2.20',
      newInstall: () => opts.newInstall === true,
      read: (path) => (path === `worlds.${DESKTOP_PET_ID}.hoverButtons` ? opts.hover ?? DESKTOP_PET_DEFAULTS.hoverButtons : undefined),
    }), true);
    try {
      vi.advanceTimersByTime(3000);
      return pushed.filter((e) => e.render() !== null && e.type === NOTICE_EVENTS.menuChanged).length;
    } finally { started.stop(); }
  }

  it('is told once to an install from an earlier version with the default hover buttons, and never to a new install', () => {
    const earlier = deployment('0.2.19');
    expect(told(earlier)).toBe(1);
    expect(told(earlier)).toBe(0);
    expect(told(deployment('0.2.19'), { hover: 'chat,voice,dress' })).toBe(0);
    const fresh = deployment();
    expect(told(fresh, { newInstall: true })).toBe(0);
    // the introduction is over and left the default hover buttons
    expect(told(fresh)).toBe(0);
  });
});
