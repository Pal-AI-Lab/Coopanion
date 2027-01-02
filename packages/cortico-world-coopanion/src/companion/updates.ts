/**
 * Says the app updater's steps in the pet's bubble: once each, when the pet page is there and the introduction is
 * not running; a newer step replaces one not yet said.
 */
import type { PetDialog, PetDialogHandle } from '../world.ts';
import type { PetApp, UpdateStep } from './app.ts';
import type { CompanionText } from './i18n/index.ts';

export class UpdateNews {
  private pending: UpdateStep | null = null;
  private bubble: PetDialogHandle | null = null;
  private readonly said = new Set<string>();

  constructor(private readonly app: Pick<PetApp, 'installUpdate' | 'showReleases'>, private readonly text: () => CompanionText['update'],
    /** Shows a bubble, or null while no pet page is there or the introduction has it. */
    private readonly dialog: (d: PetDialog) => PetDialogHandle | null) {}

  /** The updater's step now; null when there is none any more. */
  set(step: UpdateStep | null): void {
    if (!step) {
      this.pending = null;
      this.said.clear();
      this.bubble?.close();
      this.bubble = null;
      return;
    }
    const key = `${step.phase}:${step.version}`;
    if (this.said.has(key)) return;
    this.said.add(key);
    this.pending = step;
  }

  /** Says the step not yet said, if it can. */
  say(): void {
    const step = this.pending;
    if (!step) return;
    const s = this.text();
    const [text, options] = step.phase === 'downloading' ? [s.downloading(step.version), [{ label: s.ok, primary: true }, { label: s.trouble, hover: s.githubByHand }]]
      : step.phase === 'ready' ? [s.ready(step.version), [{ label: s.install, primary: true }, { label: s.later }]]
        : [s.failed(step.version, step.reason ?? '?'), [{ label: s.github, primary: true }, { label: s.gotIt }]];
    const before = this.bubble;
    const shown = this.dialog({ text, actions: [step.phase === 'failed' ? 'sad' : 'happy'], closable: true, input: { kind: 'buttons', options } });
    if (!shown) return;
    this.pending = null;
    this.bubble = shown;
    before?.close();
    void shown.answer.then((a) => {
      if (this.bubble !== shown) return;
      this.bubble = null;
      if ('unavailable' in a) { this.pending ??= step; return; }
      if (!('index' in a)) return;
      if ((step.phase === 'downloading' && a.index === 1) || (step.phase === 'failed' && a.index === 0)) this.app.showReleases();
      if (step.phase === 'ready' && a.index === 0) this.app.installUpdate();
    });
  }
}
