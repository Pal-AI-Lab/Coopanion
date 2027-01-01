import type { ConnectionField, ConnectionLayoutGroup, ConnectionLayoutItem } from 'cortico/providers/webui/types.ts';
import type { Module } from './types.ts';
import { S } from './strings.ts';

/** One group as the editor draws it; `description` comes with a module section laid out by its blocks. */
export type Group = ConnectionLayoutGroup & { description?: string };

/**
 * The fields each editor block stands for, for a module without a layout of its own, with the
 * editor's own title: Cortico's `BLOCK_FIELDS`, which tests/console-provider-layout.test.js holds it to.
 * The protocol block also holds the module's own fields.
 */
export const BLOCKS: Record<string, { title: () => string; fields: readonly ConnectionField[] }> = {
  'connection-endpoint': { title: () => S.connection, fields: ['baseUrl', 'key'] },
  'connection-model': { title: () => S.modelSection, fields: ['model', 'reasoning', 'serviceTier', 'multimodal', 'temperature', 'maxTokens', 'contextWindow'] },
  'connection-pricing': { title: () => S.pricing, fields: ['pricing'] },
  'connection-protocol': { title: () => S.advanced, fields: ['secret', 'maxRetryAfterMs'] },
};

/** Request knobs the advanced block holds even when the module's own panels draw its other fields. */
const REQUEST_OPTIONS = ['protocol', 'endpointPath', 'extraHeaders', 'extraBody'];

/**
 * The module's layout, or the one its editor blocks stand for, in the order of its sections. There
 * the advanced block takes the module's own fields; with panels of its own, only its request knobs
 * and object fields, the rest being the panels' to draw.
 */
export function layoutOf(module: Module, schema: ReadonlyMap<string, { type?: unknown }>): Group[] {
  if (module.layout) return [...module.layout];
  const ownPanels = module.sections.some(section => !section.builtin);
  const options = [...schema].filter(([path, property]) => !ownPanels || property.type === 'object' || REQUEST_OPTIONS.includes(path.split('.').at(-1)!)).map(([path]) => path);
  return module.sections.map((section): Group => {
    const block = section.builtin ? BLOCKS[section.builtin] : undefined;
    if (!block) return { id: section.id, title: section.title, description: section.description, defaultOpen: section.defaultOpen, items: [{ panel: section.id }] };
    const items: ConnectionLayoutItem[] = block.fields.map(field => ({ field }));
    if (section.builtin === 'connection-protocol') items.push(...options.map(option => ({ option })));
    return { id: section.id, title: block.title(), defaultOpen: section.defaultOpen, items };
  });
}
