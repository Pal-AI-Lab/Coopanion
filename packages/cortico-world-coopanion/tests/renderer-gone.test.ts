import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

/** `host/` is plain CommonJS outside the TypeScript project, reached through this facade. */
const { watchRenderer } = createRequire(import.meta.url)('../host/renderer-gone.cjs') as {
  watchRenderer: (contents: EventEmitter, opts: { name: string; log: (line: string) => void }) => () => boolean;
};

it('counts a renderer that exited cleanly as gone until its page loads again', () => {
  const contents = new EventEmitter();
  const gone = watchRenderer(contents, { name: 'pet', log: () => {} });
  contents.emit('did-finish-load');
  expect(gone()).toBe(false);
  contents.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
  expect(gone()).toBe(true);
  contents.emit('did-finish-load');
  expect(gone()).toBe(false);
});
