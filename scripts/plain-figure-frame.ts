/**
 * Loaded into the Core of `pnpm run console:test` only (`--import`), so figures show in Claude's browser pane: the pane blocks
 * every frame with a `sandbox` attribute and every file a sandboxed frame asks for, and the stage stays empty. A request
 * from the pane (its User-Agent names `Claude/`) gets web/body-host.js without the attribute and `/figure-frame` without
 * `sandbox` in its CSP; the rest of that CSP stays. Any other browser gets both as the app serves them.
 *
 * In the pane a figure's code therefore runs with the pet page's origin: import only packs you trust into the test home.
 */
import { ServerResponse } from 'node:http';

const ATTRIBUTE = "frame.setAttribute('sandbox', 'allow-scripts');";
const DIRECTIVE = 'sandbox allow-scripts; ';
const without = (text: string, part: string, where: string): string => {
  if (!text.includes(part)) throw new Error(`${where} has no "${part}" to leave out`);
  return text.replace(part, '');
};
const asked = (res: ServerResponse, path: string): boolean =>
  res.req.url?.split('?')[0] === path && / Claude\//.test(res.req.headers['user-agent'] ?? '');

const { writeHead, end } = ServerResponse.prototype;
ServerResponse.prototype.writeHead = function (this: ServerResponse, status: number, ...rest: unknown[]) {
  const headers = rest.at(-1) as Record<string, string> | undefined;
  if (status === 200 && headers && asked(this, '/figure-frame')) headers['content-security-policy'] = without(headers['content-security-policy'] ?? '', DIRECTIVE, '/figure-frame');
  return Reflect.apply(writeHead, this, [status, ...rest]);
} as typeof writeHead;
ServerResponse.prototype.end = function (this: ServerResponse, ...args: unknown[]) {
  if (this.statusCode === 200 && asked(this, '/web/body-host.js')) args[0] = without(String(args[0]), ATTRIBUTE, 'body-host.js');
  return Reflect.apply(end, this, args);
} as typeof end;
