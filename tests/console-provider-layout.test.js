/**
 * The endpoint editor's layouts (console/advanced/features/providers/layout.ts): a module without a
 * layout of its own is laid out by its editor blocks, each standing for the fields Cortico's
 * `BLOCK_FIELDS` names. A Cortico change to that mapping fails here at the submodule bump.
 */
import { expect, it } from 'vitest';
import { BLOCK_FIELDS } from 'cortico/providers/webui/config.ts';
import { CONNECTION_EDITOR_BLOCKS } from 'cortico/web/shared/webui-protocol.ts';
import { BLOCKS, layoutOf } from '../console/advanced/features/providers/layout.ts';

const sections = CONNECTION_EDITOR_BLOCKS.map((builtin) => ({ id: builtin, title: builtin, builtin }));
const schema = new Map([['protocol', { type: 'string' }], ['temperatureFloor', { type: 'number' }], ['extraBody', { type: 'object' }]]);

it('each editor block stands for the fields Cortico names for it', () => {
  expect(Object.keys(BLOCKS).sort()).toEqual([...CONNECTION_EDITOR_BLOCKS].sort());
  for (const block of CONNECTION_EDITOR_BLOCKS) expect(BLOCKS[block].fields).toEqual(BLOCK_FIELDS[block]);
});

it('a module laid out by its blocks: the fields of each, the module\'s own fields in the protocol block', () => {
  const layout = layoutOf({ sections }, schema);
  expect(layout.map((group) => group.id)).toEqual(sections.map((section) => section.id));
  expect(layout.find((group) => group.id === 'connection-protocol').items).toEqual([{ field: 'secret' }, { field: 'maxRetryAfterMs' }, { option: 'protocol' }, { option: 'temperatureFloor' }, { option: 'extraBody' }]);
});

it('a module with panels of its own keeps only its request fields and object fields in the protocol block, and each panel as a group', () => {
  const layout = layoutOf({ sections: [...sections, { id: 'own', title: 'Own', description: 'Words' }] }, schema);
  expect(layout.find((group) => group.id === 'connection-protocol').items).toEqual([{ field: 'secret' }, { field: 'maxRetryAfterMs' }, { option: 'protocol' }, { option: 'extraBody' }]);
  expect(layout.at(-1)).toEqual({ id: 'own', title: 'Own', description: 'Words', defaultOpen: undefined, items: [{ panel: 'own' }] });
});

it('a module layout is drawn as the module wrote it', () => {
  const own = [{ id: 'one', title: 'One', items: [{ field: 'model' }] }];
  expect(layoutOf({ sections, layout: own }, schema)).toEqual(own);
});
