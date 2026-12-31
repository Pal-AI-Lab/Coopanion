// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { ThemeStudio } from '../console/base/theme/studio.ts';

const studio = (save) => new ThemeStudio({ doc: document, media: null, save, injected: { defaultScheme: 'mint', theme: null } });

it('a choice that could not be saved goes back to the saved one before the page hears of it', async () => {
  const save = vi.fn().mockResolvedValueOnce().mockRejectedValue(new Error('disk full'));
  const theme = studio(save), other = theme.schemes().find((s) => s.id !== theme.snapshot().selectedId).id;
  theme.select(other);
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  let seen;
  theme.setMode('dark', (error) => { seen = [error, theme.mode, theme.snapshot().selectedId]; });
  await vi.waitFor(() => expect(seen).toEqual(['disk full', 'system', other]));
});

it('a failure leaves a choice made since', async () => {
  let fail;
  const save = vi.fn().mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; })).mockResolvedValue();
  const theme = studio(save), done = vi.fn();
  theme.setMode('dark', done); theme.setMode('light');
  fail(new Error('late'));
  await vi.waitFor(() => expect(done).toHaveBeenCalledWith('late'));
  expect(theme.mode).toBe('light');
});

it('sends one save after another, so the last choice is the one kept', async () => {
  let first;
  const save = vi.fn().mockImplementationOnce(() => new Promise((resolve) => { first = resolve; })).mockResolvedValue();
  const theme = studio(save);
  theme.setMode('dark'); theme.setMode('light');
  expect(save).toHaveBeenCalledTimes(1);
  first();
  await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(save.mock.calls[1][0].mode).toBe('light');
});
