/**
 * Two recordings of the same flow, compared without a model. Differences in an input's length
 * class or in one URL path/query segment become parameter proposals; a click difference is only
 * a branch note. RecordedEvent never holds a typed value, and nothing here echoes one or invents
 * a key from visible text.
 */
import type { RecordedEvent } from './skills.ts';

export type ParamProposal = { key: string; at: number; kind: 'input' | 'url'; evidence: string };

type UrlDiff =
  | { kind: 'none' }
  | { kind: 'path'; index: number }
  | { kind: 'query'; name: string }
  | { kind: 'multiple' };

function anchorOf(event: RecordedEvent): string {
  if (event.kind === 'navigate') return 'navigate';
  if (event.kind === 'click' || event.kind === 'submit') return event.selector || event.text;
  return event.selector;
}

function keyOf(event: RecordedEvent): string {
  return `${event.kind}|${anchorOf(event)}`;
}

function findNext(events: readonly RecordedEvent[], from: number, key: string): number {
  for (let index = from; index < events.length; index += 1) {
    if (keyOf(events[index]!) === key) return index;
  }
  return -1;
}

/** Greedy alignment by type and target anchor; two clicks at the same spot may pair as a branch. */
function align(a: readonly RecordedEvent[], b: readonly RecordedEvent[]): Array<[number, number]> | null {
  const pairs: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ea = a[i]!;
    const eb = b[j]!;
    if (keyOf(ea) === keyOf(eb)) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
      continue;
    }
    const nextB = findNext(b, j + 1, keyOf(ea));
    const nextA = findNext(a, i + 1, keyOf(eb));
    if (nextB !== -1 && (nextA === -1 || nextB - j <= nextA - i)) {
      j = nextB;
      continue;
    }
    if (nextA !== -1) {
      i = nextA;
      continue;
    }
    if (ea.kind === eb.kind && (ea.kind === 'click' || ea.kind === 'submit')) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
      continue;
    }
    return null;
  }
  if (i !== a.length || j !== b.length) return null;
  return pairs;
}

function safeKey(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  const key = raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  return /^[a-z][a-z0-9_]{0,30}$/.test(key) ? key : '';
}

function queryEntries(url: URL): Array<[string, string]> {
  return [...url.searchParams.entries()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

function diffUrl(a: string, b: string): UrlDiff {
  let ua: URL;
  let ub: URL;
  try {
    ua = new URL(a);
    ub = new URL(b);
  } catch {
    return { kind: 'none' };
  }
  if (ua.origin !== ub.origin) return { kind: 'multiple' };
  const pa = ua.pathname.split('/').filter((segment) => segment !== '');
  const pb = ub.pathname.split('/').filter((segment) => segment !== '');
  let pathDiff: number | null = null;
  let pathMultiple = false;
  if (pa.length !== pb.length) {
    pathMultiple = true;
  } else {
    for (let index = 0; index < pa.length; index += 1) {
      if (pa[index] === pb[index]) continue;
      if (pathDiff !== null) {
        pathMultiple = true;
        break;
      }
      pathDiff = index;
    }
  }
  const qa = queryEntries(ua);
  const qb = queryEntries(ub);
  let queryDiff: string | null = null;
  let queryMultiple = false;
  if (qa.length !== qb.length) {
    queryMultiple = qa.length > 0 || qb.length > 0;
  } else {
    for (let index = 0; index < qa.length; index += 1) {
      const [ka, va] = qa[index]!;
      const [kb, vb] = qb[index]!;
      if (ka === kb && va === vb) continue;
      if (ka !== kb) {
        queryMultiple = true;
        break;
      }
      if (queryDiff !== null) {
        queryMultiple = true;
        break;
      }
      queryDiff = ka;
    }
  }
  if (pathMultiple || queryMultiple) return { kind: 'multiple' };
  if (pathDiff !== null && queryDiff !== null) return { kind: 'multiple' };
  if (pathDiff !== null) return { kind: 'path', index: pathDiff };
  if (queryDiff !== null) return { kind: 'query', name: queryDiff };
  return { kind: 'none' };
}

export function proposeParams(a: RecordedEvent[], b: RecordedEvent[]): { proposals: ParamProposal[]; notes: string[] } {
  const pairs = align(a, b);
  if (!pairs) return { proposals: [], notes: ['两次录制的流程不一样，未提出参数。'] };
  const proposals: ParamProposal[] = [];
  const notes: string[] = [];
  let urlProposal = 0;
  pairs.forEach(([ai, bi], at) => {
    const ea = a[ai]!;
    const eb = b[bi]!;
    if (ea.kind === 'input' && eb.kind === 'input') {
      if (ea.length !== eb.length) {
        const key = safeKey(ea.key) || safeKey(eb.key) || `input${at + 1}`;
        proposals.push({
          key,
          at,
          kind: 'input',
          evidence: `第 ${at + 1} 步的输入位置相同，长度分级不同（${ea.length} / ${eb.length}）`,
        });
      }
      return;
    }
    if (ea.kind === 'navigate' && eb.kind === 'navigate') {
      const diff = diffUrl(ea.url, eb.url);
      if (diff.kind === 'path') {
        urlProposal += 1;
        proposals.push({
          key: `seg${urlProposal}`,
          at,
          kind: 'url',
          evidence: `第 ${at + 1} 步的 URL 第 ${diff.index + 1} 段路径不同`,
        });
      } else if (diff.kind === 'query') {
        urlProposal += 1;
        proposals.push({
          key: `seg${urlProposal}`,
          at,
          kind: 'url',
          evidence: `第 ${at + 1} 步的 URL 查询参数「${diff.name}」不同`,
        });
      } else if (diff.kind === 'multiple') {
        notes.push(`第 ${at + 1} 步的 URL 差异不止一段，未提参数。`);
      }
      return;
    }
    if ((ea.kind === 'click' && eb.kind === 'click') || (ea.kind === 'submit' && eb.kind === 'submit')) {
      if (anchorOf(ea) !== anchorOf(eb)) {
        notes.push(`第 ${at + 1} 步两次点击的目标不一样，可能是分支。`);
      }
    }
  });
  return { proposals, notes };
}
