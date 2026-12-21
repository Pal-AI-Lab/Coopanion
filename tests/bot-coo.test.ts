import { expect, it } from 'vitest';
import { CONSOLE } from 'cortico/worlds/console/definition.ts';
import COO_BOT from 'cortico-bot-coo';
import { NOTICE_ID } from '../core/notice.ts';
import { DESKTOP_PET_ID } from '../packages/cortico-world-desktop-pet/src/config.ts';

it('Coo’s bot package declares the Worlds the app bundles, so each of them is on in a new deployment', () => {
  expect(COO_BOT.declares).toEqual([CONSOLE.id, DESKTOP_PET_ID, NOTICE_ID]);
});
