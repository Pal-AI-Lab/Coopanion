// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { Router } from '../console/base/router.ts';

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

it('goes where the reader first asked to, though the address changed while they were asked', async () => {
  window.location.hash = '#/edit';
  let answer;
  const router = new Router({ win: window, confirmLeave: () => new Promise((resolve) => { answer = resolve; }) });
  const seen = [];
  router.onChange((route) => seen.push(route.raw));
  const running = router.start();
  router.addLeaveGuard(() => 'unsaved');
  router.navigate(['live']); await settled();
  router.navigate(['usage']); await settled();
  answer(true); await settled();
  expect(window.location.hash).toBe('#/live');
  expect(seen).toEqual(['/edit', '/live']);
  running.dispose();
});
